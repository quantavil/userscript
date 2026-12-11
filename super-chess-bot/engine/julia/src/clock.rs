#[cfg(not(target_arch = "wasm32"))]
use std::time::Instant;

#[derive(Copy, Clone)]
pub struct Clock {
    #[cfg(not(target_arch = "wasm32"))]
    instant: Instant,
    #[cfg(target_arch = "wasm32")]
    start_ms: f64,
}

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
unsafe extern "C" {
    fn js_now_ms() -> f64;
}

impl Clock {
    #[inline(always)]
    pub fn now() -> Self {
        #[cfg(not(target_arch = "wasm32"))]
        {
            Self {
                instant: Instant::now(),
            }
        }
        #[cfg(target_arch = "wasm32")]
        {
            Self {
                start_ms: unsafe { js_now_ms() },
            }
        }
    }

    #[inline(always)]
    pub fn elapsed_ms(&self) -> u64 {
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.instant.elapsed().as_millis() as u64
        }
        #[cfg(target_arch = "wasm32")]
        {
            let diff = unsafe { js_now_ms() } - self.start_ms;
            if diff > 0.0 {
                diff as u64
            } else {
                0
            }
        }
    }

    #[inline(always)]
    pub fn elapsed_secs_f64(&self) -> f64 {
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.instant.elapsed().as_secs_f64()
        }
        #[cfg(target_arch = "wasm32")]
        {
            let diff = unsafe { js_now_ms() } - self.start_ms;
            if diff > 0.0 {
                diff / 1000.0
            } else {
                0.0
            }
        }
    }
}
