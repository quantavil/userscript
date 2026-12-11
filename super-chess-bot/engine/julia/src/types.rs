//! Core chess primitives: squares, colors, piece types, and packed 16-bit moves.

#[derive(Copy, Clone, Eq, PartialEq, Debug)]
#[repr(u8)]
pub enum Color {
    White = 0,
    Black = 1,
}

impl Color {
    #[inline(always)]
    pub const fn flip(self) -> Self {
        match self {
            Color::White => Color::Black,
            Color::Black => Color::White,
        }
    }

    #[inline(always)]
    pub const fn index(self) -> usize {
        self as usize
    }
}

#[derive(Copy, Clone, Eq, PartialEq, Debug)]
#[repr(u8)]
pub enum PieceType {
    Pawn = 0,
    Knight = 1,
    Bishop = 2,
    Rook = 3,
    Queen = 4,
    King = 5,
}

impl PieceType {
    #[allow(dead_code)]
    pub const ALL: [PieceType; 6] = [
        PieceType::Pawn,
        PieceType::Knight,
        PieceType::Bishop,
        PieceType::Rook,
        PieceType::Queen,
        PieceType::King,
    ];

    #[inline(always)]
    pub const fn index(self) -> usize {
        self as usize
    }

    pub const fn from_char(c: char) -> Option<(Color, PieceType)> {
        match c {
            'P' => Some((Color::White, PieceType::Pawn)),
            'N' => Some((Color::White, PieceType::Knight)),
            'B' => Some((Color::White, PieceType::Bishop)),
            'R' => Some((Color::White, PieceType::Rook)),
            'Q' => Some((Color::White, PieceType::Queen)),
            'K' => Some((Color::White, PieceType::King)),
            'p' => Some((Color::Black, PieceType::Pawn)),
            'n' => Some((Color::Black, PieceType::Knight)),
            'b' => Some((Color::Black, PieceType::Bishop)),
            'r' => Some((Color::Black, PieceType::Rook)),
            'q' => Some((Color::Black, PieceType::Queen)),
            'k' => Some((Color::Black, PieceType::King)),
            _ => None,
        }
    }

    pub const fn to_char(self, color: Color) -> char {
        match (color, self) {
            (Color::White, PieceType::Pawn) => 'P',
            (Color::White, PieceType::Knight) => 'N',
            (Color::White, PieceType::Bishop) => 'B',
            (Color::White, PieceType::Rook) => 'R',
            (Color::White, PieceType::Queen) => 'Q',
            (Color::White, PieceType::King) => 'K',
            (Color::Black, PieceType::Pawn) => 'p',
            (Color::Black, PieceType::Knight) => 'n',
            (Color::Black, PieceType::Bishop) => 'b',
            (Color::Black, PieceType::Rook) => 'r',
            (Color::Black, PieceType::Queen) => 'q',
            (Color::Black, PieceType::King) => 'k',
        }
    }
}

pub const CASTLE_WK: u8 = 1;
pub const CASTLE_WQ: u8 = 2;
pub const CASTLE_BK: u8 = 4;
pub const CASTLE_BQ: u8 = 8;

/// Packed 16-bit move:
/// bits 0..5:   from square (0..63)
/// bits 6..11:  to square (0..63)
/// bits 12..15: move flags
#[derive(Copy, Clone, Eq, PartialEq, Debug, Default)]
#[repr(transparent)]
pub struct Move(pub u16);

impl Move {
    pub const NULL: Move = Move(0);

    pub const FLAG_QUIET: u16 = 0;
    pub const FLAG_DOUBLE_PUSH: u16 = 1;
    pub const FLAG_KING_CASTLE: u16 = 2;
    pub const FLAG_QUEEN_CASTLE: u16 = 3;
    pub const FLAG_CAPTURE: u16 = 4;
    pub const FLAG_EP: u16 = 5;
    pub const FLAG_PROMO_N: u16 = 8;
    pub const FLAG_PROMO_B: u16 = 9;
    pub const FLAG_PROMO_R: u16 = 10;
    pub const FLAG_PROMO_Q: u16 = 11;
    pub const FLAG_PROMO_CAP_N: u16 = 12;
    pub const FLAG_PROMO_CAP_B: u16 = 13;
    pub const FLAG_PROMO_CAP_R: u16 = 14;
    pub const FLAG_PROMO_CAP_Q: u16 = 15;

    #[inline(always)]
    pub const fn new(from: u8, to: u8, flag: u16) -> Self {
        Move((from as u16) | ((to as u16) << 6) | (flag << 12))
    }

    #[inline(always)]
    pub const fn from(self) -> usize {
        (self.0 & 0x3F) as usize
    }

    #[inline(always)]
    pub const fn to(self) -> usize {
        ((self.0 >> 6) & 0x3F) as usize
    }

    #[inline(always)]
    pub const fn flag(self) -> u16 {
        self.0 >> 12
    }

    #[allow(dead_code)]
    #[inline(always)]
    pub const fn is_capture(self) -> bool {
        (self.0 & (4 << 12)) != 0
    }

    #[inline(always)]
    pub const fn is_promotion(self) -> bool {
        (self.0 & (8 << 12)) != 0
    }

    #[inline(always)]
    pub const fn promo_piece(self) -> PieceType {
        match self.flag() & 3 {
            0 => PieceType::Knight,
            1 => PieceType::Bishop,
            2 => PieceType::Rook,
            _ => PieceType::Queen,
        }
    }

    pub fn to_uci(self) -> String {
        self.to_uci_mode(false, [7, 0, 63, 56])
    }

    pub fn to_uci_mode(self, chess960: bool, castle_rook_sq: [u8; 4]) -> String {
        if self == Move::NULL {
            return "(none)".to_string();
        }
        let f = self.from();
        let mut t = self.to();
        if chess960 {
            match self.flag() {
                Move::FLAG_KING_CASTLE => {
                    t = if f < 32 { castle_rook_sq[0] } else { castle_rook_sq[2] } as usize;
                }
                Move::FLAG_QUEEN_CASTLE => {
                    t = if f < 32 { castle_rook_sq[1] } else { castle_rook_sq[3] } as usize;
                }
                _ => {}
            }
        }
        let mut s = String::with_capacity(5);
        s.push((b'a' + (f as u8 % 8)) as char);
        s.push((b'1' + (f as u8 / 8)) as char);
        s.push((b'a' + (t as u8 % 8)) as char);
        s.push((b'1' + (t as u8 / 8)) as char);
        if self.is_promotion() {
            s.push(match self.promo_piece() {
                PieceType::Knight => 'n',
                PieceType::Bishop => 'b',
                PieceType::Rook => 'r',
                PieceType::Queen => 'q',
                _ => unreachable!(),
            });
        }
        s
    }
}

#[inline(always)]
pub fn pop_lsb(bb: &mut u64) -> usize {
    let sq = bb.trailing_zeros() as usize;
    *bb &= *bb - 1;
    sq
}

#[inline(always)]
pub const fn sq_from_str(s: &str) -> Option<u8> {
    let b = s.as_bytes();
    if b.len() != 2 {
        return None;
    }
    let file = b[0].wrapping_sub(b'a');
    let rank = b[1].wrapping_sub(b'1');
    if file < 8 && rank < 8 {
        Some(rank * 8 + file)
    } else {
        None
    }
}
