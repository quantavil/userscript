pub mod attacks;
pub mod board;
pub mod clock;
pub mod eval;
pub mod movegen;
pub mod perft;
pub mod search;
pub mod see;
pub mod tt;
pub mod types;
pub mod uci_io;
pub mod zobrist;

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

use board::{Board, STARTPOS_FEN};
use clock::Clock;
use movegen::{generate_pseudo_legal, MoveList};
use search::{IterativeSession, SearchLimits, SearchParams, SearchPool, Searcher};
use tt::TranspositionTable;
use types::{Color, Move};
use uci_io::emit_line;

pub fn parse_and_make_uci_move(board: &mut Board, uci: &str) -> bool {
    let mut list = MoveList::new();
    generate_pseudo_legal(board, &mut list);
    let c960 = board.chess960;
    let rooks = board.castle_rook_sq;
    for i in 0..list.len {
        let mv = list.moves[i];
        if mv.to_uci_mode(c960, rooks) == uci && board.make_move(mv) {
            return true;
        }
    }
    false
}

pub fn resolve_uci_move(board: &Board, uci: &str) -> Option<Move> {
    let mut list = MoveList::new();
    generate_pseudo_legal(board, &mut list);
    let mut b = board.clone();
    let c960 = board.chess960;
    let rooks = board.castle_rook_sq;
    for i in 0..list.len {
        let mv = list.moves[i];
        if mv.to_uci_mode(c960, rooks) == uci && b.make_move(mv) {
            b.unmake_move(mv);
            return Some(mv);
        }
    }
    None
}

pub struct UciEngine {
    pub tt: Arc<TranspositionTable>,
    pub pool: SearchPool,
    pub tt_age: u8,
    pub params: SearchParams,
    pub board: Board,
    pub rep_hashes: Vec<u64>,
    pub chess960: bool,
    pub multi_pv: usize,
    pub threads: usize,
    pub stop: Arc<AtomicBool>,
    pub active: Option<IterativeSession>,
    pub magic_ms: f64,
    pub synth_ms: f64,
}

impl UciEngine {
    pub fn new(default_hash_mb: usize) -> Self {
        let t0 = Clock::now();
        let _ = attacks::tables();
        let magic_ms = t0.elapsed_secs_f64() * 1000.0;
        let t1 = Clock::now();
        let _ = eval::evaluator();
        let synth_ms = t1.elapsed_secs_f64() * 1000.0;

        let board = Board::startpos();
        let rep_hashes = vec![board.hash];
        Self {
            tt: Arc::new(TranspositionTable::new(default_hash_mb)),
            pool: SearchPool::new(1),
            tt_age: 0,
            params: SearchParams::default(),
            board,
            rep_hashes,
            chess960: false,
            multi_pv: 1,
            threads: 1,
            stop: Arc::new(AtomicBool::new(false)),
            active: None,
            magic_ms,
            synth_ms,
        }
    }

    pub fn handle_position(&mut self, tokens: &[&str]) {
        if tokens.is_empty() {
            return;
        }
        let mut idx = 0;
        if tokens[0] == "startpos" {
            self.board = Board::from_fen_mode(STARTPOS_FEN, self.chess960).expect("valid startpos");
            idx = 1;
        } else if tokens[0] == "fen" {
            idx = 1;
            let mut fen_parts = Vec::new();
            while idx < tokens.len() && tokens[idx] != "moves" {
                fen_parts.push(tokens[idx]);
                idx += 1;
            }
            if let Ok(b) = Board::from_fen_mode(&fen_parts.join(" "), self.chess960) {
                self.board = b;
            }
        }

        self.rep_hashes.clear();
        self.rep_hashes.push(self.board.hash);

        if idx < tokens.len() && tokens[idx] == "moves" {
            for m in &tokens[(idx + 1)..] {
                if !parse_and_make_uci_move(&mut self.board, m) {
                    emit_line(&format!("info string illegal move ignored: {m}"));
                    break;
                }
                self.rep_hashes.push(self.board.hash);
            }
        }
    }

