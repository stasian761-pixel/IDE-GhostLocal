use std::fs;
use tempfile::tempdir;

use localghost_core::commands::snapshot_rollback::{
    create_checkpoint_impl, list_checkpoints_impl, rollback_instant_impl,
    rollback_single_file_impl, CreateCheckpointPayload,
};
use localghost_core::storage::db_manager::DatabaseManager;

#[test]
fn test_end_to_end_instant_rollback_and_safe_undo_guarantee() {
    let app_dir = tempdir().expect("Failed to create app temp dir");
    let proj_dir = tempdir().expect("Failed to create project temp dir");

    let db = DatabaseManager::init(app_dir.path().to_path_buf())
        .expect("DatabaseManager init failed");
    db.attach_project(proj_dir.path())
        .expect("attach_project failed");

    let file_path = proj_dir.path().join("code.ts");
    fs::write(&file_path, "export const state = 'v1_clean';").unwrap();

    // 1. Create original checkpoint
    let cp1 = create_checkpoint_impl(
        &db,
        CreateCheckpointPayload {
            message: "Стабильная версия v1".to_string(),
            trigger_type: "manual".to_string(),
            files: vec!["code.ts".to_string()],
        },
    )
    .expect("Failed to create cp1");

    // 2. Modify file to broken state
    fs::write(&file_path, "export const state = 'v2_corrupted_by_ai';").unwrap();

    // 3. Perform instant rollback to cp1
    let rollback_result = rollback_instant_impl(
        &db,
        Some(cp1.id.clone()),
        None,
        None::<fn(&_)>,
    )
    .expect("Instant rollback failed");

    assert!(rollback_result.success);
    assert_eq!(rollback_result.restored_files_count, 1);
    assert_eq!(rollback_result.rolled_back_to_checkpoint_id, cp1.id);
    assert!(!rollback_result.safety_checkpoint_id.is_empty());

    // SLA Check: Win32 MoveFileExW rollback under 80 ms
    assert!(
        rollback_result.elapsed_ms < 80,
        "Rollback exceeded SLA: took {} ms",
        rollback_result.elapsed_ms
    );

    // 4. Verify disk content is restored to v1
    let restored_content = fs::read_to_string(&file_path).unwrap();
    assert_eq!(restored_content, "export const state = 'v1_clean';");

    // 5. Verify Safe Undo: check that a rollback_safety checkpoint was created before rollback
    let list = list_checkpoints_impl(&db, Some(10)).expect("Failed to list checkpoints");
    assert_eq!(list.len(), 2);

    let safety_cp = list.iter().find(|cp| cp.trigger_type == "rollback_safety");
    assert!(safety_cp.is_some(), "Safety checkpoint was not created!");
    let safety = safety_cp.unwrap();
    assert_eq!(safety.id, rollback_result.safety_checkpoint_id);
    assert!(safety.message.contains(&cp1.id));
}

#[test]
fn test_lifo_instant_rollback_defaults_to_latest_non_safety_checkpoint() {
    let app_dir = tempdir().expect("Failed to create app temp dir");
    let proj_dir = tempdir().expect("Failed to create project temp dir");

    let db = DatabaseManager::init(app_dir.path().to_path_buf())
        .expect("DatabaseManager init failed");
    db.attach_project(proj_dir.path())
        .expect("attach_project failed");

    let f1 = proj_dir.path().join("a.txt");
    fs::write(&f1, "Version Alpha").unwrap();

    let _cp1 = create_checkpoint_impl(
        &db,
        CreateCheckpointPayload {
            message: "Alpha".to_string(),
            trigger_type: "manual".to_string(),
            files: vec!["a.txt".to_string()],
        },
    )
    .unwrap();

    fs::write(&f1, "Version Beta").unwrap();
    let cp2 = create_checkpoint_impl(
        &db,
        CreateCheckpointPayload {
            message: "Beta".to_string(),
            trigger_type: "ai_step".to_string(),
            files: vec!["a.txt".to_string()],
        },
    )
    .unwrap();

    // Now corrupt file
    fs::write(&f1, "Version Broken").unwrap();

    // Rollback without specifying target checkpoint ID (should pick cp2 as latest non-safety)
    let res = rollback_instant_impl(
        &db,
        None,
        Some("User hotkey Ctrl+Alt+Z".to_string()),
        None::<fn(&_)>,
    )
    .expect("LIFO rollback failed");

    assert_eq!(res.rolled_back_to_checkpoint_id, cp2.id);
    let content = fs::read_to_string(&f1).unwrap();
    assert_eq!(content, "Version Beta");
}

#[test]
fn test_single_file_rollback() {
    let app_dir = tempdir().expect("Failed to create app temp dir");
    let proj_dir = tempdir().expect("Failed to create project temp dir");

    let db = DatabaseManager::init(app_dir.path().to_path_buf())
        .expect("DatabaseManager init failed");
    db.attach_project(proj_dir.path())
        .expect("attach_project failed");

    let f1 = proj_dir.path().join("file1.txt");
    let f2 = proj_dir.path().join("file2.txt");
    fs::write(&f1, "F1 v1").unwrap();
    fs::write(&f2, "F2 v1").unwrap();

    let cp = create_checkpoint_impl(
        &db,
        CreateCheckpointPayload {
            message: "Two files snapshot".to_string(),
            trigger_type: "manual".to_string(),
            files: vec!["file1.txt".to_string(), "file2.txt".to_string()],
        },
    )
    .unwrap();

    // Modify both files
    fs::write(&f1, "F1 modified").unwrap();
    fs::write(&f2, "F2 modified").unwrap();

    // Rollback ONLY file1
    let success = rollback_single_file_impl(&db, &cp.id, "file1.txt", None::<fn(&_)>)
        .expect("Single file rollback failed");
    assert!(success);

    // file1 should be restored, file2 should remain modified
    assert_eq!(fs::read_to_string(&f1).unwrap(), "F1 v1");
    assert_eq!(fs::read_to_string(&f2).unwrap(), "F2 modified");
}
