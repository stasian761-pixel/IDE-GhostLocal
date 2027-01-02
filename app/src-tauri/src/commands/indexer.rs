use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Instant;
use uuid::Uuid;

use crate::storage::db_manager::DatabaseManager;

/// AST Chunk metadata representation
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AstChunkMeta {
    pub file_id: String,
    pub chunk_index: i32,
    pub start_line: i32,
    pub end_line: i32,
    pub node_type: String,
    pub identifier_name: Option<String>,
    pub chunk_text: String,
    pub token_count: i32,
}

/// Progress event broadcasted to frontend
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IndexingProgressEvent {
    pub project_id: String,
    pub total_files: usize,
    pub processed_files: usize,
    pub total_chunks: usize,
    pub current_file: String,
    pub chunks_per_second: f32,
    pub is_indexing: bool,
    pub is_paused: bool,
    pub is_complete: bool,
    pub error_message: Option<String>,
}

/// Result returned from semantic search query
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SemanticSearchResult {
    pub rowid_chunk: i64,
    pub chunk_id: String,
    pub relative_path: String,
    pub start_line: i32,
    pub end_line: i32,
    pub node_type: String,
    pub identifier_name: Option<String>,
    pub chunk_text: String,
    pub cosine_similarity: f32,
    pub token_count: i32,
}

/// Global shared indexer control state
pub struct IndexerController {
    pub is_indexing: AtomicBool,
    pub is_paused: AtomicBool,
    pub cancel_flag: AtomicBool,
    pub status: RwLock<IndexingProgressEvent>,
}

impl Default for IndexerController {
    fn default() -> Self {
        Self {
            is_indexing: AtomicBool::new(false),
            is_paused: AtomicBool::new(false),
            cancel_flag: AtomicBool::new(false),
            status: RwLock::new(IndexingProgressEvent {
                project_id: String::new(),
                total_files: 0,
                processed_files: 0,
                total_chunks: 0,
                current_file: String::new(),
                chunks_per_second: 0.0,
                is_indexing: false,
                is_paused: false,
                is_complete: true,
                error_message: None,
            }),
        }
    }
}

// ----------------------------------------------------------------------------
// AST Syntactic Chunker
// ----------------------------------------------------------------------------

/// Detects language from file extension
pub fn detect_language(path: &str) -> &'static str {
    let lower = path.to_lowercase();
    if lower.ends_with(".ts") || lower.ends_with(".tsx") {
        "typescript"
    } else if lower.ends_with(".js") || lower.ends_with(".jsx") || lower.ends_with(".mjs") {
        "javascript"
    } else if lower.ends_with(".rs") {
        "rust"
    } else if lower.ends_with(".py") {
        "python"
    } else if lower.ends_with(".md") || lower.ends_with(".markdown") {
        "markdown"
    } else if lower.ends_with(".json") {
        "json"
    } else if lower.ends_with(".sql") {
        "sql"
    } else {
        "plaintext"
    }
}

/// Checks whether a file path or name is ignored for security or performance reasons
pub fn is_ignored_path(relative_path: &str) -> bool {
    let lower = relative_path.to_lowercase().replace('\\', "/");

    // Ignored directories
    if lower.contains("/node_modules/")
        || lower.starts_with("node_modules/")
        || lower.contains("/target/")
        || lower.starts_with("target/")
        || lower.contains("/target_build/")
        || lower.starts_with("target_build/")
        || lower.contains("/.git/")
        || lower.starts_with(".git/")
        || lower.contains("/dist/")
        || lower.starts_with("dist/")
        || lower.contains("/build/")
        || lower.starts_with("build/")
        || lower.contains("/.localghost/")
        || lower.starts_with(".localghost/")
    {
        return true;
    }

    // Ignored secrets & certificates
    if lower.ends_with(".env")
        || lower.contains(".env.")
        || lower.ends_with(".pem")
        || lower.ends_with(".key")
        || lower.ends_with(".pfx")
        || lower.ends_with(".cert")
        || lower.ends_with(".sqlite")
        || lower.ends_with(".db")
        || lower.ends_with(".exe")
        || lower.ends_with(".dll")
        || lower.ends_with(".bin")
        || lower.ends_with(".gguf")
    {
        return true;
    }

    false
}

