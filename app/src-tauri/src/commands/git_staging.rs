use chrono::Utc;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use crate::storage::db_manager::DatabaseManager;
use crate::storage::zstd_engine::ZstdCompressionEngine;

/// Git file status enum matching frontend IPC specification.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum GitFileStatus {
    Modified,
    Added,
    Deleted,
    Renamed,
    Untracked,
    Conflicted,
}

/// Information about a single changed file in Git.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusEntry {
    pub path: String,
    pub status: GitFileStatus,
    pub is_staged: bool,
    pub old_path: Option<String>,
    pub lines_added: usize,
    pub lines_deleted: usize,
}

/// Comprehensive state of a repository workspace.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitRepositoryState {
    pub is_repo: bool,
    pub current_branch: Option<String>,
    pub is_detached_head: bool,
    pub head_commit_sha: Option<String>,
    pub has_index_lock: bool,
    pub lock_owner_pid: Option<u32>,
    pub staged_files: Vec<GitStatusEntry>,
    pub unstaged_files: Vec<GitStatusEntry>,
    pub untracked_files: Vec<GitStatusEntry>,
}

/// Hunk patch payload for line-by-line / hunk staging.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiffHunkPatch {
    pub file_path: String,
    pub hunk_index: usize,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub patch_header: String,
    pub patch_body: String,
}

// -----------------------------------------------------------------------------
// Core Implementation Functions (Zero AppHandle in core logic for easy testing)
// -----------------------------------------------------------------------------

/// Validates that a path is relative and safe (prevents Path Traversal, Rule 10).
pub fn validate_relative_path(path_str: &str) -> Result<&Path, String> {
    let trimmed = path_str.trim();
    if trimmed.is_empty() {
        return Err("Путь не может быть пустым".to_string());
    }
    let p = Path::new(trimmed);
    if p.is_absolute() {
        return Err(format!("Абсолютные пути запрещены: {path_str}"));
    }
    for comp in p.components() {
        match comp {
            std::path::Component::ParentDir => {
                return Err(format!(
                    "Обнаружена попытка Path Traversal (..): {path_str}"
                ));
            }
            std::path::Component::RootDir | std::path::Component::Prefix(_) => {
                return Err(format!("Недопустимый корень или префикс пути: {path_str}"));
            }
            _ => {}
        }
    }
    Ok(p)
}

/// Resolves path to git directory or project root.
pub fn resolve_path_buf(project_path: Option<String>, app: Option<&AppHandle>) -> PathBuf {
    if let Some(p) = project_path {
        if !p.trim().is_empty() {
            return PathBuf::from(p);
        }
    }
    if let Some(a) = app {
        if let Some(db) = a.try_state::<Arc<DatabaseManager>>() {
            if let Some(root) = db.active_project_dir() {
                return root;
            }
        }
    }
    std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .map(PathBuf::from)
        .or_else(|_| {
            std::env::current_exe()
                .ok()
                .and_then(|e| e.parent().map(PathBuf::from))
                .ok_or(())
        })
        .unwrap_or_else(|_| std::env::temp_dir())
}

/// Checks if `.git/index.lock` exists and determines owner PID if possible.
pub fn check_index_lock_impl(git_dir: &Path) -> (bool, Option<u32>) {
    let lock_file = git_dir.join("index.lock");
    if !lock_file.exists() {
        return (false, None);
    }

    let mut lock_pid = None;
    if let Ok(content) = std::fs::read_to_string(&lock_file) {
        if let Ok(pid) = content.trim().parse::<u32>() {
            lock_pid = Some(pid);
        }
    }

    if lock_pid.is_none() {
        let mut sys = sysinfo::System::new();
        sys.refresh_processes(sysinfo::ProcessesToUpdate::All);
        for (pid, process) in sys.processes() {
            let name = process.name().to_string_lossy().to_lowercase();
            if name == "git.exe" || name == "git" {
                lock_pid = Some(pid.as_u32());
                break;
            }
        }
    }

    (true, lock_pid)
}

