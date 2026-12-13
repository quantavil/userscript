//! Bitboard board representation, incremental Zobrist hashing, and make/unmake.

use crate::attacks::{bishop_attacks, king_attacks, knight_attacks, pawn_attacks, rook_attacks};
use crate::types::{
    pop_lsb, sq_from_str, Color, Move, PieceType, CASTLE_BK, CASTLE_BQ, CASTLE_WK, CASTLE_WQ,
};
use crate::zobrist::ZOBRIST;

pub const STARTPOS_FEN: &str = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

#[derive(Copy, Clone)]
pub struct Undo {
    pub castle: u8,
    pub ep_sq: Option<u8>,
    pub halfmove: u16,
    pub captured: Option<PieceType>,
    pub hash: u64,
    pub pawn_hash: u64,
    pub non_pawn_hash: [u64; 2],
}

#[derive(Clone)]
pub struct Board {
    pub pieces: [[u64; 6]; 2],
    pub occ: [u64; 2],
    pub all_occ: u64,
    pub mailbox: [Option<(Color, PieceType)>; 64],
    pub side: Color,
    pub castle: u8,
    pub castle_rook_sq: [u8; 4],
    pub chess960: bool,
    pub ep_sq: Option<u8>,
    pub halfmove: u16,
    pub fullmove: u16,
    pub hash: u64,
    pub pawn_hash: u64,
    pub non_pawn_hash: [u64; 2],
    pub history: Vec<Undo>,
}

impl Board {
    pub fn empty() -> Self {
        Self {
            pieces: [[0u64; 6]; 2],
            occ: [0u64; 2],
            all_occ: 0,
            mailbox: [None; 64],
            side: Color::White,
            castle: 0,
            castle_rook_sq: [7, 0, 63, 56],
            chess960: false,
            ep_sq: None,
            halfmove: 0,
            fullmove: 1,
            hash: 0,
            pawn_hash: 0,
            non_pawn_hash: [0u64; 2],
            history: Vec::with_capacity(256),
        }
    }

    pub fn startpos() -> Self {
        Self::from_fen(STARTPOS_FEN).expect("valid startpos FEN")
    }

    pub fn from_fen(fen: &str) -> Result<Self, String> {
        Self::from_fen_mode(fen, false)
    }

