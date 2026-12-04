use localghost_core::commands::git_graph::{checkout_ref_impl, create_branch_impl};
use localghost_core::commands::git_staging::init_repository_impl;
use localghost_core::commands::secret_shield::{
    calculate_shannon_entropy, check_sensitive_filename, execute_remote_sync_impl,
    format_git_cli_error, mask_secret_snippet, prepare_remote_sync_impl, scan_line_for_secrets,
    scan_staged_diff_impl,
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

fn create_test_commit(
    repo: &git2::Repository,
    message: &str,
    rel_path: &str,
    content: &str,
) -> git2::Oid {
    let workdir = repo.workdir().expect("Workdir expected");
    let full_path = workdir.join(rel_path);
    if let Some(parent) = full_path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    fs::write(&full_path, content).unwrap();

    let mut index = repo.index().unwrap();
    index.add_path(std::path::Path::new(rel_path)).unwrap();
    index.write().unwrap();

    let tree_oid = index.write_tree().unwrap();
    let tree = repo.find_tree(tree_oid).unwrap();
    let sig = git2::Signature::now("Shield Tester", "shield@localghost.local").unwrap();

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
fn test_shannon_entropy_calculation() {
    // Empty string has 0.0 entropy
    assert_eq!(calculate_shannon_entropy(""), 0.0);

    // Repeated character has 0.0 entropy
    assert_eq!(calculate_shannon_entropy("aaaaaaaaaaaaaaaaaaaa"), 0.0);

    // Common words have low entropy
    let low_entropy = calculate_shannon_entropy("password");
    assert!(low_entropy < 3.5, "Expected low entropy, got {low_entropy}");

    // Cryptographic base64 high entropy token
    let high_token = "4kF9xZ2vL0mP8qRtW1yB5cN7vX3zQ6sA";
    let high_entropy = calculate_shannon_entropy(high_token);
    assert!(
        high_entropy > 4.5,
        "Expected high entropy > 4.5, got {high_entropy}"
    );
}

#[test]
fn test_mask_secret_snippet() {
    // Short secret <= 8 characters: masked fully with asterisks
    assert_eq!(mask_secret_snippet("secret"), "******");

    // Long token: first 4 and last 3 characters preserved
    let masked = mask_secret_snippet("sk-proj-1234567890abcdef1234567890");
    assert!(masked.starts_with("sk-p"));
    assert!(masked.ends_with("890"));
    assert!(masked.contains("****...****"));
}

#[test]
fn test_check_sensitive_filename() {
    // Sensitive environment files
    let env_violation = check_sensitive_filename(".env");
    assert!(env_violation.is_some());
    assert_eq!(
        env_violation.unwrap().secret_type,
        "Environment File (.env)"
    );

    let env_local_violation = check_sensitive_filename("config/.env.production");
    assert!(env_local_violation.is_some());

    // Sensitive certificate / private key files
    let key_violation = check_sensitive_filename("secrets/server.key");
    assert!(key_violation.is_some());
    assert_eq!(
        key_violation.unwrap().secret_type,
        "Private Key / Certificate"
    );

    let pem_violation = check_sensitive_filename("cert.pem");
    assert!(pem_violation.is_some());

    let rsa_violation = check_sensitive_filename("id_rsa");
    assert!(rsa_violation.is_some());

    // Clean normal files
    assert!(check_sensitive_filename("src/main.rs").is_none());
    assert!(check_sensitive_filename("README.md").is_none());
}

#[test]
fn test_scan_line_for_token_patterns() {
    // OpenAI API Key
    let openai_line = "const apiKey = 'sk-proj-1234567890abcdef1234567890';";
    let v_openai = scan_line_for_secrets("src/api.ts", 12, openai_line);
    assert!(v_openai.is_some());
    let v = v_openai.unwrap();
    assert_eq!(v.secret_type, "OpenAI / Anthropic API Key");
    assert_eq!(v.line_number, 12);
    assert!(v.masked_snippet.contains("****"));

    // GitHub PAT
    let gh_line = "export GITHUB_TOKEN=ghp_1234567890abcdef1234567890abcdef1234";
    let v_gh = scan_line_for_secrets(".bashrc", 5, gh_line);
    assert!(v_gh.is_some());
    assert_eq!(v_gh.unwrap().secret_type, "GitHub Personal Access Token");

    // AWS Access Key ID
    let aws_line = "aws_access_key_id = AKIAIOSFODNN7EXAMPLE";
    let v_aws = scan_line_for_secrets("credentials", 3, aws_line);
    assert!(v_aws.is_some());
    assert_eq!(v_aws.unwrap().secret_type, "AWS Access Key ID");

    // Private RSA Key
    let priv_line = "-----BEGIN RSA PRIVATE KEY-----";
    let v_priv = scan_line_for_secrets("key.txt", 1, priv_line);
    assert!(v_priv.is_some());
    assert_eq!(v_priv.unwrap().secret_type, "Private RSA / SSH Key");

    // Clean code line
    let clean_line = "let total = a + b;";
    assert!(scan_line_for_secrets("src/calc.rs", 42, clean_line).is_none());
}

#[test]
fn test_scan_staged_diff_clean_workspace() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    // Stage a clean file
    let file_path = repo_path.join("src").join("clean.rs");
    fs::create_dir_all(file_path.parent().unwrap()).unwrap();
    fs::write(&file_path, "pub fn add(x: i32) -> i32 { x + 1 }\n").unwrap();

    let mut index = repo.index().unwrap();
    index
        .add_path(std::path::Path::new("src/clean.rs"))
        .unwrap();
    index.write().unwrap();

    let result = scan_staged_diff_impl(&repo).expect("Scan should succeed");
    assert!(result.is_allowed, "Clean diff should be allowed");
    assert!(
        result.violations.is_empty(),
        "Expected 0 violations for clean code"
    );
}

#[test]
fn test_scan_staged_diff_blocks_openai_key() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    // Stage a file with an OpenAI secret key
    let file_path = repo_path.join("src").join("config.ts");
    fs::create_dir_all(file_path.parent().unwrap()).unwrap();
    fs::write(
        &file_path,
        "export const OPENAI_API_KEY = 'sk-proj-abc1234567890abcdef1234567890';\n",
    )
    .unwrap();

    let mut index = repo.index().unwrap();
    index
        .add_path(std::path::Path::new("src/config.ts"))
        .unwrap();
    index.write().unwrap();

    let result = scan_staged_diff_impl(&repo).expect("Scan should succeed");
    assert!(
        !result.is_allowed,
        "Staged secret should block commit (!is_allowed)"
    );
    assert_eq!(result.violations.len(), 1);
    assert_eq!(
        result.violations[0].secret_type,
        "OpenAI / Anthropic API Key"
    );
    assert_eq!(result.violations[0].line_number, 1);
}