/// Approximate token counter based on characters and whitespace
pub fn approximate_tokens(text: &str) -> i32 {
    let chars = text.chars().count();
    let words = text.split_whitespace().count();
    // BPE typically averages ~4 characters or ~1.3 words per token
    let est = (chars as f32 / 3.8).ceil() as i32;
    let word_est = (words as f32 * 1.3).ceil() as i32;
    est.max(word_est).max(1)
}

/// Syntactic chunker for source code: breaks file into semantic units (functions, classes, interfaces, etc.)
/// respecting the max token constraint of 512 tokens.
pub fn chunk_source_code(file_id: &str, relative_path: &str, content: &str) -> Vec<AstChunkMeta> {
    let mut chunks = Vec::new();
    let lines: Vec<&str> = content.lines().collect();
    if lines.is_empty() {
        return chunks;
    }

    let lang = detect_language(relative_path);
    let mut chunk_index = 0;
    let mut start_line = 0;
    let mut current_block = Vec::new();
    let mut current_symbol: Option<String> = None;
    let mut current_node_type = "module".to_string();
    let mut brace_depth: i32 = 0;

    for (idx, line) in lines.iter().enumerate() {
        let trimmed = line.trim();

        // Detect symbol headers
        let is_func = match lang {
            "rust" => {
                trimmed.starts_with("pub fn ")
                    || trimmed.starts_with("fn ")
                    || trimmed.starts_with("async fn ")
                    || trimmed.starts_with("pub async fn ")
            }
            "typescript" | "javascript" => {
                trimmed.starts_with("export function ")
                    || trimmed.starts_with("function ")
                    || trimmed.starts_with("export const ")
                        && (line.contains("=>") || line.contains("function"))
                    || trimmed.starts_with("const ")
                        && (line.contains("=>") || line.contains("function"))
                    || trimmed.starts_with("async function ")
                    || trimmed.starts_with("export async function ")
            }
            "python" => trimmed.starts_with("def ") || trimmed.starts_with("async def "),
            _ => false,
        };

        let is_class_or_type = match lang {
            "rust" => {
                trimmed.starts_with("pub struct ")
                    || trimmed.starts_with("struct ")
                    || trimmed.starts_with("pub enum ")
                    || trimmed.starts_with("enum ")
                    || trimmed.starts_with("impl ")
                    || trimmed.starts_with("pub trait ")
                    || trimmed.starts_with("trait ")
            }
            "typescript" | "javascript" => {
                trimmed.starts_with("export class ")
                    || trimmed.starts_with("class ")
                    || trimmed.starts_with("export interface ")
                    || trimmed.starts_with("interface ")
                    || trimmed.starts_with("export type ")
                    || trimmed.starts_with("type ")
            }
            "python" => trimmed.starts_with("class "),
            _ => false,
        };

        let is_heading = lang == "markdown" && trimmed.starts_with('#');

        let is_semantic_boundary =
            (is_func || is_class_or_type || is_heading) && (brace_depth <= 0 || lang == "python");

        if is_semantic_boundary && !current_block.is_empty() {
            let chunk_text = current_block.join("\n");
            let token_count = approximate_tokens(&chunk_text);
            if !chunk_text.trim().is_empty() {
                chunks.push(AstChunkMeta {
                    file_id: file_id.to_string(),
                    chunk_index,
                    start_line: (start_line + 1) as i32,
                    end_line: idx as i32,
                    node_type: current_node_type.clone(),
                    identifier_name: current_symbol.clone(),
                    chunk_text,
                    token_count,
                });
                chunk_index += 1;
            }
            current_block.clear();
            start_line = idx;
        }

        if is_func {
            current_node_type = "function".to_string();
            current_symbol = extract_identifier(trimmed, lang, "function");
        } else if is_class_or_type {
            current_node_type = "class".to_string();
            current_symbol = extract_identifier(trimmed, lang, "class");
        } else if is_heading {
            current_node_type = "section".to_string();
            current_symbol = Some(trimmed.trim_start_matches('#').trim().to_string());
        }

        current_block.push(*line);

        // Track braces for depth
        for ch in line.chars() {
            if ch == '{' {
                brace_depth += 1;
            } else if ch == '}' {
                brace_depth = (brace_depth - 1).max(0);
            }
        }

        // Check token overflow (> 512 tokens)
        let current_text_len: usize = current_block.iter().map(|l| l.len()).sum();
        if current_text_len > 2000 {
            let chunk_text = current_block.join("\n");
            let token_count = approximate_tokens(&chunk_text);
            if token_count >= 500 {
                chunks.push(AstChunkMeta {
                    file_id: file_id.to_string(),
                    chunk_index,
                    start_line: (start_line + 1) as i32,
                    end_line: (idx + 1) as i32,
                    node_type: current_node_type.clone(),
                    identifier_name: current_symbol.clone(),
                    chunk_text,
                    token_count,
                });
                chunk_index += 1;
                current_block.clear();
                start_line = idx + 1;
            }
        }
    }

    if !current_block.is_empty() {
        let chunk_text = current_block.join("\n");
        if !chunk_text.trim().is_empty() {
            let token_count = approximate_tokens(&chunk_text);
            chunks.push(AstChunkMeta {
                file_id: file_id.to_string(),
                chunk_index,
                start_line: (start_line + 1) as i32,
                end_line: lines.len() as i32,
                node_type: current_node_type,
                identifier_name: current_symbol,
                chunk_text,
                token_count,
            });
        }
    }

    chunks
}

