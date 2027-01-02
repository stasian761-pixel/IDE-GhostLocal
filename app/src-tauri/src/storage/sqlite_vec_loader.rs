use rusqlite::Connection;
use std::path::{Path, PathBuf};

const SQLITE_VEC_REL_PARTS: &[&[&str]] = &[
    &["bin", "win32-x64", "sqlite-vec.dll"],
    &["bin", "sqlite-vec.dll"],
    &["sqlite-vec.dll"],
    &["sqlite_vec.dll"],
];

fn append_candidates_for_base(base: &Path, out: &mut Vec<PathBuf>) {
    if !base.is_absolute() {
        return;
    }
    for parts in SQLITE_VEC_REL_PARTS {
        let mut candidate = base.to_path_buf();
        for part in *parts {
            candidate.push(part);
        }
        if !out.contains(&candidate) {
            out.push(candidate);
        }
    }
}

/// Resolves absolute candidate paths for `sqlite-vec` from explicit base directories
/// (optional Tauri `resource_dir` and executable directory), never relying on `current_dir()`.
pub fn resolve_sqlite_vec_candidates(
    exe_dir: Option<&Path>,
    resource_dir: Option<&Path>,
) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(res_dir) = resource_dir {
        append_candidates_for_base(res_dir, &mut candidates);
    }
    if let Some(dir) = exe_dir {
        append_candidates_for_base(dir, &mut candidates);
    }
    candidates
}

/// Builds absolute candidate paths for `sqlite-vec` relative to the running executable
/// directory (`std::env::current_exe`) and an optional Tauri resource directory.
/// Never reads or depends on `std::env::current_dir()` (Rule 12 packaged release invariant).
pub fn sqlite_vec_candidate_paths(resource_dir: Option<&Path>) -> Vec<PathBuf> {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf));
    resolve_sqlite_vec_candidates(exe_dir.as_deref(), resource_dir)
}

/// Safely attempts to load the sqlite-vec extension using absolute paths derived from
/// `resource_dir` and `current_exe()`. Gracefully degrades if the native binary is absent.
pub fn try_load_sqlite_vec_with_resource_dir(
    conn: &Connection,
    resource_dir: Option<&Path>,
) -> bool {
    let candidates = sqlite_vec_candidate_paths(resource_dir);
    for candidate in &candidates {
        if !candidate.is_absolute() || !candidate.is_file() {
            continue;
        }
        // SAFETY: `candidate` is an existing absolute file path located inside the packaged
        // executable/resource directory; extension loading is immediately disabled afterwards.
        let loaded = unsafe {
            if conn.load_extension_enable().is_ok() {
                let res = conn.load_extension(candidate, None);
                let _ = conn.load_extension_disable();
                res.is_ok()
            } else {
                false
            }
        };
        if loaded {
            return true;
        }
    }
    false
}

/// Safely attempts to load the sqlite-vec extension for AVX2 accelerated vector search.
/// If the native binary is absent, performs graceful degradation without crashing.
pub fn try_load_sqlite_vec(conn: &Connection) -> bool {
    try_load_sqlite_vec_with_resource_dir(conn, None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn candidate_paths_are_absolute_and_independent_of_cwd() {
        let exe_dir = std::env::current_exe()
            .expect("resolve current_exe")
            .parent()
            .expect("current_exe parent")
            .to_path_buf();

        let default_candidates = sqlite_vec_candidate_paths(None);
        assert!(
            !default_candidates.is_empty(),
            "must produce absolute candidates relative to current_exe"
        );
        for path in &default_candidates {
            assert!(
                path.is_absolute(),
                "candidate must be absolute (Rule 12): {}",
                path.display()
            );
            assert!(
                path.starts_with(&exe_dir),
                "candidate must be anchored to exe_dir, not CWD: {}",
                path.display()
            );
        }
        assert!(default_candidates
            .contains(&exe_dir.join("bin").join("win32-x64").join("sqlite-vec.dll")));
        assert!(default_candidates.contains(&exe_dir.join("bin").join("sqlite-vec.dll")));

        // Optional absolute resource_dir is prioritized and strictly absolute
        let res_dir = tempfile::tempdir().expect("temp resource dir");
        let with_res = sqlite_vec_candidate_paths(Some(res_dir.path()));
        assert!(with_res.iter().all(|p| p.is_absolute()));
        assert_eq!(
            with_res[0],
            res_dir
                .path()
                .join("bin")
                .join("win32-x64")
                .join("sqlite-vec.dll")
        );

        // Relative resource_dir must be ignored so CWD-relative paths can never leak in
        let filtered = resolve_sqlite_vec_candidates(None, Some(Path::new("bin/win32-x64")));
        assert!(filtered.is_empty());
    }

    #[test]
    fn try_load_sqlite_vec_degrades_gracefully_when_binary_missing() {
        let conn = Connection::open_in_memory().expect("open in-memory sqlite");
        let empty_dir = tempfile::tempdir().expect("empty dir");
        assert!(!try_load_sqlite_vec_with_resource_dir(
            &conn,
            Some(empty_dir.path())
        ));
    }
}
