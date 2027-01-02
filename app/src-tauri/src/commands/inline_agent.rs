use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use uuid::Uuid;

use crate::commands::git_staging::resolve_path_buf;
use crate::inference::sidecar::LlamaSidecarSupervisor;

static INLINE_CANCELLATIONS: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

static INLINE_HTTP_CLIENT: LazyLock<Result<reqwest::Client, String>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("Ошибка инициализации HTTP-клиента inline-агента: {e}"))
});

const MAX_CONTEXT_CHARS: usize = 1500;
const MAX_FILE_SNIPPET_BYTES: u64 = 64 * 1024; // 64 KB

pub const INLINE_SYSTEM_PROMPT: &str = "\
Ты — высокоточный инлайн-ассистент разработчика в LocalGhost IDE.\n\
Твоя задача — вернуть ИСКЛЮЧИТЕЛЬНО готовый код для замены или вставки строго по инструкции пользователя.\n\
Запрещено: здороваться, объяснять код, выводить размышления или оборачивать ответ в markdown-блоки, если выделен чистый код. Сохраняй исходные отступы и стиль.";

fn slice_tail_chars(input: &str, max_chars: usize) -> &str {
    let total = input.chars().count();
    if total <= max_chars {
        return input;
    }
    let skip = total - max_chars;
    match input.char_indices().nth(skip) {
        Some((byte_idx, _)) => &input[byte_idx..],
        None => input,
    }
}

fn slice_head_chars(input: &str, max_chars: usize) -> &str {
    match input.char_indices().nth(max_chars) {
        Some((byte_idx, _)) => &input[..byte_idx],
        None => input,
    }
}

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

/// Formats the clean user prompt with UTF-8 safe prefix/suffix context (no manual ChatML tokens).
pub fn format_inline_prompt(
    req: &InlinePromptRequest,
    context_snippets: &[ContextFileSnippet],
) -> String {
    let prefix = slice_tail_chars(&req.prefix_context, MAX_CONTEXT_CHARS);
    let suffix = slice_head_chars(&req.suffix_context, MAX_CONTEXT_CHARS);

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
        "[Окружающий контекст файла ({})]:\n\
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
{}",
        req.file_path, prefix, suffix, files_context, req.user_prompt, code_block
    )
}

/// Builds the OpenAI-compatible payload for Reactive Mode (`Ctrl+K`) with thinking disabled.
pub fn build_inline_request_body(
    formatted_user_prompt: &str,
    payload: &InlinePromptRequest,
) -> serde_json::Value {
    serde_json::json!({
        "messages": [
            {"role": "system", "content": INLINE_SYSTEM_PROMPT},
            {"role": "user", "content": formatted_user_prompt}
        ],
        "max_tokens": payload.max_tokens.unwrap_or(2048),
        "temperature": payload.temperature.unwrap_or(0.1),
        "cache_prompt": true,
        "chat_template_kwargs": {
            "enable_thinking": false
        },
        "stream": true
    })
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

fn parse_single_sse_line(line: &str) -> Option<Result<String, ()>> {
    let data = line.trim().strip_prefix("data:").map(str::trim)?;
    if data == "[DONE]" {
        return Some(Err(()));
    }
    let json = serde_json::from_str::<serde_json::Value>(data).ok()?;
    let delta = json
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c0| c0.get("delta"))
        .and_then(|d| d.get("content"))
        .and_then(|cnt| cnt.as_str())?;
    Some(Ok(delta.to_string()))
}

/// Extracts completed SSE `data:` lines from raw TCP byte buffer `raw_buf`, keeping incomplete
/// trailing bytes (including split multi-byte UTF-8 sequences like Cyrillic) intact until the next chunk.
/// Supports both `data: {...}` and `data:{...}`. Returns `(content_deltas, saw_done)`.
pub fn parse_inline_sse_bytes(raw_buf: &mut Vec<u8>) -> (Vec<String>, bool) {
    let mut deltas = Vec::new();
    while let Some(nl) = raw_buf.iter().position(|&b| b == b'\n') {
        let line_bytes: Vec<u8> = raw_buf.drain(..=nl).collect();
        let line = String::from_utf8_lossy(&line_bytes);
        match parse_single_sse_line(&line) {
            Some(Err(())) => return (deltas, true),
            Some(Ok(delta)) => deltas.push(delta),
            None => {}
        }
    }
    (deltas, false)
}

/// Extracts completed SSE `data:` lines from `line_buf`, keeping any incomplete trailing line
/// intact for the next chunk. Supports both `data: {...}` and `data:{...}`.
/// Returns `(content_deltas, saw_done)`.
pub fn parse_inline_sse_lines(line_buf: &mut String) -> (Vec<String>, bool) {
    let mut deltas = Vec::new();
    while let Some(nl) = line_buf.find('\n') {
        let line = line_buf[..nl].to_string();
        line_buf.drain(..=nl);
        match parse_single_sse_line(&line) {
            Some(Err(())) => return (deltas, true),
            Some(Ok(delta)) => deltas.push(delta),
            None => {}
        }
    }
    (deltas, false)
}