#[test]
fn test_scan_staged_diff_blocks_env_file() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    // Stage .env file
    let env_path = repo_path.join(".env");
    fs::write(&env_path, "DATABASE_URL=postgres://root:pwd@localhost\n").unwrap();

    let mut index = repo.index().unwrap();
    index.add_path(std::path::Path::new(".env")).unwrap();
    index.write().unwrap();

    let result = scan_staged_diff_impl(&repo).expect("Scan should succeed");
    assert!(!result.is_allowed);
    assert!(result
        .violations
        .iter()
        .any(|v| v.secret_type == "Environment File (.env)"));
}

#[test]
fn test_remote_sync_preparation_and_consent_enforcement() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    // Remote is not yet configured -> error
    let prep_err = prepare_remote_sync_impl(&repo, "push");
    assert!(prep_err.is_err());

    // Configure local remote
    let upstream_dir = tempdir().unwrap();
    init_repository_impl(upstream_dir.path(), Some("rust")).unwrap();
    let upstream_url = upstream_dir.path().to_str().unwrap();

    repo.remote("origin", upstream_url).unwrap();

    // Create a clean commit so push preparation is allowed
    create_test_commit(
        &repo,
        "feat: initial commit",
        "src/lib.rs",
        "pub fn ok() {}\n",
    );

    // Now preparation succeeds
    let confirmation = prepare_remote_sync_impl(&repo, "push").expect("Prepare should succeed");
    assert_eq!(confirmation.remote_name, "origin");
    assert_eq!(confirmation.remote_url, upstream_url);
    assert!(!confirmation.is_github);
    assert!(confirmation.sets_upstream);
    assert_eq!(confirmation.branches_to_push.len(), 1);

    // Execution without consent is strictly blocked
    let unconfirmed_err = execute_remote_sync_impl(&repo, "push", false);
    assert!(unconfirmed_err.is_err());
    assert!(unconfirmed_err.unwrap_err().contains("Air-Gapped Shield"));

    // Execution with consent executes fetch
    let confirmed_result = execute_remote_sync_impl(&repo, "fetch", true);
    assert!(confirmed_result.is_ok());
    let res = confirmed_result.unwrap();
    assert!(res.success);
    assert_eq!(res.operation, "fetch");
}