    pub fn from_fen_mode(fen: &str, chess960: bool) -> Result<Self, String> {
        let parts: Vec<&str> = fen.split_whitespace().collect();
        if parts.len() < 4 {
            return Err("FEN must have at least 4 fields".to_string());
        }

        let mut b = Self::empty();
        b.chess960 = chess960;
        let mut rank: i32 = 7;
        let mut file: i32 = 0;

        for ch in parts[0].chars() {
            if ch == '/' {
                if file != 8 || rank <= 0 {
                    return Err("Invalid rank in FEN".to_string());
                }
                rank -= 1;
                file = 0;
            } else if let Some(d) = ch.to_digit(10) {
                file += d as i32;
                if file > 8 {
                    return Err("Invalid empty count in FEN".to_string());
                }
            } else if let Some((c, p)) = PieceType::from_char(ch) {
                if !(0..8).contains(&rank) || !(0..8).contains(&file) {
                    return Err("Square out of bounds in FEN".to_string());
                }
                let sq = (rank * 8 + file) as usize;
                b.put_piece(c, p, sq);
                file += 1;
            } else {
                return Err(format!("Unexpected char '{ch}' in FEN"));
            }
        }
        if rank != 0 || file != 8 {
            return Err("Incomplete board in FEN".to_string());
        }

        b.side = match parts[1] {
            "w" => Color::White,
            "b" => Color::Black,
            other => return Err(format!("Invalid side '{other}'")),
        };

        let wk_sq = if b.pieces[0][PieceType::King.index()] != 0 {
            b.king_sq(Color::White)
        } else {
            4
        };
        let bk_sq = if b.pieces[1][PieceType::King.index()] != 0 {
            b.king_sq(Color::Black)
        } else {
            60
        };
        let find_outer_rook = |color: Color, kingside: bool| -> Option<u8> {
            let base = if color == Color::White { 0usize } else { 56usize };
            let ksq = if color == Color::White { wk_sq } else { bk_sq };
            let rooks = b.pieces[color.index()][PieceType::Rook.index()];
            let iter: Box<dyn Iterator<Item = usize>> = if kingside {
                Box::new((base..base + 8).rev())
            } else {
                Box::new(base..base + 8)
            };
            for sq in iter {
                if ((rooks >> sq) & 1) != 0 && ((kingside && sq > ksq) || (!kingside && sq < ksq)) {
                    return Some(sq as u8);
                }
            }
            None
        };

        if parts[2] != "-" {
            for ch in parts[2].chars() {
                match ch {
                    'K' => {
                        if let Some(rsq) = find_outer_rook(Color::White, true) {
                            b.castle |= CASTLE_WK;
                            b.castle_rook_sq[0] = rsq;
                        }
                    }
                    'Q' => {
                        if let Some(rsq) = find_outer_rook(Color::White, false) {
                            b.castle |= CASTLE_WQ;
                            b.castle_rook_sq[1] = rsq;
                        }
                    }
                    'k' => {
                        if let Some(rsq) = find_outer_rook(Color::Black, true) {
                            b.castle |= CASTLE_BK;
                            b.castle_rook_sq[2] = rsq;
                        }
                    }
                    'q' => {
                        if let Some(rsq) = find_outer_rook(Color::Black, false) {
                            b.castle |= CASTLE_BQ;
                            b.castle_rook_sq[3] = rsq;
                        }
                    }
                    'A'..='H' => {
                        let rsq = (ch as u8 - b'A') as usize;
                        if rsq > wk_sq {
                            b.castle |= CASTLE_WK;
                            b.castle_rook_sq[0] = rsq as u8;
                        } else if rsq < wk_sq {
                            b.castle |= CASTLE_WQ;
                            b.castle_rook_sq[1] = rsq as u8;
                        }
                    }
                    'a'..='h' => {
                        let rsq = 56 + (ch as u8 - b'a') as usize;
                        if rsq > bk_sq {
                            b.castle |= CASTLE_BK;
                            b.castle_rook_sq[2] = rsq as u8;
                        } else if rsq < bk_sq {
                            b.castle |= CASTLE_BQ;
                            b.castle_rook_sq[3] = rsq as u8;
                        }
                    }
                    other => return Err(format!("Invalid castling flag '{other}'")),
                }
            }
        }

        if parts[3] != "-" {
            b.ep_sq = Some(sq_from_str(parts[3]).ok_or_else(|| "Invalid EP square".to_string())?);
        }

        if parts.len() >= 5 {
            b.halfmove = parts[4].parse().unwrap_or(0);
        }
        if parts.len() >= 6 {
            b.fullmove = parts[5].parse().unwrap_or(1);
        }

        let (h, ph, nph) = b.compute_hashes();
        b.hash = h;
        b.pawn_hash = ph;
        b.non_pawn_hash = nph;
        Ok(b)
    }

    pub fn compute_hashes(&self) -> (u64, u64, [u64; 2]) {
        let mut h = 0u64;
        let mut ph = 0u64;
        let mut nph = [0u64; 2];
        for c_idx in 0..2 {
            for p_idx in 0..6 {
                let mut bb = self.pieces[c_idx][p_idx];
                while bb != 0 {
                    let sq = pop_lsb(&mut bb);
                    let z = ZOBRIST.piece[c_idx][p_idx][sq];
                    h ^= z;
                    if p_idx == PieceType::Pawn.index() {
                        ph ^= z;
                    } else {
                        nph[c_idx] ^= z;
                    }
                }
            }
        }
        h ^= ZOBRIST.castle[self.castle as usize];
        if let Some(ep) = self.ep_sq {
            h ^= ZOBRIST.ep_file[(ep % 8) as usize];
        }
        if self.side == Color::Black {
            h ^= ZOBRIST.side;
        }
        (h, ph, nph)
    }