/// Sends an inline chat completion request to `llama-server` and returns honest `Err(...)`
/// on network failures or non-2xx HTTP statuses (no silent fake emulator fallback).
pub async fn send_inline_completion_request(
    client: &reqwest::Client,
    endpoint_url: &str,
    body: &serde_json::Value,
) -> Result<reqwest::Response, String> {
    let resp = client
        .post(endpoint_url)
        .json(body)
        .send()
        .await
        .map_err(|e| format!("Не удалось подключиться к llama-server ({endpoint_url}): {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_body = resp.text().await.unwrap_or_default();
        let snippet: String = err_body.trim().chars().take(240).collect();
        let detail = if snippet.is_empty() {
            status.canonical_reason().unwrap_or("").to_string()
        } else {
            snippet
        };
        return Err(format!(
            "llama-server вернул ошибку HTTP {status}: {detail}"
        ));
    }

    Ok(resp)
}

#[tauri::command]
pub async fn cmd_inline_start_generation(
    app_handle: tauri::AppHandle,
    supervisor: tauri::State<'_, Arc<LlamaSidecarSupervisor>>,
    payload: InlinePromptRequest,
    channel: Channel<InlineStreamChunk>,
) -> Result<String, String> {
    let client = INLINE_HTTP_CLIENT.as_ref().map_err(Clone::clone)?;
    let (host, port) = supervisor.resolve_live_host_port().await;
    let endpoint_url = format!("http://{host}:{port}/v1/chat/completions");
    let project_root = resolve_path_buf(payload.project_id.clone(), Some(&app_handle));

    let mut context_snippets = Vec::new();
    for mention in &payload.mentioned_files {
        if let Ok(Some(snippet)) = resolve_single_context_file(&project_root, mention) {
            context_snippets.push(snippet);
        }
    }

    let formatted_prompt = format_inline_prompt(&payload, &context_snippets);
    let body = build_inline_request_body(&formatted_prompt, &payload);
    let resp = send_inline_completion_request(client, &endpoint_url, &body).await?;

    let session_id = Uuid::new_v4().to_string();
    let cancel_flag = Arc::new(AtomicBool::new(false));
    INLINE_CANCELLATIONS
        .lock()
        .insert(session_id.clone(), cancel_flag.clone());

    let sid = session_id.clone();
    tokio::spawn(async move {
        stream_server_response(resp, cancel_flag, &channel).await;
        INLINE_CANCELLATIONS.lock().remove(&sid);
    });

    Ok(session_id)
}

fn emit_finished_chunk(
    channel: &Channel<InlineStreamChunk>,
    token_count: u32,
    start_time: Instant,
    reason: &str,
) {
    let elapsed = start_time.elapsed().as_secs_f32().max(0.001);
    let tps = if reason == "aborted" {
        0.0
    } else {
        (token_count as f32) / elapsed
    };
    let _ = channel.send(InlineStreamChunk {
        delta_text: String::new(),
        tokens_generated: token_count,
        tokens_per_second: tps,
        is_finished: true,
        finish_reason: Some(reason.to_string()),
    });
}

fn emit_parsed_deltas(
    deltas: Vec<String>,
    token_count: &mut u32,
    start_time: Instant,
    channel: &Channel<InlineStreamChunk>,
) {
    for delta in deltas {
        *token_count += 1;
        let elapsed = start_time.elapsed().as_secs_f32().max(0.001);
        let _ = channel.send(InlineStreamChunk {
            delta_text: delta,
            tokens_generated: *token_count,
            tokens_per_second: (*token_count as f32) / elapsed,
            is_finished: false,
            finish_reason: None,
        });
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
    let mut raw_buf: Vec<u8> = Vec::new();

    while let Some(chunk_res) = stream.next().await {
        if cancel_flag.load(Ordering::Relaxed) {
            emit_finished_chunk(channel, token_count, start_time, "aborted");
            return;
        }
        let bytes = match chunk_res {
            Ok(b) => b,
            Err(err) => {
                tracing::warn!(
                    target: "localghost::commands::inline_agent",
                    error = %err,
                    "Ошибка чтения SSE-потока inline-агента"
                );
                emit_finished_chunk(channel, token_count, start_time, &format!("error: {err}"));
                return;
            }
        };
        raw_buf.extend_from_slice(&bytes);
        let (deltas, saw_done) = parse_inline_sse_bytes(&mut raw_buf);
        emit_parsed_deltas(deltas, &mut token_count, start_time, channel);
        if saw_done {
            emit_finished_chunk(channel, token_count, start_time, "stop");
            return;
        }
    }

    if raw_buf.iter().any(|b| !b.is_ascii_whitespace()) {
        raw_buf.push(b'\n');
        let (deltas, _) = parse_inline_sse_bytes(&mut raw_buf);
        emit_parsed_deltas(deltas, &mut token_count, start_time, channel);
    }

    emit_finished_chunk(channel, token_count, start_time, "stop");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_request() -> InlinePromptRequest {
        InlinePromptRequest {
            project_id: None,
            file_path: "src/app.ts".to_string(),
            user_prompt: "добавь валидацию".to_string(),
            selected_code: "const x = 1;".to_string(),
            prefix_context: "привет ".repeat(400),
            suffix_context: "мир ".repeat(500),
            mentioned_files: vec!["src/utils.ts".to_string()],
            max_tokens: Some(512),
            temperature: None,
        }
    }

    #[test]
    fn test_format_inline_prompt_has_no_raw_chatml_tokens_and_handles_cyrillic() {
        let req = sample_request();
        let prompt = format_inline_prompt(&req, &[]);
        assert!(!prompt.contains("<|im_start|>"));
        assert!(!prompt.contains("<|im_end|>"));
        assert!(prompt.contains("добавь валидацию"));
        assert!(prompt.contains("const x = 1;"));
    }

    #[test]
    fn test_build_inline_request_body_uses_reactive_dual_mode() {
        let req = sample_request();
        let formatted = format_inline_prompt(&req, &[]);
        let body = build_inline_request_body(&formatted, &req);

        assert_eq!(body["messages"][0]["role"], "system");
        assert_eq!(body["messages"][1]["role"], "user");
        assert_eq!(body["cache_prompt"], true);
        assert_eq!(body["chat_template_kwargs"]["enable_thinking"], false);
        assert_eq!(body["stream"], true);
        let temp = body["temperature"].as_f64().unwrap_or(1.0);
        assert!((temp - 0.1).abs() < 0.01);
    }

    #[test]
    fn test_parse_inline_sse_lines_handles_split_tcp_chunks_and_no_space_data_prefix() {
        let mut line_buf = String::new();

        // Chunk 1 breaks JSON right in the middle of a token line
        line_buf.push_str("data: {\"choices\":[{\"delta\":{\"content\":\"fn \"}}]}\n");
        line_buf.push_str("data:{\"choices\":[{\"del");
        let (deltas1, done1) = parse_inline_sse_lines(&mut line_buf);
        assert_eq!(deltas1, vec!["fn ".to_string()]);
        assert!(!done1);
        assert_eq!(line_buf, "data:{\"choices\":[{\"del");

        // Chunk 2 completes the split JSON (without space after `data:`) and sends `[DONE]`
        line_buf.push_str("ta\":{\"content\":\"main()\"}}]}\ndata:[DONE]\n");
        let (deltas2, done2) = parse_inline_sse_lines(&mut line_buf);
        assert_eq!(deltas2, vec!["main()".to_string()]);
        assert!(done2);
    }

    #[test]
    fn test_parse_inline_sse_bytes_preserves_split_multibyte_cyrillic_utf8() {
        let full_line = "data: {\"choices\":[{\"delta\":{\"content\":\"Привет, мир!\"}}]}\n";
        let full_bytes = full_line.as_bytes();
        // Find the first byte of 2-byte UTF-8 Cyrillic 'П' (0xD0 0x9F) and split right between its 2 bytes
        let split_pos = full_bytes
            .iter()
            .position(|&b| b == 0xD0)
            .expect("must find Cyrillic leading byte")
            + 1;
        assert_eq!(full_bytes[split_pos], 0x9F);

        let mut raw_buf = Vec::new();
        raw_buf.extend_from_slice(&full_bytes[..split_pos]);
        let (d1, done1) = parse_inline_sse_bytes(&mut raw_buf);
        assert!(d1.is_empty());
        assert!(!done1);

        raw_buf.extend_from_slice(&full_bytes[split_pos..]);
        raw_buf.extend_from_slice(b"data:[DONE]\n");
        let (d2, done2) = parse_inline_sse_bytes(&mut raw_buf);
        assert_eq!(d2, vec!["Привет, мир!".to_string()]);
        assert!(!d2[0].contains('\u{FFFD}'));
        assert!(done2);
    }

    #[tokio::test]
    async fn test_send_inline_completion_request_returns_honest_error_on_http_500() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.expect("accept");
            let mut buf = [0u8; 2048];
            let _ = sock.read(&mut buf).await;
            let resp =
                "HTTP/1.1 500 Internal Server Error\r\nContent-Length: 17\r\n\r\nmodel not loaded!";
            let _ = sock.write_all(resp.as_bytes()).await;
        });

        let client = INLINE_HTTP_CLIENT
            .as_ref()
            .expect("inline http client must build");
        let req = sample_request();
        let body = build_inline_request_body("test", &req);
        let url = format!("http://127.0.0.1:{port}/v1/chat/completions");

        let err = send_inline_completion_request(client, &url, &body)
            .await
            .expect_err("HTTP 500 must fail honestly instead of running fake emulator");
        assert!(err.contains("500"));
        assert!(err.contains("model not loaded!"));
        server.await.expect("server join");
    }
}
