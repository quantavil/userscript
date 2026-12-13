//! Julia evaluator: 984-byte or packed 512-byte zero-PST fractal neural network.
//!
//! Architecture:
//!   x_pos[67] --(U: 67x8 INT8, fast_tanh)--> z[8]
//!   zf[32] = [z(8), p_sym*z(8), z*roll1(z)(8), z*roll2(z)(8)]  (0 extra bytes!)
//!   zf[32] --(W_f: 32x128 synthesized at startup from 24B Mandelbrot seed, fast_tanh)--> h[128]
//!   Eval = taper(phase/24, Learned_Mat + W_out(128->2 INT8) @ h + b_out(2) + W_skip(67->2 INT8) @ x_pos)

use std::f64::consts::PI;
use std::sync::OnceLock;

use crate::attacks::{bishop_attacks, king_attacks, knight_attacks, rook_attacks};
use crate::board::Board;
use crate::types::{pop_lsb, Color};

pub const D_IN: usize = 72;
pub const D_POS: usize = 67; // 72 features minus 5 raw material diffs (0,2,4,6,8)
pub const D_POS_PAD: usize = 68; // 34 pairs for AVX2 madd_epi16
pub const D_POS_PAIRS: usize = D_POS_PAD / 2; // 34
pub const K_BOT: usize = 8; // fits in 1 AVX2 YMM register!
pub const K_EFF: usize = 32; // [z, p*z, z*roll1, z*roll2] -> 8 AVX-VNNI quads!
pub const K_EFF_PAIRS: usize = K_EFF / 2; // 16
pub const H_HIDDEN: usize = 128; // 4 exact 32-neuron AVX2 blocks!
pub const H_BLOCKS: usize = 4;
pub const H_PAD: usize = 128;

const EXPANDED_LEN: usize = 50 + K_BOT * D_POS + K_BOT + 2 * H_HIDDEN + 2 * D_POS;
#[cfg(not(feature = "q4"))]
static MODEL: &[u8; EXPANDED_LEN] = include_bytes!("../assets/julia_984b.jnet");
#[cfg(feature = "q4")]
static MODEL: &[u8; 512] = include_bytes!("../assets/julia_512b.jnet");
pub const MODEL_BYTES_LEN: usize = MODEL.len();

#[cfg(feature = "q4")]
fn expand_q4() -> [u8; EXPANDED_LEN] {
    let mut dst = [0; EXPANDED_LEN];
    // The real coordinate lacks its least significant byte. The other two are f32.
    dst[1..8].copy_from_slice(&MODEL[..7]);
    for (src, out) in [(7, 8), (11, 16)] {
        let value = f32::from_le_bytes(MODEL[src..src + 4].try_into().unwrap());
        dst[out..out + 8].copy_from_slice(&(value as f64).to_le_bytes());
    }
    dst[24..50].copy_from_slice(&MODEL[15..41]);
    dst[586..594].copy_from_slice(&MODEL[309..317]); // Full precision bottleneck biases.
    // Signed, low nibble first. The calibrated scales assume steps of 15 INT8 units.
    for (packed, offset) in [(&MODEL[41..309], 50), (&MODEL[317..], 594)] {
        for (pair, &byte) in dst[offset..].chunks_exact_mut(2).zip(packed) {
            pair[0] = (((byte << 4) as i8 >> 4) * 15) as u8;
            pair[1] = ((byte as i8 >> 4) * 15) as u8;
        }
    }
    dst
}

const GOLDEN_ANGLE: f64 = 2.399_963_229_728_653_3;
const BAILOUT_R2: f64 = 256.0 * 256.0;
const MAX_ITER: usize = 70;
const SYNTH_GAMMA: f64 = 2.0;

const X_Q_SCALE: f32 = 32.0;
const WF_Q_SCALE: f64 = 4096.0;
const Z_Q_SCALE: f32 = 127.0;
#[cfg(all(target_arch = "x86_64", target_feature = "avxvnni"))]
#[inline(always)]
unsafe fn vnni_dpbusd(mut acc: std::arch::x86_64::__m256i, a: std::arch::x86_64::__m256i, b: std::arch::x86_64::__m256i) -> std::arch::x86_64::__m256i {
    unsafe {
        std::arch::asm!(
            "{{vex}} vpdpbusd {acc}, {a}, {b}",
            acc = inout(ymm_reg) acc,
            a = in(ymm_reg) a,
            b = in(ymm_reg) b,
            options(pure, nomem, nostack, preserves_flags),
        );
    }
    acc
}

#[allow(dead_code)]
const PRE_INV_SCALE: f32 = 1.0 / (4096.0 * 127.0);

/// Mapping from compact positional index [0..67] -> raw 72-feature index (excluding 0,2,4,6,8).
pub const POS_COLS: [usize; D_POS] = {
    let mut cols = [0usize; D_POS];
    let mut dst = 0usize;
    let mut src = 0usize;
    while src < D_IN {
        if src != 0 && src != 2 && src != 4 && src != 6 && src != 8 {
            cols[dst] = src;
            dst += 1;
        }
        src += 1;
    }
    cols
};

pub const FEAT_OFFSET: [f32; D_IN] = [
    0.0, 8.0, 0.0, 2.0, 0.0, 2.0, 0.0, 2.0, 0.0, 1.0,
    0.5, 0.0,
    0.0, 0.0, 0.0, 0.0,
    0.0, 0.0, 0.0, 0.0,
    0.0, 0.0, 0.0,
    1.5, 1.5, 0.0, 0.5,
    2.0, 2.0, 0.0, 0.0,
    0.3, 0.3, 0.5, 0.5, 0.0,
    0.0, 0.0, 0.0, 0.0,
    25.0, 25.0,
    4.0, 4.0,
    0.0, 0.0, 0.0, 0.0, 0.5, 0.0,
    0.0, 0.0, 0.0, 0.0,
    0.0, 0.0, 0.0, 0.0,
    0.0, 0.0, 0.0, 0.0,
    0.0, 0.0,
    0.0, 0.0, 0.0, 0.0,
    0.0, 0.0, 0.0, 0.0,
];

const FEAT_SCALE: [f32; D_IN] = [
    2.0, 4.0, 1.0, 1.5, 1.0, 1.5, 1.0, 1.5, 1.0, 1.0,
    0.3, 0.5,
    1.0, 1.5, 1.0, 1.0,
    1.5, 1.5, 1.0, 4.0,
    1.0, 1.0, 0.5,
    1.0, 1.0, 1.5, 1.5,
    3.0, 3.0, 1.5, 1.5,
    0.3, 0.3, 0.35, 0.35, 1.5,
    4.0, 6.0, 8.0, 12.0,
    12.0, 12.0,
    5.0, 5.0,
    1.0, 3.0, 1.5, 1.5, 1.5, 1.0,
    1.5, 1.5, 1.0, 0.5,
    0.8, 1.5, 1.0, 0.5,
    0.5, 0.5, 0.5, 1.5,
    0.5, 0.3,
    2.0, 1.0, 4.0, 1.5,
    0.5, 2.0, 1.5, 0.5,
];

pub const POS_OFFSET: [f32; 72] = {
    let mut a = [0.0f32; 72];
    let mut i = 0;
    while i < D_POS {
        a[i] = FEAT_OFFSET[POS_COLS[i]];
        i += 1;
    }
    a
};

pub const POS_INV_X32: [f32; 72] = {
    let mut a = [0.0f32; 72];
    let mut i = 0;
    while i < D_POS {
        a[i] = X_Q_SCALE / FEAT_SCALE[POS_COLS[i]];
        i += 1;
    }
    a
};

const FILE_MASKS: [u64; 8] = [
    0x0101_0101_0101_0101,
    0x0202_0202_0202_0202,
    0x0404_0404_0404_0404,
    0x0808_0808_0808_0808,
    0x1010_1010_1010_1010,
    0x2020_2020_2020_2020,
    0x4040_4040_4040_4040,
    0x8080_8080_8080_8080,
];

const CENTER_16: u64 = 0x0000_3C3C_3C3C_0000;
const INNER_4: u64 = 0x0000_0018_1800_0000;
const CENTRAL_FILES: u64 = FILE_MASKS[2] | FILE_MASKS[3] | FILE_MASKS[4] | FILE_MASKS[5];
const KS_FILES: u64 = FILE_MASKS[4] | FILE_MASKS[5] | FILE_MASKS[6] | FILE_MASKS[7];
const CASTLED_FILES: u64 = FILE_MASKS[0] | FILE_MASKS[1] | FILE_MASKS[2] | FILE_MASKS[6] | FILE_MASKS[7];
const SPACE_MASK_W_FULL: u64 = 0x3C3C_3C3C_3C00_0000;
const SPACE_MASK_B_FULL: u64 = 0x0000_003C_3C3C_3C3C;
const LIGHT_SQUARES: u64 = 0x55AA_55AA_55AA_55AA;

struct EvalMasks {
    passed: [[u64; 64]; 2],
    shield: [[u64; 64]; 2],
    ahead_file: [[u64; 64]; 2],
    behind_file: [[u64; 64]; 2],
    diag_rays: [u64; 64],
    orth_rays: [u64; 64],
    king_box3: [u64; 64],
    between: [[u64; 64]; 64],
}

static EVAL_MASKS: EvalMasks = {
    let mut passed = [[0u64; 64]; 2];
    let mut shield = [[0u64; 64]; 2];
    let mut ahead_file = [[0u64; 64]; 2];
    let mut behind_file = [[0u64; 64]; 2];
    let mut diag_rays = [0u64; 64];
    let mut orth_rays = [0u64; 64];
    let mut king_box3 = [0u64; 64];
    let mut between = [[0u64; 64]; 64];

    let mut sq = 0usize;
    while sq < 64 {
        let r = (sq / 8) as i32;
        let f = (sq % 8) as i32;

        let mut xsq = 0usize;
        while xsq < 64 {
            let xr = (xsq / 8) as i32;
            let xf = (xsq % 8) as i32;
            let df = (xf - f).abs();
            let dr = (xr - r).abs();

            if df <= 1 {
                if xr > r { passed[0][sq] |= 1u64 << xsq; }
                if xr < r { passed[1][sq] |= 1u64 << xsq; }
                if xr - r >= 1 && xr - r <= 2 { shield[0][sq] |= 1u64 << xsq; }
                if r - xr >= 1 && r - xr <= 2 { shield[1][sq] |= 1u64 << xsq; }
            }
            if xf == f {
                if xr > r {
                    ahead_file[0][sq] |= 1u64 << xsq;
                    behind_file[1][sq] |= 1u64 << xsq;
                }
                if xr < r {
                    ahead_file[1][sq] |= 1u64 << xsq;
                    behind_file[0][sq] |= 1u64 << xsq;
                }
            }
            if df <= 3 && dr <= 3 {
                king_box3[sq] |= 1u64 << xsq;
            }
            if sq != xsq {
                if dr == df {
                    diag_rays[sq] |= 1u64 << xsq;
                } else if r == xr || f == xf {
                    orth_rays[sq] |= 1u64 << xsq;
                }
            }
            if sq != xsq && (r == xr || f == xf || dr == df) {
                let step_r = (xr - r).signum();
                let step_f = (xf - f).signum();
                let mut cr = r + step_r;
                let mut cf = f + step_f;
                let mut b = 0u64;
                while cr != xr || cf != xf {
                    b |= 1u64 << (cr * 8 + cf);
                    cr += step_r;
                    cf += step_f;
                }
                between[sq][xsq] = b;
            }
            xsq += 1;
        }
        sq += 1;
    }

    EvalMasks {
        passed,
        shield,
        ahead_file,
        behind_file,
        diag_rays,
        orth_rays,
        king_box3,
        between,
    }
};

/// Decode IEEE-754 binary16 (little-endian u16) to f32 (zero external dependencies).
fn f16_to_f32(bits: u16) -> f32 {
    let sign = ((bits & 0x8000) as u32) << 16;
    let exp = ((bits >> 10) & 0x1F) as i32;
    let frac = (bits & 0x03FF) as u32;
    if exp == 0 {
        if frac == 0 {
            f32::from_bits(sign)
        } else {
            let mut m = frac;
            let mut e = -14i32;
            while (m & 0x0400) == 0 {
                m <<= 1;
                e -= 1;
            }
            m &= 0x03FF;
            let f_exp = ((e + 127) as u32) << 23;
            f32::from_bits(sign | f_exp | (m << 13))
        }
    } else if exp == 31 {
        f32::from_bits(sign | 0x7F80_0000 | (frac << 13))
    } else {
        let f_exp = ((exp - 15 + 127) as u32) << 23;
        f32::from_bits(sign | f_exp | (frac << 13))
    }
}

#[allow(dead_code)]
#[inline(always)]
fn fast_tanh_scalar(x: f32) -> f32 {
    let xc = x.clamp(-3.0, 3.0);
    let x2 = xc * xc;
    xc * (27.0 + x2) / (27.0 + 9.0 * x2)
}

#[inline(always)]
fn smooth_escape(c_re: f64, c_im: f64) -> f64 {
    let mut zr = 0.0f64;
    let mut zi = 0.0f64;
    for it in 1..=MAX_ITER {
        let n_zr = zr * zr - zi * zi + c_re;
        let n_zi = 2.0 * zr * zi + c_im;
        zr = n_zr;
        zi = n_zi;
        let abs2 = zr * zr + zi * zi;
        if abs2 > BAILOUT_R2 {
            let esc_abs = abs2.sqrt().max(2.0);
            let log2_abs = esc_abs.log2().max(1.0 + 1e-12);
            let nu = (it as f64) + 1.0 - log2_abs.log2();
            return (nu / (MAX_ITER as f64)).clamp(0.0, 1.0 - 1e-6);
        }
    }
    1.0
}

#[repr(C, align(32))]
pub struct Align32<T>(pub T);

pub const D_POS_QUADS: usize = D_POS_PAD / 4; // 17 quads for AVX-VNNI dpbusd
pub const K_EFF_QUADS: usize = K_EFF / 4; // 17 quads for AVX-VNNI dpbusd
pub const EVAL_CACHE_SIZE: usize = 32_768;
pub const PAWN_CACHE_SIZE: usize = 2_048;

pub struct EvalCache {
    pub entries: Vec<u64>,
}

impl EvalCache {
    pub fn new() -> Self {
        Self {
            entries: vec![0u64; EVAL_CACHE_SIZE],
        }
    }

    pub fn clear(&mut self) {
        self.entries.fill(0);
    }
}

#[derive(Clone, Copy, Default)]
pub struct PawnCacheEntry {
    pub key: u64,
    pub own_files: u64,
    pub opp_files: u64,
    pub own_p_att: u64,
    pub opp_p_att: u64,
    pub own_pp_bb: u64,
    pub opp_pp_bb: u64,
    pub f12: f32,
    pub f13: f32,
    pub f14: f32,
    pub f15: f32,
    pub f16: f32,
    pub f18: f32,
    pub f30: f32,
    pub f35: f32,
    pub f51: f32,
    pub f52: f32,
    pub f55: f32,
    pub f56: f32,
    pub f66: f32,
    pub f67: f32,
    pub f70: f32,
}

