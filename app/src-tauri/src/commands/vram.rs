use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::State;
use tracing::info;

use crate::hardware::vram_calculator::{
    ModelPreset, VramCalculationInput, VramCalculationResult, VramCalculator,
};
use crate::storage::db_manager::DatabaseManager;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveModelProfilePayload {
    pub model_id: String,
    pub model_name: String,
    pub gguf_path: String,
    pub parameter_size: String,
    pub quantization: String,
    pub context_length: u32,
    pub n_gpu_layers: u32,
}

/// Calculates VRAM fit, breakdown, safety status, and recommended offload layers.
#[tauri::command]
pub fn cmd_calculate_vram_fit(
    input: VramCalculationInput,
) -> Result<VramCalculationResult, String> {
    Ok(VramCalculator::calculate(&input))
}

/// Retrieves the default recommended model presets for AMD RX 580 and Xeon Broadwell.
#[tauri::command]
pub fn cmd_get_model_presets() -> Result<Vec<ModelPreset>, String> {
    Ok(VramCalculator::get_recommended_presets())
}

/// Saves the selected model inference configuration to the global SQLite database.
#[tauri::command]
pub async fn cmd_save_model_inference_profile(
    payload: SaveModelProfilePayload,
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<(), String> {
    info!(
        "[TASK-007] Saving inference configuration for model '{}' (layers={}, ctx={})",
        payload.model_name, payload.n_gpu_layers, payload.context_length
    );

    if let Ok(conn) = db_manager.get_global_conn() {
        // Reset previously active models
        let _ = conn.execute("UPDATE model_registry SET is_active = 0", []);

        let insert_res = conn.execute(
            "INSERT INTO model_registry (
                id, model_name, gguf_path, parameter_size, quantization,
                context_length, n_gpu_layers, is_active, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, datetime('now'), datetime('now'))
            ON CONFLICT(id) DO UPDATE SET
                model_name = excluded.model_name,
                gguf_path = excluded.gguf_path,
                parameter_size = excluded.parameter_size,
                quantization = excluded.quantization,
                context_length = excluded.context_length,
                n_gpu_layers = excluded.n_gpu_layers,
                is_active = 1,
                updated_at = datetime('now')",
            rusqlite::params![
                payload.model_id,
                payload.model_name,
                payload.gguf_path,
                payload.parameter_size,
                payload.quantization,
                payload.context_length as i64,
                payload.n_gpu_layers as i64,
            ],
        );

        if let Err(e) = insert_res {
            return Err(format!("Failed to persist model registry profile: {e}"));
        }
    }

    Ok(())
}