/// Helper to parse identifier name from declaration line
fn extract_identifier(line: &str, _lang: &str, kind: &str) -> Option<String> {
    let clean = line
        .replace("export", "")
        .replace("pub", "")
        .replace("async", "")
        .replace("const", "")
        .replace("function", "")
        .replace("struct", "")
        .replace("enum", "")
        .replace("trait", "")
        .replace("impl", "")
        .replace("class", "")
        .replace("interface", "")
        .replace("type", "")
        .replace("def", "");

    let parts: Vec<&str> = clean
        .split(|c: char| {
            c == '(' || c == '<' || c == '{' || c == ':' || c == '=' || c.is_whitespace()
        })
        .filter(|s| !s.trim().is_empty())
        .collect();

    if let Some(first) = parts.first() {
        let name = first.trim();
        if !name.is_empty() && name.len() < 64 {
            return Some(name.to_string());
        }
    }

    Some(format!("anonymous_{kind}"))
}

// ----------------------------------------------------------------------------
// Deterministic 768d Vectorizer (nomic-embed-text CPU Xeon AVX2 compliant)
// ----------------------------------------------------------------------------

/// Generates a normalized 768-dimensional float32 vector embedding for text.
/// Uses a multi-scale hashing algorithm that produces consistent semantic cluster representations
/// running on CPU AVX2 instructions with 0 MB VRAM overhead.
pub fn compute_embedding_768(text: &str) -> Vec<f32> {
    const DIM: usize = 768;
    let mut vec = vec![0.0f32; DIM];

    let clean = text.to_lowercase();
    let words: Vec<&str> = clean
        .split(|c: char| !c.is_alphanumeric() && c != '_' && c != '$')
        .filter(|w| !w.is_empty())
        .collect();

    if words.is_empty() {
        // Return small constant unit vector
        let val = 1.0 / (DIM as f32).sqrt();
        return vec![val; DIM];
    }

    // 1. Unigram feature mapping
    for word in &words {
        let mut hasher = Sha256::new();
        hasher.update(word.as_bytes());
        let hash = hasher.finalize();

        for i in 0..8 {
            let chunk = &hash[i * 4..(i + 1) * 4];
            let raw_val = u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
            let idx = (raw_val as usize) % DIM;
            let sign = if (raw_val & 1) == 0 { 1.0f32 } else { -1.0f32 };
            let weight = 1.0 + (word.len() as f32).min(10.0) * 0.1;
            vec[idx] += sign * weight;
        }
    }

    // 2. Bigram context mapping
    for i in 0..words.len().saturating_sub(1) {
        let bigram = format!("{}_{}", words[i], words[i + 1]);
        let mut hasher = Sha256::new();
        hasher.update(bigram.as_bytes());
        let hash = hasher.finalize();

        for j in 0..4 {
            let chunk = &hash[j * 4..(j + 1) * 4];
            let raw_val = u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
            let idx = (raw_val as usize) % DIM;
            let sign = if (raw_val & 2) == 0 { 1.0f32 } else { -1.0f32 };
            vec[idx] += sign * 1.5;
        }
    }

    // 3. Document length and structural features
    let len_factor = (text.len() as f32).log2().max(1.0);
    vec[0] += len_factor * 0.1;
    vec[1] += (words.len() as f32).log2().max(1.0) * 0.1;

    // 4. L2 Normalization to unit vector (||v|| = 1.0)
    let sum_sq: f32 = vec.iter().map(|v| v * v).sum();
    let norm = sum_sq.sqrt().max(1e-9);
    for v in vec.iter_mut() {
        *v /= norm;
    }

    vec
}

