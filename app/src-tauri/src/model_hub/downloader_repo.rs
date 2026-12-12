use rusqlite::{params, Connection};
use std::collections::HashSet;
use uuid::Uuid;

use super::catalog::{build_curated_catalog, DEFAULT_TARGET_VRAM_MB};
use super::downloader::{ChunkState, DownloadStatus, DownloadTaskState};

/// Persisted metadata needed to resume or cancel an existing download task.
#[derive(Debug, Clone)]
pub struct StoredDownloadRecord {
    pub task: DownloadTaskState,
    pub source_url: String,
    pub model_name: String,
}

/// Inserts a new download task and its chunk ranges atomically inside a transaction.
pub fn insert_task_with_chunks(
    conn: &Connection,
    task: &DownloadTaskState,
    source_url: &str,
    model_name: &str,
) -> Result<(), String> {
    let tx = conn
        .unchecked_transaction()
        .map_err(|e| format!("Failed to start download task insert transaction: {e}"))?;

    tx.execute(
        "INSERT INTO download_tasks (
            id, model_name, source_url, destination_path, total_bytes, downloaded_bytes,
            status, sha256_expected, sha256_actual, model_id, file_name, error_message
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
            task.task_id,
            model_name,
            source_url,
            task.target_path,
            task.total_bytes as i64,
            task.downloaded_bytes as i64,
            task.status.as_db_str(),
            task.expected_sha256,
            task.actual_sha256,
            task.model_id,
            task.file_name,
            task.error_message,
        ],
    )
    .map_err(|e| format!("Failed to insert download_tasks row: {e}"))?;

    for chunk in &task.chunks {
        let chunk_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO download_chunks (
                id, task_id, chunk_index, start_byte, end_byte, downloaded_bytes, is_completed
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                chunk_id,
                task.task_id,
                i64::from(chunk.chunk_index),
                chunk.start_byte as i64,
                chunk.end_byte as i64,
                chunk.downloaded_bytes as i64,
                if chunk.is_completed { 1_i64 } else { 0_i64 },
            ],
        )
        .map_err(|e| format!("Failed to insert download_chunks row: {e}"))?;
    }

    tx.commit()
        .map_err(|e| format!("Failed to commit download task insert: {e}"))?;
    Ok(())
}

/// Updates progress for a single chunk in `download_chunks`.
pub fn update_chunk_progress(
    conn: &Connection,
    task_id: &str,
    chunk_index: u8,
    downloaded_bytes: u64,
    is_completed: bool,
) -> Result<(), String> {
    conn.execute(
        "UPDATE download_chunks
         SET downloaded_bytes = ?1, is_completed = ?2, updated_at = datetime('now')
         WHERE task_id = ?3 AND chunk_index = ?4",
        params![
            downloaded_bytes as i64,
            if is_completed { 1_i64 } else { 0_i64 },
            task_id,
            i64::from(chunk_index),
        ],
    )
    .map_err(|e| format!("Failed to update download_chunks progress: {e}"))?;
    Ok(())
}

/// Updates task status, aggregate downloaded bytes, optional actual SHA-256 and error message.
pub fn update_task_status(
    conn: &Connection,
    task_id: &str,
    status: DownloadStatus,
    downloaded_bytes: Option<u64>,
    actual_sha256: Option<&str>,
    error_message: Option<&str>,
) -> Result<(), String> {
    conn.execute(
        "UPDATE download_tasks
         SET status = ?1,
             downloaded_bytes = COALESCE(?2, downloaded_bytes),
             sha256_actual = COALESCE(?3, sha256_actual),
             error_message = ?4,
             updated_at = datetime('now')
         WHERE id = ?5",
        params![
            status.as_db_str(),
            downloaded_bytes.map(|b| b as i64),
            actual_sha256,
            error_message,
            task_id,
        ],
    )
    .map_err(|e| format!("Failed to update download_tasks status: {e}"))?;
    Ok(())
}

/// Marks interrupted tasks (active in DB but absent from in-memory `active_ids`) as `paused`.
pub fn recover_interrupted_tasks(
    conn: &Connection,
    active_ids: &HashSet<String>,
) -> Result<(), String> {
    let mut stmt = conn
        .prepare(
            "SELECT id FROM download_tasks
             WHERE status IN ('downloading', 'allocating_disk', 'verifying_hash', 'processing')",
        )
        .map_err(|e| format!("Failed to query interrupted tasks: {e}"))?;

    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| format!("Failed to read interrupted task ids: {e}"))?;

    for row in rows {
        let id = row.map_err(|e| format!("Failed to decode interrupted task id: {e}"))?;
        if !active_ids.contains(&id) {
            update_task_status(conn, &id, DownloadStatus::Paused, None, None, None)?;
        }
    }
    Ok(())
}

/// Loads all chunks for a given `task_id` ordered by `chunk_index`.
pub fn load_chunks_for_task(conn: &Connection, task_id: &str) -> Result<Vec<ChunkState>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT chunk_index, start_byte, end_byte, downloaded_bytes, is_completed
             FROM download_chunks
             WHERE task_id = ?1
             ORDER BY chunk_index ASC",
        )
        .map_err(|e| format!("Failed to prepare download_chunks query: {e}"))?;

    let rows = stmt
        .query_map(params![task_id], |row| {
            let chunk_index: i64 = row.get(0)?;
            let start_byte: i64 = row.get(1)?;
            let end_byte: i64 = row.get(2)?;
            let downloaded_bytes: i64 = row.get(3)?;
            let is_completed: i64 = row.get(4)?;
            Ok(ChunkState {
                chunk_index: u8::try_from(chunk_index).unwrap_or(0),
                start_byte: start_byte.max(0) as u64,
                end_byte: end_byte.max(0) as u64,
                downloaded_bytes: downloaded_bytes.max(0) as u64,
                is_completed: is_completed != 0,
            })
        })
        .map_err(|e| format!("Failed to query download_chunks: {e}"))?;

    let mut chunks = Vec::new();
    for row in rows {
        chunks.push(row.map_err(|e| format!("Failed to decode download_chunks row: {e}"))?);
    }
    Ok(chunks)
}

