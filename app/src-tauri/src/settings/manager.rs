use chrono::Utc;
use rusqlite::params;
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fs::File;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use uuid::Uuid;

use crate::settings::models::{
    AiInferenceSettings, AppConfigSchema, AppearanceSettings, EditorSettings,
    EffectiveSettingsPayload, KeybindingConflict, KeybindingEntry, VALID_THEME_IDS,
};
use crate::storage::DatabaseManager;

const SETTINGS_USER_ID: &str = "local_default";
const SETTINGS_DB_KEY: &str = "settings_json";

const FALLBACK_MONOSPACE_FONTS: &[&str] = &[
    "JetBrains Mono",
    "Cascadia Code",
    "Fira Code",
    "Consolas",
    "Courier New",
    "Source Code Pro",
    "IBM Plex Mono",
];

const MONOSPACE_HINTS: &[&str] = &[
    "mono",
    "code",
    "consolas",
    "courier",
    "fixed",
    "terminal",
    "hack",
    "inconsolata",
    "menlo",
    "iosevka",
];

/// Validates workspace directory against empty paths, relative paths, and path traversal (`..`).
pub fn validate_workspace_dir(workspace_dir: &Path) -> Result<PathBuf, String> {
    if workspace_dir.as_os_str().is_empty() {
        return Err("Путь рабочей области не может быть пустым".to_string());
    }
    if workspace_dir
        .components()
        .any(|c| matches!(c, Component::ParentDir))
    {
        return Err(
            "Запрещён обход каталогов (..) в пути рабочей области (Path Traversal Guard)"
                .to_string(),
        );
    }
    if !workspace_dir.is_absolute() {
        return Err("Путь рабочей области должен быть абсолютным".to_string());
    }
    if !workspace_dir.is_dir() {
        return Err(format!(
            "Каталог рабочей области не существует: {}",
            workspace_dir.display()
        ));
    }
    Ok(workspace_dir.to_path_buf())
}

pub fn global_settings_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("settings.json")
}

pub fn workspace_settings_path(workspace_dir: &Path) -> PathBuf {
    workspace_dir.join(".localghost").join("settings.json")
}

/// Recursively overlays JSON objects from `overlay` onto `base`.
pub fn deep_merge_json(base: &mut Value, overlay: &Value) {
    match (base, overlay) {
        (Value::Object(base_map), Value::Object(overlay_map)) => {
            for (k, v) in overlay_map {
                match base_map.get_mut(k) {
                    Some(existing) if existing.is_object() && v.is_object() => {
                        deep_merge_json(existing, v);
                    }
                    _ => {
                        base_map.insert(k.clone(), v.clone());
                    }
                }
            }
        }
        (target, source) => {
            *target = source.clone();
        }
    }
}

/// Collects dot-separated leaf paths from a JSON object (e.g. "editor.fontSize").
pub fn collect_leaf_paths(value: &Value, prefix: &str, out: &mut Vec<String>) {
    let Value::Object(map) = value else {
        return;
    };

    for (key, val) in map {
        let path = if prefix.is_empty() {
            key.clone()
        } else {
            format!("{prefix}.{key}")
        };

        if let Value::Object(nested) = val {
            if nested.is_empty() {
                continue;
            }
            collect_leaf_paths(val, &path, out);
        } else {
            out.push(path);
        }
    }
}

/// Removes a nested key specified by dot-separated segments, pruning empty parent objects.
fn remove_json_key_path(root: &mut Value, segments: &[&str]) -> bool {
    let Some((first, rest)) = segments.split_first() else {
        return false;
    };
    let Value::Object(map) = root else {
        return false;
    };

    if rest.is_empty() {
        return map.remove(*first).is_some();
    }

    let removed = match map.get_mut(*first) {
        Some(child) => remove_json_key_path(child, rest),
        None => false,
    };

    if removed && matches!(map.get(*first), Some(Value::Object(m)) if m.is_empty()) {
        map.remove(*first);
    }

    removed
}

fn validate_editor_settings(editor: &EditorSettings) -> Result<(), String> {
    if !(8..=48).contains(&editor.font_size) {
        return Err("Размер шрифта (editor.fontSize) должен быть от 8 до 48".to_string());
    }
    if !(1.0..=2.5).contains(&editor.line_height) {
        return Err("Высота строки (editor.lineHeight) должна быть от 1.0 до 2.5".to_string());
    }
    if !(1..=8).contains(&editor.tab_size) {
        return Err("Размер табуляции (editor.tabSize) должен быть от 1 до 8".to_string());
    }
    Ok(())
}

