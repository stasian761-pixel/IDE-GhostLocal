use git2::{BranchType, Oid, Repository};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;
use tauri::AppHandle;

use crate::commands::git_ops::resolve_active_project_path;
use crate::commands::git_staging::ensure_git_owner_validation_disabled;

/// Node in topological Git commit history graph (TASK-028 / FEAT-SCR09-019).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitGraphNode {
    pub sha: String,
    pub short_sha: String,
    pub parents: Vec<String>,
    pub author_name: String,
    pub author_email: String,
    pub author_timestamp: i64,
    pub summary: String,
    pub branch_labels: Vec<String>,
    pub tag_labels: Vec<String>,
    pub is_head: bool,
    pub lane_index: usize,
    pub passes_through: Vec<usize>,
}

/// Branch metadata with ahead/behind counts (TASK-028 / FEAT-SCR09-019).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BranchItem {
    pub name: String,
    pub is_remote: bool,
    pub is_current_head: bool,
    pub tip_sha: String,
    pub ahead_count: usize,
    pub behind_count: usize,
}

/// Git stash entry (TASK-028 / FEAT-SCR09-019).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StashItem {
    pub index: usize,
    pub message: String,
    pub commit_sha: String,
    pub created_at: i64,
}

/// Configured Git remote metadata with GitHub provider flag (FEAT-SCR09-019 / FEAT-SCR09-021).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitRemoteItem {
    pub name: String,
    pub url: String,
    pub is_github: bool,
}

/// File change diff in a commit (TASK-028 / FEAT-SCR09-019).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitFileDiff {
    pub path: String,
    pub status: String,
    pub additions: usize,
    pub deletions: usize,
}

/// Detailed commit metadata and changed files (TASK-028 / FEAT-SCR09-019).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitDetails {
    pub sha: String,
    pub message: String,
    pub author: String,
    pub timestamp: i64,
    pub files: Vec<CommitFileDiff>,
    pub stats: (usize, usize),
}

/// Paginated commit history page (TASK-028 / FEAT-SCR09-019).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitHistoryPage {
    pub nodes: Vec<CommitGraphNode>,
    pub total_count: usize,
    pub has_more: bool,
}

/// Container for reference labels mapped to commit OIDs.
#[derive(Debug, Clone, Default)]
pub struct RepoReferenceLabels {
    pub branch_labels: HashMap<Oid, Vec<String>>,
    pub tag_labels: HashMap<Oid, Vec<String>>,
    pub head_oid: Option<Oid>,
}

// -----------------------------------------------------------------------------
// Pure Implementation Functions (Testable without AppHandle)
// -----------------------------------------------------------------------------

/// Sanitizes a branch name by trimming and replacing spaces/invalid characters with hyphens.
pub fn sanitize_branch_name(name: &str) -> String {
    let mut sanitized = name.trim().replace(' ', "-");
    let invalid_chars = ['~', '^', ':', '?', '*', '[', '\\', '@'];
    for c in invalid_chars {
        sanitized = sanitized.replace(c, "-");
    }
    while sanitized.contains("//") {
        sanitized = sanitized.replace("//", "/");
    }
    while sanitized.contains("..") {
        sanitized = sanitized.replace("..", "-");
    }
    sanitized.trim_matches('/').trim_matches('.').to_string()
}

/// Validates branch name according to git ref naming conventions (Rule 10).
pub fn validate_branch_name(name: &str) -> Result<(), String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Имя ветки не может быть пустым".to_string());
    }
    if trimmed.starts_with('/') || trimmed.ends_with('/') || trimmed.ends_with(".lock") {
        return Err(
            "Имя ветки не может начинаться или заканчиваться на '/' или '.lock'".to_string(),
        );
    }
    if trimmed.contains("..") || trimmed.contains("//") {
        return Err("Имя ветки не может содержать '..' или '//'".to_string());
    }
    let invalid_chars = [' ', '~', '^', ':', '?', '*', '[', '\\', '@'];
    if trimmed.chars().any(|c| invalid_chars.contains(&c)) {
        return Err(
            "Имя ветки содержит недопустимые спецсимволы (пробелы, ~, ^, :, ?, *, [, \\, @)"
                .to_string(),
        );
    }
    Ok(())
}

