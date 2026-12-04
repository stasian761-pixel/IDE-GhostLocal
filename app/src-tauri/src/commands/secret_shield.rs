use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use tauri::AppHandle;

use crate::commands::git_graph::is_github_remote_url;
use crate::commands::git_ops::resolve_active_project_path;
use crate::commands::git_staging::ensure_git_owner_validation_disabled;

/// Secret violation detected by Pre-Commit / Pre-Push Secret Shield (TASK-030 / FEAT-SCR09-021).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SecretDetectionViolation {
    pub file_path: String,
    pub line_number: usize,
    pub secret_type: String,
    pub masked_snippet: String,
    pub entropy_score: f32,
    pub suggestion: String,
}

/// Result of scanning staged git diff for secrets before commit (TASK-030 / FEAT-SCR09-021).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PreCommitShieldResult {
    pub is_allowed: bool,
    pub violations: Vec<SecretDetectionViolation>,
    pub scan_time_micros: u64,
}

/// Metadata for confirming remote git sync operation in Air-Gapped mode (TASK-030 / FEAT-SCR09-021).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteSyncConfirmation {
    pub remote_name: String,
    pub remote_url: String,
    pub target_branch: String,
    pub outgoing_commits_count: usize,
    pub payload_bytes_estimate: u64,
    pub is_github: bool,
    pub branches_to_push: Vec<String>,
    pub sets_upstream: bool,
}

/// Outcome of remote git sync operation (TASK-030 / FEAT-SCR09-021).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncOperationResult {
    pub success: bool,
    pub operation: String,
    pub transferred_bytes: u64,
    pub error_message: Option<String>,
}

/// Calculates Shannon entropy for a given string: H(X) = -SUM(p(x) * log2(p(x)))
pub fn calculate_shannon_entropy(s: &str) -> f32 {
    if s.is_empty() {
        return 0.0;
    }
    let mut map = HashMap::new();
    for ch in s.chars() {
        *map.entry(ch).or_insert(0) += 1;
    }
    let len = s.chars().count() as f32;
    map.values().fold(0.0, |acc, &count| {
        let p = count as f32 / len;
        acc - p * p.log2()
    })
}

/// Masks a secret token preserving only first 4 and last 3 characters.
pub fn mask_secret_snippet(secret: &str) -> String {
    let trimmed = secret.trim();
    let char_count = trimmed.chars().count();
    if char_count <= 8 {
        return "*".repeat(char_count.max(4));
    }
    let prefix: String = trimmed.chars().take(4).collect();
    let suffix: String = trimmed.chars().skip(char_count.saturating_sub(3)).collect();
    format!("{prefix}****...****{suffix}")
}

/// Checks if a file path is sensitive (.env, private keys, certificates).
pub fn check_sensitive_filename(file_path: &str) -> Option<SecretDetectionViolation> {
    let path = Path::new(file_path);
    let file_name = path.file_name()?.to_str()?;
    let lower_name = file_name.to_lowercase();

    if lower_name == ".env" || lower_name.starts_with(".env.") {
        return Some(SecretDetectionViolation {
            file_path: file_path.to_string(),
            line_number: 1,
            secret_type: "Environment File (.env)".to_string(),
            masked_snippet: mask_secret_snippet(file_name),
            entropy_score: 0.0,
            suggestion: "Добавьте .env в .gitignore и не фиксируйте его в репозитории.".to_string(),
        });
    }

    if lower_name.ends_with(".pem")
        || lower_name.ends_with(".key")
        || lower_name.contains("id_rsa")
        || lower_name.contains("id_ed25519")
    {
        return Some(SecretDetectionViolation {
            file_path: file_path.to_string(),
            line_number: 1,
            secret_type: "Private Key / Certificate".to_string(),
            masked_snippet: mask_secret_snippet(file_name),
            entropy_score: 0.0,
            suggestion: "Ключи и сертификаты не должны храниться в Git. Перенесите их в защищенное хранилище.".to_string(),
        });
    }

    None
}

fn cached_regex<'a>(
    cell: &'a OnceLock<Option<regex::Regex>>,
    pattern: &str,
) -> Option<&'a regex::Regex> {
    cell.get_or_init(|| regex::Regex::new(pattern).ok())
        .as_ref()
}