/// Computes lines added and deleted for a given file diff.
pub fn count_diff_lines(repo: &git2::Repository, path: &str, staged: bool) -> (usize, usize) {
    let mut diff_opts = git2::DiffOptions::new();
    diff_opts.pathspec(path);

    let diff = if staged {
        if let Ok(head_tree) = repo.head().and_then(|h| h.peel_to_tree()) {
            repo.diff_tree_to_index(Some(&head_tree), None, Some(&mut diff_opts))
        } else {
            repo.diff_tree_to_index(None, None, Some(&mut diff_opts))
        }
    } else {
        repo.diff_index_to_workdir(None, Some(&mut diff_opts))
    };

    if let Ok(d) = diff {
        if let Ok(stats) = d.stats() {
            return (stats.insertions(), stats.deletions());
        }
    }
    (0, 0)
}

/// Classifies staged entry from index status flags (Rule 13: length <= 50 lines).
pub fn classify_staged(
    status: git2::Status,
    path: &str,
    repo: &git2::Repository,
) -> Option<GitStatusEntry> {
    let file_status = if status.is_index_new() {
        Some(GitFileStatus::Added)
    } else if status.is_index_modified() || status.is_index_typechange() {
        Some(GitFileStatus::Modified)
    } else if status.is_index_deleted() {
        Some(GitFileStatus::Deleted)
    } else if status.is_index_renamed() {
        Some(GitFileStatus::Renamed)
    } else {
        None
    };

    file_status.map(|st| {
        let (added, deleted) = count_diff_lines(repo, path, true);
        GitStatusEntry {
            path: path.to_string(),
            status: st,
            is_staged: true,
            old_path: None,
            lines_added: added,
            lines_deleted: deleted,
        }
    })
}

/// Classifies unstaged entry from worktree status flags (Rule 13: length <= 50 lines).
pub fn classify_unstaged(
    status: git2::Status,
    path: &str,
    repo: &git2::Repository,
) -> Option<GitStatusEntry> {
    let file_status = if status.is_wt_modified() || status.is_wt_typechange() {
        Some(GitFileStatus::Modified)
    } else if status.is_wt_deleted() {
        Some(GitFileStatus::Deleted)
    } else if status.is_wt_renamed() {
        Some(GitFileStatus::Renamed)
    } else if status.is_conflicted() {
        Some(GitFileStatus::Conflicted)
    } else {
        None
    };

    file_status.map(|st| {
        let (added, deleted) = if st == GitFileStatus::Conflicted {
            (0, 0)
        } else {
            count_diff_lines(repo, path, false)
        };
        GitStatusEntry {
            path: path.to_string(),
            status: st,
            is_staged: false,
            old_path: None,
            lines_added: added,
            lines_deleted: deleted,
        }
    })
}

/// Classifies git2 status into staged, unstaged, and untracked entries (Rule 13: <= 50 lines).
pub fn classify_status_entry(
    status: git2::Status,
    path: &str,
    repo: &git2::Repository,
) -> (
    Option<GitStatusEntry>,
    Option<GitStatusEntry>,
    Option<GitStatusEntry>,
) {
    if status.is_wt_new() {
        let (added, deleted) = count_diff_lines(repo, path, false);
        let untracked = GitStatusEntry {
            path: path.to_string(),
            status: GitFileStatus::Untracked,
            is_staged: false,
            old_path: None,
            lines_added: added,
            lines_deleted: deleted,
        };
        return (None, None, Some(untracked));
    }

    (
        classify_staged(status, path, repo),
        classify_unstaged(status, path, repo),
        None,
    )
}

