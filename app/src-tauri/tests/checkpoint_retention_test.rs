use std::fs;
use tempfile::tempdir;

use localghost_core::commands::checkpoint_timeline::{
    delete_single_impl, get_checkpoints_page_impl, get_storage_stats_impl,
    run_retention_prune_impl, toggle_pin_impl, RetentionPolicyConfig,
};
use localghost_core::commands::snapshot_rollback::{
    create_checkpoint_impl, CreateCheckpointPayload,
};
use localghost_core::storage::db_manager::DatabaseManager;

#[test]
fn test_checkpoints_pagination_and_search() {
    let app_dir = tempdir().expect("Failed to create app temp dir");
    let proj_dir = tempdir().expect("Failed to create project temp dir");

    let db =
        DatabaseManager::init(app_dir.path().to_path_buf()).expect("DatabaseManager init failed");
    db.attach_project(proj_dir.path())
        .expect("attach_project failed");

    let test_file = proj_dir.path().join("code.rs");
    fs::write(&test_file, "pub fn add(a: i32, b: i32) -> i32 { a + b }").unwrap();

    // Create 7 checkpoints with different messages and triggers
    let messages = vec![
        ("Инициализация репозитория", "manual"),
        ("AI: добавление функции сложения", "ai_step"),
        ("AI: исправление бага в парсере", "ai_step"),
        ("Фиксация перед коммитом", "git_commit"),
        ("Ручная правка документации", "manual"),
        ("AI: оптимизация алгоритма поиска", "ai_step"),
        ("Защитный снимок перед откатом", "rollback_safety"),
    ];

    for (msg, trigger) in messages {
        let payload = CreateCheckpointPayload {
            message: msg.to_string(),
            trigger_type: trigger.to_string(),
            files: vec!["code.rs".to_string()],
        };
        create_checkpoint_impl(&db, payload).expect("Checkpoint creation should succeed");
    }

    let conn = db.get_project_conn().expect("Failed to get connection");

    // 1. Pagination: page 1 with page_size 3
    let page1 = get_checkpoints_page_impl(&conn, 1, 3, None, None, None)
        .expect("Page 1 query should succeed");
    assert_eq!(page1.len(), 3);

    // Page 2 with page_size 3
    let page2 = get_checkpoints_page_impl(&conn, 2, 3, None, None, None)
        .expect("Page 2 query should succeed");
    assert_eq!(page2.len(), 3);
    assert_ne!(page1[0].id, page2[0].id);

    // Page 3 with page_size 3 (remaining 1 item)
    let page3 = get_checkpoints_page_impl(&conn, 3, 3, None, None, None)
        .expect("Page 3 query should succeed");
    assert_eq!(page3.len(), 1);

    // 2. Search query filter
    let search_results = get_checkpoints_page_impl(&conn, 1, 10, None, Some("бага"), None)
        .expect("Search query should succeed");
    assert_eq!(search_results.len(), 1);
    assert!(search_results[0].message.contains("бага"));

    // 3. Trigger filter: "ai_step"
    let ai_results = get_checkpoints_page_impl(&conn, 1, 10, Some("ai_step"), None, None)
        .expect("AI filter query should succeed");
    assert_eq!(ai_results.len(), 3);
    for item in ai_results {
        assert_eq!(item.trigger_type, "ai_step");
    }
}

#[test]
fn test_toggle_pin_protects_from_retention_prune() {
    let app_dir = tempdir().expect("Failed to create app temp dir");
    let proj_dir = tempdir().expect("Failed to create project temp dir");

    let db =
        DatabaseManager::init(app_dir.path().to_path_buf()).expect("DatabaseManager init failed");
    db.attach_project(proj_dir.path())
        .expect("attach_project failed");

    let test_file = proj_dir.path().join("index.ts");
    fs::write(&test_file, "console.log('hello');").unwrap();

    // Create 4 checkpoints
    let mut ids = Vec::new();
    for i in 1..=4 {
        let payload = CreateCheckpointPayload {
            message: format!("Снимок {}", i),
            trigger_type: "manual".to_string(),
            files: vec!["index.ts".to_string()],
        };
        let dto = create_checkpoint_impl(&db, payload).expect("Failed to create checkpoint");
        ids.push(dto.id);
    }

    let mut conn = db.get_project_conn().expect("Failed to get connection");

    // Pin the second checkpoint
    let pinned_id = &ids[1];
    let is_pinned = toggle_pin_impl(&conn, pinned_id, true).expect("toggle_pin should succeed");
    assert!(is_pinned);

    // Run aggressive prune with max_checkpoints_count = 1
    let pruned_count = run_retention_prune_impl(
        &mut conn,
        Some(RetentionPolicyConfig {
            max_age_days: Some(30),
            max_checkpoints_count: Some(1),
            quota_limit_mb: Some(1024),
        }),
    )
    .expect("Prune should succeed");

    assert!(pruned_count > 0);

    // Check remaining items:
    // Pinned checkpoint MUST still exist!
    let page =
        get_checkpoints_page_impl(&conn, 1, 10, None, None, None).expect("Page query failed");
    let found_pinned = page.iter().any(|c| c.id == *pinned_id && c.is_pinned);
    assert!(
        found_pinned,
        "Pinned checkpoint must be preserved during retention prune!"
    );

    // The latest checkpoint (ids[3]) must also still exist!
    let found_latest = page.iter().any(|c| c.id == ids[3]);
    assert!(
        found_latest,
        "Latest checkpoint must NEVER be deleted during prune!"
    );
}