/// Scans a text line against well-known API token signatures (Rule 04: zero unwrap).
pub fn scan_line_for_patterns(line: &str) -> Option<(&'static str, String, &'static str)> {
    static OPENAI_RE: OnceLock<Option<regex::Regex>> = OnceLock::new();
    static GITHUB_RE: OnceLock<Option<regex::Regex>> = OnceLock::new();
    static AWS_RE: OnceLock<Option<regex::Regex>> = OnceLock::new();
    static PRIVKEY_RE: OnceLock<Option<regex::Regex>> = OnceLock::new();
    static JWT_RE: OnceLock<Option<regex::Regex>> = OnceLock::new();

    let rules: [(&OnceLock<Option<regex::Regex>>, &str, &str, &str); 5] = [
        (
            &OPENAI_RE,
            r"sk-[a-zA-Z0-9_\-]{20,}",
            "OpenAI / Anthropic API Key",
            "Удалите ключ API и используйте переменные окружения или системный keyring.",
        ),
        (
            &GITHUB_RE,
            r"(ghp|gho|ghu|ghs|ghr)_[a-zA-Z0-9]{36}",
            "GitHub Personal Access Token",
            "Отозовите скомпрометированный токен GitHub и добавьте его в секреты среды.",
        ),
        (
            &AWS_RE,
            r"AKIA[0-9A-Z]{16}",
            "AWS Access Key ID",
            "Исключите AWS Access Key и настройте AWS IAM роли или файл credentials.",
        ),
        (
            &PRIVKEY_RE,
            r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY",
            "Private RSA / SSH Key",
            "Приватные криптографические ключи запрещено хранить в репозитории.",
        ),
        (
            &JWT_RE,
            r"eyJ[a-zA-Z0-9_\-]{10,}\.[a-zA-Z0-9_\-]{10,}\.[a-zA-Z0-9_\-]+",
            "JSON Web Token (JWT)",
            "JWT содержит аутентификационные клеймы. Не фиксируйте токены сессий в Git.",
        ),
    ];

    for (cell, pattern, secret_type, suggestion) in rules {
        if let Some(matched) = cached_regex(cell, pattern).and_then(|re| re.find(line)) {
            return Some((secret_type, matched.as_str().to_string(), suggestion));
        }
    }
    None
}

/// Scans generic key-value assignments and validates entropy score.
pub fn scan_line_for_entropy_secret(
    line: &str,
) -> Option<(&'static str, String, &'static str, f32)> {
    static ASSIGNMENT_RE: OnceLock<Option<regex::Regex>> = OnceLock::new();
    let pattern = r#"(?i)(api[_-]?key|secret|password|passwd|token|private[_-]?key)\s*[:=]\s*['"]?([a-zA-Z0-9_\-+/=]{20,})['"]?"#;
    let re = cached_regex(&ASSIGNMENT_RE, pattern)?;
    let secret_val = re.captures(line)?.get(2)?.as_str();
    let entropy = calculate_shannon_entropy(secret_val);
    if entropy > 4.5 {
        return Some((
            "High-Entropy Secret / Password",
            secret_val.to_string(),
            "Обнаружена подозрительная строка с высокой энтропией. Проверьте отсутствие секретов.",
            entropy,
        ));
    }
    None
}

/// Scans single text line for secrets by regex and Shannon entropy.
pub fn scan_line_for_secrets(
    file_path: &str,
    line_no: usize,
    line: &str,
) -> Option<SecretDetectionViolation> {
    if let Some((secret_type, matched, suggestion)) = scan_line_for_secrets_inner(line) {
        let entropy = calculate_shannon_entropy(&matched);
        return Some(SecretDetectionViolation {
            file_path: file_path.to_string(),
            line_number: line_no,
            secret_type: secret_type.to_string(),
            masked_snippet: mask_secret_snippet(&matched),
            entropy_score: (entropy * 100.0).round() / 100.0,
            suggestion: suggestion.to_string(),
        });
    }
    None
}

fn scan_line_for_secrets_inner(line: &str) -> Option<(&'static str, String, &'static str)> {
    if let Some(found) = scan_line_for_patterns(line) {
        return Some(found);
    }
    scan_line_for_entropy_secret(line).map(|(kind, val, hint, _)| (kind, val, hint))
}

