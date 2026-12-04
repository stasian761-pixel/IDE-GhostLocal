use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::commands::indexer::is_ignored_path;
use crate::storage::db_manager::DatabaseManager;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuickOpenFileMatch {
    pub relative_path: String,
    pub file_name: String,
    pub score: i32,
    pub match_indices: Vec<usize>,
    pub is_mru: bool,
}

pub struct QuickOpenState {
    pub cached_files: RwLock<Vec<String>>,
    pub mru_files: RwLock<VecDeque<String>>,
    pub current_project_dir: RwLock<Option<PathBuf>>,
}

impl Default for QuickOpenState {
    fn default() -> Self {
        Self {
            cached_files: RwLock::new(Vec::new()),
            mru_files: RwLock::new(VecDeque::with_capacity(30)),
            current_project_dir: RwLock::new(None),
        }
    }
}

// ----------------------------------------------------------------------------
// Nucleo-style Fast Fuzzy Matching
// ----------------------------------------------------------------------------

/// Fast fuzzy score calculator with character index matching
pub fn fuzzy_match(pattern: &str, candidate: &str) -> Option<(i32, Vec<usize>)> {
    if pattern.is_empty() {
        return Some((0, Vec::new()));
    }

    let pattern_chars: Vec<char> = pattern.to_lowercase().chars().collect();
    let candidate_chars: Vec<char> = candidate.chars().collect();
    let candidate_lower: Vec<char> = candidate.to_lowercase().chars().collect();

    let mut p_idx = 0;
    let mut match_indices = Vec::with_capacity(pattern_chars.len());
    let mut score = 0;
    let mut prev_match_idx: Option<usize> = None;

    for (c_idx, &c_lower) in candidate_lower.iter().enumerate() {
        if p_idx < pattern_chars.len() && c_lower == pattern_chars[p_idx] {
            match_indices.push(c_idx);

            // Base score for match
            score += 10;

            // Consecutive match bonus
            if let Some(prev) = prev_match_idx {
                if c_idx == prev + 1 {
                    score += 20;
                }
            }

            // Word boundary / separator bonus
            if c_idx == 0
                || candidate_chars[c_idx - 1] == '/'
                || candidate_chars[c_idx - 1] == '\\'
                || candidate_chars[c_idx - 1] == '_'
                || candidate_chars[c_idx - 1] == '-'
                || candidate_chars[c_idx - 1] == '.'
            {
                score += 30;
            }

            // CamelCase bonus
            if candidate_chars[c_idx].is_uppercase() {
                score += 15;
            }

            // Filename bonus (matches in filename are prioritized over directory path)
            if !candidate[c_idx..].contains('/') && !candidate[c_idx..].contains('\\') {
                score += 25;
            }

            prev_match_idx = Some(c_idx);
            p_idx += 1;
        }
    }

    if p_idx == pattern_chars.len() {
        // Penalty for length discrepancy
        let len_penalty = (candidate_chars.len() as i32 - pattern_chars.len() as i32) / 2;
        score = (score - len_penalty).max(1);
        Some((score, match_indices))
    } else {
        None
    }
}

/// Recursively scans project directory for all file paths
pub fn scan_project_paths(root: &Path) -> Vec<String> {
    let mut files = Vec::new();
    scan_paths_internal(root, root, &mut files);
    files
}

fn scan_paths_internal(root: &Path, current: &Path, out: &mut Vec<String>) {
    let entries = match std::fs::read_dir(current) {
        Ok(e) => e,
        Err(_) => return,
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let rel_path = match path.strip_prefix(root) {
            Ok(p) => p.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };

        if is_ignored_path(&rel_path) {
            continue;
        }

        if path.is_dir() {
            scan_paths_internal(root, &path, out);
        } else if path.is_file() {
            out.push(rel_path);
        }
    }
}

// ----------------------------------------------------------------------------
// Tauri IPC Commands
// ----------------------------------------------------------------------------

