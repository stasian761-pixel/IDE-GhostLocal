use chrono::Utc;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};
use sysinfo::System;
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use crate::hardware::scanner::HardwareAuditEngine;
use crate::inference::hot_swap::ModelHotSwapDispatcher;
use crate::inference::sidecar::LlamaSidecarSupervisor;
use crate::security::AirGappedNetworkShield;
use crate::storage::DatabaseManager;

/// Persistent `sysinfo::System` instance so `global_cpu_usage()` computes real delta CPU load across polls.
static LIVE_SYSTEM_MONITOR: LazyLock<Mutex<System>> = LazyLock::new(|| {
    let mut sys = System::new();
    sys.refresh_cpu_usage();
    sys.refresh_memory();
    Mutex::new(sys)
});

/// Recent project representation returned by Welcome Screen IPC commands.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecentProjectDto {
    pub id: String,
    pub name: String,
    pub path: String,
    #[serde(default)]
    pub git_branch: Option<String>,
    pub is_pinned: bool,
    pub last_opened_at: String,
    pub exists_on_disk: bool,
    #[serde(default)]
    pub file_count: Option<u64>,
}

/// Hardware telemetry summary displayed on the Welcome Screen.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HardwareStatusDto {
    pub gpu_name: String,
    pub gpu_vram_free_mb: u64,
    pub gpu_vram_total_mb: u64,
    pub system_ram_free_mb: u64,
    pub system_ram_total_mb: u64,
    pub vulkan_ready: bool,
    pub sidecar_status: String,
    #[serde(default)]
    pub cpu_name: String,
    #[serde(default)]
    pub cpu_cores: usize,
    #[serde(default)]
    pub cpu_threads: usize,
    #[serde(default)]
    pub cpu_usage_percent: f32,
    #[serde(default)]
    pub cpu_has_avx2: bool,
    #[serde(default)]
    pub active_model_name: Option<String>,
    #[serde(default)]
    pub active_model_quantization: Option<String>,
}

/// Air-Gapped Network Shield isolation status displayed on the Welcome Screen.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AirGappedStatusDto {
    pub is_air_gapped: bool,
    pub outbound_bytes_total: u64,
    pub active_external_sockets: u32,
    pub policy: String,
}

/// Helper function to detect git branch from `.git/HEAD` without calling git executable.
pub fn detect_git_branch(project_dir: &Path) -> Option<String> {
    let head_file = project_dir.join(".git").join("HEAD");
    if !head_file.exists() {
        return None;
    }
    let content = std::fs::read_to_string(&head_file).ok()?;
    let trimmed = content.trim();
    if let Some(branch) = trimmed.strip_prefix("ref: refs/heads/") {
        Some(branch.to_string())
    } else if !trimmed.is_empty() && trimmed.len() >= 7 {
        Some(trimmed[..7].to_string())
    } else {
        None
    }
}