#[test]
fn test_real_push_sets_upstream_and_updates_bare_remote() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    let bare_dir = tempdir().unwrap();
    let bare_repo = git2::Repository::init_bare(bare_dir.path()).unwrap();
    repo.remote("origin", bare_dir.path().to_str().unwrap())
        .unwrap();

    let commit_oid = create_test_commit(
        &repo,
        "feat: first real commit",
        "src/main.rs",
        "fn main() { println!(\"hello\"); }\n",
    );
    let branch_name = repo.head().unwrap().shorthand().unwrap().to_string();

    // Pull on empty bare remote must succeed gracefully without error
    let empty_pull = execute_remote_sync_impl(&repo, "pull", true)
        .expect("Pull against empty bare remote should not fail");
    assert!(empty_pull.success);
    assert_eq!(empty_pull.operation, "pull");

    // Before push: sets_upstream == true, outgoing_commits_count == 1
    let prep_before = prepare_remote_sync_impl(&repo, "push").expect("Prepare before push");
    assert!(prep_before.sets_upstream);
    assert_eq!(prep_before.outgoing_commits_count, 1);
    assert_eq!(prep_before.branches_to_push, vec![branch_name.clone()]);

    // Execute real push via system git
    let push_res = execute_remote_sync_impl(&repo, "push", true).expect("Real push failed");
    assert!(push_res.success);
    assert_eq!(push_res.operation, "push");

    // Verify commit actually exists in bare repository
    let remote_commit = bare_repo
        .find_commit(commit_oid)
        .expect("Commit must exist in bare repository after push");
    assert_eq!(remote_commit.id(), commit_oid);

    // Verify local branch now has upstream configured
    let reopened = git2::Repository::open(&repo_path).unwrap();
    let local_branch = reopened
        .find_branch(&branch_name, git2::BranchType::Local)
        .unwrap();
    assert!(
        local_branch.upstream().is_ok(),
        "Local branch must have upstream tracking branch after push --set-upstream"
    );

    // Repeat prepare_remote_sync_impl: outgoing_commits_count == 0 and sets_upstream == false
    let prep_after = prepare_remote_sync_impl(&reopened, "push").expect("Prepare after push");
    assert_eq!(prep_after.outgoing_commits_count, 0);
    assert!(!prep_after.sets_upstream);
}

#[test]
fn test_real_push_all_sends_all_local_branches_to_bare_remote() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    let bare_dir = tempdir().unwrap();
    let bare_repo = git2::Repository::init_bare(bare_dir.path()).unwrap();
    repo.remote("origin", bare_dir.path().to_str().unwrap())
        .unwrap();

    let c_main = create_test_commit(&repo, "feat: base commit", "base.txt", "base\n");
    let main_branch = repo.head().unwrap().shorthand().unwrap().to_string();

    create_branch_impl(&repo, "feature/multi-push", None).unwrap();
    checkout_ref_impl(&repo, "feature/multi-push").unwrap();
    let c_feat = create_test_commit(&repo, "feat: feature commit", "feat.txt", "feature\n");

    let prep_all = prepare_remote_sync_impl(&repo, "push_all").expect("Prepare push_all failed");
    assert!(prep_all.branches_to_push.contains(&main_branch));
    assert!(prep_all
        .branches_to_push
        .contains(&"feature/multi-push".to_string()));
    assert_eq!(prep_all.outgoing_commits_count, 2);
    assert!(prep_all.sets_upstream);

    let res = execute_remote_sync_impl(&repo, "push_all", true).expect("push_all failed");
    assert!(res.success);
    assert_eq!(res.operation, "push_all");

    // Both branches and their respective tip commits must appear in bare repo
    let bare_main = bare_repo
        .find_branch(&main_branch, git2::BranchType::Local)
        .expect("Main branch must exist in bare repo");
    assert_eq!(bare_main.get().target(), Some(c_main));

    let bare_feat = bare_repo
        .find_branch("feature/multi-push", git2::BranchType::Local)
        .expect("Feature branch must exist in bare repo");
    assert_eq!(bare_feat.get().target(), Some(c_feat));

    let reopened = git2::Repository::open(&repo_path).unwrap();
    let prep_after =
        prepare_remote_sync_impl(&reopened, "push_all").expect("Prepare after push_all");
    assert_eq!(prep_after.outgoing_commits_count, 0);
    assert!(!prep_after.sets_upstream);
}

