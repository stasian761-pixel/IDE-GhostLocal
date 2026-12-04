use chrono::Utc;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

use crate::storage::db_manager::DatabaseManager;
use crate::storage::zstd_engine::ZstdCompressionEngine;

const MAX_SNAPSHOT_FILE_BYTES: u64 = 50 * 1024 * 1024; // 50 MB SLA limit

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCheckpointPayload {
    pub message: String,
    pub trigger_type: String,
    pub files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointDto {
    pub id: String,
    pub message: String,
    pub trigger_type: String,
    pub total_files: usize,
    pub compressed_size_bytes: usize,
    pub git_commit_hash: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointFileDto {
    pub id: String,
    pub checkpoint_id: String,
    pub file_path: String,
    pub file_hash_sha256: String,
    pub original_size_bytes: usize,
    pub compressed_size_bytes: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointDetailsDto {
    pub id: String,
    pub message: String,
    pub trigger_type: String,
    pub total_files: usize,
    pub compressed_size_bytes: usize,
    pub git_commit_hash: Option<String>,
    pub created_at: String,
    pub files: Vec<CheckpointFileDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RollbackResult {
    pub success: bool,
    pub restored_files_count: usize,
    pub elapsed_ms: u64,
    pub safety_checkpoint_id: String,
    pub rolled_back_to_checkpoint_id: String,
}

#[cfg(windows)]
pub fn atomic_move_file(source: &Path, target: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_REPLACE_EXISTING};

    let mut source_wide: Vec<u16> = source.as_os_str().encode_wide().collect();
    source_wide.push(0);
    let mut target_wide: Vec<u16> = target.as_os_str().encode_wide().collect();
    target_wide.push(0);

    let success = unsafe {
        MoveFileExW(
            source_wide.as_ptr(),
            target_wide.as_ptr(),
            MOVEFILE_REPLACE_EXISTING,
        )
    };

    if success == 0 {
        let err = std::io::Error::last_os_error();
        Err(format!(
            "MoveFileExW failed from {:?} to {:?}: {}",
            source, target, err
        ))
    } else {
        Ok(())
    }
}

#[cfg(not(windows))]
pub fn atomic_move_file(source: &Path, target: &Path) -> Result<(), String> {
    std::fs::rename(source, target).map_err(|e| {
        format!(
            "Atomic rename failed from {:?} to {:?}: {}",
            source, target, e
        )
    })
}

fn collect_project_files(root: &Path, max_count: usize) -> Result<Vec<String>, String> {
    let mut files = Vec::new();
    let mut stack = vec![root.to_path_buf()];

    const EXCLUDED: &[&str] = &[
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

    while let Some(dir) = stack.pop() {
        let entries = match std::fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };

        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();

            if path.is_dir() {
                if !EXCLUDED.iter().any(|&ex| ex.eq_ignore_ascii_case(&name)) {
                    stack.push(path);
                }
            } else if path.is_file() {
                if let Ok(rel) = path.strip_prefix(root) {
                    files.push(rel.to_string_lossy().replace('\\', "/"));
                    if files.len() >= max_count {
                        return Ok(files);
                    }
                }
            }
        }
    }

    Ok(files)
}

/// Core implementation for creating an atomic snapshot of specified files.
pub fn create_checkpoint_impl(
    db: &DatabaseManager,
    payload: CreateCheckpointPayload,
) -> Result<CheckpointDto, String> {
    let valid_triggers = [
        "ai_step",
        "manual",
        "git_commit",
        "pre_build",
        "rollback_safety",
    ];
    if !valid_triggers.contains(&payload.trigger_type.as_str()) {
        return Err(format!(
            "Недопустимый trigger_type '{}'. Ожидается один из: {:?}",
            payload.trigger_type, valid_triggers
        ));
    }

    let project_root = db.active_project_dir();
    let mut conn = db.get_project_conn()?;

    let mut files_to_process = payload.files.clone();
    if files_to_process.is_empty() {
        if let Some(ref root) = project_root {
            files_to_process = collect_project_files(root, 200)?;
        }
    }

    let checkpoint_id = Uuid::new_v4().to_string();
    let mut total_compressed_bytes = 0usize;
    let mut files_saved = 0usize;
    let now_iso = Utc::now().to_rfc3339();

    struct FileEntry {
        id: String,
        file_path_str: String,
        sha256: String,
        compressed_blob: Vec<u8>,
        original_size: usize,
    }
    let mut entries = Vec::new();

    for path_str in &files_to_process {
        let abs_path = if Path::new(path_str).is_relative() {
            if let Some(ref root) = project_root {
                root.join(path_str)
            } else {
                PathBuf::from(path_str)
            }
        } else {
            PathBuf::from(path_str)
        };

        if !abs_path.exists() || !abs_path.is_file() {
            continue;
        }

        let stored_path_str = if let Some(ref root) = project_root {
            if let Ok(rel) = abs_path.strip_prefix(root) {
                rel.to_string_lossy().replace('\\', "/")
            } else {
                abs_path.to_string_lossy().replace('\\', "/")
            }
        } else {
            abs_path.to_string_lossy().replace('\\', "/")
        };

        let metadata = std::fs::metadata(&abs_path)
            .map_err(|e| format!("Ошибка чтения метаданных файла {:?}: {e}", abs_path))?;
        let file_size = metadata.len();

        let (sha256_hash, compressed_blob, orig_size) = if file_size > MAX_SNAPSHOT_FILE_BYTES {
            let mut hasher = Sha256::new();
            let mut file = std::fs::File::open(&abs_path)
                .map_err(|e| format!("Ошибка открытия файла {:?}: {e}", abs_path))?;
            let mut buf = [0u8; 64 * 1024];
            loop {
                let n = file
                    .read(&mut buf)
                    .map_err(|e| format!("Ошибка чтения {:?}: {e}", abs_path))?;
                if n == 0 {
                    break;
                }
                hasher.update(&buf[..n]);
            }
            let hash = hex::encode(hasher.finalize());
            (hash, Vec::new(), file_size as usize)
        } else {
            let bytes = std::fs::read(&abs_path)
                .map_err(|e| format!("Ошибка чтения файла {:?}: {e}", abs_path))?;
            let mut hasher = Sha256::new();
            hasher.update(&bytes);
            let hash = hex::encode(hasher.finalize());
            let compressed = ZstdCompressionEngine::compress(&bytes)?;
            total_compressed_bytes += compressed.len();
            (hash, compressed, bytes.len())
        };

        entries.push(FileEntry {
            id: Uuid::new_v4().to_string(),
            file_path_str: stored_path_str,
            sha256: sha256_hash,
            compressed_blob,
            original_size: orig_size,
        });
        files_saved += 1;
    }

    let tx = conn
        .transaction()
        .map_err(|e| format!("Ошибка запуска транзакции SQLite: {e}"))?;

    tx.execute(
        "INSERT INTO checkpoints (
            id, message, trigger_type, total_files, compressed_size_bytes,
            git_commit_hash, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, NULL, ?6, ?6)",
        rusqlite::params![
            checkpoint_id,
            payload.message,
            payload.trigger_type,
            files_saved as i64,
            total_compressed_bytes as i64,
            now_iso
        ],
    )
    .map_err(|e| format!("Ошибка вставки в таблицу checkpoints: {e}"))?;

    for entry in entries {
        tx.execute(
            "INSERT INTO checkpoint_files (
                id, checkpoint_id, file_path, file_hash_sha256,
                compressed_blob, original_size_bytes, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
            rusqlite::params![
                entry.id,
                checkpoint_id,
                entry.file_path_str,
                entry.sha256,
                entry.compressed_blob,
                entry.original_size as i64,
                now_iso
            ],
        )
        .map_err(|e| format!("Ошибка вставки в таблицу checkpoint_files: {e}"))?;
    }

    tx.commit()
        .map_err(|e| format!("Ошибка фиксации транзакции чекпоинта: {e}"))?;

    Ok(CheckpointDto {
        id: checkpoint_id,
        message: payload.message,
        trigger_type: payload.trigger_type,
        total_files: files_saved,
        compressed_size_bytes: total_compressed_bytes,
        git_commit_hash: None,
        created_at: now_iso,
    })
}

/// Core implementation for listing checkpoints.
pub fn list_checkpoints_impl(
    db: &DatabaseManager,
    limit: Option<usize>,
) -> Result<Vec<CheckpointDto>, String> {
    let conn = db.get_project_conn()?;
    let lim = limit.unwrap_or(50) as i64;

    let mut stmt = conn
        .prepare(
            "SELECT id, message, trigger_type, total_files, compressed_size_bytes, git_commit_hash, created_at
             FROM checkpoints
             WHERE deleted_at IS NULL
             ORDER BY created_at DESC
             LIMIT ?1",
        )
        .map_err(|e| format!("Ошибка подготовки запроса чекпоинтов: {e}"))?;

    let rows = stmt
        .query_map([lim], |row| {
            Ok(CheckpointDto {
                id: row.get(0)?,
                message: row.get(1)?,
                trigger_type: row.get(2)?,
                total_files: row.get::<_, i64>(3)? as usize,
                compressed_size_bytes: row.get::<_, i64>(4)? as usize,
                git_commit_hash: row.get(5)?,
                created_at: row.get(6)?,
            })
        })
        .map_err(|e| format!("Ошибка выполнения запроса чекпоинтов: {e}"))?
        .filter_map(|r| r.ok())
        .collect();

    Ok(rows)
}

/// Core implementation for retrieving checkpoint details with file list.
pub fn get_checkpoint_details_impl(
    db: &DatabaseManager,
    checkpoint_id: &str,
) -> Result<CheckpointDetailsDto, String> {
    let conn = db.get_project_conn()?;

    let (
        id,
        message,
        trigger_type,
        total_files,
        compressed_size_bytes,
        git_commit_hash,
        created_at,
    ) = conn
        .query_row(
            "SELECT id, message, trigger_type, total_files, compressed_size_bytes, git_commit_hash, created_at
             FROM checkpoints
             WHERE id = ?1 AND deleted_at IS NULL",
            [checkpoint_id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)? as usize,
                    r.get::<_, i64>(4)? as usize,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, String>(6)?,
                ))
            },
        )
        .map_err(|_| format!("Чекпоинт с ID '{}' не найден", checkpoint_id))?;

    let mut stmt = conn
        .prepare(
            "SELECT id, checkpoint_id, file_path, file_hash_sha256, original_size_bytes, length(compressed_blob)
             FROM checkpoint_files
             WHERE checkpoint_id = ?1 AND deleted_at IS NULL
             ORDER BY file_path ASC",
        )
        .map_err(|e| format!("Ошибка подготовки запроса файлов чекпоинта: {e}"))?;

    let files = stmt
        .query_map([checkpoint_id], |r| {
            Ok(CheckpointFileDto {
                id: r.get(0)?,
                checkpoint_id: r.get(1)?,
                file_path: r.get(2)?,
                file_hash_sha256: r.get(3)?,
                original_size_bytes: r.get::<_, i64>(4)? as usize,
                compressed_size_bytes: r.get::<_, Option<i64>>(5)?.unwrap_or(0) as usize,
            })
        })
        .map_err(|e| format!("Ошибка чтения файлов: {e}"))?
        .filter_map(|r| r.ok())
        .collect();

    Ok(CheckpointDetailsDto {
        id,
        message,
        trigger_type,
        total_files,
        compressed_size_bytes,
        git_commit_hash,
        created_at,
        files,
    })
}

