use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tracing::info;

use crate::inference::hot_swap::{ModelHotSwapDispatcher, ModelLoraAdapter, RegisteredModel};

/// Retrieves the list of all registered models from SQLite.
#[tauri::command]
pub async fn cmd_get_registered_models(
    dispatcher: State<'_, Arc<ModelHotSwapDispatcher>>,
) -> Result<Vec<RegisteredModel>, String> {
    dispatcher.list_models()
}

async fn run_hot_swap_with_events(
    app: &AppHandle,
    dispatcher: &ModelHotSwapDispatcher,
    model_id: &str,
) -> Result<u64, String> {
    let app_handle = app.clone();
    let on_step = move |step_event| {
        let _ = app_handle.emit("sidecar:swap_progress", &step_event);
    };

    let duration_ms = dispatcher.execute_hot_swap(model_id, on_step).await?;

    let _ = app.emit(
        "model-hot-swapped",
        serde_json::json!({
            "modelId": model_id,
            "durationMs": duration_ms
        }),
    );

    Ok(duration_ms)
}

/// Executes hot-swap to the specified model with real-time SSE-like step events.
#[tauri::command]
pub async fn cmd_switch_active_model(
    app: AppHandle,
    dispatcher: State<'_, Arc<ModelHotSwapDispatcher>>,
    model_id: String,
) -> Result<u64, String> {
    info!("[IPC] cmd_switch_active_model requested for: {model_id}");
    run_hot_swap_with_events(&app, &dispatcher, &model_id).await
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

/// Lists all attached (non-deleted) LoRA adapters for a registered model.
#[tauri::command]
pub async fn cmd_list_model_loras(
    dispatcher: State<'_, Arc<ModelHotSwapDispatcher>>,
    model_id: String,
) -> Result<Vec<ModelLoraAdapter>, String> {
    dispatcher.list_model_loras(&model_id)
}

/// Validates and attaches a `.gguf` LoRA adapter to a registered model.
#[tauri::command]
pub async fn cmd_attach_lora_adapter(
    dispatcher: State<'_, Arc<ModelHotSwapDispatcher>>,
    model_id: String,
    display_name: Option<String>,
    lora_gguf_path: String,
    scale: f32,
) -> Result<ModelLoraAdapter, String> {
    info!("[IPC] cmd_attach_lora_adapter requested for model: {model_id}");
    dispatcher.attach_lora_adapter(&model_id, display_name, &lora_gguf_path, scale)
}

/// Updates scale and/or enabled flag of an existing LoRA adapter.
/// When only `scale` is updated on an active adapter of the currently running model,
/// applies the updated scale live via `/lora-adapters` without restarting the GGUF sidecar.
#[tauri::command]
pub async fn cmd_update_lora_adapter(
    dispatcher: State<'_, Arc<ModelHotSwapDispatcher>>,
    adapter_id: String,
    scale: Option<f32>,
    is_enabled: Option<bool>,
) -> Result<ModelLoraAdapter, String> {
    let updated = dispatcher.update_lora_adapter(&adapter_id, scale, is_enabled)?;
    if scale.is_some() && updated.is_enabled {
        if let Err(err) = dispatcher
            .apply_live_lora_scales_if_running(&updated.model_id)
            .await
        {
            tracing::warn!(
                target: "localghost::commands::models",
                adapter_id = %adapter_id,
                model_id = %updated.model_id,
                error = %err,
                "Не удалось применить обновлённый scale LoRA на лету; применится при следующем hot-swap"
            );
        }
    }
    Ok(updated)
}

/// Soft-deletes a LoRA adapter.
#[tauri::command]
pub async fn cmd_remove_lora_adapter(
    dispatcher: State<'_, Arc<ModelHotSwapDispatcher>>,
    adapter_id: String,
) -> Result<(), String> {
    info!("[IPC] cmd_remove_lora_adapter requested for adapter: {adapter_id}");
    dispatcher.remove_lora_adapter(&adapter_id)
}

/// Applies current LoRA configuration for the model via full hot-swap with progress events.
#[tauri::command]
pub async fn cmd_apply_lora_hot_swap(
    app: AppHandle,
    dispatcher: State<'_, Arc<ModelHotSwapDispatcher>>,
    model_id: String,
) -> Result<u64, String> {
    info!("[IPC] cmd_apply_lora_hot_swap requested for: {model_id}");
    run_hot_swap_with_events(&app, &dispatcher, &model_id).await
}