#[test]
fn test_push_blocked_on_zero_commits_and_pre_push_secret_leak() {
    let (_dir, repo_path) = setup_test_git_repo();
    let repo = git2::Repository::open(&repo_path).unwrap();

    let bare_dir = tempdir().unwrap();
    let bare_repo = git2::Repository::init_bare(bare_dir.path()).unwrap();
    repo.remote("origin", bare_dir.path().to_str().unwrap())
        .unwrap();

    // 1. Zero commits -> clear error in Russian
    let zero_err =
        prepare_remote_sync_impl(&repo, "push").expect_err("Push with 0 commits must fail");
    assert_eq!(
        zero_err,
        "Нет коммитов для отправки. Сначала создайте хотя бы один коммит."
    );
    let zero_all_err =
        prepare_remote_sync_impl(&repo, "push_all").expect_err("Push all with 0 commits must fail");
    assert_eq!(
        zero_all_err,
        "Нет коммитов для отправки. Сначала создайте хотя бы один коммит."
    );

    // 2. Commit containing GitHub Personal Access Token (ghp_...) -> PRE_PUSH_SECRET_LEAK
    let leaked_oid = create_test_commit(
        &repo,
        "chore: accidentally commit token",
        "src/auth.rs",
        "const TOKEN: &str = \"ghp_1234567890abcdef1234567890abcdef1234\";\n",
    );

    let leak_prep_err =
        prepare_remote_sync_impl(&repo, "push").expect_err("Pre-push scan must block ghp_ token");
    assert!(
        leak_prep_err.starts_with(
            "PRE_PUSH_SECRET_LEAK: Обнаружен секрет перед отправкой в удаленный репозиторий"
        ),
        "Unexpected error message: {leak_prep_err}"
    );

    let leak_exec_err = execute_remote_sync_impl(&repo, "push", true)
        .expect_err("Execute remote sync must also block leaked commit");
    assert!(leak_exec_err.starts_with(
        "PRE_PUSH_SECRET_LEAK: Обнаружен секрет перед отправкой в удаленный репозиторий"
    ));

    // Bare repo must NOT have received the leaked commit
    assert!(bare_repo.find_commit(leaked_oid).is_err());
}

#[test]
fn test_real_pull_fast_forwards_incoming_commits_from_bare_remote() {
    let (_dir_a, path_a) = setup_test_git_repo();
    let repo_a = git2::Repository::open(&path_a).unwrap();

    let (_dir_b, path_b) = setup_test_git_repo();
    let repo_b = git2::Repository::open(&path_b).unwrap();

    let bare_dir = tempdir().unwrap();
    let _bare_repo = git2::Repository::init_bare(bare_dir.path()).unwrap();
    let bare_url = bare_dir.path().to_str().unwrap();

    repo_a.remote("origin", bare_url).unwrap();
    repo_b.remote("origin", bare_url).unwrap();

    // Repo A pushes initial commit
    let _c1 = create_test_commit(&repo_a, "feat: initial shared commit", "shared.txt", "v1\n");
    let branch_name = repo_a.head().unwrap().shorthand().unwrap().to_string();
    execute_remote_sync_impl(&repo_a, "push", true).unwrap();

    // Repo B (unborn) sets matching branch name and pulls initial commit
    repo_b
        .set_head(&format!("refs/heads/{branch_name}"))
        .unwrap();
    let pull_initial = execute_remote_sync_impl(&repo_b, "pull", true)
        .expect("Pull into unborn repo B should succeed");
    assert!(pull_initial.success);
    assert_eq!(
        fs::read_to_string(path_b.join("shared.txt"))
            .unwrap()
            .replace("\r\n", "\n"),
        "v1\n"
    );

    // Repo A pushes second commit
    let c2 = create_test_commit(&repo_a, "feat: update shared file", "shared.txt", "v2\n");
    execute_remote_sync_impl(&repo_a, "push", true).unwrap();

    // Repo B pulls fast-forward update
    let repo_b_reopened = git2::Repository::open(&path_b).unwrap();
    let prep_pull = prepare_remote_sync_impl(&repo_b_reopened, "pull").unwrap();
    assert!(prep_pull.branches_to_push.is_empty());
    assert!(!prep_pull.sets_upstream);

    let pull_ff = execute_remote_sync_impl(&repo_b_reopened, "pull", true)
        .expect("Fast-forward pull on repo B should succeed");
    assert!(pull_ff.success);
    assert_eq!(pull_ff.operation, "pull");
    assert_eq!(
        fs::read_to_string(path_b.join("shared.txt"))
            .unwrap()
            .replace("\r\n", "\n"),
        "v2\n"
    );

    let repo_b_final = git2::Repository::open(&path_b).unwrap();
    assert_eq!(
        repo_b_final.head().unwrap().peel_to_commit().unwrap().id(),
        c2
    );
}

#[test]
fn test_format_git_cli_error_hash_algorithm_mismatch() {
    let raw_stderr = "fatal: the receiving end does not support this repository's hash algorithm";
    let formatted = format_git_cli_error("push", raw_stderr, "");

    assert!(formatted.contains("Несовпадение формата Git (SHA-1 vs SHA-256)"));
    assert!(formatted.contains("SHA-1"));
    assert!(formatted.contains(raw_stderr));
}
