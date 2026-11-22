use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::path::Path;
use uuid::Uuid;

/// File tree node representation for the workspace explorer (TASK-012 / FEAT-SCR02-005).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileTreeNode {
    pub id: String,
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    #[serde(default)]
    pub size_bytes: Option<u64>,
    #[serde(default)]
    pub git_status: Option<String>,
    #[serde(default)]
    pub children: Option<Vec<FileTreeNode>>,
}

/// Result payload returned upon reading a workspace source file.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileReadResult {
    pub content: String,
    pub line_ending: String,
    pub encoding: String,
    pub is_readonly: bool,
    pub mtime_ms: u64,
}

/// Request payload for atomic file write operations.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileWritePayload {
    pub file_path: String,
    pub content: String,
    #[serde(default)]
    pub expected_mtime_ms: Option<u64>,
}

const MAX_FILE_SIZE_BYTES: u64 = 10 * 1024 * 1024; // 10 MB limit
const EXCLUDED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    ".localghost",
    "target",
    "target_test",
    "dist",
    ".turbo",
    ".next",
    ".vscode",
    ".idea",
];

fn is_excluded_dir_name(name: &str) -> bool {
    EXCLUDED_DIRS.iter().any(|&ex| ex.eq_ignore_ascii_case(name))
}

/// Recursively builds a directory tree structure.
pub fn build_directory_tree(
    dir: &Path,
    current_depth: usize,
    max_depth: usize,
) -> Result<FileTreeNode, String> {
    let name = dir
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("root")
        .to_string();

    let path_str = dir.to_string_lossy().to_string();
    let id = format!("{}:{}", if dir.is_dir() { "d" } else { "f" }, path_str);

    if !dir.is_dir() {
        let size_bytes = std::fs::metadata(dir).ok().map(|m| m.len());
        return Ok(FileTreeNode {
            id,
            name,
            path: path_str,
            is_dir: false,
            size_bytes,
            git_status: None,
            children: None,
        });
    }

    let mut sub_dirs = Vec::new();
    let mut files = Vec::new();

    if current_depth < max_depth {
        let entries = std::fs::read_dir(dir)
            .map_err(|e| format!("Failed to read directory {path_str}: {e}"))?;

        for entry_res in entries {
            let entry = match entry_res {
                Ok(e) => e,
                Err(_) => continue,
            };

            let entry_path = entry.path();
            let entry_name = entry.file_name().to_string_lossy().to_string();

            if entry_path.is_dir() {
                if is_excluded_dir_name(&entry_name) {
                    continue;
                }
                match build_directory_tree(&entry_path, current_depth + 1, max_depth) {
                    Ok(node) => sub_dirs.push(node),
                    Err(_) => continue,
                }
            } else {
                let size_bytes = entry.metadata().ok().map(|m| m.len());
                let file_path_str = entry_path.to_string_lossy().to_string();
                let file_id = format!("f:{file_path_str}");

                files.push(FileTreeNode {
                    id: file_id,
                    name: entry_name,
                    path: file_path_str,
                    is_dir: false,
                    size_bytes,
                    git_status: None,
                    children: None,
                });
            }
        }

        // Sort directories first, then files alphabetically
        sub_dirs.sort_by_key(|a| a.name.to_lowercase());
        files.sort_by_key(|a| a.name.to_lowercase());
    }

    let mut children = sub_dirs;
    children.extend(files);

    Ok(FileTreeNode {
        id,
        name,
        path: path_str,
        is_dir: true,
        size_bytes: None,
        git_status: None,
        children: Some(children),
    })
}

/// Core implementation for retrieving the workspace directory tree.
pub fn get_directory_tree_impl(
    root_path: &str,
    max_depth: Option<usize>,
) -> Result<FileTreeNode, String> {
    let p = Path::new(root_path);
    if !p.exists() {
        return Err(format!("Указанный корневой путь не существует: {root_path}"));
    }
    let depth = max_depth.unwrap_or(8);
    build_directory_tree(p, 0, depth)
}