    pub fn parse_go_limits(&self, tokens: &[&str]) -> SearchLimits {
        let mut limits = SearchLimits {
            params: self.params,
            multi_pv: self.multi_pv,
            ..SearchLimits::default()
        };
        let mut wtime = None::<u64>;
        let mut btime = None::<u64>;
        let mut winc = 0u64;
        let mut binc = 0u64;
        let mut movestogo = None::<u64>;
        let mut movetime = None::<u64>;
        let mut infinite = false;

        let mut i = 0;
        while i < tokens.len() {
            match tokens[i] {
                "depth" if i + 1 < tokens.len() => {
                    limits.max_depth = tokens[i + 1].parse().unwrap_or(64);
                    i += 2;
                }
                "nodes" if i + 1 < tokens.len() => {
                    limits.max_nodes = tokens[i + 1].parse().unwrap_or(u64::MAX);
                    i += 2;
                }
                "movetime" if i + 1 < tokens.len() => {
                    movetime = tokens[i + 1].parse().ok();
                    i += 2;
                }
                "wtime" if i + 1 < tokens.len() => {
                    wtime = tokens[i + 1].parse().ok();
                    i += 2;
                }
                "btime" if i + 1 < tokens.len() => {
                    btime = tokens[i + 1].parse().ok();
                    i += 2;
                }
                "winc" if i + 1 < tokens.len() => {
                    winc = tokens[i + 1].parse().unwrap_or(0);
                    i += 2;
                }
                "binc" if i + 1 < tokens.len() => {
                    binc = tokens[i + 1].parse().unwrap_or(0);
                    i += 2;
                }
                "movestogo" if i + 1 < tokens.len() => {
                    movestogo = Some(tokens[i + 1].parse().unwrap_or(30).max(1));
                    i += 2;
                }
                "infinite" => {
                    infinite = true;
                    i += 1;
                }
                "ponder" => {
                    limits.pondering = true;
                    i += 1;
                }
                "searchmoves" => {
                    i += 1;
                    while i < tokens.len() {
                        if let Some(mv) = resolve_uci_move(&self.board, tokens[i]) {
                            limits.search_moves.push(mv);
                        }
                        i += 1;
                    }
                }
                _ => i += 1,
            }
        }

        if limits.pondering {
            limits.soft_ms = u64::MAX / 2;
            limits.hard_ms = u64::MAX / 2;
        } else if let Some(mt) = movetime {
            limits.soft_ms = mt;
            limits.hard_ms = mt;
        } else if !infinite {
            let (time_left, inc) = if self.board.side == Color::White {
                (wtime, winc)
            } else {
                (btime, binc)
            };
            if let Some(t) = time_left {
                let overhead = 15u64.min(t / 3);
                let safe_t = t.saturating_sub(overhead).max(1);
                let np_cnt = (self.board.pieces[0][1]
                    | self.board.pieces[0][2]
                    | self.board.pieces[0][3]
                    | self.board.pieces[0][4]
                    | self.board.pieces[1][1]
                    | self.board.pieces[1][2]
                    | self.board.pieces[1][3]
                    | self.board.pieces[1][4])
                    .count_ones() as u64;
                let mtg = movestogo.unwrap_or_else(|| {
                    if np_cnt <= 4 {
                        20
                    } else if np_cnt <= 10 {
                        24
                    } else {
                        28
                    }
                });
                let alloc = (safe_t / mtg) + (inc * 4 / 5);
                limits.soft_ms = alloc.min(safe_t * 35 / 100).max(1);
                limits.hard_ms = (alloc * 5 / 2).min(safe_t * 60 / 100).max(limits.soft_ms).min(safe_t);
            }
        }

        limits
    }

    pub fn handle_command(&mut self, line: &str) {
        let line = line.trim();
        if line.is_empty() {
            return;
        }
        let tokens: Vec<&str> = line.split_whitespace().collect();
        match tokens[0] {
            "uci" => {
                emit_line(&format!(
                    "id name Julia {}{}",
                    env!("CARGO_PKG_VERSION"),
                    if cfg!(feature = "q4") { " Q4" } else { "" }
                ));
                emit_line("id author Julia");
                emit_line("option name Hash type spin default 16 min 1 max 4096");
                emit_line("option name Threads type spin default 1 min 1 max 64");
                emit_line("option name MultiPV type spin default 1 min 1 max 256");
                emit_line("option name UCI_Chess960 type check default false");
                emit_line(&format!(
                    "info string init magic={:.2}ms synth={:.2}ms model={2}B (julia_{2}b.jnet)",
                    self.magic_ms,
                    self.synth_ms,
                    eval::MODEL_BYTES_LEN
                ));
                emit_line("uciok");
            }
            "isready" => emit_line("readyok"),
            "setoption" => {
                if tokens.len() >= 5 && tokens[1] == "name" && tokens[3] == "value" {
                    let name = tokens[2].to_ascii_lowercase();
                    let raw_val = tokens[4];
                    if name == "hash" {
                        if let Ok(mb) = raw_val.parse::<usize>() {
                            self.tt = Arc::new(TranspositionTable::new(mb.clamp(1, 4096)));
                        }
                    } else if name == "threads" {
                        if let Ok(t) = raw_val.parse::<usize>() {
                            self.threads = if cfg!(target_arch = "wasm32") { 1 } else { t.clamp(1, 64) };
                            self.pool.resize(self.threads);
                        }
                    } else if name == "multipv" {
                        if let Ok(mpv) = raw_val.parse::<usize>() {
                            self.multi_pv = mpv.clamp(1, 256);
                        }
                    } else if name == "uci_chess960" {
                        self.chess960 = raw_val.eq_ignore_ascii_case("true");
                        self.board.chess960 = self.chess960;
                    } else if let Ok(v) = raw_val.parse::<i32>() {
                        match name.as_str() {
                            "rfp" => self.params.rfp_mult = v.clamp(40, 140),
                            "rfpimp" => self.params.rfp_imp = v.clamp(0, 60),
                            "razor" => self.params.razor_mult = v.clamp(120, 400),
                            "probcut" => self.params.prob_margin = v.clamp(100, 350),
                            "futility" => self.params.fut_mult = v.clamp(60, 200),
                            "seeq" => self.params.see_quiet = v.clamp(15, 90),
                            "seec" => self.params.see_cap = v.clamp(40, 160),
                            "histprune" => self.params.hist_prune = v.clamp(1500, 8192),
                            "lmrdiv" => self.params.lmr_div_x100 = v.clamp(140, 320),
                            "corrdiv" => self.params.corr_div = v.clamp(128, 512),
                            _ => {}
                        }
                    }
                }
            }
            "ucinewgame" => {
                self.board = Board::from_fen_mode(STARTPOS_FEN, self.chess960).expect("valid startpos");
                self.rep_hashes.clear();
                self.rep_hashes.push(self.board.hash);
                self.tt.clear();
                self.pool.clear();
            }
            "position" => self.handle_position(&tokens[1..]),
            "eval" => {
                let s = eval::evaluator().evaluate(&self.board);
                emit_line(&format!("info string static eval (STM): {s} cp"));
            }
            "stop" => self.stop.store(true, Ordering::Relaxed),
            "ponderhit" => {
                if let Some(ref mut session) = self.active {
                    session.set_ponderhit();
                }
            }
            _ => {}
        }
    }