pub struct PawnCache {
    pub entries: Vec<PawnCacheEntry>,
}

impl PawnCache {
    pub fn new() -> Self {
        Self {
            entries: vec![PawnCacheEntry::default(); PAWN_CACHE_SIZE],
        }
    }

    pub fn clear(&mut self) {
        self.entries.fill(PawnCacheEntry::default());
    }
}

#[repr(C, align(32))]
pub struct JuliaEvaluator {
    // 32B-aligned SIMD tables (fits completely in L1d cache!)
    pub u_blocks: [[i16; 16]; D_POS_PAIRS],
    pub u_vnni: [[i8; 32]; D_POS_QUADS],                 // 17 * 32 = 544 B (AVX-VNNI u8*i8)
    pub bu_i32: [i32; 8],
    pub bu_vnni_i32: [i32; 8],                           // bias compensated for +128 u8 shift
    pub bf_i32: [i32; H_PAD],
    pub bf_vnni_i32: [i32; H_PAD],                       // bias compensated for +128 u8 shift
    pub wo_mg_f32: [f32; H_PAD],
    pub wo_eg_f32: [f32; H_PAD],
    pub skip_mg_i16: [i16; 80],
    pub skip_eg_i16: [i16; 80],
    pub wf_blocks: Box<Align32<[[[i16; 64]; K_EFF_PAIRS]; H_BLOCKS]>>,
    pub wf_vnni: Box<Align32<[[[i8; 128]; K_EFF_QUADS]; H_BLOCKS]>>, // 5 * 17 * 128 = 10,880 B!
    // Learned scalars from the 1,016-byte model
    pub mat_mg: [i32; 5],
    pub mat_eg: [i32; 5],
    pub b_out_mg: f32,
    pub b_out_eg: f32,
    pub s_u_div32: f32,
    pub s_sk_mg_div32: f32,
    pub s_sk_eg_div32: f32,
    pub vnni_pre_inv_scale: f32,
    // Scalar fallback copies
    #[allow(dead_code)]
    pub u_i32: [[i32; D_POS]; K_BOT],
    #[allow(dead_code)]
    pub wf_i32: Box<[[i32; H_HIDDEN]; K_EFF]>,
    #[allow(dead_code)]
    pub wo_mg_i32: [i32; H_HIDDEN],
    #[allow(dead_code)]
    pub wo_eg_i32: [i32; H_HIDDEN],
    #[allow(dead_code)]
    pub skip_mg_i32: [i32; D_POS],
    #[allow(dead_code)]
    pub skip_eg_i32: [i32; D_POS],
    #[allow(dead_code)]
    pub s_wo_mg_div127: f32,
    #[allow(dead_code)]
    pub s_wo_eg_div127: f32,
    #[allow(dead_code)]
    pub skip_mg_vnni: [i8; 96],
    #[allow(dead_code)]
    pub skip_eg_vnni: [i8; 96],
    #[allow(dead_code)]
    pub skip_mg_vnni_bias: i32,
    #[allow(dead_code)]
    pub skip_eg_vnni_bias: i32,
}

static DEFAULT_EVAL: OnceLock<JuliaEvaluator> = OnceLock::new();

pub fn evaluator() -> &'static JuliaEvaluator {
    DEFAULT_EVAL.get_or_init(|| {
        #[cfg(feature = "q4")]
        let bytes = &expand_q4();
        #[cfg(not(feature = "q4"))]
        let bytes = MODEL;
        JuliaEvaluator::from_bytes(bytes)
    })
}

impl JuliaEvaluator {
    fn from_bytes(bytes: &[u8; EXPANDED_LEN]) -> Self {

        // [0..24] Mandelbrot boundary seed
        let cx = f64::from_le_bytes(bytes[0..8].try_into().unwrap());
        let cy = f64::from_le_bytes(bytes[8..16].try_into().unwrap());
        let log10_z = f64::from_le_bytes(bytes[16..24].try_into().unwrap());

        // [24..38] Learned MG & EG Material values (ZERO hardcoded material constants!)
        let mut mat_mg = [0i32; 5];
        mat_mg[0] = bytes[24] as i32;
        for i in 0..4 {
            let off = 25 + i * 2;
            mat_mg[1 + i] = i16::from_le_bytes([bytes[off], bytes[off + 1]]) as i32;
        }
        let mut mat_eg = [0i32; 5];
        for i in 0..5 {
            mat_eg[i] = mat_mg[i] + (bytes[33 + i] as i8) as i32;
        }

        // [38..40] Tempo bias
        let b_out_mg = (bytes[38] as i8) as f32;
        let b_out_eg = (bytes[39] as i8) as f32;

        // [40..50] 5 x f16 scales
        let s_u = f16_to_f32(u16::from_le_bytes([bytes[40], bytes[41]]));
        let s_wo_mg = f16_to_f32(u16::from_le_bytes([bytes[42], bytes[43]]));
        let s_wo_eg = f16_to_f32(u16::from_le_bytes([bytes[44], bytes[45]]));
        let s_sk_mg = f16_to_f32(u16::from_le_bytes([bytes[46], bytes[47]]));
        let s_sk_eg = f16_to_f32(u16::from_le_bytes([bytes[48], bytes[49]]));

        // Synthesize fractal K_EFF (68) -> H_HIDDEN (144) matrix from the 24B Mandelbrot seed
        let m = (K_EFF + 1) * H_HIDDEN;
        let scale = 10.0f64.powf(-log10_z);
        let taus = [0.60f64, 1.00f64, 1.60f64];
        let m_tier = ((m + 2) / 3) as f64;

        let mut nu = Vec::with_capacity(m);
        let mut sum = 0.0f64;
        for k in 0..m {
            let t = k % 3;
            let j_k = (k / 3) as f64;
            let r = (scale / taus[t]) * ((j_k + 0.5) / m_tier).sqrt();
            let theta = j_k * GOLDEN_ANGLE + (t as f64) * (2.0 * PI / 3.0);
            let val = smooth_escape(cx + r * theta.cos(), cy + r * theta.sin());
            sum += val;
            nu.push(val);
        }

        let mean = sum / (m as f64);
        let mut var = 0.0f64;
        for &v in &nu {
            let d = v - mean;
            var += d * d;
        }
        let sd = (var / (m as f64)).sqrt() + 1e-8;
        let w_scale = SYNTH_GAMMA / (K_EFF as f64).sqrt();

        let mut wf_f64 = Box::new([[0.0f64; H_HIDDEN]; K_EFF]);
        let mut wf_max_abs = 1e-6f64;
        let mut wf_i32 = Box::new([[0i32; H_HIDDEN]; K_EFF]);
        for i in 0..K_EFF {
            for j in 0..H_HIDDEN {
                let u = (nu[i * H_HIDDEN + j] - mean) / sd;
                let wf = u * w_scale;
                wf_f64[i][j] = wf;
                if wf.abs() > wf_max_abs {
                    wf_max_abs = wf.abs();
                }
                wf_i32[i][j] = (wf * WF_Q_SCALE).round().clamp(-32767.0, 32767.0) as i32;
            }
        }
        let wf_i8_scale = 127.0 / wf_max_abs;
        let vnni_pre_inv_scale = (1.0 / (wf_i8_scale * (Z_Q_SCALE as f64))) as f32;

        let mut wf_blocks = Box::new(Align32([[[0i16; 64]; K_EFF_PAIRS]; H_BLOCKS]));
        for p in 0..K_EFF_PAIRS {
            let i0 = p * 2;
            let i1 = p * 2 + 1;
            for b in 0..H_BLOCKS {
                let j_base = b * 32;
                for k in 0..32 {
                    let j = j_base + k;
                    if j < H_HIDDEN {
                        wf_blocks.0[b][p][k * 2] = wf_i32[i0][j] as i16;
                        wf_blocks.0[b][p][k * 2 + 1] = wf_i32[i1][j] as i16;
                    }
                }
            }
        }

        let mut wf_vnni = Box::new(Align32([[[0i8; 128]; K_EFF_QUADS]; H_BLOCKS]));
        let mut wf_col_sum = [0i32; H_PAD];
        for i in 0..K_EFF {
            for j in 0..H_HIDDEN {
                let q = (wf_f64[i][j] * wf_i8_scale).round().clamp(-127.0, 127.0) as i8;
                wf_col_sum[j] += q as i32;
                let b = j / 32;
                let k = j % 32;
                let quad = i / 4;
                let lane = i % 4;
                wf_vnni.0[b][quad][k * 4 + lane] = q;
            }
        }

        let mut bf_i32 = [0i32; H_PAD];
        let mut bf_vnni_i32 = [0i32; H_PAD];
        for j in 0..H_HIDDEN {
            let u = (nu[K_EFF * H_HIDDEN + j] - mean) / sd;
            let bf = (u * 0.25) as f64;
            bf_i32[j] = (bf * WF_Q_SCALE * (Z_Q_SCALE as f64)).round() as i32;
            bf_vnni_i32[j] = (bf * wf_i8_scale * (Z_Q_SCALE as f64)).round() as i32 - 128 * wf_col_sum[j];
        }

        // [50..586] U_i8 (8 x 67)
        let mut off = 50usize;
        let mut u_i32 = [[0i32; D_POS]; K_BOT];
        let mut u_row_sum = [0i32; K_BOT];
        for k in 0..K_BOT {
            for c in 0..D_POS {
                let v = (bytes[off + c] as i8) as i32;
                u_i32[k][c] = v;
                u_row_sum[k] += v;
            }
            off += D_POS;
        }
        let mut u_blocks = [[0i16; 16]; D_POS_PAIRS];
        for p in 0..D_POS_PAIRS {
            let c0 = p * 2;
            let c1 = c0 + 1;
            for k in 0..K_BOT {
                u_blocks[p][k * 2] = u_i32[k][c0] as i16;
                u_blocks[p][k * 2 + 1] = if c1 < D_POS { u_i32[k][c1] as i16 } else { 0 };
            }
        }
        let mut u_vnni = [[0i8; 32]; D_POS_QUADS];
        for q in 0..D_POS_QUADS {
            for k in 0..K_BOT {
                for lane in 0..4 {
                    let c = q * 4 + lane;
                    u_vnni[q][k * 4 + lane] = if c < D_POS { u_i32[k][c] as i8 } else { 0 };
                }
            }
        }

        // [586..594] bu_i8 (8) -> pre-multiplied by 128 (= 4 * X_Q_SCALE)
        let mut bu_i32 = [0i32; 8];
        let mut bu_vnni_i32 = [0i32; 8];
        for k in 0..K_BOT {
            bu_i32[k] = ((bytes[off + k] as i8) as i32) * 128;
            bu_vnni_i32[k] = bu_i32[k] - 128 * u_row_sum[k];
        }
        off += K_BOT;

        // [594..882] W_out_i8 (2 x 144)
        let mut wo_mg_i32 = [0i32; H_HIDDEN];
        let mut wo_eg_i32 = [0i32; H_HIDDEN];
        let mut wo_mg_f32 = [0.0f32; H_PAD];
        let mut wo_eg_f32 = [0.0f32; H_PAD];
        let s_wo_mg_div127 = s_wo_mg / 127.0;
        let s_wo_eg_div127 = s_wo_eg / 127.0;
        for j in 0..H_HIDDEN {
            let v = (bytes[off + j] as i8) as i32;
            wo_mg_i32[j] = v;
            wo_mg_f32[j] = (v as f32) * s_wo_mg_div127;
        }
        off += H_HIDDEN;
        for j in 0..H_HIDDEN {
            let v = (bytes[off + j] as i8) as i32;
            wo_eg_i32[j] = v;
            wo_eg_f32[j] = (v as f32) * s_wo_eg_div127;
        }
        off += H_HIDDEN;

        // [850..984] W_skip_i8 (2 x 67)
        let mut skip_mg_i32 = [0i32; D_POS];
        let mut skip_eg_i32 = [0i32; D_POS];
        let mut skip_mg_i16 = [0i16; 80];
        let mut skip_eg_i16 = [0i16; 80];
        let mut skip_mg_vnni = [0i8; 96];
        let mut skip_eg_vnni = [0i8; 96];
        let mut skip_mg_sum = 0i32;
        let mut skip_eg_sum = 0i32;
        for i in 0..D_POS {
            let v = (bytes[off + i] as i8) as i32;
            skip_mg_i32[i] = v;
            skip_mg_i16[i] = v as i16;
            skip_mg_vnni[i] = v as i8;
            skip_mg_sum += v;
        }
        off += D_POS;
        for i in 0..D_POS {
            let v = (bytes[off + i] as i8) as i32;
            skip_eg_i32[i] = v;
            skip_eg_i16[i] = v as i16;
            skip_eg_vnni[i] = v as i8;
            skip_eg_sum += v;
        }
        off += D_POS;
        debug_assert_eq!(off, bytes.len());

        Self {
            u_blocks,
            u_vnni,
            bu_i32,
            bu_vnni_i32,
            bf_i32,
            bf_vnni_i32,
            wo_mg_f32,
            wo_eg_f32,
            skip_mg_i16,
            skip_eg_i16,
            wf_blocks,
            wf_vnni,
            mat_mg,
            mat_eg,
            b_out_mg,
            b_out_eg,
            s_u_div32: s_u / X_Q_SCALE,
            s_sk_mg_div32: s_sk_mg / X_Q_SCALE,
            s_sk_eg_div32: s_sk_eg / X_Q_SCALE,
            vnni_pre_inv_scale,
            u_i32,
            wf_i32,
            wo_mg_i32,
            wo_eg_i32,
            skip_mg_i32,
            skip_eg_i32,
            s_wo_mg_div127,
            s_wo_eg_div127,
            skip_mg_vnni,
            skip_eg_vnni,
            skip_mg_vnni_bias: -128 * skip_mg_sum,
            skip_eg_vnni_bias: -128 * skip_eg_sum,
        }
    }

    /// Ultra-fast (~2ns) learned-material estimator used for lazy-eval RFP cutoffs.
    #[inline(always)]
    pub fn base_mat_fast(&self, board: &Board) -> i32 {
        let u = board.side.index();
        let t = board.side.flip().index();
        let dp = board.pieces[u][0].count_ones() as i32 - board.pieces[t][0].count_ones() as i32;
        let tn = board.pieces[u][1].count_ones() as i32 + board.pieces[t][1].count_ones() as i32;
        let dn = board.pieces[u][1].count_ones() as i32 - board.pieces[t][1].count_ones() as i32;
        let tb = board.pieces[u][2].count_ones() as i32 + board.pieces[t][2].count_ones() as i32;
        let db = board.pieces[u][2].count_ones() as i32 - board.pieces[t][2].count_ones() as i32;
        let tr = board.pieces[u][3].count_ones() as i32 + board.pieces[t][3].count_ones() as i32;
        let dr = board.pieces[u][3].count_ones() as i32 - board.pieces[t][3].count_ones() as i32;
        let tq = board.pieces[u][4].count_ones() as i32 + board.pieces[t][4].count_ones() as i32;
        let dq = board.pieces[u][4].count_ones() as i32 - board.pieces[t][4].count_ones() as i32;
        let phase = (tn + tb + 2 * tr + 4 * tq).min(24);
        let mg = dp * self.mat_mg[0] + dn * self.mat_mg[1] + db * self.mat_mg[2] + dr * self.mat_mg[3] + dq * self.mat_mg[4];
        let eg = dp * self.mat_eg[0] + dn * self.mat_eg[1] + db * self.mat_eg[2] + dr * self.mat_eg[3] + dq * self.mat_eg[4];
        (phase * mg + (24 - phase) * eg) / 24
    }

