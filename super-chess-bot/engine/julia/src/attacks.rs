//! O(1) attack tables (Pawn, Knight, King) and Magic Bitboards for Rook & Bishop.

use std::sync::OnceLock;
use crate::types::Color;

pub struct MagicEntry {
    pub mask: u64,
    pub magic: u64,
    pub shift: u32,
    pub offset: usize,
}

pub struct AttackTables {
    pub pawn: [[u64; 64]; 2],
    pub knight: [u64; 64],
    pub king: [u64; 64],
    pub rook_magics: [MagicEntry; 64],
    pub bishop_magics: [MagicEntry; 64],
    pub rook_attacks: Vec<u64>,
    pub bishop_attacks: Vec<u64>,
}

static ATTACKS: OnceLock<AttackTables> = OnceLock::new();

#[inline(always)]
pub fn tables() -> &'static AttackTables {
    ATTACKS.get_or_init(AttackTables::init)
}

#[inline(always)]
pub fn pawn_attacks(color: Color, sq: usize) -> u64 {
    tables().pawn[color.index()][sq]
}

#[inline(always)]
pub fn knight_attacks(sq: usize) -> u64 {
    tables().knight[sq]
}

#[inline(always)]
pub fn king_attacks(sq: usize) -> u64 {
    tables().king[sq]
}

#[inline(always)]
pub fn bishop_attacks(sq: usize, occ: u64) -> u64 {
    let t = tables();
    let m = &t.bishop_magics[sq];
    let idx = (((occ & m.mask).wrapping_mul(m.magic)) >> m.shift) as usize;
    t.bishop_attacks[m.offset + idx]
}

#[inline(always)]
pub fn rook_attacks(sq: usize, occ: u64) -> u64 {
    let t = tables();
    let m = &t.rook_magics[sq];
    let idx = (((occ & m.mask).wrapping_mul(m.magic)) >> m.shift) as usize;
    t.rook_attacks[m.offset + idx]
}

#[allow(dead_code)]
#[inline(always)]
pub fn queen_attacks(sq: usize, occ: u64) -> u64 {
    bishop_attacks(sq, occ) | rook_attacks(sq, occ)
}

const ROOK_MAGIC_NUMS: [u64; 64] = [
    0x0080008010204003, 0x1140009001600842, 0x4100084100102002, 0x0a800c0800100080,
    0x0100040800110002, 0x0c80020044008001, 0x4200140825208600, 0x0080030000c82480,
    0x0084800081400320, 0x0001004001002080, 0x0484802000801000, 0x02e0808008001000,
    0xd022000822001004, 0x0408010820400410, 0x000d000100240200, 0x0020800100004080,
    0x0400638001400490, 0x0040004040201000, 0x0000808020001000, 0x0000090020100100,
    0x2007110008010500, 0x1000808004000200, 0x4141040048021001, 0x88a5060004a1004c,
    0x4440004080002088, 0x8c03400480200180, 0x2040200080100082, 0x8000080280100080,
    0x2008080100041100, 0x8004000480800200, 0x8012820080800100, 0x302010420001a504,
    0x0168400081800828, 0x0010002000400040, 0x0000804202002010, 0x00aa00410a002090,
    0x0000040080800800, 0x4010c0202801101c, 0x1100880204001001, 0x8400006102000084,
    0x8060800040008021, 0x0200201000404001, 0x0002008040120020, 0x0120100008008080,
    0x000c000800110100, 0x80a0020004008080, 0x0013004200010044, 0x00021120884a0004,
    0x000a042480410200, 0x8004402a01008200, 0x0012002042108600, 0x02001000200d0100,
    0x0020080080040080, 0x4001000400180300, 0x0a00813008120400, 0x0005001082004100,
    0xc308201048800101, 0x08001a0100204082, 0x22050008a0015045, 0x4821081001200501,
    0x2012000410200802, 0x0011000204000801, 0x2020089002380904, 0x80000d0c002c4082,
];

const BISHOP_MAGIC_NUMS: [u64; 64] = [
    0x0308224402441100, 0x8004101204610004, 0x221014008038008c, 0x2084540480020044,
    0x0016121010001200, 0x0882021064404424, 0x004148080cd01012, 0x0001010100a08420,
    0x0028503081013c00, 0x0150042404065200, 0x018a040104050338, 0xc40c082152400000,
    0x0002820211111c01, 0x0040942420090221, 0x2000820090041090, 0x0840a03104100400,
    0x180a004008314400, 0x0104042008008904, 0x0008020400240115, 0x0208208404001090,
    0x1b11000820080000, 0x4008809b40504010, 0x1880820606102300, 0x0212000022010490,
    0x0020084010109d04, 0x000cc20224100404, 0x0000580030002140, 0x0014010124200880,
    0x0220020001405000, 0x4002002402009000, 0x2044004000880471, 0x2004842002010452,
    0xa844202000080201, 0x8288010828100260, 0x0002423008080441, 0x8001200900080104,
    0x4000404040040100, 0x8020820410120104, 0x011000b0a0090402, 0x1024105040021301,
    0x00081384300020a0, 0x0250809050400800, 0x000020105000a800, 0x0014004010402200,
    0x8410011124000a00, 0x0084101046004310, 0x042124040044488a, 0x8004288202002056,
    0x0028420804428084, 0x000844040402c000, 0x0081104404041100, 0x0800500820a80002,
    0x4021802012048100, 0x105840100452c000, 0x0404289204040059, 0x0010010204921200,
    0x0002020094140200, 0x0200108844022008, 0x181000884c040400, 0x0020240080840400,
    0x80000000c0050100, 0x1120104054040c62, 0x0022a00401082118, 0x0884080081020201,
];

