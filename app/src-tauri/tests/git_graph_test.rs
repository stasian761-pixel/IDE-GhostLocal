use localghost_core::commands::git_graph::{
    add_remote_impl, checkout_ref_impl, create_branch_impl, delete_branch_impl,
    explain_commit_impl, get_branches_impl, get_commit_details_impl, get_commit_graph_impl,
    get_file_git_content_impl, get_remotes_impl, is_github_remote_url, remove_remote_impl,
    validate_branch_name, CommitDetails,
};
use localghost_core::commands::git_ops::{
    checkout_branch_impl, execute_git_action_impl, get_branches_info_impl,
};
use localghost_core::commands::git_staging::{
    get_status_impl, init_repository_impl, stage_paths_impl,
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

fn create_commit(
    repo: &git2::Repository,
    message: &str,
    file_name: &str,
    content: &str,
) -> git2::Oid {
    let workdir = repo.workdir().expect("Repo must have workdir");
    let file_path = workdir.join(file_name);
    fs::write(&file_path, content).unwrap();

    let mut index = repo.index().unwrap();
    index.add_path(std::path::Path::new(file_name)).unwrap();
    index.write().unwrap();

    let tree_oid = index.write_tree().unwrap();
    let tree = repo.find_tree(tree_oid).unwrap();
    let sig = repo
        .signature()
        .unwrap_or_else(|_| git2::Signature::now("Tester", "tester@localghost.internal").unwrap());

    let parents: Vec<git2::Commit> = repo
        .head()
        .ok()
        .and_then(|h| h.peel_to_commit().ok())
        .map(|c| vec![c])
        .unwrap_or_default();
    let parent_refs: Vec<&git2::Commit> = parents.iter().collect();

    repo.commit(Some("HEAD"), &sig, &sig, message, &tree, &parent_refs)
        .unwrap()
}

#[test]
fn test_validate_branch_name() {
    assert!(validate_branch_name("main").is_ok());
    assert!(validate_branch_name("feature/auth-login").is_ok());
    assert!(validate_branch_name("release-1.0.0").is_ok());

    assert!(validate_branch_name("").is_err());
    assert!(validate_branch_name("/starts-with-slash").is_err());
    assert!(validate_branch_name("ends-with-slash/").is_err());
    assert!(validate_branch_name("contains..dotdot").is_err());
    assert!(validate_branch_name("has spaces").is_err());
    assert!(validate_branch_name("branch:colon").is_err());
    assert!(validate_branch_name("branch~tilde").is_err());
    assert!(validate_branch_name("branch^caret").is_err());
}

#[test]
fn test_get_commit_graph_topology_and_lanes() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    let c1 = create_commit(&repo, "feat: initial commit", "f1.txt", "line1\n");
    let c2 = create_commit(&repo, "feat: second commit", "f2.txt", "line2\n");
    let c3 = create_commit(&repo, "feat: third commit", "f3.txt", "line3\n");

    let page = get_commit_graph_impl(&repo, 0, 10).expect("Failed to get graph");
    assert_eq!(page.total_count, 3);
    assert_eq!(page.nodes.len(), 3);
    assert!(!page.has_more);

    // Topological order: newest commit (c3) first, then c2, then c1
    assert_eq!(page.nodes[0].sha, c3.to_string());
    assert!(page.nodes[0].is_head);
    assert_eq!(page.nodes[1].sha, c2.to_string());
    assert_eq!(page.nodes[2].sha, c1.to_string());

    // Single linear branch commits must share lane 0
    assert_eq!(page.nodes[0].lane_index, 0);
    assert_eq!(page.nodes[1].lane_index, 0);
    assert_eq!(page.nodes[2].lane_index, 0);

    // Pagination test: skip 1, max_count 1
    let paginated = get_commit_graph_impl(&repo, 1, 1).expect("Failed to get paginated graph");
    assert_eq!(paginated.nodes.len(), 1);
    assert_eq!(paginated.nodes[0].sha, c2.to_string());
    assert!(paginated.has_more);
}

#[test]
fn test_get_and_create_branches() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    create_commit(&repo, "feat: init", "file.txt", "hello");

    let branches_before = get_branches_impl(&repo).expect("Failed to get branches");
    assert!(!branches_before.is_empty());
    assert!(branches_before.iter().any(|b| b.is_current_head));

    // Create a new branch 'feature/graph'
    create_branch_impl(&repo, "feature/graph", None).expect("Failed to create branch");

    let branches_after = get_branches_impl(&repo).expect("Failed to get branches after creation");
    let found = branches_after.iter().find(|b| b.name == "feature/graph");
    assert!(found.is_some(), "New branch must be listed");
    assert!(!found.unwrap().is_remote);
}