/// Collects branch and tag labels mapping for each commit OID (Rule 13).
pub fn collect_reference_labels(repo: &Repository) -> RepoReferenceLabels {
    let mut branch_labels: HashMap<Oid, Vec<String>> = HashMap::new();
    let mut tag_labels: HashMap<Oid, Vec<String>> = HashMap::new();

    // Map branches
    if let Ok(branches) = repo.branches(None) {
        for (branch, _branch_type) in branches.flatten() {
            if let Ok(Some(name)) = branch.name() {
                let label = name.to_string();
                if let Ok(target) = branch.get().peel_to_commit() {
                    branch_labels.entry(target.id()).or_default().push(label);
                }
            }
        }
    }

    // Map tags
    if let Ok(tag_names) = repo.tag_names(None) {
        for tag_name in tag_names.iter().flatten() {
            if let Ok(reference) = repo.find_reference(&format!("refs/tags/{tag_name}")) {
                if let Ok(target) = reference.peel_to_commit() {
                    tag_labels
                        .entry(target.id())
                        .or_default()
                        .push(tag_name.to_string());
                }
            }
        }
    }

    let head_oid = repo
        .head()
        .ok()
        .and_then(|h| h.peel_to_commit().ok().map(|c| c.id()));

    RepoReferenceLabels {
        branch_labels,
        tag_labels,
        head_oid,
    }
}

/// Assigns a lane index and determines transit lines for a commit node (Rule 13).
pub fn assign_commit_lane(
    active_lanes: &mut Vec<Option<Oid>>,
    oid: Oid,
    parent_oids: &[Oid],
) -> (usize, Vec<usize>) {
    let lane_index = match active_lanes.iter().position(|l| *l == Some(oid)) {
        Some(pos) => pos,
        None => match active_lanes.iter().position(|l| l.is_none()) {
            Some(pos) => {
                active_lanes[pos] = Some(oid);
                pos
            }
            None => {
                active_lanes.push(Some(oid));
                active_lanes.len() - 1
            }
        },
    };

    let passes_through: Vec<usize> = active_lanes
        .iter()
        .enumerate()
        .filter_map(|(i, lane)| {
            if lane.is_some() && i != lane_index {
                Some(i)
            } else {
                None
            }
        })
        .collect();

    if parent_oids.is_empty() {
        active_lanes[lane_index] = None;
    } else {
        active_lanes[lane_index] = Some(parent_oids[0]);
        for merge_parent in &parent_oids[1..] {
            if !active_lanes.contains(&Some(*merge_parent)) {
                match active_lanes.iter().position(|l| l.is_none()) {
                    Some(empty_slot) => active_lanes[empty_slot] = Some(*merge_parent),
                    None => active_lanes.push(Some(*merge_parent)),
                }
            }
        }
    }

    while active_lanes.last() == Some(&None) {
        active_lanes.pop();
    }

    (lane_index, passes_through)
}

