use std::sync::Arc;
use tauri::State;

use crate::plugins::{
    delete_ai_skill, list_ai_skills, toggle_ai_skill, upsert_ai_skill, AiSkillRecord,
    McpServerRecord, RegisterMcpServerRequest, SupervisedProcessInfo, UpsertAiSkillRequest,
    WorkerProcessSupervisor,
};
use crate::storage::DatabaseManager;

/// Returns all active AI skill orchestration bindings from `app_state.db`.
#[tauri::command]
pub async fn cmd_supervisor_get_ai_skills(
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<Vec<AiSkillRecord>, String> {
    let db = db_manager.inner().clone();
    tokio::task::spawn_blocking(move || list_ai_skills(&db))
        .await
        .map_err(|e| format!("SUPERVISOR_GET_SKILLS_TASK_FAILED: {e}"))?
}

/// Creates or updates an AI skill orchestration binding (`/skill` -> agent -> token budget).
#[tauri::command]
pub async fn cmd_supervisor_upsert_ai_skill(
    request: UpsertAiSkillRequest,
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<AiSkillRecord, String> {
    let db = db_manager.inner().clone();
    tokio::task::spawn_blocking(move || upsert_ai_skill(&db, request))
        .await
        .map_err(|e| format!("SUPERVISOR_UPSERT_SKILL_TASK_FAILED: {e}"))?
}

/// Enables or disables an AI skill binding.
#[tauri::command]
pub async fn cmd_supervisor_toggle_ai_skill(
    skill_id: String,
    enabled: bool,
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<(), String> {
    let db = db_manager.inner().clone();
    tokio::task::spawn_blocking(move || toggle_ai_skill(&db, &skill_id, enabled))
        .await
        .map_err(|e| format!("SUPERVISOR_TOGGLE_SKILL_TASK_FAILED: {e}"))?
}

/// Soft-deletes an AI skill binding by setting `deleted_at`.
#[tauri::command]
pub async fn cmd_supervisor_delete_ai_skill(
    skill_id: String,
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<(), String> {
    let db = db_manager.inner().clone();
    tokio::task::spawn_blocking(move || delete_ai_skill(&db, &skill_id))
        .await
        .map_err(|e| format!("SUPERVISOR_DELETE_SKILL_TASK_FAILED: {e}"))?
}

/// Registers a local Stdio-only MCP server and its declared tools.
#[tauri::command]
pub async fn cmd_supervisor_register_mcp_server(
    request: RegisterMcpServerRequest,
    db_manager: State<'_, Arc<DatabaseManager>>,
    worker_supervisor: State<'_, Arc<WorkerProcessSupervisor>>,
) -> Result<McpServerRecord, String> {
    let db = db_manager.inner().clone();
    let sup = worker_supervisor.inner().clone();
    tokio::task::spawn_blocking(move || sup.register_stdio_mcp_server(&db, request))
        .await
        .map_err(|e| format!("SUPERVISOR_REGISTER_MCP_TASK_FAILED: {e}"))?
}

/// Lists all active Stdio MCP servers and their tools.
#[tauri::command]
pub async fn cmd_supervisor_list_mcp_servers(
    db_manager: State<'_, Arc<DatabaseManager>>,
    worker_supervisor: State<'_, Arc<WorkerProcessSupervisor>>,
) -> Result<Vec<McpServerRecord>, String> {
    let db = db_manager.inner().clone();
    let sup = worker_supervisor.inner().clone();
    tokio::task::spawn_blocking(move || sup.list_mcp_servers_and_tools(&db))
        .await
        .map_err(|e| format!("SUPERVISOR_LIST_MCP_TASK_FAILED: {e}"))?
}

/// Invokes a registered Stdio MCP tool over JSON-RPC 2.0 stdin/stdout (10s timeout).
#[tauri::command]
pub async fn cmd_supervisor_invoke_mcp_tool(
    tool_name: String,
    arguments_json: String,
    db_manager: State<'_, Arc<DatabaseManager>>,
    worker_supervisor: State<'_, Arc<WorkerProcessSupervisor>>,
) -> Result<String, String> {
    let db = db_manager.inner().clone();
    let sup = worker_supervisor.inner().clone();
    sup.invoke_stdio_mcp_tool(db, &tool_name, &arguments_json)
        .await
}

/// Returns live telemetry for all supervised worker processes (`lsp`, `dap`, `mcp`).
#[tauri::command]
pub async fn cmd_supervisor_get_processes(
    worker_supervisor: State<'_, Arc<WorkerProcessSupervisor>>,
) -> Result<Vec<SupervisedProcessInfo>, String> {
    let sup = worker_supervisor.inner().clone();
    tokio::task::spawn_blocking(move || sup.get_supervised_processes())
        .await
        .map_err(|e| format!("SUPERVISOR_GET_PROCESSES_TASK_FAILED: {e}"))
}

/// Restarts a supervised worker process inside its Win32 JobObject (with 3-in-60s circuit breaker).
#[tauri::command]
pub async fn cmd_supervisor_restart_process(
    pid: u32,
    worker_supervisor: State<'_, Arc<WorkerProcessSupervisor>>,
) -> Result<SupervisedProcessInfo, String> {
    let sup = worker_supervisor.inner().clone();
    tokio::task::spawn_blocking(move || sup.restart_supervised_process(pid))
        .await
        .map_err(|e| format!("SUPERVISOR_RESTART_PROCESS_TASK_FAILED: {e}"))?
}

/// Terminates a supervised worker process by PID.
#[tauri::command]
pub async fn cmd_supervisor_kill_process(
    pid: u32,
    worker_supervisor: State<'_, Arc<WorkerProcessSupervisor>>,
) -> Result<(), String> {
    let sup = worker_supervisor.inner().clone();
    tokio::task::spawn_blocking(move || sup.kill_supervised_process(pid))
        .await
        .map_err(|e| format!("SUPERVISOR_KILL_PROCESS_TASK_FAILED: {e}"))?
}
