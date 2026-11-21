use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tracing::info;

use crate::inference::hot_swap::{ModelHotSwapDispatcher, RegisteredModel};

/// Retrieves the list of all registered models from SQLite.
#[tauri::command]
pub async fn cmd_get_registered_models(
    dispatcher: State<'_, Arc<ModelHotSwapDispatcher>>,
) -> Result<Vec<RegisteredModel>, String> {
    dispatcher.list_models()
}

/// Executes hot-swap to the specified model with real-time SSE-like step events.
#[tauri::command]
pub async fn cmd_switch_active_model(
    app: AppHandle,
    dispatcher: State<'_, Arc<ModelHotSwapDispatcher>>,
    model_id: String,
) -> Result<u64, String> {
    info!("[IPC] cmd_switch_active_model requested for: {model_id}");

    let app_handle = app.clone();
    let on_step = move |step_event| {
        let _ = app_handle.emit("sidecar:swap_progress", &step_event);
    };

    let duration_ms = dispatcher.execute_hot_swap(&model_id, on_step).await?;

    let _ = app.emit(
        "model-hot-swapped",
        serde_json::json!({
            "modelId": model_id,
            "durationMs": duration_ms
        }),
    );

    Ok(duration_ms)
}

/// Unloads the currently active model from VRAM without closing the IDE.
#[tauri::command]
pub async fn cmd_unload_active_model(
    app: AppHandle,
    dispatcher: State<'_, Arc<ModelHotSwapDispatcher>>,
) -> Result<(), String> {
    info!("[IPC] cmd_unload_active_model requested");
    dispatcher.unload_active_model().await?;

    let _ = app.emit(
        "model-unloaded",
        serde_json::json!({
            "status": "unloaded"
        }),
    );

    Ok(())
}

/// Soft-deletes a registered model from the registry.
#[tauri::command]
pub async fn cmd_delete_registered_model(
    app: AppHandle,
    dispatcher: State<'_, Arc<ModelHotSwapDispatcher>>,
    model_id: String,
) -> Result<(), String> {
    info!("[IPC] cmd_delete_registered_model requested for: {model_id}");
    dispatcher.delete_model(&model_id)?;

    let _ = app.emit(
        "model-deleted",
        serde_json::json!({
            "modelId": model_id
        }),
    );

    Ok(())
}