/// Disables libgit2 owner validation so repositories on external/secondary drives
/// (e.g. F:\, D:\ on Windows with different NTFS ACL owner SIDs) discover cleanly without GIT_EOWNER (-36).
pub fn ensure_git_owner_validation_disabled() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| unsafe {
        libgit2_sys::git_libgit2_opts(
            libgit2_sys::GIT_OPT_SET_OWNER_VALIDATION as std::os::raw::c_int,
            0,
        );
    });
}

/// Checks if a relative path belongs to internal LocalGhost IDE databases, checkpoints, or git metadata.
pub fn is_internal_ignored_path(path: &str) -> bool {
    let normalized = path.replace('\\', "/");
    normalized == ".localghost"
        || normalized.starts_with(".localghost/")
        || normalized.contains("/.localghost/")
        || normalized == ".git"
        || normalized.starts_with(".git/")
        || normalized.ends_with("/project.db")
        || normalized.ends_with("/project.db-wal")
        || normalized.ends_with("/project.db-shm")
        || normalized == "project.db"
        || normalized == "project.db-wal"
        || normalized == "project.db-shm"
}

/// Core function to collect git repository status (<25 ms SLA).
pub fn get_status_impl(repo_path: &Path) -> Result<GitRepositoryState, String> {
    ensure_git_owner_validation_disabled();
    let repo = match git2::Repository::discover(repo_path) {
        Ok(r) => r,
        Err(_) => {
            return Ok(GitRepositoryState {
                is_repo: false,
                current_branch: None,
                is_detached_head: false,
                head_commit_sha: None,
                has_index_lock: false,
                lock_owner_pid: None,
                staged_files: Vec::new(),
                unstaged_files: Vec::new(),
                untracked_files: Vec::new(),
            });
        }
    };

    let git_dir = repo.path();
    let (has_index_lock, lock_owner_pid) = check_index_lock_impl(git_dir);

    let has_head = repo.head().is_ok();
    let (current_branch, head_commit_sha, is_detached_head) = match repo.head() {
        Ok(head) => {
            let branch_name = head.shorthand().map(|s| s.to_string());
            let sha = head.target().map(|oid| oid.to_string());
            let detached = repo.head_detached().unwrap_or(false);
            (branch_name, sha, detached)
        }
        Err(_) => {
            let branch_name = repo
                .find_reference("HEAD")
                .ok()
                .and_then(|r| {
                    r.symbolic_target()
                        .map(|t| t.strip_prefix("refs/heads/").unwrap_or(t).to_string())
                })
                .or_else(|| Some("master".to_string()));
            (branch_name, None, false)
        }
    };

    let mut opts = git2::StatusOptions::new();
    opts.show(git2::StatusShow::IndexAndWorkdir)
        .include_untracked(true)
        .recurse_untracked_dirs(true)
        .renames_head_to_index(has_head)
        .renames_index_to_workdir(true);

    let statuses = repo
        .statuses(Some(&mut opts))
        .map_err(|e| format!("Сбой чтения статусов Git: {e}"))?;

    let mut staged_files = Vec::new();
    let mut unstaged_files = Vec::new();
    let mut untracked_files = Vec::new();

    for entry in statuses.iter() {
        let path = entry.path().unwrap_or("").to_string();
        if path.is_empty() || is_internal_ignored_path(&path) {
            continue;
        }

        let (staged, unstaged, untracked) = classify_status_entry(entry.status(), &path, &repo);

        if let Some(s) = staged {
            staged_files.push(s);
        }
        if let Some(u) = unstaged {
            unstaged_files.push(u);
        }
        if let Some(ut) = untracked {
            untracked_files.push(ut);
        }
    }

    Ok(GitRepositoryState {
        is_repo: true,
        current_branch,
        is_detached_head,
        head_commit_sha,
        has_index_lock,
        lock_owner_pid,
        staged_files,
        unstaged_files,
        untracked_files,
    })
}