fn validate_appearance_settings(appearance: &AppearanceSettings) -> Result<(), String> {
    if !VALID_THEME_IDS.contains(&appearance.theme_id.as_str()) {
        return Err(format!(
            "Неизвестная тема оформления: {}",
            appearance.theme_id
        ));
    }
    if !(0.85..=1.5).contains(&appearance.ui_scale) {
        return Err(
            "Масштаб интерфейса (appearance.uiScale) должен быть от 0.85 до 1.5".to_string(),
        );
    }
    if !(0.05..=0.50).contains(&appearance.wallpaper.dimming_opacity) {
        return Err(
            "Затемнение обоев (appearance.wallpaper.dimmingOpacity) должно быть от 0.05 до 0.50"
                .to_string(),
        );
    }
    if appearance.wallpaper.blur_radius_px > 20 {
        return Err(
            "Размытие обоев (appearance.wallpaper.blurRadiusPx) должно быть от 0 до 20".to_string(),
        );
    }
    Ok(())
}

fn validate_ai_settings(ai: &AiInferenceSettings) -> Result<(), String> {
    if ai.gpu_ngl_layers > 99 {
        return Err("Количество GPU слоёв (ai.gpuNglLayers) должно быть от 0 до 99".to_string());
    }
    if !(2048..=32768).contains(&ai.context_window_tokens) {
        return Err(
            "Окно контекста (ai.contextWindowTokens) должно быть от 2048 до 32768".to_string(),
        );
    }
    if !(1..=64).contains(&ai.cpu_threads) {
        return Err("Количество CPU потоков (ai.cpuThreads) должно быть от 1 до 64".to_string());
    }
    if !(0.0..=2.0).contains(&ai.temperature) {
        return Err("Температура (ai.temperature) должна быть от 0.0 до 2.0".to_string());
    }
    if !(0.0..=1.0).contains(&ai.top_p) {
        return Err("Параметр topP (ai.topP) должен быть от 0.0 до 1.0".to_string());
    }
    Ok(())
}

/// Validates domain invariants of a merged `AppConfigSchema`.
pub fn validate_config_values(config: &AppConfigSchema) -> Result<(), String> {
    validate_editor_settings(&config.editor)?;
    validate_appearance_settings(&config.appearance)?;
    validate_ai_settings(&config.ai)?;
    Ok(())
}

/// Merges DefaultConfig ⊕ UserGlobalSettings ⊕ WorkspaceSettings and computes overridden keys.
pub fn merge_settings_values(
    user_global: &Value,
    workspace: Option<&Value>,
) -> Result<(AppConfigSchema, Vec<String>), String> {
    let mut merged = serde_json::to_value(AppConfigSchema::default())
        .map_err(|e| format!("Failed to serialize default settings: {e}"))?;

    deep_merge_json(&mut merged, user_global);

    let mut overridden_keys = Vec::new();
    if let Some(ws) = workspace {
        deep_merge_json(&mut merged, ws);
        collect_leaf_paths(ws, "", &mut overridden_keys);
        overridden_keys.sort();
    }

    let effective: AppConfigSchema = serde_json::from_value(merged)
        .map_err(|e| format!("Некорректная структура конфигурации: {e}"))?;

    validate_config_values(&effective)?;
    Ok((effective, overridden_keys))
}

/// Convenience helper merging raw JSON strings for global and optional workspace scopes.
pub fn merge_settings(
    global_json: &str,
    workspace_json: Option<&str>,
) -> Result<AppConfigSchema, String> {
    let user_val: Value = serde_json::from_str(global_json)
        .map_err(|e| format!("Ошибка разбора глобальных настроек JSON: {e}"))?;

    let ws_val = match workspace_json {
        Some(raw) => Some(
            serde_json::from_str::<Value>(raw)
                .map_err(|e| format!("Ошибка разбора проектных настроек JSON: {e}"))?,
        ),
        None => None,
    };

    let (effective, _) = merge_settings_values(&user_val, ws_val.as_ref())?;
    Ok(effective)
}

