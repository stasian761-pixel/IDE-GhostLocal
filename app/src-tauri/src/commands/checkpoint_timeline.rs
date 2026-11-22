use chrono::{DateTime, Duration, Utc};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Arc;
use tauri::{AppHandle, Manager};

use crate::storage::db_manager::DatabaseManager;

const DEFAULT_QUOTA_BYTES: u64 = 1024 * 1024 * 1024; // 1024 MB

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointListItemDto {
    pub id: String,
    pub message: String,
    pub trigger_type: String,
    pub total_files: usize,
    pub compressed_size_bytes: usize,
    pub is_pinned: bool,
    pub tags: Vec<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointStorageStatsDto {
    pub total_checkpoints_count: u64,
    pub total_pinned_count: u64,
    pub database_file_size_bytes: u64,
    pub checkpoints_blob_size_bytes: u64,
    pub quota_limit_bytes: u64,
    pub storage_health: String, // "normal" | "warning" | "critical"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RetentionPolicyConfig {
    pub max_age_days: Option<u32>,
    pub max_checkpoints_count: Option<u32>,
    pub quota_limit_mb: Option<u64>,
}

// -----------------------------------------------------------------------------
// Core Implementation Functions (Zero AppHandle in core logic for easy testing)
// -----------------------------------------------------------------------------

/// Fetches a paginated, filtered list of checkpoints from project.db
pub fn get_checkpoints_page_impl(
    conn: &Connection,
    page: usize,
    page_size: usize,
    filter_trigger: Option<&str>,
    search_query: Option<&str>,
    pinned_only: Option<bool>,
) -> Result<Vec<CheckpointListItemDto>, String> {
    let limit = if page_size == 0 { 20 } else { page_size };
    let offset = if page <= 1 {
        0
    } else {
        (page - 1).saturating_mul(limit)
    };

    let mut sql = String::from(
        "SELECT id, message, trigger_type, total_files, compressed_size_bytes,
                is_pinned, tags_json, created_at
         FROM checkpoints
         WHERE deleted_at IS NULL",
    );

    let mut params_vec: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

    if let Some(trigger) = filter_trigger {
        let trimmed = trigger.trim();
        if !trimmed.is_empty() && trimmed != "all" {
            sql.push_str(" AND trigger_type = ?");
            params_vec.push(Box::new(trimmed.to_string()));
        }
    }

    if let Some(query) = search_query {
        let trimmed = query.trim();
        if !trimmed.is_empty() {
            sql.push_str(" AND (message LIKE ? OR tags_json LIKE ?)");
            let like_pattern = format!("%{}%", trimmed);
            params_vec.push(Box::new(like_pattern.clone()));
            params_vec.push(Box::new(like_pattern));
        }
    }

    if let Some(true) = pinned_only {
        sql.push_str(" AND is_pinned = 1");
    }

    sql.push_str(" ORDER BY created_at DESC LIMIT ? OFFSET ?");
    params_vec.push(Box::new(limit as i64));
    params_vec.push(Box::new(offset as i64));

    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("Ошибка подготовки SQL запроса пагинации: {e}"))?;

    let rusqlite_params: Vec<&dyn rusqlite::ToSql> =
        params_vec.iter().map(|b| b.as_ref()).collect();

    let rows = stmt
        .query_map(rusqlite_params.as_slice(), |row| {
            let id: String = row.get(0)?;
            let message: String = row.get(1)?;
            let trigger_type: String = row.get(2)?;
            let total_files: i64 = row.get(3)?;
            let compressed_size_bytes: i64 = row.get(4)?;
            let is_pinned_int: i64 = row.get(5)?;
            let tags_json: String = row.get(6)?;
            let created_at: String = row.get(7)?;

            let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();

            Ok(CheckpointListItemDto {
                id,
                message,
                trigger_type,
                total_files: total_files as usize,
                compressed_size_bytes: compressed_size_bytes as usize,
                is_pinned: is_pinned_int == 1,
                tags,
                created_at,
            })
        })
        .map_err(|e| format!("Ошибка выполнения SQL пагинации: {e}"))?;

    let mut result = Vec::new();
    for item in rows {
        match item {
            Ok(dto) => result.push(dto),
            Err(e) => return Err(format!("Ошибка разбора строки чекпоинта: {e}")),
        }
    }

    Ok(result)
}