#[test]
fn test_checkout_branch_and_detached_head() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    let c1 = create_commit(&repo, "c1", "c1.txt", "c1");
    let _c2 = create_commit(&repo, "c2", "c2.txt", "c2");

    create_branch_impl(&repo, "dev", None).expect("Failed to create dev branch");

    // Checkout dev branch
    checkout_ref_impl(&repo, "dev").expect("Failed to checkout dev");
    let head = repo.head().unwrap();
    assert_eq!(head.shorthand(), Some("dev"));

    // Checkout detached commit c1
    checkout_ref_impl(&repo, &c1.to_string()).expect("Failed to checkout detached commit");
    assert!(repo.head_detached().unwrap());
    let detached_head = repo.head().unwrap();
    assert_eq!(detached_head.target(), Some(c1));
}

#[test]
fn test_get_commit_details_and_diff() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    let oid = create_commit(
        &repo,
        "feat(core): setup core system\n\n- Detailed body",
        "app.rs",
        "fn start() {}\n",
    );

    let details = get_commit_details_impl(&repo, &oid.to_string()).expect("Failed to get details");

    assert_eq!(details.sha, oid.to_string());
    assert!(details.message.contains("setup core system"));
    assert!(details.message.contains("Detailed body"));
    assert_eq!(details.files.len(), 1);
    assert_eq!(details.files[0].path, "app.rs");
    assert_eq!(details.files[0].status, "added");
    assert_eq!(details.stats.0, 1); // 1 insertion
}

#[tokio::test]
async fn test_explain_commit_heuristic_fallback() {
    let details = CommitDetails {
        sha: "a1b2c3d4e5f67890".to_string(),
        message: "feat(auth): add jwt authentication handler\n\n- Tokens support".to_string(),
        author: "Alex <alex@localghost.dev>".to_string(),
        timestamp: 1700000000,
        files: vec![],
        stats: (15, 3),
    };

    // Query non-existent host:port to trigger graceful heuristic fallback
    let summary = explain_commit_impl(&details, "127.0.0.1", 1).await.unwrap();

    assert!(summary.contains("a1b2c3d"));
    assert!(summary.contains("feat(auth): add jwt authentication handler"));
    assert!(summary.contains("+15 строк, -3 строк"));
    assert!(summary.contains("Alex"));
}

#[test]
fn test_branch_sanitization_delete_and_add_remote() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    let _ = create_commit(&repo, "initial", "init.txt", "content");

    // Test creating branch with spaces auto-sanitizes to hyphens
    create_branch_impl(&repo, "feature new user auth", None).expect("Should auto-sanitize spaces");
    let branches = get_branches_impl(&repo).unwrap();
    assert!(branches.iter().any(|b| b.name == "feature-new-user-auth"));

    // Test add remote
    add_remote_impl(&repo, "origin", "https://github.com/test/repo.git")
        .expect("Failed to add remote");
    let remote = repo.find_remote("origin").unwrap();
    assert_eq!(remote.url(), Some("https://github.com/test/repo.git"));

    // Test deleting branch
    delete_branch_impl(&repo, "feature-new-user-auth", false).expect("Failed to delete branch");
    let branches_after = get_branches_impl(&repo).unwrap();
    assert!(!branches_after
        .iter()
        .any(|b| b.name == "feature-new-user-auth"));

    // Deleting active HEAD branch must fail
    let head_branch = repo.head().unwrap().shorthand().unwrap().to_string();
    assert!(delete_branch_impl(&repo, &head_branch, false).is_err());
}

#[test]
fn test_create_branch_on_unborn_repo_preserves_branches_and_index() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    // Simulate unborn custom initial branch (not hardcoded "main")
    repo.set_head("refs/heads/my-two").unwrap();

    fs::write(repo_path.join("staged.txt"), "staged content\n").unwrap();
    fs::write(repo_path.join("untracked.txt"), "untracked content\n").unwrap();
    stage_paths_impl(&repo, &["staged.txt".to_string()]).expect("Failed to stage file");

    let unborn_branches = get_branches_impl(&repo).expect("Failed to list unborn branch");
    assert_eq!(unborn_branches.len(), 1);
    assert_eq!(unborn_branches[0].name, "my-two");
    assert!(unborn_branches[0].is_current_head);

    // Creating new branch on unborn repo must preserve "my-two" and keep staged/untracked files
    create_branch_impl(&repo, "feature/unborn-branch", None)
        .expect("Failed to create branch on unborn repo");

    let branches = get_branches_impl(&repo).expect("Failed to list branches");
    assert!(
        branches
            .iter()
            .any(|b| b.name == "my-two" && b.is_current_head),
        "Original branch my-two must be preserved as current HEAD"
    );
    assert!(
        branches.iter().any(|b| b.name == "feature/unborn-branch"),
        "New branch feature/unborn-branch must exist"
    );

    let status = get_status_impl(&repo_path).expect("Failed to get status");
    assert!(status.staged_files.iter().any(|f| f.path == "staged.txt"));
    assert!(status
        .untracked_files
        .iter()
        .any(|f| f.path == "untracked.txt"));

    // Checkout works both ways without losing staged/untracked files
    checkout_ref_impl(&repo, "feature/unborn-branch").expect("Checkout to new branch failed");
    assert_eq!(
        repo.head().unwrap().shorthand(),
        Some("feature/unborn-branch")
    );
    let status_on_feature = get_status_impl(&repo_path).unwrap();
    assert!(status_on_feature
        .staged_files
        .iter()
        .any(|f| f.path == "staged.txt"));
    assert!(status_on_feature
        .untracked_files
        .iter()
        .any(|f| f.path == "untracked.txt"));

    checkout_ref_impl(&repo, "my-two").expect("Checkout back to my-two failed");
    assert_eq!(repo.head().unwrap().shorthand(), Some("my-two"));
}