/// Resolves path to llama-server.exe without relying on current_dir (Reglament 12).
pub fn resolve_sidecar_path(app_handle: Option<&AppHandle>) -> Option<PathBuf> {
    if let Some(app) = app_handle {
        if let Ok(resource_dir) = app.path().resource_dir() {
            let candidate = resource_dir.join("bin").join("llama-server.exe");
            if candidate.exists() {
                return Some(candidate);
            }
        }
        if let Ok(app_data) = app.path().app_data_dir() {
            let candidate = app_data.join("bin").join("llama-server.exe");
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent() {
            let candidate = parent.join("bin").join("llama-server.exe");
            if candidate.exists() {
                return Some(candidate);
            }
            if let Some(grandparent) = parent.parent() {
                let candidate2 = grandparent.join("bin").join("llama-server.exe");
                if candidate2.exists() {
                    return Some(candidate2);
                }
            }
        }
    }
    None
}

/// Core implementation for getting recent projects.
pub fn get_recent_projects_impl(db: &DatabaseManager) -> Result<Vec<RecentProjectDto>, String> {
    let conn = db.get_global_conn()?;
    let mut stmt = conn
        .prepare(
            "SELECT id, name, path, default_branch, is_pinned, last_opened_at
             FROM projects
             WHERE deleted_at IS NULL
             ORDER BY is_pinned DESC, last_opened_at DESC",
        )
        .map_err(|e| format!("Failed to prepare projects query: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            let id: String = row.get(0)?;
            let name: String = row.get(1)?;
            let path: String = row.get(2)?;
            let default_branch: String = row.get(3)?;
            let is_pinned_int: i64 = row.get(4)?;
            let last_opened_at: String = row.get(5)?;

            Ok((
                id,
                name,
                path,
                default_branch,
                is_pinned_int != 0,
                last_opened_at,
            ))
        })
        .map_err(|e| format!("Failed to execute projects query: {e}"))?;

    let mut result = Vec::new();
    for row in rows {
        let (id, name, path, default_branch, is_pinned, last_opened_at) =
            row.map_err(|e| format!("Error reading project row: {e}"))?;

        let disk_path = Path::new(&path);
        let exists_on_disk = disk_path.exists();
        let git_branch = if exists_on_disk {
            detect_git_branch(disk_path).or(Some(default_branch))
        } else {
            Some(default_branch)
        };

        result.push(RecentProjectDto {
            id,
            name,
            path,
            git_branch,
            is_pinned,
            last_opened_at,
            exists_on_disk,
            file_count: None,
        });
    }

    Ok(result)
}

/// Core implementation for toggling pin status inside a transaction (Reglament 03).
pub fn toggle_pin_impl(
    db: &DatabaseManager,
    project_id: &str,
    is_pinned: bool,
) -> Result<bool, String> {
    let mut conn = db.get_global_conn()?;
    let tx = conn
        .transaction()
        .map_err(|e| format!("Failed to start transaction: {e}"))?;

    let updated = tx
        .execute(
            "UPDATE projects
             SET is_pinned = ?1, updated_at = datetime('now')
             WHERE id = ?2 AND deleted_at IS NULL",
            rusqlite::params![if is_pinned { 1 } else { 0 }, project_id],
        )
        .map_err(|e| format!("Failed to update project pin status: {e}"))?;

    tx.commit()
        .map_err(|e| format!("Failed to commit toggle pin transaction: {e}"))?;

    Ok(updated > 0)
}

/// Core implementation for soft-deleting recent project inside a transaction (Reglament 03).
pub fn remove_recent_impl(db: &DatabaseManager, project_id: &str) -> Result<bool, String> {
    let mut conn = db.get_global_conn()?;
    let tx = conn
        .transaction()
        .map_err(|e| format!("Failed to start transaction: {e}"))?;

    let updated = tx
        .execute(
            "UPDATE projects
             SET deleted_at = datetime('now'), updated_at = datetime('now')
             WHERE id = ?1",
            rusqlite::params![project_id],
        )
        .map_err(|e| format!("Failed to remove project from recent list: {e}"))?;

    tx.commit()
        .map_err(|e| format!("Failed to commit remove project transaction: {e}"))?;

    Ok(updated > 0)
}

/// Core implementation for registering or touching an opened folder inside a transaction (Reglament 03).
pub fn open_folder_impl(
    db: &DatabaseManager,
    folder_path: &Path,
) -> Result<RecentProjectDto, String> {
    if !folder_path.exists() || !folder_path.is_dir() {
        return Err(format!(
            "Выбранный путь не является каталогом: {:?}",
            folder_path
        ));
    }

    // Attach project database (.localghost/project.db) and remember active project directory
    let _ = db.attach_project(folder_path);

    let path_str = folder_path.to_string_lossy().to_string();
    let name = folder_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("project")
        .to_string();

    let git_branch = detect_git_branch(folder_path).unwrap_or_else(|| "main".to_string());

    let mut conn = db.get_global_conn()?;
    let tx = conn
        .transaction()
        .map_err(|e| format!("Failed to start project transaction: {e}"))?;

    let existing_id: Option<(String, bool)> = tx
        .query_row(
            "SELECT id, is_pinned FROM projects WHERE path = ?1 COLLATE NOCASE LIMIT 1",
            rusqlite::params![path_str],
            |row| Ok((row.get(0)?, row.get::<_, i64>(1)? != 0)),
        )
        .ok();

    let now_iso = Utc::now().to_rfc3339();

    let (project_id, is_pinned) = match existing_id {
        Some((id, pinned)) => {
            tx.execute(
                "UPDATE projects
                 SET deleted_at = NULL, last_opened_at = datetime('now'), updated_at = datetime('now')
                 WHERE id = ?1",
                rusqlite::params![id],
            )
            .map_err(|e| format!("Failed to update existing project: {e}"))?;
            (id, pinned)
        }
        None => {
            let new_id = Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO projects (
                    id, name, path, default_branch, is_pinned,
                    last_opened_at, created_at, updated_at
                ) VALUES (?1, ?2, ?3, ?4, 0, datetime('now'), datetime('now'), datetime('now'))",
                rusqlite::params![new_id, name, path_str, git_branch],
            )
            .map_err(|e| format!("Failed to insert project: {e}"))?;
            (new_id, false)
        }
    };

    tx.commit()
        .map_err(|e| format!("Failed to commit project transaction: {e}"))?;

    Ok(RecentProjectDto {
        id: project_id,
        name,
        path: path_str,
        git_branch: Some(git_branch),
        is_pinned,
        last_opened_at: now_iso,
        exists_on_disk: true,
        file_count: None,
    })
}

/// Core implementation for selecting an existing project.
pub fn select_project_impl(
    db: &DatabaseManager,
    project_path: &str,
) -> Result<RecentProjectDto, String> {
    let p = Path::new(project_path);
    if !p.exists() {
        return Err(format!(
            "Указанный путь не существует на диске: {project_path}"
        ));
    }

    open_folder_impl(db, p)
}

/// Queries recent projects from global `app_state.db` sorted by pinned first, then last opened.
#[tauri::command]
pub async fn cmd_welcome_get_recent_projects(
    db_manager: State<'_, Arc<DatabaseManager>>,
) -> Result<Vec<RecentProjectDto>, String> {
    get_recent_projects_impl(&db_manager)
}