/// Computes lanes and topological nodes for repository commits (Rule 13).
pub fn get_commit_graph_impl(
    repo: &Repository,
    skip: usize,
    max_count: usize,
) -> Result<CommitHistoryPage, String> {
    let mut revwalk = repo
        .revwalk()
        .map_err(|e| format!("Ошибка создания git revwalk: {e}"))?;

    revwalk
        .set_sorting(git2::Sort::TOPOLOGICAL | git2::Sort::TIME)
        .map_err(|e| format!("Ошибка настройки сортировки revwalk: {e}"))?;

    let _ = revwalk.push_glob("refs/heads/*");
    let _ = revwalk.push_glob("refs/remotes/*");
    let _ = revwalk.push_head();

    let all_oids: Vec<Oid> = revwalk.filter_map(|res| res.ok()).collect();
    let total_count = all_oids.len();
    let ref_labels = collect_reference_labels(repo);

    let mut active_lanes: Vec<Option<Oid>> = Vec::new();
    let mut nodes: Vec<CommitGraphNode> = Vec::new();

    for (idx, oid) in all_oids.iter().enumerate() {
        let commit = match repo.find_commit(*oid) {
            Ok(c) => c,
            Err(_) => continue,
        };

        let parents: Vec<String> = commit.parent_ids().map(|id| id.to_string()).collect();
        let parent_oids: Vec<Oid> = commit.parent_ids().collect();
        let (lane_index, passes_through) =
            assign_commit_lane(&mut active_lanes, *oid, &parent_oids);

        if idx >= skip && nodes.len() < max_count {
            let author = commit.author();
            let branch_labels = ref_labels
                .branch_labels
                .get(oid)
                .cloned()
                .unwrap_or_default();
            let tag_labels = ref_labels.tag_labels.get(oid).cloned().unwrap_or_default();
            let is_head = ref_labels.head_oid == Some(*oid);

            nodes.push(CommitGraphNode {
                sha: oid.to_string(),
                short_sha: oid.to_string().chars().take(7).collect(),
                parents,
                author_name: author.name().unwrap_or("Unknown").to_string(),
                author_email: author.email().unwrap_or("").to_string(),
                author_timestamp: commit.time().seconds(),
                summary: commit.summary().unwrap_or("").to_string(),
                branch_labels,
                tag_labels,
                is_head,
                lane_index,
                passes_through,
            });
        }
    }

    let has_more = skip + nodes.len() < total_count;

    Ok(CommitHistoryPage {
        nodes,
        total_count,
        has_more,
    })
}

/// Reads symbolic branch name for an unborn HEAD (falls back to "master" like git_staging).
fn read_unborn_head_branch(repo: &Repository) -> String {
    repo.find_reference("HEAD")
        .ok()
        .and_then(|r| {
            r.symbolic_target()
                .map(|t| t.strip_prefix("refs/heads/").unwrap_or(t).to_string())
        })
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "master".to_string())
}

/// Computes ahead/behind commit counts against upstream tracking branch (Rule 13).
fn compute_branch_ahead_behind(repo: &Repository, branch: &git2::Branch<'_>) -> (usize, usize) {
    let Ok(upstream) = branch.upstream() else {
        return (0, 0);
    };
    let Ok(local_c) = branch.get().peel_to_commit() else {
        return (0, 0);
    };
    let Ok(up_c) = upstream.get().peel_to_commit() else {
        return (0, 0);
    };
    repo.graph_ahead_behind(local_c.id(), up_c.id())
        .unwrap_or((0, 0))
}

/// Builds a BranchItem from a git2 branch reference (Rule 13: <= 50 lines).
fn build_branch_item(
    repo: &Repository,
    branch: &git2::Branch<'_>,
    branch_type: BranchType,
) -> Option<BranchItem> {
    let name = branch.name().ok().flatten()?.to_string();
    let is_remote = branch_type == BranchType::Remote;
    let is_current_head = branch.is_head();
    let tip_sha = branch
        .get()
        .peel_to_commit()
        .map(|c| c.id().to_string())
        .unwrap_or_default();

    let (ahead_count, behind_count) = if is_remote {
        (0, 0)
    } else {
        compute_branch_ahead_behind(repo, branch)
    };

    Some(BranchItem {
        name,
        is_remote,
        is_current_head,
        tip_sha,
        ahead_count,
        behind_count,
    })
}

/// Retrieves list of all branches (local and remote) with ahead/behind counts.
pub fn get_branches_impl(repo: &Repository) -> Result<Vec<BranchItem>, String> {
    let mut items = Vec::new();
    let branches = repo
        .branches(None)
        .map_err(|e| format!("Ошибка чтения списка веток: {e}"))?;

    for branch_res in branches {
        let (branch, branch_type) = branch_res.map_err(|e| format!("Ошибка ветки: {e}"))?;
        if let Some(item) = build_branch_item(repo, &branch, branch_type) {
            items.push(item);
        }
    }

    items.sort_by(|a, b| {
        b.is_current_head
            .cmp(&a.is_current_head)
            .then(a.is_remote.cmp(&b.is_remote))
            .then(a.name.cmp(&b.name))
    });

    if items.is_empty() {
        items.push(BranchItem {
            name: read_unborn_head_branch(repo),
            is_remote: false,
            is_current_head: true,
            tip_sha: String::new(),
            ahead_count: 0,
            behind_count: 0,
        });
    }

    Ok(items)
}