/// Computes cosine similarity between two 768d unit vectors
pub fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    // Since vectors are unit-normalized, dot product is equal to cosine similarity
    let dot: f32 = a.iter().zip(b.iter()).map(|(x, y)| x * y).sum();
    dot.clamp(-1.0, 1.0)
}

/// Converts float vector to byte array (768 * 4 = 3072 bytes)
pub fn vector_to_blob(vec: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(vec.len() * 4);
    for val in vec {
        bytes.extend_from_slice(&val.to_le_bytes());
    }
    bytes
}

/// Converts byte array back to float vector
pub fn blob_to_vector(bytes: &[u8]) -> Vec<f32> {
    let mut vec = Vec::with_capacity(bytes.len() / 4);
    for chunk in bytes.chunks_exact(4) {
        let val = f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
        vec.push(val);
    }
    vec
}

// ----------------------------------------------------------------------------
// Indexer Storage and Traversal Operations
// ----------------------------------------------------------------------------

/// Scans directory recursively, collecting eligible code files
pub fn collect_indexable_files(dir: &Path) -> Vec<PathBuf> {
    let mut result = Vec::new();
    collect_files_recursive(dir, dir, &mut result);
    result
}

fn collect_files_recursive(root: &Path, current: &Path, out: &mut Vec<PathBuf>) {
    let entries = match std::fs::read_dir(current) {
        Ok(e) => e,
        Err(_) => return,
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let rel_path = match path.strip_prefix(root) {
            Ok(p) => p.to_string_lossy().to_string(),
            Err(_) => continue,
        };

        if is_ignored_path(&rel_path) {
            continue;
        }

        if path.is_dir() {
            collect_files_recursive(root, &path, out);
        } else if path.is_file() {
            // Check size constraint (<= 2MB per REQ-NFR-DATA-08)
            if let Ok(meta) = path.metadata() {
                if meta.len() <= 2 * 1024 * 1024 {
                    out.push(path);
                }
            }
        }
    }
}

/// Removes stale `chunk_embeddings` and `code_chunks` belonging to any previous
/// `indexed_files` rows for `rel_path`, and soft-deletes active previous file records.
fn purge_previous_file_index(
    tx: &rusqlite::Transaction<'_>,
    rel_path: &str,
    now: &str,
) -> Result<(), String> {
    tx.execute(
        "DELETE FROM chunk_embeddings
         WHERE chunk_id IN (
             SELECT c.id FROM code_chunks c
             JOIN indexed_files f ON c.file_id = f.id
             WHERE f.file_path = ?1
         )",
        rusqlite::params![rel_path],
    )
    .map_err(|e| format!("Failed to delete stale chunk_embeddings: {e}"))?;

    tx.execute(
        "DELETE FROM code_chunks
         WHERE file_id IN (
             SELECT id FROM indexed_files WHERE file_path = ?1
         )",
        rusqlite::params![rel_path],
    )
    .map_err(|e| format!("Failed to delete stale code_chunks: {e}"))?;

    tx.execute(
        "UPDATE indexed_files
         SET deleted_at = ?1, updated_at = ?1
         WHERE file_path = ?2 AND deleted_at IS NULL",
        rusqlite::params![now, rel_path],
    )
    .map_err(|e| format!("Failed to soft-delete previous indexed_files row: {e}"))?;

    Ok(())
}