/// Core implementation for instant atomic rollback with mandatory Safe Undo.
pub fn rollback_instant_impl<F>(
    db: &DatabaseManager,
    target_checkpoint_id: Option<String>,
    reason: Option<String>,
    on_rollback: Option<F>,
) -> Result<RollbackResult, String>
where
    F: FnOnce(&RollbackResult),
{
    let conn = db.get_project_conn()?;
    let project_root = db.active_project_dir();

    // 1. Resolve target checkpoint ID
    let target_id = match target_checkpoint_id {
        Some(ref id) if !id.trim().is_empty() => id.clone(),
        _ => {
            let id: Result<String, _> = conn.query_row(
                "SELECT id FROM checkpoints 
                 WHERE deleted_at IS NULL AND trigger_type != 'rollback_safety' 
                 ORDER BY created_at DESC LIMIT 1",
                [],
                |r| r.get(0),
            );
            id.map_err(|_| "Не найден ни один чекпоинт для отката".to_string())?
        }
    };

    // 2. Fetch files belonging to target checkpoint
    struct TargetFileRow {
        file_path: String,
        compressed_blob: Vec<u8>,
        _original_size: usize,
    }

    let mut stmt = conn
        .prepare(
            "SELECT file_path, compressed_blob, original_size_bytes 
             FROM checkpoint_files 
             WHERE checkpoint_id = ?1 AND deleted_at IS NULL",
        )
        .map_err(|e| format!("Ошибка подготовки запроса файлов чекпоинта: {e}"))?;

    let file_rows: Vec<TargetFileRow> = stmt
        .query_map([&target_id], |row| {
            Ok(TargetFileRow {
                file_path: row.get(0)?,
                compressed_blob: row.get(1)?,
                _original_size: row.get::<_, i64>(2)? as usize,
            })
        })
        .map_err(|e| format!("Ошибка чтения файлов чекпоинта: {e}"))?
        .filter_map(|r| r.ok())
        .collect();

    if file_rows.is_empty() {
        return Err(format!(
            "Целевой чекпоинт '{}' не содержит файлов для восстановления",
            target_id
        ));
    }

    // 3. SAFE UNDO INVARIANT: Create protective snapshot of CURRENT disk state
    let files_to_backup: Vec<String> = file_rows.iter().map(|f| f.file_path.clone()).collect();
    let safety_checkpoint = create_checkpoint_impl(
        db,
        CreateCheckpointPayload {
            message: format!("Защитный снимок перед откатом к {}", target_id),
            trigger_type: "rollback_safety".to_string(),
            files: files_to_backup,
        },
    )
    .map_err(|e| format!("Ошибка создания защитного чекпоинта: {e}"))?;

    // 4. Restore files using MoveFileExW (<80ms SLA)
    let start_time = std::time::Instant::now();
    let mut restored_count = 0usize;

    for file_row in &file_rows {
        if file_row.compressed_blob.is_empty() {
            continue;
        }

        let decompressed_bytes = ZstdCompressionEngine::decompress(&file_row.compressed_blob)
            .map_err(|e| format!("Ошибка распаковки файла '{}': {e}", file_row.file_path))?;

        let target_path = if Path::new(&file_row.file_path).is_relative() {
            if let Some(ref root) = project_root {
                root.join(&file_row.file_path)
            } else {
                PathBuf::from(&file_row.file_path)
            }
        } else {
            PathBuf::from(&file_row.file_path)
        };

        if let Some(parent) = target_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Ошибка создания папки {:?}: {e}", parent))?;
        }

        let temp_filename = format!(
            "{}.rollback.{}.tmp",
            target_path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy(),
            Uuid::new_v4().simple()
        );
        let temp_path = target_path.with_file_name(temp_filename);

        std::fs::write(&temp_path, &decompressed_bytes)
            .map_err(|e| format!("Ошибка записи временного файла {:?}: {e}", temp_path))?;

        if let Err(e) = atomic_move_file(&temp_path, &target_path) {
            let _ = std::fs::remove_file(&temp_path);
            return Err(format!(
                "Ошибка атомарного перемещения {:?}: {e}",
                target_path
            ));
        }

        restored_count += 1;
    }

    let elapsed_ms = start_time.elapsed().as_millis() as u64;

    // 5. Record rollback event in SQLite
    let rollback_event_id = Uuid::new_v4().to_string();
    let trigger_reason = reason.unwrap_or_else(|| "Ctrl+Alt+Z".to_string());

    let _ = conn.execute(
        "INSERT INTO rollback_events (
            id, checkpoint_id, files_restored, elapsed_ms,
            trigger_shortcut, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, datetime('now'), datetime('now'))",
        rusqlite::params![
            rollback_event_id,
            target_id,
            restored_count as i64,
            elapsed_ms as i64,
            trigger_reason
        ],
    );

    let result = RollbackResult {
        success: true,
        restored_files_count: restored_count,
        elapsed_ms,
        safety_checkpoint_id: safety_checkpoint.id,
        rolled_back_to_checkpoint_id: target_id,
    };

    // 6. Notify UI callback if provided
    if let Some(cb) = on_rollback {
        cb(&result);
    }

    Ok(result)
}

