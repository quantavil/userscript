//! Lockless 4-Bucket Clustered Transposition Table (64-byte cache-line buckets)
//! with depth + generation-age replacement and mate-distance ply adjustment.

use std::sync::atomic::{AtomicU64, Ordering};
use crate::types::Move;

pub const INF: i32 = 30_000;
pub const MATE_SCORE: i32 = 29_000;
pub const MATE_BOUND: i32 = 28_000;

#[derive(Copy, Clone, Eq, PartialEq, Debug)]
#[repr(u8)]
pub enum Bound {
    None = 0,
    Exact = 1,
    Lower = 2,
    Upper = 3,
}

impl Bound {
    #[inline(always)]
    pub const fn from_u8(v: u8) -> Self {
        match v & 3 {
            1 => Bound::Exact,
            2 => Bound::Lower,
            3 => Bound::Upper,
            _ => Bound::None,
        }
    }
}

#[derive(Copy, Clone)]
pub struct TTData {
    pub best_move: Move,
    pub score: i32,
    pub static_eval: i32,
    pub depth: i32,
    pub bound: Bound,
    pub was_pv: bool,
}

struct AtomicSlot {
    key: AtomicU64,
    data: AtomicU64,
}

#[repr(align(64))]
struct Bucket {
    slots: [AtomicSlot; 4],
}

pub struct TranspositionTable {
    buckets: Vec<Bucket>,
    mask: usize,
}

impl TranspositionTable {
    pub fn new(mb: usize) -> Self {
        let bytes = mb.max(1) * 1024 * 1024;
        let raw_buckets = (bytes / 64).max(256);
        let count = raw_buckets.next_power_of_two();
        let count = if count > raw_buckets && count > 256 { count >> 1 } else { count };
        let buckets = (0..count)
            .map(|_| Bucket {
                slots: [
                    AtomicSlot { key: AtomicU64::new(0), data: AtomicU64::new(0) },
                    AtomicSlot { key: AtomicU64::new(0), data: AtomicU64::new(0) },
                    AtomicSlot { key: AtomicU64::new(0), data: AtomicU64::new(0) },
                    AtomicSlot { key: AtomicU64::new(0), data: AtomicU64::new(0) },
                ],
            })
            .collect();
        Self {
            buckets,
            mask: count - 1,
        }
    }

    pub fn clear(&self) {
        for b in &self.buckets {
            for s in &b.slots {
                s.key.store(0, Ordering::Relaxed);
                s.data.store(0, Ordering::Relaxed);
            }
        }
    }

    #[inline(always)]
    fn pack(best_move: Move, score: i16, static_eval: i16, depth: i8, bound: Bound, was_pv: bool, age: u8) -> u64 {
        let meta = (bound as u8) | ((was_pv as u8) << 2) | ((age & 0x1F) << 3);
        (best_move.0 as u64)
            | (((score as u16) as u64) << 16)
            | (((static_eval as u16) as u64) << 32)
            | (((depth as u8) as u64) << 48)
            | ((meta as u64) << 56)
    }

    #[inline(always)]
    fn unpack(raw: u64) -> TTData {
        let meta = (raw >> 56) as u8;
        TTData {
            best_move: Move((raw & 0xFFFF) as u16),
            score: ((raw >> 16) as u16) as i16 as i32,
            static_eval: ((raw >> 32) as u16) as i16 as i32,
            depth: ((raw >> 48) as u8) as i8 as i32,
            bound: Bound::from_u8(meta),
            was_pv: (meta & 4) != 0,
        }
    }

    #[inline(always)]
    pub fn probe(&self, hash: u64) -> Option<TTData> {
        let idx = (hash as usize) & self.mask;
        let bucket = &self.buckets[idx];
        for s in &bucket.slots {
            let k = s.key.load(Ordering::Relaxed);
            let d = s.data.load(Ordering::Relaxed);
            if d != 0 && (k ^ d) == hash {
                return Some(Self::unpack(d));
            }
        }
        None
    }

    #[inline(always)]
    pub fn store(
        &self,
        hash: u64,
        best_move: Move,
        score: i32,
        static_eval: i32,
        depth: i32,
        bound: Bound,
        was_pv: bool,
        age: u8,
    ) {
        let idx = (hash as usize) & self.mask;
        let bucket = &self.buckets[idx];
        let cur_age = age & 0x1F;
        let new_depth = depth.clamp(0, 127) as i8;

        let mut replace_idx = 0usize;
        let mut worst_prio = i32::MAX;
        let mut final_move = best_move;

        for (i, s) in bucket.slots.iter().enumerate() {
            let k = s.key.load(Ordering::Relaxed);
            let d = s.data.load(Ordering::Relaxed);
            if d == 0 {
                replace_idx = i;
                break;
            }
            if (k ^ d) == hash {
                if bound == Bound::None {
                    return;
                }
                let old_d = ((d >> 48) as u8) as i8 as i32;
                let old_age = ((d >> 59) & 0x1F) as u8;
                let old_bound = Bound::from_u8((d >> 56) as u8);
                if final_move == Move::NULL {
                    final_move = Move((d & 0xFFFF) as u16);
                }
                if old_bound == Bound::None || bound == Bound::Exact || (new_depth as i32) + 3 >= old_d || old_age != cur_age {
                    replace_idx = i;
                    break;
                } else {
                    return;
                }
            }

            let old_d = ((d >> 48) as u8) as i8 as i32;
            let old_age = ((d >> 59) & 0x1F) as u8;
            let old_bound = Bound::from_u8((d >> 56) as u8);
            if bound == Bound::None && old_bound != Bound::None && old_age == cur_age {
                continue;
            }
            let age_diff = cur_age.wrapping_sub(old_age) & 0x1F;
            let prio = if old_bound == Bound::None { -1000 } else { old_d - (age_diff as i32) * 8 };
            if prio < worst_prio {
                worst_prio = prio;
                replace_idx = i;
            }
        }
        if bound == Bound::None && worst_prio == i32::MAX && (bucket.slots[replace_idx].data.load(Ordering::Relaxed) != 0) {
            return;
        }

        let d = Self::pack(
            final_move,
            score.clamp(-INF, INF) as i16,
            static_eval.clamp(-INF, INF) as i16,
            new_depth,
            bound,
            was_pv,
            cur_age,
        );
        let slot = &bucket.slots[replace_idx];
        slot.key.store(hash ^ d, Ordering::Relaxed);
        slot.data.store(d, Ordering::Relaxed);
    }
}

#[inline(always)]
pub fn score_to_tt(score: i32, ply: usize) -> i32 {
    if score >= MATE_BOUND {
        score + ply as i32
    } else if score <= -MATE_BOUND {
        score - ply as i32
    } else {
        score
    }
}

#[inline(always)]
pub fn score_from_tt(score: i32, ply: usize) -> i32 {
    if score >= MATE_BOUND {
        score - ply as i32
    } else if score <= -MATE_BOUND {
        score + ply as i32
    } else {
        score
    }
}
