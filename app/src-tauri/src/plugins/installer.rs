use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use zip::ZipArchive;

use crate::storage::DatabaseManager;

use super::models::{
    ExtensionAuditResult, ExtensionPackageMetadata, ExtensionStatus, InstallVsixResult,
    ShieldAuditVerdict,
};
use super::sentinel::{create_extension_checkpoint, extensions_dir};
use super::vsix_auditor::{audit_vsix_file, validate_zip_entry_path, MAX_VSIX_UNCOMPRESSED_BYTES};

fn sanitize_extension_dir_name(identifier: &str) -> Result<String, String> {
    let safe: String = identifier
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if safe.is_empty() || safe == "." || safe == ".." || safe.contains("..") {
        return Err(format!(
            "INVALID_EXTENSION_IDENTIFIER: unsafe identifier '{identifier}'"
        ));
    }
    Ok(safe)
}

fn extract_entry_bounded<R: Read>(
    mut reader: R,
    dest_file: &Path,
    remaining_budget: &mut u64,
) -> Result<(), String> {
    let mut out =
        File::create(dest_file).map_err(|e| format!("VSIX_EXTRACT_CREATE_FILE_FAILED: {e}"))?;
    let mut buf = [0u8; 64 * 1024];

    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("VSIX_EXTRACT_READ_FAILED: {e}"))?;
        if n == 0 {
            break;
        }
        if (n as u64) > *remaining_budget {
            return Err(format!(
                "ZIP_BOMB_LIMIT_EXCEEDED: extraction exceeded {} bytes",
                MAX_VSIX_UNCOMPRESSED_BYTES
            ));
        }
        *remaining_budget -= n as u64;
        out.write_all(&buf[..n])
            .map_err(|e| format!("VSIX_EXTRACT_WRITE_FAILED: {e}"))?;
    }
    Ok(())
}

fn extract_vsix_safely(vsix_path: &Path, target_dir: &Path) -> Result<(), String> {
    let file = File::open(vsix_path).map_err(|e| {
        format!(
            "VSIX_OPEN_FAILED: cannot open '{}': {e}",
            vsix_path.display()
        )
    })?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("VSIX_INVALID_ARCHIVE: {e}"))?;
    let mut remaining_budget = MAX_VSIX_UNCOMPRESSED_BYTES;

    for idx in 0..archive.len() {
        let entry = archive
            .by_index(idx)
            .map_err(|e| format!("VSIX_EXTRACT_ENTRY_FAILED: {e}"))?;
        let raw_name = entry.name().to_string();
        let safe_rel = validate_zip_entry_path(&raw_name, entry.enclosed_name())?;
        let dest = target_dir.join(&safe_rel);

        if entry.is_dir() {
            fs::create_dir_all(&dest).map_err(|e| format!("VSIX_EXTRACT_MKDIR_FAILED: {e}"))?;
            continue;
        }
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("VSIX_EXTRACT_PARENT_MKDIR_FAILED: {e}"))?;
        }
        extract_entry_bounded(entry, &dest, &mut remaining_budget)?;
    }

    Ok(())
}

fn remove_dir_inside_extensions_root(ext_root: &Path, target: &Path) -> Result<(), String> {
    if !target.exists() {
        return Ok(());
    }
    let canonical_root =
        fs::canonicalize(ext_root).map_err(|e| format!("EXT_ROOT_CANONICALIZE_FAILED: {e}"))?;
    let canonical_target =
        fs::canonicalize(target).map_err(|e| format!("EXT_TARGET_CANONICALIZE_FAILED: {e}"))?;

    if !canonical_target.starts_with(&canonical_root) || canonical_target == canonical_root {
        return Err(format!(
            "PATH_TRAVERSAL_BLOCKED: refused to remove '{}'",
            canonical_target.display()
        ));
    }
    fs::remove_dir_all(&canonical_target).map_err(|e| format!("EXT_REMOVE_DIR_FAILED: {e}"))
}

fn record_audit_log_entry(
    conn: &rusqlite::Connection,
    extension_id: &str,
    action_type: &str,
    verdict: &ShieldAuditVerdict,
    sha256: &str,
) -> Result<(), String> {
    let log_id = uuid::Uuid::new_v4().to_string();
    let findings_json = serde_json::to_string(&verdict.detected_socket_patterns)
        .unwrap_or_else(|_| "[]".to_string());
    let details = serde_json::to_string(verdict).unwrap_or_else(|_| "{}".to_string());
    let verdict_lower = verdict.verdict_code.to_lowercase();
    let was_blocked = if verdict.is_clean { 0 } else { 1 };

    conn.execute(
        "INSERT INTO extension_audit_logs (
            id, extension_id, action_type, target_resource, was_blocked, details,
            verdict, findings_json, sha256_checksum
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        rusqlite::params![
            log_id,
            extension_id,
            action_type,
            "vsix_package",
            was_blocked,
            details,
            verdict_lower,
            findings_json,
            sha256,
        ],
    )
    .map_err(|e| format!("AUDIT_LOG_INSERT_FAILED: {e}"))?;
    Ok(())
}