    #[inline]
    pub fn evaluate(&self, board: &Board) -> i32 {
        let (x_raw, phase) = extract_72_features(board);
        self.eval_from_features(&x_raw, phase)
    }

    /// Cached static evaluation. Search applies halfmove decay separately.
    #[inline]
    pub fn evaluate_search_cached(
        &self,
        board: &Board,
        eval_cache: &mut EvalCache,
        pawn_cache: &mut PawnCache,
    ) -> i32 {
        let side_salt = if board.side == Color::Black {
            0x9E37_79B9_7F4A_7C15u64
        } else {
            0u64
        };
        let eval_key = board.pawn_hash ^ board.non_pawn_hash[0] ^ board.non_pawn_hash[1] ^ side_salt;
        let idx = (eval_key as usize) & (EVAL_CACHE_SIZE - 1);
        let key_hi = (eval_key & !0xFFFFu64) | (1u64 << 63);
        let entry = eval_cache.entries[idx];
        if (entry & !0xFFFFu64) == key_hi {
            return (entry as u16) as i16 as i32;
        }
        let (x_raw, phase) = extract_72_features_cached(board, pawn_cache);
        let s = self.eval_from_features(&x_raw, phase);
        eval_cache.entries[idx] = key_hi | ((s.clamp(-30_000, 30_000) as i16 as u16) as u64);
        s
    }