/// Core implementation for rolling back a single file from a checkpoint.
pub fn rollback_single_file_impl<F>(
    db: &DatabaseManager,
    target_checkpoint_id: &str,
    relative_file_path: &str,
    on_rollback: Option<F>,
) -> Result<bool, String>
where
    F: FnOnce(&RollbackResult),
{
    let conn = db.get_project_conn()?;
    let project_root = db.active_project_dir();

    let norm_path = relative_file_path.replace('\\', "/");
    let mut stmt = conn
        .prepare(
            "SELECT compressed_blob FROM checkpoint_files 
             WHERE checkpoint_id = ?1 AND file_path = ?2 COLLATE NOCASE AND deleted_at IS NULL LIMIT 1",
        )
        .map_err(|e| format!("Ошибка подготовки запроса файла: {e}"))?;

    let compressed_blob: Vec<u8> = stmt
        .query_row(rusqlite::params![target_checkpoint_id, norm_path], |r| {
            r.get(0)
        })
        .map_err(|_| {
            format!(
                "Файл '{}' не найден в чекпоинте '{}'",
                norm_path, target_checkpoint_id
            )
        })?;

    if compressed_blob.is_empty() {
        return Err(format!(
            "Файл '{}' превышает 50 МБ и не содержит сохраненного блоба",
            norm_path
        ));
    }

    // SAFE UNDO: Snapshot this single file before modification
    let _ = create_checkpoint_impl(
        db,
        CreateCheckpointPayload {
            message: format!(
                "Защитный снимок перед откатом файла {} к {}",
                norm_path, target_checkpoint_id
            ),
            trigger_type: "rollback_safety".to_string(),
            files: vec![norm_path.clone()],
        },
    )?;

    let start_time = std::time::Instant::now();
    let decompressed_bytes = ZstdCompressionEngine::decompress(&compressed_blob)
        .map_err(|e| format!("Ошибка распаковки: {e}"))?;

    let target_path = if Path::new(&norm_path).is_relative() {
        if let Some(ref root) = project_root {
            root.join(&norm_path)
        } else {
            PathBuf::from(&norm_path)
        }
    } else {
        PathBuf::from(&norm_path)
    };

    if let Some(parent) = target_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }

    let temp_filename = format!(
        "{}.rollback.{}.tmp",
        target_path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy(),
        Uuid::new_v4().simple()
    );
    let temp_path = target_path.with_file_name(temp_filename);

    std::fs::write(&temp_path, &decompressed_bytes)
        .map_err(|e| format!("Ошибка записи временного файла: {e}"))?;

    if let Err(e) = atomic_move_file(&temp_path, &target_path) {
        let _ = std::fs::remove_file(&temp_path);
        return Err(format!("Ошибка перемещения: {e}"));
    }

    let elapsed_ms = start_time.elapsed().as_millis() as u64;

    let _ = conn.execute(
        "INSERT INTO rollback_events (
            id, checkpoint_id, files_restored, elapsed_ms,
            trigger_shortcut, created_at, updated_at
        ) VALUES (?1, ?2, 1, ?3, 'single_file_rollback', datetime('now'), datetime('now'))",
        rusqlite::params![
            Uuid::new_v4().to_string(),
            target_checkpoint_id,
            elapsed_ms as i64
        ],
    );

    if let Some(cb) = on_rollback {
        cb(&RollbackResult {
            success: true,
            restored_files_count: 1,
            elapsed_ms,
            safety_checkpoint_id: String::new(),
            rolled_back_to_checkpoint_id: target_checkpoint_id.to_string(),
        });
    }

    Ok(true)
}