/// Resolves target commit from explicit SHA, HEAD, or any existing local branch (Rule 13).
fn resolve_target_commit<'a>(
    repo: &'a Repository,
    target_sha: Option<&str>,
) -> Result<Option<git2::Commit<'a>>, String> {
    if let Some(sha) = target_sha.map(str::trim).filter(|s| !s.is_empty()) {
        let oid = Oid::from_str(sha).map_err(|e| format!("Неверный OID коммита: {e}"))?;
        let commit = repo
            .find_commit(oid)
            .map_err(|e| format!("Коммит {sha} не найден: {e}"))?;
        return Ok(Some(commit));
    }

    if let Ok(commit) = repo.head().and_then(|h| h.peel_to_commit()) {
        return Ok(Some(commit));
    }

    if let Ok(branches) = repo.branches(Some(BranchType::Local)) {
        for (branch, _) in branches.flatten() {
            if let Ok(commit) = branch.get().peel_to_commit() {
                return Ok(Some(commit));
            }
        }
    }

    Ok(None)
}

/// Creates an empty root commit on current symbolic HEAD without touching repo.index() (Rule 13).
fn create_initial_empty_commit<'a>(repo: &'a Repository) -> Result<git2::Commit<'a>, String> {
    let empty_tree_oid = repo
        .treebuilder(None)
        .map_err(|e| format!("Ошибка создания пустого дерева: {e}"))?
        .write()
        .map_err(|e| format!("Ошибка записи пустого дерева: {e}"))?;
    let empty_tree = repo
        .find_tree(empty_tree_oid)
        .map_err(|e| format!("Пустое дерево не найдено: {e}"))?;
    let sig = repo
        .signature()
        .or_else(|_| git2::Signature::now("LocalGhost User", "user@localghost.local"))
        .map_err(|e| format!("Ошибка создания подписи коммита: {e}"))?;

    let commit_oid = repo
        .commit(
            Some("HEAD"),
            &sig,
            &sig,
            "chore: initial empty commit",
            &empty_tree,
            &[],
        )
        .map_err(|e| format!("Не удалось создать начальный коммит: {e}"))?;

    repo.find_commit(commit_oid)
        .map_err(|e| format!("Начальный коммит не найден: {e}"))
}

/// Creates a new branch from specified target commit or HEAD.
/// For unborn repositories (0 commits), materializes an empty root commit on HEAD first
/// so the original branch is preserved and staged/untracked files stay untouched.
pub fn create_branch_impl(
    repo: &Repository,
    branch_name: &str,
    target_sha: Option<&str>,
) -> Result<(), String> {
    let clean_name = sanitize_branch_name(branch_name);
    validate_branch_name(&clean_name)?;

    let commit = match resolve_target_commit(repo, target_sha)? {
        Some(c) => c,
        None => create_initial_empty_commit(repo)?,
    };

    repo.branch(&clean_name, &commit, false)
        .map_err(|e| format!("Не удалось создать ветку '{clean_name}': {e}"))?;

    Ok(())
}

/// Deletes a local Git branch if it is not currently checked out.
pub fn delete_branch_impl(
    repo: &Repository,
    branch_name: &str,
    _force: bool,
) -> Result<(), String> {
    let trimmed = branch_name.trim();
    if trimmed.is_empty() {
        return Err("Имя ветки для удаления не указано".to_string());
    }

    let mut branch = repo
        .find_branch(trimmed, BranchType::Local)
        .map_err(|e| format!("Локальная ветка '{trimmed}' не найдена: {e}"))?;

    if branch.is_head() {
        return Err(
            "Нельзя удалить текущую активную ветку. Сначала переключитесь на другую ветку."
                .to_string(),
        );
    }

    branch
        .delete()
        .map_err(|e| format!("Не удалось удалить ветку '{trimmed}': {e}"))?;

    Ok(())
}

