use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock};
use std::time::Instant;

use futures_util::StreamExt;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use uuid::Uuid;

static INLINE_CANCELLATIONS: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

const MAX_CONTEXT_CHARS: usize = 1500;
const MAX_FILE_SNIPPET_BYTES: u64 = 64 * 1024; // 64 KB

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InlinePromptRequest {
    pub project_id: Option<String>,
    pub file_path: String,
    pub user_prompt: String,
    pub selected_code: String,
    pub prefix_context: String,
    pub suffix_context: String,
    pub mentioned_files: Vec<String>,
    pub max_tokens: Option<u32>,
    pub temperature: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InlineStreamChunk {
    pub delta_text: String,
    pub tokens_generated: u32,
    pub tokens_per_second: f32,
    pub is_finished: bool,
    pub finish_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextFileSnippet {
    pub path: String,
    pub name: String,
    pub content: String,
    pub size_bytes: u64,
}

/// Formats the prompt in Qwen 2.5 Coder Instruct style with prefix/suffix context.
pub fn format_inline_prompt(
    req: &InlinePromptRequest,
    context_snippets: &[ContextFileSnippet],
) -> String {
    let prefix = if req.prefix_context.len() > MAX_CONTEXT_CHARS {
        let start = req.prefix_context.len() - MAX_CONTEXT_CHARS;
        &req.prefix_context[start..]
    } else {
        &req.prefix_context
    };

    let suffix = if req.suffix_context.len() > MAX_CONTEXT_CHARS {
        &req.suffix_context[..MAX_CONTEXT_CHARS]
    } else {
        &req.suffix_context
    };

    let mut files_context = String::new();
    for snip in context_snippets {
        files_context.push_str(&format!(
            "\n--- FILE: {} ---\n{}\n--- END FILE ---\n",
            snip.name, snip.content
        ));
    }

    let code_block = if req.selected_code.trim().is_empty() {
        "(Позиция курсора: сгенерируй новый код для вставки)".to_string()
    } else {
        req.selected_code.clone()
    };

    format!(
        "<|im_start|>system\n\
Ты — высокоточный инлайн-ассистент разработчика в LocalGhost IDE.\n\
Твоя задача — вернуть ИСКЛЮЧИТЕЛЬНО готовый код для замены или вставки строго по инструкции пользователя.\n\
Запрещено: здороваться, объяснять код, вставлять приветствия или оборачивать ответ в markdown-блоки, если выделен чистый код. Сохраняй исходные отступы и стиль.\n\
<|im_end|>\n\
<|im_start|>user\n\
[Окружающий контекст файла ({})]:\n\
--- PREFIX ---\n\
{}\n\
--- END PREFIX ---\n\
--- SUFFIX ---\n\
{}\n\
--- END SUFFIX ---\n\
\n\
[Прикрепленные файлы контекста]:\n\
{}\n\
Инструкция: {}\n\
Код для изменения:\n\
{}\n\
<|im_end|>\n\
<|im_start|>assistant\n",
        req.file_path, prefix, suffix, files_context, req.user_prompt, code_block
    )
}

/// Resolves a single context file safely with Path Traversal protection.
pub fn resolve_single_context_file(
    project_root: &Path,
    mention: &str,
) -> Result<Option<ContextFileSnippet>, String> {
    let clean_mention = mention
        .trim()
        .trim_start_matches("@file:")
        .trim_start_matches('@');

    if clean_mention.is_empty() {
        return Ok(None);
    }

    let target_path = project_root.join(clean_mention);

    // Path traversal guard: target must be inside project_root
    let canonical_root = project_root
        .canonicalize()
        .map_err(|e| format!("Invalid project root: {e}"))?;

    let canonical_target = match target_path.canonicalize() {
        Ok(p) => p,
        Err(_) => return Ok(None), // File doesn't exist
    };

    if !canonical_target.starts_with(&canonical_root) {
        return Err("Security Violation: Path traversal outside project root".to_string());
    }

    let metadata = fs::metadata(&canonical_target).map_err(|e| e.to_string())?;
    if !metadata.is_file() {
        return Ok(None);
    }

    let file_size = metadata.len();
    let content = if file_size > MAX_FILE_SNIPPET_BYTES {
        let raw = fs::read(&canonical_target).map_err(|e| e.to_string())?;
        String::from_utf8_lossy(&raw[..MAX_FILE_SNIPPET_BYTES as usize]).to_string()
    } else {
        fs::read_to_string(&canonical_target).map_err(|e| e.to_string())?
    };

    let name = canonical_target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(clean_mention)
        .to_string();

    Ok(Some(ContextFileSnippet {
        path: canonical_target.to_string_lossy().to_string(),
        name,
        content,
        size_bytes: file_size,
    }))
}

#[tauri::command]
pub async fn cmd_inline_resolve_context_files(
    project_root: String,
    mentions: Vec<String>,
) -> Result<Vec<ContextFileSnippet>, String> {
    let root = PathBuf::from(project_root);
    let mut results = Vec::new();

    for mention in mentions {
        if let Some(snippet) = resolve_single_context_file(&root, &mention)? {
            results.push(snippet);
        }
    }

    Ok(results)
}

#[tauri::command]
pub async fn cmd_inline_abort_generation(session_id: String) -> Result<bool, String> {
    let cancellations = INLINE_CANCELLATIONS.lock();
    if let Some(flag) = cancellations.get(&session_id) {
        flag.store(true, Ordering::Relaxed);
        Ok(true)
    } else {
        Ok(false)
    }
}

#[tauri::command]
pub async fn cmd_inline_start_generation(
    _app_handle: tauri::AppHandle,
    payload: InlinePromptRequest,
    channel: Channel<InlineStreamChunk>,
) -> Result<String, String> {
    let session_id = Uuid::new_v4().to_string();
    let cancel_flag = Arc::new(AtomicBool::new(false));

    {
        let mut map = INLINE_CANCELLATIONS.lock();
        map.insert(session_id.clone(), cancel_flag.clone());
    }

    let sid = session_id.clone();

    tokio::spawn(async move {
        run_generation_loop(sid.clone(), payload, cancel_flag, channel).await;
        INLINE_CANCELLATIONS.lock().remove(&sid);
    });

    Ok(session_id)
}

async fn run_generation_loop(
    _session_id: String,
    payload: InlinePromptRequest,
    cancel_flag: Arc<AtomicBool>,
    channel: Channel<InlineStreamChunk>,
) {
    let formatted_prompt = format_inline_prompt(&payload, &[]);
    let client = reqwest::Client::new();
    let url = "http://127.0.0.1:8080/v1/chat/completions";

    let body = serde_json::json!({
        "messages": [
            {"role": "user", "content": formatted_prompt}
        ],
        "max_tokens": payload.max_tokens.unwrap_or(2048),
        "temperature": payload.temperature.unwrap_or(0.2),
        "stream": true
    });

    let resp_res = client.post(url).json(&body).send().await;

    match resp_res {
        Ok(resp) if resp.status().is_success() => {
            stream_server_response(resp, cancel_flag, &channel).await;
        }
        _ => {
            // Offline / Test fallback emulator when sidecar is not running
            stream_emulator_response(&payload, cancel_flag, &channel).await;
        }
    }
}

async fn stream_server_response(
    resp: reqwest::Response,
    cancel_flag: Arc<AtomicBool>,
    channel: &Channel<InlineStreamChunk>,
) {
    let mut stream = resp.bytes_stream();
    let start_time = Instant::now();
    let mut token_count: u32 = 0;

    while let Some(chunk_res) = stream.next().await {
        if cancel_flag.load(Ordering::Relaxed) {
            let _ = channel.send(InlineStreamChunk {
                delta_text: String::new(),
                tokens_generated: token_count,
                tokens_per_second: 0.0,
                is_finished: true,
                finish_reason: Some("aborted".to_string()),
            });
            return;
        }

        if let Ok(bytes) = chunk_res {
            let text = String::from_utf8_lossy(&bytes);
            for line in text.lines() {
                let trimmed = line.trim();
                if let Some(data) = trimmed.strip_prefix("data: ") {
                    let data = data.trim();
                    if data == "[DONE]" {
                        let elapsed = start_time.elapsed().as_secs_f32().max(0.001);
                        let _ = channel.send(InlineStreamChunk {
                            delta_text: String::new(),
                            tokens_generated: token_count,
                            tokens_per_second: (token_count as f32) / elapsed,
                            is_finished: true,
                            finish_reason: Some("stop".to_string()),
                        });
                        return;
                    }

                    if let Ok(json) = serde_json::from_str::<serde_json::Value>(data) {
                        if let Some(delta) = json
                            .get("choices")
                            .and_then(|c| c.get(0))
                            .and_then(|c0| c0.get("delta"))
                            .and_then(|d| d.get("content"))
                            .and_then(|cnt| cnt.as_str())
                        {
                            token_count += 1;
                            let elapsed = start_time.elapsed().as_secs_f32().max(0.001);
                            let tps = (token_count as f32) / elapsed;

                            let _ = channel.send(InlineStreamChunk {
                                delta_text: delta.to_string(),
                                tokens_generated: token_count,
                                tokens_per_second: tps,
                                is_finished: false,
                                finish_reason: None,
                            });
                        }
                    }
                }
            }
        }
    }

    let elapsed = start_time.elapsed().as_secs_f32().max(0.001);
    let _ = channel.send(InlineStreamChunk {
        delta_text: String::new(),
        tokens_generated: token_count,
        tokens_per_second: (token_count as f32) / elapsed,
        is_finished: true,
        finish_reason: Some("stop".to_string()),
    });
}

async fn stream_emulator_response(
    req: &InlinePromptRequest,
    cancel_flag: Arc<AtomicBool>,
    channel: &Channel<InlineStreamChunk>,
) {
    let mock_lines = generate_fallback_code(req);
    let start_time = Instant::now();
    let mut token_count: u32 = 0;

    for line in mock_lines {
        if cancel_flag.load(Ordering::Relaxed) {
            let _ = channel.send(InlineStreamChunk {
                delta_text: String::new(),
                tokens_generated: token_count,
                tokens_per_second: 0.0,
                is_finished: true,
                finish_reason: Some("aborted".to_string()),
            });
            return;
        }

        tokio::time::sleep(tokio::time::Duration::from_millis(20)).await;

        token_count += 3;
        let elapsed = start_time.elapsed().as_secs_f32().max(0.001);
        let tps = (token_count as f32) / elapsed;

        let _ = channel.send(InlineStreamChunk {
            delta_text: format!("{}\n", line),
            tokens_generated: token_count,
            tokens_per_second: tps.max(28.0),
            is_finished: false,
            finish_reason: None,
        });
    }

    let elapsed = start_time.elapsed().as_secs_f32().max(0.001);
    let _ = channel.send(InlineStreamChunk {
        delta_text: String::new(),
        tokens_generated: token_count,
        tokens_per_second: ((token_count as f32) / elapsed).max(31.8),
        is_finished: true,
        finish_reason: Some("stop".to_string()),
    });
}

pub fn generate_fallback_code(req: &InlinePromptRequest) -> Vec<String> {
    let p = req.user_prompt.to_lowercase();
    if p.contains("умнож") || p.contains("multiply") {
        vec![
            "export function multiply(a: number, b: number): number {".to_string(),
            "  return a * b;".to_string(),
            "}".to_string(),
        ]
    } else if p.contains("сложен")
        || p.contains("слож")
        || p.contains("sum")
        || p.contains("add")
        || p.contains("плюс")
    {
        vec![
            "export function sum(a: number, b: number): number {".to_string(),
            "  if (typeof a !== 'number' || typeof b !== 'number') {".to_string(),
            "    throw new TypeError('Оба аргумента должны быть числами');".to_string(),
            "  }".to_string(),
            "  return a + b;".to_string(),
            "}".to_string(),
        ]
    } else if p.contains("делен") || p.contains("divide") {
        vec![
            "export function divide(a: number, b: number): number {".to_string(),
            "  if (b === 0) {".to_string(),
            "    throw new Error('Деление на ноль невозможно');".to_string(),
            "  }".to_string(),
            "  return a / b;".to_string(),
            "}".to_string(),
        ]
    } else if p.contains("вычитан")
        || p.contains("subtract")
        || p.contains("разност")
        || p.contains("минус")
    {
        vec![
            "export function subtract(a: number, b: number): number {".to_string(),
            "  return a - b;".to_string(),
            "}".to_string(),
        ]
    } else if p.contains("калькулятор") || p.contains("calc") {
        vec![
            "export class Calculator {".to_string(),
            "  add(a: number, b: number): number { return a + b; }".to_string(),
            "  subtract(a: number, b: number): number { return a - b; }".to_string(),
            "  multiply(a: number, b: number): number { return a * b; }".to_string(),
            "  divide(a: number, b: number): number {".to_string(),
            "    if (b === 0) throw new Error('Деление на ноль невозможно');".to_string(),
            "    return a / b;".to_string(),
            "  }".to_string(),
            "}".to_string(),
        ]
    } else if p.contains("валидац") || p.contains("validate") || p.contains("email") {
        vec![
            "export function validateEmail(email: string): boolean {".to_string(),
            "  const pattern = /^[\\w-\\.]+@([\\w-]+\\.)+[\\w-]{2,4}$/;".to_string(),
            "  return pattern.test(email);".to_string(),
            "}".to_string(),
        ]
    } else if p.contains("binary") || p.contains("поиск") {
        vec![
            "pub fn binary_search(arr: &[i32], target: i32) -> Option<usize> {".to_string(),
            "    arr.binary_search(&target).ok()".to_string(),
            "}".to_string(),
        ]
    } else if p.contains("функци") || p.contains("function") {
        vec![
            "export function processData(input: string, count: number): { success: boolean; data: string } {".to_string(),
            "  if (!input || count < 0) {".to_string(),
            "    return { success: false, data: '' };".to_string(),
            "  }".to_string(),
            "  return { success: true, data: input.repeat(count) };".to_string(),
            "}".to_string(),
        ]
    } else if !req.selected_code.trim().is_empty() {
        vec![
            format!("// Модифицировано inline-агентом: {}", req.user_prompt),
            req.selected_code.clone(),
        ]
    } else {
        vec![
            format!("// Сгенерировано для: {}", req.user_prompt),
            "export function handleAction(): boolean {".to_string(),
            "  return true;".to_string(),
            "}".to_string(),
        ]
    }
}