#[test]
fn test_git_ops_branches_info_and_checkout() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    // Unborn HEAD on custom branch name must NOT be overwritten with "main"
    repo.set_head("refs/heads/my-two").unwrap();
    fs::write(repo_path.join("draft.txt"), "draft\n").unwrap();
    stage_paths_impl(&repo, &["draft.txt".to_string()]).unwrap();

    let unborn_info = get_branches_info_impl(&repo_path).expect("Failed to get unborn info");
    assert_eq!(unborn_info.current_branch, "my-two");
    assert_eq!(unborn_info.branches, vec!["my-two".to_string()]);
    assert!(unborn_info.dirty_count >= 2);
    assert!(unborn_info.commits.is_empty());

    // Create branch and switch via git_ops libgit2 checkout
    create_branch_impl(&repo, "dev", None).unwrap();
    let checkout_msg = checkout_branch_impl(&repo_path, "dev").expect("Failed to checkout dev");
    assert_eq!(checkout_msg, "Ветка переключена на dev");

    let _c1 = create_commit(&repo, "feat: dev commit", "dev.txt", "dev content\n");
    let info_after = get_branches_info_impl(&repo_path).expect("Failed to get branches info");
    assert_eq!(info_after.current_branch, "dev");
    assert!(info_after.branches.contains(&"my-two".to_string()));
    assert!(info_after.branches.contains(&"dev".to_string()));
    assert!(!info_after.commits.is_empty());
    assert_eq!(info_after.commits[0].message, "feat: dev commit");

    // Verify cmd_git_action merge compatibility via execute_git_action_impl
    let merge_action =
        execute_git_action_impl(&repo_path, "merge", Some("my-two")).expect("Action failed");
    assert!(merge_action.success);
    assert_eq!(merge_action.action, "merge");
}

#[test]
fn test_checkout_detached_head_dirty_conflict_preserves_head() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    let c1 = create_commit(&repo, "c1", "shared.txt", "v1\n");
    let c2 = create_commit(&repo, "c2", "shared.txt", "v2\n");

    // Dirty uncommitted modification on shared.txt conflicts with checkout to c1
    fs::write(repo_path.join("shared.txt"), "dirty local edit\n").unwrap();

    let res = checkout_ref_impl(&repo, &c1.to_string());
    assert!(
        res.is_err(),
        "Detached checkout with conflicting dirty file must fail"
    );
    assert!(
        !repo.head_detached().unwrap(),
        "HEAD must NOT become detached when checkout_tree fails"
    );
    assert_eq!(
        repo.head().unwrap().target(),
        Some(c2),
        "HEAD must remain at c2"
    );
}

#[test]
fn test_execute_git_action_impl_error_branches() {
    let (_dir, repo_path) = setup_test_git_repo();

    let missing_branch_err = execute_git_action_impl(&repo_path, "merge", None).unwrap_err();
    assert!(missing_branch_err.contains("Ветка для слияния не указана"));

    let empty_branch_err = execute_git_action_impl(&repo_path, "merge", Some("   ")).unwrap_err();
    assert!(empty_branch_err.contains("Ветка для слияния не указана"));

    let unknown_action_err = execute_git_action_impl(&repo_path, "rebase", None).unwrap_err();
    assert!(unknown_action_err.contains("Неизвестная операция Git: rebase"));
}