/// Toggles the is_pinned status of a checkpoint
pub fn toggle_pin_impl(
    conn: &Connection,
    checkpoint_id: &str,
    is_pinned: bool,
) -> Result<bool, String> {
    let pinned_int = if is_pinned { 1 } else { 0 };
    let rows_affected = conn
        .execute(
            "UPDATE checkpoints
             SET is_pinned = ?1, updated_at = datetime('now')
             WHERE id = ?2 AND deleted_at IS NULL",
            rusqlite::params![pinned_int, checkpoint_id],
        )
        .map_err(|e| format!("Ошибка обновления статуса закрепления: {e}"))?;

    if rows_affected == 0 {
        return Err(format!("Чекпоинт с id {} не найден", checkpoint_id));
    }

    Ok(is_pinned)
}

/// Computes storage statistics for the attached project database
pub fn get_storage_stats_impl(
    conn: &Connection,
    project_dir: Option<&Path>,
) -> Result<CheckpointStorageStatsDto, String> {
    let total_checkpoints_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM checkpoints WHERE deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .map_err(|e| format!("Ошибка подсчета количества чекпоинтов: {e}"))?;

    let total_pinned_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM checkpoints WHERE is_pinned = 1 AND deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .map_err(|e| format!("Ошибка подсчета закрепленных чекпоинтов: {e}"))?;

    let checkpoints_blob_size_bytes: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(compressed_size_bytes), 0) FROM checkpoints WHERE deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .map_err(|e| format!("Ошибка подсчета объема сжатых файлов: {e}"))?;

    let mut database_file_size_bytes = 0u64;

    if let Some(dir) = project_dir {
        let db_path = dir.join(".localghost").join("project.db");
        if let Ok(meta) = std::fs::metadata(&db_path) {
            database_file_size_bytes += meta.len();
        }
        let wal_path = dir.join(".localghost").join("project.db-wal");
        if let Ok(meta) = std::fs::metadata(&wal_path) {
            database_file_size_bytes += meta.len();
        }
    }

    if database_file_size_bytes == 0 {
        let page_count: i64 = conn
            .query_row("PRAGMA page_count;", [], |r| r.get(0))
            .unwrap_or(0);
        let page_size: i64 = conn
            .query_row("PRAGMA page_size;", [], |r| r.get(0))
            .unwrap_or(4096);
        database_file_size_bytes = (page_count * page_size) as u64;
    }

    let quota_limit_bytes = DEFAULT_QUOTA_BYTES;
    let critical_threshold = (quota_limit_bytes * 95) / 100;
    let warning_threshold = (quota_limit_bytes * 80) / 100;

    let storage_health = if database_file_size_bytes >= critical_threshold {
        "critical".to_string()
    } else if database_file_size_bytes >= warning_threshold {
        "warning".to_string()
    } else {
        "normal".to_string()
    };

    Ok(CheckpointStorageStatsDto {
        total_checkpoints_count: total_checkpoints_count as u64,
        total_pinned_count: total_pinned_count as u64,
        database_file_size_bytes,
        checkpoints_blob_size_bytes: checkpoints_blob_size_bytes as u64,
        quota_limit_bytes,
        storage_health,
    })
}