/// Toggles pinned state of a project in SQLite `projects` table.
#[tauri::command]
pub async fn cmd_welcome_toggle_pin(
    db_manager: State<'_, Arc<DatabaseManager>>,
    project_id: String,
    is_pinned: bool,
) -> Result<bool, String> {
    toggle_pin_impl(&db_manager, &project_id, is_pinned)
}

/// Soft-deletes project from recent projects list.
#[tauri::command]
pub async fn cmd_welcome_remove_recent(
    db_manager: State<'_, Arc<DatabaseManager>>,
    project_id: String,
) -> Result<bool, String> {
    remove_recent_impl(&db_manager, &project_id)
}

/// Native file dialog to select a folder and register it in `projects`.
#[tauri::command]
pub async fn cmd_welcome_open_folder_dialog(
    db_manager: State<'_, Arc<DatabaseManager>>,
    _app_handle: AppHandle,
) -> Result<Option<RecentProjectDto>, String> {
    let selected = rfd::AsyncFileDialog::new()
        .set_title("Выберите папку проекта LocalGhost")
        .pick_folder()
        .await;

    let handle = match selected {
        Some(h) => h,
        None => return Ok(None),
    };

    let project = open_folder_impl(&db_manager, handle.path())?;
    Ok(Some(project))
}

/// Validates project existence, updates `last_opened_at`, and returns project record.
#[tauri::command]
pub async fn cmd_welcome_select_project(
    db_manager: State<'_, Arc<DatabaseManager>>,
    project_path: String,
) -> Result<RecentProjectDto, String> {
    select_project_impl(&db_manager, &project_path)
}

/// Collects real-time GPU VRAM, RAM, CPU load, and sidecar status.
pub fn get_hardware_status_impl(
    app_handle: Option<&AppHandle>,
) -> Result<HardwareStatusDto, String> {
    let (total_ram_mb, free_ram_mb, cpu_usage_percent) = {
        let mut sys = LIVE_SYSTEM_MONITOR.lock();
        sys.refresh_memory();
        sys.refresh_cpu_usage();
        let total = sys.total_memory() / (1024 * 1024);
        let free = sys.available_memory() / (1024 * 1024);
        let cpu = (sys.global_cpu_usage() * 10.0).round() / 10.0;
        (total, free, cpu.clamp(0.0, 100.0))
    };

    let cpu_name = HardwareAuditEngine::get_cpu_brand();
    let cpu_threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(8);
    let cpu_cores = if cpu_name.contains("E5-2630") {
        10
    } else {
        (cpu_threads / 2).max(1)
    };
    #[cfg(target_arch = "x86_64")]
    let cpu_has_avx2 = std::is_x86_feature_detected!("avx2");
    #[cfg(not(target_arch = "x86_64"))]
    let cpu_has_avx2 = false;

    let gpu_info = HardwareAuditEngine::scan_gpu();
    let sidecar_exists = resolve_sidecar_path(app_handle).is_some();

    Ok(HardwareStatusDto {
        gpu_name: gpu_info.name,
        gpu_vram_free_mb: gpu_info.vram_free_mb,
        gpu_vram_total_mb: gpu_info.vram_total_mb,
        system_ram_free_mb: free_ram_mb,
        system_ram_total_mb: total_ram_mb,
        vulkan_ready: gpu_info.has_vulkan,
        sidecar_status: if sidecar_exists {
            "ready".to_string()
        } else {
            "not_initialized".to_string()
        },
        cpu_name,
        cpu_cores,
        cpu_threads,
        cpu_usage_percent,
        cpu_has_avx2,
        active_model_name: None,
        active_model_quantization: None,
    })
}

/// Collects real-time GPU VRAM, RAM, CPU load, active model, and sidecar status for Tauri IPC.
#[tauri::command]
pub async fn cmd_welcome_get_hardware_status(
    app_handle: AppHandle,
    hot_swap: State<'_, Arc<ModelHotSwapDispatcher>>,
    supervisor: State<'_, Arc<LlamaSidecarSupervisor>>,
) -> Result<HardwareStatusDto, String> {
    let mut dto = get_hardware_status_impl(Some(&app_handle))?;

    if let Ok(models) = hot_swap.list_models() {
        if let Some(active) = models.into_iter().find(|m| m.is_active) {
            dto.active_model_name = Some(active.model_name);
            dto.active_model_quantization = Some(active.quantization);
        }
    }

    if supervisor.probe_live_endpoint().await.is_some() {
        dto.sidecar_status = "ready".to_string();
    }

    Ok(dto)
}

/// Returns Air-Gapped Network Shield status for the Welcome Screen widget.
#[tauri::command]
pub async fn cmd_welcome_get_air_gapped_status(
    shield: State<'_, Arc<AirGappedNetworkShield>>,
) -> Result<AirGappedStatusDto, String> {
    let status = shield.get_status().await;
    Ok(AirGappedStatusDto {
        is_air_gapped: status.is_loopback_only,
        outbound_bytes_total: 0,
        active_external_sockets: 0,
        policy: "STRICT_OFFLINE".to_string(),
    })
}