    #[inline(always)]
    fn eval_from_features(&self, x_raw: &[f32; D_IN], phase: i32) -> i32 {
        let p = (phase as f32) * (1.0 / 24.0);
        let p_sym = 2.0 * p - 1.0;
        let q_sym = if x_raw[9] > 0.5 { 1.0f32 } else { -1.0f32 };

        #[cfg(all(target_arch = "x86_64", target_feature = "avx2", target_feature = "fma"))]
        let (hid_mg, hid_eg, sk_mg, sk_eg) = unsafe { self.forward_avx2(x_raw, p_sym, q_sym) };

        #[cfg(all(
            target_arch = "x86_64",
            target_feature = "sse4.1",
            not(all(target_feature = "avx2", target_feature = "fma"))
        ))]
        let (hid_mg, hid_eg, sk_mg, sk_eg) = unsafe { self.forward_sse41(x_raw, p_sym, q_sym) };

        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        let (hid_mg, hid_eg, sk_mg, sk_eg) = unsafe { self.forward_wasm_simd128(x_raw, p_sym, q_sym) };

        #[cfg(not(any(
            all(target_arch = "x86_64", any(target_feature = "sse4.1", all(target_feature = "avx2", target_feature = "fma"))),
            all(target_arch = "wasm32", target_feature = "simd128")
        )))]
        let (hid_mg, hid_eg, sk_mg, sk_eg) = self.forward_scalar(x_raw, p_sym, q_sym);

        let base_mg = x_raw[0] * (self.mat_mg[0] as f32)
            + x_raw[2] * (self.mat_mg[1] as f32)
            + x_raw[4] * (self.mat_mg[2] as f32)
            + x_raw[6] * (self.mat_mg[3] as f32)
            + x_raw[8] * (self.mat_mg[4] as f32);
        let base_eg = x_raw[0] * (self.mat_eg[0] as f32)
            + x_raw[2] * (self.mat_eg[1] as f32)
            + x_raw[4] * (self.mat_eg[2] as f32)
            + x_raw[6] * (self.mat_eg[3] as f32)
            + x_raw[8] * (self.mat_eg[4] as f32);

        let mg = base_mg + self.b_out_mg + hid_mg + sk_mg;
        let eg = base_eg + self.b_out_eg + hid_eg + sk_eg;
        let s = p * mg + (1.0 - p) * eg;
        (s + 0.5_f32.copysign(s)) as i32
    }

    #[cfg(not(any(
        all(target_arch = "x86_64", any(target_feature = "sse4.1", all(target_feature = "avx2", target_feature = "fma"))),
        all(target_arch = "wasm32", target_feature = "simd128")
    )))]
    fn forward_scalar(&self, x_raw: &[f32; D_IN], p_sym: f32, q_sym: f32) -> (f32, f32, f32, f32) {
        let mut xq = [0i32; D_POS];
        for i in 0..D_POS {
            let v = (x_raw[POS_COLS[i]] - POS_OFFSET[i]) * POS_INV_X32[i];
            xq[i] = v.round().clamp(-127.0, 127.0) as i32;
        }

        let mut zq = [0.0f32; K_BOT];
        for k in 0..K_BOT {
            let mut acc = self.bu_i32[k];
            for i in 0..D_POS {
                acc += xq[i] * self.u_i32[k][i];
            }
            let z = fast_tanh_scalar((acc as f32) * self.s_u_div32);
            zq[k] = (z * Z_Q_SCALE).round().clamp(-127.0, 127.0) / Z_Q_SCALE;
        }

        let mut zf_i16 = [0i32; K_EFF];
        for k in 0..K_BOT {
            let r1 = zq[(k + K_BOT - 1) % K_BOT];
            let r2 = zq[(k + K_BOT - 2) % K_BOT];
            zf_i16[k] = (zq[k] * Z_Q_SCALE).round().clamp(-127.0, 127.0) as i32;
            zf_i16[8 + k] = (zq[k] * p_sym * Z_Q_SCALE).round().clamp(-127.0, 127.0) as i32;
            zf_i16[16 + k] = (zq[k] * r1 * Z_Q_SCALE).round().clamp(-127.0, 127.0) as i32;
            zf_i16[24 + k] = (zq[k] * r2 * Z_Q_SCALE).round().clamp(-127.0, 127.0) as i32;
        }
        let _ = q_sym;

        let mut dot_mg = 0i32;
        let mut dot_eg = 0i32;
        for j in 0..H_HIDDEN {
            let mut pre = self.bf_i32[j];
            for k in 0..K_EFF {
                pre += zf_i16[k] * self.wf_i32[k][j];
            }
            let h = fast_tanh_scalar((pre as f32) * PRE_INV_SCALE);
            let hq = (h * 127.0).round().clamp(-127.0, 127.0) as i32;
            dot_mg += hq * self.wo_mg_i32[j];
            dot_eg += hq * self.wo_eg_i32[j];
        }

        let mut sk_mg = 0i32;
        let mut sk_eg = 0i32;
        for i in 0..D_POS {
            sk_mg += xq[i] * self.skip_mg_i32[i];
            sk_eg += xq[i] * self.skip_eg_i32[i];
        }

        (
            (dot_mg as f32) * self.s_wo_mg_div127,
            (dot_eg as f32) * self.s_wo_eg_div127,
            (sk_mg as f32) * self.s_sk_mg_div32,
            (sk_eg as f32) * self.s_sk_eg_div32,
        )
    }

    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe fn forward_wasm_simd128(&self, x_raw: &[f32; D_IN], p_sym: f32, q_sym: f32) -> (f32, f32, f32, f32) {
        use core::arch::wasm32::*;

        #[repr(C, align(16))]
        struct AlignedXp([f32; 72]);
        let mut xp = AlignedXp([0.0; 72]);
        xp.0[0] = x_raw[1];
        xp.0[1] = x_raw[3];
        xp.0[2] = x_raw[5];
        xp.0[3] = x_raw[7];
        xp.0[4] = x_raw[9];
        xp.0[5..67].copy_from_slice(&x_raw[10..72]);

        let lo_127 = f32x4_splat(-127.0);
        let hi_127 = f32x4_splat(127.0);

        #[repr(C, align(16))]
        struct AlignedXq([i16; 72]);
        let mut xq_buf = AlignedXq([0i16; 72]);

        let (sk_mg_acc, sk_eg_acc) = unsafe {
            let xp_ptr = xp.0.as_ptr();
            let off_ptr = POS_OFFSET.as_ptr();
            let inv_ptr = POS_INV_X32.as_ptr();

            for c in 0..9 {
                let idx = c * 8;
                let xr0 = v128_load(xp_ptr.add(idx) as *const v128);
                let xr1 = v128_load(xp_ptr.add(idx + 4) as *const v128);
                let sc0 = f32x4_mul(f32x4_sub(xr0, v128_load(off_ptr.add(idx) as *const v128)), v128_load(inv_ptr.add(idx) as *const v128));
                let sc1 = f32x4_mul(f32x4_sub(xr1, v128_load(off_ptr.add(idx + 4) as *const v128)), v128_load(inv_ptr.add(idx + 4) as *const v128));
                let r0 = f32x4_nearest(f32x4_pmin(f32x4_pmax(sc0, lo_127), hi_127));
                let r1 = f32x4_nearest(f32x4_pmin(f32x4_pmax(sc1, lo_127), hi_127));
                let pk = i16x8_narrow_i32x4(i32x4_trunc_sat_f32x4(r0), i32x4_trunc_sat_f32x4(r1));
                v128_store(xq_buf.0.as_mut_ptr().add(idx) as *mut v128, pk);
            }
            for k in D_POS..72 {
                *xq_buf.0.get_unchecked_mut(k) = 0;
            }

            let mut am = i32x4_splat(0);
            let mut ae = i32x4_splat(0);
            let xv_ptr = xq_buf.0.as_ptr() as *const v128;
            let sm_ptr = self.skip_mg_i16.as_ptr() as *const v128;
            let se_ptr = self.skip_eg_i16.as_ptr() as *const v128;
            for c in 0..9 {
                let xv = v128_load(xv_ptr.add(c));
                am = i32x4_add(am, i32x4_dot_i16x8(xv, v128_load(sm_ptr.add(c))));
                ae = i32x4_add(ae, i32x4_dot_i16x8(xv, v128_load(se_ptr.add(c))));
            }
            (am, ae)
        };

        let c_m3 = f32x4_splat(-3.0);
        let c_p3 = f32x4_splat(3.0);
        let c_27 = f32x4_splat(27.0);
        let c_9 = f32x4_splat(9.0);
        let c_127 = f32x4_splat(127.0);
        let c_inv127 = f32x4_splat(1.0 / 127.0);

        macro_rules! wasm_fast_tanh {
            ($x:expr) => {{
                let xc = f32x4_pmin(f32x4_pmax($x, c_m3), c_p3);
                let x2 = f32x4_mul(xc, xc);
                let num = f32x4_mul(xc, f32x4_add(c_27, x2));
                let den = f32x4_add(f32x4_mul(c_9, x2), c_27);
                f32x4_div(num, den)
            }};
        }

        let _ = q_sym;
        #[repr(C, align(16))]
        struct AlignedZf([i16; 32]);
        let mut zf_buf = AlignedZf([0i16; 32]);

        unsafe {
            let mut a0 = v128_load(self.bu_i32.as_ptr() as *const v128);
            let mut a1 = v128_load(self.bu_i32.as_ptr().add(4) as *const v128);
            let xpair_ptr = xq_buf.0.as_ptr() as *const i32;
            for p in 0..D_POS_PAIRS {
                let xp = i32x4_splat(*xpair_ptr.add(p));
                let wp = self.u_blocks.get_unchecked(p).as_ptr() as *const v128;
                a0 = i32x4_add(a0, i32x4_dot_i16x8(xp, v128_load(wp)));
                a1 = i32x4_add(a1, i32x4_dot_i16x8(xp, v128_load(wp.add(1))));
            }

            let su = f32x4_splat(self.s_u_div32);
            let zf0 = wasm_fast_tanh!(f32x4_mul(f32x4_convert_i32x4(a0), su));
            let zf1 = wasm_fast_tanh!(f32x4_mul(f32x4_convert_i32x4(a1), su));
            let zq0 = f32x4_mul(f32x4_nearest(f32x4_pmin(f32x4_pmax(f32x4_mul(zf0, c_127), lo_127), hi_127)), c_inv127);
            let zq1 = f32x4_mul(f32x4_nearest(f32x4_pmin(f32x4_pmax(f32x4_mul(zf1, c_127), lo_127), hi_127)), c_inv127);

            let mut zq_arr = [0.0f32; 8];
            v128_store(zq_arr.as_mut_ptr() as *mut v128, zq0);
            v128_store(zq_arr.as_mut_ptr().add(4) as *mut v128, zq1);
            let r1_0 = f32x4(zq_arr[7], zq_arr[0], zq_arr[1], zq_arr[2]);
            let r1_1 = f32x4(zq_arr[3], zq_arr[4], zq_arr[5], zq_arr[6]);
            let r2_0 = f32x4(zq_arr[6], zq_arr[7], zq_arr[0], zq_arr[1]);
            let r2_1 = f32x4(zq_arr[2], zq_arr[3], zq_arr[4], zq_arr[5]);
            let vp = f32x4_splat(p_sym);

            macro_rules! store_8_i16 {
                ($v0:expr, $v1:expr, $off:expr) => {{
                    let s0 = f32x4_nearest(f32x4_pmin(f32x4_pmax(f32x4_mul($v0, c_127), lo_127), hi_127));
                    let s1 = f32x4_nearest(f32x4_pmin(f32x4_pmax(f32x4_mul($v1, c_127), lo_127), hi_127));
                    let pk = i16x8_narrow_i32x4(i32x4_trunc_sat_f32x4(s0), i32x4_trunc_sat_f32x4(s1));
                    v128_store(zf_buf.0.as_mut_ptr().add($off) as *mut v128, pk);
                }};
            }
            store_8_i16!(zq0, zq1, 0);
            store_8_i16!(f32x4_mul(zq0, vp), f32x4_mul(zq1, vp), 8);
            store_8_i16!(f32x4_mul(zq0, r1_0), f32x4_mul(zq1, r1_1), 16);
            store_8_i16!(f32x4_mul(zq0, r2_0), f32x4_mul(zq1, r2_1), 24);
        }

        let inv_scale = f32x4_splat(PRE_INV_SCALE);
        let mut sum_mg = f32x4_splat(0.0);
        let mut sum_eg = f32x4_splat(0.0);
        let wo_mg_ptr = self.wo_mg_f32.as_ptr();
        let wo_eg_ptr = self.wo_eg_f32.as_ptr();
        let bf_ptr = self.bf_i32.as_ptr();
        let zpair_ptr = zf_buf.0.as_ptr() as *const i32;

        macro_rules! tanh_dot4 {
            ($acc:expr, $idx:expr) => {{
                let pre = f32x4_mul(f32x4_convert_i32x4($acc), inv_scale);
                let hf = wasm_fast_tanh!(pre);
                let hq = f32x4_nearest(f32x4_mul(hf, c_127));
                sum_mg = f32x4_add(sum_mg, f32x4_mul(hq, v128_load(wo_mg_ptr.add($idx) as *const v128)));
                sum_eg = f32x4_add(sum_eg, f32x4_mul(hq, v128_load(wo_eg_ptr.add($idx) as *const v128)));
            }};
        }

        for blk in 0..4 {
            let j = blk * 32;
            unsafe {
                let mut a0 = v128_load(bf_ptr.add(j) as *const v128);
                let mut a1 = v128_load(bf_ptr.add(j + 4) as *const v128);
                let mut a2 = v128_load(bf_ptr.add(j + 8) as *const v128);
                let mut a3 = v128_load(bf_ptr.add(j + 12) as *const v128);
                let mut a4 = v128_load(bf_ptr.add(j + 16) as *const v128);
                let mut a5 = v128_load(bf_ptr.add(j + 20) as *const v128);
                let mut a6 = v128_load(bf_ptr.add(j + 24) as *const v128);
                let mut a7 = v128_load(bf_ptr.add(j + 28) as *const v128);

                let block_ptr = self.wf_blocks.0.get_unchecked(blk);
                for p in 0..K_EFF_PAIRS {
                    let zp = i32x4_splat(*zpair_ptr.add(p));
                    let row = block_ptr.get_unchecked(p).as_ptr() as *const v128;
                    a0 = i32x4_add(a0, i32x4_dot_i16x8(zp, v128_load(row)));
                    a1 = i32x4_add(a1, i32x4_dot_i16x8(zp, v128_load(row.add(1))));
                    a2 = i32x4_add(a2, i32x4_dot_i16x8(zp, v128_load(row.add(2))));
                    a3 = i32x4_add(a3, i32x4_dot_i16x8(zp, v128_load(row.add(3))));
                    a4 = i32x4_add(a4, i32x4_dot_i16x8(zp, v128_load(row.add(4))));
                    a5 = i32x4_add(a5, i32x4_dot_i16x8(zp, v128_load(row.add(5))));
                    a6 = i32x4_add(a6, i32x4_dot_i16x8(zp, v128_load(row.add(6))));
                    a7 = i32x4_add(a7, i32x4_dot_i16x8(zp, v128_load(row.add(7))));
                }
                tanh_dot4!(a0, j);
                tanh_dot4!(a1, j + 4);
                tanh_dot4!(a2, j + 8);
                tanh_dot4!(a3, j + 12);
                tanh_dot4!(a4, j + 16);
                tanh_dot4!(a5, j + 20);
                tanh_dot4!(a6, j + 24);
                tanh_dot4!(a7, j + 28);
            }
        }

        let hid_mg = f32x4_extract_lane::<0>(sum_mg)
            + f32x4_extract_lane::<1>(sum_mg)
            + f32x4_extract_lane::<2>(sum_mg)
            + f32x4_extract_lane::<3>(sum_mg);
        let hid_eg = f32x4_extract_lane::<0>(sum_eg)
            + f32x4_extract_lane::<1>(sum_eg)
            + f32x4_extract_lane::<2>(sum_eg)
            + f32x4_extract_lane::<3>(sum_eg);
        let sk_mg_i = i32x4_extract_lane::<0>(sk_mg_acc)
            + i32x4_extract_lane::<1>(sk_mg_acc)
            + i32x4_extract_lane::<2>(sk_mg_acc)
            + i32x4_extract_lane::<3>(sk_mg_acc);
        let sk_eg_i = i32x4_extract_lane::<0>(sk_eg_acc)
            + i32x4_extract_lane::<1>(sk_eg_acc)
            + i32x4_extract_lane::<2>(sk_eg_acc)
            + i32x4_extract_lane::<3>(sk_eg_acc);
        (
            hid_mg,
            hid_eg,
            (sk_mg_i as f32) * self.s_sk_mg_div32,
            (sk_eg_i as f32) * self.s_sk_eg_div32,
        )
    }

    #[cfg(all(target_arch = "x86_64", target_feature = "avx2", target_feature = "fma"))]
    #[cfg_attr(target_feature = "avxvnni", target_feature(enable = "avx2,fma,avxvnni"))]
    #[cfg_attr(not(target_feature = "avxvnni"), target_feature(enable = "avx2,fma"))]
    unsafe fn forward_avx2(&self, x_raw: &[f32; D_IN], p_sym: f32, q_sym: f32) -> (f32, f32, f32, f32) {
        use std::arch::x86_64::*;

        // Gather the 67 positional raw features into a 32B-aligned buffer (indices 67..72 = 0)
        #[repr(C, align(32))]
        struct AlignedF32([f32; 72]);
        let mut xp = AlignedF32([0.0f32; 72]);
        xp.0[0] = x_raw[1];
        xp.0[1] = x_raw[3];
        xp.0[2] = x_raw[5];
        xp.0[3] = x_raw[7];
        xp.0[4] = x_raw[9];
        xp.0[5..67].copy_from_slice(&x_raw[10..72]);

        let lo_127 = _mm256_set1_ps(-127.0);
        let hi_127 = _mm256_set1_ps(127.0);

        #[cfg(target_feature = "avxvnni")]
        #[repr(C, align(32))]
        struct AlignedXqU8([u8; 96]);
        #[cfg(target_feature = "avxvnni")]
        let mut xq_u8 = AlignedXqU8([128u8; 96]);

        #[cfg(not(target_feature = "avxvnni"))]
        #[repr(C, align(32))]
        struct AlignedXq([i16; 72]);
        #[cfg(not(target_feature = "avxvnni"))]
        let mut xq_buf = AlignedXq([0i16; 72]);

        let (sk_mg_acc, sk_eg_acc) = unsafe {
            let xp_ptr = xp.0.as_ptr();
            let off_ptr = POS_OFFSET.as_ptr();
            let inv_ptr = POS_INV_X32.as_ptr();

            #[cfg(target_feature = "avxvnni")]
            {
                let c_128 = _mm256_set1_ps(128.0);
                let out_ptr = xq_u8.0.as_mut_ptr();
                for c in 0..9 {
                    let idx = c * 8;
                    let xr = _mm256_load_ps(xp_ptr.add(idx));
                    let off = _mm256_loadu_ps(off_ptr.add(idx));
                    let inv = _mm256_loadu_ps(inv_ptr.add(idx));
                    let scaled = _mm256_mul_ps(_mm256_sub_ps(xr, off), inv);
                    let clamped = _mm256_min_ps(_mm256_max_ps(scaled, lo_127), hi_127);
                    let i32v = _mm256_cvtps_epi32(_mm256_add_ps(clamped, c_128));
                    let pk16 = _mm_packus_epi32(_mm256_castsi256_si128(i32v), _mm256_extracti128_si256(i32v, 1));
                    let pk8 = _mm_packus_epi16(pk16, pk16);
                    _mm_storel_epi64(out_ptr.add(idx) as *mut __m128i, pk8);
                }
                for k in D_POS..72 {
                    *xq_u8.0.get_unchecked_mut(k) = 128;
                }
                // 3-vector AVX-VNNI skip dot product with parallel accumulators (breaks 5-cycle vpdpbusd latency!)
                let xv0 = _mm256_load_si256(xq_u8.0.as_ptr() as *const __m256i);
                let xv1 = _mm256_load_si256(xq_u8.0.as_ptr().add(32) as *const __m256i);
                let xv2 = _mm256_load_si256(xq_u8.0.as_ptr().add(64) as *const __m256i);
                let sm = self.skip_mg_vnni.as_ptr() as *const __m256i;
                let se = self.skip_eg_vnni.as_ptr() as *const __m256i;
                let z = _mm256_setzero_si256();
                let am0 = vnni_dpbusd(_mm256_setr_epi32(self.skip_mg_vnni_bias, 0, 0, 0, 0, 0, 0, 0), xv0, _mm256_loadu_si256(sm));
                let am1 = vnni_dpbusd(z, xv1, _mm256_loadu_si256(sm.add(1)));
                let am2 = vnni_dpbusd(z, xv2, _mm256_loadu_si256(sm.add(2)));
                let ae0 = vnni_dpbusd(_mm256_setr_epi32(self.skip_eg_vnni_bias, 0, 0, 0, 0, 0, 0, 0), xv0, _mm256_loadu_si256(se));
                let ae1 = vnni_dpbusd(z, xv1, _mm256_loadu_si256(se.add(1)));
                let ae2 = vnni_dpbusd(z, xv2, _mm256_loadu_si256(se.add(2)));
                (_mm256_add_epi32(_mm256_add_epi32(am0, am1), am2), _mm256_add_epi32(_mm256_add_epi32(ae0, ae1), ae2))
            }

            #[cfg(not(target_feature = "avxvnni"))]
            {
                for c in 0..9 {
                    let idx = c * 8;
                    let xr = _mm256_load_ps(xp_ptr.add(idx));
                    let off = _mm256_loadu_ps(off_ptr.add(idx));
                    let inv = _mm256_loadu_ps(inv_ptr.add(idx));
                    let scaled = _mm256_mul_ps(_mm256_sub_ps(xr, off), inv);
                    let clamped = _mm256_min_ps(_mm256_max_ps(scaled, lo_127), hi_127);
                    let rnd = _mm256_round_ps(clamped, _MM_FROUND_TO_NEAREST_INT | _MM_FROUND_NO_EXC);
                    let i32v = _mm256_cvtps_epi32(rnd);
                    let packed = _mm_packs_epi32(_mm256_castsi256_si128(i32v), _mm256_extracti128_si256(i32v, 1));
                    _mm_storeu_si128(xq_buf.0.as_mut_ptr().add(idx) as *mut __m128i, packed);
                }
                for k in D_POS..72 {
                    *xq_buf.0.get_unchecked_mut(k) = 0;
                }
                let mut am = _mm256_setzero_si256();
                let mut ae = _mm256_setzero_si256();
                let xp_ptr = xq_buf.0.as_ptr() as *const __m256i;
                let sm_ptr = self.skip_mg_i16.as_ptr() as *const __m256i;
                let se_ptr = self.skip_eg_i16.as_ptr() as *const __m256i;
                for c in 0..4 {
                    let xv = _mm256_load_si256(xp_ptr.add(c));
                    am = _mm256_add_epi32(am, _mm256_madd_epi16(xv, _mm256_load_si256(sm_ptr.add(c))));
                    ae = _mm256_add_epi32(ae, _mm256_madd_epi16(xv, _mm256_load_si256(se_ptr.add(c))));
                }
                let tail_x = _mm_load_si128(xq_buf.0.as_ptr().add(64) as *const __m128i);
                let tail_sm = _mm_load_si128(self.skip_mg_i16.as_ptr().add(64) as *const __m128i);
                let tail_se = _mm_load_si128(self.skip_eg_i16.as_ptr().add(64) as *const __m128i);
                am = _mm256_add_epi32(am, _mm256_zextsi128_si256(_mm_madd_epi16(tail_x, tail_sm)));
                ae = _mm256_add_epi32(ae, _mm256_zextsi128_si256(_mm_madd_epi16(tail_x, tail_se)));
                (am, ae)
            }
        };

        let c_m3 = _mm256_set1_ps(-3.0);
        let c_p3 = _mm256_set1_ps(3.0);
        let c_27 = _mm256_set1_ps(27.0);
        let c_9 = _mm256_set1_ps(9.0);
        let c_127 = _mm256_set1_ps(127.0);
        let c_inv127 = _mm256_set1_ps(1.0 / 127.0);

        let c_two = _mm256_set1_ps(2.0);
        macro_rules! avx2_fast_tanh {
            ($x:expr) => {{
                let xc = _mm256_min_ps(_mm256_max_ps($x, c_m3), c_p3);
                let x2 = _mm256_mul_ps(xc, xc);
                let num = _mm256_mul_ps(xc, _mm256_add_ps(c_27, x2));
                let den = _mm256_fmadd_ps(c_9, x2, c_27);
                let r0 = _mm256_rcp_ps(den);
                let r1 = _mm256_mul_ps(r0, _mm256_fnmadd_ps(den, r0, c_two));
                _mm256_mul_ps(num, r1)
            }};
        }

        let _ = q_sym;
        #[cfg(target_feature = "avxvnni")]
        #[repr(C, align(32))]
        struct AlignedZfU8([u8; 32]);
        #[cfg(target_feature = "avxvnni")]
        let mut zf_u8 = AlignedZfU8([128u8; 32]);

        #[cfg(not(target_feature = "avxvnni"))]
        #[repr(C, align(32))]
        struct AlignedZf([i16; 32]);
        #[cfg(not(target_feature = "avxvnni"))]
        let mut zf_buf = AlignedZf([0i16; 32]);

        unsafe {
            #[cfg(target_feature = "avxvnni")]
            let acc = {
                // 4-way accumulator unrolling breaks the 5-cycle vpdpbusd serial latency chain (~4x faster Layer 1!)
                let mut a0 = _mm256_load_si256(self.bu_vnni_i32.as_ptr() as *const __m256i);
                let mut a1 = _mm256_setzero_si256();
                let mut a2 = _mm256_setzero_si256();
                let mut a3 = _mm256_setzero_si256();
                let xq_ptr = xq_u8.0.as_ptr() as *const i32;
                let mut q = 0usize;
                while q + 3 < D_POS_QUADS {
                    a0 = vnni_dpbusd(a0, _mm256_set1_epi32(*xq_ptr.add(q)), _mm256_load_si256(self.u_vnni.get_unchecked(q).as_ptr() as *const __m256i));
                    a1 = vnni_dpbusd(a1, _mm256_set1_epi32(*xq_ptr.add(q + 1)), _mm256_load_si256(self.u_vnni.get_unchecked(q + 1).as_ptr() as *const __m256i));
                    a2 = vnni_dpbusd(a2, _mm256_set1_epi32(*xq_ptr.add(q + 2)), _mm256_load_si256(self.u_vnni.get_unchecked(q + 2).as_ptr() as *const __m256i));
                    a3 = vnni_dpbusd(a3, _mm256_set1_epi32(*xq_ptr.add(q + 3)), _mm256_load_si256(self.u_vnni.get_unchecked(q + 3).as_ptr() as *const __m256i));
                    q += 4;
                }
                while q < D_POS_QUADS {
                    a0 = vnni_dpbusd(a0, _mm256_set1_epi32(*xq_ptr.add(q)), _mm256_load_si256(self.u_vnni.get_unchecked(q).as_ptr() as *const __m256i));
                    q += 1;
                }
                _mm256_add_epi32(_mm256_add_epi32(a0, a1), _mm256_add_epi32(a2, a3))
            };

            #[cfg(not(target_feature = "avxvnni"))]
            let acc = {
                let mut a = _mm256_load_si256(self.bu_i32.as_ptr() as *const __m256i);
                let xpair_ptr = xq_buf.0.as_ptr() as *const i32;
                for p in 0..D_POS_PAIRS {
                    let xp = _mm256_set1_epi32(*xpair_ptr.add(p));
                    let w = _mm256_load_si256(self.u_blocks.get_unchecked(p).as_ptr() as *const __m256i);
                    a = _mm256_add_epi32(a, _mm256_madd_epi16(xp, w));
                }
                a
            };

            let z_pre = _mm256_mul_ps(_mm256_cvtepi32_ps(acc), _mm256_set1_ps(self.s_u_div32));
            let z_f = avx2_fast_tanh!(z_pre);
            let z_q_f = _mm256_round_ps(
                _mm256_min_ps(_mm256_max_ps(_mm256_mul_ps(z_f, c_127), lo_127), hi_127),
                _MM_FROUND_TO_NEAREST_INT | _MM_FROUND_NO_EXC,
            );
            let zq_v = _mm256_mul_ps(z_q_f, c_inv127);

            // Ultra-fast 4-vector AVX2 expansion: [z(8), p_sym*z(8), z*roll(z,1)(8), z*roll(z,2)(8)]
            let vp = _mm256_set1_ps(p_sym);
            let idx_r1 = _mm256_setr_epi32(7, 0, 1, 2, 3, 4, 5, 6);
            let idx_r2 = _mm256_setr_epi32(6, 7, 0, 1, 2, 3, 4, 5);
            let r1 = _mm256_permutevar8x32_ps(zq_v, idx_r1);
            let r2 = _mm256_permutevar8x32_ps(zq_v, idx_r2);

            #[cfg(target_feature = "avxvnni")]
            {
                let c_128 = _mm256_set1_ps(128.0);
                macro_rules! store_8_u8 {
                    ($fv:expr, $off:expr) => {{
                        let sc = _mm256_min_ps(_mm256_max_ps(_mm256_mul_ps($fv, c_127), lo_127), hi_127);
                        let i32v = _mm256_cvtps_epi32(_mm256_add_ps(sc, c_128));
                        let pk16 = _mm_packus_epi32(_mm256_castsi256_si128(i32v), _mm256_extracti128_si256(i32v, 1));
                        let pk8 = _mm_packus_epi16(pk16, pk16);
                        _mm_storel_epi64(zf_u8.0.as_mut_ptr().add($off) as *mut __m128i, pk8);
                    }};
                }
                store_8_u8!(zq_v, 0);
                store_8_u8!(_mm256_mul_ps(zq_v, vp), 8);
                store_8_u8!(_mm256_mul_ps(zq_v, r1), 16);
                store_8_u8!(_mm256_mul_ps(zq_v, r2), 24);
            }

            #[cfg(not(target_feature = "avxvnni"))]
            {
                macro_rules! store_8_i16 {
                    ($fv:expr, $off:expr) => {{
                        let sc = _mm256_min_ps(_mm256_max_ps(_mm256_mul_ps($fv, c_127), lo_127), hi_127);
                        let rnd = _mm256_round_ps(sc, _MM_FROUND_TO_NEAREST_INT | _MM_FROUND_NO_EXC);
                        let i32v = _mm256_cvtps_epi32(rnd);
                        let pk = _mm_packs_epi32(_mm256_castsi256_si128(i32v), _mm256_extracti128_si256(i32v, 1));
                        _mm_storeu_si128(zf_buf.0.as_mut_ptr().add($off) as *mut __m128i, pk);
                    }};
                }
                store_8_i16!(zq_v, 0);
                store_8_i16!(_mm256_mul_ps(zq_v, vp), 8);
                store_8_i16!(_mm256_mul_ps(zq_v, r1), 16);
                store_8_i16!(_mm256_mul_ps(zq_v, r2), 24);
            }
        }

        // Layer 2: Mandelbrot synthesized 32 -> 128 (4 exact 32-neuron blocks, 8 VNNI quads!) + W_out dot
        #[cfg(target_feature = "avxvnni")]
        let inv_scale = _mm256_set1_ps(self.vnni_pre_inv_scale);
        #[cfg(not(target_feature = "avxvnni"))]
        let inv_scale = _mm256_set1_ps(PRE_INV_SCALE);

        let mut sum_mg = _mm256_setzero_ps();
        let mut sum_eg = _mm256_setzero_ps();

        let wo_mg_ptr = self.wo_mg_f32.as_ptr();
        let wo_eg_ptr = self.wo_eg_f32.as_ptr();

        macro_rules! tanh_dot {
            ($acc:expr, $idx:expr) => {{
                let pre = _mm256_mul_ps(_mm256_cvtepi32_ps($acc), inv_scale);
                let hf = avx2_fast_tanh!(pre);
                let hq = _mm256_round_ps(
                    _mm256_mul_ps(hf, c_127),
                    _MM_FROUND_TO_NEAREST_INT | _MM_FROUND_NO_EXC,
                );
                sum_mg = _mm256_fmadd_ps(hq, _mm256_load_ps(wo_mg_ptr.add($idx)), sum_mg);
                sum_eg = _mm256_fmadd_ps(hq, _mm256_load_ps(wo_eg_ptr.add($idx)), sum_eg);
            }};
        }

        #[cfg(target_feature = "avxvnni")]
        {
            let bf_ptr = self.bf_vnni_i32.as_ptr();
            let zq_ptr = zf_u8.0.as_ptr() as *const i32;
            for blk in 0..4 {
                let j = blk * 32;
                unsafe {
                    let mut a0 = _mm256_load_si256(bf_ptr.add(j) as *const __m256i);
                    let mut a1 = _mm256_load_si256(bf_ptr.add(j + 8) as *const __m256i);
                    let mut a2 = _mm256_load_si256(bf_ptr.add(j + 16) as *const __m256i);
                    let mut a3 = _mm256_load_si256(bf_ptr.add(j + 24) as *const __m256i);

                    let block_ptr = self.wf_vnni.0.get_unchecked(blk);
                    for q in 0..K_EFF_QUADS {
                        let zq = _mm256_set1_epi32(*zq_ptr.add(q));
                        let row = block_ptr.get_unchecked(q).as_ptr() as *const __m256i;
                        a0 = vnni_dpbusd(a0, zq, _mm256_load_si256(row));
                        a1 = vnni_dpbusd(a1, zq, _mm256_load_si256(row.add(1)));
                        a2 = vnni_dpbusd(a2, zq, _mm256_load_si256(row.add(2)));
                        a3 = vnni_dpbusd(a3, zq, _mm256_load_si256(row.add(3)));
                    }
                    tanh_dot!(a0, j);
                    tanh_dot!(a1, j + 8);
                    tanh_dot!(a2, j + 16);
                    tanh_dot!(a3, j + 24);
                }
            }
        }

        #[cfg(not(target_feature = "avxvnni"))]
        {
            let bf_ptr = self.bf_i32.as_ptr();
            let zpair_ptr = zf_buf.0.as_ptr() as *const i32;
            for blk in 0..4 {
                let j = blk * 32;
                unsafe {
                    let mut a0 = _mm256_load_si256(bf_ptr.add(j) as *const __m256i);
                    let mut a1 = _mm256_load_si256(bf_ptr.add(j + 8) as *const __m256i);
                    let mut a2 = _mm256_load_si256(bf_ptr.add(j + 16) as *const __m256i);
                    let mut a3 = _mm256_load_si256(bf_ptr.add(j + 24) as *const __m256i);

                    let block_ptr = self.wf_blocks.0.get_unchecked(blk);
                    for p in 0..K_EFF_PAIRS {
                        let zp = _mm256_set1_epi32(*zpair_ptr.add(p));
                        let row = block_ptr.get_unchecked(p).as_ptr() as *const __m256i;
                        a0 = _mm256_add_epi32(a0, _mm256_madd_epi16(zp, _mm256_load_si256(row)));
                        a1 = _mm256_add_epi32(a1, _mm256_madd_epi16(zp, _mm256_load_si256(row.add(1))));
                        a2 = _mm256_add_epi32(a2, _mm256_madd_epi16(zp, _mm256_load_si256(row.add(2))));
                        a3 = _mm256_add_epi32(a3, _mm256_madd_epi16(zp, _mm256_load_si256(row.add(3))));
                    }
                    tanh_dot!(a0, j);
                    tanh_dot!(a1, j + 8);
                    tanh_dot!(a2, j + 16);
                    tanh_dot!(a3, j + 24);
                }
            }
        }

        let mut buf_mg = [0.0f32; 8];
        let mut buf_eg = [0.0f32; 8];
        let mut skm_buf = [0i32; 8];
        let mut ske_buf = [0i32; 8];
        unsafe {
            _mm256_storeu_ps(buf_mg.as_mut_ptr(), sum_mg);
            _mm256_storeu_ps(buf_eg.as_mut_ptr(), sum_eg);
            _mm256_storeu_si256(skm_buf.as_mut_ptr() as *mut __m256i, sk_mg_acc);
            _mm256_storeu_si256(ske_buf.as_mut_ptr() as *mut __m256i, sk_eg_acc);
        }
        let hid_mg: f32 = buf_mg.iter().sum();
        let hid_eg: f32 = buf_eg.iter().sum();
        let sk_mg = (skm_buf.iter().sum::<i32>() as f32) * self.s_sk_mg_div32;
        let sk_eg = (ske_buf.iter().sum::<i32>() as f32) * self.s_sk_eg_div32;
        (hid_mg, hid_eg, sk_mg, sk_eg)
    }

    #[cfg(all(
        target_arch = "x86_64",
        target_feature = "sse4.1",
        not(all(target_feature = "avx2", target_feature = "fma"))
    ))]
    #[target_feature(enable = "sse4.1")]
    unsafe fn forward_sse41(&self, x_raw: &[f32; D_IN], p_sym: f32, q_sym: f32) -> (f32, f32, f32, f32) {
        use std::arch::x86_64::*;

        #[repr(C, align(16))]
        struct AlignedXp([f32; 72]);
        let mut xp = AlignedXp([0.0; 72]);
        xp.0[0] = x_raw[1];
        xp.0[1] = x_raw[3];
        xp.0[2] = x_raw[5];
        xp.0[3] = x_raw[7];
        xp.0[4] = x_raw[9];
        xp.0[5..67].copy_from_slice(&x_raw[10..72]);

        let lo_127 = _mm_set1_ps(-127.0);
        let hi_127 = _mm_set1_ps(127.0);

        #[repr(C, align(16))]
        struct AlignedXq([i16; 72]);
        let mut xq_buf = AlignedXq([0i16; 72]);

        let (sk_mg_acc, sk_eg_acc) = unsafe {
            let xp_ptr = xp.0.as_ptr();
            let off_ptr = POS_OFFSET.as_ptr();
            let inv_ptr = POS_INV_X32.as_ptr();

            for c in 0..9 {
                let idx = c * 8;
                let xr0 = _mm_load_ps(xp_ptr.add(idx));
                let xr1 = _mm_load_ps(xp_ptr.add(idx + 4));
                let sc0 = _mm_mul_ps(_mm_sub_ps(xr0, _mm_loadu_ps(off_ptr.add(idx))), _mm_loadu_ps(inv_ptr.add(idx)));
                let sc1 = _mm_mul_ps(_mm_sub_ps(xr1, _mm_loadu_ps(off_ptr.add(idx + 4))), _mm_loadu_ps(inv_ptr.add(idx + 4)));
                let cl0 = _mm_min_ps(_mm_max_ps(sc0, lo_127), hi_127);
                let cl1 = _mm_min_ps(_mm_max_ps(sc1, lo_127), hi_127);
                let r0 = _mm_round_ps(cl0, _MM_FROUND_TO_NEAREST_INT | _MM_FROUND_NO_EXC);
                let r1 = _mm_round_ps(cl1, _MM_FROUND_TO_NEAREST_INT | _MM_FROUND_NO_EXC);
                let pk = _mm_packs_epi32(_mm_cvtps_epi32(r0), _mm_cvtps_epi32(r1));
                _mm_store_si128(xq_buf.0.as_mut_ptr().add(idx) as *mut __m128i, pk);
            }
            for k in D_POS..72 {
                *xq_buf.0.get_unchecked_mut(k) = 0;
            }

            let mut am = _mm_setzero_si128();
            let mut ae = _mm_setzero_si128();
            let xv_ptr = xq_buf.0.as_ptr() as *const __m128i;
            let sm_ptr = self.skip_mg_i16.as_ptr() as *const __m128i;
            let se_ptr = self.skip_eg_i16.as_ptr() as *const __m128i;
            for c in 0..9 {
                let xv = _mm_load_si128(xv_ptr.add(c));
                am = _mm_add_epi32(am, _mm_madd_epi16(xv, _mm_load_si128(sm_ptr.add(c))));
                ae = _mm_add_epi32(ae, _mm_madd_epi16(xv, _mm_load_si128(se_ptr.add(c))));
            }
            (am, ae)
        };

        let c_m3 = _mm_set1_ps(-3.0);
        let c_p3 = _mm_set1_ps(3.0);
        let c_27 = _mm_set1_ps(27.0);
        let c_9 = _mm_set1_ps(9.0);
        let c_127 = _mm_set1_ps(127.0);
        let c_inv127 = _mm_set1_ps(1.0 / 127.0);
        let c_two = _mm_set1_ps(2.0);

        macro_rules! sse_fast_tanh {
            ($x:expr) => {{
                let xc = _mm_min_ps(_mm_max_ps($x, c_m3), c_p3);
                let x2 = _mm_mul_ps(xc, xc);
                let num = _mm_mul_ps(xc, _mm_add_ps(c_27, x2));
                let den = _mm_add_ps(_mm_mul_ps(c_9, x2), c_27);
                let r0 = _mm_rcp_ps(den);
                let r1 = _mm_mul_ps(r0, _mm_sub_ps(c_two, _mm_mul_ps(den, r0)));
                _mm_mul_ps(num, r1)
            }};
        }

        let _ = q_sym;
        #[repr(C, align(16))]
        struct AlignedZf([i16; 32]);
        let mut zf_buf = AlignedZf([0i16; 32]);

        unsafe {
            let mut a0 = _mm_load_si128(self.bu_i32.as_ptr() as *const __m128i);
            let mut a1 = _mm_load_si128(self.bu_i32.as_ptr().add(4) as *const __m128i);
            let xpair_ptr = xq_buf.0.as_ptr() as *const i32;
            for p in 0..D_POS_PAIRS {
                let xp = _mm_set1_epi32(*xpair_ptr.add(p));
                let wp = self.u_blocks.get_unchecked(p).as_ptr() as *const __m128i;
                a0 = _mm_add_epi32(a0, _mm_madd_epi16(xp, _mm_load_si128(wp)));
                a1 = _mm_add_epi32(a1, _mm_madd_epi16(xp, _mm_load_si128(wp.add(1))));
            }

            let su = _mm_set1_ps(self.s_u_div32);
            let zf0 = sse_fast_tanh!(_mm_mul_ps(_mm_cvtepi32_ps(a0), su));
            let zf1 = sse_fast_tanh!(_mm_mul_ps(_mm_cvtepi32_ps(a1), su));
            let zq0 = _mm_mul_ps(
                _mm_round_ps(_mm_min_ps(_mm_max_ps(_mm_mul_ps(zf0, c_127), lo_127), hi_127), _MM_FROUND_TO_NEAREST_INT | _MM_FROUND_NO_EXC),
                c_inv127,
            );
            let zq1 = _mm_mul_ps(
                _mm_round_ps(_mm_min_ps(_mm_max_ps(_mm_mul_ps(zf1, c_127), lo_127), hi_127), _MM_FROUND_TO_NEAREST_INT | _MM_FROUND_NO_EXC),
                c_inv127,
            );

            let mut zq_arr = [0.0f32; 8];
            _mm_storeu_ps(zq_arr.as_mut_ptr(), zq0);
            _mm_storeu_ps(zq_arr.as_mut_ptr().add(4), zq1);
            let r1_0 = _mm_setr_ps(zq_arr[7], zq_arr[0], zq_arr[1], zq_arr[2]);
            let r1_1 = _mm_setr_ps(zq_arr[3], zq_arr[4], zq_arr[5], zq_arr[6]);
            let r2_0 = _mm_setr_ps(zq_arr[6], zq_arr[7], zq_arr[0], zq_arr[1]);
            let r2_1 = _mm_setr_ps(zq_arr[2], zq_arr[3], zq_arr[4], zq_arr[5]);
            let vp = _mm_set1_ps(p_sym);

            macro_rules! store_8_i16 {
                ($v0:expr, $v1:expr, $off:expr) => {{
                    let s0 = _mm_round_ps(_mm_min_ps(_mm_max_ps(_mm_mul_ps($v0, c_127), lo_127), hi_127), _MM_FROUND_TO_NEAREST_INT | _MM_FROUND_NO_EXC);
                    let s1 = _mm_round_ps(_mm_min_ps(_mm_max_ps(_mm_mul_ps($v1, c_127), lo_127), hi_127), _MM_FROUND_TO_NEAREST_INT | _MM_FROUND_NO_EXC);
                    let pk = _mm_packs_epi32(_mm_cvtps_epi32(s0), _mm_cvtps_epi32(s1));
                    _mm_store_si128(zf_buf.0.as_mut_ptr().add($off) as *mut __m128i, pk);
                }};
            }
            store_8_i16!(zq0, zq1, 0);
            store_8_i16!(_mm_mul_ps(zq0, vp), _mm_mul_ps(zq1, vp), 8);
            store_8_i16!(_mm_mul_ps(zq0, r1_0), _mm_mul_ps(zq1, r1_1), 16);
            store_8_i16!(_mm_mul_ps(zq0, r2_0), _mm_mul_ps(zq1, r2_1), 24);
        }

        let inv_scale = _mm_set1_ps(PRE_INV_SCALE);
        let mut sum_mg = _mm_setzero_ps();
        let mut sum_eg = _mm_setzero_ps();
        let wo_mg_ptr = self.wo_mg_f32.as_ptr();
        let wo_eg_ptr = self.wo_eg_f32.as_ptr();
        let bf_ptr = self.bf_i32.as_ptr();
        let zpair_ptr = zf_buf.0.as_ptr() as *const i32;

        macro_rules! tanh_dot4 {
            ($acc:expr, $idx:expr) => {{
                let pre = _mm_mul_ps(_mm_cvtepi32_ps($acc), inv_scale);
                let hf = sse_fast_tanh!(pre);
                let hq = _mm_round_ps(_mm_mul_ps(hf, c_127), _MM_FROUND_TO_NEAREST_INT | _MM_FROUND_NO_EXC);
                sum_mg = _mm_add_ps(sum_mg, _mm_mul_ps(hq, _mm_load_ps(wo_mg_ptr.add($idx))));
                sum_eg = _mm_add_ps(sum_eg, _mm_mul_ps(hq, _mm_load_ps(wo_eg_ptr.add($idx))));
            }};
        }

        for blk in 0..4 {
            let j = blk * 32;
            unsafe {
                let mut a0 = _mm_load_si128(bf_ptr.add(j) as *const __m128i);
                let mut a1 = _mm_load_si128(bf_ptr.add(j + 4) as *const __m128i);
                let mut a2 = _mm_load_si128(bf_ptr.add(j + 8) as *const __m128i);
                let mut a3 = _mm_load_si128(bf_ptr.add(j + 12) as *const __m128i);
                let mut a4 = _mm_load_si128(bf_ptr.add(j + 16) as *const __m128i);
                let mut a5 = _mm_load_si128(bf_ptr.add(j + 20) as *const __m128i);
                let mut a6 = _mm_load_si128(bf_ptr.add(j + 24) as *const __m128i);
                let mut a7 = _mm_load_si128(bf_ptr.add(j + 28) as *const __m128i);

                let block_ptr = self.wf_blocks.0.get_unchecked(blk);
                for p in 0..K_EFF_PAIRS {
                    let zp = _mm_set1_epi32(*zpair_ptr.add(p));
                    let row = block_ptr.get_unchecked(p).as_ptr() as *const __m128i;
                    a0 = _mm_add_epi32(a0, _mm_madd_epi16(zp, _mm_load_si128(row)));
                    a1 = _mm_add_epi32(a1, _mm_madd_epi16(zp, _mm_load_si128(row.add(1))));
                    a2 = _mm_add_epi32(a2, _mm_madd_epi16(zp, _mm_load_si128(row.add(2))));
                    a3 = _mm_add_epi32(a3, _mm_madd_epi16(zp, _mm_load_si128(row.add(3))));
                    a4 = _mm_add_epi32(a4, _mm_madd_epi16(zp, _mm_load_si128(row.add(4))));
                    a5 = _mm_add_epi32(a5, _mm_madd_epi16(zp, _mm_load_si128(row.add(5))));
                    a6 = _mm_add_epi32(a6, _mm_madd_epi16(zp, _mm_load_si128(row.add(6))));
                    a7 = _mm_add_epi32(a7, _mm_madd_epi16(zp, _mm_load_si128(row.add(7))));
                }
                tanh_dot4!(a0, j);
                tanh_dot4!(a1, j + 4);
                tanh_dot4!(a2, j + 8);
                tanh_dot4!(a3, j + 12);
                tanh_dot4!(a4, j + 16);
                tanh_dot4!(a5, j + 20);
                tanh_dot4!(a6, j + 24);
                tanh_dot4!(a7, j + 28);
            }
        }

        let mut buf_mg = [0.0f32; 4];
        let mut buf_eg = [0.0f32; 4];
        let mut skm_buf = [0i32; 4];
        let mut ske_buf = [0i32; 4];
        unsafe {
            _mm_storeu_ps(buf_mg.as_mut_ptr(), sum_mg);
            _mm_storeu_ps(buf_eg.as_mut_ptr(), sum_eg);
            _mm_storeu_si128(skm_buf.as_mut_ptr() as *mut __m128i, sk_mg_acc);
            _mm_storeu_si128(ske_buf.as_mut_ptr() as *mut __m128i, sk_eg_acc);
        }
        let hid_mg: f32 = buf_mg.iter().sum();
        let hid_eg: f32 = buf_eg.iter().sum();
        let sk_mg = (skm_buf.iter().sum::<i32>() as f32) * self.s_sk_mg_div32;
        let sk_eg = (ske_buf.iter().sum::<i32>() as f32) * self.s_sk_eg_div32;
        (hid_mg, hid_eg, sk_mg, sk_eg)
    }
}

