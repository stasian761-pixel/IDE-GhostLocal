use localghost_core::commands::git_graph::checkout_ref_impl;
use localghost_core::commands::git_merge::{
    abort_merge_impl, ai_resolve_conflict_impl, apply_hunk_choice, assemble_resolved_content,
    complete_conflict_resolution_impl, extract_file_conflict_data, merge_branch_impl,
    parse_conflict_markers, run_merge_tests_impl, FileConflictData,
};
use localghost_core::commands::git_staging::init_repository_impl;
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
fn test_parse_conflict_markers_clean_content() {
    let clean = "pub fn add(a: i32, b: i32) -> i32 {\n    a + b\n}\n";
    let hunks = parse_conflict_markers(clean);
    assert!(hunks.is_empty());
}

#[test]
fn test_parse_conflict_markers_standard_2way() {
    let content = r#"
fn greet() {
<<<<<<< HEAD
    println!("Hello from ours!");
=======
    println!("Hello from theirs!");
>>>>>>> feature
}
"#;
    let hunks = parse_conflict_markers(content);
    assert_eq!(hunks.len(), 1);
    assert_eq!(hunks[0].hunk_id, 0);
    assert!(hunks[0].ours_text.contains("Hello from ours!"));
    assert!(hunks[0].theirs_text.contains("Hello from theirs!"));
    assert_eq!(hunks[0].base_text, "");
}

#[test]
fn test_parse_conflict_markers_diff3_with_base() {
    let content = r#"
fn greet() {
<<<<<<< HEAD
    println!("Hello from ours!");
||||||| base
    println!("Hello from base!");
=======
    println!("Hello from theirs!");
>>>>>>> feature
}
"#;
    let hunks = parse_conflict_markers(content);
    assert_eq!(hunks.len(), 1);
    assert_eq!(hunks[0].hunk_id, 0);
    assert!(hunks[0].ours_text.contains("Hello from ours!"));
    assert!(hunks[0].base_text.contains("Hello from base!"));
    assert!(hunks[0].theirs_text.contains("Hello from theirs!"));
}

#[test]
fn test_assemble_resolved_content() {
    let content = r#"
fn greet() {
<<<<<<< HEAD
    println!("Hello from ours!");
=======
    println!("Hello from theirs!");
>>>>>>> feature
}
"#;
    let mut hunks = parse_conflict_markers(content);
    assert_eq!(hunks.len(), 1);

    // Apply ours
    hunks[0].resolved_text = Some("    println!(\"Hello from ours!\");".to_string());
    hunks[0].is_resolved = true;
    let assembled_ours = assemble_resolved_content(content, &hunks);
    assert!(assembled_ours.contains("Hello from ours!"));
    assert!(!assembled_ours.contains("Hello from theirs!"));
    assert!(!assembled_ours.contains("<<<<<<<"));

    // Apply theirs
    hunks[0].resolved_text = Some("    println!(\"Hello from theirs!\");".to_string());
    let assembled_theirs = assemble_resolved_content(content, &hunks);
    assert!(!assembled_theirs.contains("Hello from ours!"));
    assert!(assembled_theirs.contains("Hello from theirs!"));
    assert!(!assembled_theirs.contains(">>>>>>>"));
}

#[test]
fn test_apply_hunk_choice() {
    let content = r#"
fn run() {
<<<<<<< HEAD
    ours();
=======
    theirs();
>>>>>>> inc
}
"#;
    let hunks = parse_conflict_markers(content);
    let mut conflict_data = FileConflictData {
        file_path: "src/run.rs".to_string(),
        base_content: String::new(),
        ours_content: "    ours();".to_string(),
        theirs_content: "    theirs();".to_string(),
        hunks,
        total_conflicts: 1,
        remaining_conflicts: 1,
    };

    assert!(apply_hunk_choice(&mut conflict_data, 0, "ours", None).is_ok());
    assert!(conflict_data.hunks[0].is_resolved);
    assert_eq!(
        conflict_data.hunks[0].resolved_text.as_deref(),
        Some("    ours();")
    );
    assert_eq!(conflict_data.remaining_conflicts, 0);

    let assembled = assemble_resolved_content(content, &conflict_data.hunks);
    assert!(assembled.contains("ours();"));
    assert!(!assembled.contains("theirs();"));
}