fn collect_diff_secret_violations(diff: &git2::Diff<'_>) -> Vec<SecretDetectionViolation> {
    let mut violations = Vec::new();
    let mut scanned_files = HashSet::new();

    for delta in diff.deltas() {
        if delta.status() == git2::Delta::Deleted {
            continue;
        }
        let Some(new_path) = delta.new_file().path().and_then(|p| p.to_str()) else {
            continue;
        };
        if scanned_files.insert(new_path.to_string()) {
            if let Some(v) = check_sensitive_filename(new_path) {
                violations.push(v);
            }
        }
    }

    let _ = diff.print(git2::DiffFormat::Patch, |delta, _hunk, line| {
        if line.origin() != '+' {
            return true;
        }
        let current_file = delta
            .new_file()
            .path()
            .and_then(|p| p.to_str())
            .unwrap_or_default();
        if let Ok(line_text) = std::str::from_utf8(line.content()) {
            let line_no = line.new_lineno().unwrap_or(1) as usize;
            if let Some(v) = scan_line_for_secrets(current_file, line_no, line_text) {
                violations.push(v);
            }
        }
        true
    });

    violations
}

/// Scans staged git diff in-memory for potential secret leaks (<= 15 ms budget).
pub fn scan_staged_diff_impl(repo: &git2::Repository) -> Result<PreCommitShieldResult, String> {
    let start_time = std::time::Instant::now();
    let index = repo
        .index()
        .map_err(|e| format!("Не удалось прочесть индекс: {e}"))?;
    let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());

    let mut opts = git2::DiffOptions::new();
    opts.show_untracked_content(false);
    let diff = repo
        .diff_tree_to_index(head_tree.as_ref(), Some(&index), Some(&mut opts))
        .map_err(|e| format!("Не удалось сформировать staged diff: {e}"))?;

    let violations = collect_diff_secret_violations(&diff);
    let scan_time_micros = start_time.elapsed().as_micros() as u64;
    let is_allowed = violations.is_empty();

    Ok(PreCommitShieldResult {
        is_allowed,
        violations,
        scan_time_micros,
    })
}

fn find_active_remote(repo: &git2::Repository) -> Result<(String, String), String> {
    let remotes = repo
        .remotes()
        .map_err(|e| format!("Не удалось получить список remote: {e}"))?;
    if remotes.is_empty() {
        return Err("В репозитории не настроены удаленные серверы (remote).".to_string());
    }
    let remote_name = remotes
        .iter()
        .flatten()
        .find(|name| *name == "origin")
        .unwrap_or_else(|| remotes.get(0).unwrap_or("origin"))
        .to_string();

    let remote = repo
        .find_remote(&remote_name)
        .map_err(|e| format!("Удаленный репозиторий {remote_name} не найден: {e}"))?;
    let remote_url = remote
        .url()
        .or_else(|| remote.pushurl())
        .unwrap_or("unknown")
        .to_string();
    Ok((remote_name, remote_url))
}

fn resolve_current_branch_name(repo: &git2::Repository) -> String {
    match repo.head() {
        Ok(h) => h.shorthand().unwrap_or("main").to_string(),
        Err(_) => repo
            .find_reference("HEAD")
            .ok()
            .and_then(|r| r.symbolic_target().map(|s| s.replace("refs/heads/", "")))
            .unwrap_or_else(|| "main".to_string()),
    }
}

fn ensure_has_commits(repo: &git2::Repository) -> Result<(), String> {
    if repo.head().and_then(|h| h.peel_to_commit()).is_err() {
        return Err("Нет коммитов для отправки. Сначала создайте хотя бы один коммит.".to_string());
    }
    Ok(())
}

fn validate_cli_ref_arg(value: &str, label: &str) -> Result<(), String> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.starts_with('-') {
        return Err(format!("Некорректное имя {label}: '{value}'"));
    }
    Ok(())
}

fn collect_local_branch_names(repo: &git2::Repository) -> Result<Vec<String>, String> {
    let branches = repo
        .branches(Some(git2::BranchType::Local))
        .map_err(|e| format!("Не удалось получить список локальных веток: {e}"))?;
    let current = resolve_current_branch_name(repo);
    let mut names = Vec::new();
    for (branch, _) in branches.flatten() {
        if let Ok(Some(name)) = branch.name() {
            names.push(name.to_string());
        }
    }
    names.sort_by(|a, b| (a != &current).cmp(&(b != &current)).then_with(|| a.cmp(b)));
    if names.is_empty() {
        names.push(current);
    }
    Ok(names)
}

fn branch_needs_upstream(repo: &git2::Repository, branch_name: &str) -> bool {
    match repo.find_branch(branch_name, git2::BranchType::Local) {
        Ok(local_branch) => local_branch.upstream().is_err(),
        Err(_) => true,
    }
}