    #[inline(always)]
    fn put_piece(&mut self, c: Color, p: PieceType, sq: usize) {
        let bit = 1u64 << sq;
        self.pieces[c.index()][p.index()] |= bit;
        self.occ[c.index()] |= bit;
        self.all_occ |= bit;
        self.mailbox[sq] = Some((c, p));
    }

    #[inline(always)]
    fn remove_piece(&mut self, c: Color, p: PieceType, sq: usize) {
        let bit = 1u64 << sq;
        self.pieces[c.index()][p.index()] &= !bit;
        self.occ[c.index()] &= !bit;
        self.all_occ &= !bit;
        self.mailbox[sq] = None;
    }

    #[inline(always)]
    fn move_piece(&mut self, c: Color, p: PieceType, from: usize, to: usize) {
        let mask = (1u64 << from) | (1u64 << to);
        self.pieces[c.index()][p.index()] ^= mask;
        self.occ[c.index()] ^= mask;
        self.all_occ ^= mask;
        self.mailbox[from] = None;
        self.mailbox[to] = Some((c, p));
    }

    #[inline(always)]
    pub fn king_sq(&self, c: Color) -> usize {
        self.pieces[c.index()][PieceType::King.index()].trailing_zeros() as usize
    }

    #[inline(always)]
    pub fn is_square_attacked(&self, sq: usize, by: Color) -> bool {
        let b = by.index();
        let opp_pawns = self.pieces[b][PieceType::Pawn.index()];
        if (pawn_attacks(by.flip(), sq) & opp_pawns) != 0 {
            return true;
        }
        if (knight_attacks(sq) & self.pieces[b][PieceType::Knight.index()]) != 0 {
            return true;
        }
        if (king_attacks(sq) & self.pieces[b][PieceType::King.index()]) != 0 {
            return true;
        }
        let bishops_queens = self.pieces[b][PieceType::Bishop.index()] | self.pieces[b][PieceType::Queen.index()];
        if (bishop_attacks(sq, self.all_occ) & bishops_queens) != 0 {
            return true;
        }
        let rooks_queens = self.pieces[b][PieceType::Rook.index()] | self.pieces[b][PieceType::Queen.index()];
        if (rook_attacks(sq, self.all_occ) & rooks_queens) != 0 {
            return true;
        }
        false
    }

    #[inline(always)]
    pub fn in_check(&self, c: Color) -> bool {
        self.is_square_attacked(self.king_sq(c), c.flip())
    }