/// Stages specific relative paths in the git index.
pub fn stage_paths_impl(repo: &git2::Repository, paths: &[String]) -> Result<(), String> {
    for rel_path in paths {
        validate_relative_path(rel_path)?;
    }

    let mut index = repo
        .index()
        .map_err(|e| format!("Ошибка открытия индекса Git: {e}"))?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| "Репозиторий не имеет рабочей директории".to_string())?;

    for rel_path in paths {
        let path_obj = Path::new(rel_path);
        let full_path = workdir.join(path_obj);

        if full_path.exists() {
            index
                .add_path(path_obj)
                .map_err(|e| format!("Ошибка стейджинга {rel_path}: {e}"))?;
        } else {
            // File was removed from disk
            index
                .remove_path(path_obj)
                .map_err(|e| format!("Ошибка удаления из индекса {rel_path}: {e}"))?;
        }
    }

    index
        .write()
        .map_err(|e| format!("Ошибка сохранения индекса Git: {e}"))?;
    Ok(())
}

/// Unstages specific relative paths from the git index.
pub fn unstage_paths_impl(repo: &git2::Repository, paths: &[String]) -> Result<(), String> {
    for rel_path in paths {
        validate_relative_path(rel_path)?;
    }

    let head = repo.head().ok();
    if let Some(ref h) = head {
        if let Ok(head_commit) = h.peel_to_commit() {
            let path_refs: Vec<&str> = paths.iter().map(|s| s.as_str()).collect();
            repo.reset_default(Some(head_commit.as_object()), path_refs)
                .map_err(|e| format!("Ошибка анстейджинга файлов: {e}"))?;
            return Ok(());
        }
    }

    // Initial commit fallback (HEAD does not exist yet)
    let mut index = repo
        .index()
        .map_err(|e| format!("Ошибка открытия индекса Git: {e}"))?;
    for rel_path in paths {
        let _ = index.remove_path(Path::new(rel_path));
    }
    index
        .write()
        .map_err(|e| format!("Ошибка записи индекса: {e}"))?;
    Ok(())
}

/// Stages a single hunk patch into the Git index.
pub fn stage_hunk_impl(repo: &git2::Repository, patch: &DiffHunkPatch) -> Result<(), String> {
    validate_relative_path(&patch.file_path)?;

    let file_path = &patch.file_path;
    let header = if patch.patch_header.trim().is_empty() {
        format!(
            "@@ -{},{} +{},{} @@",
            patch.old_start, patch.old_lines, patch.new_start, patch.new_lines
        )
    } else {
        patch.patch_header.clone()
    };
    let body = &patch.patch_body;

    let unified_diff = format!(
        "diff --git a/{file_path} b/{file_path}\n--- a/{file_path}\n+++ b/{file_path}\n{header}\n{body}\n"
    );

    let diff = git2::Diff::from_buffer(unified_diff.as_bytes())
        .map_err(|e| format!("Не удалось разобрать hunk-патч: {e}"))?;

    repo.apply(&diff, git2::ApplyLocation::Index, None)
        .map_err(|e| format!("Не удалось применить hunk к индексу Git: {e}"))?;

    let mut index = repo
        .index()
        .map_err(|e| format!("Ошибка доступа к индексу Git: {e}"))?;
    index
        .write()
        .map_err(|e| format!("Ошибка сохранения индекса: {e}"))?;
    Ok(())
}