fn resolve_branch_oid(repo: &git2::Repository, branch_name: &str) -> Option<git2::Oid> {
    repo.find_branch(branch_name, git2::BranchType::Local)
        .ok()
        .and_then(|b| b.get().peel_to_commit().ok().map(|c| c.id()))
        .or_else(|| {
            repo.head()
                .ok()
                .and_then(|h| h.peel_to_commit().ok().map(|c| c.id()))
        })
}

fn count_outgoing_commits_for_branches(
    repo: &git2::Repository,
    remote_name: &str,
    branches: &[String],
) -> usize {
    let mut outgoing_oids = HashSet::new();
    let remote_glob = format!("refs/remotes/{remote_name}/*");

    for branch_name in branches {
        let Some(local_oid) = resolve_branch_oid(repo, branch_name) else {
            continue;
        };
        let Ok(mut revwalk) = repo.revwalk() else {
            continue;
        };
        let remote_ref = format!("refs/remotes/{remote_name}/{branch_name}");
        if let Ok(remote_oid) = repo.refname_to_id(&remote_ref) {
            if local_oid == remote_oid {
                continue;
            }
            let _ = revwalk.hide(remote_oid);
        } else {
            let _ = revwalk.hide_glob(&remote_glob);
        }
        if revwalk.push(local_oid).is_ok() {
            outgoing_oids.extend(revwalk.flatten());
        }
    }

    outgoing_oids.len()
}

fn scan_commit_for_pre_push_secrets(
    repo: &git2::Repository,
    commit: &git2::Commit<'_>,
) -> Result<(), String> {
    let commit_tree = commit
        .tree()
        .map_err(|e| format!("Не удалось прочитать дерево коммита: {e}"))?;
    let parent_tree = commit.parent(0).ok().and_then(|p| p.tree().ok());
    let diff = repo
        .diff_tree_to_tree(parent_tree.as_ref(), Some(&commit_tree), None)
        .map_err(|e| format!("Не удалось вычислить diff коммита для проверки секретов: {e}"))?;

    if let Some(v) = collect_diff_secret_violations(&diff).into_iter().next() {
        return Err(format!(
            "PRE_PUSH_SECRET_LEAK: Обнаружен секрет перед отправкой в удаленный репозиторий ({} в {}:{}, {}). {}",
            v.secret_type, v.file_path, v.line_number, v.masked_snippet, v.suggestion
        ));
    }
    Ok(())
}

fn scan_outgoing_commits_for_secrets(
    repo: &git2::Repository,
    remote_name: &str,
    branches: &[String],
) -> Result<(), String> {
    let mut revwalk = repo
        .revwalk()
        .map_err(|e| format!("Не удалось инициализировать обход коммитов: {e}"))?;
    let _ = revwalk.hide_glob(&format!("refs/remotes/{remote_name}/*"));

    let mut pushed_any = false;
    for branch_name in branches {
        if let Some(oid) = resolve_branch_oid(repo, branch_name) {
            if revwalk.push(oid).is_ok() {
                pushed_any = true;
            }
        }
    }
    if !pushed_any {
        return Ok(());
    }

    for oid in revwalk.flatten() {
        if let Ok(commit) = repo.find_commit(oid) {
            scan_commit_for_pre_push_secrets(repo, &commit)?;
        }
    }
    Ok(())
}

fn ensure_push_preconditions(
    repo: &git2::Repository,
    remote_name: &str,
    branches: &[String],
) -> Result<(), String> {
    ensure_has_commits(repo)?;
    validate_cli_ref_arg(remote_name, "remote")?;
    for branch_name in branches {
        validate_cli_ref_arg(branch_name, "ветки")?;
    }
    scan_outgoing_commits_for_secrets(repo, remote_name, branches)
}

fn estimate_push_bytes(outgoing_count: usize, sets_upstream: bool) -> u64 {
    if outgoing_count > 0 {
        ((outgoing_count as u64) * 1024).max(512)
    } else if sets_upstream {
        512
    } else {
        0
    }
}