    /// Make a pseudo-legal move. Returns `false` (and auto-unmakes) if illegal (leaves own king in check).
    pub fn make_move(&mut self, mv: Move) -> bool {
        let us = self.side;
        let them = us.flip();
        let from = mv.from();
        let to = mv.to();
        let flag = mv.flag();

        let (_, piece) = self.mailbox[from].expect("missing moving piece");
        let captured = if flag == Move::FLAG_EP {
            Some(PieceType::Pawn)
        } else if flag == Move::FLAG_KING_CASTLE || flag == Move::FLAG_QUEEN_CASTLE {
            None
        } else {
            self.mailbox[to].map(|(_, p)| p)
        };

        self.history.push(Undo {
            castle: self.castle,
            ep_sq: self.ep_sq,
            halfmove: self.halfmove,
            captured,
            hash: self.hash,
            pawn_hash: self.pawn_hash,
            non_pawn_hash: self.non_pawn_hash,
        });

        let mut h = self.hash;
        let mut ph = self.pawn_hash;
        let mut nph = self.non_pawn_hash;
        if let Some(ep) = self.ep_sq {
            h ^= ZOBRIST.ep_file[(ep % 8) as usize];
            self.ep_sq = None;
        }

        self.halfmove = if piece == PieceType::Pawn || captured.is_some() {
            0
        } else {
            self.halfmove + 1
        };

        // Remove captured piece (if any)
        if let Some(cap) = captured {
            let cap_sq = if flag == Move::FLAG_EP {
                if us == Color::White { to - 8 } else { to + 8 }
            } else {
                to
            };
            self.remove_piece(them, cap, cap_sq);
            let z = ZOBRIST.piece[them.index()][cap.index()][cap_sq];
            h ^= z;
            if cap == PieceType::Pawn {
                ph ^= z;
            } else {
                nph[them.index()] ^= z;
            }
        }

        // Move or promote moving piece (castling updates both king & rook cleanly even on overlapping squares)
        match flag {
            Move::FLAG_KING_CASTLE | Move::FLAG_QUEEN_CASTLE => {
                let is_king_side = flag == Move::FLAG_KING_CASTLE;
                let (r_idx, r_to) = match (us, is_king_side) {
                    (Color::White, true) => (0, 5usize),
                    (Color::White, false) => (1, 3usize),
                    (Color::Black, true) => (2, 61usize),
                    (Color::Black, false) => (3, 59usize),
                };
                let r_from = self.castle_rook_sq[r_idx] as usize;
                self.remove_piece(us, PieceType::King, from);
                self.remove_piece(us, PieceType::Rook, r_from);
                self.put_piece(us, PieceType::King, to);
                self.put_piece(us, PieceType::Rook, r_to);
                let zk = ZOBRIST.piece[us.index()][PieceType::King.index()][from]
                    ^ ZOBRIST.piece[us.index()][PieceType::King.index()][to];
                let zr = ZOBRIST.piece[us.index()][PieceType::Rook.index()][r_from]
                    ^ ZOBRIST.piece[us.index()][PieceType::Rook.index()][r_to];
                h ^= zk ^ zr;
                nph[us.index()] ^= zk ^ zr;
            }
            _ => {
                if mv.is_promotion() {
                    let promo = mv.promo_piece();
                    self.remove_piece(us, PieceType::Pawn, from);
                    self.put_piece(us, promo, to);
                    let zp = ZOBRIST.piece[us.index()][PieceType::Pawn.index()][from];
                    let zq = ZOBRIST.piece[us.index()][promo.index()][to];
                    h ^= zp ^ zq;
                    ph ^= zp;
                    nph[us.index()] ^= zq;
                } else {
                    self.move_piece(us, piece, from, to);
                    let z = ZOBRIST.piece[us.index()][piece.index()][from] ^ ZOBRIST.piece[us.index()][piece.index()][to];
                    h ^= z;
                    if piece == PieceType::Pawn {
                        ph ^= z;
                    } else {
                        nph[us.index()] ^= z;
                    }
                }
                if flag == Move::FLAG_DOUBLE_PUSH {
                    let ep = if us == Color::White { from + 8 } else { from - 8 } as u8;
                    self.ep_sq = Some(ep);
                    h ^= ZOBRIST.ep_file[(ep % 8) as usize];
                }
            }
        }

        // Update castling rights
        if self.castle != 0 {
            let old_castle = self.castle;
            if piece == PieceType::King {
                self.castle &= if us == Color::White {
                    !(CASTLE_WK | CASTLE_WQ)
                } else {
                    !(CASTLE_BK | CASTLE_BQ)
                };
            }
            for (i, &bit) in [CASTLE_WK, CASTLE_WQ, CASTLE_BK, CASTLE_BQ].iter().enumerate() {
                if (self.castle & bit) != 0
                    && (from == self.castle_rook_sq[i] as usize || to == self.castle_rook_sq[i] as usize)
                {
                    self.castle &= !bit;
                }
            }
            if self.castle != old_castle {
                h ^= ZOBRIST.castle[old_castle as usize];
                h ^= ZOBRIST.castle[self.castle as usize];
            }
        }

        self.side = them;
        h ^= ZOBRIST.side;
        self.hash = h;
        self.pawn_hash = ph;
        self.non_pawn_hash = nph;
        if us == Color::Black {
            self.fullmove += 1;
        }

        if self.in_check(us) {
            self.unmake_move(mv);
            return false;
        }
        true
    }

