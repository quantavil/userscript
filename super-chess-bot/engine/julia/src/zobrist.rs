//! Deterministic compile-time Zobrist hashing keys via SplitMix64.

const fn splitmix64(mut x: u64) -> (u64, u64) {
    x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    let mut z = x;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^= z >> 31;
    (z, x)
}

pub struct ZobristKeys {
    pub piece: [[[u64; 64]; 6]; 2],
    pub castle: [u64; 16],
    pub ep_file: [u64; 8],
    pub side: u64,
}

pub static ZOBRIST: ZobristKeys = {
    let mut state = 0x464E_535F_4348_4553u64; // deterministic SplitMix64 seed
    let mut piece = [[[0u64; 64]; 6]; 2];
    let mut c = 0;
    while c < 2 {
        let mut p = 0;
        while p < 6 {
            let mut sq = 0;
            while sq < 64 {
                let (v, next) = splitmix64(state);
                piece[c][p][sq] = v;
                state = next;
                sq += 1;
            }
            p += 1;
        }
        c += 1;
    }

    let mut castle = [0u64; 16];
    let mut i = 0;
    while i < 16 {
        let (v, next) = splitmix64(state);
        castle[i] = v;
        state = next;
        i += 1;
    }

    let mut ep_file = [0u64; 8];
    let mut f = 0;
    while f < 8 {
        let (v, next) = splitmix64(state);
        ep_file[f] = v;
        state = next;
        f += 1;
    }

    let (side, _) = splitmix64(state);
    ZobristKeys {
        piece,
        castle,
        ep_file,
        side,
    }
};
