use rusqlite::Connection;
use serde_json::Value;

use crate::settings::{
    atomic_write_json, default_keybindings, detect_conflicts, generate_settings_json_schema,
    get_effective_settings, get_keybindings, get_system_monospace_fonts, merge_settings,
    reset_workspace_key, save_keybinding, save_scoped_settings, KeybindingEntry,
};
use crate::storage::migrations::apply_global_migrations;
use crate::storage::DatabaseManager;

#[test]
fn test_cascade_merging_workspace_overrides_global_and_tracks_keys() {
    let app_dir = tempfile::tempdir().unwrap();
    let ws_dir = tempfile::tempdir().unwrap();
    let db = DatabaseManager::init(app_dir.path().to_path_buf()).unwrap();
    db.attach_project(ws_dir.path()).unwrap();

    save_scoped_settings(
        &db,
        "user",
        r#"{"editor":{"fontSize":14,"tabSize":4},"appearance":{"themeId":"deep-graphite"}}"#,
        Some(ws_dir.path()),
    )
    .unwrap();

    let payload = save_scoped_settings(
        &db,
        "workspace",
        r#"{"editor":{"fontSize":18},"appearance":{"wallpaper":{"enabled":true,"dimmingOpacity":0.30}}}"#,
        Some(ws_dir.path()),
    )
    .unwrap();

    assert_eq!(payload.effective.editor.font_size, 18);
    assert_eq!(payload.effective.editor.tab_size, 4);
    assert_eq!(payload.effective.appearance.theme_id, "deep-graphite");
    assert!(payload.effective.appearance.wallpaper.enabled);
    assert!((payload.effective.appearance.wallpaper.dimming_opacity - 0.30).abs() < 0.001);
    assert_eq!(
        payload.overridden_keys,
        vec![
            "appearance.wallpaper.dimmingOpacity".to_string(),
            "appearance.wallpaper.enabled".to_string(),
            "editor.fontSize".to_string(),
        ]
    );
    assert!(!payload.recovered_from_corruption);
    assert!(payload.corrupted_backup_path.is_none());
}

#[test]
fn test_merge_settings_helper_respects_defaults() {
    let global_json = r#"{"editor":{"fontSize":15,"tabSize":4}}"#;
    let ws_json = r#"{"editor":{"fontSize":20}}"#;
    let effective = merge_settings(global_json, Some(ws_json)).unwrap();

    assert_eq!(effective.editor.font_size, 20);
    assert_eq!(effective.editor.tab_size, 4);
    assert_eq!(effective.ai.gpu_ngl_layers, 28);
    assert_eq!(effective.ai.cpu_threads, 10);
}

#[test]
fn test_reset_workspace_key_restores_global_value_without_touching_global() {
    let app_dir = tempfile::tempdir().unwrap();
    let ws_dir = tempfile::tempdir().unwrap();
    let db = DatabaseManager::init(app_dir.path().to_path_buf()).unwrap();
    db.attach_project(ws_dir.path()).unwrap();

    save_scoped_settings(
        &db,
        "user",
        r#"{"editor":{"fontSize":15}}"#,
        Some(ws_dir.path()),
    )
    .unwrap();
    save_scoped_settings(
        &db,
        "workspace",
        r#"{"editor":{"fontSize":22,"tabSize":4}}"#,
        Some(ws_dir.path()),
    )
    .unwrap();

    let after_reset = reset_workspace_key(&db, "editor.fontSize", ws_dir.path()).unwrap();
    assert_eq!(after_reset.effective.editor.font_size, 15);
    assert_eq!(after_reset.effective.editor.tab_size, 4);
    assert_eq!(
        after_reset.overridden_keys,
        vec!["editor.tabSize".to_string()]
    );

    // Resetting the last key under "editor" should leave overridden_keys empty
    let after_second = reset_workspace_key(&db, "editor.tabSize", ws_dir.path()).unwrap();
    assert!(after_second.overridden_keys.is_empty());
    assert_eq!(after_second.effective.editor.font_size, 15);
}

#[test]
fn test_atomic_file_write_creates_valid_file_and_replaces() {
    let temp_dir = tempfile::tempdir().unwrap();
    let target_file = temp_dir.path().join("settings.json");

    atomic_write_json(
        &target_file,
        r#"{"appearance":{"themeId":"deep-graphite"}}"#,
    )
    .unwrap();
    assert!(target_file.exists());
    let first = std::fs::read_to_string(&target_file).unwrap();
    assert!(first.contains("deep-graphite"));

    atomic_write_json(
        &target_file,
        r#"{"appearance":{"themeId":"beige-gold-warm"}}"#,
    )
    .unwrap();
    let second = std::fs::read_to_string(&target_file).unwrap();
    assert!(second.contains("beige-gold-warm"));
    assert!(!second.contains("deep-graphite"));

    // Invalid JSON must be rejected and preserve previous file
    let err = atomic_write_json(&target_file, "{broken json");
    assert!(err.is_err());
    let preserved = std::fs::read_to_string(&target_file).unwrap();
    assert!(preserved.contains("beige-gold-warm"));
}