/// Core implementation for reading file contents safely.
pub fn read_file_impl(file_path: &str) -> Result<FileReadResult, String> {
    let p = Path::new(file_path);
    if !p.exists() {
        return Err(format!("Файл не существует: {file_path}"));
    }

    let meta = std::fs::metadata(p)
        .map_err(|e| format!("Не удалось получить метаданные файла: {e}"))?;

    if meta.len() > MAX_FILE_SIZE_BYTES {
        return Err(format!(
            "ERR_FILE_TOO_LARGE: Размер файла ({} байт) превышает лимит 10 МБ",
            meta.len()
        ));
    }

    let is_readonly = meta.permissions().readonly();
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    let bytes = std::fs::read(p)
        .map_err(|e| format!("Ошибка чтения содержимого файла: {e}"))?;

    let content = String::from_utf8(bytes)
        .map_err(|e| format!("Файл содержит невалидный UTF-8 или бинарные данные: {e}"))?;

    let line_ending = if content.contains("\r\n") {
        "CRLF".to_string()
    } else {
        "LF".to_string()
    };

    Ok(FileReadResult {
        content,
        line_ending,
        encoding: "utf-8".to_string(),
        is_readonly,
        mtime_ms,
    })
}

/// Core implementation for atomic file writes with mtime validation and MoveFileExW.
pub fn write_file_atomic_impl(payload: FileWritePayload) -> Result<u64, String> {
    let path = Path::new(&payload.file_path);
    let parent = path
        .parent()
        .ok_or_else(|| "Некорректный путь файла (отсутствует родительский каталог)".to_string())?;

    std::fs::create_dir_all(parent)
        .map_err(|e| format!("Не удалось создать каталоги для файла: {e}"))?;

    // Check for stale file conflict
    if path.exists() {
        if let Some(expected) = payload.expected_mtime_ms {
            if let Ok(meta) = std::fs::metadata(path) {
                if let Ok(mtime) = meta.modified() {
                    if let Ok(d) = mtime.duration_since(std::time::UNIX_EPOCH) {
                        let current_mtime = d.as_millis() as u64;
                        if current_mtime > expected && current_mtime.saturating_sub(expected) > 500 {
                            return Err(
                                "ERR_STALE_FILE_CONFLICT: Файл был изменен другой программой на диске"
                                    .to_string(),
                            );
                        }
                    }
                }
            }
        }
    }

    // Create temporary file in the same directory
    let file_stem = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("code");
    let temp_name = format!(".{file_stem}.tmp.{}", Uuid::new_v4());
    let temp_path = parent.join(temp_name);

    std::fs::write(&temp_path, payload.content.as_bytes()).map_err(|e| {
        let _ = std::fs::remove_file(&temp_path);
        format!("Не удалось записать во временный файл: {e}")
    })?;

    // Perform atomic replacement
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{
            MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
        };

        let from_wide: Vec<u16> = temp_path
            .as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect();
        let to_wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();

        let success = unsafe {
            MoveFileExW(
                from_wide.as_ptr(),
                to_wide.as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        };

        if success == 0 {
            let err = std::io::Error::last_os_error();
            let _ = std::fs::remove_file(&temp_path);
            return Err(format!("MoveFileExW failed to atomically replace file: {err}"));
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        std::fs::rename(&temp_path, path).map_err(|e| {
            let _ = std::fs::remove_file(&temp_path);
            format!("Failed to rename temporary file: {e}")
        })?;
    }

    // Query and return new modification timestamp
    let new_mtime = std::fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or_else(|| Utc::now().timestamp_millis() as u64);

    Ok(new_mtime)
}

/// Core implementation for creating a new file or directory.
pub fn create_file_impl(file_path: &str, is_dir: bool) -> Result<bool, String> {
    let p = Path::new(file_path);
    if p.exists() {
        return Err(format!("Путь уже существует: {file_path}"));
    }

    if is_dir {
        std::fs::create_dir_all(p)
            .map_err(|e| format!("Не удалось создать директорию {file_path}: {e}"))?;
    } else {
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Не удалось создать родительскую директорию: {e}"))?;
        }
        std::fs::File::create(p)
            .map_err(|e| format!("Не удалось создать файл {file_path}: {e}"))?;
    }

    Ok(true)
}