#[tauri::command]
pub async fn cmd_quick_open_refresh_cache(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    quick_open: tauri::State<'_, Arc<QuickOpenState>>,
    _project_id: String,
) -> Result<usize, String> {
    let dir = match db_manager.active_project_dir() {
        Some(d) => d,
        None => return Err("Активный проект не выбран".to_string()),
    };

    let files = scan_project_paths(&dir);
    let count = files.len();

    {
        let mut cache = quick_open.cached_files.write();
        *cache = files;
        let mut cur_dir = quick_open.current_project_dir.write();
        *cur_dir = Some(dir);
    }

    Ok(count)
}

#[tauri::command]
pub async fn cmd_quick_open_match(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    quick_open: tauri::State<'_, Arc<QuickOpenState>>,
    project_id: String,
    query: String,
    max_results: usize,
) -> Result<Vec<QuickOpenFileMatch>, String> {
    // If cache is empty or directory changed, refresh
    let active_dir = db_manager.active_project_dir();
    let need_refresh = {
        let cache = quick_open.cached_files.read();
        let cur_dir = quick_open.current_project_dir.read();
        cache.is_empty() || *cur_dir != active_dir
    };

    if need_refresh && active_dir.is_some() {
        let _ = cmd_quick_open_refresh_cache(db_manager, quick_open.clone(), project_id).await;
    }

    let trimmed = query.trim();

    // If query is empty, return MRU files
    if trimmed.is_empty() {
        return cmd_quick_open_get_mru(quick_open, max_results).await;
    }

    let cached = quick_open.cached_files.read();
    let mut matches = Vec::new();

    for path in cached.iter() {
        let file_name = path.rsplit('/').next().unwrap_or(path).to_string();
        if let Some((score, indices)) = fuzzy_match(trimmed, path) {
            matches.push(QuickOpenFileMatch {
                relative_path: path.clone(),
                file_name,
                score,
                match_indices: indices,
                is_mru: false,
            });
        }
    }

    // Sort descending by score
    matches.sort_by_key(|b| std::cmp::Reverse(b.score));

    if max_results > 0 && matches.len() > max_results {
        matches.truncate(max_results);
    }

    Ok(matches)
}

#[tauri::command]
pub async fn cmd_quick_open_get_mru(
    quick_open: tauri::State<'_, Arc<QuickOpenState>>,
    limit: usize,
) -> Result<Vec<QuickOpenFileMatch>, String> {
    let mru = quick_open.mru_files.read();
    let cached = quick_open.cached_files.read();

    let mut result = Vec::new();
    let mut added = std::collections::HashSet::new();

    // 1. First add MRU items
    for path in mru.iter() {
        let file_name = path.rsplit('/').next().unwrap_or(path).to_string();
        result.push(QuickOpenFileMatch {
            relative_path: path.clone(),
            file_name,
            score: 1000,
            match_indices: Vec::new(),
            is_mru: true,
        });
        added.insert(path.clone());
        if limit > 0 && result.len() >= limit {
            return Ok(result);
        }
    }

    // 2. Fill remainder with cached files
    for path in cached.iter() {
        if !added.contains(path) {
            let file_name = path.rsplit('/').next().unwrap_or(path).to_string();
            result.push(QuickOpenFileMatch {
                relative_path: path.clone(),
                file_name,
                score: 100,
                match_indices: Vec::new(),
                is_mru: false,
            });
            if limit > 0 && result.len() >= limit {
                break;
            }
        }
    }

    Ok(result)
}

#[tauri::command]
pub async fn cmd_quick_open_record_opened(
    quick_open: tauri::State<'_, Arc<QuickOpenState>>,
    file_path: String,
) -> Result<(), String> {
    let clean = file_path.replace('\\', "/");
    let mut mru = quick_open.mru_files.write();
    mru.retain(|p| p != &clean);
    mru.push_front(clean);
    if mru.len() > 30 {
        mru.pop_back();
    }
    Ok(())
}