#[test]
fn test_corrupted_json_recovery_backs_up_file_and_returns_defaults() {
    let app_dir = tempfile::tempdir().unwrap();
    let ws_dir = tempfile::tempdir().unwrap();
    let db = DatabaseManager::init(app_dir.path().to_path_buf()).unwrap();

    let localghost_dir = ws_dir.path().join(".localghost");
    std::fs::create_dir_all(&localghost_dir).unwrap();
    let ws_file = localghost_dir.join("settings.json");
    std::fs::write(&ws_file, "{broken json content").unwrap();

    let payload = get_effective_settings(&db, Some(ws_dir.path())).unwrap();
    assert!(payload.recovered_from_corruption);
    let backup = payload.corrupted_backup_path.unwrap();
    assert!(backup.contains("settings.corrupted."));
    assert!(std::path::Path::new(&backup).exists());
    assert_eq!(payload.effective.editor.font_size, 14);

    // Subsequent read should succeed cleanly without recovery flag
    let next = get_effective_settings(&db, Some(ws_dir.path())).unwrap();
    assert!(!next.recovered_from_corruption);
}

#[test]
fn test_generate_valid_json_schema_with_constraints() {
    let schema_str = generate_settings_json_schema().unwrap();
    let schema: Value = serde_json::from_str(&schema_str).unwrap();

    assert!(schema.get("properties").is_some());
    let props = schema.get("properties").unwrap();
    assert!(props.get("editor").is_some());
    assert!(props.get("appearance").is_some());
    assert!(props.get("ai").is_some());

    let defs = schema.get("definitions").unwrap();
    let editor_props = defs
        .get("EditorSettings")
        .unwrap()
        .get("properties")
        .unwrap();
    let font_size = editor_props.get("fontSize").unwrap();
    assert_eq!(font_size.get("minimum").unwrap().as_f64(), Some(8.0));
    assert_eq!(font_size.get("maximum").unwrap().as_f64(), Some(48.0));
}

#[test]
fn test_keybinding_conflict_detection_respects_when_contexts() {
    // Built-in defaults (including contextual Ctrl+Alt+Z for workspace and plugins) have 0 conflicts
    let defaults = default_keybindings();
    assert!(detect_conflicts(&defaults).is_empty());

    // Two commands on the same key with overlapping (None) context -> conflict
    let conflicting = vec![
        KeybindingEntry {
            command_id: "editor.undo".into(),
            key: "Ctrl+Z".into(),
            when: None,
            is_user_defined: false,
        },
        KeybindingEntry {
            command_id: "agent.customUndo".into(),
            key: "ctrl+z".into(),
            when: None,
            is_user_defined: true,
        },
    ];
    let conflicts = detect_conflicts(&conflicting);
    assert_eq!(conflicts.len(), 1);
    assert_eq!(conflicts[0].commands.len(), 2);

    // Global (None) overlaps with specific ("workspace") -> conflict
    let global_vs_scoped = vec![
        KeybindingEntry {
            command_id: "checkpoint.rollbackInstant".into(),
            key: "Ctrl+Alt+Z".into(),
            when: Some("workspace".into()),
            is_user_defined: false,
        },
        KeybindingEntry {
            command_id: "custom.globalAction".into(),
            key: "Ctrl+Alt+Z".into(),
            when: None,
            is_user_defined: true,
        },
    ];
    assert_eq!(detect_conflicts(&global_vs_scoped).len(), 1);
}

#[test]
fn test_save_and_load_keybindings_persists_when_clause_in_sqlite() {
    let app_dir = tempfile::tempdir().unwrap();
    let db = DatabaseManager::init(app_dir.path().to_path_buf()).unwrap();

    let custom = KeybindingEntry {
        command_id: "custom.formatDocument".into(),
        key: "Ctrl+Shift+F".into(),
        when: Some("editorTextFocus".into()),
        is_user_defined: true,
    };
    let conflicts = save_keybinding(&db, &custom).unwrap();
    assert!(conflicts.is_empty());

    let loaded = get_keybindings(&db).unwrap();
    let found = loaded
        .iter()
        .find(|e| e.command_id == "custom.formatDocument")
        .unwrap();
    assert_eq!(found.key, "Ctrl+Shift+F");
    assert_eq!(found.when.as_deref(), Some("editorTextFocus"));
    assert!(found.is_user_defined);
}

