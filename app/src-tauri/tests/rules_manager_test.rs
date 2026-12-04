use tempfile::tempdir;

use localghost_core::commands::rules::{
    compute_rule_hash, ensure_rules_schema, parse_cursorrules_content, sync_rules_to_file,
    LearnedRule, RuleCategory, RulePriority, RuleSourceType,
};
use localghost_core::storage::DatabaseManager;

#[test]
fn test_parse_cursorrules_markdown_and_bullets() {
    let raw = r#"
# Strict TypeScript Architecture
- [x] Никогда не использовать тип any
- Всегда объявлять возвращаемые типы функций

## Code Style & Formatting
- [ ] Использовать Biome вместо Prettier
- Длина функций строго до 50 строк

# Advisory UI Ergonomics
- Предпочитать палитру OKLCH
"#;

    let result = parse_cursorrules_content(raw, "proj-123");
    assert_eq!(result.total_parsed, 3);
    assert!(result.syntax_warnings.is_empty());

    let r0 = &result.imported_rules[0];
    assert_eq!(r0.title, "Strict TypeScript Architecture");
    assert_eq!(r0.priority, RulePriority::Strict);
    assert_eq!(r0.category, RuleCategory::Architecture);
    assert!(r0.instruction.contains("Никогда не использовать тип any"));

    let r1 = &result.imported_rules[1];
    assert_eq!(r1.title, "Code Style & Formatting");
    assert_eq!(r1.category, RuleCategory::CodeStyle);
    assert!(r1.instruction.contains("Использовать Biome"));

    let r2 = &result.imported_rules[2];
    assert_eq!(r2.title, "Advisory UI Ergonomics");
    assert_eq!(r2.priority, RulePriority::Advisory);
}

#[test]
fn test_sync_rules_to_json_file_skips_private() {
    let dir = tempdir().unwrap();
    let project_dir = dir.path();

    let rule_public = LearnedRule {
        id: "r-1".to_string(),
        project_id: "p-1".to_string(),
        user_id: "u-1".to_string(),
        rule_code: "RUL-001".to_string(),
        title: "Public rule".to_string(),
        category: RuleCategory::CodeStyle,
        priority: RulePriority::Strict,
        instruction: "No any".to_string(),
        scope_glob: "**/*.ts".to_string(),
        scope_keywords_json: vec!["ts".to_string()],
        examples_bad: Some("const x: any = 1;".to_string()),
        examples_good: Some("const x: unknown = 1;".to_string()),
        is_enabled: true,
        is_private: false,
        source_type: RuleSourceType::Manual,
        skill_id: None,
        revision: 1,
        content_hash: Some(compute_rule_hash("Public rule", "No any", "**/*.ts")),
        git_commit_sha: None,
        applied_count: 5,
        rollback_count: 0,
        utility_score: 1.0,
        is_stale: false,
        last_applied_at: None,
        created_at: "2026-11-22T00:00:00Z".to_string(),
        updated_at: "2026-11-22T00:00:00Z".to_string(),
    };

    let rule_private = LearnedRule {
        id: "r-2".to_string(),
        project_id: "p-1".to_string(),
        user_id: "u-1".to_string(),
        rule_code: "RUL-002".to_string(),
        title: "Private personal shortcut".to_string(),
        category: RuleCategory::Architecture,
        priority: RulePriority::Preferred,
        instruction: "Secret habit".to_string(),
        scope_glob: "**/*".to_string(),
        scope_keywords_json: vec![],
        examples_bad: None,
        examples_good: None,
        is_enabled: true,
        is_private: true,
        source_type: RuleSourceType::Manual,
        skill_id: None,
        revision: 1,
        content_hash: None,
        git_commit_sha: None,
        applied_count: 1,
        rollback_count: 0,
        utility_score: 1.0,
        is_stale: false,
        last_applied_at: None,
        created_at: "2026-11-22T00:00:00Z".to_string(),
        updated_at: "2026-11-22T00:00:00Z".to_string(),
    };

    let rules = vec![rule_public, rule_private];
    sync_rules_to_file(project_dir, &rules).unwrap();

    let json_path = project_dir.join(".localghost").join("learned_rules.json");
    assert!(json_path.exists());

    let content = std::fs::read_to_string(&json_path).unwrap();
    assert!(content.contains("Public rule"));
    assert!(
        !content.contains("Private personal shortcut"),
        "Private rules must never leak to file"
    );
}

#[test]
fn test_database_rules_crud_operations() {
    let dir = tempdir().unwrap();
    let app_data = dir.path().join("app_data");
    let proj_dir = dir.path().join("test_project");
    std::fs::create_dir_all(&proj_dir).unwrap();

    let db_manager = DatabaseManager::init(app_data).unwrap();
    db_manager.attach_project(&proj_dir).unwrap();

    let conn = db_manager.get_project_conn().unwrap();
    ensure_rules_schema(&conn).unwrap();

    // 1. Insert rule
    let id = "rule-uuid-1";
    let now = "2026-11-22T10:00:00Z";
    conn.execute(
        "INSERT INTO learned_rules (
            id, rule_category, rule_text, trigger_pattern, confidence_score,
            is_active, upvotes, downvotes, created_at, updated_at,
            rule_code, title, priority, instruction, scope_glob,
            is_enabled, is_private, utility_score
        ) VALUES (
            ?1, 'code_style', 'No unwrap', 'src/**/*.rs', 1.0,
            1, 0, 0, ?2, ?2,
            'RUL-001', 'Запрет unwrap в Rust', 'STRICT', 'No unwrap', 'src/**/*.rs',
            1, 0, 0.95
        )",
        rusqlite::params![id, now],
    )
    .unwrap();

    // 2. Query rule
    let mut stmt = conn
        .prepare("SELECT rule_code, title, priority, is_enabled FROM learned_rules WHERE id = ?1")
        .unwrap();
    let (code, title, priority, enabled): (String, String, String, i64) = stmt
        .query_row(rusqlite::params![id], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })
        .unwrap();

    assert_eq!(code, "RUL-001");
    assert_eq!(title, "Запрет unwrap в Rust");
    assert_eq!(priority, "STRICT");
    assert_eq!(enabled, 1);

    // 3. Toggle
    conn.execute(
        "UPDATE learned_rules SET is_enabled = 0 WHERE id = ?1",
        rusqlite::params![id],
    )
    .unwrap();
    let enabled_after: i64 = conn
        .query_row(
            "SELECT is_enabled FROM learned_rules WHERE id = ?1",
            rusqlite::params![id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(enabled_after, 0);

    // 4. Soft delete
    conn.execute(
        "UPDATE learned_rules SET deleted_at = datetime('now') WHERE id = ?1",
        rusqlite::params![id],
    )
    .unwrap();
    let count: i64 = conn
        .query_row(
            "SELECT count(*) FROM learned_rules WHERE deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(count, 0);
}