    pub fn start_step_search(&mut self, go_tokens: &[&str]) {
        if let Some(old) = self.active.take() {
            let (_, _, w, _, _, _, _) = old.finish();
            self.pool.put_worker(0, w);
        }
        self.stop.store(false, Ordering::Relaxed);
        self.tt_age = self.tt_age.wrapping_add(1);
        let limits = self.parse_go_limits(go_tokens);
        let mut w = self.pool.take_worker(0);
        w.age_for_next_move();
        let searcher = Searcher::new(
            Arc::clone(&self.tt),
            w,
            Arc::clone(&self.stop),
            Arc::new(AtomicU64::new(0)),
            0,
            self.tt_age,
            limits,
            self.rep_hashes.clone(),
        );
        let mut session = IterativeSession::new(searcher, self.board.clone(), true);
        // Immediate terminal position check so caller doesn't even wait a tick.
        if self.board.side == Color::White || self.board.side == Color::Black {
            if session.step() {
                self.active = Some(session);
                return;
            }
        }
        let report_nodes = session.searcher.limits.max_nodes != u64::MAX;
        let (best, _, returned_w, _, _, _, nodes) = session.finish();
        self.pool.put_worker(0, returned_w);
        if report_nodes {
            emit_line(&format!("info nodes {nodes}"));
        }
        emit_line(&format!(
            "bestmove {}",
            best.to_uci_mode(self.board.chess960, self.board.castle_rook_sq)
        ));
    }

    pub fn step_search(&mut self) -> bool {
        let Some(ref mut session) = self.active else {
            return false;
        };
        if self.stop.load(Ordering::Relaxed) || !session.step() {
            let finished = self.active.take().unwrap();
            let report_nodes = finished.searcher.limits.max_nodes != u64::MAX;
            let (best, _, returned_w, _, _, _, nodes) = finished.finish();
            self.pool.put_worker(0, returned_w);
            if report_nodes {
                emit_line(&format!("info nodes {nodes}"));
            }
            emit_line(&format!(
                "bestmove {}",
                best.to_uci_mode(self.board.chess960, self.board.castle_rook_sq)
            ));
            return false;
        }
        true
    }
}

#[cfg(target_arch = "wasm32")]
mod wasm_abi {
    use super::*;
    use std::cell::UnsafeCell;

    struct SingleThreadEngine(UnsafeCell<Option<UciEngine>>);
    unsafe impl Sync for SingleThreadEngine {}

    static ENGINE: SingleThreadEngine = SingleThreadEngine(UnsafeCell::new(None));