    pub fn unmake_move(&mut self, mv: Move) {
        let undo = self.history.pop().expect("empty undo stack");
        self.side = self.side.flip();
        let us = self.side;
        let them = us.flip();
        if us == Color::Black {
            self.fullmove -= 1;
        }

        let from = mv.from();
        let to = mv.to();
        let flag = mv.flag();

        match flag {
            Move::FLAG_KING_CASTLE | Move::FLAG_QUEEN_CASTLE => {
                let is_king_side = flag == Move::FLAG_KING_CASTLE;
                let (r_idx, r_to) = match (us, is_king_side) {
                    (Color::White, true) => (0, 5usize),
                    (Color::White, false) => (1, 3usize),
                    (Color::Black, true) => (2, 61usize),
                    (Color::Black, false) => (3, 59usize),
                };
                let r_from = self.castle_rook_sq[r_idx] as usize;
                self.remove_piece(us, PieceType::King, to);
                self.remove_piece(us, PieceType::Rook, r_to);
                self.put_piece(us, PieceType::King, from);
                self.put_piece(us, PieceType::Rook, r_from);
            }
            _ => {
                if mv.is_promotion() {
                    let promo = mv.promo_piece();
                    self.remove_piece(us, promo, to);
                    self.put_piece(us, PieceType::Pawn, from);
                } else {
                    let (_, piece) = self.mailbox[to].expect("missing moved piece on unmake");
                    self.move_piece(us, piece, to, from);
                }
            }
        }

        if let Some(cap) = undo.captured {
            let cap_sq = if flag == Move::FLAG_EP {
                if us == Color::White { to - 8 } else { to + 8 }
            } else {
                to
            };
            self.put_piece(them, cap, cap_sq);
        }

        self.castle = undo.castle;
        self.ep_sq = undo.ep_sq;
        self.halfmove = undo.halfmove;
        self.hash = undo.hash;
        self.pawn_hash = undo.pawn_hash;
        self.non_pawn_hash = undo.non_pawn_hash;
    }

    pub fn make_null_move(&mut self) -> Option<u8> {
        let old_ep = self.ep_sq;
        if let Some(ep) = old_ep {
            self.hash ^= ZOBRIST.ep_file[(ep % 8) as usize];
            self.ep_sq = None;
        }
        self.side = self.side.flip();
        self.hash ^= ZOBRIST.side;
        old_ep
    }

    pub fn unmake_null_move(&mut self, old_ep: Option<u8>) {
        self.side = self.side.flip();
        self.hash ^= ZOBRIST.side;
        self.ep_sq = old_ep;
        if let Some(ep) = old_ep {
            self.hash ^= ZOBRIST.ep_file[(ep % 8) as usize];
        }
    }

    #[inline(always)]
    pub fn has_non_pawn_material(&self, c: Color) -> bool {
        let u = c.index();
        (self.occ[u] ^ self.pieces[u][PieceType::Pawn.index()] ^ self.pieces[u][PieceType::King.index()]) != 0
    }

    #[inline(always)]
    pub fn is_insufficient_material(&self) -> bool {
        if (self.pieces[0][0]
            | self.pieces[1][0]
            | self.pieces[0][3]
            | self.pieces[1][3]
            | self.pieces[0][4]
            | self.pieces[1][4])
            != 0
        {
            return false;
        }
        let knights = self.pieces[0][1] | self.pieces[1][1];
        let bishops = self.pieces[0][2] | self.pieces[1][2];
        if knights != 0 {
            bishops == 0 && knights.count_ones() == 1
        } else {
            const LIGHT_SQUARES: u64 = 0x55AA_55AA_55AA_55AA;
            (bishops & LIGHT_SQUARES) == 0 || (bishops & !LIGHT_SQUARES) == 0
        }
    }

    pub fn print_ascii(&self) {
        for r in (0..8).rev() {
            print!("{}  ", r + 1);
            for f in 0..8 {
                let sq = r * 8 + f;
                let ch = match self.mailbox[sq] {
                    Some((c, p)) => p.to_char(c),
                    None => '.',
                };
                print!("{ch} ");
            }
            println!();
        }
        println!("\n   a b c d e f g h");
        println!("Side: {:?}  Castle: {:04b}  Hash: {:#018x}", self.side, self.castle, self.hash);
    }
}