#[tokio::test]
async fn test_ai_resolve_conflict_heuristic_fallback() {
    let content = r#"
<<<<<<< HEAD
fn calc() -> i32 { 10 }
=======
fn calc() -> i32 { 20 }
>>>>>>> branch
"#;
    let hunks = parse_conflict_markers(content);
    assert_eq!(hunks.len(), 1);

    let result = ai_resolve_conflict_impl(&hunks[0], "127.0.0.1", 65530)
        .await
        .unwrap();
    assert_eq!(result.hunk_id, 0);
    assert!(result.confidence_score >= 0.85);
    assert!(!result.synthesized_code.is_empty());
    assert!(!result.explanation.is_empty());
}

#[tokio::test]
async fn test_run_merge_tests_clean() {
    let (_dir, repo_path) = setup_test_git_repo();
    // Test with simple echo command
    let res = run_merge_tests_impl(&repo_path, Some("cmd /c echo 10 tests passed"))
        .await
        .unwrap();
    assert!(res.passed);
    assert_eq!(res.failed_tests, 0);
    assert!(res.output_log.contains("tests passed"));
}

#[test]
fn test_merge_branch_and_abort() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    // Create base commit on default branch (master/main)
    create_commit(&repo, "Initial commit", "test.txt", "Initial base line\n");
    let base_ref = repo.head().unwrap().name().unwrap().to_string();

    // Create branch-a
    let head = repo.head().unwrap().peel_to_commit().unwrap();
    repo.branch("branch-a", &head, false).unwrap();

    // Switch to branch-a and commit
    repo.set_head("refs/heads/branch-a").unwrap();
    repo.checkout_head(None).unwrap();
    create_commit(
        &repo,
        "Branch A change",
        "test.txt",
        "Branch A custom line\n",
    );

    // Switch back to base branch and commit different content
    repo.set_head(&base_ref).unwrap();
    repo.checkout_head(None).unwrap();
    create_commit(
        &repo,
        "Base branch change",
        "test.txt",
        "Base custom line\n",
    );

    // Try merge branch-a into base branch -> should produce conflict
    let merge_result = merge_branch_impl(&repo, "branch-a").unwrap();
    assert!(merge_result.has_conflicts);
    assert_eq!(merge_result.conflicted_files, vec!["test.txt"]);

    // Verify extract conflict data
    let conflict_data = extract_file_conflict_data(&repo, "test.txt").unwrap();
    assert_eq!(conflict_data.file_path, "test.txt");
    assert!(!conflict_data.hunks.is_empty());

    // Abort merge
    let abort_res = abort_merge_impl(&repo);
    assert!(abort_res.is_ok());

    // After abort, git state should be clean (state is Clean, no MERGE_HEAD)
    assert!(repo.state() == git2::RepositoryState::Clean);
}

#[test]
fn test_complete_conflict_resolution() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    create_commit(&repo, "Initial commit", "data.txt", "base data\n");
    let base_ref = repo.head().unwrap().name().unwrap().to_string();

    let head = repo.head().unwrap().peel_to_commit().unwrap();
    repo.branch("incoming", &head, false).unwrap();

    repo.set_head("refs/heads/incoming").unwrap();
    repo.checkout_head(None).unwrap();
    create_commit(&repo, "Incoming change", "data.txt", "theirs data\n");

    repo.set_head(&base_ref).unwrap();
    repo.checkout_head(None).unwrap();
    create_commit(&repo, "Base change", "data.txt", "ours data\n");

    // Merge incoming into base branch
    let merge_res = merge_branch_impl(&repo, "incoming").unwrap();
    assert!(merge_res.has_conflicts);

    // Complete resolution with unified content
    let complete_res =
        complete_conflict_resolution_impl(&repo, "data.txt", "resolved and unified data\n");
    assert!(complete_res.is_ok());

    // After resolving the last conflict, repo must create a 2-parent merge commit and clean state
    assert_eq!(repo.state(), git2::RepositoryState::Clean);
    let head_commit = repo.head().unwrap().peel_to_commit().unwrap();
    assert_eq!(head_commit.parent_count(), 2);

    // Check that index has data.txt staged with stage 0 (no conflict)
    let index = repo.index().unwrap();
    let stage0_entry = index.get_path(std::path::Path::new("data.txt"), 0);
    assert!(stage0_entry.is_some());
}