/// Prepares remote sync confirmation payload with target branches, upstream status, and Pre-Push scan.
pub fn prepare_remote_sync_impl(
    repo: &git2::Repository,
    operation: &str,
) -> Result<RemoteSyncConfirmation, String> {
    if !matches!(operation, "push" | "push_all" | "pull" | "fetch") {
        return Err(format!("Неизвестная операция синхронизации: {operation}"));
    }

    let (remote_name, remote_url) = find_active_remote(repo)?;
    let is_github = is_github_remote_url(&remote_url);
    let branch = resolve_current_branch_name(repo);

    let (branches_to_push, outgoing_commits_count, payload_bytes_estimate, sets_upstream) =
        match operation {
            "push" => {
                let branches = vec![branch.clone()];
                ensure_push_preconditions(repo, &remote_name, &branches)?;
                let needs_upstream = branch_needs_upstream(repo, &branch);
                let outgoing = count_outgoing_commits_for_branches(repo, &remote_name, &branches);
                let bytes = estimate_push_bytes(outgoing, needs_upstream);
                (branches, outgoing, bytes, needs_upstream)
            }
            "push_all" => {
                ensure_has_commits(repo)?;
                let branches = collect_local_branch_names(repo)?;
                ensure_push_preconditions(repo, &remote_name, &branches)?;
                let needs_upstream = branches.iter().any(|b| branch_needs_upstream(repo, b));
                let outgoing = count_outgoing_commits_for_branches(repo, &remote_name, &branches);
                let bytes = estimate_push_bytes(outgoing, needs_upstream);
                (branches, outgoing, bytes, needs_upstream)
            }
            _ => (Vec::new(), 0, 1024, false),
        };

    Ok(RemoteSyncConfirmation {
        remote_name,
        remote_url,
        target_branch: branch,
        outgoing_commits_count,
        payload_bytes_estimate,
        is_github,
        branches_to_push,
        sets_upstream,
    })
}

pub fn format_git_cli_error(operation: &str, stderr: &str, stdout: &str) -> String {
    let details = if stderr.is_empty() { stdout } else { stderr };
    let lower = details.to_lowercase();

    if lower.contains("hash algorithm") {
        return format!(
            "Несовпадение формата Git (SHA-1 vs SHA-256): локальный и удаленный репозиторий на GitHub используют разные алгоритмы хеширования. Создайте репозиторий на GitHub с форматом SHA-1: {details}"
        );
    }
    if lower.contains("authentication failed")
        || lower.contains("permission to")
        || lower.contains("denied to")
        || lower.contains("could not read username")
        || lower.contains("terminal prompts disabled")
    {
        return format!(
            "Ошибка авторизации Git / GitHub (Git Credential Manager). Проверьте доступ к репозиторию: {details}"
        );
    }
    if lower.contains("non-fast-forward")
        || lower.contains("fetch first")
        || lower.contains("[rejected]")
    {
        return format!(
            "Отправка отклонена удаленным сервером (ветка отстает). Сначала выполните Pull: {details}"
        );
    }
    if lower.contains("repository not found") {
        return format!(
            "Удаленный репозиторий не найден. Проверьте правильность URL и права доступа: {details}"
        );
    }
    if lower.contains("not possible to fast-forward") || lower.contains("diverging branches") {
        return format!(
            "Быстрое слияние (--ff-only) невозможно: локальная и удаленная ветки разошлись: {details}"
        );
    }
    format!("Ошибка выполнения git {operation}: {details}")
}

