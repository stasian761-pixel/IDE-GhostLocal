use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Arc;
use tauri::State;

use crate::storage::DatabaseManager;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageStatsDto {
    pub global_db_ready: bool,
    pub project_db_ready: bool,
    pub global_tables_count: u32,
    pub project_tables_count: u32,
}

#[tauri::command]
pub async fn cmd_init_project_db(
    manager: State<'_, Arc<DatabaseManager>>,
    project_path: String,
) -> Result<bool, String> {
    manager.attach_project(Path::new(&project_path))?;
    Ok(true)
}

#[tauri::command]
pub async fn cmd_get_db_stats(
    manager: State<'_, Arc<DatabaseManager>>,
) -> Result<StorageStatsDto, String> {
    let mut global_tables = 0;
    if let Ok(conn) = manager.get_global_conn() {
        let count: Result<u32, _> = conn.query_row(
            "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
            [],
            |r| r.get(0),
        );
        global_tables = count.unwrap_or(0);
    }

    let mut project_tables = 0;
    let project_ready = manager.is_project_attached();
    if project_ready {
        if let Ok(conn) = manager.get_project_conn() {
            let count: Result<u32, _> = conn.query_row(
                "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
                [],
                |r| r.get(0),
            );
            project_tables = count.unwrap_or(0);
        }
    }

    Ok(StorageStatsDto {
        global_db_ready: true,
        project_db_ready: project_ready,
        global_tables_count: global_tables,
        project_tables_count: project_tables,
    })
}