fn map_task_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<(StoredDownloadRecord, String)> {
    let id: String = row.get(0)?;
    let model_name: String = row.get(1)?;
    let source_url: String = row.get(2)?;
    let target_path: String = row.get(3)?;
    let total_bytes: i64 = row.get(4)?;
    let downloaded_bytes: i64 = row.get(5)?;
    let status_str: String = row.get(6)?;
    let expected_sha256: Option<String> = row.get(7)?;
    let actual_sha256: Option<String> = row.get(8)?;
    let model_id: String = row.get(9)?;
    let file_name: String = row.get(10)?;
    let error_message: Option<String> = row.get(11)?;

    let task = DownloadTaskState {
        task_id: id.clone(),
        model_id,
        file_name,
        target_path,
        total_bytes: total_bytes.max(0) as u64,
        downloaded_bytes: downloaded_bytes.max(0) as u64,
        speed_bytes_per_sec: 0,
        eta_seconds: 0,
        status: DownloadStatus::from_db_str(&status_str),
        expected_sha256: expected_sha256.unwrap_or_default(),
        actual_sha256,
        error_message,
        chunks: Vec::new(),
    };
    Ok((
        StoredDownloadRecord {
            task,
            source_url,
            model_name,
        },
        id,
    ))
}

/// Loads a single download task and its chunks by `task_id`.
pub fn load_task_record(
    conn: &Connection,
    task_id: &str,
) -> Result<Option<StoredDownloadRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, model_name, source_url, destination_path, total_bytes, downloaded_bytes,
                    status, sha256_expected, sha256_actual, model_id, file_name, error_message
             FROM download_tasks WHERE id = ?1",
        )
        .map_err(|e| format!("Failed to prepare load_task_record query: {e}"))?;

    let mut rows = stmt
        .query(params![task_id])
        .map_err(|e| format!("Failed to execute load_task_record query: {e}"))?;

    let Some(row) = rows
        .next()
        .map_err(|e| format!("Failed to fetch download_tasks row: {e}"))?
    else {
        return Ok(None);
    };

    let (mut record, id) =
        map_task_row(row).map_err(|e| format!("Failed to decode download_tasks row: {e}"))?;
    record.task.chunks = load_chunks_for_task(conn, &id)?;
    Ok(Some(record))
}

/// Lists all download tasks (newest first) with their chunk states.
pub fn list_all_tasks(conn: &Connection) -> Result<Vec<DownloadTaskState>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, model_name, source_url, destination_path, total_bytes, downloaded_bytes,
                    status, sha256_expected, sha256_actual, model_id, file_name, error_message
             FROM download_tasks ORDER BY created_at DESC",
        )
        .map_err(|e| format!("Failed to prepare list_all_tasks query: {e}"))?;

    let rows = stmt
        .query_map([], map_task_row)
        .map_err(|e| format!("Failed to query download_tasks: {e}"))?;

    let mut tasks = Vec::new();
    for row in rows {
        let (mut record, id) =
            row.map_err(|e| format!("Failed to decode download_tasks row: {e}"))?;
        record.task.chunks = load_chunks_for_task(conn, &id)?;
        tasks.push(record.task);
    }
    Ok(tasks)
}

/// Registers or updates a verified downloaded model in `model_registry`.
pub fn upsert_verified_model_registry(
    conn: &Connection,
    model_id: &str,
    model_name: &str,
    gguf_path: &str,
    total_bytes: u64,
    sha256: &str,
) -> Result<(), String> {
    let catalog = build_curated_catalog(DEFAULT_TARGET_VRAM_MB);
    let curated = catalog.iter().find(|m| m.id.eq_ignore_ascii_case(model_id));

    let display_name = curated.map(|m| m.name.as_str()).unwrap_or(model_name);
    let param_size = curated.map(|m| m.parameter_size.as_str()).unwrap_or("7B");
    let quant = curated.map(|m| m.quantization.as_str()).unwrap_or("Q4_K_M");
    let ctx_len = curated
        .map(|m| i64::from(m.context_length_default))
        .unwrap_or(8192);
    let ngl = curated.map(|m| i64::from(m.recommended_ngl)).unwrap_or(28);
    let vram_mb = curated.map(|m| m.estimated_vram_mb as i64).unwrap_or(0);
    let registry_id = if model_id.is_empty() {
        Uuid::new_v4().to_string()
    } else {
        model_id.to_string()
    };

    conn.execute(
        "INSERT INTO model_registry (
            id, model_name, gguf_path, parameter_size, quantization, context_length,
            n_gpu_layers, is_active, file_size_bytes, sha256, vram_usage_mb, deleted_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, ?10, NULL)
        ON CONFLICT(id) DO UPDATE SET
            model_name = excluded.model_name,
            gguf_path = excluded.gguf_path,
            file_size_bytes = excluded.file_size_bytes,
            sha256 = excluded.sha256,
            vram_usage_mb = excluded.vram_usage_mb,
            deleted_at = NULL,
            updated_at = datetime('now')",
        params![
            registry_id,
            display_name,
            gguf_path,
            param_size,
            quant,
            ctx_len,
            ngl,
            total_bytes as i64,
            sha256,
            vram_mb,
        ],
    )
    .map_err(|e| format!("Failed to upsert verified model into model_registry: {e}"))?;
    Ok(())
}