fn run_system_git_command(
    workdir: &Path,
    args: &[&str],
    operation_label: &str,
) -> Result<u64, String> {
    let mut cmd = Command::new("git");
    cmd.args(args)
        .current_dir(workdir)
        .stdin(Stdio::null())
        .env("GIT_TERMINAL_PROMPT", "0");

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = cmd
        .output()
        .map_err(|e| format!("Не удалось запустить системный git ({operation_label}): {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        return Err(format_git_cli_error(operation_label, &stderr, &stdout));
    }

    Ok((output.stdout.len() + output.stderr.len()) as u64)
}

fn perform_cli_pull(
    repo: &git2::Repository,
    workdir: &Path,
    remote_name: &str,
    branch: &str,
) -> Result<SyncOperationResult, String> {
    validate_cli_ref_arg(branch, "ветки")?;
    let mut bytes = run_system_git_command(workdir, &["fetch", "--prune", remote_name], "fetch")?;
    let remote_ref_path = format!("refs/remotes/{remote_name}/{branch}");

    if repo.find_reference(&remote_ref_path).is_ok() {
        if repo.head().and_then(|h| h.peel_to_commit()).is_ok() {
            let remote_short = format!("{remote_name}/{branch}");
            bytes +=
                run_system_git_command(workdir, &["merge", "--ff-only", &remote_short], "pull")?;
        } else {
            bytes += run_system_git_command(
                workdir,
                &["pull", "--ff-only", remote_name, branch],
                "pull",
            )?;
        }
    }

    Ok(SyncOperationResult {
        success: true,
        operation: "pull".to_string(),
        transferred_bytes: bytes,
        error_message: None,
    })
}

fn perform_cli_push(
    repo: &git2::Repository,
    workdir: &Path,
    remote_name: &str,
    branch: &str,
) -> Result<SyncOperationResult, String> {
    let branches = vec![branch.to_string()];
    ensure_push_preconditions(repo, remote_name, &branches)?;
    let bytes = run_system_git_command(
        workdir,
        &["push", "--porcelain", "--set-upstream", remote_name, branch],
        "push",
    )?;
    Ok(SyncOperationResult {
        success: true,
        operation: "push".to_string(),
        transferred_bytes: bytes.max(512),
        error_message: None,
    })
}

fn perform_cli_push_all(
    repo: &git2::Repository,
    workdir: &Path,
    remote_name: &str,
) -> Result<SyncOperationResult, String> {
    ensure_has_commits(repo)?;
    let branches = collect_local_branch_names(repo)?;
    ensure_push_preconditions(repo, remote_name, &branches)?;
    let bytes = run_system_git_command(
        workdir,
        &[
            "push",
            "--porcelain",
            "--set-upstream",
            "--all",
            remote_name,
        ],
        "push --all",
    )?;
    Ok(SyncOperationResult {
        success: true,
        operation: "push_all".to_string(),
        transferred_bytes: bytes.max(512),
        error_message: None,
    })
}

fn perform_cli_fetch(workdir: &Path, remote_name: &str) -> Result<SyncOperationResult, String> {
    let bytes = run_system_git_command(workdir, &["fetch", "--prune", remote_name], "fetch")?;
    Ok(SyncOperationResult {
        success: true,
        operation: "fetch".to_string(),
        transferred_bytes: bytes,
        error_message: None,
    })
}

/// Executes remote Git synchronization via system Git + GCM only if user consent is explicitly provided.
pub fn execute_remote_sync_impl(
    repo: &git2::Repository,
    operation: &str,
    consent_given: bool,
) -> Result<SyncOperationResult, String> {
    if !consent_given {
        return Err(
            "Сетевая синхронизация заблокирована: отсутствует подтверждение пользователя (Air-Gapped Shield)"
                .to_string(),
        );
    }

    let workdir = repo
        .workdir()
        .ok_or_else(|| "Операция синхронизации недоступна для bare-репозитория".to_string())?;
    let (remote_name, _) = find_active_remote(repo)?;
    validate_cli_ref_arg(&remote_name, "remote")?;
    let branch = resolve_current_branch_name(repo);

    match operation {
        "push" => perform_cli_push(repo, workdir, &remote_name, &branch),
        "push_all" => perform_cli_push_all(repo, workdir, &remote_name),
        "fetch" => perform_cli_fetch(workdir, &remote_name),
        "pull" => perform_cli_pull(repo, workdir, &remote_name, &branch),
        other => Err(format!("Неизвестная операция синхронизации: {other}")),
    }
}

// -----------------------------------------------------------------------------
// Tauri Commands (Rule 12: no std::env::current_dir fallback)
// -----------------------------------------------------------------------------

fn open_shield_repo(
    app: &AppHandle,
    project_id: Option<String>,
) -> Result<git2::Repository, String> {
    ensure_git_owner_validation_disabled();
    let path = resolve_active_project_path(app, project_id)?;
    git2::Repository::discover(&path).map_err(|e| format!("Репозиторий Git не найден: {e}"))
}

#[tauri::command]
pub async fn cmd_shield_scan_staged_diff(
    app: AppHandle,
    project_id: Option<String>,
) -> Result<PreCommitShieldResult, String> {
    let repo = open_shield_repo(&app, project_id)?;
    scan_staged_diff_impl(&repo)
}

#[tauri::command]
pub async fn cmd_shield_prepare_remote_sync(
    app: AppHandle,
    project_id: Option<String>,
    operation: String,
) -> Result<RemoteSyncConfirmation, String> {
    let repo = open_shield_repo(&app, project_id)?;
    prepare_remote_sync_impl(&repo, &operation)
}

#[tauri::command]
pub async fn cmd_shield_execute_remote_sync(
    app: AppHandle,
    project_id: Option<String>,
    operation: String,
    consent_given: bool,
) -> Result<SyncOperationResult, String> {
    let repo = open_shield_repo(&app, project_id)?;
    execute_remote_sync_impl(&repo, &operation, consent_given)
}
