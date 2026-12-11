#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
unsafe extern "C" {
    fn js_emit(ptr: *const u8, len: usize);
}

#[inline]
pub fn emit_line(line: &str) {
    #[cfg(not(target_arch = "wasm32"))]
    {
        println!("{line}");
    }
    #[cfg(target_arch = "wasm32")]
    {
        unsafe {
            js_emit(line.as_ptr(), line.len());
        }
    }
}
