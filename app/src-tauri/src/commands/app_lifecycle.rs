use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AppSystemInfo {
    pub os_version: String,
    pub arch: String,
    #[serde(alias = "memory_rss_mb")]
    pub memory_rss_mb: f64,
    #[serde(alias = "uptime_seconds")]
    pub uptime_seconds: u64,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WindowGeometryState {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub is_maximized: bool,
}

#[tauri::command]
pub async fn cmd_get_app_info() -> Result<AppSystemInfo, String> {
    let memory_rss_mb = crate::telemetry::get_current_process_memory_mb();
    let uptime_seconds = crate::telemetry::get_uptime_seconds();
    Ok(AppSystemInfo {
        os_version: "Windows 10/11 x64".to_string(),
        arch: std::env::consts::ARCH.to_string(),
        memory_rss_mb,
        uptime_seconds,
    })
}

#[tauri::command]
pub async fn cmd_minimize_to_tray(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn cmd_quit_application(app: AppHandle) -> Result<(), String> {
    app.exit(0);
    Ok(())
}