/// Executes retention pruning based on age and count limits
pub fn run_retention_prune_impl(
    conn: &mut Connection,
    policy: Option<RetentionPolicyConfig>,
) -> Result<u64, String> {
    let max_age_days = policy.as_ref().and_then(|p| p.max_age_days).unwrap_or(30);
    let max_checkpoints_count = policy
        .as_ref()
        .and_then(|p| p.max_checkpoints_count)
        .unwrap_or(100);

    // 1. Invariant: The latest active checkpoint can NEVER be deleted
    let latest_checkpoint_id: Option<String> = conn
        .query_row(
            "SELECT id FROM checkpoints WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .ok();

    // 2. Fetch candidates: is_pinned = 0 and trigger_type != 'rollback_safety'
    let mut stmt = conn
        .prepare(
            "SELECT id, created_at FROM checkpoints
             WHERE is_pinned = 0 AND trigger_type != 'rollback_safety' AND deleted_at IS NULL
             ORDER BY created_at ASC",
        )
        .map_err(|e| format!("Ошибка выборки кандидатов на очистку: {e}"))?;

    let candidates = stmt
        .query_map([], |row| {
            let id: String = row.get(0)?;
            let created_at: String = row.get(1)?;
            Ok((id, created_at))
        })
        .map_err(|e| format!("Ошибка считывания кандидатов: {e}"))?
        .filter_map(|r| r.ok())
        .collect::<Vec<(String, String)>>();

    // 3. Count total active checkpoints
    let total_active: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM checkpoints WHERE deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let cutoff_time = Utc::now() - Duration::days(max_age_days as i64);
    let mut to_prune_ids: Vec<String> = Vec::new();
    let mut current_total = total_active as usize;

    for (id, created_at_str) in candidates {
        // Never prune the latest checkpoint
        if Some(&id) == latest_checkpoint_id.as_ref() {
            continue;
        }

        let is_expired = if let Ok(dt) = DateTime::parse_from_rfc3339(&created_at_str) {
            dt.with_timezone(&Utc) < cutoff_time
        } else {
            false
        };

        let exceeds_max_count = current_total > max_checkpoints_count as usize;

        if is_expired || exceeds_max_count {
            to_prune_ids.push(id);
            current_total = current_total.saturating_sub(1);
        }
    }

    if to_prune_ids.is_empty() {
        return Ok(0);
    }

    let mut pruned_count = 0u64;

    for id in &to_prune_ids {
        // Check if referenced in rollback_events
        let is_referenced: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM rollback_events WHERE checkpoint_id = ?1",
                rusqlite::params![id],
                |r| r.get(0),
            )
            .unwrap_or(0);

        if is_referenced > 0 {
            // Safe nullification of blob data without deleting audit trail
            let _ = conn.execute(
                "UPDATE checkpoint_files
                 SET compressed_blob = X'', deleted_at = datetime('now')
                 WHERE checkpoint_id = ?1",
                rusqlite::params![id],
            );
            let _ = conn.execute(
                "UPDATE checkpoints
                 SET compressed_size_bytes = 0
                 WHERE id = ?1",
                rusqlite::params![id],
            );
        } else {
            let _ = conn.execute(
                "DELETE FROM checkpoint_files WHERE checkpoint_id = ?1",
                rusqlite::params![id],
            );
            let _ = conn.execute(
                "DELETE FROM checkpoints WHERE id = ?1",
                rusqlite::params![id],
            );
        }
        pruned_count += 1;
    }

    // Run incremental vacuum to release pages
    let _ = conn.execute("PRAGMA incremental_vacuum(100);", []);

    Ok(pruned_count)
}

/// Deletes a single checkpoint manually if allowed (soft-delete with vacuum)
pub fn delete_single_impl(conn: &mut Connection, checkpoint_id: &str) -> Result<bool, String> {
    // 1. Check if pinned
    let is_pinned: Option<i64> = conn
        .query_row(
            "SELECT is_pinned FROM checkpoints WHERE id = ?1 AND deleted_at IS NULL",
            rusqlite::params![checkpoint_id],
            |r| r.get(0),
        )
        .ok();

    match is_pinned {
        Some(1) => return Err("Нельзя удалить закрепленный чекпоинт".to_string()),
        None => return Err(format!("Чекпоинт с id {} не найден", checkpoint_id)),
        _ => {}
    }

    // 2. Perform safe soft-delete: zero out blob data and set deleted_at to avoid FK cascades
    conn.execute(
        "UPDATE checkpoint_files
         SET compressed_blob = X'', deleted_at = datetime('now')
         WHERE checkpoint_id = ?1",
        rusqlite::params![checkpoint_id],
    )
    .map_err(|e| format!("Ошибка зануления блоба файлов: {e}"))?;

    conn.execute(
        "UPDATE checkpoints
         SET compressed_size_bytes = 0, deleted_at = datetime('now')
         WHERE id = ?1",
        rusqlite::params![checkpoint_id],
    )
    .map_err(|e| format!("Ошибка пометки удаления чекпоинта: {e}"))?;

    let _ = conn.execute("PRAGMA incremental_vacuum(50);", []);

    Ok(true)
}

