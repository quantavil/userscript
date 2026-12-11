//! Static Exchange Evaluation (SEE) with X-ray slider discovery.

use crate::attacks::{bishop_attacks, king_attacks, knight_attacks, pawn_attacks, rook_attacks};
use crate::board::Board;
use crate::types::{Color, Move, PieceType};

pub const SEE_VALUES: [i32; 6] = [100, 300, 320, 500, 900, 20_000];

#[inline(always)]
fn all_attackers(board: &Board, sq: usize, occ: u64) -> u64 {
    let w_pawns = board.pieces[0][0];
    let b_pawns = board.pieces[1][0];
    let knights = board.pieces[0][1] | board.pieces[1][1];
    let kings = board.pieces[0][5] | board.pieces[1][5];
    let diags = board.pieces[0][2] | board.pieces[1][2] | board.pieces[0][4] | board.pieces[1][4];
    let orths = board.pieces[0][3] | board.pieces[1][3] | board.pieces[0][4] | board.pieces[1][4];

    (pawn_attacks(Color::Black, sq) & w_pawns)
        | (pawn_attacks(Color::White, sq) & b_pawns)
        | (knight_attacks(sq) & knights)
        | (king_attacks(sq) & kings)
        | (bishop_attacks(sq, occ) & diags)
        | (rook_attacks(sq, occ) & orths)
}

/// Returns true if the Static Exchange Evaluation of `mv` is >= `threshold`.
pub fn see_ge(board: &Board, mv: Move, threshold: i32) -> bool {
    let from = mv.from();
    let to = mv.to();

    let cap_val = if mv.flag() == Move::FLAG_EP {
        100
    } else {
        board.mailbox[to].map(|(_, p)| SEE_VALUES[p.index()]).unwrap_or(0)
    };
    let promo_pt = mv.promo_piece();
    let promo_bonus = if mv.is_promotion() { SEE_VALUES[promo_pt.index()] - 100 } else { 0 };

    let mut swap = cap_val + promo_bonus - threshold;
    if swap < 0 {
        return false;
    }

    let final_pt = if mv.is_promotion() {
        promo_pt
    } else {
        board.mailbox[from].map(|(_, p)| p).unwrap_or(PieceType::Pawn)
    };
    swap = SEE_VALUES[final_pt.index()] - swap;
    if swap <= 0 {
        return true;
    }

    let mut occ = board.all_occ ^ (1u64 << from) ^ (1u64 << to);
    if mv.flag() == Move::FLAG_EP {
        let cap_sq = if board.side == Color::White { to - 8 } else { to + 8 };
        occ ^= 1u64 << cap_sq;
    }

    let diags = board.pieces[0][2] | board.pieces[1][2] | board.pieces[0][4] | board.pieces[1][4];
    let orths = board.pieces[0][3] | board.pieces[1][3] | board.pieces[0][4] | board.pieces[1][4];
    let mut attackers = all_attackers(board, to, occ) & occ;

    let mut side = board.side.flip();
    let mut res = 1; // 1 = original mover side currently winning

    loop {
        let side_attackers = attackers & board.occ[side.index()];
        if side_attackers == 0 {
            break;
        }

        // Pick least valuable attacker
        let mut chosen_pt = PieceType::King;
        let mut lva_bb = 0u64;
        for pt in PieceType::ALL {
            let bb = side_attackers & board.pieces[side.index()][pt.index()];
            if bb != 0 {
                chosen_pt = pt;
                lva_bb = bb & bb.wrapping_neg();
                break;
            }
        }

        res ^= 1;
        swap = SEE_VALUES[chosen_pt.index()] - swap;
        if swap < res {
            break;
        }

        occ ^= lva_bb;
        if matches!(chosen_pt, PieceType::Pawn | PieceType::Bishop | PieceType::Queen) {
            attackers |= bishop_attacks(to, occ) & diags;
        }
        if matches!(chosen_pt, PieceType::Rook | PieceType::Queen) {
            attackers |= rook_attacks(to, occ) & orths;
        }
        attackers &= occ;
        side = side.flip();
    }

    res != 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_see_basic_positions() {
        // White QxP defended by pawn -> losing (-800)
        let b1 = Board::from_fen("4k3/8/3p4/4p3/3Q4/8/8/4K3 w - - 0 1").unwrap();
        let qxe5 = Move::new(27, 36, Move::FLAG_CAPTURE);
        assert!(!see_ge(&b1, qxe5, 0));

        // White RxN defended by bishop, then White Q recaptures -> R(500) lost for N(300)+B(320)? Wait:
        // R takes N (+300), B takes R (-500), Q takes B (+320) -> net +120 >= 0!
        let b2 = Board::from_fen("4k3/8/3b4/4n3/4R3/4Q3/8/4K3 w - - 0 1").unwrap();
        let rxe5 = Move::new(28, 36, Move::FLAG_CAPTURE);
        assert!(see_ge(&b2, rxe5, 0));
    }
}
