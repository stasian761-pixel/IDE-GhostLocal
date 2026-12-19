use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use tauri::{AppHandle, Manager};

use crate::commands::git_graph::{checkout_ref_impl, get_branches_impl};
use crate::commands::git_merge::merge_branch_impl;
use crate::commands::git_staging::{ensure_git_owner_validation_disabled, get_status_impl};
use crate::storage::db_manager::DatabaseManager;
use crate::supervisor::configure_hidden_std_command;

/// Data transfer object for a Git commit summary.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitDto {
    pub hash: String,
    pub short_hash: String,
    pub message: String,
    pub author: String,
    pub date: String,
}

/// Data transfer object containing Git branch and commit telemetry.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitBranchesInfoDto {
    pub current_branch: String,
    pub branches: Vec<String>,
    pub dirty_count: usize,
    pub commits: Vec<GitCommitDto>,
}

/// Data transfer object for Git command execution outcome.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitActionResultDto {
    pub success: bool,
    pub message: String,
    pub action: String,
}

/// Formats commit UNIX timestamp into concise human-readable relative string (Rule 13).
fn format_commit_date(timestamp_secs: i64) -> String {
    let now = chrono::Utc::now().timestamp();
    let diff = (now - timestamp_secs).max(0);
    if diff < 60 {
        "только что".to_string()
    } else if diff < 3600 {
        format!("{} мин назад", diff / 60)
    } else if diff < 86_400 {
        format!("{} ч назад", diff / 3600)
    } else if diff < 2_592_000 {
        format!("{} дн назад", diff / 86_400)
    } else {
        chrono::DateTime::from_timestamp(timestamp_secs, 0)
            .map(|dt| dt.format("%Y-%m-%d").to_string())
            .unwrap_or_default()
    }
}

/// Collects up to `limit` recent commits reachable from HEAD using libgit2 revwalk (Rule 13).
fn collect_recent_commits(repo: &git2::Repository, limit: usize) -> Vec<GitCommitDto> {
    let mut revwalk = match repo.revwalk() {
        Ok(rw) => rw,
        Err(_) => return Vec::new(),
    };
    let _ = revwalk.set_sorting(git2::Sort::TIME);
    if revwalk.push_head().is_err() {
        return Vec::new();
    }

    let mut commits = Vec::new();
    for oid in revwalk.take(limit).flatten() {
        if let Ok(commit) = repo.find_commit(oid) {
            let hash = oid.to_string();
            let short_hash: String = hash.chars().take(7).collect();
            commits.push(GitCommitDto {
                hash,
                short_hash,
                message: commit.summary().unwrap_or("").to_string(),
                author: commit.author().name().unwrap_or("Unknown").to_string(),
                date: format_commit_date(commit.time().seconds()),
            });
        }
    }
    commits
}

/// Collects branch list, current branch, dirty count, and recent commits via libgit2 (Rule 13).
pub fn get_branches_info_impl(path: &Path) -> Result<GitBranchesInfoDto, String> {
    ensure_git_owner_validation_disabled();
    let repo =
        git2::Repository::discover(path).map_err(|e| format!("Репозиторий Git не найден: {e}"))?;
    let status = get_status_impl(path)?;
    let dirty_count =
        status.staged_files.len() + status.unstaged_files.len() + status.untracked_files.len();

    let branch_items = get_branches_impl(&repo)?;
    let mut branches: Vec<String> = branch_items
        .iter()
        .filter(|b| !b.is_remote)
        .map(|b| b.name.clone())
        .collect();

    let current_branch = status
        .current_branch
        .filter(|b| !b.is_empty())
        .or_else(|| {
            branch_items
                .iter()
                .find(|b| b.is_current_head)
                .map(|b| b.name.clone())
        })
        .unwrap_or_else(|| "HEAD".to_string());

    if branches.is_empty() {
        branches.push(current_branch.clone());
    }

    let commits = collect_recent_commits(&repo, 5);
    Ok(GitBranchesInfoDto {
        current_branch,
        branches,
        dirty_count,
        commits,
    })
}