#[inline(always)]
fn file_fill(mut b: u64) -> u64 {
    b |= b << 8;
    b |= b >> 8;
    b |= b << 16;
    b |= b >> 16;
    b |= b << 32;
    b |= b >> 32;
    b
}

#[inline(always)]
fn side_neighbors(bb: u64) -> u64 {
    ((bb & !FILE_MASKS[0]) >> 1) | ((bb & !FILE_MASKS[7]) << 1)
}

#[inline(always)]
fn pawn_attacks_bb(pawns: u64, color: Color) -> u64 {
    if color == Color::White {
        ((pawns & !FILE_MASKS[0]) << 7) | ((pawns & !FILE_MASKS[7]) << 9)
    } else {
        ((pawns & !FILE_MASKS[0]) >> 9) | ((pawns & !FILE_MASKS[7]) >> 7)
    }
}

#[allow(dead_code)]
#[inline(always)]
fn pinned_count_fast(board: &Board, ksq: usize, us: usize, them: usize, k_diag: u64, k_orth: u64) -> i32 {
    let own_occ = board.occ[us];
    let diag_sliders = board.pieces[them][2] | board.pieces[them][4];
    let orth_sliders = board.pieces[them][3] | board.pieces[them][4];
    let mut cnt = 0i32;
    let d_block = k_diag & own_occ;
    if d_block != 0 && (EVAL_MASKS.diag_rays[ksq] & diag_sliders) != 0 {
        let mut snipers = (bishop_attacks(ksq, board.all_occ ^ d_block) & !k_diag) & diag_sliders;
        while snipers != 0 {
            let s_sq = pop_lsb(&mut snipers);
            let b = EVAL_MASKS.between[ksq][s_sq] & board.all_occ;
            if b.count_ones() == 1 && (b & own_occ) != 0 {
                cnt += 1;
            }
        }
    }
    let o_block = k_orth & own_occ;
    if o_block != 0 && (EVAL_MASKS.orth_rays[ksq] & orth_sliders) != 0 {
        let mut snipers = (rook_attacks(ksq, board.all_occ ^ o_block) & !k_orth) & orth_sliders;
        while snipers != 0 {
            let s_sq = pop_lsb(&mut snipers);
            let b = EVAL_MASKS.between[ksq][s_sq] & board.all_occ;
            if b.count_ones() == 1 && (b & own_occ) != 0 {
                cnt += 1;
            }
        }
    }
    cnt
}