// IPC Commands

#[tauri::command]
pub async fn cmd_checkpoint_create(
    app: AppHandle,
    payload: CreateCheckpointPayload,
) -> Result<CheckpointDto, String> {
    let db = app.state::<std::sync::Arc<DatabaseManager>>();
    create_checkpoint_impl(&db, payload)
}

#[tauri::command]
pub async fn cmd_checkpoint_list(
    app: AppHandle,
    limit: Option<usize>,
) -> Result<Vec<CheckpointDto>, String> {
    let db = app.state::<std::sync::Arc<DatabaseManager>>();
    list_checkpoints_impl(&db, limit)
}

#[tauri::command]
pub async fn cmd_checkpoint_get_details(
    app: AppHandle,
    checkpoint_id: String,
) -> Result<CheckpointDetailsDto, String> {
    let db = app.state::<std::sync::Arc<DatabaseManager>>();
    get_checkpoint_details_impl(&db, &checkpoint_id)
}

#[tauri::command]
pub async fn cmd_checkpoint_rollback_instant(
    app: AppHandle,
    target_checkpoint_id: Option<String>,
    reason: Option<String>,
) -> Result<RollbackResult, String> {
    let db = app.state::<std::sync::Arc<DatabaseManager>>();
    rollback_instant_impl(
        &db,
        target_checkpoint_id,
        reason,
        Some(|res: &RollbackResult| {
            let _ = app.emit("project-rolled-back", res);
        }),
    )
}

#[tauri::command]
pub async fn cmd_checkpoint_rollback_single_file(
    app: AppHandle,
    target_checkpoint_id: String,
    relative_file_path: String,
) -> Result<bool, String> {
    let db = app.state::<std::sync::Arc<DatabaseManager>>();
    rollback_single_file_impl(
        &db,
        &target_checkpoint_id,
        &relative_file_path,
        Some(|res: &RollbackResult| {
            let _ = app.emit("project-rolled-back", res);
        }),
    )
}