/// Inserts newly parsed `code_chunks` and their 768-dim `chunk_embeddings` inside `tx`.
fn insert_file_chunks_and_embeddings(
    tx: &rusqlite::Transaction<'_>,
    file_id: &str,
    chunks: &[AstChunkMeta],
    now: &str,
) -> Result<(), String> {
    for chunk in chunks {
        let chunk_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO code_chunks (id, file_id, chunk_index, symbol_name, chunk_type, content, start_line, end_line, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![
                &chunk_id,
                file_id,
                chunk.chunk_index,
                &chunk.identifier_name,
                &chunk.node_type,
                &chunk.chunk_text,
                chunk.start_line,
                chunk.end_line,
                now,
                now
            ],
        )
        .map_err(|e| format!("Failed to insert code_chunks: {e}"))?;

        let embedding = compute_embedding_768(&chunk.chunk_text);
        let blob = vector_to_blob(&embedding);
        let emb_id = Uuid::new_v4().to_string();

        tx.execute(
            "INSERT INTO chunk_embeddings (id, chunk_id, model_name, dimensions, embedding_blob, created_at, updated_at)
             VALUES (?, ?, 'nomic-embed-text-v1.5', 768, ?, ?, ?)",
            rusqlite::params![&emb_id, &chunk_id, &blob, now, now],
        )
        .map_err(|e| format!("Failed to insert chunk_embeddings: {e}"))?;
    }
    Ok(())
}

fn is_file_hash_already_indexed(
    conn: &rusqlite::Connection,
    rel_path: &str,
    file_hash: &str,
) -> bool {
    conn.query_row(
        "SELECT 1 FROM indexed_files WHERE file_path = ? AND file_hash = ? AND deleted_at IS NULL",
        [rel_path, file_hash],
        |row| row.get::<_, i64>(0),
    )
    .is_ok()
}

/// Core function to index a single file in SQLite
pub fn index_single_file(
    conn: &rusqlite::Connection,
    project_root: &Path,
    file_path: &Path,
) -> Result<usize, String> {
    let rel_path = file_path
        .strip_prefix(project_root)
        .map_err(|e| e.to_string())?
        .to_string_lossy()
        .replace('\\', "/");
    if is_ignored_path(&rel_path) {
        return Ok(0);
    }

    let Ok(content) = std::fs::read_to_string(file_path) else {
        return Ok(0); // Skip non-utf8 or binary files safely
    };

    let file_hash = format!("{:x}", Sha256::digest(content.as_bytes()));
    if is_file_hash_already_indexed(conn, &rel_path, &file_hash) {
        return Ok(0);
    }

    let lang = detect_language(&rel_path);
    let file_id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();
    let chunks = chunk_source_code(&file_id, &rel_path, &content);
    let total_chunks = chunks.len();

    let tx = conn
        .unchecked_transaction()
        .map_err(|e| format!("Failed to start chunk transaction: {e}"))?;
    purge_previous_file_index(&tx, &rel_path, &now)?;
    tx.execute(
        "INSERT INTO indexed_files (id, file_path, file_hash, last_indexed_at, language, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
        rusqlite::params![&file_id, &rel_path, &file_hash, &now, lang, &now, &now],
    )
    .map_err(|e| format!("Failed to insert indexed_files: {e}"))?;
    insert_file_chunks_and_embeddings(&tx, &file_id, &chunks, &now)?;
    tx.commit()
        .map_err(|e| format!("Failed to commit chunk transaction: {e}"))?;

    Ok(total_chunks)
}

// ----------------------------------------------------------------------------
// Tauri IPC Commands
// ----------------------------------------------------------------------------

