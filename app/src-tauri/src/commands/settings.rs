use std::path::Path;
use std::sync::Arc;
use tauri::State;

use crate::settings::{
    detect_conflicts, generate_settings_json_schema, get_effective_settings, get_keybindings,
    get_system_monospace_fonts, reset_workspace_key, save_keybinding, save_scoped_settings,
    EffectiveSettingsPayload, KeybindingConflict, KeybindingEntry,
};
use crate::storage::DatabaseManager;

#[tauri::command]
pub async fn cmd_settings_get_effective(
    workspace_path: Option<String>,
    db: State<'_, Arc<DatabaseManager>>,
) -> Result<EffectiveSettingsPayload, String> {
    let ws_ref = workspace_path.as_deref().map(Path::new);
    get_effective_settings(&db, ws_ref)
}

#[tauri::command]
pub async fn cmd_settings_save_scoped(
    scope: String,
    settings_json: String,
    workspace_path: Option<String>,
    db: State<'_, Arc<DatabaseManager>>,
) -> Result<EffectiveSettingsPayload, String> {
    let ws_ref = workspace_path.as_deref().map(Path::new);
    save_scoped_settings(&db, &scope, &settings_json, ws_ref)
}

#[tauri::command]
pub async fn cmd_settings_reset_key(
    key_path: String,
    workspace_path: String,
    db: State<'_, Arc<DatabaseManager>>,
) -> Result<EffectiveSettingsPayload, String> {
    reset_workspace_key(&db, &key_path, Path::new(&workspace_path))
}

#[tauri::command]
pub async fn cmd_settings_get_json_schema() -> Result<String, String> {
    generate_settings_json_schema()
}

#[tauri::command]
pub async fn cmd_settings_get_keybindings(
    db: State<'_, Arc<DatabaseManager>>,
) -> Result<Vec<KeybindingEntry>, String> {
    get_keybindings(&db)
}

#[tauri::command]
pub async fn cmd_settings_save_keybinding(
    entry: KeybindingEntry,
    db: State<'_, Arc<DatabaseManager>>,
) -> Result<Vec<KeybindingConflict>, String> {
    save_keybinding(&db, &entry)
}

#[tauri::command]
pub async fn cmd_settings_check_keybinding_conflicts(
    db: State<'_, Arc<DatabaseManager>>,
) -> Result<Vec<KeybindingConflict>, String> {
    let all = get_keybindings(&db)?;
    Ok(detect_conflicts(&all))
}

#[tauri::command]
pub async fn cmd_settings_get_monospace_fonts() -> Result<Vec<String>, String> {
    Ok(get_system_monospace_fonts())
}