/// Atomically replaces `to_path` with `from_path` using Win32 MoveFileExW on Windows.
fn replace_file_atomically(from_path: &Path, to_path: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{
            MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
        };

        let from_wide: Vec<u16> = from_path.as_os_str().encode_wide().chain(Some(0)).collect();
        let to_wide: Vec<u16> = to_path.as_os_str().encode_wide().chain(Some(0)).collect();

        let ok = unsafe {
            MoveFileExW(
                from_wide.as_ptr(),
                to_wide.as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        };

        if ok == 0 {
            let err = std::io::Error::last_os_error();
            let _ = std::fs::remove_file(from_path);
            return Err(format!("MoveFileExW failed: {err}"));
        }
        Ok(())
    }

    #[cfg(not(target_os = "windows"))]
    {
        std::fs::rename(from_path, to_path).map_err(|e| {
            let _ = std::fs::remove_file(from_path);
            format!("Atomic rename failed: {e}")
        })
    }
}

/// Atomically writes validated JSON content to `target_path` via a temp file + flush + MoveFileExW.
pub fn atomic_write_json(target_path: &Path, json_content: &str) -> Result<(), String> {
    let parsed: Value = serde_json::from_str(json_content)
        .map_err(|e| format!("Невалидный JSON перед записью: {e}"))?;

    if !parsed.is_object() {
        return Err("Корневой элемент settings.json должен быть JSON-объектом".to_string());
    }

    let formatted = serde_json::to_string_pretty(&parsed)
        .map_err(|e| format!("Не удалось отформатировать JSON: {e}"))?;

    let parent = target_path
        .parent()
        .ok_or_else(|| "Некорректный путь файла настроек".to_string())?;
    std::fs::create_dir_all(parent)
        .map_err(|e| format!("Не удалось создать каталог настроек: {e}"))?;

    let stem = target_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("settings.json");
    let temp_path = parent.join(format!(".{stem}.tmp.{}", Uuid::new_v4()));

    let write_res = (|| -> Result<(), std::io::Error> {
        let mut file = File::create(&temp_path)?;
        file.write_all(formatted.as_bytes())?;
        file.flush()?;
        file.sync_all()?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = std::fs::remove_file(&temp_path);
        return Err(format!("Ошибка записи временного файла настроек: {err}"));
    }

    replace_file_atomically(&temp_path, target_path)
}

/// Reads a JSON settings file, backing it up as `settings.corrupted.<ts>.json` if malformed.
pub fn read_json_with_recovery(path: &Path) -> Result<(Value, Option<String>), String> {
    if !path.exists() {
        return Ok((Value::Object(Map::new()), None));
    }

    let raw = std::fs::read_to_string(path)
        .map_err(|e| format!("Не удалось прочитать файл настроек: {e}"))?;

    match serde_json::from_str::<Value>(&raw) {
        Ok(val) if val.is_object() => Ok((val, None)),
        _ => {
            let parent = path
                .parent()
                .ok_or_else(|| "Некорректный путь поврежденного файла настроек".to_string())?;
            let ts = Utc::now().format("%Y%m%d%H%M%S%3f");
            let suffix = &Uuid::new_v4().simple().to_string()[..8];
            let backup_path = parent.join(format!("settings.corrupted.{ts}.{suffix}.json"));
            std::fs::rename(path, &backup_path).map_err(|e| {
                format!("Не удалось создать резервную копию поврежденных настроек: {e}")
            })?;
            atomic_write_json(path, "{}")?;
            Ok((
                Value::Object(Map::new()),
                Some(backup_path.to_string_lossy().to_string()),
            ))
        }
    }
}

fn mirror_global_settings_to_db(db: &DatabaseManager, json_str: &str) -> Result<(), String> {
    let conn = db.get_global_conn()?;
    let existing_id: Option<String> = conn
        .query_row(
            "SELECT id FROM app_settings WHERE user_id = ?1 AND setting_key = ?2 LIMIT 1",
            params![SETTINGS_USER_ID, SETTINGS_DB_KEY],
            |row| row.get(0),
        )
        .ok();

    match existing_id {
        Some(id) => {
            conn.execute(
                "UPDATE app_settings SET setting_value = ?1, updated_at = datetime('now') WHERE id = ?2",
                params![json_str, id],
            )
            .map_err(|e| format!("Failed updating app_settings: {e}"))?;
        }
        None => {
            let id = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO app_settings (id, user_id, setting_key, setting_value) VALUES (?1, ?2, ?3, ?4)",
                params![id, SETTINGS_USER_ID, SETTINGS_DB_KEY, json_str],
            )
            .map_err(|e| format!("Failed inserting app_settings: {e}"))?;
        }
    }
    Ok(())
}