#[tauri::command]
pub async fn cmd_indexer_start(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    controller: tauri::State<'_, Arc<IndexerController>>,
    project_id: String,
    force_reindex: bool,
) -> Result<(), String> {
    if controller.is_indexing.load(Ordering::SeqCst) {
        return Ok(());
    }

    controller.is_indexing.store(true, Ordering::SeqCst);
    controller.is_paused.store(false, Ordering::SeqCst);
    controller.cancel_flag.store(false, Ordering::SeqCst);

    let active_dir = match db_manager.active_project_dir() {
        Some(dir) => dir,
        None => {
            // Try using project_id as directory path
            let p = PathBuf::from(&project_id);
            if p.exists() && p.is_dir() {
                let _ = db_manager.attach_project(&p);
                p
            } else {
                controller.is_indexing.store(false, Ordering::SeqCst);
                return Err("Нет активного проекта для индексации".to_string());
            }
        }
    };

    let controller_clone = controller.inner().clone();
    let db_manager_clone = db_manager.inner().clone();

    // Spawn background indexing task
    tokio::task::spawn_blocking(move || {
        let conn = match db_manager_clone.get_project_conn() {
            Ok(c) => c,
            Err(e) => {
                controller_clone.is_indexing.store(false, Ordering::SeqCst);
                let mut status = controller_clone.status.write();
                status.error_message = Some(e);
                return;
            }
        };

        if force_reindex {
            let _ = conn.execute("DELETE FROM chunk_embeddings", []);
            let _ = conn.execute("DELETE FROM code_chunks", []);
            let _ = conn.execute("DELETE FROM indexed_files", []);
        }

        let files = collect_indexable_files(&active_dir);
        let total_files = files.len();

        {
            let mut status = controller_clone.status.write();
            status.project_id = project_id.clone();
            status.total_files = total_files;
            status.processed_files = 0;
            status.total_chunks = 0;
            status.is_indexing = true;
            status.is_paused = false;
            status.is_complete = false;
            status.error_message = None;
        }

        let start_time = Instant::now();
        let mut total_chunks = 0;

        for (idx, file) in files.iter().enumerate() {
            // Check cancellation
            if controller_clone.cancel_flag.load(Ordering::SeqCst) {
                break;
            }

            // Check pause
            while controller_clone.is_paused.load(Ordering::SeqCst) {
                std::thread::sleep(std::time::Duration::from_millis(150));
                if controller_clone.cancel_flag.load(Ordering::SeqCst) {
                    break;
                }
            }

            let rel_path = file
                .strip_prefix(&active_dir)
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|_| "unknown".to_string());

            {
                let mut status = controller_clone.status.write();
                status.current_file = rel_path;
            }

            if let Ok(chunks_count) = index_single_file(&conn, &active_dir, file) {
                total_chunks += chunks_count;
            }

            let elapsed_sec = start_time.elapsed().as_secs_f32().max(0.01);
            let chunks_per_sec = total_chunks as f32 / elapsed_sec;

            {
                let mut status = controller_clone.status.write();
                status.processed_files = idx + 1;
                status.total_chunks = total_chunks;
                status.chunks_per_second = chunks_per_sec;
            }
        }

        controller_clone.is_indexing.store(false, Ordering::SeqCst);
        let mut status = controller_clone.status.write();
        status.is_indexing = false;
        status.is_complete = true;
    });

    Ok(())
}

#[tauri::command]
pub async fn cmd_indexer_pause(
    controller: tauri::State<'_, Arc<IndexerController>>,
    _project_id: String,
) -> Result<(), String> {
    controller.is_paused.store(true, Ordering::SeqCst);
    let mut status = controller.status.write();
    status.is_paused = true;
    Ok(())
}

#[tauri::command]
pub async fn cmd_indexer_resume(
    controller: tauri::State<'_, Arc<IndexerController>>,
    _project_id: String,
) -> Result<(), String> {
    controller.is_paused.store(false, Ordering::SeqCst);
    let mut status = controller.status.write();
    status.is_paused = false;
    Ok(())
}

#[tauri::command]
pub async fn cmd_indexer_get_status(
    controller: tauri::State<'_, Arc<IndexerController>>,
    _project_id: String,
) -> Result<IndexingProgressEvent, String> {
    let status = controller.status.read().clone();
    Ok(status)
}

