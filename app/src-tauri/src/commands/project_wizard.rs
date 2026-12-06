use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};

use crate::inference::sidecar::LlamaSidecarSupervisor;
use crate::project_wizard::{
    execute_deployment_pipeline, generate_kickstart_artifacts, get_available_templates,
    unpack_project_template, validate_project_path, AiKickstartPromptRequest,
    DeploymentAbortRegistry, DeploymentResultSummary, ExecuteDeploymentRequest,
    GeneratedFileArtifact, ProjectInitFlags, ProjectTemplateMetadata, UnpackTemplateResult,
    ValidatePathRequest, ValidatePathResponse,
};

/// Returns the catalog of 8 built-in offline project templates (0 bytes external traffic).
#[tauri::command]
pub async fn cmd_project_wizard_get_templates() -> Result<Vec<ProjectTemplateMetadata>, String> {
    Ok(get_available_templates())
}

/// Validates a project name and parent directory against Win32 rules and filesystem collisions.
#[tauri::command]
pub async fn cmd_project_wizard_validate_path(
    request: ValidatePathRequest,
) -> Result<ValidatePathResponse, String> {
    tokio::task::spawn_blocking(move || validate_project_path(&request))
        .await
        .map_err(|e| format!("PROJECT_WIZARD_VALIDATE_TASK_FAILED: {e}"))
}

/// Unpacks an offline `tar.zst` template into `target_path` with Road Map 3.0 initialization flags.
#[tauri::command]
pub async fn cmd_project_wizard_unpack_template(
    template_id: String,
    target_path: String,
    project_name: String,
    flags: ProjectInitFlags,
) -> Result<UnpackTemplateResult, String> {
    let target = PathBuf::from(target_path);
    tokio::task::spawn_blocking(move || {
        unpack_project_template(&template_id, &target, &project_name, &flags)
    })
    .await
    .map_err(|e| format!("PROJECT_WIZARD_UNPACK_TASK_FAILED: {e}"))?
}

/// Generates strictly typed AI Project Kickstart artifacts using local `127.0.0.1` llama-server
/// or deterministic offline fallback when the sidecar is not running.
#[tauri::command]
pub async fn cmd_project_wizard_start_ai_kickstart(
    request: AiKickstartPromptRequest,
    sidecar: State<'_, Arc<LlamaSidecarSupervisor>>,
    abort_registry: State<'_, Arc<DeploymentAbortRegistry>>,
) -> Result<Vec<GeneratedFileArtifact>, String> {
    abort_registry.reset_kickstart();
    let abort_flag = abort_registry.kickstart_flag();
    let status = sidecar.get_status().await;
    let sidecar_port = status.is_running.then_some(status.port);

    tokio::task::spawn_blocking(move || {
        generate_kickstart_artifacts(&request, sidecar_port, None, &abort_flag)
    })
    .await
    .map_err(|e| format!("PROJECT_WIZARD_KICKSTART_TASK_FAILED: {e}"))?
}

/// Signals cancellation for an in-flight AI Project Kickstart generation request.
#[tauri::command]
pub async fn cmd_project_wizard_abort_ai_kickstart(
    abort_registry: State<'_, Arc<DeploymentAbortRegistry>>,
) -> Result<(), String> {
    abort_registry.abort_kickstart();
    Ok(())
}

/// Runs the 5-step transactional deployment orchestrator and emits progress events
/// on `project-wizard:deployment-progress`.
#[tauri::command]
pub async fn cmd_project_wizard_execute_deployment(
    request: ExecuteDeploymentRequest,
    abort_registry: State<'_, Arc<DeploymentAbortRegistry>>,
    app_handle: AppHandle,
) -> Result<DeploymentResultSummary, String> {
    abort_registry.reset_deployment();
    let abort_flag = abort_registry.deployment_flag();

    tokio::task::spawn_blocking(move || {
        execute_deployment_pipeline(&request, &abort_flag, move |payload| {
            let _ = app_handle.emit("project-wizard:deployment-progress", payload);
        })
    })
    .await
    .map_err(|e| format!("PROJECT_WIZARD_DEPLOY_TASK_FAILED: {e}"))?
}

/// Signals cancellation for an in-flight project deployment, triggering Clean Rollback.
#[tauri::command]
pub async fn cmd_project_wizard_cancel_deployment(
    abort_registry: State<'_, Arc<DeploymentAbortRegistry>>,
) -> Result<(), String> {
    abort_registry.abort_deployment();
    Ok(())
}