fn mirror_workspace_settings_to_db(
    db: &DatabaseManager,
    workspace_dir: &Path,
    json_str: &str,
) -> Result<(), String> {
    let should_mirror = db
        .active_project_dir()
        .map(|active| active == workspace_dir)
        .unwrap_or(false);

    if !should_mirror {
        return Ok(());
    }

    let Ok(conn) = db.get_project_conn() else {
        return Ok(());
    };

    let existing_id: Option<String> = conn
        .query_row(
            "SELECT id FROM workspace_settings WHERE setting_key = ?1 LIMIT 1",
            params![SETTINGS_DB_KEY],
            |row| row.get(0),
        )
        .ok();

    match existing_id {
        Some(id) => {
            conn.execute(
                "UPDATE workspace_settings SET setting_value = ?1, updated_at = datetime('now') WHERE id = ?2",
                params![json_str, id],
            )
            .map_err(|e| format!("Failed updating workspace_settings: {e}"))?;
        }
        None => {
            let id = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO workspace_settings (id, setting_key, setting_value) VALUES (?1, ?2, ?3)",
                params![id, SETTINGS_DB_KEY, json_str],
            )
            .map_err(|e| format!("Failed inserting workspace_settings: {e}"))?;
        }
    }
    Ok(())
}

/// Loads effective cascaded settings from disk (with corruption recovery).
pub fn get_effective_settings(
    db: &DatabaseManager,
    workspace_path: Option<&Path>,
) -> Result<EffectiveSettingsPayload, String> {
    let validated_ws = workspace_path.map(validate_workspace_dir).transpose()?;
    let global_path = global_settings_path(db.app_data_dir());
    let (user_global, global_backup) = read_json_with_recovery(&global_path)?;

    let (workspace, ws_backup) = match validated_ws.as_deref() {
        Some(ws_dir) => {
            let ws_path = workspace_settings_path(ws_dir);
            let (ws_val, backup) = read_json_with_recovery(&ws_path)?;
            (Some(ws_val), backup)
        }
        None => (None, None),
    };

    let corrupted_backup_path = ws_backup.or(global_backup);
    let recovered_from_corruption = corrupted_backup_path.is_some();

    let (effective, overridden_keys) = merge_settings_values(&user_global, workspace.as_ref())?;

    Ok(EffectiveSettingsPayload {
        effective,
        user_global,
        workspace,
        overridden_keys,
        recovered_from_corruption,
        corrupted_backup_path,
    })
}

/// Validates and atomically persists settings for either `"user"` or `"workspace"` scope.
pub fn save_scoped_settings(
    db: &DatabaseManager,
    scope: &str,
    settings_json: &str,
    workspace_path: Option<&Path>,
) -> Result<EffectiveSettingsPayload, String> {
    let validated_ws = workspace_path.map(validate_workspace_dir).transpose()?;
    let parsed: Value = serde_json::from_str(settings_json)
        .map_err(|e| format!("Синтаксическая ошибка JSON: {e}"))?;

    if !parsed.is_object() {
        return Err("Настройки должны быть JSON-объектом".to_string());
    }

    match scope {
        "user" => {
            // Validate user scope standalone first so workspace overrides cannot mask invalid global values
            merge_settings_values(&parsed, None)?;
            if let Some(ws) = validated_ws.as_deref() {
                let (ws_val, _) = read_json_with_recovery(&workspace_settings_path(ws))?;
                merge_settings_values(&parsed, Some(&ws_val))?;
            }
            atomic_write_json(&global_settings_path(db.app_data_dir()), settings_json)?;
            mirror_global_settings_to_db(db, settings_json)?;
        }
        "workspace" => {
            let ws_dir = validated_ws.as_deref().ok_or_else(|| {
                "Путь рабочей области обязателен для scope='workspace'".to_string()
            })?;
            let (user_val, _) = read_json_with_recovery(&global_settings_path(db.app_data_dir()))?;
            merge_settings_values(&user_val, Some(&parsed))?;
            atomic_write_json(&workspace_settings_path(ws_dir), settings_json)?;
            mirror_workspace_settings_to_db(db, ws_dir, settings_json)?;
        }
        other => {
            return Err(format!(
                "Неподдерживаемая область настроек '{other}'. Ожидается 'user' или 'workspace'"
            ));
        }
    }

    get_effective_settings(db, validated_ws.as_deref())
}