/// Checks whether a remote URL points to github.com over HTTPS, SSH, or git@ SCP syntax.
pub fn is_github_remote_url(url: &str) -> bool {
    let trimmed = url.trim().to_lowercase();
    if let Some(rest) = trimmed.strip_prefix("git@") {
        return rest.starts_with("github.com:") || rest.starts_with("github.com/");
    }
    let without_scheme = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("ssh://"))
        .or_else(|| trimmed.strip_prefix("http://"))
        .or_else(|| trimmed.strip_prefix("git://"));
    let Some(authority_and_path) = without_scheme else {
        return false;
    };
    let authority = authority_and_path.split('/').next().unwrap_or_default();
    let host_port = authority.rsplit('@').next().unwrap_or(authority);
    let host = host_port.split(':').next().unwrap_or(host_port);
    host == "github.com" || host == "www.github.com"
}

/// Validates remote URL: allows https://, ssh://, git@, and existing local paths; blocks http://.
pub fn validate_remote_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err("URL удаленного репозитория не может быть пустым".to_string());
    }
    let lower = trimmed.to_lowercase();
    if lower.starts_with("http://") {
        if is_github_remote_url(trimmed) || lower.contains("github.com") {
            return Err(
                "Небезопасный протокол http:// для GitHub запрещен. Используйте https://github.com/..."
                    .to_string(),
            );
        }
        return Err(
            "Небезопасный протокол http:// запрещен. Используйте защищенный https://github.com/... или SSH."
                .to_string(),
        );
    }
    let is_remote_scheme = (lower.starts_with("https://") && trimmed.len() > 8)
        || (lower.starts_with("ssh://") && trimmed.len() > 6)
        || (lower.starts_with("git@") && (trimmed.contains(':') || trimmed.contains('/')));
    if is_remote_scheme && !trimmed.chars().any(char::is_whitespace) {
        return Ok(());
    }
    if std::path::Path::new(trimmed).exists() {
        return Ok(());
    }
    Err(
        "Некорректный URL удаленного репозитория. Укажите https://github.com/owner/repo.git, SSH (git@github.com:...) или существующий локальный путь."
            .to_string(),
    )
}

/// Lists configured remotes in the repository with their URLs and GitHub detection.
pub fn get_remotes_impl(repo: &Repository) -> Result<Vec<GitRemoteItem>, String> {
    let remotes = repo
        .remotes()
        .map_err(|e| format!("Не удалось получить список remote: {e}"))?;
    let mut items = Vec::new();

    for name in remotes.iter().flatten() {
        if let Ok(remote) = repo.find_remote(name) {
            let url = remote
                .url()
                .or_else(|| remote.pushurl())
                .unwrap_or_default()
                .to_string();
            let is_github = is_github_remote_url(&url);
            items.push(GitRemoteItem {
                name: name.to_string(),
                url,
                is_github,
            });
        }
    }

    items.sort_by(|a, b| {
        (a.name != "origin")
            .cmp(&(b.name != "origin"))
            .then_with(|| a.name.cmp(&b.name))
    });

    Ok(items)
}

/// Adds a remote (e.g. origin) or updates its URL if it already exists (upsert).
pub fn add_remote_impl(repo: &Repository, name: &str, url: &str) -> Result<(), String> {
    let trimmed_name = name.trim();
    let trimmed_url = url.trim();
    if trimmed_name.is_empty() {
        return Err("Имя удаленного репозитория не может быть пустым".to_string());
    }
    if trimmed_name.starts_with('-') || trimmed_name.chars().any(char::is_whitespace) {
        return Err(
            "Имя удаленного репозитория содержит недопустимые символы или пробелы".to_string(),
        );
    }
    validate_remote_url(trimmed_url)?;

    if repo.find_remote(trimmed_name).is_ok() {
        repo.remote_set_url(trimmed_name, trimmed_url)
            .map_err(|e| format!("Не удалось обновить URL для remote '{trimmed_name}': {e}"))?;
    } else {
        repo.remote(trimmed_name, trimmed_url)
            .map_err(|e| format!("Не удалось добавить remote '{trimmed_name}': {e}"))?;
    }

    Ok(())
}