#[inline(always)]
fn up_fill(mut b: u64) -> u64 {
    b |= b << 8;
    b |= b << 16;
    b |= b << 32;
    b
}

#[inline(always)]
fn down_fill(mut b: u64) -> u64 {
    b |= b >> 8;
    b |= b >> 16;
    b |= b >> 32;
    b
}

#[inline(always)]
fn files3(kf: usize) -> u64 {
    FILE_MASKS[kf]
        | if kf > 0 { FILE_MASKS[kf - 1] } else { 0 }
        | if kf < 7 { FILE_MASKS[kf + 1] } else { 0 }
}

#[inline(always)]
fn cheb(sq1: usize, sq2: usize) -> i32 {
    let df = ((sq1 % 8) as i32 - (sq2 % 8) as i32).abs();
    let dr = ((sq1 / 8) as i32 - (sq2 / 8) as i32).abs();
    df.max(dr)
}

#[inline(always)]
fn king_shelter(pawns: u64, ksq: usize, col: Color) -> i32 {
    let kr = if col == Color::White { ksq / 8 } else { 7 - (ksq / 8) };
    if kr > 1 {
        return 0;
    }
    let f3 = files3(ksq % 8);
    let r1 = if col == Color::White { 0xFF00u64 } else { 0x00FF_0000_0000_0000u64 };
    let r2 = if col == Color::White { 0xFF_0000u64 } else { 0x0000_FF00_0000_0000u64 };
    2 * (pawns & f3 & r1).count_ones() as i32 + (pawns & f3 & r2).count_ones() as i32
}

#[inline(always)]
fn king_storm(att_pawns: u64, target_ksq: usize, att_col: Color) -> i32 {
    let f3 = files3(target_ksq % 8);
    let r5 = if att_col == Color::White { 0x0000_00FF_0000_0000u64 } else { 0x0000_0000_FF00_0000u64 };
    let r6 = if att_col == Color::White { 0x0000_FF00_0000_0000u64 } else { 0x0000_0000_00FF_0000u64 };
    (att_pawns & f3 & r5).count_ones() as i32 + 2 * (att_pawns & f3 & r6).count_ones() as i32
}

#[inline(always)]
fn central_space(pawns: u64, opp_p_att: u64, col: Color) -> i32 {
    let (zone, behind) = if col == Color::White {
        (CENTRAL_FILES & 0x0000_0000_FFFF_FF00u64, (pawns >> 8) | (pawns >> 16) | (pawns >> 24))
    } else {
        (CENTRAL_FILES & 0x00FF_FFFF_0000_0000u64, (pawns << 8) | (pawns << 16) | (pawns << 24))
    };
    let safe = zone & !pawns & !opp_p_att;
    safe.count_ones() as i32 + (safe & behind).count_ones() as i32
}

#[inline(always)]
fn weak_holes(att_col: Color, opp_p_att: u64) -> i32 {
    let (zone, span) = if att_col == Color::White {
        (CENTRAL_FILES & 0x0000_FFFF_0000_0000u64, down_fill(opp_p_att))
    } else {
        (CENTRAL_FILES & 0x0000_0000_FFFF_0000u64, up_fill(opp_p_att))
    };
    (zone & !span).count_ones() as i32
}

#[inline(always)]
fn weak_pawns(pawns: u64, col: Color) -> i32 {
    let nb = side_neighbors(pawns);
    let support = if col == Color::White { up_fill(nb) } else { down_fill(nb) };
    (pawns & !support).count_ones() as i32
}

/// Streamlined extraction of the 72 STM-perspective Zero-PST bitboard features + phase [0..24].
pub fn extract_72_features(board: &Board) -> ([f32; D_IN], i32) {
    extract_72_features_impl(board, None)
}

#[inline]
pub fn extract_72_features_cached(board: &Board, pawn_cache: &mut PawnCache) -> ([f32; D_IN], i32) {
    extract_72_features_impl(board, Some(pawn_cache))
}