/// Resets a single dot-path key in the workspace settings file and mirrors to SQLite.
pub fn reset_workspace_key(
    db: &DatabaseManager,
    key_path: &str,
    workspace_path: &Path,
) -> Result<EffectiveSettingsPayload, String> {
    let ws_dir = validate_workspace_dir(workspace_path)?;
    let segments: Vec<&str> = key_path
        .split('.')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();

    if segments.is_empty() {
        return Err("Путь ключа настройки не может быть пустым".to_string());
    }

    let ws_file = workspace_settings_path(&ws_dir);
    let (mut ws_val, _) = read_json_with_recovery(&ws_file)?;

    remove_json_key_path(&mut ws_val, &segments);

    let updated_json = serde_json::to_string_pretty(&ws_val)
        .map_err(|e| format!("Failed to serialize updated workspace settings: {e}"))?;

    atomic_write_json(&ws_file, &updated_json)?;
    mirror_workspace_settings_to_db(db, &ws_dir, &updated_json)?;

    get_effective_settings(db, Some(&ws_dir))
}

/// Generates JSON Schema string for Monaco JSON Editor validation.
pub fn generate_settings_json_schema() -> Result<String, String> {
    let schema = schemars::schema_for!(AppConfigSchema);
    serde_json::to_string_pretty(&schema)
        .map_err(|e| format!("Failed to serialize settings JSON schema: {e}"))
}

/// Built-in LocalGhost IDE keybindings (including contextual Ctrl+Alt+Z for workspace and plugins).
pub fn default_keybindings() -> Vec<KeybindingEntry> {
    let defs: &[(&str, &str, Option<&str>)] = &[
        ("settings.open", "Ctrl+,", None),
        ("quickOpen.open", "Ctrl+P", None),
        ("palette.open", "Ctrl+Shift+P", None),
        ("inlineAgent.invoke", "Ctrl+K", Some("editorTextFocus")),
        ("file.save", "Ctrl+S", None),
        ("editor.undo", "Ctrl+Z", Some("editorTextFocus")),
        (
            "checkpoint.rollbackInstant",
            "Ctrl+Alt+Z",
            Some("workspace"),
        ),
        ("plugins.rollbackLastAction", "Ctrl+Alt+Z", Some("plugins")),
        ("terminal.toggle", "Ctrl+`", None),
        ("debug.startOrContinue", "F5", None),
        ("debug.toggleBreakpoint", "F9", Some("editorTextFocus")),
    ];

    defs.iter()
        .map(|(cmd, key, when)| KeybindingEntry {
            command_id: (*cmd).to_string(),
            key: (*key).to_string(),
            when: when.map(str::to_string),
            is_user_defined: false,
        })
        .collect()
}

/// Returns merged default + user-defined keybindings from `custom_keybindings` table.
pub fn get_keybindings(db: &DatabaseManager) -> Result<Vec<KeybindingEntry>, String> {
    let conn = db.get_global_conn()?;
    let mut stmt = conn
        .prepare(
            "SELECT command_id, key_sequence, when_clause FROM custom_keybindings WHERE user_id = ?1 AND is_active = 1",
        )
        .map_err(|e| format!("Failed to query custom_keybindings: {e}"))?;

    let rows = stmt
        .query_map(params![SETTINGS_USER_ID], |row| {
            Ok(KeybindingEntry {
                command_id: row.get(0)?,
                key: row.get(1)?,
                when: row.get(2)?,
                is_user_defined: true,
            })
        })
        .map_err(|e| format!("Failed to map custom_keybindings rows: {e}"))?;

    let mut overrides: BTreeMap<String, KeybindingEntry> = BTreeMap::new();
    for entry in rows.flatten() {
        overrides.insert(entry.command_id.clone(), entry);
    }

    let mut merged = Vec::new();
    for def in default_keybindings() {
        if let Some(custom) = overrides.remove(&def.command_id) {
            merged.push(custom);
        } else {
            merged.push(def);
        }
    }
    merged.extend(overrides.into_values());
    Ok(merged)
}