fn register_extension_tx(
    db: &DatabaseManager,
    meta: &ExtensionPackageMetadata,
    verdict: &ShieldAuditVerdict,
    install_dir: &Path,
    checkpoint_id: Option<&str>,
) -> Result<String, String> {
    let mut conn = db.get_global_conn()?;
    let tx = conn
        .transaction()
        .map_err(|e| format!("INSTALL_TX_START_FAILED: {e}"))?;

    tx.execute(
        "UPDATE installed_extensions
         SET deleted_at = datetime('now'), updated_at = datetime('now')
         WHERE extension_id = ?1 AND deleted_at IS NULL",
        rusqlite::params![meta.identifier],
    )
    .map_err(|e| format!("INSTALL_DEACTIVATE_PREV_FAILED: {e}"))?;

    let row_id = uuid::Uuid::new_v4().to_string();
    let install_path_str = install_dir.to_string_lossy().into_owned();
    tx.execute(
        "INSERT INTO installed_extensions (
            id, extension_id, name, display_name, description, author, category, version,
            install_path, status, is_enabled, network_shield_approved, package_sha256,
            pre_install_checkpoint_id, manifest_json, file_size_bytes
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1, 1, ?11, ?12, ?13, ?14)",
        rusqlite::params![
            row_id,
            meta.identifier,
            meta.name,
            meta.display_name,
            meta.description,
            meta.author,
            meta.category,
            meta.version,
            install_path_str,
            ExtensionStatus::Installed.as_str(),
            meta.package_sha256,
            checkpoint_id,
            meta.manifest_json,
            meta.file_size_bytes as i64,
        ],
    )
    .map_err(|e| format!("INSTALL_INSERT_EXT_FAILED: {e}"))?;

    record_audit_log_entry(&tx, &row_id, "install_vsix", verdict, &meta.package_sha256)?;
    tx.commit()
        .map_err(|e| format!("INSTALL_TX_COMMIT_FAILED: {e}"))?;
    Ok(row_id)
}

/// Lists all active (non-deleted) installed extensions from `app_state.db`.
pub fn list_installed_extensions(
    db: &DatabaseManager,
) -> Result<Vec<ExtensionPackageMetadata>, String> {
    let conn = db.get_global_conn()?;
    let mut stmt = conn
        .prepare(
            "SELECT id, extension_id, name, display_name, version, description, author, category,
                    install_path, status, is_enabled, network_shield_approved, package_sha256,
                    pre_install_checkpoint_id, manifest_json, file_size_bytes,
                    created_at, updated_at
             FROM installed_extensions
             WHERE deleted_at IS NULL
             ORDER BY updated_at DESC",
        )
        .map_err(|e| format!("LIST_EXTENSIONS_PREPARE_FAILED: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            let status_str: String = row.get(9)?;
            let manifest_json: String = row.get(14)?;
            let entry_point = serde_json::from_str::<serde_json::Value>(&manifest_json)
                .ok()
                .and_then(|v| v.get("main").and_then(|m| m.as_str()).map(String::from));
            Ok(ExtensionPackageMetadata {
                id: row.get(0)?,
                identifier: row.get(1)?,
                name: row.get(2)?,
                display_name: row.get(3)?,
                version: row.get(4)?,
                description: row.get(5)?,
                author: row.get(6)?,
                category: row.get(7)?,
                entry_point,
                install_path: row.get(8)?,
                status: ExtensionStatus::from_db_str(&status_str),
                is_enabled: row.get::<_, i32>(10)? != 0,
                is_shield_verified: row.get::<_, i32>(11)? != 0,
                package_sha256: row.get::<_, Option<String>>(12)?.unwrap_or_default(),
                pre_install_checkpoint_id: row.get(13)?,
                manifest_json,
                file_size_bytes: row.get::<_, i64>(15)?.max(0) as u64,
                created_at: row.get(16)?,
                updated_at: row.get(17)?,
            })
        })
        .map_err(|e| format!("LIST_EXTENSIONS_QUERY_FAILED: {e}"))?;

    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("LIST_EXTENSIONS_COLLECT_FAILED: {e}"))
}

/// Audits a `.vsix` package in memory without touching the extensions directory or database.
pub fn audit_vsix_package(file_path: &Path) -> Result<ExtensionAuditResult, String> {
    audit_vsix_file(file_path)
}

fn stage_and_move_extension(
    app_data_dir: &Path,
    file_path: &Path,
    identifier: &str,
) -> Result<PathBuf, String> {
    let ext_root = extensions_dir(app_data_dir);
    fs::create_dir_all(&ext_root).map_err(|e| format!("EXT_ROOT_CREATE_FAILED: {e}"))?;
    let safe_dir = sanitize_extension_dir_name(identifier)?;
    let tmp_dir = ext_root.join(format!(".tmp_ext_{}", uuid::Uuid::new_v4()));
    let final_dir = ext_root.join(&safe_dir);

    fs::create_dir_all(&tmp_dir).map_err(|e| format!("EXT_TMP_CREATE_FAILED: {e}"))?;
    if let Err(err) = extract_vsix_safely(file_path, &tmp_dir) {
        let _ = fs::remove_dir_all(&tmp_dir);
        return Err(err);
    }

    remove_dir_inside_extensions_root(&ext_root, &final_dir)?;
    fs::rename(&tmp_dir, &final_dir).map_err(|e| {
        let _ = fs::remove_dir_all(&tmp_dir);
        format!("EXT_ATOMIC_MOVE_FAILED: {e}")
    })?;
    Ok(final_dir)
}

