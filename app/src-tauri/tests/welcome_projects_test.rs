use localghost_core::commands::welcome::{
    detect_git_branch, get_hardware_status_impl, get_recent_projects_impl,
    open_folder_impl, remove_recent_impl, resolve_sidecar_path, select_project_impl,
    toggle_pin_impl, RecentProjectDto,
};
use localghost_core::storage::DatabaseManager;
use rusqlite::params;
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use uuid::Uuid;

fn create_temp_test_dir(prefix: &str) -> PathBuf {
    let mut dir = std::env::temp_dir();
    dir.push(format!("localghost_test_{}_{}", prefix, Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("Failed to create temp test directory");
    dir
}

#[tokio::test]
async fn test_recent_projects_ordering_pinned_first_and_soft_delete() {
    let temp_dir = create_temp_test_dir("welcome_ordering");
    let manager = Arc::new(DatabaseManager::init(temp_dir.clone()).expect("Init DB failed"));

    let conn = manager.get_global_conn().expect("Global conn failed");

    let p1_dir = temp_dir.join("project_alpha");
    let p2_dir = temp_dir.join("project_beta");
    let p3_dir = temp_dir.join("project_deleted");
    fs::create_dir_all(&p1_dir).unwrap();
    fs::create_dir_all(&p2_dir).unwrap();
    fs::create_dir_all(&p3_dir).unwrap();

    let id_alpha = Uuid::new_v4().to_string();
    let id_beta = Uuid::new_v4().to_string();
    let id_deleted = Uuid::new_v4().to_string();

    // Insert Alpha: opened 10 mins ago, NOT pinned
    conn.execute(
        "INSERT INTO projects (id, name, path, default_branch, is_pinned, last_opened_at, created_at, updated_at)
         VALUES (?1, 'Project Alpha', ?2, 'main', 0, datetime('now', '-10 minutes'), datetime('now'), datetime('now'))",
        params![id_alpha, p1_dir.to_string_lossy().to_string()],
    )
    .unwrap();

    // Insert Beta: opened 2 hours ago, PINNED
    conn.execute(
        "INSERT INTO projects (id, name, path, default_branch, is_pinned, last_opened_at, created_at, updated_at)
         VALUES (?1, 'Project Beta', ?2, 'dev', 1, datetime('now', '-2 hours'), datetime('now'), datetime('now'))",
        params![id_beta, p2_dir.to_string_lossy().to_string()],
    )
    .unwrap();

    // Insert Deleted: soft deleted
    conn.execute(
        "INSERT INTO projects (id, name, path, default_branch, is_pinned, last_opened_at, created_at, updated_at, deleted_at)
         VALUES (?1, 'Project Deleted', ?2, 'main', 0, datetime('now'), datetime('now'), datetime('now'), datetime('now'))",
        params![id_deleted, p3_dir.to_string_lossy().to_string()],
    )
    .unwrap();

    let projects: Vec<RecentProjectDto> = get_recent_projects_impl(&manager)
        .expect("Query failed");

    // Only 2 active projects (soft-deleted must be excluded)
    assert_eq!(projects.len(), 2, "Deleted project must not be included");

    // Beta must be FIRST because is_pinned = true, even though Alpha was opened more recently
    assert_eq!(projects[0].id, id_beta);
    assert!(projects[0].is_pinned);
    assert_eq!(projects[0].name, "Project Beta");
    assert!(projects[0].exists_on_disk);

    // Alpha must be SECOND
    assert_eq!(projects[1].id, id_alpha);
    assert!(!projects[1].is_pinned);
    assert_eq!(projects[1].name, "Project Alpha");
    assert!(projects[1].exists_on_disk);

    let _ = fs::remove_dir_all(&temp_dir);
}

#[tokio::test]
async fn test_toggle_pin_and_remove_recent() {
    let temp_dir = create_temp_test_dir("welcome_pin_remove");
    let manager = Arc::new(DatabaseManager::init(temp_dir.clone()).expect("Init DB failed"));

    let conn = manager.get_global_conn().expect("Global conn failed");
    let proj_dir = temp_dir.join("my_app");
    fs::create_dir_all(&proj_dir).unwrap();

    let proj_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO projects (id, name, path, default_branch, is_pinned, last_opened_at, created_at, updated_at)
         VALUES (?1, 'My App', ?2, 'main', 0, datetime('now'), datetime('now'), datetime('now'))",
        params![proj_id, proj_dir.to_string_lossy().to_string()],
    )
    .unwrap();

    // 1. Toggle Pin to true
    let pinned_res = toggle_pin_impl(&manager, &proj_id, true)
        .expect("Toggle pin failed");
    assert!(pinned_res);

    let is_pinned: i64 = conn
        .query_row(
            "SELECT is_pinned FROM projects WHERE id = ?1",
            params![proj_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(is_pinned, 1);

    // 2. Soft-delete project via remove_recent
    let remove_res = remove_recent_impl(&manager, &proj_id)
        .expect("Remove recent failed");
    assert!(remove_res);

    let deleted_at: Option<String> = conn
        .query_row(
            "SELECT deleted_at FROM projects WHERE id = ?1",
            params![proj_id],
            |r| r.get(0),
        )
        .unwrap();
    assert!(deleted_at.is_some(), "deleted_at must be populated");

    // After soft-delete, projects query must return empty
    let projects = get_recent_projects_impl(&manager)
        .expect("Query failed");
    assert!(projects.is_empty());

    let _ = fs::remove_dir_all(&temp_dir);
}

#[tokio::test]
async fn test_exists_on_disk_flag_and_missing_directory() {
    let temp_dir = create_temp_test_dir("welcome_exists_flag");
    let manager = Arc::new(DatabaseManager::init(temp_dir.clone()).expect("Init DB failed"));

    let conn = manager.get_global_conn().expect("Global conn failed");
    let missing_path = "Z:\\NonExistent\\Path\\LocalGhost_Test";

    let proj_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO projects (id, name, path, default_branch, is_pinned, last_opened_at, created_at, updated_at)
         VALUES (?1, 'Missing Project', ?2, 'main', 0, datetime('now'), datetime('now'), datetime('now'))",
        params![proj_id, missing_path],
    )
    .unwrap();

    let projects = get_recent_projects_impl(&manager)
        .expect("Query failed");

    assert_eq!(projects.len(), 1);
    assert_eq!(projects[0].name, "Missing Project");
    assert!(
        !projects[0].exists_on_disk,
        "exists_on_disk must be false for missing directory"
    );

    let _ = fs::remove_dir_all(&temp_dir);
}

#[test]
fn test_detect_git_branch_various_states() {
    let temp_dir = create_temp_test_dir("git_branch_probe");

    // Case 1: No .git directory
    assert_eq!(detect_git_branch(&temp_dir), None);

    // Case 2: Standard branch ref
    let git_dir = temp_dir.join(".git");
    fs::create_dir_all(&git_dir).unwrap();
    fs::write(git_dir.join("HEAD"), "ref: refs/heads/feature/scr-01-welcome\n").unwrap();
    assert_eq!(
        detect_git_branch(&temp_dir),
        Some("feature/scr-01-welcome".to_string())
    );

    // Case 3: Detached HEAD commit hash
    fs::write(
        git_dir.join("HEAD"),
        "8f4e2a1b9c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f\n",
    )
    .unwrap();
    assert_eq!(detect_git_branch(&temp_dir), Some("8f4e2a1".to_string()));

    let _ = fs::remove_dir_all(&temp_dir);
}

#[tokio::test]
async fn test_open_folder_and_select_project_validation() {
    let temp_dir = create_temp_test_dir("welcome_select");
    let manager = Arc::new(DatabaseManager::init(temp_dir.clone()).expect("Init DB failed"));

    let valid_dir = temp_dir.join("valid_workspace");
    fs::create_dir_all(&valid_dir).unwrap();

    // 1. Open folder
    let opened = open_folder_impl(&manager, &valid_dir)
        .expect("Open folder failed");
    assert_eq!(opened.name, "valid_workspace");
    assert!(opened.exists_on_disk);

    // 2. Select existing directory
    let selected = select_project_impl(&manager, &valid_dir.to_string_lossy())
        .expect("Select valid project failed");
    assert_eq!(selected.name, "valid_workspace");
    assert!(selected.exists_on_disk);

    // 3. Select non-existent directory -> must return Err
    let err = select_project_impl(&manager, "X:\\DoesNotExist\\Nowhere");
    assert!(err.is_err());
    assert!(err.unwrap_err().contains("не существует на диске"));

    let _ = fs::remove_dir_all(&temp_dir);
}

#[tokio::test]
async fn test_cmd_welcome_get_hardware_status() {
    let status = get_hardware_status_impl(None)
        .expect("Hardware probe failed");

    assert!(!status.gpu_name.is_empty());
    assert!(status.gpu_vram_total_mb > 0);
    assert!(status.system_ram_total_mb > 0);
    assert!(
        status.sidecar_status == "ready" || status.sidecar_status == "not_initialized",
        "sidecar_status must be either ready or not_initialized, got: {}",
        status.sidecar_status
    );
}

#[test]
fn test_resolve_sidecar_path_safety() {
    // Calling with None app_handle should safely probe exe parent without crashing
    let resolved = resolve_sidecar_path(None);
    // Path might exist or not depending on test runner environment, must not panic
    if let Some(path) = resolved {
        assert!(path.to_string_lossy().contains("llama-server.exe"));
    }
}