#[inline(always)]
fn extract_72_features_impl(board: &Board, pawn_cache: Option<&mut PawnCache>) -> ([f32; D_IN], i32) {
    let us = board.side;
    let them = us.flip();
    let u = us.index();
    let t = them.index();

    let mut x = [0.0f32; D_IN];

    let own_p_cnt = board.pieces[u][0].count_ones() as i32;
    let opp_p_cnt = board.pieces[t][0].count_ones() as i32;
    let own_n_cnt = board.pieces[u][1].count_ones() as i32;
    let opp_n_cnt = board.pieces[t][1].count_ones() as i32;
    let own_b_cnt = board.pieces[u][2].count_ones() as i32;
    let opp_b_cnt = board.pieces[t][2].count_ones() as i32;
    let own_r_cnt = board.pieces[u][3].count_ones() as i32;
    let opp_r_cnt = board.pieces[t][3].count_ones() as i32;
    let own_q_cnt = board.pieces[u][4].count_ones() as i32;
    let opp_q_cnt = board.pieces[t][4].count_ones() as i32;

    x[0] = (own_p_cnt - opp_p_cnt) as f32;
    x[1] = (own_p_cnt + opp_p_cnt) as f32;
    x[2] = (own_n_cnt - opp_n_cnt) as f32;
    x[3] = (own_n_cnt + opp_n_cnt) as f32;
    x[4] = (own_b_cnt - opp_b_cnt) as f32;
    x[5] = (own_b_cnt + opp_b_cnt) as f32;
    x[6] = (own_r_cnt - opp_r_cnt) as f32;
    x[7] = (own_r_cnt + opp_r_cnt) as f32;
    x[8] = (own_q_cnt - opp_q_cnt) as f32;
    x[9] = (own_q_cnt + opp_q_cnt) as f32;

    let phase = (own_n_cnt + opp_n_cnt + own_b_cnt + opp_b_cnt
        + 2 * (own_r_cnt + opp_r_cnt)
        + 4 * (own_q_cnt + opp_q_cnt))
        .min(24);
    x[10] = (phase as f32) * (1.0 / 24.0);
    x[11] = ((own_b_cnt >= 2) as i32 - (opp_b_cnt >= 2) as i32) as f32;

    let own_p = board.pieces[u][0];
    let opp_p = board.pieces[t][0];
    let flip_mask = if us == Color::White { 0usize } else { 56usize };
    const INV_7: f32 = 1.0 / 7.0;

    let p_salt = if us == Color::Black { 0xA5A5_5A5A_1234_5678u64 } else { 0u64 };
    let pawn_key = (board.pawn_hash ^ p_salt) | (1u64 << 63);
    let computed_pe;
    let pe: &PawnCacheEntry = if let Some(pc) = pawn_cache {
        let p_idx = (pawn_key as usize) & (PAWN_CACHE_SIZE - 1);
        if pc.entries[p_idx].key != pawn_key {
            pc.entries[p_idx] = compute_pawn_entry(pawn_key, own_p, opp_p, own_p_cnt, opp_p_cnt, us, them, u, t, flip_mask);
        }
        &pc.entries[p_idx]
    } else {
        computed_pe = compute_pawn_entry(pawn_key, own_p, opp_p, own_p_cnt, opp_p_cnt, us, them, u, t, flip_mask);
        &computed_pe
    };

    let own_files = pe.own_files;
    let opp_files = pe.opp_files;
    let own_p_att = pe.own_p_att;
    let opp_p_att = pe.opp_p_att;
    x[12] = pe.f12;
    x[13] = pe.f13;
    x[14] = pe.f14;
    x[15] = pe.f15;
    x[16] = pe.f16;
    x[18] = pe.f18;
    x[30] = pe.f30;
    x[35] = pe.f35;
    x[51] = pe.f51;
    x[52] = pe.f52;
    x[55] = pe.f55;
    x[56] = pe.f56;
    x[66] = pe.f66;
    x[67] = pe.f67;
    x[70] = pe.f70;

    let mut own_pp_stops = 0u64;
    let mut opp_pp_stops = 0u64;
    let mut pp_king_prox = 0i32;
    let mut own_unstop = 0i32;
    let mut opp_unstop = 0i32;
    let mut own_behind_pp_mask = 0u64;
    let mut opp_behind_pp_mask = 0u64;

    let ok_sq = board.king_sq(us);
    let xk_sq = board.king_sq(them);
    let own_occ = board.occ[u];
    let opp_occ = board.occ[t];
    let opp_no_pieces = opp_occ == (opp_p | (1u64 << xk_sq));
    let own_no_pieces = own_occ == (own_p | (1u64 << ok_sq));

    let mut bb = pe.own_pp_bb;
    while bb != 0 {
        let sq = pop_lsb(&mut bb);
        let f = sq % 8;
        let r = ((sq ^ flip_mask) / 8) as i32;
        let stop_sq = if us == Color::White { sq + 8 } else { sq - 8 };
        own_pp_stops |= 1u64 << stop_sq;
        pp_king_prox += cheb(xk_sq, stop_sq) - cheb(ok_sq, stop_sq);
        own_behind_pp_mask |= EVAL_MASKS.behind_file[u][sq];
        if opp_no_pieces && (EVAL_MASKS.ahead_file[u][sq] & board.all_occ) == 0 {
            let q_sq = if us == Color::White { 56 + f } else { f };
            if (7 - r) < cheb(xk_sq, q_sq) {
                own_unstop += 1;
            }
        }
    }

    let mut bb = pe.opp_pp_bb;
    while bb != 0 {
        let sq = pop_lsb(&mut bb);
        let f = sq % 8;
        let opp_r = 7 - ((sq ^ flip_mask) / 8) as i32;
        let stop_sq = if us == Color::White { sq - 8 } else { sq + 8 };
        opp_pp_stops |= 1u64 << stop_sq;
        pp_king_prox -= cheb(ok_sq, stop_sq) - cheb(xk_sq, stop_sq);
        opp_behind_pp_mask |= EVAL_MASKS.behind_file[t][sq];
        if own_no_pieces && (EVAL_MASKS.ahead_file[t][sq] & board.all_occ) == 0 {
            let q_sq = if us == Color::White { f } else { 56 + f };
            if (8 - opp_r) < cheb(ok_sq, q_sq) {
                opp_unstop += 1;
            }
        }
    }

    let own_minors = board.pieces[u][1] | board.pieces[u][2];
    let opp_minors = board.pieces[t][1] | board.pieces[t][2];
    x[17] = ((own_minors & CENTER_16).count_ones() as i32 - (opp_minors & CENTER_16).count_ones() as i32) as f32;

    let own_r = board.pieces[u][3];
    let opp_r = board.pieces[t][3];
    let open_files = (!own_files) & (!opp_files);
    x[20] = ((own_r & open_files).count_ones() as i32 - (opp_r & open_files).count_ones() as i32) as f32;
    x[21] = ((own_r & (!own_files) & opp_files).count_ones() as i32
        - (opp_r & (!opp_files) & own_files).count_ones() as i32) as f32;

    let rank_7_mask = if us == Color::White { 0x00FF_0000_0000_0000u64 } else { 0x0000_0000_0000_FF00u64 };
    let rank_2_mask = if us == Color::White { 0x0000_0000_0000_FF00u64 } else { 0x00FF_0000_0000_0000u64 };
    x[22] = ((own_r & rank_7_mask).count_ones() as i32 - (opp_r & rank_2_mask).count_ones() as i32) as f32;

    let ok_pov = ok_sq ^ flip_mask;
    let xk_pov = xk_sq ^ flip_mask;
    let ok_r = (ok_pov / 8) as i32;
    let ok_f = (ok_pov % 8) as i32;
    let xk_r = (xk_pov / 8) as i32;
    let xk_f = (xk_pov % 8) as i32;

    x[23] = (own_p & EVAL_MASKS.shield[u][ok_sq]).count_ones() as f32;
    x[24] = (opp_p & EVAL_MASKS.shield[t][xk_sq]).count_ones() as f32;

    let box_ok = EVAL_MASKS.king_box3[ok_sq];
    let box_xk = EVAL_MASKS.king_box3[xk_sq];
    x[27] = ((board.pieces[t][1] & box_ok).count_ones()
        + (board.pieces[t][2] & box_ok).count_ones()
        + 2 * (board.pieces[t][3] & box_ok).count_ones()
        + 3 * (board.pieces[t][4] & box_ok).count_ones()) as f32;
    x[28] = ((board.pieces[u][1] & box_xk).count_ones()
        + (board.pieces[u][2] & box_xk).count_ones()
        + 2 * (board.pieces[u][3] & box_xk).count_ones()
        + 3 * (board.pieces[u][4] & box_xk).count_ones()) as f32;

    x[31] = (ok_r as f32) * INV_7;
    x[32] = ((7 - xk_r) as f32) * INV_7;
    x[33] = ((ok_f as f32) - 3.5).abs() * (1.0 / 3.5);
    x[34] = ((xk_f as f32) - 3.5).abs() * (1.0 / 3.5);

    let own_safe = (!own_occ) & (!opp_p_att);
    let opp_safe = (!opp_occ) & (!own_p_att);
    let ok_ring = king_attacks(ok_sq) | (1u64 << ok_sq);
    let xk_ring = king_attacks(xk_sq) | (1u64 << xk_sq);

    let xk_n_chk = knight_attacks(xk_sq);
    let xk_b_chk = if (board.pieces[u][2] | board.pieces[u][4]) != 0 { bishop_attacks(xk_sq, board.all_occ) } else { 0 };
    let xk_r_chk = if (board.pieces[u][3] | board.pieces[u][4]) != 0 { rook_attacks(xk_sq, board.all_occ) } else { 0 };
    let ok_n_chk = knight_attacks(ok_sq);
    let ok_b_chk = if (board.pieces[t][2] | board.pieces[t][4]) != 0 { bishop_attacks(ok_sq, board.all_occ) } else { 0 };
    let ok_r_chk = if (board.pieces[t][3] | board.pieces[t][4]) != 0 { rook_attacks(ok_sq, board.all_occ) } else { 0 };

    let mut own_adv_p_sum = 0i32;
    let mut opp_adv_p_sum = 0i32;
    let mut mob_own = [0i32; 4];
    let mut mob_opp = [0i32; 4];
    let mut atk_to_opp_k = 0i32;
    let mut atk_to_own_k = 0i32;
    let mut opp_k_atk_cnt = 0i32;
    let mut own_k_atk_cnt = 0i32;
    let mut restricted_own = 0i32;
    let mut restricted_opp = 0i32;
    let mut center_own = 0i32;
    let mut center_opp = 0i32;

    let mut own_all_att = own_p_att | king_attacks(ok_sq);
    let mut opp_all_att = opp_p_att | king_attacks(xk_sq);
    let mut own_minor_att = 0u64;
    let mut opp_minor_att = 0u64;
    let mut own_rook_att = 0u64;
    let mut opp_rook_att = 0u64;
    let mut own_safe_checks = 0i32;
    let mut opp_safe_checks = 0i32;

    // Unrolled per piece type (eliminates match inside hot loop!)
    let mut bbo = board.pieces[u][1];
    while bbo != 0 {
        let sq = pop_lsb(&mut bbo);
        own_adv_p_sum += ((sq ^ flip_mask) / 8) as i32;
        let att = knight_attacks(sq);
        own_all_att |= att;
        own_minor_att |= att;
        let mob = (att & own_safe).count_ones() as i32;
        mob_own[0] += mob;
        restricted_own += (mob <= 2) as i32;
        if (att & xk_ring) != 0 { atk_to_opp_k += 2; opp_k_atk_cnt += 1; }
        center_own += (att & CENTER_16).count_ones() as i32;
        own_safe_checks += (att & own_safe & xk_n_chk).count_ones() as i32;
    }
    let mut bbx = board.pieces[t][1];
    while bbx != 0 {
        let sq = pop_lsb(&mut bbx);
        opp_adv_p_sum += (7 - ((sq ^ flip_mask) / 8)) as i32;
        let att = knight_attacks(sq);
        opp_all_att |= att;
        opp_minor_att |= att;
        let mob = (att & opp_safe).count_ones() as i32;
        mob_opp[0] += mob;
        restricted_opp += (mob <= 2) as i32;
        if (att & ok_ring) != 0 { atk_to_own_k += 2; own_k_atk_cnt += 1; }
        center_opp += (att & CENTER_16).count_ones() as i32;
        opp_safe_checks += (att & opp_safe & ok_n_chk).count_ones() as i32;
    }

    let mut bbo = board.pieces[u][2];
    while bbo != 0 {
        let sq = pop_lsb(&mut bbo);
        own_adv_p_sum += ((sq ^ flip_mask) / 8) as i32;
        let att = bishop_attacks(sq, board.all_occ);
        own_all_att |= att;
        own_minor_att |= att;
        let mob = (att & own_safe).count_ones() as i32;
        mob_own[1] += mob;
        restricted_own += (mob <= 2) as i32;
        if (att & xk_ring) != 0 { atk_to_opp_k += 2; opp_k_atk_cnt += 1; }
        center_own += (att & CENTER_16).count_ones() as i32;
        own_safe_checks += (att & own_safe & xk_b_chk).count_ones() as i32;
    }
    let mut bbx = board.pieces[t][2];
    while bbx != 0 {
        let sq = pop_lsb(&mut bbx);
        opp_adv_p_sum += (7 - ((sq ^ flip_mask) / 8)) as i32;
        let att = bishop_attacks(sq, board.all_occ);
        opp_all_att |= att;
        opp_minor_att |= att;
        let mob = (att & opp_safe).count_ones() as i32;
        mob_opp[1] += mob;
        restricted_opp += (mob <= 2) as i32;
        if (att & ok_ring) != 0 { atk_to_own_k += 2; own_k_atk_cnt += 1; }
        center_opp += (att & CENTER_16).count_ones() as i32;
        opp_safe_checks += (att & opp_safe & ok_b_chk).count_ones() as i32;
    }

    let mut bbo = board.pieces[u][3];
    while bbo != 0 {
        let sq = pop_lsb(&mut bbo);
        own_adv_p_sum += ((sq ^ flip_mask) / 8) as i32;
        let att = rook_attacks(sq, board.all_occ);
        own_all_att |= att;
        own_rook_att |= att;
        let mob = (att & own_safe).count_ones() as i32;
        mob_own[2] += mob;
        restricted_own += (mob <= 2) as i32;
        if (att & xk_ring) != 0 { atk_to_opp_k += 3; opp_k_atk_cnt += 1; }
        own_safe_checks += (att & own_safe & xk_r_chk).count_ones() as i32;
    }
    let mut bbx = board.pieces[t][3];
    while bbx != 0 {
        let sq = pop_lsb(&mut bbx);
        opp_adv_p_sum += (7 - ((sq ^ flip_mask) / 8)) as i32;
        let att = rook_attacks(sq, board.all_occ);
        opp_all_att |= att;
        opp_rook_att |= att;
        let mob = (att & opp_safe).count_ones() as i32;
        mob_opp[2] += mob;
        restricted_opp += (mob <= 2) as i32;
        if (att & ok_ring) != 0 { atk_to_own_k += 3; own_k_atk_cnt += 1; }
        opp_safe_checks += (att & opp_safe & ok_r_chk).count_ones() as i32;
    }

    let mut bbo = board.pieces[u][4];
    while bbo != 0 {
        let sq = pop_lsb(&mut bbo);
        own_adv_p_sum += ((sq ^ flip_mask) / 8) as i32;
        let att = bishop_attacks(sq, board.all_occ) | rook_attacks(sq, board.all_occ);
        own_all_att |= att;
        let mob = (att & own_safe).count_ones() as i32;
        mob_own[3] += mob;
        restricted_own += (mob <= 2) as i32;
        if (att & xk_ring) != 0 { atk_to_opp_k += 5; opp_k_atk_cnt += 1; }
        own_safe_checks += (att & own_safe & (xk_b_chk | xk_r_chk)).count_ones() as i32;
    }
    let mut bbx = board.pieces[t][4];
    while bbx != 0 {
        let sq = pop_lsb(&mut bbx);
        opp_adv_p_sum += (7 - ((sq ^ flip_mask) / 8)) as i32;
        let att = bishop_attacks(sq, board.all_occ) | rook_attacks(sq, board.all_occ);
        opp_all_att |= att;
        let mob = (att & opp_safe).count_ones() as i32;
        mob_opp[3] += mob;
        restricted_opp += (mob <= 2) as i32;
        if (att & ok_ring) != 0 { atk_to_own_k += 5; own_k_atk_cnt += 1; }
        opp_safe_checks += (att & opp_safe & (ok_b_chk | ok_r_chk)).count_ones() as i32;
    }

    let own_hang_mask = own_all_att & !opp_all_att;
    let opp_hang_mask = opp_all_att & !own_all_att;
    let own_hang_val = (opp_p & own_hang_mask).count_ones() as i32
        + 3 * (opp_minors & own_hang_mask).count_ones() as i32
        + 5 * (opp_r & own_hang_mask).count_ones() as i32
        + 9 * (board.pieces[t][4] & own_hang_mask).count_ones() as i32;
    let opp_hang_val = (own_p & opp_hang_mask).count_ones() as i32
        + 3 * (own_minors & opp_hang_mask).count_ones() as i32
        + 5 * (own_r & opp_hang_mask).count_ones() as i32
        + 9 * (board.pieces[u][4] & opp_hang_mask).count_ones() as i32;
    x[19] = (own_hang_val - opp_hang_val) as f32;
    x[25] = (restricted_opp - restricted_own) as f32;
    x[26] = ((atk_to_opp_k * opp_k_atk_cnt.min(5)) as f32) * 0.125;

    x[29] = ((own_adv_p_sum - opp_adv_p_sum) as f32) * INV_7;
    x[36] = (mob_own[0] - mob_opp[0]) as f32;
    x[37] = (mob_own[1] - mob_opp[1]) as f32;
    x[38] = (mob_own[2] - mob_opp[2]) as f32;
    x[39] = (mob_own[3] - mob_opp[3]) as f32;
    x[40] = (mob_own[0] + mob_own[1] + mob_own[2] + mob_own[3]) as f32;
    x[41] = (mob_opp[0] + mob_opp[1] + mob_opp[2] + mob_opp[3]) as f32;
    x[42] = atk_to_opp_k as f32;
    x[43] = atk_to_own_k as f32;
    x[44] = ((own_p_att & (opp_occ ^ opp_p)).count_ones() as i32 - (opp_p_att & (own_occ ^ own_p)).count_ones() as i32) as f32;
    x[45] = (center_own - center_opp) as f32;

    let own_targets = ((opp_occ ^ opp_p) & (own_p_att | own_minor_att) & !opp_p_att).count_ones() as i32;
    let opp_targets = ((own_occ ^ own_p) & (opp_p_att | opp_minor_att) & !own_p_att).count_ones() as i32;
    x[46] = (own_targets - opp_targets) as f32;

    let opp_open_kf = ((files3(xk_sq % 8) & 0xFF) & !(opp_files & 0xFF)).count_ones() as i32;
    let own_open_kf = ((files3(ok_sq % 8) & 0xFF) & !(own_files & 0xFF)).count_ones() as i32;
    x[47] = (opp_open_kf - own_open_kf) as f32;
    x[48] = ((atk_to_own_k * own_k_atk_cnt.min(5)) as f32) * 0.125;

    let own_heavy_kf = ((own_r | board.pieces[u][4]) & files3(xk_sq % 8) & !own_files).count_ones() as i32;
    let opp_heavy_kf = ((opp_r | board.pieces[t][4]) & files3(ok_sq % 8) & !opp_files).count_ones() as i32;
    x[49] = (own_heavy_kf - opp_heavy_kf) as f32;

    let own_back_rank = if us == Color::White { 0xFFu64 } else { 0xFF00_0000_0000_0000u64 };
    let opp_back_rank = if us == Color::White { 0xFF00_0000_0000_0000u64 } else { 0xFFu64 };
    x[50] = ((own_minors & own_back_rank).count_ones() as i32 - (opp_minors & opp_back_rank).count_ones() as i32) as f32;

    let own_de2 = if us == Color::White { (1u64 << 11) | (1u64 << 12) } else { (1u64 << 51) | (1u64 << 52) };
    let opp_de2 = if us == Color::White { (1u64 << 51) | (1u64 << 52) } else { (1u64 << 11) | (1u64 << 12) };
    let own_blk = if us == Color::White { (own_p & own_de2) << 8 } else { (own_p & own_de2) >> 8 } & own_occ;
    let opp_blk = if us == Color::White { (opp_p & opp_de2) >> 8 } else { (opp_p & opp_de2) << 8 } & opp_occ;
    x[53] = (own_blk.count_ones() as i32 - opp_blk.count_ones() as i32) as f32;

    let own_castled_ranks = if us == Color::White { 0xFFFFu64 } else { 0xFFFF_0000_0000_0000u64 };
    let opp_castled_ranks = if us == Color::White { 0xFFFF_0000_0000_0000u64 } else { 0xFFFFu64 };
    let own_castled = (((1u64 << ok_sq) & own_castled_ranks & CASTLED_FILES) != 0) as i32;
    let opp_castled = (((1u64 << xk_sq) & opp_castled_ranks & CASTLED_FILES) != 0) as i32;
    x[54] = (own_castled - opp_castled) as f32;

    x[57] = (pinned_count_fast(board, ok_sq, u, t, ok_b_chk, ok_r_chk)
        - pinned_count_fast(board, xk_sq, t, u, xk_b_chk, xk_r_chk)) as f32;

    let opp_maj = opp_r | board.pieces[t][4];
    let own_maj = own_r | board.pieces[u][4];
    x[58] = ((own_minor_att & opp_maj).count_ones() as i32 - (opp_minor_att & own_maj).count_ones() as i32) as f32;
    x[59] = ((own_rook_att & board.pieces[t][4]).count_ones() as i32 - (opp_rook_att & board.pieces[u][4]).count_ones() as i32) as f32;

    let own_hang = ((opp_occ ^ opp_p) & own_hang_mask).count_ones() as i32;
    let opp_hang = ((own_occ ^ own_p) & opp_hang_mask).count_ones() as i32;
    x[60] = (own_hang - opp_hang) as f32;
    x[61] = (own_safe_checks - opp_safe_checks) as f32;

    let own_free_pp = (own_pp_stops & !board.all_occ & !opp_all_att).count_ones() as i32;
    let opp_free_pp = (opp_pp_stops & !board.all_occ & !own_all_att).count_ones() as i32;
    x[62] = (own_free_pp - opp_free_pp) as f32;

    let own_b = board.pieces[u][2];
    let opp_b = board.pieces[t][2];
    let ocb = if own_b_cnt == 1 && opp_b_cnt == 1 && ((own_b & LIGHT_SQUARES) != 0) != ((opp_b & LIGHT_SQUARES) != 0) {
        1.0
    } else {
        0.0
    };
    x[63] = ocb;

    x[64] = (king_shelter(own_p, ok_sq, us) - king_shelter(opp_p, xk_sq, them)) as f32;
    x[65] = (king_storm(own_p, xk_sq, us) - king_storm(opp_p, ok_sq, them)) as f32;
    x[68] = (own_unstop - opp_unstop) as f32;
    x[69] = pp_king_prox as f32;

    let own_r7 = (own_r & rank_7_mask).count_ones() as i32 + (own_r & own_behind_pp_mask).count_ones() as i32;
    let opp_r7 = (opp_r & rank_2_mask).count_ones() as i32 + (opp_r & opp_behind_pp_mask).count_ones() as i32;
    x[71] = (own_r7 - opp_r7) as f32;

    (x, phase)
}

