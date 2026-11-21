use rusqlite::Connection;
use std::path::Path;

/// Safely attempts to load the sqlite-vec extension for AVX2 accelerated vector search.
/// If the native binary is absent, performs graceful degradation without crashing.
pub fn try_load_sqlite_vec(conn: &Connection) -> bool {
    // Candidates for sqlite-vec binary on Windows x64
    let candidates = [
        "bin/win32-x64/sqlite-vec.dll",
        "bin/sqlite-vec.dll",
        "sqlite_vec",
        "sqlite-vec",
    ];

    for candidate in &candidates {
        if Path::new(candidate).exists() || !candidate.contains('/') {
            unsafe {
                if conn.load_extension_enable().is_ok() {
                    let res = conn.load_extension(candidate, None);
                    let _ = conn.load_extension_disable();
                    if res.is_ok() {
                        return true;
                    }
                }
            }
        }
    }

    false
}
