use serde::{Deserialize, Serialize};
use similar::{ChangeTag, TextDiff};
use std::sync::Arc;

use crate::commands::fs_workspace::{write_file_atomic_impl, FileWritePayload};
use crate::storage::DatabaseManager;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DiffChangeTag {
    Equal,
    Delete,
    Insert,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiffSubChunk {
    pub tag: DiffChangeTag,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub tag: DiffChangeTag,
    pub old_line_num: Option<usize>,
    pub new_line_num: Option<usize>,
    pub content: String,
    pub sub_chunks: Vec<DiffSubChunk>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiffHunk {
    pub id: String,
    pub old_start: usize,
    pub old_lines_count: usize,
    pub new_start: usize,
    pub new_lines_count: usize,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileDiffCalculationResult {
    pub file_path: String,
    pub total_additions: usize,
    pub total_deletions: usize,
    pub hunks: Vec<DiffHunk>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyPatchPayload {
    pub project_id: Option<String>,
    pub file_path: String,
    pub patched_content: String,
    pub trigger_source: String,
    pub prompt_summary: String,
}

/// Computes intra-line word differences between adjacent deleted and inserted lines.
fn compute_intra_line_differences(lines: &mut [DiffLine]) {
    let mut i = 0;
    while i < lines.len() {
        if lines[i].tag == DiffChangeTag::Delete
            && i + 1 < lines.len()
            && lines[i + 1].tag == DiffChangeTag::Insert
        {
            let old_str = lines[i].content.clone();
            let new_str = lines[i + 1].content.clone();

            let word_diff = TextDiff::from_words(&old_str, &new_str);
            let mut old_sub = Vec::new();
            let mut new_sub = Vec::new();

            for change in word_diff.iter_all_changes() {
                match change.tag() {
                    ChangeTag::Equal => {
                        old_sub.push(DiffSubChunk {
                            tag: DiffChangeTag::Equal,
                            text: change.value().to_string(),
                        });
                        new_sub.push(DiffSubChunk {
                            tag: DiffChangeTag::Equal,
                            text: change.value().to_string(),
                        });
                    }
                    ChangeTag::Delete => {
                        old_sub.push(DiffSubChunk {
                            tag: DiffChangeTag::Delete,
                            text: change.value().to_string(),
                        });
                    }
                    ChangeTag::Insert => {
                        new_sub.push(DiffSubChunk {
                            tag: DiffChangeTag::Insert,
                            text: change.value().to_string(),
                        });
                    }
                }
            }

            if !old_sub.is_empty() {
                lines[i].sub_chunks = old_sub;
            }
            if !new_sub.is_empty() {
                lines[i + 1].sub_chunks = new_sub;
            }
            i += 2;
        } else {
            i += 1;
        }
    }
}

/// Core implementation for calculating line and hunk diffs.
pub fn compute_hunks_impl(
    old_content: &str,
    new_content: &str,
    file_path: &str,
) -> FileDiffCalculationResult {
    let text_diff = TextDiff::from_lines(old_content, new_content);
    let mut total_additions = 0;
    let mut total_deletions = 0;
    let mut hunks = Vec::new();

    for (hunk_idx, group) in text_diff.grouped_ops(3).iter().enumerate() {
        let mut hunk_lines = Vec::new();
        let (old_start, old_lines_count, new_start, new_lines_count) =
            if let (Some(first), Some(last)) = (group.first(), group.last()) {
                (
                    first.old_range().start + 1,
                    last.old_range().end.saturating_sub(first.old_range().start),
                    first.new_range().start + 1,
                    last.new_range().end.saturating_sub(first.new_range().start),
                )
            } else {
                (1, 0, 1, 0)
            };

        for op in group {
            for change in text_diff.iter_changes(op) {
                let tag = match change.tag() {
                    ChangeTag::Equal => DiffChangeTag::Equal,
                    ChangeTag::Delete => {
                        total_deletions += 1;
                        DiffChangeTag::Delete
                    }
                    ChangeTag::Insert => {
                        total_additions += 1;
                        DiffChangeTag::Insert
                    }
                };

                let old_line_num = change.old_index().map(|i| i + 1);
                let new_line_num = change.new_index().map(|i| i + 1);

                let content = change.value().trim_end_matches(['\r', '\n']).to_string();
                let sub_chunks = vec![DiffSubChunk {
                    tag: tag.clone(),
                    text: content.clone(),
                }];

                hunk_lines.push(DiffLine {
                    tag,
                    old_line_num,
                    new_line_num,
                    content,
                    sub_chunks,
                });
            }
        }

        compute_intra_line_differences(&mut hunk_lines);

        hunks.push(DiffHunk {
            id: format!("hunk-{}", hunk_idx + 1),
            old_start,
            old_lines_count,
            new_start,
            new_lines_count,
            lines: hunk_lines,
        });
    }

    FileDiffCalculationResult {
        file_path: file_path.to_string(),
        total_additions,
        total_deletions,
        hunks,
    }
}

/// Applies only selected hunks to the original content.
pub fn apply_selected_hunks_impl(
    original_content: &str,
    modified_content: &str,
    accepted_hunk_ids: &[String],
) -> Result<String, String> {
    let diff_result = compute_hunks_impl(original_content, modified_content, "target");
    let accepted_set: std::collections::HashSet<&str> =
        accepted_hunk_ids.iter().map(|s| s.as_str()).collect();

    let orig_lines: Vec<&str> = original_content.lines().collect();
    let mut result_lines: Vec<String> = Vec::new();
    let mut current_orig_idx = 0usize;

    for hunk in &diff_result.hunks {
        let hunk_start_0 = hunk.old_start.saturating_sub(1);
        let hunk_end_0 = hunk_start_0 + hunk.old_lines_count;

        // Add untouched lines prior to this hunk
        while current_orig_idx < hunk_start_0 && current_orig_idx < orig_lines.len() {
            result_lines.push(orig_lines[current_orig_idx].to_string());
            current_orig_idx += 1;
        }

        let is_accepted = accepted_set.contains(hunk.id.as_str());
        if is_accepted {
            for line in &hunk.lines {
                if line.tag == DiffChangeTag::Equal || line.tag == DiffChangeTag::Insert {
                    result_lines.push(line.content.clone());
                }
            }
        } else {
            // Keep original lines within this hunk
            for idx in hunk_start_0..hunk_end_0 {
                if idx < orig_lines.len() {
                    result_lines.push(orig_lines[idx].to_string());
                }
            }
        }

        current_orig_idx = hunk_end_0;
    }

    // Add remaining original lines after the last hunk
    while current_orig_idx < orig_lines.len() {
        result_lines.push(orig_lines[current_orig_idx].to_string());
        current_orig_idx += 1;
    }

    // Preserve original line ending style
    let separator = if original_content.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };

    let mut output = result_lines.join(separator);
    if (original_content.ends_with('\n') || modified_content.ends_with('\n'))
        && !output.ends_with('\n')
    {
        output.push_str(separator);
    }

    Ok(output)
}

#[tauri::command]
pub async fn cmd_diff_compute_hunks(
    old_content: String,
    new_content: String,
    file_path: String,
) -> Result<FileDiffCalculationResult, String> {
    Ok(compute_hunks_impl(&old_content, &new_content, &file_path))
}

#[tauri::command]
pub async fn cmd_diff_apply_full(
    payload: ApplyPatchPayload,
    _db_manager: tauri::State<'_, Arc<DatabaseManager>>,
) -> Result<bool, String> {
    write_file_atomic_impl(FileWritePayload {
        file_path: payload.file_path,
        content: payload.patched_content,
        expected_mtime_ms: None,
    })?;

    Ok(true)
}

#[tauri::command]
pub async fn cmd_diff_apply_selected_hunks(
    file_path: String,
    original_content: String,
    modified_content: String,
    accepted_hunk_ids: Vec<String>,
) -> Result<String, String> {
    let merged =
        apply_selected_hunks_impl(&original_content, &modified_content, &accepted_hunk_ids)?;

    // Atomically write merged content to disk
    write_file_atomic_impl(FileWritePayload {
        file_path,
        content: merged.clone(),
        expected_mtime_ms: None,
    })?;

    Ok(merged)
}
