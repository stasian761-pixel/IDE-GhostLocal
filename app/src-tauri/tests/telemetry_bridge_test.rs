use localghost_core::commands::snapshot_rollback::{
    create_checkpoint_impl, CreateCheckpointPayload,
};
use localghost_core::commands::telemetry_bridge::{
    export_git_commit_impl, generate_unified_patch_impl, get_telemetry_impl, save_error_rule_impl,
    CreateRuleFromErrorPayload, ExportGitCommitPayload,
};
use localghost_core::storage::DatabaseManager;
use tempfile::tempdir;

#[test]
fn test_telemetry_get_current_dto() {
    let telemetry = get_telemetry_impl(None);

    assert_eq!(telemetry.vram_total_mb, 8192);
    assert_eq!(telemetry.vram_warning_threshold_mb, 7000);
    assert!(telemetry.vram_used_mb <= telemetry.vram_total_mb);
    assert!(telemetry.ram_total_mb > 0);
    assert!(
        telemetry.air_gapped_shield_ok,
        "Air-Gapped Shield must always be active"
    );
    assert_eq!(telemetry.git_branch, None);
    assert_eq!(telemetry.git_dirty_count, 0);
}

#[test]
fn test_save_error_rule_in_learned_rules() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let app_dir = tmp.path().join("app_state");
    let proj_dir = tmp.path().join("my_proj");
    std::fs::create_dir_all(&proj_dir).unwrap();

    let db = DatabaseManager::init(app_dir).expect("Init db");
    db.attach_project(&proj_dir).expect("Attach project");

    let payload = CreateRuleFromErrorPayload {
        checkpoint_id: Some("chk-123".to_string()),
        rule_title: "Строгая типизация без any".to_string(),
        rule_category: "antipattern-rollback".to_string(),
        instruction: "Запрещено использовать тип any в TypeScript коде".to_string(),
        examples_bad: Some("const x: any = 1;".to_string()),
        examples_good: Some("const x: number = 1;".to_string()),
    };

    let rule_id = save_error_rule_impl(&db, payload).expect("Save error rule");
    assert!(!rule_id.is_empty());

    // Verify retrieval via get_learned_rules_impl
    use localghost_core::commands::telemetry_bridge::get_learned_rules_impl;
    let rules = get_learned_rules_impl(&db).expect("Get learned rules");
    assert!(!rules.is_empty());
    let found = rules
        .iter()
        .find(|r| r.id == rule_id)
        .expect("Found saved rule");
    assert_eq!(found.rule_category, "antipattern-rollback");
    assert_eq!(
        found.rule_text,
        "Запрещено использовать тип any в TypeScript коде"
    );
    assert_eq!(found.trigger_pattern, "Строгая типизация без any");
    assert!(found.is_active);

    // Verify row in learned_rules
    let conn = db.get_project_conn().unwrap();
    let (cat, text, pat, active): (String, String, String, i64) = conn
        .query_row(
            "SELECT rule_category, rule_text, trigger_pattern, is_active FROM learned_rules WHERE id = ?1",
            [&rule_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .expect("Query rule");

    assert_eq!(cat, "antipattern-rollback");
    assert_eq!(text, "Запрещено использовать тип any в TypeScript коде");
    assert_eq!(pat, "Строгая типизация без any");
    assert_eq!(active, 1);

    // Empty instruction must fail
    let empty_payload = CreateRuleFromErrorPayload {
        checkpoint_id: None,
        rule_title: "Empty".to_string(),
        rule_category: "test".to_string(),
        instruction: "   ".to_string(),
        examples_bad: None,
        examples_good: None,
    };
    let err = save_error_rule_impl(&db, empty_payload);
    assert!(err.is_err());
}

#[test]
fn test_generate_unified_patch_from_checkpoint() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let app_dir = tmp.path().join("app_state");
    let proj_dir = tmp.path().join("my_proj");
    std::fs::create_dir_all(&proj_dir).unwrap();

    let file_path = proj_dir.join("main.ts");
    std::fs::write(&file_path, "console.log('original v1');\n").unwrap();

    let db = DatabaseManager::init(app_dir).expect("Init db");
    db.attach_project(&proj_dir).expect("Attach project");

    // 1. Create checkpoint of main.ts
    let chk = create_checkpoint_impl(
        &db,
        CreateCheckpointPayload {
            message: "Initial snapshot".to_string(),
            trigger_type: "manual".to_string(),
            files: vec!["main.ts".to_string()],
        },
    )
    .expect("Create checkpoint");

    // 2. Modify file on disk to simulate changes after snapshot
    std::fs::write(&file_path, "console.log('modified v2');\n").unwrap();

    // 3. Generate unified patch
    let patch = generate_unified_patch_impl(&db, &chk.id).expect("Generate patch");
    assert!(patch.contains("--- a/main.ts"));
    assert!(patch.contains("+++ b/main.ts"));
    assert!(patch.contains("-console.log('modified v2');"));
    assert!(patch.contains("+console.log('original v1');"));
}

#[test]
fn test_export_git_commit_and_hash_update() {
    let tmp = tempdir().expect("Failed to create tempdir");
    let app_dir = tmp.path().join("app_state");
    let proj_dir = tmp.path().join("my_proj");
    std::fs::create_dir_all(&proj_dir).unwrap();

    let file_path = proj_dir.join("app.ts");
    std::fs::write(&file_path, "export const app = true;\n").unwrap();

    let db = DatabaseManager::init(app_dir).expect("Init db");
    db.attach_project(&proj_dir).expect("Attach project");

    let chk = create_checkpoint_impl(
        &db,
        CreateCheckpointPayload {
            message: "Feature ready".to_string(),
            trigger_type: "ai_step".to_string(),
            files: vec!["app.ts".to_string()],
        },
    )
    .expect("Create checkpoint");

    let commit_payload = ExportGitCommitPayload {
        checkpoint_id: chk.id.clone(),
        commit_message: "feat: release checkpoint snapshot".to_string(),
        author_name: Some("LocalGhost Dev".to_string()),
        author_email: Some("dev@localghost.internal".to_string()),
    };

    let commit_hash = export_git_commit_impl(&db, commit_payload).expect("Export git commit");
    assert!(!commit_hash.is_empty());

    // Verify checkpoints table was updated with commit hash
    let conn = db.get_project_conn().unwrap();
    let saved_hash: Option<String> = conn
        .query_row(
            "SELECT git_commit_hash FROM checkpoints WHERE id = ?1",
            [&chk.id],
            |row| row.get(0),
        )
        .expect("Query checkpoint");

    assert_eq!(saved_hash, Some(commit_hash));
}