#[test]
fn test_merge_fast_forward() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    create_commit(&repo, "Initial commit", "base.txt", "base\n");
    let base_branch = repo.head().unwrap().shorthand().unwrap().to_string();
    let head_commit = repo.head().unwrap().peel_to_commit().unwrap();
    repo.branch("feature-ff", &head_commit, false).unwrap();

    checkout_ref_impl(&repo, "feature-ff").unwrap();
    let _c1 = create_commit(&repo, "FF commit 1", "ff1.txt", "ff1\n");
    let ff_tip = create_commit(&repo, "FF commit 2", "ff2.txt", "ff2\n");

    checkout_ref_impl(&repo, &base_branch).unwrap();
    assert!(!repo_path.join("ff1.txt").exists());

    let res = merge_branch_impl(&repo, "feature-ff").expect("Fast-forward merge failed");
    assert!(res.success);
    assert!(!res.has_conflicts);
    assert!(res.conflicted_files.is_empty());
    assert_eq!(res.commit_sha, Some(ff_tip.to_string()));
    assert_eq!(repo.state(), git2::RepositoryState::Clean);
    assert_eq!(repo.head().unwrap().target(), Some(ff_tip));
    assert!(repo_path.join("ff1.txt").exists());
    assert!(repo_path.join("ff2.txt").exists());

    // Merging again should report up-to-date
    let up_to_date = merge_branch_impl(&repo, "feature-ff").expect("Up-to-date merge failed");
    assert!(up_to_date.success);
    assert!(!up_to_date.has_conflicts);
    assert!(up_to_date.message.contains("уже объединена"));
}

#[test]
fn test_merge_clean_three_way() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    create_commit(&repo, "Initial commit", "base.txt", "base\n");
    let base_branch = repo.head().unwrap().shorthand().unwrap().to_string();
    let head_commit = repo.head().unwrap().peel_to_commit().unwrap();
    repo.branch("feature-clean", &head_commit, false).unwrap();

    checkout_ref_impl(&repo, "feature-clean").unwrap();
    let feature_tip = create_commit(&repo, "Feature change", "feature.txt", "feature\n");

    checkout_ref_impl(&repo, &base_branch).unwrap();
    let base_tip = create_commit(&repo, "Base change", "main_only.txt", "main\n");

    let res = merge_branch_impl(&repo, "feature-clean").expect("Clean 3-way merge failed");
    assert!(res.success);
    assert!(!res.has_conflicts);
    assert!(res.conflicted_files.is_empty());
    let merge_sha = res.commit_sha.expect("Merge commit SHA must be returned");
    assert_eq!(repo.state(), git2::RepositoryState::Clean);

    let merge_commit = repo
        .find_commit(git2::Oid::from_str(&merge_sha).unwrap())
        .unwrap();
    assert_eq!(merge_commit.parent_count(), 2);
    assert_eq!(merge_commit.parent_id(0).unwrap(), base_tip);
    assert_eq!(merge_commit.parent_id(1).unwrap(), feature_tip);
    assert!(repo_path.join("feature.txt").exists());
    assert!(repo_path.join("main_only.txt").exists());
}

#[test]
fn test_merge_unborn_head_returns_error() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    // Unborn repo with no commits in HEAD
    let err = merge_branch_impl(&repo, "main").unwrap_err();
    assert!(err.contains("нет коммитов"));
}
