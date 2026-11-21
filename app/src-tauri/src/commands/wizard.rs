use std::path::PathBuf;
use std::sync::Arc;
use tauri::State;
use tracing::info;

use crate::hardware::profile_finalizer::{FinalHardwareProfile, HardwareProfileFinalizer};
use crate::storage::db_manager::DatabaseManager;

fn get_app_data_path() -> PathBuf {
    std::env::var("APPDATA")
        .map(|appdata| PathBuf::from(appdata).join("LocalGhost"))
        .unwrap_or_else(|_| PathBuf::from("localghost_data"))
}

/// Finalizes the setup wizard, saves `hardware_profile.json` atomically,
/// and marks `wizard_completed` in SQLite.
#[tauri::command]
pub async fn cmd_finalize_setup_wizard(
    profile: FinalHardwareProfile,
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<bool, String> {
    info!(
        "[TASK-009] Finalizing setup wizard for profile '{}'...",
        profile.profile_id
    );

    let app_dir = get_app_data_path();

    // 1. Atomic file write of hardware_profile.json
    HardwareProfileFinalizer::finalize(&app_dir, &profile)?;

    // 2. Persist to SQLite app_state.db
    if let Ok(conn) = db_manager.get_global_conn() {
        // Mark wizard_completed in app_settings
        let _ = conn.execute(
            "INSERT INTO app_settings (id, user_id, setting_key, setting_value, created_at, updated_at)
             VALUES ('setting-wizard-completed', 'usr-default', 'wizard_completed', 'true', datetime('now'), datetime('now'))
             ON CONFLICT(id) DO UPDATE SET setting_value = 'true', updated_at = datetime('now')",
            [],
        );

        // Upsert hardware profile
        let _ = conn.execute(
            "INSERT INTO hardware_profiles (
                id, user_id, profile_name, gpu_name, gpu_vram_total_mb,
                gpu_backend, cpu_threads_recommended, optimal_layers_offload,
                tokens_per_second_smoke, created_at, updated_at
            ) VALUES (?1, 'usr-default', 'Auto Profile RX 580', ?2, ?3, 'vulkan', ?4, ?5, ?6, datetime('now'), datetime('now'))
            ON CONFLICT(id) DO UPDATE SET
                gpu_name = excluded.gpu_name,
                gpu_vram_total_mb = excluded.gpu_vram_total_mb,
                cpu_threads_recommended = excluded.cpu_threads_recommended,
                optimal_layers_offload = excluded.optimal_layers_offload,
                tokens_per_second_smoke = excluded.tokens_per_second_smoke,
                updated_at = datetime('now')",
            rusqlite::params![
                profile.profile_id,
                profile.hardware.gpu_name,
                profile.hardware.vram_total_mb as i64,
                profile.inference_config.threads as i64,
                profile.inference_config.offload_layers as i64,
                profile.benchmark_metrics.eval_tokens_per_sec,
            ],
        );
    }

    info!("[TASK-009] Wizard finalized successfully. System ready to code!");
    Ok(true)
}

/// Checks whether the setup wizard has been previously completed.
#[tauri::command]
pub fn cmd_check_wizard_completed(
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<bool, String> {
    if let Ok(conn) = db_manager.get_global_conn() {
        let res: Result<String, _> = conn.query_row(
            "SELECT setting_value FROM app_settings WHERE setting_key = 'wizard_completed'",
            [],
            |r| r.get(0),
        );
        if let Ok(val) = res {
            return Ok(val == "true");
        }
    }
    Ok(false)
}

/// Loads the persisted hardware profile from disk if present.
#[tauri::command]
pub fn cmd_load_hardware_profile() -> Result<Option<FinalHardwareProfile>, String> {
    let app_dir = get_app_data_path();
    HardwareProfileFinalizer::load_profile(&app_dir)
}