#[test]
fn test_remotes_crud_upsert_github_detection_and_url_validation() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    // Initially empty
    let initial_remotes = get_remotes_impl(&repo).expect("Failed to list initial remotes");
    assert!(initial_remotes.is_empty());

    // Reject insecure http://github.com URL with Russian advice
    let http_err = add_remote_impl(&repo, "origin", "http://github.com/owner/repo.git")
        .expect_err("Insecure http://github.com must be rejected");
    assert!(http_err.contains("https://github.com/"));

    // Reject invalid non-existent garbage URL
    assert!(add_remote_impl(&repo, "origin", "not-a-valid-remote-url").is_err());
    assert!(add_remote_impl(&repo, "", "https://github.com/owner/repo.git").is_err());

    // Add local bare directory remote (is_github == false)
    let bare_dir = tempdir().unwrap();
    git2::Repository::init_bare(bare_dir.path()).unwrap();
    let bare_path_str = bare_dir.path().to_str().unwrap();

    add_remote_impl(&repo, "origin", bare_path_str).expect("Should allow local bare path");
    let remotes_local = get_remotes_impl(&repo).unwrap();
    assert_eq!(remotes_local.len(), 1);
    assert_eq!(remotes_local[0].name, "origin");
    assert_eq!(remotes_local[0].url, bare_path_str);
    assert!(!remotes_local[0].is_github);

    // Upsert existing 'origin' to GitHub HTTPS URL (must update URL instead of erroring!)
    add_remote_impl(
        &repo,
        "origin",
        "https://github.com/localghost/ide-core.git",
    )
    .expect("Upsert existing origin must succeed");

    // Add second GitHub SSH remote 'upstream'
    add_remote_impl(
        &repo,
        "upstream",
        "git@github.com:localghost/ide-upstream.git",
    )
    .expect("Adding SSH GitHub remote must succeed");

    let remotes_updated = get_remotes_impl(&repo).unwrap();
    assert_eq!(remotes_updated.len(), 2);
    // 'origin' sorted first
    assert_eq!(remotes_updated[0].name, "origin");
    assert_eq!(
        remotes_updated[0].url,
        "https://github.com/localghost/ide-core.git"
    );
    assert!(remotes_updated[0].is_github);

    assert_eq!(remotes_updated[1].name, "upstream");
    assert!(remotes_updated[1].is_github);

    // Direct helper verification
    assert!(is_github_remote_url("ssh://git@github.com/org/repo.git"));
    assert!(!is_github_remote_url(
        "https://gitlab.com/github.com/repo.git"
    ));

    // Remove 'origin' and verify only 'upstream' remains
    remove_remote_impl(&repo, "origin").expect("Removing origin must succeed");
    let after_remove = get_remotes_impl(&repo).unwrap();
    assert_eq!(after_remove.len(), 1);
    assert_eq!(after_remove[0].name, "upstream");

    // Removing non-existent or empty remote returns clean error
    assert!(remove_remote_impl(&repo, "origin").is_err());
    assert!(remove_remote_impl(&repo, "   ").is_err());
}

#[test]
fn test_get_file_git_content_index_and_head() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    // 1. Stage a new file before any commit exists in HEAD
    fs::write(
        repo_path.join("config.py"),
        "LINE_1 = True\nLINE_2 = True\n",
    )
    .unwrap();
    stage_paths_impl(&repo, &["config.py".to_string()]).expect("Failed to stage config.py");

    let index_before_commit = get_file_git_content_impl(&repo, "config.py", "index")
        .expect("Index must contain staged config.py");
    assert_eq!(index_before_commit, "LINE_1 = True\nLINE_2 = True\n");
    assert!(
        get_file_git_content_impl(&repo, "config.py", "head").is_err(),
        "Unborn HEAD must not have config.py"
    );

    // 2. Edit on disk without staging — index still holds staged version
    fs::write(
        repo_path.join("config.py"),
        "LINE_1 = True\nLINE_2 = True\nLINE_3 = 'local'\n",
    )
    .unwrap();
    assert_eq!(
        get_file_git_content_impl(&repo, "config.py", "index").unwrap(),
        "LINE_1 = True\nLINE_2 = True\n"
    );

    // 3. Commit initial version, then stage a newer version without committing
    create_commit(&repo, "feat: add config", "config.py", "V1 = 1\n");
    assert_eq!(
        get_file_git_content_impl(&repo, "config.py", "head").unwrap(),
        "V1 = 1\n"
    );

    fs::write(repo_path.join("config.py"), "V1 = 1\nV2 = 2\n").unwrap();
    stage_paths_impl(&repo, &["config.py".to_string()]).expect("Failed to stage V2");

    assert_eq!(
        get_file_git_content_impl(&repo, "config.py", "head").unwrap(),
        "V1 = 1\n"
    );
    assert_eq!(
        get_file_git_content_impl(&repo, "config.py", "index").unwrap(),
        "V1 = 1\nV2 = 2\n"
    );
}
