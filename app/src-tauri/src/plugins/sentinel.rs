use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use crate::storage::{DatabaseManager, ZstdCompressionEngine};

use super::models::{ExtensionCheckpointDto, RollbackExtensionResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtensionSnapshotRow {
    pub id: String,
    pub extension_id: String,
    pub name: String,
    pub display_name: String,
    pub description: String,
    pub author: String,
    pub category: String,
    pub version: String,
    pub install_path: String,
    pub status: String,
    pub is_enabled: i32,
    pub network_shield_approved: i32,
    pub package_sha256: Option<String>,
    pub pre_install_checkpoint_id: Option<String>,
    pub manifest_json: String,
    pub file_size_bytes: i64,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtensionSnapshotPayload {
    pub checkpoint_id: String,
    pub reason: String,
    pub created_at: String,
    pub extensions: Vec<ExtensionSnapshotRow>,
    pub installed_dir_names: Vec<String>,
}

pub fn snapshots_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("snapshots").join("extensions")
}

pub fn extensions_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("extensions")
}

fn validate_checkpoint_id(checkpoint_id: &str) -> Result<(), String> {
    let is_valid = !checkpoint_id.is_empty()
        && checkpoint_id.len() <= 128
        && checkpoint_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    if !is_valid {
        return Err(format!(
            "INVALID_CHECKPOINT_ID: unsafe checkpoint identifier '{checkpoint_id}'"
        ));
    }
    Ok(())
}

fn query_all_extension_rows(db: &DatabaseManager) -> Result<Vec<ExtensionSnapshotRow>, String> {
    let conn = db.get_global_conn()?;
    let mut stmt = conn
        .prepare(
            "SELECT id, extension_id, name, display_name, description, author, category, version,
                    install_path, status, is_enabled, network_shield_approved, package_sha256,
                    pre_install_checkpoint_id, manifest_json, file_size_bytes,
                    created_at, updated_at, deleted_at
             FROM installed_extensions
             ORDER BY created_at ASC",
        )
        .map_err(|e| format!("SENTINEL_DB_QUERY_FAILED: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            Ok(ExtensionSnapshotRow {
                id: row.get(0)?,
                extension_id: row.get(1)?,
                name: row.get(2)?,
                display_name: row.get(3)?,
                description: row.get(4)?,
                author: row.get(5)?,
                category: row.get(6)?,
                version: row.get(7)?,
                install_path: row.get(8)?,
                status: row.get(9)?,
                is_enabled: row.get(10)?,
                network_shield_approved: row.get(11)?,
                package_sha256: row.get(12)?,
                pre_install_checkpoint_id: row.get(13)?,
                manifest_json: row.get(14)?,
                file_size_bytes: row.get(15)?,
                created_at: row.get(16)?,
                updated_at: row.get(17)?,
                deleted_at: row.get(18)?,
            })
        })
        .map_err(|e| format!("SENTINEL_DB_MAP_FAILED: {e}"))?;

    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("SENTINEL_DB_COLLECT_FAILED: {e}"))
}

fn collect_installed_dir_names(ext_root: &Path) -> Result<Vec<String>, String> {
    if !ext_root.exists() {
        return Ok(Vec::new());
    }
    let mut names = Vec::new();
    let entries =
        fs::read_dir(ext_root).map_err(|e| format!("SENTINEL_READ_EXT_DIR_FAILED: {e}"))?;
    for entry_res in entries {
        let entry = entry_res.map_err(|e| format!("SENTINEL_DIR_ENTRY_FAILED: {e}"))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.starts_with(".tmp_ext_") {
            names.push(name);
        }
    }
    names.sort();
    Ok(names)
}

fn write_atomic_snapshot(target_path: &Path, data: &[u8]) -> Result<(), String> {
    let tmp_name = format!(".tmp_cp_{}.zst", uuid::Uuid::new_v4());
    let tmp_path = target_path.with_file_name(tmp_name);
    fs::write(&tmp_path, data).map_err(|e| format!("SENTINEL_WRITE_FAILED: {e}"))?;
    fs::rename(&tmp_path, target_path).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!("SENTINEL_ATOMIC_RENAME_FAILED: {e}")
    })
}