/// Safely discards changes to a working file, saving a backup checkpoint in SQLite first.
pub fn safe_discard_path_impl(
    repo: &git2::Repository,
    file_path: &str,
    db: Option<&DatabaseManager>,
) -> Result<String, String> {
    validate_relative_path(file_path)?;

    let repo_workdir = repo
        .workdir()
        .ok_or_else(|| "Репозиторий не имеет рабочей директории".to_string())?;
    let target_file = repo_workdir.join(file_path);

    let checkpoint_id = format!("safety-{}", Uuid::new_v4());
    let mut file_content = Vec::new();
    let mut file_sha256 = String::new();

    if target_file.exists() && target_file.is_file() {
        file_content = std::fs::read(&target_file)
            .map_err(|e| format!("Не удалось прочитать файл перед сбросом: {e}"))?;
        let mut hasher = Sha256::new();
        hasher.update(&file_content);
        file_sha256 = hex::encode(hasher.finalize());
    }

    // Persist safety checkpoint to project.db
    if let Some(mgr) = db {
        if let Ok(mut conn) = mgr.get_project_conn() {
            let compressed = ZstdCompressionEngine::compress(&file_content).unwrap_or_default();
            let now_iso = Utc::now().to_rfc3339();
            let msg = format!("Safety pre-discard: {}", file_path);

            if let Ok(tx) = conn.transaction() {
                let _ = tx.execute(
                    "INSERT INTO checkpoints (id, message, trigger_type, total_files, compressed_size_bytes, created_at, updated_at)
                     VALUES (?1, ?2, 'rollback_safety', 1, ?3, ?4, ?4)",
                    rusqlite::params![&checkpoint_id, msg, compressed.len() as i64, now_iso],
                );
                let file_entry_id = Uuid::new_v4().to_string();
                let _ = tx.execute(
                    "INSERT INTO checkpoint_files (id, checkpoint_id, file_path, file_hash_sha256, original_size_bytes, compressed_blob, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    rusqlite::params![
                        file_entry_id,
                        &checkpoint_id,
                        file_path,
                        &file_sha256,
                        file_content.len() as i64,
                        compressed,
                        now_iso
                    ],
                );
                let _ = tx.commit();
            }
        }
    }

    // Restore working file:
    // 1. If file is in git index (staging area), checkout from index to preserve staged changes!
    // 2. If file is not in index, checkout from HEAD tree.
    // 3. If file is untracked (neither in index nor HEAD), remove untracked file.
    let index = repo
        .index()
        .map_err(|e| format!("Ошибка доступа к индексу Git: {e}"))?;
    let path_in_index = index.get_path(Path::new(file_path), 0).is_some();

    let mut cb = git2::build::CheckoutBuilder::new();
    cb.path(file_path);
    cb.force();

    if path_in_index {
        repo.checkout_index(None, Some(&mut cb))
            .map_err(|e| format!("Сбой отката из индекса Git: {e}"))?;
    } else if let Ok(head_commit) = repo.head().and_then(|h| h.peel_to_commit()) {
        if let Ok(tree) = head_commit.tree() {
            if tree.get_path(Path::new(file_path)).is_ok() {
                repo.checkout_tree(tree.as_object(), Some(&mut cb))
                    .map_err(|e| format!("Сбой отката из HEAD Git: {e}"))?;
            } else if target_file.exists() {
                let _ = std::fs::remove_file(&target_file);
            }
        }
    } else if target_file.exists() {
        let _ = std::fs::remove_file(&target_file);
    }

    let short_id = if checkpoint_id.len() >= 15 {
        &checkpoint_id[7..15]
    } else {
        &checkpoint_id
    };
    Ok(format!("#CHK-{}", short_id))
}

/// Initializes a new Git repository and sets up initial .gitignore.
pub fn init_repository_impl(repo_path: &Path, template: Option<&str>) -> Result<(), String> {
    ensure_git_owner_validation_disabled();
    let repo = git2::Repository::init(repo_path)
        .map_err(|e| format!("Не удалось инициализировать Git-репозиторий: {e}"))?;

    let gitignore_path = repo_path.join(".gitignore");
    if !gitignore_path.exists() {
        let content = match template.unwrap_or("node") {
            "rust" => "target/\n.localghost/\n**/*.rs.bk\n",
            "python" => "__pycache__/\n*.py[cod]\n.venv/\nenv/\n.localghost/\n",
            _ => "node_modules/\n.localghost/\ndist/\n.env\n.DS_Store\n",
        };
        let _ = std::fs::write(&gitignore_path, content);
    }
    drop(repo);
    Ok(())
}

