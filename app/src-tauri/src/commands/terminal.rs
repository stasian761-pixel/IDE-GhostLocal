use std::sync::Arc;
use tauri::{AppHandle, State};

use crate::terminal::TerminalManager;

#[tauri::command]
pub async fn cmd_terminal_spawn(
    app: AppHandle,
    manager: State<'_, Arc<TerminalManager>>,
    session_id: String,
    working_dir: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    manager.spawn(app, session_id, working_dir, cols, rows)
}

#[tauri::command]
pub async fn cmd_terminal_write(
    manager: State<'_, Arc<TerminalManager>>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    manager.write_input(&session_id, data.as_bytes())
}

#[tauri::command]
pub async fn cmd_terminal_resize(
    manager: State<'_, Arc<TerminalManager>>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    manager.resize(&session_id, cols, rows)
}

#[tauri::command]
pub async fn cmd_terminal_close(
    manager: State<'_, Arc<TerminalManager>>,
    session_id: String,
) -> Result<(), String> {
    manager.close(&session_id);
    Ok(())
}

#[tauri::command]
pub async fn cmd_terminal_get_active(
    manager: State<'_, Arc<TerminalManager>>,
) -> Result<Vec<String>, String> {
    Ok(manager.active_sessions())
}

#[tauri::command]
pub async fn cmd_pty_spawn(
    app: AppHandle,
    manager: State<'_, Arc<TerminalManager>>,
    session_id: String,
    working_dir: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<bool, String> {
    manager.spawn(app, session_id, working_dir, cols, rows)?;
    Ok(true)
}

#[tauri::command]
pub async fn cmd_pty_write(
    manager: State<'_, Arc<TerminalManager>>,
    session_id: String,
    data: String,
) -> Result<bool, String> {
    manager.write_input(&session_id, data.as_bytes())?;
    Ok(true)
}

#[tauri::command]
pub async fn cmd_pty_resize(
    manager: State<'_, Arc<TerminalManager>>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<bool, String> {
    manager.resize(&session_id, cols, rows)?;
    Ok(true)
}

#[tauri::command]
pub async fn cmd_pty_kill(
    manager: State<'_, Arc<TerminalManager>>,
    session_id: String,
) -> Result<bool, String> {
    manager.close(&session_id);
    Ok(true)
}