// -----------------------------------------------------------------------------
// Tauri IPC Commands
// -----------------------------------------------------------------------------

#[tauri::command]
pub async fn cmd_checkpoints_get_page(
    app: AppHandle,
    page: usize,
    page_size: usize,
    filter_trigger: Option<String>,
    search_query: Option<String>,
    pinned_only: Option<bool>,
) -> Result<Vec<CheckpointListItemDto>, String> {
    let db = match app.try_state::<Arc<DatabaseManager>>() {
        Some(db) => db,
        None => return Ok(Vec::new()),
    };
    let conn = match db.get_project_conn() {
        Ok(c) => c,
        Err(_) => return Ok(Vec::new()),
    };
    get_checkpoints_page_impl(
        &conn,
        page,
        page_size,
        filter_trigger.as_deref(),
        search_query.as_deref(),
        pinned_only,
    )
}

#[tauri::command]
pub async fn cmd_checkpoints_toggle_pin(
    app: AppHandle,
    checkpoint_id: String,
    is_pinned: bool,
) -> Result<bool, String> {
    let db = match app.try_state::<Arc<DatabaseManager>>() {
        Some(db) => db,
        None => return Ok(false),
    };
    let conn = match db.get_project_conn() {
        Ok(c) => c,
        Err(_) => return Ok(false),
    };
    toggle_pin_impl(&conn, &checkpoint_id, is_pinned)
}

#[tauri::command]
pub async fn cmd_checkpoints_get_storage_stats(
    app: AppHandle,
) -> Result<CheckpointStorageStatsDto, String> {
    let db = match app.try_state::<Arc<DatabaseManager>>() {
        Some(db) => db,
        None => {
            return Ok(CheckpointStorageStatsDto {
                total_checkpoints_count: 0,
                total_pinned_count: 0,
                database_file_size_bytes: 0,
                checkpoints_blob_size_bytes: 0,
                quota_limit_bytes: 1024 * 1024 * 1024,
                storage_health: "normal".to_string(),
            })
        }
    };
    let conn = match db.get_project_conn() {
        Ok(c) => c,
        Err(_) => {
            return Ok(CheckpointStorageStatsDto {
                total_checkpoints_count: 0,
                total_pinned_count: 0,
                database_file_size_bytes: 0,
                checkpoints_blob_size_bytes: 0,
                quota_limit_bytes: 1024 * 1024 * 1024,
                storage_health: "normal".to_string(),
            })
        }
    };
    let active_dir = db.active_project_dir();
    get_storage_stats_impl(&conn, active_dir.as_deref())
}

#[tauri::command]
pub async fn cmd_checkpoints_run_retention_prune(
    app: AppHandle,
    policy: Option<RetentionPolicyConfig>,
) -> Result<u64, String> {
    let db = app
        .try_state::<Arc<DatabaseManager>>()
        .ok_or_else(|| "DatabaseManager не инициализирован".to_string())?;
    let mut conn = db.get_project_conn()?;
    run_retention_prune_impl(&mut conn, policy)
}

#[tauri::command]
pub async fn cmd_checkpoints_delete_single(
    app: AppHandle,
    checkpoint_id: String,
) -> Result<bool, String> {
    let db = app
        .try_state::<Arc<DatabaseManager>>()
        .ok_or_else(|| "DatabaseManager не инициализирован".to_string())?;
    let mut conn = db.get_project_conn()?;
    delete_single_impl(&mut conn, &checkpoint_id)
}
