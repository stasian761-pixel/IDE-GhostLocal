use localghost_core::commands::git_staging::{
    check_index_lock_impl, get_status_impl, init_repository_impl, safe_discard_path_impl,
    stage_hunk_impl, stage_paths_impl, unlock_index_impl, unstage_paths_impl,
    validate_relative_path, DiffHunkPatch, GitFileStatus,
};
use std::fs;
use std::path::PathBuf;
use tempfile::tempdir;

fn setup_test_git_repo() -> (tempfile::TempDir, PathBuf) {
    let dir = tempdir().expect("Failed to create tempdir");
    let repo_path = dir.path().to_path_buf();
    init_repository_impl(&repo_path, Some("rust")).expect("Failed to init git repo");
    (dir, repo_path)
}

#[test]
fn test_git_owner_validation_disabled() {
    let p = std::path::Path::new(r"F:\Vibe\Project x");
    if p.exists() {
        let res = get_status_impl(p);
        assert!(
            res.is_ok(),
            "Status check must succeed even across drive letters"
        );
        let status = res.unwrap();
        assert!(status.is_repo, "Must recognize Project x as a git repo");
    }
}

#[test]
fn test_git_init_and_gitignore() {
    let (_dir, repo_path) = setup_test_git_repo();

    let gitignore = repo_path.join(".gitignore");
    assert!(gitignore.exists(), ".gitignore must be created on init");
    let content = fs::read_to_string(gitignore).unwrap();
    assert!(content.contains("target/"));
    assert!(content.contains(".localghost/"));

    let status = get_status_impl(&repo_path).expect("Failed to get status");
    assert!(status.is_repo);
    assert!(!status.has_index_lock);
    // .gitignore is untracked
    assert_eq!(status.untracked_files.len(), 1);
    assert_eq!(status.untracked_files[0].path, ".gitignore");
}

#[test]
fn test_git_stage_and_unstage_files() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).expect("Failed to open repo");

    let file_a = repo_path.join("file_a.txt");
    fs::write(&file_a, "Hello World\nLine 2\n").unwrap();

    // Verify file_a is untracked
    let status_before = get_status_impl(&repo_path).unwrap();
    assert!(status_before
        .untracked_files
        .iter()
        .any(|f| f.path == "file_a.txt"));

    // Stage file_a.txt
    stage_paths_impl(&repo, &["file_a.txt".to_string()]).expect("Failed to stage path");

    let status_staged = get_status_impl(&repo_path).unwrap();
    assert!(status_staged
        .staged_files
        .iter()
        .any(|f| f.path == "file_a.txt"));
    assert_eq!(status_staged.staged_files[0].status, GitFileStatus::Added);

    // Unstage file_a.txt
    unstage_paths_impl(&repo, &["file_a.txt".to_string()]).expect("Failed to unstage path");

    let status_unstaged = get_status_impl(&repo_path).unwrap();
    assert_eq!(status_unstaged.staged_files.len(), 0);
    assert!(status_unstaged
        .untracked_files
        .iter()
        .any(|f| f.path == "file_a.txt"));
}

#[test]
fn test_git_stage_hunk_patch() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).expect("Failed to open repo");

    let file_b = repo_path.join("code.rs");
    fs::write(&file_b, "fn original() -> i32 { 1 }\n").unwrap();

    // Stage and commit initial file
    stage_paths_impl(&repo, &["code.rs".to_string()]).unwrap();
    let mut index = repo.index().unwrap();
    let tree_id = index.write_tree().unwrap();
    let tree = repo.find_tree(tree_id).unwrap();
    let sig = git2::Signature::now("Tester", "test@localghost.internal").unwrap();
    let commit_id = repo
        .commit(Some("HEAD"), &sig, &sig, "Initial commit", &tree, &[])
        .unwrap();
    assert!(!commit_id.is_zero());

    // Modify file
    fs::write(
        &file_b,
        "fn original() -> i32 { 1 }\n\nfn new_function() -> bool { true }\n",
    )
    .unwrap();

    // Check status has unstaged modified file
    let status_mod = get_status_impl(&repo_path).unwrap();
    assert!(status_mod
        .unstaged_files
        .iter()
        .any(|f| f.path == "code.rs"));

    // Apply hunk patch
    let patch = DiffHunkPatch {
        file_path: "code.rs".to_string(),
        hunk_index: 0,
        old_start: 1,
        old_lines: 1,
        new_start: 1,
        new_lines: 3,
        patch_header: "@@ -1,1 +1,3 @@".to_string(),
        patch_body: " fn original() -> i32 { 1 }\n+\n+fn new_function() -> bool { true }"
            .to_string(),
    };

    stage_hunk_impl(&repo, &patch).expect("Failed to stage hunk patch");

    let status_after_hunk = get_status_impl(&repo_path).unwrap();
    assert!(status_after_hunk
        .staged_files
        .iter()
        .any(|f| f.path == "code.rs"));
}