/// Saves or updates a user keybinding in `custom_keybindings` and returns detected conflicts.
pub fn save_keybinding(
    db: &DatabaseManager,
    entry: &KeybindingEntry,
) -> Result<Vec<KeybindingConflict>, String> {
    if entry.command_id.trim().is_empty() || entry.key.trim().is_empty() {
        return Err("commandId и key обязательны для сохранения горячей клавиши".to_string());
    }

    let conn = db.get_global_conn()?;
    let existing_id: Option<String> = conn
        .query_row(
            "SELECT id FROM custom_keybindings WHERE user_id = ?1 AND command_id = ?2 LIMIT 1",
            params![SETTINGS_USER_ID, entry.command_id],
            |row| row.get(0),
        )
        .ok();

    match existing_id {
        Some(id) => {
            conn.execute(
                "UPDATE custom_keybindings SET key_sequence = ?1, when_clause = ?2, is_active = 1, updated_at = datetime('now') WHERE id = ?3",
                params![entry.key.trim(), entry.when, id],
            )
            .map_err(|e| format!("Failed updating custom_keybindings: {e}"))?;
        }
        None => {
            let id = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO custom_keybindings (id, user_id, command_id, key_sequence, when_clause, is_active) VALUES (?1, ?2, ?3, ?4, ?5, 1)",
                params![id, SETTINGS_USER_ID, entry.command_id.trim(), entry.key.trim(), entry.when],
            )
            .map_err(|e| format!("Failed inserting custom_keybindings: {e}"))?;
        }
    }

    let all = get_keybindings(db)?;
    Ok(detect_conflicts(&all))
}

fn contexts_overlap(a: &Option<String>, b: &Option<String>) -> bool {
    match (a.as_deref().map(str::trim), b.as_deref().map(str::trim)) {
        (None, _) | (_, None) => true,
        (Some(""), _) | (_, Some("")) => true,
        (Some(lhs), Some(rhs)) => lhs.eq_ignore_ascii_case(rhs),
    }
}

/// Detects conflicting keybindings considering `when` contexts.
/// Distinct non-empty contexts (e.g. `workspace` vs `plugins` on `Ctrl+Alt+Z`) do NOT conflict.
pub fn detect_conflicts(bindings: &[KeybindingEntry]) -> Vec<KeybindingConflict> {
    let mut grouped: BTreeMap<String, Vec<&KeybindingEntry>> = BTreeMap::new();
    for entry in bindings {
        let normalized = entry.key.trim().to_lowercase();
        if !normalized.is_empty() {
            grouped.entry(normalized).or_default().push(entry);
        }
    }

    let mut conflicts = Vec::new();
    for entries in grouped.into_values() {
        if entries.len() < 2 {
            continue;
        }
        let conflicting: Vec<&KeybindingEntry> = entries
            .iter()
            .copied()
            .filter(|entry| {
                entries.iter().any(|other| {
                    entry.command_id != other.command_id
                        && contexts_overlap(&entry.when, &other.when)
                })
            })
            .collect();

        if conflicting.len() >= 2 {
            conflicts.push(KeybindingConflict {
                key: conflicting[0].key.clone(),
                commands: conflicting.iter().map(|e| e.command_id.clone()).collect(),
                when_contexts: conflicting.iter().map(|e| e.when.clone()).collect(),
            });
        }
    }
    conflicts
}

#[cfg(target_os = "windows")]
fn collect_windows_monospace_fonts(target: &mut BTreeSet<String>) {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    let subkey = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts";
    for root in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
        let Ok(key) = RegKey::predef(root).open_subkey(subkey) else {
            continue;
        };
        for item in key.enum_values().flatten() {
            let clean_name = item.0.split('(').next().unwrap_or("").trim().to_string();
            let lower = clean_name.to_lowercase();
            if !clean_name.is_empty() && MONOSPACE_HINTS.iter().any(|h| lower.contains(h)) {
                target.insert(clean_name);
            }
        }
    }
}

/// Returns system monospace fonts (Windows Registry + guaranteed offline fallback list).
pub fn get_system_monospace_fonts() -> Vec<String> {
    let mut fonts: BTreeSet<String> = FALLBACK_MONOSPACE_FONTS
        .iter()
        .map(|s| (*s).to_string())
        .collect();

    #[cfg(target_os = "windows")]
    collect_windows_monospace_fonts(&mut fonts);

    fonts.into_iter().collect()
}