/// Installs a `.vsix` package after enforcing Air-Gapped Shield Audit and optional Sentinel checkpoint.
pub fn install_vsix_package(
    db: &DatabaseManager,
    app_data_dir: &Path,
    file_path: &Path,
    create_checkpoint: bool,
) -> Result<InstallVsixResult, String> {
    let audit = audit_vsix_file(file_path)?;
    if audit.verdict.verdict_code == "BLOCKED" || !audit.verdict.is_clean {
        if let Ok(conn) = db.get_global_conn() {
            let _ = record_audit_log_entry(
                &conn,
                &audit.metadata.identifier,
                "install_vsix_blocked",
                &audit.verdict,
                &audit.metadata.package_sha256,
            );
        }
        return Err(format!(
            "BLOCKED_BY_AIR_GAPPED_SHIELD: detected unauthorized network calls ({})",
            audit.verdict.detected_socket_patterns.join(", ")
        ));
    }

    let (checkpoint_id, capture_elapsed_ms) = if create_checkpoint {
        let (cp, elapsed) = create_extension_checkpoint(db, app_data_dir, "Pre_Install")?;
        (Some(cp.checkpoint_id), elapsed)
    } else {
        (None, 0)
    };

    let final_dir = stage_and_move_extension(app_data_dir, file_path, &audit.metadata.identifier)?;
    let row_id = register_extension_tx(
        db,
        &audit.metadata,
        &audit.verdict,
        &final_dir,
        checkpoint_id.as_deref(),
    )?;

    Ok(InstallVsixResult {
        extension_id: row_id,
        identifier: audit.metadata.identifier,
        pre_install_checkpoint_id: checkpoint_id,
        install_directory: final_dir.to_string_lossy().into_owned(),
        is_enabled: true,
        verdict: audit.verdict,
        capture_elapsed_ms,
    })
}

/// Toggles an installed extension's enabled state without requiring an IDE restart.
pub fn toggle_extension_enabled(
    db: &DatabaseManager,
    extension_id: &str,
    enabled: bool,
) -> Result<(), String> {
    let conn = db.get_global_conn()?;
    let new_status = if enabled {
        ExtensionStatus::Installed.as_str()
    } else {
        ExtensionStatus::Disabled.as_str()
    };
    let affected = conn
        .execute(
            "UPDATE installed_extensions
             SET is_enabled = ?1, status = ?2, updated_at = datetime('now')
             WHERE (id = ?3 OR extension_id = ?3) AND deleted_at IS NULL",
            rusqlite::params![if enabled { 1 } else { 0 }, new_status, extension_id],
        )
        .map_err(|e| format!("TOGGLE_EXTENSION_FAILED: {e}"))?;

    if affected == 0 {
        return Err(format!(
            "EXTENSION_NOT_FOUND: no active extension matching '{extension_id}'"
        ));
    }
    Ok(())
}

/// Soft-deletes an extension from the registry and safely removes its folder inside `<app_data_dir>/extensions`.
pub fn uninstall_extension(
    db: &DatabaseManager,
    app_data_dir: &Path,
    extension_id: &str,
    create_checkpoint: bool,
) -> Result<Option<String>, String> {
    let (row_id, install_path_str): (String, String) = {
        let conn = db.get_global_conn()?;
        conn.query_row(
            "SELECT id, install_path FROM installed_extensions
             WHERE (id = ?1 OR extension_id = ?1) AND deleted_at IS NULL",
            rusqlite::params![extension_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|_| {
            format!("EXTENSION_NOT_FOUND: no active extension matching '{extension_id}'")
        })?
    };

    let checkpoint_id = if create_checkpoint {
        let (cp, _) = create_extension_checkpoint(db, app_data_dir, "Pre_Uninstall")?;
        Some(cp.checkpoint_id)
    } else {
        None
    };

    {
        let conn = db.get_global_conn()?;
        conn.execute(
            "UPDATE installed_extensions
             SET deleted_at = datetime('now'), is_enabled = 0, status = 'disabled',
                 updated_at = datetime('now')
             WHERE id = ?1",
            rusqlite::params![row_id],
        )
        .map_err(|e| format!("UNINSTALL_DB_UPDATE_FAILED: {e}"))?;
    }

    let ext_root = extensions_dir(app_data_dir);
    let target_dir = PathBuf::from(&install_path_str);
    remove_dir_inside_extensions_root(&ext_root, &target_dir)?;

    Ok(checkpoint_id)
}
