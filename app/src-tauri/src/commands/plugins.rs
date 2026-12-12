use std::path::PathBuf;
use std::sync::Arc;
use tauri::State;

use crate::plugins::{
    audit_vsix_package, install_vsix_package, list_extension_checkpoints,
    list_installed_extensions, rollback_extension_checkpoint, toggle_extension_enabled,
    uninstall_extension, ExtensionAuditResult, ExtensionCheckpointDto, ExtensionPackageMetadata,
    InstallVsixResult, RollbackExtensionResult,
};
use crate::storage::DatabaseManager;

/// Lists all active installed extensions from global SQLite registry (`app_state.db`).
#[tauri::command]
pub async fn cmd_plugins_list(
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<Vec<ExtensionPackageMetadata>, String> {
    let db = db_manager.inner().clone();
    tokio::task::spawn_blocking(move || list_installed_extensions(&db))
        .await
        .map_err(|e| format!("PLUGINS_LIST_TASK_FAILED: {e}"))?
}

/// Runs in-memory Air-Gapped Shield Audit on a `.vsix` package without modifying disk or DB.
#[tauri::command]
pub async fn cmd_plugins_audit_vsix(file_path: String) -> Result<ExtensionAuditResult, String> {
    let path = PathBuf::from(file_path);
    tokio::task::spawn_blocking(move || audit_vsix_package(&path))
        .await
        .map_err(|e| format!("PLUGINS_AUDIT_TASK_FAILED: {e}"))?
}

/// Installs a verified `.vsix` package with optional Sentinel Pre_Install checkpoint.
#[tauri::command]
pub async fn cmd_plugins_install_vsix(
    file_path: String,
    create_checkpoint: Option<bool>,
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<InstallVsixResult, String> {
    let db = db_manager.inner().clone();
    let app_data_dir = db.app_data_dir().to_path_buf();
    let path = PathBuf::from(file_path);
    let checkpoint = create_checkpoint.unwrap_or(true);
    tokio::task::spawn_blocking(move || install_vsix_package(&db, &app_data_dir, &path, checkpoint))
        .await
        .map_err(|e| format!("PLUGINS_INSTALL_TASK_FAILED: {e}"))?
}

/// Enables or disables an installed extension without requiring an IDE restart.
#[tauri::command]
pub async fn cmd_plugins_toggle_enabled(
    extension_id: String,
    enabled: bool,
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<(), String> {
    let db = db_manager.inner().clone();
    tokio::task::spawn_blocking(move || toggle_extension_enabled(&db, &extension_id, enabled))
        .await
        .map_err(|e| format!("PLUGINS_TOGGLE_TASK_FAILED: {e}"))?
}

/// Soft-deletes an extension and removes its installation directory with optional Sentinel checkpoint.
#[tauri::command]
pub async fn cmd_plugins_uninstall(
    extension_id: String,
    create_checkpoint: Option<bool>,
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<Option<String>, String> {
    let db = db_manager.inner().clone();
    let app_data_dir = db.app_data_dir().to_path_buf();
    let checkpoint = create_checkpoint.unwrap_or(true);
    tokio::task::spawn_blocking(move || {
        uninstall_extension(&db, &app_data_dir, &extension_id, checkpoint)
    })
    .await
    .map_err(|e| format!("PLUGINS_UNINSTALL_TASK_FAILED: {e}"))?
}

/// Instantly rolls back `installed_extensions` and filesystem state to a Sentinel checkpoint (<80 ms).
#[tauri::command]
pub async fn cmd_plugins_rollback_checkpoint(
    checkpoint_id: String,
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<RollbackExtensionResult, String> {
    let db = db_manager.inner().clone();
    let app_data_dir = db.app_data_dir().to_path_buf();
    tokio::task::spawn_blocking(move || {
        rollback_extension_checkpoint(&db, &app_data_dir, &checkpoint_id)
    })
    .await
    .map_err(|e| format!("PLUGINS_ROLLBACK_TASK_FAILED: {e}"))?
}

/// Lists all saved Sentinel checkpoints for extensions sorted newest-first.
#[tauri::command]
pub async fn cmd_plugins_list_checkpoints(
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<Vec<ExtensionCheckpointDto>, String> {
    let app_data_dir = db_manager.inner().app_data_dir().to_path_buf();
    tokio::task::spawn_blocking(move || list_extension_checkpoints(&app_data_dir))
        .await
        .map_err(|e| format!("PLUGINS_CHECKPOINTS_TASK_FAILED: {e}"))?
}