#[test]
fn test_retention_prune_by_count_and_age() {
    let app_dir = tempdir().expect("Failed to create app temp dir");
    let proj_dir = tempdir().expect("Failed to create project temp dir");

    let db =
        DatabaseManager::init(app_dir.path().to_path_buf()).expect("DatabaseManager init failed");
    db.attach_project(proj_dir.path())
        .expect("attach_project failed");

    let test_file = proj_dir.path().join("app.rs");
    fs::write(&test_file, "// code").unwrap();

    let mut ids = Vec::new();
    for i in 1..=5 {
        let payload = CreateCheckpointPayload {
            message: format!("Ревизия {}", i),
            trigger_type: "manual".to_string(),
            files: vec!["app.rs".to_string()],
        };
        let dto = create_checkpoint_impl(&db, payload).expect("Failed to create checkpoint");
        ids.push(dto.id);
    }

    let mut conn = db.get_project_conn().expect("Failed to get connection");

    // Prune down to 2 checkpoints
    let pruned = run_retention_prune_impl(
        &mut conn,
        Some(RetentionPolicyConfig {
            max_age_days: Some(365),
            max_checkpoints_count: Some(2),
            quota_limit_mb: Some(1024),
        }),
    )
    .expect("Retention prune failed");

    assert_eq!(pruned, 3);

    let remaining = get_checkpoints_page_impl(&conn, 1, 10, None, None, None).unwrap();
    assert_eq!(remaining.len(), 2);
    // The latest checkpoint MUST be among the remaining
    assert_eq!(remaining[0].id, ids[4]);
}

#[test]
fn test_cannot_delete_pinned_but_can_delete_latest_or_unpinned() {
    let app_dir = tempdir().expect("Failed to create app temp dir");
    let proj_dir = tempdir().expect("Failed to create project temp dir");

    let db =
        DatabaseManager::init(app_dir.path().to_path_buf()).expect("DatabaseManager init failed");
    db.attach_project(proj_dir.path())
        .expect("attach_project failed");

    let test_file = proj_dir.path().join("test.txt");
    fs::write(&test_file, "data").unwrap();

    // Create 3 checkpoints
    let cp1 = create_checkpoint_impl(
        &db,
        CreateCheckpointPayload {
            message: "Снимок 1".to_string(),
            trigger_type: "manual".to_string(),
            files: vec!["test.txt".to_string()],
        },
    )
    .unwrap();

    let cp2 = create_checkpoint_impl(
        &db,
        CreateCheckpointPayload {
            message: "Снимок 2".to_string(),
            trigger_type: "manual".to_string(),
            files: vec!["test.txt".to_string()],
        },
    )
    .unwrap();

    let cp3 = create_checkpoint_impl(
        &db,
        CreateCheckpointPayload {
            message: "Снимок 3 (самый свежий)".to_string(),
            trigger_type: "manual".to_string(),
            files: vec!["test.txt".to_string()],
        },
    )
    .unwrap();

    let mut conn = db.get_project_conn().expect("Failed to get connection");

    // Pin cp1
    toggle_pin_impl(&conn, &cp1.id, true).expect("toggle_pin failed");

    // 1. Attempt to delete pinned cp1 -> must fail
    let err_pin = delete_single_impl(&mut conn, &cp1.id);
    assert!(err_pin.is_err());
    assert!(err_pin.unwrap_err().contains("закрепленный"));

    // 2. Attempt to delete latest unpinned cp3 -> must succeed per user requirement
    let ok_latest = delete_single_impl(&mut conn, &cp3.id);
    assert!(
        ok_latest.is_ok(),
        "delete latest failed: {:?}",
        ok_latest.as_ref().err()
    );

    // 3. Delete middle unpinned cp2 -> must succeed
    let ok_delete = delete_single_impl(&mut conn, &cp2.id);
    assert!(ok_delete.is_ok());

    // 4. Verify storage stats (only pinned cp1 remains)
    let stats =
        get_storage_stats_impl(&conn, Some(proj_dir.path())).expect("get_storage_stats failed");
    assert_eq!(stats.total_checkpoints_count, 1);
    assert_eq!(stats.total_pinned_count, 1);
    assert_eq!(stats.storage_health, "normal");
    assert!(stats.quota_limit_bytes > 0);
}
