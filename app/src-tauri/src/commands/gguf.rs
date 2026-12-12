use std::path::PathBuf;
use std::sync::Arc;
use tauri::State;

use crate::model_hub::gguf_parser::{
    calculate_gguf_vram_fit, import_local_gguf_model, parse_gguf_file, GgufHeaderMetadata,
    GgufVramFitDto, ImportedGgufModelDto,
};
use crate::storage::DatabaseManager;

/// Parses GGUF v2/v3 header metadata from disk without loading tensor weights into RAM (<20 ms).
#[tauri::command]
pub async fn cmd_gguf_parse_metadata(file_path: String) -> Result<GgufHeaderMetadata, String> {
    let path = PathBuf::from(file_path);
    tokio::task::spawn_blocking(move || parse_gguf_file(&path))
        .await
        .map_err(|e| format!("GGUF_PARSER_TASK_FAILED: {e}"))?
}

/// Parses a GGUF file header and calculates RX 580 VRAM Fit via the shared `VramCalculator`.
#[tauri::command]
pub async fn cmd_gguf_calculate_vram_fit(
    file_path: String,
    target_context_tokens: Option<u32>,
    display_resolution: Option<String>,
) -> Result<GgufVramFitDto, String> {
    let path = PathBuf::from(file_path);
    tokio::task::spawn_blocking(move || {
        let meta = parse_gguf_file(&path)?;
        Ok(calculate_gguf_vram_fit(
            &meta,
            target_context_tokens,
            display_resolution.as_deref(),
        ))
    })
    .await
    .map_err(|e| format!("GGUF_VRAM_FIT_TASK_FAILED: {e}"))?
}

/// Imports a local `.gguf` file into `model_registry` with v2 metadata columns and recommended `-ngl`.
#[tauri::command]
pub async fn cmd_gguf_import_local_model(
    file_path: String,
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<ImportedGgufModelDto, String> {
    let path = PathBuf::from(file_path);
    let db = db_manager.inner().clone();
    tokio::task::spawn_blocking(move || import_local_gguf_model(&db, &path))
        .await
        .map_err(|e| format!("GGUF_IMPORT_TASK_FAILED: {e}"))?
}