#[test]
fn test_validation_accepts_all_five_themes_and_rejects_invalid() {
    for theme in [
        "dark-default",
        "deep-graphite",
        "light-paper",
        "beige-gold-warm",
        "custom",
    ] {
        let json = format!(r#"{{"appearance":{{"themeId":"{theme}"}}}}"#);
        let cfg = merge_settings(&json, None).unwrap();
        assert_eq!(cfg.appearance.theme_id, theme);
    }

    assert!(merge_settings(r#"{"appearance":{"themeId":"neon-invalid"}}"#, None).is_err());
    assert!(merge_settings(r#"{"editor":{"fontSize":4}}"#, None).is_err());
}

#[test]
fn test_sqlite_mirroring_on_save_scoped_settings() {
    let app_dir = tempfile::tempdir().unwrap();
    let ws_dir = tempfile::tempdir().unwrap();
    let db = DatabaseManager::init(app_dir.path().to_path_buf()).unwrap();
    db.attach_project(ws_dir.path()).unwrap();

    save_scoped_settings(
        &db,
        "user",
        r#"{"appearance":{"themeId":"light-paper"}}"#,
        Some(ws_dir.path()),
    )
    .unwrap();
    save_scoped_settings(
        &db,
        "workspace",
        r#"{"editor":{"tabSize":4}}"#,
        Some(ws_dir.path()),
    )
    .unwrap();

    let global_val: String = db
        .get_global_conn()
        .unwrap()
        .query_row(
            "SELECT setting_value FROM app_settings WHERE setting_key = 'settings_json'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert!(global_val.contains("light-paper"));

    let ws_val: String = db
        .get_project_conn()
        .unwrap()
        .query_row(
            "SELECT setting_value FROM workspace_settings WHERE setting_key = 'settings_json'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert!(ws_val.contains("tabSize"));
}

#[test]
fn test_global_migration_v2_is_idempotent_in_memory() {
    let mut conn = Connection::open_in_memory().unwrap();
    apply_global_migrations(&mut conn).unwrap();
    // Re-running must be completely idempotent
    apply_global_migrations(&mut conn).unwrap();

    let max_version: i64 = conn
        .query_row("SELECT MAX(version) FROM schema_migrations", [], |r| {
            r.get(0)
        })
        .unwrap();
    let has_v2: i64 = conn
        .query_row(
            "SELECT COUNT(1) FROM schema_migrations WHERE version = 2",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(has_v2, 1);
    assert!(max_version >= 2);

    // Verify new tables exist
    for table in ["network_audit_log", "app_credentials"] {
        let count: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                [table],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1, "Table {table} must exist after v2 migration");
    }

    // Verify new columns in custom_keybindings and model_registry
    conn.execute(
        "INSERT INTO custom_keybindings (id, user_id, command_id, key_sequence, when_clause) VALUES ('k1', 'u1', 'cmd', 'Ctrl+Alt+Z', 'workspace')",
        [],
    )
    .unwrap();

    conn.execute(
        "INSERT INTO model_registry (id, model_name, gguf_path, parameter_size, quantization, context_length, n_gpu_layers, file_size_bytes, architecture, block_count, sha256, vram_usage_mb)
         VALUES ('m1', 'Qwen', '/m.gguf', '7B', 'Q4_K_M', 16384, 28, 4500000000, 'qwen2', 28, 'abc123', 4800)",
        [],
    )
    .unwrap();
}

#[test]
fn test_get_system_monospace_fonts_returns_fallback_list() {
    let fonts = get_system_monospace_fonts();
    assert!(!fonts.is_empty());
    assert!(fonts.iter().any(|f| f == "JetBrains Mono"));
    assert!(fonts.iter().any(|f| f == "Consolas"));
}

#[test]
fn test_workspace_path_traversal_and_invalid_paths_rejected() {
    let app_dir = tempfile::tempdir().unwrap();
    let ws_dir = tempfile::tempdir().unwrap();
    let db = DatabaseManager::init(app_dir.path().to_path_buf()).unwrap();

    let empty_path = std::path::Path::new("");
    let relative_path = std::path::Path::new("relative/project");
    let traversal_path = ws_dir.path().join("..").join("escape");
    let missing_path = ws_dir.path().join("does_not_exist_dir");

    for bad_path in [
        empty_path,
        relative_path,
        traversal_path.as_path(),
        missing_path.as_path(),
    ] {
        assert!(get_effective_settings(&db, Some(bad_path)).is_err());
        assert!(save_scoped_settings(&db, "workspace", "{}", Some(bad_path)).is_err());
        assert!(reset_workspace_key(&db, "editor.fontSize", bad_path).is_err());
    }
}

#[test]
fn test_runtime_validation_rejects_invalid_ai_and_tab_size_settings() {
    let invalid_cases = [
        r#"{"editor":{"tabSize":0}}"#,
        r#"{"editor":{"tabSize":9}}"#,
        r#"{"ai":{"gpuNglLayers":100}}"#,
        r#"{"ai":{"contextWindowTokens":512}}"#,
        r#"{"ai":{"contextWindowTokens":65536}}"#,
        r#"{"ai":{"cpuThreads":0}}"#,
        r#"{"ai":{"cpuThreads":128}}"#,
        r#"{"ai":{"temperature":-0.1}}"#,
        r#"{"ai":{"temperature":2.5}}"#,
        r#"{"ai":{"topP":-0.1}}"#,
        r#"{"ai":{"topP":1.5}}"#,
    ];

    for payload in invalid_cases {
        assert!(
            merge_settings(payload, None).is_err(),
            "Payload must be rejected by runtime validation: {payload}"
        );
    }
}

#[test]
fn test_save_user_scope_rejects_invalid_value_even_when_workspace_overrides_it() {
    let app_dir = tempfile::tempdir().unwrap();
    let ws_dir = tempfile::tempdir().unwrap();
    let db = DatabaseManager::init(app_dir.path().to_path_buf()).unwrap();

    // Workspace sets a valid fontSize = 16
    save_scoped_settings(
        &db,
        "workspace",
        r#"{"editor":{"fontSize":16}}"#,
        Some(ws_dir.path()),
    )
    .unwrap();

    // Saving invalid fontSize = 4 in user scope must still fail despite valid workspace override
    let res = save_scoped_settings(
        &db,
        "user",
        r#"{"editor":{"fontSize":4}}"#,
        Some(ws_dir.path()),
    );
    assert!(res.is_err());
}

#[test]
fn test_detect_conflicts_excludes_non_overlapping_when_context() {
    let entries = vec![
        KeybindingEntry {
            command_id: "checkpoint.rollbackInstant".into(),
            key: "Ctrl+Alt+Z".into(),
            when: Some("workspace".into()),
            is_user_defined: false,
        },
        KeybindingEntry {
            command_id: "custom.workspaceAction".into(),
            key: "Ctrl+Alt+Z".into(),
            when: Some("workspace".into()),
            is_user_defined: true,
        },
        KeybindingEntry {
            command_id: "plugins.rollbackLastAction".into(),
            key: "Ctrl+Alt+Z".into(),
            when: Some("plugins".into()),
            is_user_defined: false,
        },
    ];

    let conflicts = detect_conflicts(&entries);
    assert_eq!(conflicts.len(), 1);
    assert_eq!(conflicts[0].commands.len(), 2);
    assert!(conflicts[0]
        .commands
        .contains(&"checkpoint.rollbackInstant".to_string()));
    assert!(conflicts[0]
        .commands
        .contains(&"custom.workspaceAction".to_string()));
    assert!(!conflicts[0]
        .commands
        .contains(&"plugins.rollbackLastAction".to_string()));
}

#[test]
fn test_corrupted_json_recovery_generates_unique_backups_within_same_second() {
    let app_dir = tempfile::tempdir().unwrap();
    let ws_dir = tempfile::tempdir().unwrap();
    let db = DatabaseManager::init(app_dir.path().to_path_buf()).unwrap();

    let localghost_dir = ws_dir.path().join(".localghost");
    std::fs::create_dir_all(&localghost_dir).unwrap();
    let ws_file = localghost_dir.join("settings.json");

    std::fs::write(&ws_file, "{broken 1").unwrap();
    let first = get_effective_settings(&db, Some(ws_dir.path())).unwrap();
    let backup1 = first.corrupted_backup_path.unwrap();

    std::fs::write(&ws_file, "{broken 2").unwrap();
    let second = get_effective_settings(&db, Some(ws_dir.path())).unwrap();
    let backup2 = second.corrupted_backup_path.unwrap();

    assert_ne!(backup1, backup2);
    assert!(std::path::Path::new(&backup1).exists());
    assert!(std::path::Path::new(&backup2).exists());
}