pub fn rook_mask(sq: usize) -> u64 {
    let r = (sq / 8) as i32;
    let f = (sq % 8) as i32;
    let mut m = 0u64;
    for rr in (r + 1)..7 { m |= 1u64 << (rr * 8 + f); }
    for rr in 1..r { m |= 1u64 << (rr * 8 + f); }
    for ff in (f + 1)..7 { m |= 1u64 << (r * 8 + ff); }
    for ff in 1..f { m |= 1u64 << (r * 8 + ff); }
    m
}

pub fn bishop_mask(sq: usize) -> u64 {
    let r = (sq / 8) as i32;
    let f = (sq % 8) as i32;
    let mut m = 0u64;
    for &(dr, df) in &[(1, 1), (1, -1), (-1, 1), (-1, -1)] {
        let mut rr = r + dr;
        let mut ff = f + df;
        while rr > 0 && rr < 7 && ff > 0 && ff < 7 {
            m |= 1u64 << (rr * 8 + ff);
            rr += dr;
            ff += df;
        }
    }
    m
}

pub fn rook_attacks_slow(sq: usize, occ: u64) -> u64 {
    let r = (sq / 8) as i32;
    let f = (sq % 8) as i32;
    let mut att = 0u64;
    for &(dr, df) in &[(1, 0), (-1, 0), (0, 1), (0, -1)] {
        let mut rr = r + dr;
        let mut ff = f + df;
        while (0..8).contains(&rr) && (0..8).contains(&ff) {
            let bit = 1u64 << (rr * 8 + ff);
            att |= bit;
            if (occ & bit) != 0 { break; }
            rr += dr;
            ff += df;
        }
    }
    att
}

pub fn bishop_attacks_slow(sq: usize, occ: u64) -> u64 {
    let r = (sq / 8) as i32;
    let f = (sq % 8) as i32;
    let mut att = 0u64;
    for &(dr, df) in &[(1, 1), (1, -1), (-1, 1), (-1, -1)] {
        let mut rr = r + dr;
        let mut ff = f + df;
        while (0..8).contains(&rr) && (0..8).contains(&ff) {
            let bit = 1u64 << (rr * 8 + ff);
            att |= bit;
            if (occ & bit) != 0 { break; }
            rr += dr;
            ff += df;
        }
    }
    att
}

fn fill_magic(sq: usize, is_rook: bool, magic: u64, table_out: &mut Vec<u64>) -> MagicEntry {
    let mask = if is_rook { rook_mask(sq) } else { bishop_mask(sq) };
    let bits = mask.count_ones();
    let shift = 64 - bits;
    let size = 1usize << bits;
    let offset = table_out.len();
    table_out.resize(offset + size, 0);

    let mut sub = 0u64;
    loop {
        let idx = ((sub.wrapping_mul(magic)) >> shift) as usize;
        table_out[offset + idx] = if is_rook {
            rook_attacks_slow(sq, sub)
        } else {
            bishop_attacks_slow(sq, sub)
        };
        sub = sub.wrapping_sub(mask) & mask;
        if sub == 0 {
            break;
        }
    }

    MagicEntry {
        mask,
        magic,
        shift,
        offset,
    }
}

impl AttackTables {
    fn init() -> Self {
        let mut pawn = [[0u64; 64]; 2];
        let mut knight = [0u64; 64];
        let mut king = [0u64; 64];

        for sq in 0..64 {
            let r = (sq / 8) as i32;
            let f = (sq % 8) as i32;
            let bb = 1u64 << sq;

            if r < 7 {
                if f > 0 { pawn[0][sq] |= bb << 7; }
                if f < 7 { pawn[0][sq] |= bb << 9; }
            }
            if r > 0 {
                if f > 0 { pawn[1][sq] |= bb >> 9; }
                if f < 7 { pawn[1][sq] |= bb >> 7; }
            }

            for &(dr, df) in &[(2, 1), (2, -1), (1, 2), (1, -2), (-1, 2), (-1, -2), (-2, 1), (-2, -1)] {
                let rr = r + dr;
                let ff = f + df;
                if (0..8).contains(&rr) && (0..8).contains(&ff) {
                    knight[sq] |= 1u64 << (rr * 8 + ff);
                }
            }

            for dr in -1..=1 {
                for df in -1..=1 {
                    if dr == 0 && df == 0 { continue; }
                    let rr = r + dr;
                    let ff = f + df;
                    if (0..8).contains(&rr) && (0..8).contains(&ff) {
                        king[sq] |= 1u64 << (rr * 8 + ff);
                    }
                }
            }
        }

        let mut rook_attacks = Vec::with_capacity(102_400);
        let mut bishop_attacks = Vec::with_capacity(5_248);

        let rook_magics = std::array::from_fn(|sq| fill_magic(sq, true, ROOK_MAGIC_NUMS[sq], &mut rook_attacks));
        let bishop_magics = std::array::from_fn(|sq| fill_magic(sq, false, BISHOP_MAGIC_NUMS[sq], &mut bishop_attacks));

        Self {
            pawn,
            knight,
            king,
            rook_magics,
            bishop_magics,
            rook_attacks,
            bishop_attacks,
        }
    }
}
