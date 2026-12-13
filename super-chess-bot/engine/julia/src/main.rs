//! Julia Native UCI binary — delegates core UCI/search/eval to `julia` library.

use std::io::{self, BufRead, Write};
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Instant;

use julia::board::{Board, STARTPOS_FEN};
use julia::perft::divide;
use julia::search::{search_smp, SearchLimits};
use julia::UciEngine;

fn abort_active_search(handle: &mut Option<JoinHandle<()>>, stop: &Arc<std::sync::atomic::AtomicBool>) {
    if let Some(h) = handle.take() {
        stop.store(true, Ordering::Relaxed);
        let _ = h.join();
    }
}

fn main() {
    let engine = Arc::new(Mutex::new(UciEngine::new(64)));
    let mut active_search: Option<JoinHandle<()>> = None;

    let stdin = io::stdin();
    let mut stdout = io::stdout();

    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let tokens: Vec<&str> = line.split_whitespace().collect();

        match tokens[0] {
            "uci" | "isready" | "eval" => {
                engine.lock().unwrap().handle_command(line);
            }
            "setoption" | "ucinewgame" | "position" => {
                let stop = Arc::clone(&engine.lock().unwrap().stop);
                abort_active_search(&mut active_search, &stop);
                engine.lock().unwrap().handle_command(line);
            }
            "d" => engine.lock().unwrap().board.print_ascii(),
            "go" => {
                let stop = Arc::clone(&engine.lock().unwrap().stop);
                abort_active_search(&mut active_search, &stop);
                if tokens.len() >= 3 && tokens[1] == "perft" {
                    let d: u32 = tokens[2].parse().unwrap_or(1);
                    let start = Instant::now();
                    let mut b = engine.lock().unwrap().board.clone();
                    let nodes = divide(&mut b, d);
                    let secs = start.elapsed().as_secs_f64().max(1e-9);
                    println!("info string {:.2} M nodes/sec ({:.3} s)", (nodes as f64 / 1e6) / secs, secs);
                } else {
                    let eng_c = Arc::clone(&engine);
                    let go_tokens: Vec<String> = tokens[1..].iter().map(|s| (*s).to_string()).collect();
                    active_search = Some(std::thread::spawn(move || {
                        let (tt, stop, tt_age, limits, board, rep, threads, mut pool) = {
                            let mut g = eng_c.lock().unwrap();
                            g.stop.store(false, Ordering::Relaxed);
                            g.tt_age = g.tt_age.wrapping_add(1);
                            let refs: Vec<&str> = go_tokens.iter().map(|s| s.as_str()).collect();
                            let limits = g.parse_go_limits(&refs);
                            let p = std::mem::replace(&mut g.pool, julia::search::SearchPool::new(1));
                            (
                                Arc::clone(&g.tt),
                                Arc::clone(&g.stop),
                                g.tt_age,
                                limits,
                                g.board.clone(),
                                g.rep_hashes.clone(),
                                g.threads,
                                p,
                            )
                        };
                        let report_nodes = limits.max_nodes != u64::MAX;
                        let (best, _, nodes) = search_smp(&tt, &mut pool, &board, stop, tt_age, limits, &rep, threads, true);
                        eng_c.lock().unwrap().pool = pool;
                        if report_nodes {
                            println!("info nodes {nodes}");
                        }
                        println!("bestmove {}", best.to_uci_mode(board.chess960, board.castle_rook_sq));
                        let _ = io::stdout().flush();
                    }));
                }
            }
            "bench" => {
                let stop = Arc::clone(&engine.lock().unwrap().stop);
                abort_active_search(&mut active_search, &stop);
                let start = Instant::now();
                let mut g = engine.lock().unwrap();
                let mut total_nodes = 0u64;
                let fens = [
                    STARTPOS_FEN,
                    "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
                    "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10",
                ];
                g.tt.clear();
                g.pool.clear();
                let tt = Arc::clone(&g.tt);
                let params = g.params;
                let threads = g.threads;
                for fen in fens {
                    let b = Board::from_fen(fen).unwrap();
                    let mut lim = SearchLimits {
                        params,
                        ..SearchLimits::default()
                    };
                    lim.max_depth = 11;
                    g.tt_age = g.tt_age.wrapping_add(1);
                    g.stop.store(false, Ordering::Relaxed);
                    let tt_age = g.tt_age;
                    let stop_c = Arc::clone(&g.stop);
                    let (_, _, nodes) = search_smp(&tt, &mut g.pool, &b, stop_c, tt_age, lim, &[b.hash], threads, false);
                    total_nodes += nodes;
                }
                let secs = start.elapsed().as_secs_f64().max(1e-9);
                println!(
                    "bench depth 11 ({threads}T, 3 pos): {total_nodes} nodes in {secs:.3}s ({:.2} MN/s)",
                    (total_nodes as f64 / 1e6) / secs
                );
            }
            "stop" | "ponderhit" => engine.lock().unwrap().handle_command(line),
            "quit" => {
                let stop = Arc::clone(&engine.lock().unwrap().stop);
                abort_active_search(&mut active_search, &stop);
                break;
            }
            _ => {}
        }
        let _ = stdout.flush();
    }
    let stop = Arc::clone(&engine.lock().unwrap().stop);
    abort_active_search(&mut active_search, &stop);
}
