use localghost_core::commands::ai_commit::{
    build_commit_prompt, execute_git_commit, extract_staged_diff,
    generate_heuristic_conventional_commit, parse_conventional_commit, truncate_diff_text,
    DiffSummary,
};
use localghost_core::commands::git_staging::{init_repository_impl, stage_paths_impl};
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
fn test_truncate_diff_text() {
    let short_diff = "diff --git a/foo.rs b/foo.rs\n+hello world\n";
    assert_eq!(truncate_diff_text(short_diff, 100), short_diff);

    let long_diff = "line1\nline2\nline3\nline4\nline5\n";
    let truncated = truncate_diff_text(long_diff, 15);
    assert!(truncated.contains("... [дифф усечен]"));
    assert!(truncated.starts_with("line1\nline2"));
}

#[test]
fn test_parse_conventional_commit_full() {
    let raw =
        "feat(auth): implement jwt token validation\n\n- Add TokenClaims struct\n- Expiry check";
    let parsed = parse_conventional_commit(raw);

    assert_eq!(parsed.commit_type, "feat");
    assert_eq!(parsed.scope, Some("auth".to_string()));
    assert_eq!(parsed.subject, "implement jwt token validation");
    assert_eq!(
        parsed.body,
        Some("- Add TokenClaims struct\n- Expiry check".to_string())
    );
    assert_eq!(parsed.header_length, 42);
    assert!(parsed.is_header_valid_length);
}

#[test]
fn test_parse_conventional_commit_no_scope_and_fallback() {
    let raw = "fix: resolve memory leak in worker pool";
    let parsed = parse_conventional_commit(raw);

    assert_eq!(parsed.commit_type, "fix");
    assert_eq!(parsed.scope, None);
    assert_eq!(parsed.subject, "resolve memory leak in worker pool");
    assert_eq!(parsed.body, None);
    assert!(parsed.is_header_valid_length);

    // Non-conventional commit fallback
    let non_conv = "Update documentation and readme";
    let fallback = parse_conventional_commit(non_conv);
    assert_eq!(fallback.commit_type, "chore");
    assert_eq!(fallback.scope, None);
    assert_eq!(fallback.subject, "Update documentation and readme");
}

#[test]
fn test_parse_conventional_commit_header_length_limit() {
    let long_header = "feat(super-long-scope-name-here): this is an extremely long commit header subject line that definitely exceeds 72 characters limit easily";
    let parsed = parse_conventional_commit(long_header);

    assert!(parsed.header_length > 72);
    assert!(!parsed.is_header_valid_length);
}

#[test]
fn test_build_commit_prompt() {
    let diff = "+fn calculate() -> i32 { 42 }";
    let prompt_without_hint = build_commit_prompt(diff, None);
    assert!(prompt_without_hint.contains("Conventional Commits"));
    assert!(prompt_without_hint.contains("fn calculate()"));

    let prompt_with_hint = build_commit_prompt(diff, Some("#SCR-09 login auth fix"));
    assert!(prompt_with_hint
        .contains("Дополнительный контекст от разработчика: #SCR-09 login auth fix"));
}

#[test]
fn test_heuristic_commit_generation() {
    let summary = DiffSummary {
        files_changed: 3,
        insertions: 45,
        deletions: 12,
        truncated_diff: "sample diff".to_string(),
    };

    let parsed = generate_heuristic_conventional_commit(&summary, Some("add audit log"));
    assert_eq!(parsed.commit_type, "feat");
    assert_eq!(parsed.subject, "add audit log");
    assert!(parsed.body.unwrap().contains("+45, deletions: -12"));
}

#[test]
fn test_extract_staged_diff_empty_and_populated() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).expect("Failed to open repo");

    // Empty index should return Err
    let err = extract_staged_diff(&repo);
    assert!(err.is_err());
    assert!(err.unwrap_err().contains("Нет подготовленных"));

    // Add and stage a file
    let test_file = repo_path.join("app.rs");
    fs::write(&test_file, "fn main() {\n    println!(\"Hello\");\n}\n").unwrap();
    stage_paths_impl(&repo, &["app.rs".to_string()]).expect("Failed to stage");

    // Now extract_staged_diff should succeed
    let summary = extract_staged_diff(&repo).expect("Failed to extract staged diff");
    assert_eq!(summary.files_changed, 1);
    assert!(summary.insertions > 0);
    assert!(summary.truncated_diff.contains("println!(\"Hello\")"));
}

#[test]
fn test_execute_git_commit_and_amend() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).expect("Failed to open repo");

    // 1. Empty message error
    let empty_res = execute_git_commit(&repo, "   ", false);
    assert!(empty_res.is_err());
    assert!(empty_res.unwrap_err().contains("не может быть пустым"));

    // 2. Stage file and commit
    let file_path = repo_path.join("main.rs");
    fs::write(&file_path, "fn main() {}\n").unwrap();
    stage_paths_impl(&repo, &["main.rs".to_string()]).expect("Failed to stage");

    let commit_oid = execute_git_commit(
        &repo,
        "feat(core): initial commit\n\n- Add main entrypoint",
        false,
    )
    .expect("Failed to commit");

    let head = repo.head().expect("HEAD should exist");
    assert_eq!(head.target().unwrap().to_string(), commit_oid);

    let commit_obj = repo
        .find_commit(git2::Oid::from_str(&commit_oid).unwrap())
        .unwrap();
    assert_eq!(
        commit_obj.message().unwrap(),
        "feat(core): initial commit\n\n- Add main entrypoint"
    );
    assert_eq!(commit_obj.parent_count(), 0);

    // 3. Modify, stage, and amend commit
    fs::write(&file_path, "fn main() {\n    // amended\n}\n").unwrap();
    stage_paths_impl(&repo, &["main.rs".to_string()]).expect("Failed to stage for amend");

    let amended_oid = execute_git_commit(
        &repo,
        "feat(core): initial commit amended\n\n- Add main entrypoint and comments",
        true,
    )
    .expect("Failed to amend commit");

    let amended_commit = repo
        .find_commit(git2::Oid::from_str(&amended_oid).unwrap())
        .unwrap();
    assert_eq!(
        amended_commit.message().unwrap(),
        "feat(core): initial commit amended\n\n- Add main entrypoint and comments"
    );
    assert_eq!(amended_commit.parent_count(), 0);
}