/// Captures a Zstd-compressed Sentinel snapshot (`CP-<timestamp>_Pre_Install`) of `installed_extensions`.
pub fn create_extension_checkpoint(
    db: &DatabaseManager,
    app_data_dir: &Path,
    reason: &str,
) -> Result<(ExtensionCheckpointDto, u64), String> {
    let start = Instant::now();
    let snap_dir = snapshots_dir(app_data_dir);
    fs::create_dir_all(&snap_dir)
        .map_err(|e| format!("SENTINEL_CREATE_SNAPSHOT_DIR_FAILED: {e}"))?;

    let extensions = query_all_extension_rows(db)?;
    let installed_dir_names = collect_installed_dir_names(&extensions_dir(app_data_dir))?;
    let ts_ms = Utc::now().timestamp_millis();
    let base_id = format!("CP-{ts_ms}_Pre_Install");
    let checkpoint_id = if snap_dir.join(format!("{base_id}.zst")).exists() {
        let short_id = &uuid::Uuid::new_v4().simple().to_string()[..6];
        format!("{base_id}_{short_id}")
    } else {
        base_id
    };

    let created_at = Utc::now().to_rfc3339();
    let payload = ExtensionSnapshotPayload {
        checkpoint_id: checkpoint_id.clone(),
        reason: reason.to_string(),
        created_at: created_at.clone(),
        extensions,
        installed_dir_names,
    };

    let json_bytes =
        serde_json::to_vec(&payload).map_err(|e| format!("SENTINEL_SERIALIZE_FAILED: {e}"))?;
    let compressed = ZstdCompressionEngine::compress(&json_bytes)?;
    let target_path = snap_dir.join(format!("{checkpoint_id}.zst"));
    write_atomic_snapshot(&target_path, &compressed)?;

    let dto = ExtensionCheckpointDto {
        checkpoint_id,
        reason: payload.reason,
        created_at,
        extension_count: payload
            .extensions
            .iter()
            .filter(|r| r.deleted_at.is_none())
            .count(),
        compressed_size_bytes: compressed.len() as u64,
    };

    Ok((dto, start.elapsed().as_millis() as u64))
}

fn restore_extension_rows_tx(
    db: &DatabaseManager,
    rows: &[ExtensionSnapshotRow],
) -> Result<(), String> {
    let mut conn = db.get_global_conn()?;
    let tx = conn
        .transaction()
        .map_err(|e| format!("SENTINEL_ROLLBACK_TX_START_FAILED: {e}"))?;

    tx.execute("DELETE FROM installed_extensions", [])
        .map_err(|e| format!("SENTINEL_ROLLBACK_CLEAR_FAILED: {e}"))?;

    for row in rows {
        tx.execute(
            "INSERT INTO installed_extensions (
                id, extension_id, name, display_name, description, author, category, version,
                install_path, status, is_enabled, network_shield_approved, package_sha256,
                pre_install_checkpoint_id, manifest_json, file_size_bytes,
                created_at, updated_at, deleted_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)",
            rusqlite::params![
                row.id,
                row.extension_id,
                row.name,
                row.display_name,
                row.description,
                row.author,
                row.category,
                row.version,
                row.install_path,
                row.status,
                row.is_enabled,
                row.network_shield_approved,
                row.package_sha256,
                row.pre_install_checkpoint_id,
                row.manifest_json,
                row.file_size_bytes,
                row.created_at,
                row.updated_at,
                row.deleted_at,
            ],
        )
        .map_err(|e| format!("SENTINEL_ROLLBACK_INSERT_FAILED: {e}"))?;
    }

    tx.commit()
        .map_err(|e| format!("SENTINEL_ROLLBACK_COMMIT_FAILED: {e}"))
}