#[inline(never)]
fn compute_pawn_entry(
    key: u64,
    own_p: u64,
    opp_p: u64,
    own_p_cnt: i32,
    opp_p_cnt: i32,
    us: Color,
    them: Color,
    u: usize,
    t: usize,
    flip_mask: usize,
) -> PawnCacheEntry {
    const INV_7: f32 = 1.0 / 7.0;
    const INV_49: f32 = 1.0 / 49.0;
    let own_p_att = pawn_attacks_bb(own_p, us);
    let opp_p_att = pawn_attacks_bb(opp_p, them);
    let own_files = file_fill(own_p);
    let opp_files = file_fill(opp_p);
    let own_doubled = own_p_cnt - (own_files & 0xFF).count_ones() as i32;
    let opp_doubled = opp_p_cnt - (opp_files & 0xFF).count_ones() as i32;
    let own_adj = ((own_files & !FILE_MASKS[0]) >> 1) | ((own_files & !FILE_MASKS[7]) << 1);
    let opp_adj = ((opp_files & !FILE_MASKS[0]) >> 1) | ((opp_files & !FILE_MASKS[7]) << 1);

    let mut own_pp_cnt = 0i32;
    let mut opp_pp_cnt = 0i32;
    let mut own_pp_sq_sum = 0i32;
    let mut opp_pp_sq_sum = 0i32;
    let mut own_p_adv_sum = 0i32;
    let mut opp_p_adv_sum = 0i32;
    let mut own_c_adv_sum = 0i32;
    let mut opp_c_adv_sum = 0i32;
    let mut own_f_adv_sum = 0i32;
    let mut opp_f_adv_sum = 0i32;
    let mut own_pp_bb = 0u64;
    let mut opp_pp_bb = 0u64;

    let mut bb = own_p;
    while bb != 0 {
        let sq = pop_lsb(&mut bb);
        let bit = 1u64 << sq;
        let r = ((sq ^ flip_mask) / 8) as i32;
        own_p_adv_sum += r;
        if (bit & CENTRAL_FILES) != 0 { own_c_adv_sum += r; } else { own_f_adv_sum += r; }
        if (opp_p & EVAL_MASKS.passed[u][sq]) == 0 {
            own_pp_cnt += 1;
            own_pp_sq_sum += r * r;
            own_pp_bb |= bit;
        }
    }

    let mut bb = opp_p;
    while bb != 0 {
        let sq = pop_lsb(&mut bb);
        let bit = 1u64 << sq;
        let opp_r = 7 - ((sq ^ flip_mask) / 8) as i32;
        opp_p_adv_sum += opp_r;
        if (bit & CENTRAL_FILES) != 0 { opp_c_adv_sum += opp_r; } else { opp_f_adv_sum += opp_r; }
        if (own_p & EVAL_MASKS.passed[t][sq]) == 0 {
            opp_pp_cnt += 1;
            opp_pp_sq_sum += opp_r * opp_r;
            opp_pp_bb |= bit;
        }
    }

    let own_space = (own_p & if us == Color::White { SPACE_MASK_W_FULL } else { SPACE_MASK_B_FULL }).count_ones() as i32;
    let opp_space = (opp_p & if us == Color::White { SPACE_MASK_B_FULL } else { SPACE_MASK_W_FULL }).count_ones() as i32;

    PawnCacheEntry {
        key,
        own_files,
        opp_files,
        own_p_att,
        opp_p_att,
        own_pp_bb,
        opp_pp_bb,
        f12: (own_doubled - opp_doubled) as f32,
        f13: ((own_p & !own_adj).count_ones() as i32 - (opp_p & !opp_adj).count_ones() as i32) as f32,
        f14: (own_pp_cnt - opp_pp_cnt) as f32,
        f15: ((own_pp_sq_sum - opp_pp_sq_sum) as f32) * INV_49,
        f16: ((own_p_adv_sum - opp_p_adv_sum) as f32) * INV_7,
        f18: ((own_p & INNER_4).count_ones() as i32 - (opp_p & INNER_4).count_ones() as i32) as f32,
        f30: (own_space - opp_space) as f32,
        f35: ((own_p & KS_FILES).count_ones() as i32 - (opp_p & KS_FILES).count_ones() as i32) as f32,
        f51: ((own_c_adv_sum - opp_c_adv_sum) as f32) * INV_7,
        f52: ((own_f_adv_sum - opp_f_adv_sum) as f32) * INV_7,
        f55: ((own_p & own_p_att).count_ones() as i32 - (opp_p & opp_p_att).count_ones() as i32) as f32,
        f56: ((own_p & side_neighbors(own_p)).count_ones() as i32 - (opp_p & side_neighbors(opp_p)).count_ones() as i32) as f32,
        f66: (central_space(own_p, opp_p_att, us) - central_space(opp_p, own_p_att, them)) as f32,
        f67: (weak_holes(us, opp_p_att) - weak_holes(them, own_p_att)) as f32,
        f70: (weak_pawns(own_p, us) - weak_pawns(opp_p, them)) as f32,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_julia_model_size_under_1kb() {
        assert_eq!(MODEL_BYTES_LEN, if cfg!(feature = "q4") { 512 } else { 984 });
        assert!(MODEL_BYTES_LEN < 1000, "Model is strictly < 1,000 bytes (< 1 KiB)!");
    }

    #[test]
    fn test_julia_rust_python_parity() {
        let ev = evaluator();
        let json_str = include_str!("../assets/parity_cases.json");
        let mut tested = 0usize;
        for block in json_str.split("\"fen\": \"").skip(1) {
            let fen = block.split('"').next().unwrap();
            let key = if cfg!(feature = "q4") { "\"q4_stm_cp\": " } else { "\"stm_cp\": " };
            let cp_part = block.split(key).nth(1).unwrap();
            let expected_cp: f64 = cp_part.split(',').next().unwrap().trim().parse().unwrap();
            let x_part = block.split("\"x_raw\": [").nth(1).unwrap().split(']').next().unwrap();
            let exp_x: Vec<f32> = x_part.split(',').map(|s| s.trim().parse().unwrap()).collect();

            let board = Board::from_fen(fen).unwrap();
            let (got_x, _) = extract_72_features(&board);
            for i in 0..D_IN {
                let xd = (got_x[i] - exp_x[i]).abs();
                assert!(
                    xd < 1e-4,
                    "Feature[{i}] mismatch on FEN {fen}: rust={}, python={}",
                    got_x[i],
                    exp_x[i]
                );
            }
            let got = ev.evaluate(&board);
            let diff = ((got as f64) - expected_cp).abs();
            assert!(
                diff <= 3.5,
                "Sub-1KB parity mismatch on FEN {fen}: rust={got}, python={expected_cp}, diff={diff}"
            );
            tested += 1;
        }
        assert_eq!(tested, 20, "Should verify all 20 parity positions across phases");
    }

    #[test]
    fn test_cached_eval_matches_uncached() {
        let ev = evaluator();
        let mut eval_cache = EvalCache::new();
        let mut pawn_cache = PawnCache::new();
        let json_str = include_str!("../assets/parity_cases.json");
        for block in json_str.split("\"fen\": \"").skip(1) {
            let fen = block.split('"').next().unwrap();
            let board = Board::from_fen(fen).unwrap();
            let expected = ev.evaluate(&board);
            assert_eq!(ev.evaluate_search_cached(&board, &mut eval_cache, &mut pawn_cache), expected);
            assert_eq!(ev.evaluate_search_cached(&board, &mut eval_cache, &mut pawn_cache), expected);
            let mut fresh_eval = EvalCache::new();
            assert_eq!(ev.evaluate_search_cached(&board, &mut fresh_eval, &mut pawn_cache), expected);
        }
    }

    #[test]
    fn test_eval_and_pawn_caches_use_even_and_odd_slots() {
        let ev = evaluator();
        let mut eval_cache = EvalCache::new();
        let mut pawn_cache = PawnCache::new();
        let json_str = include_str!("../assets/parity_cases.json");
        for block in json_str.split("\"fen\": \"").skip(1) {
            let fen = block.split('"').next().unwrap();
            let board = Board::from_fen(fen).unwrap();
            let _ = ev.evaluate_search_cached(&board, &mut eval_cache, &mut pawn_cache);
        }
        let eval_even = eval_cache.entries.iter().enumerate().filter(|(i, e)| i % 2 == 0 && **e != 0).count();
        let eval_odd = eval_cache.entries.iter().enumerate().filter(|(i, e)| i % 2 == 1 && **e != 0).count();
        assert!(eval_even > 0 && eval_odd > 0, "EvalCache must use both even ({eval_even}) and odd ({eval_odd}) slots");

        let pawn_even = pawn_cache.entries.iter().enumerate().filter(|(i, e)| i % 2 == 0 && e.key != 0).count();
        let pawn_odd = pawn_cache.entries.iter().enumerate().filter(|(i, e)| i % 2 == 1 && e.key != 0).count();
        assert!(pawn_even > 0 && pawn_odd > 0, "PawnCache must use both even ({pawn_even}) and odd ({pawn_odd}) slots");
    }
}