    fn with_engine<R>(f: impl FnOnce(&mut UciEngine) -> R) -> R {
        unsafe {
            let slot = &mut *ENGINE.0.get();
            let eng = slot.get_or_insert_with(|| UciEngine::new(16));
            f(eng)
        }
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn julia_init() {
        with_engine(|_| {});
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn julia_alloc(size: usize) -> *mut u8 {
        let mut buf = Vec::<u8>::with_capacity(size);
        let ptr = buf.as_mut_ptr();
        std::mem::forget(buf);
        ptr
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn julia_free(ptr: *mut u8, cap: usize) {
        if !ptr.is_null() && cap > 0 {
            unsafe {
                drop(Vec::from_raw_parts(ptr, 0, cap));
            }
        }
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn julia_cmd(ptr: *const u8, len: usize) {
        let slice = unsafe { std::slice::from_raw_parts(ptr, len) };
        if let Ok(line) = std::str::from_utf8(slice) {
            with_engine(|eng| eng.handle_command(line));
        }
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn julia_go_start(ptr: *const u8, len: usize) -> i32 {
        let slice = unsafe { std::slice::from_raw_parts(ptr, len) };
        let Ok(line) = std::str::from_utf8(slice) else {
            return 0;
        };
        let tokens: Vec<&str> = line.split_whitespace().collect();
        if tokens.first() != Some(&"go") {
            return 0;
        }
        with_engine(|eng| {
            eng.start_step_search(&tokens[1..]);
            if eng.active.is_some() { 1 } else { 0 }
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn julia_go_step() -> i32 {
        with_engine(|eng| if eng.step_search() { 1 } else { 0 })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::PieceType;
    use search::search_smp;

    #[test]
    fn test_chess960_castling_and_uci_format() {
        let _ = attacks::tables();
        // Position where White king is on f1, rook on g1 (Shredder FEN FG -> castling moves k to g1, r to f1 -> f1g1)
        let fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBB1KR1 w GQkq - 0 1";
        let mut b = Board::from_fen_mode(fen, true).unwrap();
        let orig_hash = b.hash;
        let orig_occ = b.all_occ;
        assert_eq!(b.castle_rook_sq[0], 6); // g1
        assert!(parse_and_make_uci_move(&mut b, "f1g1"));
        assert_eq!(b.king_sq(Color::White), 6); // g1
        assert_ne!((b.pieces[0][PieceType::Rook.index()] >> 5) & 1, 0); // rook on f1
        let castled_mv = b.history.len();
        assert_eq!(castled_mv, 1);
        // Unmake restores exact board state when king destination overlapped original rook square.
        let mut list = MoveList::new();
        let mut b2 = Board::from_fen_mode(fen, true).unwrap();
        generate_pseudo_legal(&b2, &mut list);
        let c_mv = (0..list.len)
            .map(|i| list.moves[i])
            .find(|m| m.to_uci_mode(true, b2.castle_rook_sq) == "f1g1")
            .unwrap();
        assert!(b2.make_move(c_mv));
        b2.unmake_move(c_mv);
        assert_eq!(b2.hash, orig_hash);
        assert_eq!(b2.all_occ, orig_occ);
        assert_eq!(b2.pieces[1][PieceType::Rook.index()], b.pieces[1][PieceType::Rook.index()]);
    }

    #[test]
    fn test_multipv_and_searchmoves() {
        let mut eng = UciEngine::new(16);
        eng.handle_command("setoption name MultiPV value 3");
        eng.handle_command("position startpos");
        let limits = eng.parse_go_limits(&["depth", "4", "searchmoves", "e2e4", "d2d4"]);
        assert_eq!(limits.multi_pv, 3);
        assert_eq!(limits.search_moves.len(), 2);
        let (mv, _, _) = search_smp(
            &eng.tt,
            &mut eng.pool,
            &eng.board,
            Arc::clone(&eng.stop),
            1,
            limits,
            &eng.rep_hashes,
            1,
            false,
        );
        let uci = mv.to_uci();
        assert!(uci == "e2e4" || uci == "d2d4", "unexpected move {uci}");
    }

    #[test]
    fn test_terminal_checkmate_returns_null_move() {
        let mut eng = UciEngine::new(16);
        // Fool's mate
        eng.handle_command("position startpos moves f2f3 e7e5 g2g4 d8h4");
        let limits = eng.parse_go_limits(&["depth", "4"]);
        let (mv, score, _) = search_smp(
            &eng.tt,
            &mut eng.pool,
            &eng.board,
            Arc::clone(&eng.stop),
            1,
            limits,
            &eng.rep_hashes,
            1,
            false,
        );
        assert_eq!(mv, Move::NULL);
        assert_eq!(mv.to_uci(), "(none)");
        assert_eq!(score, -tt::MATE_SCORE);
    }

    #[test]
    fn test_step_search_stops_cooperatively() {
        let mut eng = UciEngine::new(16);
        eng.handle_command("position startpos");
        eng.start_step_search(&["ponder", "depth", "20"]);
        assert!(eng.active.is_some());
        assert!(eng.step_search());
        eng.handle_command("stop");
        assert!(!eng.step_search());
        assert!(eng.active.is_none());
    }
}