fn cleanup_post_checkpoint_dirs(
    app_data_dir: &Path,
    allowed_dir_names: &[String],
) -> Result<Vec<String>, String> {
    let ext_root = extensions_dir(app_data_dir);
    if !ext_root.exists() {
        return Ok(Vec::new());
    }
    let canonical_root = fs::canonicalize(&ext_root)
        .map_err(|e| format!("SENTINEL_CANONICALIZE_EXT_ROOT_FAILED: {e}"))?;
    let allowed: HashSet<&str> = allowed_dir_names.iter().map(String::as_str).collect();
    let mut removed = Vec::new();

    let entries =
        fs::read_dir(&canonical_root).map_err(|e| format!("SENTINEL_SCAN_EXT_DIR_FAILED: {e}"))?;
    for entry_res in entries {
        let entry = entry_res.map_err(|e| format!("SENTINEL_ENTRY_ERR: {e}"))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if allowed.contains(name.as_str()) {
            continue;
        }
        let canonical_entry = fs::canonicalize(entry.path())
            .map_err(|e| format!("SENTINEL_CANONICALIZE_ENTRY_FAILED: {e}"))?;
        if !canonical_entry.starts_with(&canonical_root) || canonical_entry == canonical_root {
            return Err(format!(
                "PATH_TRAVERSAL_BLOCKED: refused to remove '{}'",
                canonical_entry.display()
            ));
        }
        if canonical_entry.is_dir() {
            fs::remove_dir_all(&canonical_entry)
                .map_err(|e| format!("SENTINEL_REMOVE_DIR_FAILED: {e}"))?;
        } else {
            fs::remove_file(&canonical_entry)
                .map_err(|e| format!("SENTINEL_REMOVE_FILE_FAILED: {e}"))?;
        }
        removed.push(name);
    }

    Ok(removed)
}

/// Restores `installed_extensions` in a single SQLite transaction and removes post-checkpoint folders (<80 ms).
pub fn rollback_extension_checkpoint(
    db: &DatabaseManager,
    app_data_dir: &Path,
    checkpoint_id: &str,
) -> Result<RollbackExtensionResult, String> {
    let start = Instant::now();
    validate_checkpoint_id(checkpoint_id)?;

    let snapshot_path = snapshots_dir(app_data_dir).join(format!("{checkpoint_id}.zst"));
    if !snapshot_path.exists() {
        return Err(format!(
            "CHECKPOINT_NOT_FOUND: snapshot '{checkpoint_id}' does not exist"
        ));
    }

    let compressed =
        fs::read(&snapshot_path).map_err(|e| format!("SENTINEL_READ_SNAPSHOT_FAILED: {e}"))?;
    let json_bytes = ZstdCompressionEngine::decompress(&compressed)?;
    let payload: ExtensionSnapshotPayload = serde_json::from_slice(&json_bytes)
        .map_err(|e| format!("SENTINEL_DESERIALIZE_FAILED: {e}"))?;

    restore_extension_rows_tx(db, &payload.extensions)?;
    let removed_directories =
        cleanup_post_checkpoint_dirs(app_data_dir, &payload.installed_dir_names)?;

    let restored_extensions_count = payload
        .extensions
        .iter()
        .filter(|r| r.deleted_at.is_none())
        .count();

    Ok(RollbackExtensionResult {
        checkpoint_id: checkpoint_id.to_string(),
        restored_extensions_count,
        removed_directories,
        elapsed_ms: start.elapsed().as_millis() as u64,
    })
}

/// Lists all available Sentinel extension checkpoints sorted newest-first.
pub fn list_extension_checkpoints(
    app_data_dir: &Path,
) -> Result<Vec<ExtensionCheckpointDto>, String> {
    let snap_dir = snapshots_dir(app_data_dir);
    if !snap_dir.exists() {
        return Ok(Vec::new());
    }

    let mut checkpoints = Vec::new();
    let entries =
        fs::read_dir(&snap_dir).map_err(|e| format!("SENTINEL_LIST_SNAPSHOTS_FAILED: {e}"))?;

    for entry_res in entries {
        let entry = entry_res.map_err(|e| format!("SENTINEL_LIST_ENTRY_ERR: {e}"))?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("zst") {
            continue;
        }
        let Ok(compressed) = fs::read(&path) else {
            continue;
        };
        let Ok(json_bytes) = ZstdCompressionEngine::decompress(&compressed) else {
            continue;
        };
        if let Ok(payload) = serde_json::from_slice::<ExtensionSnapshotPayload>(&json_bytes) {
            checkpoints.push(ExtensionCheckpointDto {
                checkpoint_id: payload.checkpoint_id,
                reason: payload.reason,
                created_at: payload.created_at,
                extension_count: payload
                    .extensions
                    .iter()
                    .filter(|r| r.deleted_at.is_none())
                    .count(),
                compressed_size_bytes: compressed.len() as u64,
            });
        }
    }

    checkpoints.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(checkpoints)
}