/// Removes an existing remote from the repository.
pub fn remove_remote_impl(repo: &Repository, name: &str) -> Result<(), String> {
    let trimmed_name = name.trim();
    if trimmed_name.is_empty() {
        return Err("Имя удаленного репозитория для удаления не указано".to_string());
    }
    if repo.find_remote(trimmed_name).is_err() {
        return Err(format!("Удаленный репозиторий '{trimmed_name}' не найден"));
    }

    repo.remote_delete(trimmed_name)
        .map_err(|e| format!("Не удалось удалить remote '{trimmed_name}': {e}"))?;

    Ok(())
}

/// Checks out a branch or detached commit ref.
pub fn checkout_ref_impl(repo: &Repository, ref_name: &str) -> Result<(), String> {
    let trimmed = ref_name.trim();
    if trimmed.is_empty() {
        return Err("Имя ревизии для checkout не может быть пустым".to_string());
    }

    let branch_ref_path = format!("refs/heads/{trimmed}");

    // 1. Try local branch reference
    if let Ok(branch_ref) = repo.find_reference(&branch_ref_path) {
        let name = branch_ref.name().unwrap_or(&branch_ref_path).to_string();
        if let Ok(target_obj) = branch_ref.peel(git2::ObjectType::Commit) {
            let mut opts = git2::build::CheckoutBuilder::new();
            opts.safe();
            repo.checkout_tree(&target_obj, Some(&mut opts))
                .map_err(|e| format!("Сбой переключения рабочей копии на {trimmed}: {e}"))?;
        }
        repo.set_head(&name)
            .map_err(|e| format!("Сбой установки HEAD на {trimmed}: {e}"))?;
        return Ok(());
    }

    // 2. Unborn / brand new repository with 0 commits
    if repo.head().is_err() || repo.head().and_then(|h| h.peel_to_commit()).is_err() {
        repo.set_head(&branch_ref_path)
            .map_err(|e| format!("Сбой установки начальной ветки на {trimmed}: {e}"))?;
        return Ok(());
    }

    // 3. Try commit OID (Detached HEAD)
    if let Ok(oid) = Oid::from_str(trimmed) {
        if let Ok(commit) = repo.find_commit(oid) {
            let mut opts = git2::build::CheckoutBuilder::new();
            opts.safe();
            repo.checkout_tree(commit.as_object(), Some(&mut opts))
                .map_err(|e| format!("Сбой переключения рабочей копии на {trimmed}: {e}"))?;
            repo.set_head_detached(oid)
                .map_err(|e| format!("Сбой установки detached HEAD: {e}"))?;
            return Ok(());
        }
    }

    Err(format!(
        "Ссылка или коммит '{trimmed}' не найдены в репозитории"
    ))
}

/// Extracts changed files and their status from a git diff (Rule 13).
pub fn extract_commit_file_diffs(diff: &git2::Diff) -> Vec<CommitFileDiff> {
    let mut files = Vec::new();
    let num_deltas = diff.deltas().len();

    for i in 0..num_deltas {
        if let Some(delta) = diff.get_delta(i) {
            let path = delta
                .new_file()
                .path()
                .or_else(|| delta.old_file().path())
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|| "unknown".to_string());

            let status = match delta.status() {
                git2::Delta::Added => "added",
                git2::Delta::Deleted => "deleted",
                git2::Delta::Modified => "modified",
                git2::Delta::Renamed => "renamed",
                git2::Delta::Copied => "copied",
                _ => "modified",
            };

            files.push(CommitFileDiff {
                path,
                status: status.to_string(),
                additions: 0,
                deletions: 0,
            });
        }
    }
    files
}

/// Retrieves detailed file changes for a specific commit (Rule 13).
pub fn get_commit_details_impl(repo: &Repository, sha: &str) -> Result<CommitDetails, String> {
    let oid = Oid::from_str(sha.trim()).map_err(|e| format!("Некорректный SHA: {e}"))?;
    let commit = repo
        .find_commit(oid)
        .map_err(|e| format!("Коммит не найден: {e}"))?;

    let parent_tree = commit.parent(0).ok().and_then(|p| p.tree().ok());
    let commit_tree = commit.tree().ok();

    let diff = repo
        .diff_tree_to_tree(parent_tree.as_ref(), commit_tree.as_ref(), None)
        .map_err(|e| format!("Сбой расчета diff коммита: {e}"))?;

    let stats = diff
        .stats()
        .map_err(|e| format!("Сбой сбора статистики: {e}"))?;

    let files = extract_commit_file_diffs(&diff);
    let author_str = format!(
        "{} <{}>",
        commit.author().name().unwrap_or("Unknown"),
        commit.author().email().unwrap_or("")
    );

    Ok(CommitDetails {
        sha: oid.to_string(),
        message: commit.message().unwrap_or_default().to_string(),
        author: author_str,
        timestamp: commit.time().seconds(),
        files,
        stats: (stats.insertions(), stats.deletions()),
    })
}

