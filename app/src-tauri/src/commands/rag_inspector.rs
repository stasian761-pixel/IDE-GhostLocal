use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use uuid::Uuid;

use crate::commands::indexer::{
    approximate_tokens, blob_to_vector, compute_embedding_768, cosine_similarity,
};
use crate::storage::db_manager::DatabaseManager;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RagChunkInspection {
    pub rowid_chunk: i64,
    pub chunk_id: String,
    pub relative_path: String,
    pub start_line: i32,
    pub end_line: i32,
    pub node_type: String,
    pub identifier_name: Option<String>,
    pub chunk_text: String,
    pub vector_similarity: f32, // 0.0 .. 1.0
    pub fts_rank: f32,          // 0.0 .. 1.0
    pub rrf_score: f32,         // Reciprocal Rank Fusion
    pub token_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContextBudgetEstimate {
    pub system_rules_tokens: usize,
    pub retrieved_chunks_tokens: usize,
    pub prompt_tokens: usize,
    pub max_context_limit: usize, // e.g. 16384
    pub total_prompt_tokens: usize,
    pub usage_percentage: f32,
    pub is_safe: bool, // true if < 80% of window
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RuleConflictItem {
    pub id: String,
    pub rule_a_id: String,
    pub rule_a_title: String,
    pub rule_b_id: String,
    pub rule_b_title: String,
    pub conflict_type: String, // "contradiction", "scope_overlap"
    pub description: String,
    pub suggested_resolutions: Vec<String>,
    pub resolved: bool,
}

// ----------------------------------------------------------------------------
// Reciprocal Rank Fusion (RRF) & Hybrid Search
// ----------------------------------------------------------------------------

pub fn compute_rrf_score(vec_rank: usize, fts_rank: usize) -> f32 {
    const K: f32 = 60.0;
    (1.0 / (K + (vec_rank + 1) as f32)) + (1.0 / (K + (fts_rank + 1) as f32))
}

/// Simple BM25-like keyword matching rank
pub fn compute_keyword_match_rank(query: &str, text: &str) -> f32 {
    let q_words: Vec<String> = query
        .split_whitespace()
        .map(|w| w.trim().to_lowercase())
        .filter(|w| !w.is_empty())
        .collect();

    if q_words.is_empty() {
        return 0.0;
    }

    let text_lower = text.to_lowercase();
    let mut hits = 0;
    for qw in &q_words {
        if text_lower.contains(qw) {
            hits += 1;
        }
    }

    hits as f32 / q_words.len() as f32
}

// ----------------------------------------------------------------------------
// Conflict Detection Logic
// ----------------------------------------------------------------------------

/// Conflict pairs of opposing concepts
const CONFLICT_OPPOSITES: &[(&[&str], &[&str], &str)] = &[
    (
        &["zustand", "use_store", "create_store"],
        &["usestate", "usereducer", "redux"],
        "Противоречие в управлении состоянием: один запрещает/рекомендует Zustand, другой — локальный useState/Redux",
    ),
    (
        &["tabs", "табуляция"],
        &["spaces", "пробелы", "2 spaces", "4 spaces"],
        "Конфликт форматирования отступов: табуляция против пробелов",
    ),
    (
        &["arrow function", "стрелочные"],
        &["function keyword", "декларативные функции"],
        "Конфликт синтаксиса функций: стрелочные против декларативных",
    ),
    (
        &["tailwind", "utility-first"],
        &["css modules", "styled-components", "sass"],
        "Конфликт стилизации: Tailwind CSS против CSS Modules / Styled Components",
    ),
    (
        &["any allowed", "разрешить any"],
        &["запрет any", "strict typescript", "no-explicit-any"],
        "Конфликт типизации: запрет any против разрешения any",
    ),
];

#[allow(clippy::too_many_arguments)]
pub fn detect_rule_pair_conflict(
    rule_a_id: &str,
    rule_a_title: &str,
    rule_a_text: &str,
    rule_a_glob: &str,
    rule_b_id: &str,
    rule_b_title: &str,
    rule_b_text: &str,
    rule_b_glob: &str,
) -> Option<RuleConflictItem> {
    // Check scope overlap
    let globs_overlap = rule_a_glob == rule_b_glob
        || rule_a_glob == "**/*"
        || rule_b_glob == "**/*"
        || rule_a_glob.starts_with(rule_b_glob.trim_end_matches("/**/*"))
        || rule_b_glob.starts_with(rule_a_glob.trim_end_matches("/**/*"));

    if !globs_overlap {
        return None;
    }

    let text_a = format!("{} {}", rule_a_title, rule_a_text).to_lowercase();
    let text_b = format!("{} {}", rule_b_title, rule_b_text).to_lowercase();

    for (group_a, group_b, desc) in CONFLICT_OPPOSITES {
        let has_a1 = group_a.iter().any(|k| text_a.contains(k));
        let has_b1 = group_b.iter().any(|k| text_b.contains(k));

        let has_a2 = group_b.iter().any(|k| text_a.contains(k));
        let has_b2 = group_a.iter().any(|k| text_b.contains(k));

        if (has_a1 && has_b1) || (has_a2 && has_b2) {
            return Some(RuleConflictItem {
                id: Uuid::new_v4().to_string(),
                rule_a_id: rule_a_id.to_string(),
                rule_a_title: rule_a_title.to_string(),
                rule_b_id: rule_b_id.to_string(),
                rule_b_title: rule_b_title.to_string(),
                conflict_type: "contradiction".to_string(),
                description: desc.to_string(),
                suggested_resolutions: vec![
                    format!("Деактивировать правило '{}'", rule_a_title),
                    format!("Деактивировать правило '{}'", rule_b_title),
                    "Сузить файловый scope_glob одного из правил".to_string(),
                ],
                resolved: false,
            });
        }
    }

    None
}

// ----------------------------------------------------------------------------
// Tauri IPC Commands
// ----------------------------------------------------------------------------

#[tauri::command]
pub async fn cmd_rag_inspect_query(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    _project_id: String,
    query: String,
    top_k: usize,
) -> Result<Vec<RagChunkInspection>, String> {
    let conn = db_manager.get_project_conn()?;
    let query_embedding = compute_embedding_768(&query);

    let mut stmt = conn
        .prepare(
            "SELECT c.rowid_chunk, c.id, f.file_path, c.start_line, c.end_line,
                    c.chunk_type, c.symbol_name, c.content, e.embedding_blob
             FROM code_chunks c
             JOIN indexed_files f ON c.file_id = f.id
             JOIN chunk_embeddings e ON e.chunk_id = c.id
             WHERE c.deleted_at IS NULL AND f.deleted_at IS NULL",
        )
        .map_err(|e| format!("Query prepare error: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            let rowid: i64 = row.get(0)?;
            let id: String = row.get(1)?;
            let file_path: String = row.get(2)?;
            let start_line: i32 = row.get(3)?;
            let end_line: i32 = row.get(4)?;
            let chunk_type: String = row.get(5)?;
            let symbol_name: Option<String> = row.get(6)?;
            let content: String = row.get(7)?;
            let blob: Vec<u8> = row.get(8)?;

            Ok((
                rowid,
                id,
                file_path,
                start_line,
                end_line,
                chunk_type,
                symbol_name,
                content,
                blob,
            ))
        })
        .map_err(|e| format!("Query map error: {e}"))?;

    let mut all_chunks = Vec::new();
    for r in rows.flatten() {
        let (rowid, id, path, s_line, e_line, n_type, sym, content, blob) = r;
        let emb = blob_to_vector(&blob);
        let vec_sim = cosine_similarity(&query_embedding, &emb);
        let fts_score = compute_keyword_match_rank(&query, &content);

        all_chunks.push((
            rowid, id, path, s_line, e_line, n_type, sym, content, vec_sim, fts_score,
        ));
    }

    // Rank by vector similarity
    let mut vec_ranked = all_chunks.clone();
    vec_ranked.sort_by(|a, b| b.8.partial_cmp(&a.8).unwrap_or(std::cmp::Ordering::Equal));
    let mut vec_rank_map = HashMap::new();
    for (rank, item) in vec_ranked.iter().enumerate() {
        vec_rank_map.insert(item.1.clone(), rank);
    }

    // Rank by FTS / keyword matching
    let mut fts_ranked = all_chunks.clone();
    fts_ranked.sort_by(|a, b| b.9.partial_cmp(&a.9).unwrap_or(std::cmp::Ordering::Equal));
    let mut fts_rank_map = HashMap::new();
    for (rank, item) in fts_ranked.iter().enumerate() {
        fts_rank_map.insert(item.1.clone(), rank);
    }

    // Compute RRF hybrid results
    let mut results = Vec::new();
    for item in all_chunks {
        let cid = item.1.clone();
        let vr = *vec_rank_map.get(&cid).unwrap_or(&999);
        let fr = *fts_rank_map.get(&cid).unwrap_or(&999);
        let rrf = compute_rrf_score(vr, fr);
        let tokens = approximate_tokens(&item.7) as usize;

        results.push(RagChunkInspection {
            rowid_chunk: item.0,
            chunk_id: item.1,
            relative_path: item.2,
            start_line: item.3,
            end_line: item.4,
            node_type: item.5,
            identifier_name: item.6,
            chunk_text: item.7,
            vector_similarity: item.8,
            fts_rank: item.9,
            rrf_score: rrf,
            token_count: tokens,
        });
    }

    results.sort_by(|a, b| {
        b.rrf_score
            .partial_cmp(&a.rrf_score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    if top_k > 0 && results.len() > top_k {
        results.truncate(top_k);
    }

    Ok(results)
}

#[tauri::command]
pub async fn cmd_rag_estimate_context_budget(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    _project_id: String,
    query: String,
    selected_chunk_ids: Vec<String>,
) -> Result<ContextBudgetEstimate, String> {
    let conn = db_manager.get_project_conn()?;
    const MAX_CONTEXT: usize = 16384;

    // 1. Calculate tokens of active rules
    let mut stmt = conn
        .prepare("SELECT COALESCE(instruction, rule_text) FROM learned_rules WHERE is_enabled = 1 AND deleted_at IS NULL")
        .map_err(|e| format!("Prepare error: {e}"))?;

    let rule_rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| format!("Query error: {e}"))?;

    let mut system_rules_tokens = 0;
    for r in rule_rows.flatten() {
        system_rules_tokens += approximate_tokens(&r) as usize;
    }

    // 2. Calculate tokens of selected retrieved chunks
    let mut retrieved_chunks_tokens = 0;
    if !selected_chunk_ids.is_empty() {
        for cid in &selected_chunk_ids {
            let content: Option<String> = conn
                .query_row(
                    "SELECT content FROM code_chunks WHERE id = ? AND deleted_at IS NULL",
                    [cid],
                    |row| row.get(0),
                )
                .ok();

            if let Some(c) = content {
                retrieved_chunks_tokens += approximate_tokens(&c) as usize;
            }
        }
    }

    let prompt_tokens = approximate_tokens(&query) as usize;
    let total_prompt_tokens = system_rules_tokens + retrieved_chunks_tokens + prompt_tokens;
    let usage_percentage = (total_prompt_tokens as f32 / MAX_CONTEXT as f32) * 100.0;
    let is_safe = total_prompt_tokens <= (MAX_CONTEXT as f32 * 0.8) as usize;

    Ok(ContextBudgetEstimate {
        system_rules_tokens,
        retrieved_chunks_tokens,
        prompt_tokens,
        max_context_limit: MAX_CONTEXT,
        total_prompt_tokens,
        usage_percentage,
        is_safe,
    })
}

#[tauri::command]
pub async fn cmd_rules_detect_conflicts(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    _project_id: String,
) -> Result<Vec<RuleConflictItem>, String> {
    let conn = db_manager.get_project_conn()?;

    let mut stmt = conn
        .prepare(
            "SELECT id, COALESCE(title, ''), COALESCE(instruction, rule_text), COALESCE(scope_glob, '**/*')
             FROM learned_rules
             WHERE is_enabled = 1 AND deleted_at IS NULL",
        )
        .map_err(|e| format!("Prepare error: {e}"))?;

    let rules: Vec<(String, String, String, String)> = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
            ))
        })
        .map_err(|e| format!("Query map error: {e}"))?
        .flatten()
        .collect();

    let mut conflicts = Vec::new();
    for i in 0..rules.len() {
        for j in (i + 1)..rules.len() {
            let (id_a, title_a, text_a, glob_a) = &rules[i];
            let (id_b, title_b, text_b, glob_b) = &rules[j];

            if let Some(c) = detect_rule_pair_conflict(
                id_a, title_a, text_a, glob_a, id_b, title_b, text_b, glob_b,
            ) {
                conflicts.push(c);
            }
        }
    }

    Ok(conflicts)
}

#[tauri::command]
pub async fn cmd_rules_resolve_conflict(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    _project_id: String,
    conflict_id: String,
    resolution_strategy: String,
    chosen_rule_id: Option<String>,
) -> Result<(), String> {
    let conn = db_manager.get_project_conn()?;
    let now = chrono::Utc::now().to_rfc3339();

    if let Some(rule_id) = chosen_rule_id {
        if resolution_strategy == "deactivate" {
            let _ = conn.execute(
                "UPDATE learned_rules SET is_enabled = 0, is_active = 0, updated_at = ? WHERE id = ?",
                rusqlite::params![&now, &rule_id],
            );
        }
    }

    // Mark in rule_conflicts table if present
    let _ = conn.execute(
        "UPDATE rule_conflicts SET resolved = 1, updated_at = ? WHERE id = ?",
        rusqlite::params![&now, &conflict_id],
    );

    Ok(())
}