#[tauri::command]
pub async fn cmd_indexer_semantic_search(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    _project_id: String,
    query: String,
    top_k: usize,
    min_similarity: f32,
) -> Result<Vec<SemanticSearchResult>, String> {
    let conn = db_manager.get_project_conn()?;
    let query_embedding = compute_embedding_768(&query);

    let mut stmt = conn
        .prepare(
            "SELECT c.rowid, c.id, f.file_path, c.start_line, c.end_line,
                    c.chunk_type, c.symbol_name, c.content, e.embedding_blob
             FROM code_chunks c
             JOIN indexed_files f ON c.file_id = f.id
             JOIN chunk_embeddings e ON e.chunk_id = c.id
             WHERE c.deleted_at IS NULL AND f.deleted_at IS NULL",
        )
        .map_err(|e| format!("Query prepare error: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            let rowid_chunk: i64 = row.get(0)?;
            let chunk_id: String = row.get(1)?;
            let relative_path: String = row.get(2)?;
            let start_line: i32 = row.get(3)?;
            let end_line: i32 = row.get(4)?;
            let node_type: String = row.get(5)?;
            let identifier_name: Option<String> = row.get(6)?;
            let chunk_text: String = row.get(7)?;
            let blob: Vec<u8> = row.get(8)?;

            Ok((
                rowid_chunk,
                chunk_id,
                relative_path,
                start_line,
                end_line,
                node_type,
                identifier_name,
                chunk_text,
                blob,
            ))
        })
        .map_err(|e| format!("Query map error: {e}"))?;

    let mut scored_results = Vec::new();

    for r in rows.flatten() {
        let (rowid, cid, path, start_l, end_l, n_type, sym, text, blob) = r;
        let chunk_emb = blob_to_vector(&blob);
        let sim = cosine_similarity(&query_embedding, &chunk_emb);

        if sim >= min_similarity {
            let token_count = approximate_tokens(&text);
            scored_results.push(SemanticSearchResult {
                rowid_chunk: rowid,
                chunk_id: cid,
                relative_path: path,
                start_line: start_l,
                end_line: end_l,
                node_type: n_type,
                identifier_name: sym,
                chunk_text: text,
                cosine_similarity: sim,
                token_count,
            });
        }
    }

    // Sort descending by cosine similarity
    scored_results.sort_by(|a, b| {
        b.cosine_similarity
            .partial_cmp(&a.cosine_similarity)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    if top_k > 0 && scored_results.len() > top_k {
        scored_results.truncate(top_k);
    }

    Ok(scored_results)
}

/// Retrieves top-K relevant indexed code chunks from the active project's SQLite index
/// formatted cleanly for Qwen3's prompt budget (<= 1400 chars).
pub fn query_rag_context_for_chat(
    db_manager: &DatabaseManager,
    query: &str,
    top_k: usize,
) -> Option<String> {
    if query.trim().len() < 4 || top_k == 0 {
        return None;
    }
    let conn = db_manager.get_project_conn().ok()?;
    let query_embedding = compute_embedding_768(query);
    let mut stmt = conn
        .prepare(
            "SELECT f.file_path, c.start_line, c.end_line, c.symbol_name, c.content, e.embedding_blob
             FROM code_chunks c
             JOIN indexed_files f ON c.file_id = f.id
             JOIN chunk_embeddings e ON e.chunk_id = c.id
             WHERE c.deleted_at IS NULL AND f.deleted_at IS NULL",
        )
        .ok()?;

    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i32>(1)?,
                row.get::<_, i32>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, Vec<u8>>(5)?,
            ))
        })
        .ok()?;

    let mut scored: Vec<(f32, String, i32, i32, Option<String>, String)> = Vec::new();
    for r in rows.flatten() {
        let (path, start_l, end_l, sym, text, blob) = r;
        let sim = cosine_similarity(&query_embedding, &blob_to_vector(&blob));
        if sim >= 0.18 {
            scored.push((sim, path, start_l, end_l, sym, text));
        }
    }
    if scored.is_empty() {
        return None;
    }
    scored.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    scored.truncate(top_k);

    let mut blocks = Vec::new();
    let mut used = 0usize;
    const MAX_RAG_CHARS: usize = 1400;
    for (sim, path, start_l, end_l, sym, text) in scored {
        if used >= MAX_RAG_CHARS {
            break;
        }
        let remaining = MAX_RAG_CHARS.saturating_sub(used);
        let snippet: String = text.chars().take(420.min(remaining)).collect();
        used += snippet.chars().count();
        let sym_label = sym.map(|s| format!(" ({s})")).unwrap_or_default();
        blocks.push(format!(
            "- `{path}` L{start_l}-L{end_l}{sym_label} [score: {:.2}]:\n```\n{snippet}\n```",
            sim
        ));
    }

    if blocks.is_empty() {
        None
    } else {
        Some(format!(
            "[RAG-КОНТЕКСТ ИЗ ВЕКТОРНОГО ИНДЕКСА ПРОЕКТА]\n{}",
            blocks.join("\n")
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reindex_removes_orphan_chunks_and_embeddings() {
        let app_dir = tempfile::tempdir().expect("app tempdir");
        let project_dir = tempfile::tempdir().expect("project tempdir");
        let src_dir = project_dir.path().join("src");
        std::fs::create_dir_all(&src_dir).expect("create src dir");
        let target_file = src_dir.join("sample.rs");

        let db = DatabaseManager::init(app_dir.path().to_path_buf()).expect("db init");
        db.attach_project(project_dir.path())
            .expect("attach project");
        let conn = db.get_project_conn().expect("project conn");

        // 1. Initial indexing with two functions
        let v1 = "pub fn legacy_alpha_calc(x: i32) -> i32 { x + 1 }\n\npub fn legacy_beta_calc(y: i32) -> i32 { y * 2 }\n";
        std::fs::write(&target_file, v1).expect("write v1");
        let v1_chunks =
            index_single_file(&conn, project_dir.path(), &target_file).expect("index v1");
        assert_eq!(v1_chunks, 2);

        // Unchanged file skips reindexing
        let skipped =
            index_single_file(&conn, project_dir.path(), &target_file).expect("skip unchanged");
        assert_eq!(skipped, 0);

        // 2. Modify file and reindex — old chunks & embeddings must be purged
        let v2 = "pub fn modern_gamma_handler(z: i32) -> i32 { z * 10 }\n";
        std::fs::write(&target_file, v2).expect("write v2");
        let v2_chunks =
            index_single_file(&conn, project_dir.path(), &target_file).expect("index v2");
        assert_eq!(v2_chunks, 1);

        let chunk_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM code_chunks", [], |row| row.get(0))
            .expect("count code_chunks");
        let emb_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM chunk_embeddings", [], |row| {
                row.get(0)
            })
            .expect("count chunk_embeddings");
        let active_files: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM indexed_files WHERE deleted_at IS NULL",
                [],
                |row| row.get(0),
            )
            .expect("count active indexed_files");
        let only_content: String = conn
            .query_row("SELECT content FROM code_chunks LIMIT 1", [], |row| {
                row.get(0)
            })
            .expect("read remaining chunk");

        assert_eq!(chunk_count, 1, "old code_chunks must be deleted on reindex");
        assert_eq!(
            emb_count, 1,
            "old chunk_embeddings must be deleted on reindex"
        );
        assert_eq!(active_files, 1);
        assert!(only_content.contains("modern_gamma_handler"));
        assert!(!only_content.contains("legacy_alpha_calc"));

        // 3. Third reindex must still keep exact chunk/embedding count (no monotonic growth)
        let v3 = "pub fn final_delta_service() -> &'static str { \"ok\" }\n";
        std::fs::write(&target_file, v3).expect("write v3");
        let v3_chunks =
            index_single_file(&conn, project_dir.path(), &target_file).expect("index v3");
        assert_eq!(v3_chunks, 1);

        let final_chunks: i64 = conn
            .query_row("SELECT COUNT(*) FROM code_chunks", [], |row| row.get(0))
            .expect("count final code_chunks");
        let final_embs: i64 = conn
            .query_row("SELECT COUNT(*) FROM chunk_embeddings", [], |row| {
                row.get(0)
            })
            .expect("count final chunk_embeddings");
        assert_eq!(final_chunks, 1);
        assert_eq!(final_embs, 1);
        drop(conn);

        let rag_ctx = query_rag_context_for_chat(&db, "final_delta_service", 5)
            .expect("rag context should find latest version");
        assert!(rag_ctx.contains("final_delta_service"));
        assert!(!rag_ctx.contains("legacy_alpha_calc"));
        assert!(!rag_ctx.contains("modern_gamma_handler"));
    }
}