/// Explains a commit in plain Russian (AI inference or structured summary).
pub async fn explain_commit_impl(
    details: &CommitDetails,
    host: &str,
    port: u16,
) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(4))
        .build()
        .map_err(|e| format!("{e}"))?;

    let prompt =
        format!(
        "Кратко (2-3 предложения на русском языке) объясни суть изменений в следующем коммите:\n\
        Заголовок: {}\n\
        Файлы: {:?}\n\
        Статистика: +{} / -{}",
        details.message.lines().next().unwrap_or(""),
        details.files.iter().map(|f| &f.path).take(10).collect::<Vec<_>>(),
        details.stats.0,
        details.stats.1
    );

    let url = format!("http://{}:{}/v1/chat/completions", host, port);
    let payload = serde_json::json!({
        "messages": [
            { "role": "system", "content": "Ты — Senior Software Engineer. Дай краткое и емкое резюме изменений коммита на русском языке." },
            { "role": "user", "content": prompt }
        ],
        "max_tokens": 120,
        "temperature": 0.2
    });

    if let Ok(res) = client.post(&url).json(&payload).send().await {
        if res.status().is_success() {
            if let Ok(json) = res.json::<serde_json::Value>().await {
                if let Some(content) = json["choices"][0]["message"]["content"].as_str() {
                    return Ok(content.trim().to_string());
                }
            }
        }
    }

    // Graceful fallback when llama-server is not running
    let file_count = details.files.len();
    let short_sha: String = details.sha.chars().take(7).collect();
    let first_line = details.message.lines().next().unwrap_or("");
    Ok(format!(
        "Коммит {short_sha}: {first_line}\n\
        Автор: {}\n\
        Затронуто файлов: {file_count}. Изменений: +{} строк, -{} строк.\n\
        (Использовано структурное локальное резюме. Запустите Qwen 2.5 Coder в SCR-05 для расширенной аналитики)",
        details.author, details.stats.0, details.stats.1
    ))
}

// -----------------------------------------------------------------------------
// Tauri IPC Commands
// -----------------------------------------------------------------------------

fn open_project_repo(app: &AppHandle, project_id: Option<String>) -> Result<Repository, String> {
    ensure_git_owner_validation_disabled();
    let path = resolve_active_project_path(app, project_id)?;
    Repository::discover(&path).map_err(|e| format!("Репозиторий Git не найден: {e}"))
}

#[tauri::command]
pub async fn cmd_git_get_commit_graph(
    app: AppHandle,
    project_id: Option<String>,
    max_count: Option<usize>,
    skip: Option<usize>,
) -> Result<CommitHistoryPage, String> {
    let repo = open_project_repo(&app, project_id)?;
    get_commit_graph_impl(&repo, skip.unwrap_or(0), max_count.unwrap_or(100))
}

#[tauri::command]
pub async fn cmd_git_get_branches(
    app: AppHandle,
    project_id: Option<String>,
) -> Result<Vec<BranchItem>, String> {
    let repo = open_project_repo(&app, project_id)?;
    get_branches_impl(&repo)
}

#[tauri::command]
pub async fn cmd_git_create_branch(
    app: AppHandle,
    project_id: Option<String>,
    branch_name: String,
    target_sha: Option<String>,
) -> Result<(), String> {
    let repo = open_project_repo(&app, project_id)?;
    create_branch_impl(&repo, &branch_name, target_sha.as_deref())
}

#[tauri::command]
pub async fn cmd_git_checkout(
    app: AppHandle,
    project_id: Option<String>,
    ref_name: String,
) -> Result<(), String> {
    let repo = open_project_repo(&app, project_id)?;
    checkout_ref_impl(&repo, &ref_name)
}

