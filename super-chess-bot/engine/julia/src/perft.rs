//! Perft move generation verification & benchmarking.

use crate::board::Board;
use crate::movegen::{generate_pseudo_legal, MoveList};

pub fn perft(board: &mut Board, depth: u32) -> u64 {
    if depth == 0 {
        return 1;
    }

    let mut list = MoveList::new();
    generate_pseudo_legal(board, &mut list);

    let mut nodes = 0u64;
    for i in 0..list.len {
        let mv = list.moves[i];
        if board.make_move(mv) {
            nodes += if depth == 1 { 1 } else { perft(board, depth - 1) };
            board.unmake_move(mv);
        }
    }
    nodes
}

pub fn divide(board: &mut Board, depth: u32) -> u64 {
    let mut list = MoveList::new();
    generate_pseudo_legal(board, &mut list);
    let mut total = 0u64;
    for i in 0..list.len {
        let mv = list.moves[i];
        if board.make_move(mv) {
            let n = if depth <= 1 { 1 } else { perft(board, depth - 1) };
            board.unmake_move(mv);
            println!("{}: {}", mv.to_uci(), n);
            total += n;
        }
    }
    println!("\nNodes searched: {total}");
    total
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::attacks;

    #[test]
    fn test_magic_tables_match_slow_raycast() {
        let _ = attacks::tables();
        for sq in 0..64 {
            let rmask = attacks::rook_mask(sq);
            let mut sub = 0u64;
            loop {
                assert_eq!(attacks::rook_attacks(sq, sub), attacks::rook_attacks_slow(sq, sub));
                sub = sub.wrapping_sub(rmask) & rmask;
                if sub == 0 { break; }
            }
            let bmask = attacks::bishop_mask(sq);
            let mut sub = 0u64;
            loop {
                assert_eq!(attacks::bishop_attacks(sq, sub), attacks::bishop_attacks_slow(sq, sub));
                sub = sub.wrapping_sub(bmask) & bmask;
                if sub == 0 { break; }
            }
        }
    }

    #[test]
    fn test_perft_suite_and_zobrist_consistency() {
        let cases = [
            // Startpos
            ("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 5, 4_865_609u64),
            // KiwiPete
            ("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 4, 4_085_603u64),
            // Position 3 (EP & pins)
            ("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 5, 674_624u64),
            // Position 4 (promotions & castling)
            ("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 4, 422_333u64),
            // Position 5
            ("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 4, 2_103_487u64),
            // Position 6
            ("r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10", 4, 3_894_594u64),
        ];

        for (fen, depth, expected) in cases {
            let mut board = Board::from_fen(fen).unwrap();
            let orig_hash = board.hash;
            let nodes = perft(&mut board, depth);
            assert_eq!(nodes, expected, "Perft mismatch on {fen} depth {depth}");
            assert_eq!(board.hash, orig_hash, "Hash corrupted after perft");
            let (eh, eph, enph) = board.compute_hashes();
            assert_eq!(board.hash, eh, "Hash recompute mismatch");
            assert_eq!(board.pawn_hash, eph, "Pawn hash mismatch");
            assert_eq!(board.non_pawn_hash, enph, "Non-pawn hash mismatch");
        }

        fn verify_hashes(board: &mut Board, depth: u32) {
            let (eh, eph, enph) = board.compute_hashes();
            assert_eq!(board.hash, eh, "hash mismatch");
            assert_eq!(board.pawn_hash, eph, "pawn_hash mismatch");
            assert_eq!(board.non_pawn_hash, enph, "non_pawn_hash mismatch");
            if depth == 0 { return; }
            let mut list = MoveList::new();
            generate_pseudo_legal(board, &mut list);
            for i in 0..list.len {
                let mv = list.moves[i];
                if board.make_move(mv) {
                    verify_hashes(board, depth - 1);
                    board.unmake_move(mv);
                }
            }
        }
        for fen in [
            "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
            "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1",
            "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1",
        ] {
            let mut b = Board::from_fen(fen).unwrap();
            verify_hashes(&mut b, 2);
        }
    }
}