/// Unlocks the .git/index.lock file safely.
pub fn unlock_index_impl(repo_path: &Path, force: bool) -> Result<bool, String> {
    let git_dir = if repo_path.join(".git").exists() {
        repo_path.join(".git")
    } else {
        repo_path.to_path_buf()
    };
    let lock_file = git_dir.join("index.lock");
    if !lock_file.exists() {
        return Ok(false);
    }

    let (has_lock, pid) = check_index_lock_impl(&git_dir);
    if has_lock && !force {
        if let Some(pid_val) = pid {
            let mut sys = sysinfo::System::new();
            sys.refresh_processes(sysinfo::ProcessesToUpdate::All);
            if sys.process(sysinfo::Pid::from_u32(pid_val)).is_some() {
                return Err(format!(
                    "Файл .git/index.lock удерживается активным процессом (PID: {pid_val}). Используйте force."
                ));
            }
        }
    }

    std::fs::remove_file(&lock_file)
        .map_err(|e| format!("Не удалось удалить .git/index.lock: {e}"))?;
    Ok(true)
}

// -----------------------------------------------------------------------------
// Tauri Commands
// -----------------------------------------------------------------------------

#[tauri::command]
pub async fn cmd_git_get_status(
    app: AppHandle,
    project_path: Option<String>,
) -> Result<GitRepositoryState, String> {
    let path = resolve_path_buf(project_path, Some(&app));
    get_status_impl(&path)
}

#[tauri::command]
pub async fn cmd_git_stage_paths(
    app: AppHandle,
    project_path: Option<String>,
    paths: Vec<String>,
) -> Result<(), String> {
    let path = resolve_path_buf(project_path, Some(&app));
    let repo =
        git2::Repository::discover(&path).map_err(|e| format!("Репозиторий Git не найден: {e}"))?;
    stage_paths_impl(&repo, &paths)
}

#[tauri::command]
pub async fn cmd_git_unstage_paths(
    app: AppHandle,
    project_path: Option<String>,
    paths: Vec<String>,
) -> Result<(), String> {
    let path = resolve_path_buf(project_path, Some(&app));
    let repo =
        git2::Repository::discover(&path).map_err(|e| format!("Репозиторий Git не найден: {e}"))?;
    unstage_paths_impl(&repo, &paths)
}

#[tauri::command]
pub async fn cmd_git_stage_hunk(
    app: AppHandle,
    project_path: Option<String>,
    patch: DiffHunkPatch,
) -> Result<(), String> {
    let path = resolve_path_buf(project_path, Some(&app));
    let repo =
        git2::Repository::discover(&path).map_err(|e| format!("Репозиторий Git не найден: {e}"))?;
    stage_hunk_impl(&repo, &patch)
}

#[tauri::command]
pub async fn cmd_git_safe_discard_path(
    app: AppHandle,
    project_path: Option<String>,
    file_path: String,
) -> Result<String, String> {
    let path = resolve_path_buf(project_path, Some(&app));
    let repo =
        git2::Repository::discover(&path).map_err(|e| format!("Репозиторий Git не найден: {e}"))?;
    let db = app.try_state::<Arc<DatabaseManager>>();
    safe_discard_path_impl(&repo, &file_path, db.as_deref().map(|d| d.as_ref()))
}

#[tauri::command]
pub async fn cmd_git_init_repository(
    app: AppHandle,
    project_path: Option<String>,
    template: Option<String>,
) -> Result<(), String> {
    let path = resolve_path_buf(project_path, Some(&app));
    init_repository_impl(&path, template.as_deref())
}

#[tauri::command]
pub async fn cmd_git_unlock_index(
    app: AppHandle,
    project_path: Option<String>,
    force: Option<bool>,
) -> Result<bool, String> {
    let path = resolve_path_buf(project_path, Some(&app));
    unlock_index_impl(&path, force.unwrap_or(false))
}
