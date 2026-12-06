use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;

use regex::Regex;

use super::models::{ValidatePathRequest, ValidatePathResponse};

const WIN32_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

const FORBIDDEN_SYSTEM_ROOTS: &[&str] = &[
    r"c:\windows",
    r"c:\program files",
    r"c:\program files (x86)",
    r"c:\programdata",
];

const IGNORED_COLLISION_ENTRIES: &[&str] = &[".git", ".DS_Store"];

fn project_name_regex() -> Option<&'static Regex> {
    static NAME_REGEX: OnceLock<Option<Regex>> = OnceLock::new();
    NAME_REGEX
        .get_or_init(|| Regex::new(r"^[a-zA-Z0-9_\-\.]+$").ok())
        .as_ref()
}

/// Returns `true` if the base stem before the first `.` matches a Win32 reserved device name.
pub fn is_win32_reserved_name(name: &str) -> bool {
    let base = name.split('.').next().unwrap_or(name);
    let upper = base.to_ascii_uppercase();
    WIN32_RESERVED_NAMES.contains(&upper.as_str())
}

/// Validates a project name against Win32 naming rules (`1..=100`, `^[a-zA-Z0-9_\-\.]+$`,
/// no leading/trailing dot, no `..`, and not a Win32 reserved device name).
pub fn is_valid_project_name(name: &str) -> bool {
    if name.is_empty() || name.len() > 100 {
        return false;
    }
    if name.starts_with('.') || name.ends_with('.') || name.contains("..") {
        return false;
    }
    let Some(re) = project_name_regex() else {
        return false;
    };
    if !re.is_match(name) {
        return false;
    }
    !is_win32_reserved_name(name)
}

fn canonicalize_components_lowercase(path: &Path) -> Option<String> {
    let mut parts: Vec<String> = Vec::new();
    let mut has_root = false;

    for comp in path.components() {
        match comp {
            Component::ParentDir => return None,
            Component::CurDir => {}
            Component::Prefix(prefix) => {
                parts.push(prefix.as_os_str().to_string_lossy().to_ascii_lowercase());
            }
            Component::RootDir => {
                has_root = true;
            }
            Component::Normal(seg) => {
                parts.push(seg.to_string_lossy().to_ascii_lowercase());
            }
        }
    }

    if parts.is_empty() {
        return Some(if has_root {
            "\\".to_string()
        } else {
            String::new()
        });
    }
    Some(parts.join("\\"))
}

fn is_same_or_child(normalized: &str, forbidden_root: &str) -> bool {
    if normalized == forbidden_root {
        return true;
    }
    normalized
        .strip_prefix(forbidden_root)
        .is_some_and(|rest| rest.starts_with('\\'))
}

/// Returns `true` if `path` is a drive root, UNC share, Windows system directory,
/// or contains `..` (`Component::ParentDir`).
pub fn is_forbidden_system_path(path: &Path) -> bool {
    let raw = path.to_string_lossy();
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return true;
    }
    let Some(normalized) = canonicalize_components_lowercase(path) else {
        return true;
    };
    let normalized = normalized.trim_end_matches('\\');
    if normalized.is_empty() {
        return true;
    }
    // Drive roots such as `C:\`, `D:\`, `C:` normalize to `<letter>:`.
    if normalized.len() == 2 && normalized.ends_with(':') {
        return true;
    }
    if path.parent().is_none() {
        return true;
    }
    FORBIDDEN_SYSTEM_ROOTS
        .iter()
        .any(|root| is_same_or_child(normalized, root))
}

fn count_meaningful_entries(dir: &Path) -> Result<usize, String> {
    let entries = std::fs::read_dir(dir)
        .map_err(|e| format!("ACCESS_DENIED: Failed to read directory: {e}"))?;
    let mut count = 0usize;
    for entry_res in entries {
        let entry = entry_res.map_err(|e| format!("ACCESS_DENIED: {e}"))?;
        let file_name = entry.file_name();
        let name_str = file_name.to_string_lossy();
        if !IGNORED_COLLISION_ENTRIES.contains(&name_str.as_ref()) {
            count += 1;
        }
    }
    Ok(count)
}

/// Finds the first available `<base_name>-<i>` (`2..=99`) directory under `parent`.
pub fn resolve_collision_name(parent: &Path, base_name: &str) -> Option<String> {
    for suffix in 2..=99 {
        let candidate = format!("{base_name}-{suffix}");
        let candidate_path = parent.join(&candidate);
        if !candidate_path.exists() {
            return Some(candidate);
        }
        if candidate_path.is_dir() && count_meaningful_entries(&candidate_path).ok() == Some(0) {
            return Some(candidate);
        }
    }
    None
}

fn invalid_response(full_path: String, error_code: &str) -> ValidatePathResponse {
    ValidatePathResponse {
        is_valid: false,
        full_path,
        error_code: Some(error_code.to_string()),
        is_collision: false,
        suggested_resolved_name: None,
        file_count_in_target: 0,
    }
}

fn check_target_collision(
    parent_path: &Path,
    target_path: &Path,
    project_name: &str,
    full_path: String,
) -> ValidatePathResponse {
    if !target_path.exists() {
        return ValidatePathResponse {
            is_valid: true,
            full_path,
            error_code: None,
            is_collision: false,
            suggested_resolved_name: None,
            file_count_in_target: 0,
        };
    }

    let file_count = if target_path.is_dir() {
        match count_meaningful_entries(target_path) {
            Ok(count) => count,
            Err(_) => return invalid_response(full_path, "ACCESS_DENIED"),
        }
    } else {
        1
    };

    if file_count == 0 {
        return ValidatePathResponse {
            is_valid: true,
            full_path,
            error_code: None,
            is_collision: false,
            suggested_resolved_name: None,
            file_count_in_target: 0,
        };
    }

    ValidatePathResponse {
        is_valid: false,
        full_path,
        error_code: Some("ALREADY_EXISTS_NOT_EMPTY".to_string()),
        is_collision: true,
        suggested_resolved_name: resolve_collision_name(parent_path, project_name),
        file_count_in_target: file_count,
    }
}

/// Validates a project name, parent directory, Win32 constraints, and filesystem collisions.
pub fn validate_project_path(req: &ValidatePathRequest) -> ValidatePathResponse {
    let parent_trimmed = req.parent_directory.trim();
    let parent_path = Path::new(parent_trimmed);
    let target_path: PathBuf = parent_path.join(&req.project_name);
    let full_path = target_path.to_string_lossy().to_string();

    if is_win32_reserved_name(&req.project_name) {
        return invalid_response(full_path, "RESERVED_WIN32_NAME");
    }
    if !is_valid_project_name(&req.project_name) {
        return invalid_response(full_path, "INVALID_CHARS");
    }
    if parent_trimmed.is_empty() {
        return invalid_response(full_path, "INVALID_PARENT_PATH");
    }
    if is_forbidden_system_path(parent_path) || is_forbidden_system_path(&target_path) {
        return invalid_response(full_path, "FORBIDDEN_SYSTEM_PATH");
    }
    if !parent_path.is_absolute() {
        return invalid_response(full_path, "INVALID_PARENT_PATH");
    }

    check_target_collision(parent_path, &target_path, &req.project_name, full_path)
}
