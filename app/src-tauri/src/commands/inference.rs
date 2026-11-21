use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

use crate::inference::sidecar::{LlamaSidecarStatus, LlamaSidecarSupervisor};
use crate::inference::vulkan_client::{stream_chat_completion, InferenceRequest};

#[tauri::command]
pub async fn cmd_start_sidecar(
    supervisor: State<'_, Arc<LlamaSidecarSupervisor>>,
) -> Result<(), String> {
    supervisor.spawn_sidecar().await
}

#[tauri::command]
pub async fn cmd_stop_sidecar(
    supervisor: State<'_, Arc<LlamaSidecarSupervisor>>,
) -> Result<(), String> {
    supervisor.terminate_sidecar().await
}

#[tauri::command]
pub async fn cmd_get_sidecar_status(
    supervisor: State<'_, Arc<LlamaSidecarSupervisor>>,
) -> Result<LlamaSidecarStatus, String> {
    Ok(supervisor.get_status().await)
}

#[tauri::command]
pub async fn cmd_inference_stream(
    app: AppHandle,
    supervisor: State<'_, Arc<LlamaSidecarSupervisor>>,
    req: InferenceRequest,
) -> Result<(), String> {
    let status = supervisor.get_status().await;
    let client = reqwest::Client::new();

    stream_chat_completion(
        &client,
        &status.host,
        status.port,
        &req,
        |chunk| {
            app.emit("inference-token", chunk)
                .map_err(|e| format!("IPC emit failed: {e}"))
        },
    )
    .await
}