#[test]
fn test_git_index_lock_detection_and_unlock() {
    let (_dir, repo_path) = setup_test_git_repo();
    let git_dir = repo_path.join(".git");

    let (has_lock_before, _) = check_index_lock_impl(&git_dir);
    assert!(!has_lock_before);

    // Create artificial index.lock
    let lock_file = git_dir.join("index.lock");
    fs::write(&lock_file, "999999\n").unwrap();

    let (has_lock, pid) = check_index_lock_impl(&git_dir);
    assert!(has_lock);
    assert_eq!(pid, Some(999999));

    // Unlock index with force
    let unlocked = unlock_index_impl(&repo_path, true).expect("Failed to unlock index");
    assert!(unlocked);
    assert!(!lock_file.exists());
}

#[test]
fn test_git_safe_discard_path_restores_file() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).expect("Failed to open repo");

    let target_file = repo_path.join("hello.txt");
    fs::write(&target_file, "Line 1 - Initial safe version\n").unwrap();

    // Commit baseline version
    stage_paths_impl(&repo, &["hello.txt".to_string()]).unwrap();
    let mut index = repo.index().unwrap();
    let tree_id = index.write_tree().unwrap();
    let tree = repo.find_tree(tree_id).unwrap();
    let sig = git2::Signature::now("Tester", "test@localghost.internal").unwrap();
    repo.commit(Some("HEAD"), &sig, &sig, "Initial commit", &tree, &[])
        .unwrap();

    // Modify file with buggy content
    fs::write(&target_file, "Corrupted buggy code\n").unwrap();

    // Perform safe discard (without DatabaseManager in this unit test)
    let chk_id = safe_discard_path_impl(&repo, "hello.txt", None).expect("Safe discard failed");
    assert!(chk_id.starts_with("#CHK-"));

    // File must be restored to baseline version!
    let restored = fs::read_to_string(&target_file).unwrap();
    assert_eq!(
        restored.replace("\r\n", "\n"),
        "Line 1 - Initial safe version\n"
    );
}

#[test]
fn test_git_path_traversal_guard() {
    assert!(validate_relative_path("src/main.rs").is_ok());
    assert!(validate_relative_path("../secrets.txt").is_err());
    assert!(validate_relative_path("src/../../etc/passwd").is_err());
    assert!(validate_relative_path("").is_err());
    #[cfg(windows)]
    assert!(validate_relative_path("C:\\Windows\\System32").is_err());
}

#[test]
fn test_git_safe_discard_preserves_staged_changes() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).expect("Failed to open repo");

    let target_file = repo_path.join("feature.txt");
    fs::write(&target_file, "Base version\n").unwrap();

    // Commit base version
    stage_paths_impl(&repo, &["feature.txt".to_string()]).unwrap();
    let mut index = repo.index().unwrap();
    let tree_id = index.write_tree().unwrap();
    let tree = repo.find_tree(tree_id).unwrap();
    let sig = git2::Signature::now("Tester", "test@localghost.internal").unwrap();
    repo.commit(Some("HEAD"), &sig, &sig, "Base commit", &tree, &[])
        .unwrap();

    // Now make staged changes (version 2)
    fs::write(&target_file, "Base version\nStaged clean change\n").unwrap();
    stage_paths_impl(&repo, &["feature.txt".to_string()]).unwrap();

    // Now make unstaged changes (version 3 with debug logs)
    fs::write(
        &target_file,
        "Base version\nStaged clean change\nUnstaged debug print\n",
    )
    .unwrap();

    // Verify status has both staged and unstaged
    let status = get_status_impl(&repo_path).unwrap();
    assert_eq!(status.staged_files.len(), 1);
    assert_eq!(status.unstaged_files.len(), 1);

    // Perform safe discard: must restore to the STAGED version (version 2), NOT HEAD (version 1)!
    let chk_id = safe_discard_path_impl(&repo, "feature.txt", None).unwrap();
    assert!(chk_id.starts_with("#CHK-"));

    let restored = fs::read_to_string(&target_file).unwrap();
    assert_eq!(
        restored.replace("\r\n", "\n"),
        "Base version\nStaged clean change\n"
    );

    // Staged changes must still be in the index!
    let status_after = get_status_impl(&repo_path).unwrap();
    assert_eq!(status_after.staged_files.len(), 1);
    assert_eq!(status_after.unstaged_files.len(), 0);
}

#[test]
fn test_ignore_localghost_internal_database_files() {
    let (_dir, repo_path) = setup_test_git_repo();

    // Simulate LocalGhost creating internal database files
    let lg_dir = repo_path.join(".localghost");
    fs::create_dir_all(&lg_dir).unwrap();
    fs::write(lg_dir.join("project.db"), "sqlite format 3\0").unwrap();
    fs::write(lg_dir.join("project.db-wal"), "wal content").unwrap();
    fs::write(lg_dir.join("project.db-shm"), "shm content").unwrap();

    let status = get_status_impl(&repo_path).expect("Failed to get status");
    // Internal files must never show up in untracked files
    assert!(!status
        .untracked_files
        .iter()
        .any(|f| f.path.contains("project.db")));
}