/// Reads file content from Git `"index"` (stage 0) or `"head"` tree (Rule 13: <= 50 lines).
pub fn get_file_git_content_impl(
    repo: &Repository,
    file_path: &str,
    source: &str,
) -> Result<String, String> {
    let clean_path = file_path
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_string();

    if source.eq_ignore_ascii_case("index") {
        let index = repo
            .index()
            .map_err(|e| format!("Ошибка чтения индекса Git: {e}"))?;
        let entry = index
            .get_path(std::path::Path::new(&clean_path), 0)
            .ok_or_else(|| format!("Файл '{clean_path}' отсутствует в индексе Git"))?;
        let blob = repo
            .find_blob(entry.id)
            .map_err(|e| format!("Объект файла в индексе не найден: {e}"))?;
        return String::from_utf8(blob.content().to_vec())
            .map_err(|e| format!("Содержимое файла не является валидным UTF-8: {e}"));
    }

    let head = repo.head().map_err(|e| format!("HEAD не найден: {e}"))?;
    let commit = head
        .peel_to_commit()
        .map_err(|e| format!("HEAD не указывает на коммит: {e}"))?;
    let tree = commit
        .tree()
        .map_err(|e| format!("Дерево коммита не найдено: {e}"))?;
    let entry = tree
        .get_path(std::path::Path::new(&clean_path))
        .map_err(|e| format!("Файл '{clean_path}' отсутствует в HEAD: {e}"))?;
    let object = entry
        .to_object(repo)
        .map_err(|e| format!("Объект файла не найден: {e}"))?;
    let blob = object
        .as_blob()
        .ok_or_else(|| "Объект не является файлом".to_string())?;

    String::from_utf8(blob.content().to_vec())
        .map_err(|e| format!("Содержимое файла не является валидным UTF-8: {e}"))
}

#[tauri::command]
pub async fn cmd_git_get_file_head_content(
    app: AppHandle,
    project_id: Option<String>,
    file_path: String,
    source: Option<String>,
) -> Result<String, String> {
    let repo = open_project_repo(&app, project_id)?;
    get_file_git_content_impl(&repo, &file_path, source.as_deref().unwrap_or("head"))
}

#[tauri::command]
pub async fn cmd_git_get_commit_details(
    app: AppHandle,
    project_id: Option<String>,
    sha: String,
) -> Result<CommitDetails, String> {
    let repo = open_project_repo(&app, project_id)?;
    get_commit_details_impl(&repo, &sha)
}

#[tauri::command]
pub async fn cmd_git_delete_branch(
    app: AppHandle,
    project_id: Option<String>,
    branch_name: String,
    force: Option<bool>,
) -> Result<(), String> {
    let repo = open_project_repo(&app, project_id)?;
    delete_branch_impl(&repo, &branch_name, force.unwrap_or(false))
}

#[tauri::command]
pub async fn cmd_git_get_remotes(
    app: AppHandle,
    project_id: Option<String>,
) -> Result<Vec<GitRemoteItem>, String> {
    let repo = open_project_repo(&app, project_id)?;
    get_remotes_impl(&repo)
}

#[tauri::command]
pub async fn cmd_git_add_remote(
    app: AppHandle,
    project_id: Option<String>,
    name: String,
    url: String,
) -> Result<(), String> {
    let repo = open_project_repo(&app, project_id)?;
    add_remote_impl(&repo, &name, &url)
}

#[tauri::command]
pub async fn cmd_git_remove_remote(
    app: AppHandle,
    project_id: Option<String>,
    name: String,
) -> Result<(), String> {
    let repo = open_project_repo(&app, project_id)?;
    remove_remote_impl(&repo, &name)
}

#[tauri::command]
pub async fn cmd_git_explain_commit(
    app: AppHandle,
    project_id: Option<String>,
    sha: String,
) -> Result<String, String> {
    let repo = open_project_repo(&app, project_id)?;
    let details = get_commit_details_impl(&repo, &sha)?;
    explain_commit_impl(&details, "127.0.0.1", 8080).await
}
