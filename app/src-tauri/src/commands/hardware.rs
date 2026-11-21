use std::path::PathBuf;
use std::sync::Arc;
use tauri::State;
use tracing::info;

use crate::hardware::scanner::{HardwareAuditEngine, SystemHardwareReport};
use crate::storage::db_manager::DatabaseManager;

/// Runs a hardware diagnostic scan and validates the llama-server.exe sidecar binary.
/// Results are persisted to the global SQLite database (`hardware_profiles`).
#[tauri::command]
pub async fn cmd_run_hardware_audit(
    sidecar_path: Option<String>,
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<SystemHardwareReport, String> {
    let path = match sidecar_path {
        Some(ref p) if !p.trim().is_empty() => PathBuf::from(p),
        _ => PathBuf::from("bin/llama-server.exe"),
    };

    info!(
        "[TASK-006] Initiating system hardware audit. Validating sidecar at: {:?}",
        path
    );

    let report = HardwareAuditEngine::scan_system(&path)?;

    // Persist screening result into SQLite global database (hardware_profiles table)
    if let Ok(conn) = db_manager.get_global_conn() {
        let profile_id = uuid::Uuid::new_v4().to_string();
        let gpu_backend = if report.gpu.has_vulkan {
            "vulkan"
        } else {
            "cpu_avx2"
        };
        let optimal_layers = if report.gpu.is_target_polaris { 28 } else { 0 };
        let cpu_threads = (report.cpu.physical_cores as i64).min(10);

        let insert_res = conn.execute(
            "INSERT INTO hardware_profiles (
                id, user_id, profile_name, gpu_name, gpu_vram_total_mb,
                gpu_backend, cpu_threads_recommended, optimal_layers_offload,
                tokens_per_second_smoke, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, datetime('now'), datetime('now'))",
            rusqlite::params![
                profile_id,
                "usr-default",
                format!("{} / {}", report.gpu.name, report.cpu.brand),
                report.gpu.name,
                report.gpu.vram_total_mb as i64,
                gpu_backend,
                cpu_threads,
                optimal_layers,
                0.0,
            ],
        );

        if let Err(e) = insert_res {
            tracing::warn!("[TASK-006] Warning: Failed to save hardware profile to database: {e}");
        } else {
            info!(
                "[TASK-006] Successfully saved hardware profile '{}' to database",
                profile_id
            );
        }
    }

    Ok(report)
}