/// Switches active Git branch via libgit2 (Rule 13).
pub fn checkout_branch_impl(path: &Path, branch: &str) -> Result<String, String> {
    ensure_git_owner_validation_disabled();
    let repo =
        git2::Repository::discover(path).map_err(|e| format!("Репозиторий Git не найден: {e}"))?;
    checkout_ref_impl(&repo, branch)?;
    Ok(format!("Ветка переключена на {branch}"))
}

/// Executes a remote Git CLI command (`pull` / `push`) preserving credential helpers (Rule 13).
fn run_git_cli_command(
    path: &Path,
    action: &str,
    empty_ok_msg: &str,
    prefix: &str,
) -> Result<GitActionResultDto, String> {
    let mut cmd = Command::new("git");
    cmd.arg(action).current_dir(path);
    let output = configure_hidden_std_command(&mut cmd)
        .output()
        .map_err(|e| format!("Не удалось запустить git {action}: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();

    let message = if output.status.success() {
        if stdout.is_empty() {
            empty_ok_msg.to_string()
        } else {
            stdout
        }
    } else {
        let details = if stderr.is_empty() { stdout } else { stderr };
        format!("{prefix}: {details}")
    };

    Ok(GitActionResultDto {
        success: output.status.success(),
        message,
        action: action.to_string(),
    })
}

/// Executes Git action (`pull`, `push`, `merge`) on target repository path (Rule 13).
pub fn execute_git_action_impl(
    path: &Path,
    action: &str,
    target_branch: Option<&str>,
) -> Result<GitActionResultDto, String> {
    match action {
        "pull" => run_git_cli_command(
            path,
            "pull",
            "Изменения успешно получены (Already up to date)",
            "Git pull",
        ),
        "push" => run_git_cli_command(
            path,
            "push",
            "Ветка успешно отправлена в remote",
            "Git push",
        ),
        "merge" => {
            let branch = target_branch
                .map(str::trim)
                .filter(|b| !b.is_empty())
                .ok_or_else(|| "Ветка для слияния не указана".to_string())?;
            ensure_git_owner_validation_disabled();
            let repo = git2::Repository::discover(path)
                .map_err(|e| format!("Репозиторий Git не найден: {e}"))?;
            match merge_branch_impl(&repo, branch) {
                Ok(res) => Ok(GitActionResultDto {
                    success: res.success,
                    message: res.message,
                    action: "merge".to_string(),
                }),
                Err(err) => Ok(GitActionResultDto {
                    success: false,
                    message: err,
                    action: "merge".to_string(),
                }),
            }
        }
        other => Err(format!("Неизвестная операция Git: {other}")),
    }
}

/// Resolves active project path without falling back to std::env::current_dir() (Rule 12).
pub(crate) fn resolve_active_project_path(
    app: &AppHandle,
    project_path: Option<String>,
) -> Result<PathBuf, String> {
    if let Some(p) = project_path.filter(|s| !s.trim().is_empty()) {
        return Ok(PathBuf::from(p));
    }
    app.try_state::<Arc<DatabaseManager>>()
        .and_then(|db| db.active_project_dir())
        .ok_or_else(|| "Путь к проекту не указан".to_string())
}

/// Fetches branch names, dirty status, and recent commit history for the project.
#[tauri::command]
pub async fn cmd_git_get_branches_info(
    app: AppHandle,
    project_path: Option<String>,
) -> Result<GitBranchesInfoDto, String> {
    let path = resolve_active_project_path(&app, project_path)?;
    get_branches_info_impl(&path)
}

/// Switches active Git branch via libgit2.
#[tauri::command]
pub async fn cmd_git_checkout_branch(
    app: AppHandle,
    project_path: Option<String>,
    branch: String,
) -> Result<String, String> {
    let path = resolve_active_project_path(&app, project_path)?;
    checkout_branch_impl(&path, &branch)
}

/// Executes Git actions (pull, push, merge) on the active repository.
#[tauri::command]
pub async fn cmd_git_action(
    app: AppHandle,
    project_path: Option<String>,
    action: String,
    target_branch: Option<String>,
) -> Result<GitActionResultDto, String> {
    let path = resolve_active_project_path(&app, project_path)?;
    execute_git_action_impl(&path, &action, target_branch.as_deref())
}