/// Core implementation for deleting a file or directory.
pub fn delete_path_impl(path: &str, _to_trash: bool) -> Result<bool, String> {
    let p = Path::new(path);
    if !p.exists() {
        return Err(format!("Указанный путь не существует: {path}"));
    }

    if p.is_dir() {
        std::fs::remove_dir_all(p)
            .map_err(|e| format!("Не удалось удалить директорию {path}: {e}"))?;
    } else {
        std::fs::remove_file(p)
            .map_err(|e| format!("Не удалось удалить файл {path}: {e}"))?;
    }

    Ok(true)
}

/// Core implementation for renaming or moving a file or directory.
pub fn rename_path_impl(old_path: &str, new_path: &str) -> Result<bool, String> {
    let old = Path::new(old_path);
    let new = Path::new(new_path);

    if !old.exists() {
        return Err(format!("Исходный путь не существует: {old_path}"));
    }
    if new.exists() {
        return Err(format!("Целевой путь уже существует: {new_path}"));
    }

    if let Some(parent) = new.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Не удалось создать целевой каталог: {e}"))?;
    }

    std::fs::rename(old, new)
        .map_err(|e| format!("Не удалось переименовать {old_path} -> {new_path}: {e}"))?;

    Ok(true)
}

// ---------------------------------------------------------------------------
// Tauri Command IPC Handlers
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn cmd_fs_get_directory_tree(
    root_path: String,
    max_depth: Option<usize>,
) -> Result<FileTreeNode, String> {
    get_directory_tree_impl(&root_path, max_depth)
}

#[tauri::command]
pub async fn cmd_fs_read_file(file_path: String) -> Result<FileReadResult, String> {
    read_file_impl(&file_path)
}

#[tauri::command]
pub async fn cmd_fs_write_file_atomic(payload: FileWritePayload) -> Result<u64, String> {
    write_file_atomic_impl(payload)
}

#[tauri::command]
pub async fn cmd_fs_create_file(file_path: String, is_dir: Option<bool>) -> Result<bool, String> {
    create_file_impl(&file_path, is_dir.unwrap_or(false))
}

#[tauri::command]
pub async fn cmd_fs_delete_path(path: String, to_trash: Option<bool>) -> Result<bool, String> {
    delete_path_impl(&path, to_trash.unwrap_or(false))
}

#[tauri::command]
pub async fn cmd_fs_rename_path(old_path: String, new_path: String) -> Result<bool, String> {
    rename_path_impl(&old_path, &new_path)
}

#[tauri::command]
pub async fn cmd_dialog_pick_files() -> Result<Vec<String>, String> {
    let files = rfd::AsyncFileDialog::new()
        .set_title("Выберите файлы для контекста")
        .pick_files()
        .await;

    match files {
        Some(handles) => {
            let paths = handles
                .into_iter()
                .map(|h| h.path().to_string_lossy().to_string())
                .collect();
            Ok(paths)
        }
        None => Ok(Vec::new()),
    }
}

#[tauri::command]
pub async fn cmd_dialog_pick_folder() -> Result<Option<String>, String> {
    let folder = rfd::AsyncFileDialog::new()
        .set_title("Выберите папку для контекста")
        .pick_folder()
        .await;

    match folder {
        Some(handle) => Ok(Some(handle.path().to_string_lossy().to_string())),
        None => Ok(None),
    }
}

