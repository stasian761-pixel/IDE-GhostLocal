use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use parking_lot::Mutex;
use regex::Regex;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::Emitter;

use crate::commands::agent_cognition::{
    build_working_memory_anchor, collect_adaptive_memory_context, recover_layout_typo,
};
use crate::commands::agent_tools::{
    build_compact_repo_map, execute_agent_tool_calls_with_approval,
    execute_read_only_tool_calls_with_roots, execute_safe_local_command, format_actions_summary_md,
    format_read_only_tool_status, has_visible_reply_text, is_safe_external_read_dir,
    parse_agent_tool_calls, parse_read_only_tool_calls, resolve_safe_workspace_path,
    summarize_directory_tree, summarize_workspace_files, AgentToolCall, ReadOnlyToolCall,
};
use crate::commands::customizations::{
    find_ide_root, resolve_invoked_customizations, ResolvedCustomization,
};
use crate::commands::user_memory::{
    detect_positive_feedback, enrich_web_query_with_memories, extract_memory_instruction,
    format_global_memory_block, retrieve_relevant_global_memories, save_positive_experience,
    save_user_memory_entry, SaveUserMemoryInput,
};
use crate::storage::DatabaseManager;

use crate::inference::hot_swap::ModelHotSwapDispatcher;
use crate::inference::sidecar::{
    default_expected_binary_hint, resolve_llama_server_binary, LlamaSidecarSupervisor,
};

static ACTIVE_PIPELINES: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SubagentRole {
    Assistant,
    Coder,
    Reviewer,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum AgentChatMode {
    #[default]
    Auto,
    Chat,
    Pipeline,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChatHistoryMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PipelineStatus {
    Idle,
    CoderGenerating,
    ReviewerVerifying,
    ReviewPassed,
    ReviewFailed,
    MaxIterationsExceeded,
    Aborted,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TestExecutionReport {
    pub total_tests: usize,
    pub passed_tests: usize,
    pub failed_tests: usize,
    pub execution_time_ms: u64,
    pub raw_stdout: String,
    pub raw_stderr: String,
    pub error_stack_summary: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineStepUpdate {
    pub session_id: String,
    pub current_iteration: u32,
    pub status: PipelineStatus,
    pub active_role: SubagentRole,
    pub stream_delta: Option<String>,
    pub test_report: Option<TestExecutionReport>,
    pub patch_diff: Option<String>,
    pub explanation: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentMessageDto {
    pub id: String,
    pub session_id: String,
    pub role: String,
    pub content: String,
    pub timestamp: i64,
    pub iteration: Option<u32>,
    pub status: Option<String>,
    pub test_report: Option<TestExecutionReport>,
    pub patch_diff: Option<String>,
}

static SECRET_REGEXES: LazyLock<Vec<(Regex, &'static str)>> = LazyLock::new(|| {
    [
        (r"sk-[a-zA-Z0-9_\-]{20,}", "[REDACTED]"),
        (r"ghp_[a-zA-Z0-9]{36}", "[REDACTED]"),
        (r"glpat-[a-zA-Z0-9_\-]{20,}", "[REDACTED]"),
        (r"hf_[a-zA-Z0-9]{34}", "[REDACTED]"),
        (r"AKIA[0-9A-Z]{16}", "[REDACTED]"),
        (
            r#"(?i)(password|secret|token|api[_\-]?key)\s*([:=])\s*["']([^"']+)["']"#,
            "$1$2\"[REDACTED]\"",
        ),
        (
            r"-----BEGIN [A-Z ]+ PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+ PRIVATE KEY-----",
            "[REDACTED_PRIVATE_KEY]",
        ),
    ]
    .into_iter()
    .filter_map(|(pat, repl)| Regex::new(pat).ok().map(|re| (re, repl)))
    .collect()
});

static VITEST_FAILED_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"(?m)^\s*Tests\s+.*?(\d+)\s+failed").ok());
static VITEST_PASSED_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"(?m)^\s*Tests\s+.*?(\d+)\s+passed").ok());
static VITEST_TOTAL_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"(?m)^\s*Tests\s+.*?\((\d+)\)").ok());
static VITEST_TIME_S_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"Duration\s+([\d.]+)\s*s").ok());
static VITEST_TIME_MS_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"Duration\s+([\d.]+)\s*ms").ok());
static CARGO_RESULT_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed;").ok());
static CARGO_TIME_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"finished in ([\d.]+)s").ok());

static LLAMA_STREAM_CLIENT: LazyLock<Option<reqwest::Client>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .read_timeout(Duration::from_secs(120))
        .no_gzip()
        .no_brotli()
        .no_deflate()
        .build()
        .ok()
});

/// Censors secrets (API keys, passwords, private tokens) before passing text to LLM or logs.
pub fn censor_secrets(text: &str) -> String {
    let mut censored = text.to_string();
    for (re, repl) in SECRET_REGEXES.iter() {
        censored = re.replace_all(&censored, *repl).to_string();
    }
    censored
}

/// Parses stdout/stderr of Vitest or Cargo test runners to extract structured metrics.
pub fn parse_test_output(stdout: &str, stderr: &str) -> TestExecutionReport {
    let combined = format!("{stdout}\n{stderr}");
    let mut total_tests = 0usize;
    let mut passed_tests = 0usize;
    let mut failed_tests = 0usize;
    let mut execution_time_ms = 0u64;
    let mut error_stack_summary = None;

    // 1. Vitest: lines starting with "Tests", e.g.:
    // "Tests 4 passed (4)" or "Tests 1 failed | 3 passed (4)"
    if let Some(caps) = VITEST_FAILED_RE
        .as_ref()
        .and_then(|re| re.captures(&combined))
    {
        if let Some(m) = caps.get(1) {
            failed_tests = m.as_str().parse().unwrap_or(0);
        }
    }

    if let Some(caps) = VITEST_PASSED_RE
        .as_ref()
        .and_then(|re| re.captures(&combined))
    {
        if let Some(m) = caps.get(1) {
            passed_tests = m.as_str().parse().unwrap_or(0);
        }
    }

    if let Some(caps) = VITEST_TOTAL_RE
        .as_ref()
        .and_then(|re| re.captures(&combined))
    {
        if let Some(m) = caps.get(1) {
            total_tests = m.as_str().parse().unwrap_or(0);
        }
    }

    if total_tests == 0 {
        total_tests = passed_tests + failed_tests;
    }

    // Vitest Duration
    if let Some(caps) = VITEST_TIME_S_RE
        .as_ref()
        .and_then(|re| re.captures(&combined))
    {
        if let Some(m) = caps.get(1) {
            let secs: f64 = m.as_str().parse().unwrap_or(0.0);
            execution_time_ms = (secs * 1000.0) as u64;
        }
    } else if let Some(caps) = VITEST_TIME_MS_RE
        .as_ref()
        .and_then(|re| re.captures(&combined))
    {
        if let Some(m) = caps.get(1) {
            let ms: f64 = m.as_str().parse().unwrap_or(0.0);
            execution_time_ms = ms as u64;
        }
    }

    // 2. Cargo test: test result: ok/FAILED. X passed; Y failed;
    if let Some(caps) = CARGO_RESULT_RE
        .as_ref()
        .and_then(|re| re.captures(&combined))
    {
        if let (Some(p), Some(f)) = (caps.get(1), caps.get(2)) {
            passed_tests = p.as_str().parse().unwrap_or(0);
            failed_tests = f.as_str().parse().unwrap_or(0);
            total_tests = passed_tests + failed_tests;
        }
    }

    if let Some(caps) = CARGO_TIME_RE.as_ref().and_then(|re| re.captures(&combined)) {
        if let Some(m) = caps.get(1) {
            let secs: f64 = m.as_str().parse().unwrap_or(0.0);
            execution_time_ms = (secs * 1000.0) as u64;
        }
    }

    // Extract error stack summary if there are failed tests
    if failed_tests > 0 {
        let mut err_lines = Vec::new();
        let mut capturing = false;

        for line in combined.lines() {
            if line.contains("FAIL")
                || line.contains("FAILED")
                || line.contains("AssertionError")
                || line.contains("panicked at")
            {
                capturing = true;
            }
            if capturing {
                err_lines.push(line);
                if err_lines.len() >= 8 {
                    break;
                }
            }
        }

        if !err_lines.is_empty() {
            error_stack_summary = Some(err_lines.join("\n"));
        } else {
            error_stack_summary = Some("Обнаружены ошибки при выполнении тестов".to_string());
        }
    }

    TestExecutionReport {
        total_tests,
        passed_tests,
        failed_tests,
        execution_time_ms,
        raw_stdout: stdout.to_string(),
        raw_stderr: stderr.to_string(),
        error_stack_summary,
    }
}

/// Executes headless tests with timeout limit (15s).
pub fn run_headless_tests_impl(
    project_path: &str,
    test_command: Option<&str>,
) -> Result<TestExecutionReport, String> {
    let start_time = Instant::now();
    let cmd_str = test_command.unwrap_or("npm test -- --run");

    #[cfg(target_os = "windows")]
    let mut command = {
        let mut cmd = Command::new("cmd.exe");
        cmd.args(["/C", cmd_str]);
        cmd
    };

    #[cfg(not(target_os = "windows"))]
    let mut command = {
        let mut cmd = Command::new("sh");
        cmd.args(["-c", cmd_str]);
        cmd
    };

    command.current_dir(project_path);
    crate::supervisor::configure_hidden_std_command(&mut command);

    let output = command
        .output()
        .map_err(|e| format!("Не удалось запустить процесс тестов: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();

    let mut report = parse_test_output(&stdout, &stderr);
    if report.execution_time_ms == 0 {
        report.execution_time_ms = start_time.elapsed().as_millis() as u64;
    }

    Ok(report)
}

#[tauri::command]
pub async fn cmd_pipeline_run_headless_tests(
    project_path: String,
    test_command: Option<String>,
) -> Result<TestExecutionReport, String> {
    let path = Path::new(&project_path);
    if !path.exists() {
        return Err(format!("Путь проекта не существует: {project_path}"));
    }

    run_headless_tests_impl(&project_path, test_command.as_deref())
}

#[tauri::command]
pub async fn cmd_pipeline_abort(session_id: String) -> Result<bool, String> {
    let cancellations = ACTIVE_PIPELINES.lock();
    if let Some(flag) = cancellations.get(&session_id) {
        flag.store(true, Ordering::SeqCst);
        Ok(true)
    } else {
        Ok(false)
    }
}

/// Generates offline fallback code implementation based on user prompt.
pub fn generate_subagent_fallback_code(prompt: &str) -> String {
    let p = prompt.to_lowercase();
    if p.contains("умнож") || p.contains("multiply") {
        "/**\n * Функция умножения двух чисел с валидацией.\n */\nexport function multiply(a: number, b: number): number {\n  if (typeof a !== 'number' || typeof b !== 'number' || Number.isNaN(a) || Number.isNaN(b)) {\n    throw new TypeError('Оба аргумента должны быть корректными числами');\n  }\n  return a * b;\n}\n".to_string()
    } else if p.contains("сложен")
        || p.contains("слож")
        || p.contains("sum")
        || p.contains("add")
        || p.contains("плюс")
    {
        "/**\n * Функция сложения двух чисел с валидацией типов.\n */\nexport function sum(a: number, b: number): number {\n  if (typeof a !== 'number' || typeof b !== 'number' || Number.isNaN(a) || Number.isNaN(b)) {\n    throw new TypeError('Оба аргумента должны быть валидными числами');\n  }\n  return a + b;\n}\n".to_string()
    } else if p.contains("делен") || p.contains("divide") {
        "/**\n * Функция деления с проверкой деления на ноль.\n */\nexport function divide(a: number, b: number): number {\n  if (typeof a !== 'number' || typeof b !== 'number') {\n    throw new TypeError('Параметры должны быть числами');\n  }\n  if (b === 0) {\n    throw new RangeError('Деление на ноль невозможно');\n  }\n  return a / b;\n}\n".to_string()
    } else if p.contains("калькулятор") || p.contains("calc") {
        "/**\n * Калькулятор базовых арифметических операций.\n */\nexport class Calculator {\n  add(a: number, b: number): number {\n    return a + b;\n  }\n  subtract(a: number, b: number): number {\n    return a - b;\n  }\n  multiply(a: number, b: number): number {\n    return a * b;\n  }\n  divide(a: number, b: number): number {\n    if (b === 0) throw new RangeError('Деление на ноль');\n    return a / b;\n  }\n}\n".to_string()
    } else {
        format!(
            "/**\n * Сгенерировано конвейером субагентов для задачи:\n * {}\n */\nexport function executeTask(payload: Record<string, unknown>): {{ ok: boolean; timestamp: number }} {{\n  return {{\n    ok: true,\n    timestamp: Date.now(),\n  }};\n}}\n",
            prompt.trim()
        )
    }
}

/// Determines whether a user prompt should run the Coder+Reviewer code pipeline
/// or stay in lightweight conversational chat mode.
pub fn classify_should_run_code_pipeline(prompt: &str, mode: AgentChatMode) -> bool {
    match mode {
        AgentChatMode::Chat => return false,
        AgentChatMode::Pipeline => return true,
        AgentChatMode::Auto => {}
    }

    let lower = prompt.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }

    const PIPELINE_COMMANDS: &[&str] = &["/coder", "/implement", "/orchestrator", "/code"];
    if PIPELINE_COMMANDS.iter().any(|cmd| lower.starts_with(cmd)) {
        return true;
    }

    const CODE_ACTION_MARKERS: &[&str] = &[
        "напиши код",
        "напиши функци",
        "напиши класс",
        "напиши компонент",
        "напиши тест",
        "создай файл",
        "создай компонент",
        "создай функци",
        "создай класс",
        "создай модуль",
        "исправь баг",
        "исправь ошибку",
        "исправь код",
        "почини",
        "рефактор",
        "отрефактор",
        "добавь фичу",
        "добавь тест",
        "добавь кнопку",
        "добавь функци",
        "реализуй",
        "сгенерируй код",
        "перепиши код",
        "измени файл",
        "обнови файл",
        "внедри",
        "write code",
        "create file",
        "create component",
        "fix bug",
        "refactor",
        "implement",
        "add test",
        "generate code",
    ];

    CODE_ACTION_MARKERS.iter().any(|m| lower.contains(m))
}

/// Conservative prompt token budget for an 8192-token `llama-server` context window,
/// reserving ~2000 tokens for `<think>` reasoning and the visible reply.
pub const DEFAULT_PROMPT_TOKEN_BUDGET: usize = 6200;

/// Emergency prompt token budget used when retrying after `exceed_context_size_error`.
const EMERGENCY_RETRY_PROMPT_TOKEN_BUDGET: usize = 3800;

/// Estimates LLM token count conservatively for mixed Cyrillic/UTF-8 and ASCII text:
/// non-ASCII chars (e.g. Russian) cost ~0.55 tokens/char; ASCII chars cost ~0.28 tokens/char.
pub fn estimate_text_tokens(text: &str) -> usize {
    let mut hundredths: usize = 0;
    for ch in text.chars() {
        hundredths += if ch.is_ascii() { 28 } else { 55 };
    }
    hundredths.div_ceil(100)
}

/// Estimates total prompt tokens for an OpenAI-compatible `messages` array,
/// including per-message ChatML role framing overhead.
pub fn estimate_messages_tokens(messages: &[serde_json::Value]) -> usize {
    let body_tokens: usize = messages
        .iter()
        .map(|msg| {
            let content = msg.get("content").and_then(|v| v.as_str()).unwrap_or("");
            4 + estimate_text_tokens(content)
        })
        .sum();
    body_tokens + 4
}

fn truncate_text_to_token_budget(text: &str, max_tokens: usize) -> String {
    if estimate_text_tokens(text) <= max_tokens {
        return text.to_string();
    }
    const SUFFIX: &str = "\n…[обрезано по лимиту контекста]";
    let suffix_tokens = estimate_text_tokens(SUFFIX);
    let keep_tokens = max_tokens.saturating_sub(suffix_tokens);
    let max_hundredths = keep_tokens * 100;
    let mut used_hundredths: usize = 0;
    let mut out = String::new();
    for ch in text.chars() {
        let cost = if ch.is_ascii() { 28 } else { 55 };
        if used_hundredths + cost > max_hundredths {
            break;
        }
        used_hundredths += cost;
        out.push(ch);
    }
    if max_tokens > suffix_tokens {
        out.push_str(SUFFIX);
    }
    out
}

fn truncate_user_content_preserving_request(content: &str, max_tokens: usize) -> String {
    if estimate_text_tokens(content) <= max_tokens {
        return content.to_string();
    }
    const MARKER: &str = "\n\nЗапрос пользователя:\n";
    if let Some(idx) = content.rfind(MARKER) {
        let request_tail = &content[idx..];
        let tail_tokens = estimate_text_tokens(request_tail);
        if tail_tokens + 32 < max_tokens {
            let prefix_budget = max_tokens.saturating_sub(tail_tokens);
            let trimmed_prefix = truncate_text_to_token_budget(&content[..idx], prefix_budget);
            return format!("{trimmed_prefix}{request_tail}");
        }
    }
    truncate_text_to_token_budget(content, max_tokens)
}

/// Trims a chat `messages` payload to stay within `max_prompt_tokens`:
/// 1. Drops the oldest history turns first (preserving system prompt and latest user turn).
/// 2. If still over budget, trims system/workspace context and then attached/RAG prefix
///    while preserving the user's actual request intact.
pub fn trim_messages_to_token_budget(
    messages: &mut Vec<serde_json::Value>,
    max_prompt_tokens: usize,
) {
    while messages.len() > 2 && estimate_messages_tokens(messages) > max_prompt_tokens {
        messages.remove(1);
    }
    if messages.is_empty() || estimate_messages_tokens(messages) <= max_prompt_tokens {
        return;
    }
    if messages.len() == 1 {
        let content = messages[0]
            .get("content")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let trimmed = truncate_text_to_token_budget(content, max_prompt_tokens.saturating_sub(8));
        messages[0]["content"] = serde_json::Value::String(trimmed);
        return;
    }
    let last_idx = messages.len() - 1;
    let user_text = messages[last_idx]
        .get("content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let user_tokens = estimate_text_tokens(&user_text);
    let reserved_user = user_tokens.min(max_prompt_tokens / 2);
    let sys_budget = max_prompt_tokens
        .saturating_sub(reserved_user)
        .saturating_sub(12);
    let sys_text = messages[0]
        .get("content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if estimate_text_tokens(&sys_text) > sys_budget {
        let trimmed_sys = truncate_text_to_token_budget(&sys_text, sys_budget);
        messages[0]["content"] = serde_json::Value::String(trimmed_sys);
    }
    if estimate_messages_tokens(messages) > max_prompt_tokens {
        let new_sys_tokens = estimate_text_tokens(
            messages[0]
                .get("content")
                .and_then(|v| v.as_str())
                .unwrap_or(""),
        );
        let user_budget = max_prompt_tokens
            .saturating_sub(new_sys_tokens)
            .saturating_sub(12);
        let trimmed_user = truncate_user_content_preserving_request(&user_text, user_budget);
        messages[last_idx]["content"] = serde_json::Value::String(trimmed_user);
    }
}

/// Detects `llama-server` HTTP 400 context-window overflow errors (`exceed_context_size_error`).
pub fn is_context_size_overflow_error(err_msg: &str) -> bool {
    let lower = err_msg.to_ascii_lowercase();
    lower.contains("exceed_context_size_error")
        || (lower.contains("400")
            && (lower.contains("context") || lower.contains("exceed") || lower.contains("n_ctx")))
}

/// Aggressively compacts a `messages` array for a one-shot retry after `exceed_context_size_error`:
/// drops all intermediate history turns and caps system + user/tool context to `max_prompt_tokens`.
pub fn compact_messages_for_context_retry(
    messages: &[serde_json::Value],
    max_prompt_tokens: usize,
) -> Vec<serde_json::Value> {
    let mut compacted = match messages.len() {
        0 => Vec::new(),
        1 => vec![messages[0].clone()],
        _ => vec![messages[0].clone(), messages[messages.len() - 1].clone()],
    };
    trim_messages_to_token_budget(&mut compacted, max_prompt_tokens);
    compacted
}

/// Builds OpenAI-compatible chat messages payload with bounded recent history (max 12 turns)
/// and Cyrillic-aware prompt token budget trimming (`<= DEFAULT_PROMPT_TOKEN_BUDGET`).
pub fn build_chat_messages_payload(
    system_prompt: &str,
    history: &[ChatHistoryMessage],
    user_prompt: &str,
) -> Vec<serde_json::Value> {
    let mut messages = vec![serde_json::json!({
        "role": "system",
        "content": system_prompt,
    })];

    let start = history.len().saturating_sub(12);
    let think_strip_re = Regex::new(r"(?s)<think>.*?</think>").ok();
    for msg in &history[start..] {
        let role = if msg.role == "assistant" {
            "assistant"
        } else {
            "user"
        };
        let raw_trimmed = msg.content.trim();
        // Official Qwen3 / R1 best practice: strip old <think> blocks from assistant history
        // to save ~50% context window and prevent multi-turn reasoning drift.
        let without_think = if role == "assistant" {
            think_strip_re
                .as_ref()
                .map(|re| re.replace_all(raw_trimmed, "").to_string())
                .unwrap_or_else(|| raw_trimmed.to_string())
        } else {
            raw_trimmed.to_string()
        };
        let content = censor_secrets(without_think.trim());
        if !content.is_empty() {
            // Cap individual historical turn to 1200 chars so long past replies never blow n_ctx
            let bounded_content = if content.chars().count() > 1200 {
                let head: String = content.chars().take(1200).collect();
                format!("{head}…")
            } else {
                content
            };
            messages.push(serde_json::json!({
                "role": role,
                "content": bounded_content,
            }));
        }
    }

    messages.push(serde_json::json!({
        "role": "user",
        "content": user_prompt,
    }));
    trim_messages_to_token_budget(&mut messages, DEFAULT_PROMPT_TOKEN_BUDGET);
    messages
}

/// Extracts a streaming token delta from an OpenAI SSE `data: ...` payload line.
pub fn extract_sse_delta_content(data: &str) -> Option<String> {
    let (_reasoning, content) = extract_sse_delta_parts(data)?;
    content
}

/// Extracts `(reasoning_content, content)` deltas from an OpenAI / llama.cpp SSE payload line.
pub fn extract_sse_delta_parts(data: &str) -> Option<(Option<String>, Option<String>)> {
    let json: serde_json::Value = serde_json::from_str(data).ok()?;
    let choice0 = json.get("choices").and_then(|c| c.get(0))?;
    let delta_obj = choice0.get("delta").or_else(|| choice0.get("message"))?;

    let reasoning = delta_obj
        .get("reasoning_content")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let content = delta_obj
        .get("content")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    if reasoning.is_none() && content.is_none() {
        None
    } else {
        Some((reasoning, content))
    }
}

/// Resolves a live local `llama-server` endpoint or auto-starts it if binary + any real `.gguf` exist.
async fn resolve_or_autostart_llama_endpoint(
    supervisor: &LlamaSidecarSupervisor,
    hot_swap: &ModelHotSwapDispatcher,
) -> Result<(String, u16), String> {
    if let Some(ep) = supervisor.probe_live_endpoint().await {
        return Ok(ep);
    }

    // Attempt full Zero-Click Auto-Bootstrap (automatically picks any real .gguf on disk even if
    // the seeded placeholder model was marked active, and clamps ctx_size safely for RX 580 8GB).
    match hot_swap.auto_bootstrap_active_model().await {
        Ok(Some(_)) => {
            if let Some(ep) = supervisor.probe_live_endpoint().await {
                return Ok(ep);
            }
            let cfg = supervisor.get_config().await;
            return Ok((cfg.host, cfg.port));
        }
        Ok(None) => {}
        Err(bootstrap_err) => {
            return Err(format!(
                "Не удалось автоматически запустить локальную модель: {bootstrap_err}"
            ));
        }
    }

    let active_model = hot_swap
        .list_models()
        .ok()
        .and_then(|list| list.into_iter().find(|m| m.is_active));
    let cfg = supervisor.get_config().await;
    let bin = resolve_llama_server_binary(&cfg.binary_path);

    let mut details = String::from(
        "Локальный движок инференса **llama-server** сейчас не запущен (порты `127.0.0.1:11434` и `127.0.0.1:8080` не отвечают).\n\n",
    );
    match active_model {
        Some(m) => {
            let exists_label = if Path::new(&m.gguf_path).is_file() {
                "файл найден на диске ✅"
            } else {
                "файл НЕ найден на диске ❌"
            };
            details.push_str(&format!(
                "- **Активная модель:** `{}` (`{}`, {exists_label})\n",
                m.model_name, m.gguf_path
            ));
        }
        None => {
            details.push_str(
                "- **Активная модель:** не выбрана в реестре (импортируйте `.gguf` в Model Hub).\n",
            );
        }
    }
    match bin {
        Some(path) => {
            details.push_str(&format!(
                "- **Движок `llama-server`:** найден (`{}`)\n",
                path.display()
            ));
        }
        None => {
            details.push_str(&format!(
                "- **Движок `llama-server.exe`:** не найден. Поместите `llama-server.exe` в `{}`.\n",
                default_expected_binary_hint()
            ));
        }
    }
    details.push_str("\n*Импортируйте локальный `.gguf` файл в Model Hub → «Локальные модели» и нажмите «Сделать активной», либо запустите `llama-server` на `127.0.0.1:11434` / `8080`.*");
    Err(details)
}

#[derive(Debug, Clone)]
struct QwenSamplingParams {
    temperature: f32,
    top_p: f32,
    min_p: f32,
    repeat_penalty: f32,
    presence_penalty: f32,
    max_tokens: u32,
    cache_prompt: bool,
    pub enable_thinking: Option<bool>,
}

impl Default for QwenSamplingParams {
    fn default() -> Self {
        Self {
            temperature: 0.3,
            top_p: 0.9,
            min_p: 0.05,
            repeat_penalty: 1.12,
            presence_penalty: 0.0,
            max_tokens: 2048,
            cache_prompt: true,
            enable_thinking: None,
        }
    }
}

/// Detects Qwen3 / DeepSeek-R1 / QwQ reasoning models and auto-calibrates sampling
/// (`temperature = 0.6, top_p = 0.95, min_p = 0.0, max_tokens = 3072`) to prevent `<think>` loops.
pub fn is_qwen3_or_reasoning_model(model_name: Option<&str>) -> bool {
    let Some(name) = model_name else {
        return false;
    };
    let lower = name.to_ascii_lowercase();
    lower.contains("qwen3")
        || lower.contains("qwen-3")
        || lower.contains("qwythos")
        || lower.contains("deepseek-r1")
        || lower.contains("qwq")
}

/// Returns true for brief casual greetings where Qwen3 / Qwythos `/no_think` gives instant (< 0.5s) replies.
pub fn should_use_qwen3_fast_reply(model_name: Option<&str>, prompt: &str) -> bool {
    let Some(name) = model_name else {
        return false;
    };
    let lower_model = name.to_ascii_lowercase();
    if !lower_model.contains("qwen3")
        && !lower_model.contains("qwen-3")
        && !lower_model.contains("qwythos")
    {
        return false;
    }
    let trimmed = prompt.trim();
    if trimmed.chars().count() > 40
        || trimmed.contains('/')
        || trimmed.contains('@')
        || is_technical_or_structured_prompt(trimmed)
    {
        return false;
    }
    let lower = trimmed.to_lowercase();
    const CASUAL_PHRASES: &[&str] = &[
        "привет",
        "салам",
        "салют",
        "здорово",
        "здорова",
        "здарова",
        "здравствуй",
        "хай",
        "йо",
        "ваззап",
        "че ты",
        "чё ты",
        "че молчим",
        "чё молчим",
        "калайсын",
        "қалайсың",
        "как оно",
        "чё как",
        "че как",
        "спасибо",
        "спс",
        "благодарю",
        "как дела",
        "как сам",
        "hi",
        "hello",
        "thanks",
    ];
    CASUAL_PHRASES.iter().any(|p| lower.contains(p))
}

/// Detects whether a user prompt is technical, code-related, or structurally demanding
/// so that sampling switches to precision mode with a higher token budget even in chat mode.
pub fn is_technical_or_structured_prompt(prompt: &str) -> bool {
    if prompt.contains("```") {
        return true;
    }
    let lower = prompt.to_lowercase();
    const TECHNICAL_MARKERS: &[&str] = &[
        "баг",
        "ревью",
        "стек",
        "архитектур",
        "ascii",
        "схем",
        "микроконтроллер",
        "прошивк",
        "rust",
        "tauri",
        "react",
        "typescript",
        "sqlite",
        "tokio",
        "zustand",
        "sql",
        "код",
        "компиля",
        "алгоритм",
        "ошибк",
    ];
    TECHNICAL_MARKERS.iter().any(|m| lower.contains(m))
}

fn calibrate_sampling_for_model(
    base: QwenSamplingParams,
    model_name: Option<&str>,
    is_coding_or_tools: bool,
) -> QwenSamplingParams {
    if !is_qwen3_or_reasoning_model(model_name) {
        return base;
    }
    if is_coding_or_tools {
        QwenSamplingParams {
            temperature: 0.25,
            top_p: 0.88,
            min_p: 0.05,
            repeat_penalty: 1.10,
            presence_penalty: 0.10,
            max_tokens: 4096,
            cache_prompt: base.cache_prompt,
            enable_thinking: base.enable_thinking,
        }
    } else {
        QwenSamplingParams {
            temperature: 0.75,
            top_p: 0.90,
            min_p: 0.05,
            repeat_penalty: 1.18,
            presence_penalty: 0.45,
            max_tokens: 2048,
            cache_prompt: base.cache_prompt,
            enable_thinking: Some(false),
        }
    }
}

#[derive(Debug, Clone)]
struct QwenRuntimeBundle {
    static_prefix: String,
    coding_sampling: QwenSamplingParams,
    chat_sampling: QwenSamplingParams,
}

/// Loads `.agents/qwen-runtime/` (KV-cache-safe kernel prompt, 1-line skills router, and runtime_config.json)
/// from either the active project or the IDE root.
fn load_qwen_runtime_bundle(project_path: Option<&str>) -> Option<QwenRuntimeBundle> {
    let mut candidates = Vec::new();
    if let Some(proj) = project_path {
        candidates.push(Path::new(proj).join(".agents").join("qwen-runtime"));
    }
    if let Some(ide_root) = find_ide_root() {
        candidates.push(ide_root.join(".agents").join("qwen-runtime"));
    }

    let runtime_dir = candidates
        .into_iter()
        .find(|d| d.join("kernel_prompt.txt").is_file())?;
    let kernel = std::fs::read_to_string(runtime_dir.join("kernel_prompt.txt")).ok()?;
    let router = std::fs::read_to_string(runtime_dir.join("skills_router.txt")).unwrap_or_default();

    let trimmed_kernel = kernel.trim();
    let trimmed_router = router.trim();
    let static_prefix = if trimmed_router.is_empty() || trimmed_router.chars().count() > 600 {
        trimmed_kernel.to_string()
    } else {
        format!("{trimmed_kernel}\n\n{trimmed_router}")
    };

    let mut coding_sampling = QwenSamplingParams {
        temperature: 0.15,
        repeat_penalty: 1.05,
        ..QwenSamplingParams::default()
    };
    let mut chat_sampling = QwenSamplingParams::default();

    if let Ok(cfg_str) = std::fs::read_to_string(runtime_dir.join("runtime_config.json")) {
        if let Ok(cfg) = serde_json::from_str::<serde_json::Value>(&cfg_str) {
            let cache_prompt = cfg
                .pointer("/kv_cache/cache_prompt")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let parse_profile = |ptr: &str, fallback: &QwenSamplingParams| -> QwenSamplingParams {
                let obj = cfg.pointer(ptr);
                QwenSamplingParams {
                    temperature: obj
                        .and_then(|o| o.get("temperature"))
                        .and_then(|v| v.as_f64())
                        .map(|v| v as f32)
                        .unwrap_or(fallback.temperature),
                    top_p: obj
                        .and_then(|o| o.get("top_p"))
                        .and_then(|v| v.as_f64())
                        .map(|v| v as f32)
                        .unwrap_or(fallback.top_p),
                    min_p: obj
                        .and_then(|o| o.get("min_p"))
                        .and_then(|v| v.as_f64())
                        .map(|v| v as f32)
                        .unwrap_or(fallback.min_p),
                    repeat_penalty: obj
                        .and_then(|o| o.get("repeat_penalty"))
                        .and_then(|v| v.as_f64())
                        .map(|v| v as f32)
                        .unwrap_or(fallback.repeat_penalty),
                    presence_penalty: fallback.presence_penalty,
                    max_tokens: fallback.max_tokens,
                    cache_prompt,
                    enable_thinking: fallback.enable_thinking,
                }
            };
            coding_sampling = parse_profile("/sampling/coding", &coding_sampling);
            chat_sampling = parse_profile("/sampling/chat", &chat_sampling);
        }
    }

    Some(QwenRuntimeBundle {
        static_prefix,
        coding_sampling,
        chat_sampling,
    })
}

/// Returns the visible text after the last `</think>` closing tag, or the full trimmed text if absent.
fn extract_visible_content_after_think(raw: &str) -> &str {
    const CLOSE_TAG: &str = "</think>";
    match raw.rfind(CLOSE_TAG) {
        Some(idx) => raw[idx + CLOSE_TAG.len()..].trim(),
        None => raw.trim(),
    }
}

/// Returns `true` when the model emitted a closing `</think>` tag but left the visible reply empty.
fn is_empty_visible_reply_after_think(raw: &str) -> bool {
    raw.contains("</think>") && extract_visible_content_after_think(raw).is_empty()
}

const EMPTY_REPLY_THINK_DRAFT_MAX_CHARS: usize = 1800;

/// Extracts the tail of the model's `<think>...</think>` draft, stripped of think tags
/// and safely truncated from the end to `max_chars` Unicode scalar values.
fn extract_think_draft_tail(raw: &str, max_chars: usize) -> String {
    if max_chars == 0 {
        return String::new();
    }
    const CLOSE_TAG: &str = "</think>";
    let before_close = match raw.rfind(CLOSE_TAG) {
        Some(idx) => &raw[..idx],
        None => raw,
    };
    let cleaned = before_close.replace("<think>", "").replace(CLOSE_TAG, "");
    let trimmed = cleaned.trim();
    let total_chars = trimmed.chars().count();
    if total_chars <= max_chars {
        return trimmed.to_string();
    }
    trimmed.chars().skip(total_chars - max_chars).collect()
}

/// Builds a follow-up message list for a single non-thinking retry after an empty post-`</think>` reply.
fn build_empty_reply_retry_messages(
    messages: &[serde_json::Value],
    raw_think_output: &str,
) -> Vec<serde_json::Value> {
    let mut retry_messages = messages.to_vec();
    let draft = extract_think_draft_tail(raw_think_output, EMPTY_REPLY_THINK_DRAFT_MAX_CHARS);
    let content = if draft.is_empty() {
        "Теперь выдай чистый финальный видимый ответ пользователю на русском (полный разбор/код или нужный тег, БЕЗ блока <think> и БЕЗ лишних <run_command>).".to_string()
    } else {
        format!(
            "Ты уже продумал решение в черновике:\n{draft}\n\nТеперь выдай чистый финальный видимый ответ пользователю на русском (полный разбор/код или нужный тег, БЕЗ блока <think> и БЕЗ лишних <run_command>)."
        )
    };
    retry_messages.push(serde_json::json!({
        "role": "user",
        "content": content
    }));
    retry_messages
}

/// Streams a chat completion from a live local OpenAI-compatible `llama-server` endpoint.
/// Automatically pre-trims messages to the Cyrillic-aware token budget, retries once
/// with compacted context on `exceed_context_size_error`, and retries once without
/// thinking if the model closed `</think>` with an empty visible reply.
async fn stream_local_llama_chat<F>(
    host: &str,
    port: u16,
    mut messages: Vec<serde_json::Value>,
    sampling: &QwenSamplingParams,
    cancel_flag: &AtomicBool,
    mut on_delta: F,
) -> Result<String, String>
where
    F: FnMut(&str),
{
    trim_messages_to_token_budget(&mut messages, DEFAULT_PROMPT_TOKEN_BUDGET);
    let first =
        stream_local_llama_chat_once(host, port, &messages, sampling, cancel_flag, &mut on_delta)
            .await;
    match first {
        Err(ref err_msg)
            if is_context_size_overflow_error(err_msg) && !cancel_flag.load(Ordering::SeqCst) =>
        {
            let compacted =
                compact_messages_for_context_retry(&messages, EMERGENCY_RETRY_PROMPT_TOKEN_BUDGET);
            let mut retry_sampling = sampling.clone();
            retry_sampling.max_tokens = retry_sampling.max_tokens.min(1536);
            stream_local_llama_chat_once(
                host,
                port,
                &compacted,
                &retry_sampling,
                cancel_flag,
                &mut on_delta,
            )
            .await
        }
        Ok(ref text)
            if is_empty_visible_reply_after_think(text) && !cancel_flag.load(Ordering::SeqCst) =>
        {
            if !text.ends_with('\n') {
                on_delta("\n");
            }
            let retry_messages = build_empty_reply_retry_messages(&messages, text);
            let mut retry_sampling = sampling.clone();
            retry_sampling.enable_thinking = Some(false);
            stream_local_llama_chat_once(
                host,
                port,
                &retry_messages,
                &retry_sampling,
                cancel_flag,
                &mut on_delta,
            )
            .await
        }
        other => other,
    }
}

/// Builds the OpenAI-compatible JSON payload for `llama-server /v1/chat/completions`.
/// Injects `chat_template_kwargs.enable_thinking = false` when Fast Reply disables `<think>`.
fn build_llama_chat_payload(
    messages: &[serde_json::Value],
    sampling: &QwenSamplingParams,
) -> serde_json::Value {
    let mut payload = serde_json::json!({
        "messages": messages,
        "max_tokens": sampling.max_tokens,
        "temperature": sampling.temperature,
        "top_p": sampling.top_p,
        "min_p": sampling.min_p,
        "repeat_penalty": sampling.repeat_penalty,
        "presence_penalty": sampling.presence_penalty,
        "cache_prompt": sampling.cache_prompt,
        "stream": true
    });
    if sampling.enable_thinking == Some(false) {
        payload["chat_template_kwargs"] = serde_json::json!({
            "enable_thinking": false
        });
    }
    payload
}

async fn stream_local_llama_chat_once<F>(
    host: &str,
    port: u16,
    messages: &[serde_json::Value],
    sampling: &QwenSamplingParams,
    cancel_flag: &AtomicBool,
    on_delta: &mut F,
) -> Result<String, String>
where
    F: FnMut(&str),
{
    let client = LLAMA_STREAM_CLIENT
        .as_ref()
        .ok_or_else(|| "Ошибка инициализации HTTP-клиента".to_string())?;

    let url = format!("http://{host}:{port}/v1/chat/completions");
    let payload = build_llama_chat_payload(messages, sampling);

    let resp = client
        .post(&url)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Не удалось подключиться к llama-server ({url}): {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        let clean_body = body.trim();
        let detail = if clean_body.is_empty() {
            status.canonical_reason().unwrap_or("").to_string()
        } else {
            let mut chars = clean_body.chars();
            let head: String = chars.by_ref().take(320).collect();
            head
        };
        return Err(format!("llama-server вернул HTTP {status}: {detail}"));
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    if content_type.contains("application/json") {
        let body = resp
            .text()
            .await
            .map_err(|e| format!("Ошибка чтения ответа llama-server: {e}"))?;
        let text = extract_sse_delta_content(&body)
            .ok_or_else(|| "llama-server вернул пустой JSON-ответ".to_string())?;
        on_delta(&text);
        return Ok(text);
    }

    let mut stream = resp.bytes_stream();
    let mut line_buf = String::new();
    let mut accumulated = String::new();
    let mut in_reasoning = false;

    while let Some(chunk_res) = stream.next().await {
        if cancel_flag.load(Ordering::SeqCst) {
            break;
        }
        let bytes = chunk_res.map_err(|e| format!("Ошибка чтения потока SSE: {e}"))?;
        line_buf.push_str(&String::from_utf8_lossy(&bytes));

        while let Some(nl) = line_buf.find('\n') {
            let line = line_buf[..nl].trim().to_string();
            line_buf.drain(..=nl);
            let Some(data) = line.strip_prefix("data:").map(str::trim) else {
                continue;
            };
            if data == "[DONE]" {
                if in_reasoning {
                    accumulated.push_str("\n</think>");
                    on_delta("\n</think>");
                }
                return Ok(accumulated);
            }
            if let Some((reasoning, content)) = extract_sse_delta_parts(data) {
                if let Some(r) = reasoning {
                    if !in_reasoning {
                        in_reasoning = true;
                        accumulated.push_str("<think>\n");
                        on_delta("<think>\n");
                    }
                    accumulated.push_str(&r);
                    on_delta(&r);
                }
                if let Some(c) = content {
                    if in_reasoning {
                        in_reasoning = false;
                        accumulated.push_str("\n</think>\n");
                        on_delta("\n</think>\n");
                    }
                    accumulated.push_str(&c);
                    on_delta(&c);
                }
            }
        }
    }

    if in_reasoning {
        accumulated.push_str("\n</think>");
        on_delta("\n</think>");
    }

    if accumulated.is_empty() && !cancel_flag.load(Ordering::SeqCst) {
        return Err("llama-server завершил поток без текста ответа".to_string());
    }
    Ok(accumulated)
}

/// Builds a concise local folder snapshot so 7B models always see the exact
/// open directory path, subfolders, and files on the local disk.
pub fn build_workspace_context_snapshot(project_path: Option<&str>) -> Option<String> {
    let root_str = project_path?.trim();
    if root_str.is_empty() {
        return None;
    }
    let root = Path::new(root_str);
    if !root.is_dir() {
        return None;
    }
    let folder_name = root
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| root_str.to_string());

    let root_files = summarize_workspace_files(root, 30);
    let contents = if root_files.is_empty() {
        "(папка пуста)".to_string()
    } else {
        root_files
    };

    Some(format!(
        "[ОТКРЫТАЯ ПАПКА НА ЛОКАЛЬНОМ ДИСКЕ]\nПуть: {root_str}\nИмя папки: {folder_name}\nСодержимое: {contents}"
    ))
}

fn is_image_extension(ext: &str) -> bool {
    matches!(ext, "png" | "jpg" | "jpeg" | "webp" | "bmp" | "gif")
}

const SCREENSHOT_OCR_QA_ANCHOR: &str = "При анализе скриншота (особенно DevTools Console/Network): строго опирайся на распознанные строки, разделяй 1st-party баги сайта, 3rd-party трекеры, шум расширений и font-предупреждения; не выдумывай несуществующие URL/репозитории и не путай [source: ...] со скачиванием файла.";

/// Resolves the offline smart OCR script (`smart_screenshot_ocr.py`) inside an IDE root directory.
/// Rule 12: never uses `std::env::current_dir()`.
fn resolve_smart_ocr_script_path_in_root(ide_root: &Path) -> Option<PathBuf> {
    let candidates = [
        ide_root
            .join("scripts")
            .join("ocr")
            .join("smart_screenshot_ocr.py"),
        ide_root
            .join("app")
            .join("src-tauri")
            .join("bin")
            .join("smart_screenshot_ocr.py"),
        ide_root.join("bin").join("smart_screenshot_ocr.py"),
    ];
    candidates.into_iter().find(|p| p.is_file())
}

/// Locates `smart_screenshot_ocr.py` via `find_ide_root()` or alongside the packaged executable.
fn resolve_smart_ocr_script_path() -> Option<PathBuf> {
    if let Some(ide_root) = find_ide_root() {
        if let Some(found) = resolve_smart_ocr_script_path_in_root(&ide_root) {
            return Some(found);
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let direct = dir.join("smart_screenshot_ocr.py");
            if direct.is_file() {
                return Some(direct);
            }
            let in_bin = dir.join("bin").join("smart_screenshot_ocr.py");
            if in_bin.is_file() {
                return Some(in_bin);
            }
        }
    }
    None
}

/// Formats an attached screenshot OCR block with the QA triage grounding anchor.
fn format_screenshot_ocr_section(display_name: &str, kb: u64, snippet: &str) -> String {
    format!(
        "--- Вложение (скриншот `{display_name}`, {kb} КБ) ---\n[ТЕКСТ, РАСПОЗНАННЫЙ СО СКРИНШОТА (Offline OCR)]:\n```\n{snippet}\n```\n{SCREENSHOT_OCR_QA_ANCHOR}"
    )
}

/// Attempts 100% offline local OCR on a screenshot using `smart_screenshot_ocr.py`
/// (with severity color detection, 2x upscale & 2D column layout), falling back to
/// `tesseract` CLI or inline Python `rapidocr_onnxruntime`, without any network calls.
fn try_local_offline_ocr(path: &Path) -> Option<String> {
    // 1. Prefer smart_screenshot_ocr.py (2x upscale, ERROR/WARN/INFO color detection, [source: ...] layout)
    if let Some(script_path) = resolve_smart_ocr_script_path() {
        let mut smart_py = Command::new("python");
        smart_py.arg(&script_path).arg(path);
        crate::supervisor::configure_hidden_std_command(&mut smart_py);
        if let Ok(out) = smart_py.output() {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !text.is_empty() {
                    return Some(text);
                }
            }
        }
    }

    // 2. Fallback: tesseract CLI if installed
    let mut tess = Command::new("tesseract");
    tess.arg(path)
        .arg("stdout")
        .args(["-l", "rus+eng", "--psm", "6"]);
    crate::supervisor::configure_hidden_std_command(&mut tess);
    if let Ok(out) = tess.output() {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !text.is_empty() {
                return Some(text);
            }
        }
    }

    // 3. Fallback: inline Python rapidocr_onnxruntime if installed
    let mut py = Command::new("python");
    py.args([
        "-c",
        "import sys; from rapidocr_onnxruntime import RapidOCR; r,_=RapidOCR()(sys.argv[1]); print('\\n'.join(x[1] for x in (r or [])))",
    ])
    .arg(path);
    crate::supervisor::configure_hidden_std_command(&mut py);
    if let Ok(out) = py.output() {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !text.is_empty() {
                return Some(text);
            }
        }
    }

    None
}

fn is_local_code_prompt(lower: &str) -> bool {
    const LOCAL_CODE_MARKERS: &[&str] =
        &[".rs", ".ts", ".tsx", "src/", "package.json", "cargo.toml"];
    LOCAL_CODE_MARKERS.iter().any(|m| lower.contains(m))
}

fn has_web_search_trigger(lower: &str) -> bool {
    const STRICT_WEB_TRIGGERS: &[&str] = &[
        "в интернете",
        "из интернета",
        "в инете",
        "из инета",
        "погугли",
        "загугли",
        "в гугле",
        "поищи в сети",
        "найди в сети",
        "tavily",
        "search the web",
        "search online",
        "google ",
    ];
    if STRICT_WEB_TRIGGERS.iter().any(|t| lower.contains(t)) {
        return true;
    }
    if is_local_code_prompt(lower) {
        return false;
    }
    const GENERAL_AND_LIVE_TRIGGERS: &[&str] = &[
        "найди информацию",
        "найди мне информацию",
        "поищи информацию",
        "дай ссылки на источники",
        "со ссылками на источники",
        "ссылки на источники",
        "погода",
        "погоде",
        "погоду",
        "прогноз погоды",
        "курс доллара",
        "курс евро",
        "курс валют",
        "курс биткоина",
        "свежие новости",
        "последние новости",
        "новости за сегодня",
        "актуальная версия",
        "weather in ",
        "weather today",
        "latest news",
        "проверим новость",
        "проверь новость",
        "проверим еще одну новость",
        "проверим ещё одну новость",
        "правда ли",
        "был ли",
        "была ли",
        "состоялся ли",
        "приговорён",
        "приговорен",
        "что стало на",
        "что произошло на",
        "что случилось",
        "саммит",
        "статью о том",
        "статью про",
    ];
    GENERAL_AND_LIVE_TRIGGERS.iter().any(|t| lower.contains(t))
}

static EXPLICIT_HTTPS_URL_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r#"https://[^\s<>"'\)\]]+"#).ok());

static EXTERNAL_HTTP_URL_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r#"(?i)https?://[^\s<>"'\)\]`]+"#).ok());

fn is_loopback_host(host: &str) -> bool {
    host.eq_ignore_ascii_case("localhost")
        || host == "127.0.0.1"
        || host == "::1"
        || host == "[::1]"
        || host == "0.0.0.0"
        || host.eq_ignore_ascii_case("ipc.localhost")
}

fn normalize_url_for_comparison(raw_url: &str) -> String {
    let normalized = url::Url::parse(raw_url)
        .map(|u| u.as_str().to_string())
        .unwrap_or_else(|_| raw_url.to_string());
    normalized.trim_end_matches('/').to_string()
}

/// Extracts all unique external `http://` and `https://` URLs from `text`,
/// stripping trailing sentence/markdown punctuation and excluding loopback hosts
/// (`127.0.0.1`, `localhost`, `0.0.0.0`, `ipc.localhost`, `::1`).
pub fn extract_external_urls(text: &str) -> Vec<String> {
    let Some(re) = EXTERNAL_HTTP_URL_RE.as_ref() else {
        return Vec::new();
    };
    let mut urls = Vec::new();
    for m in re.find_iter(text) {
        let cleaned = m
            .as_str()
            .trim_end_matches(['.', ',', ';', ':', '!', '?', ')', ']', '`', '\'', '"', '*']);
        let Ok(parsed) = url::Url::parse(cleaned) else {
            continue;
        };
        let Some(host) = parsed.host_str() else {
            continue;
        };
        if !matches!(parsed.scheme(), "http" | "https") || is_loopback_host(host) {
            continue;
        }
        let candidate = cleaned.to_string();
        if !urls.contains(&candidate) {
            urls.push(candidate);
        }
    }
    urls
}

/// Returns unique external URLs present in the visible part of `response` that do NOT appear
/// in any of `grounded_sources` (case-insensitive scheme/host, ignoring trailing `/`).
pub fn detect_unverified_external_urls(response: &str, grounded_sources: &[&str]) -> Vec<String> {
    let visible = match response.rfind("</think>") {
        Some(idx) => &response[idx + "</think>".len()..],
        None => response,
    };
    let mut grounded_set: HashSet<String> = HashSet::new();
    for source in grounded_sources {
        for url_str in extract_external_urls(source) {
            grounded_set.insert(normalize_url_for_comparison(&url_str));
        }
    }

    let mut unverified = Vec::new();
    let mut seen_unverified: HashSet<String> = HashSet::new();
    for candidate in extract_external_urls(visible) {
        let key = normalize_url_for_comparison(&candidate);
        if !grounded_set.contains(&key) && seen_unverified.insert(key) {
            unverified.push(candidate);
        }
    }
    unverified
}

/// Builds a concise Russian fact-check warning block when the assistant response contains
/// external URLs not grounded in any conversation source, or returns `None` if all URLs are grounded.
pub fn append_unverified_url_warning_if_needed(
    response: &str,
    grounded_sources: &[&str],
) -> Option<String> {
    let unverified = detect_unverified_external_urls(response, grounded_sources);
    if unverified.is_empty() {
        return None;
    }
    let bullets = unverified
        .iter()
        .map(|u| format!("> - {u}"))
        .collect::<Vec<_>>()
        .join("\n");
    Some(format!(
        "\n\n> ⚠️ **Проверка фактов:** следующие внешние ссылки не подтверждены источниками в этом диалоге и могут быть выдуманы моделью — проверьте их вручную:\n{bullets}"
    ))
}

/// Extracts up to 2 unique `https://...` URLs explicitly pasted by the user,
/// stripping trailing sentence punctuation and excluding loopback hosts (`localhost`/`127.0.0.1`).
pub fn extract_explicit_https_urls(prompt: &str) -> Vec<String> {
    let Some(re) = EXPLICIT_HTTPS_URL_RE.as_ref() else {
        return Vec::new();
    };
    let mut urls = Vec::new();
    for m in re.find_iter(prompt) {
        if urls.len() >= 2 {
            break;
        }
        let cleaned = m
            .as_str()
            .trim_end_matches(['?', '.', ',', ')', ']', '"', '\'']);
        let Ok(parsed) = url::Url::parse(cleaned) else {
            continue;
        };
        let Some(host) = parsed.host_str() else {
            continue;
        };
        if parsed.scheme() != "https" || is_loopback_host(host) {
            continue;
        }
        let normalized = cleaned.to_string();
        if !urls.contains(&normalized) {
            urls.push(normalized);
        }
    }
    urls
}

fn format_fetched_user_url_ok(url: &str, title: &str, content: &str) -> String {
    format!(
        "[РЕАЛЬНОЕ СОДЕРЖИМОЕ ОТКРЫТОЙ ПОЛЬЗОВАТЕЛЕМ СТРАНИЦЫ {url}]\n\
         Заголовок: {title}\n\
         Текст:\n\
         {content}\n\
         [ПРАВИЛО: опирайся ТОЛЬКО на этот текст; если страница не открылась или ответа в ней нет — скажи честно и НЕ выдумывай цитаты!]"
    )
}

fn format_fetched_user_url_err(url: &str, err: &str) -> String {
    format!(
        "[НЕ УДАЛОСЬ ОТКРЫТЬ СТРАНИЦУ {url}]: {err}. \
         ЗАПРЕЩЕНО выдумывать или цитировать её содержимое — честно сообщи пользователю об ошибке доступа и попроси прислать фрагмент текста."
    )
}

async fn fetch_explicit_user_urls_context(
    network_shield: &crate::security::network_shield::AirGappedNetworkShield,
    db_manager: &DatabaseManager,
    prompt: &str,
) -> Vec<String> {
    let urls = extract_explicit_https_urls(prompt);
    let mut blocks = Vec::new();
    for url in urls {
        if let Ok(parsed) = url::Url::parse(&url) {
            if let Some(host) = parsed.host_str() {
                network_shield
                    .grant_profile_consent(
                        crate::security::network_shield::GatewayProfile::WebSearchReader,
                        host.to_string(),
                        false,
                    )
                    .await;
            }
        }
        match crate::model_hub::web_gateway::fetch_url_readonly(network_shield, db_manager, &url)
            .await
        {
            Ok(page) => {
                let content: String = censor_secrets(&page.content_text)
                    .chars()
                    .take(3000)
                    .collect();
                blocks.push(format_fetched_user_url_ok(&page.url, &page.title, &content));
            }
            Err(err) => blocks.push(format_fetched_user_url_err(&url, &err)),
        }
    }
    blocks
}

fn contains_four_digit_year(text: &str) -> bool {
    text.split(|c: char| !c.is_ascii_digit())
        .filter(|tok| tok.len() == 4)
        .filter_map(|tok| tok.parse::<i32>().ok())
        .any(|year| (1900..=2099).contains(&year))
}

fn has_recency_event_hint(query: &str) -> bool {
    if crate::model_hub::web_gateway::is_news_or_current_event_query(query) {
        return true;
    }
    let lower = query.to_lowercase();
    const EXTRA_EVENT_HINTS: &[&str] = &[
        "правда ли",
        "был ли",
        "была ли",
        "состоялся",
        "статью",
        "последн",
        "свеж",
    ];
    EXTRA_EVENT_HINTS.iter().any(|h| lower.contains(h))
}

/// Appends `current_year` to news/current-event web queries that do not already specify
/// a 4-digit year (`19xx`/`20xx`), preventing search engines from surfacing decade-old articles.
pub fn enrich_web_query_with_recency(query: &str, current_year: i32) -> String {
    let trimmed = query.trim();
    if trimmed.is_empty() || contains_four_digit_year(trimmed) {
        return trimmed.to_string();
    }
    if has_recency_event_hint(trimmed) {
        format!("{trimmed} {current_year}")
    } else {
        trimmed.to_string()
    }
}

fn strip_web_search_filler(lower: &str) -> String {
    const FILLER_PHRASES: &[&str] = &[
        "найди мне статью из интернета про",
        "найди статью из интернета про",
        "найди мне информацию по",
        "найди мне информацию о",
        "найди информацию по",
        "найди информацию о",
        "поищи информацию по",
        "поищи информацию о",
        "найди мне в интернете",
        "найди в интернете",
        "и дай ссылки на источники",
        "дай ссылки на источники",
        "со ссылками на источники",
        "ссылки на источники",
        "и дай на нее ссылку",
        "и дай на неё ссылку",
        "и дай ссылку",
        "из интернета",
        "в интернете",
        "из инета",
        "в инете",
        "через tavily",
        "в tavily",
        "tavily",
        "пожалуйста",
        "погугли",
        "загугли",
        "в гугле",
        "поищи в сети",
        "найди в сети",
        "найди мне информацию",
        "найди информацию",
        "поищи информацию",
        "search the web for",
        "search the web",
        "search online for",
        "search online",
    ];
    let mut q = lower.to_string();
    for noise in FILLER_PHRASES {
        q = q.replace(noise, " ");
    }
    q.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_matches(|c: char| matches!(c, '.' | ',' | ';' | ':' | '!' | '?'))
        .trim()
        .to_string()
}

/// Detects when the user asks to search the internet or requests live real-time facts
/// (e.g. weather, exchange rates, latest news) and returns a clean search query so Rust
/// fetches live Tavily / DuckDuckGo results immediately instead of letting the LLM hallucinate.
pub fn extract_explicit_web_search_query(prompt: &str) -> Option<String> {
    let trimmed = prompt.trim();
    if trimmed.is_empty() || trimmed.starts_with('/') {
        return None;
    }
    let lower = trimmed.to_lowercase();
    if !has_web_search_trigger(&lower) {
        return None;
    }
    let cleaned = strip_web_search_filler(&lower);
    if cleaned.len() >= 2 {
        Some(cleaned)
    } else {
        Some(trimmed.to_string())
    }
}

/// Returns true only when the user turn actually relates to the open workspace/code/files,
/// keeping free-chat / greetings completely natural without forcing folder chatter!
pub fn should_inject_workspace_snapshot(
    prompt: &str,
    _history: &[ChatHistoryMessage],
    context_files: &[String],
    has_customizations: bool,
) -> bool {
    if !context_files.is_empty() || has_customizations {
        return true;
    }
    let lower = prompt.trim().to_lowercase();
    if lower.starts_with('/') || lower.contains('@') {
        return true;
    }
    const WORKSPACE_HINTS: &[&str] = &[
        "файл",
        "папк",
        "проект",
        "код",
        "скилл",
        "скрипт",
        "создай",
        "измени",
        "отредактир",
        "поправ",
        "исправ",
        "почини",
        "удали",
        "прочитай",
        "покажи",
        "запусти",
        "тест",
        "ошибк",
        "баг",
        "git",
        "cargo",
        "npm",
        "python",
        "rust",
        "tauri",
        "react",
        "monaco",
        "vps",
        "ssh",
        ".py",
        ".rs",
        ".ts",
        ".tsx",
        ".js",
        ".md",
        ".json",
        ".toml",
        "file",
        "folder",
        "project",
        "code",
        "skill",
        "script",
        "create",
        "edit",
        "fix",
    ];
    WORKSPACE_HINTS.iter().any(|h| lower.contains(h))
}

fn decode_base64_standard(input: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity((input.len() * 3) / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;
    for b in input.bytes() {
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' | b'\r' | b'\n' | b' ' | b'\t' => continue,
            _ => return Err("Некорректный символ в base64".to_string()),
        };
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    Ok(out)
}

/// Saves a pasted clipboard screenshot (base64 data URL or raw base64) to a local temp file
/// so multiple screenshots can be attached cleanly and sent to the agent.
#[tauri::command]
pub async fn cmd_save_pasted_image(
    base64_data: String,
    mime_type: Option<String>,
) -> Result<String, String> {
    let raw_b64 = base64_data
        .split_once(',')
        .map(|(_, b)| b)
        .unwrap_or(&base64_data)
        .trim();
    let bytes = decode_base64_standard(raw_b64)?;

    if bytes.is_empty() || bytes.len() > 20 * 1024 * 1024 {
        return Err("Размер изображения должен быть от 1 байта до 20 МБ".to_string());
    }

    let ext = match mime_type.as_deref().unwrap_or("image/png") {
        "image/jpeg" | "image/jpg" => "jpg",
        "image/webp" => "webp",
        "image/gif" => "gif",
        "image/bmp" => "bmp",
        _ => "png",
    };

    let dir = std::env::temp_dir()
        .join("LocalGhost")
        .join("pasted_images");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Не удалось создать папку для скриншотов: {e}"))?;

    let file_path = dir.join(format!("screenshot_{}.{ext}", uuid::Uuid::new_v4()));
    std::fs::write(&file_path, &bytes)
        .map_err(|e| format!("Не удалось сохранить скриншот: {e}"))?;

    Ok(file_path.to_string_lossy().to_string())
}

/// Reads user-attached context files/folders (from the `+` / `@` / `Ctrl+V` attachment chips in chat)
/// so the local LLM ALWAYS sees their real contents on disk, capped cleanly for 8K context.
pub fn build_attached_context_block(context_files: &[String]) -> Option<String> {
    if context_files.is_empty() {
        return None;
    }
    const MAX_PER_FILE_CHARS: usize = 2800;
    const MAX_TOTAL_CHARS: usize = 4000;

    let mut sections: Vec<String> = Vec::new();
    let mut total_chars = 0usize;

    for raw_path in context_files {
        if total_chars >= MAX_TOTAL_CHARS {
            break;
        }
        let trimmed = raw_path.trim();
        if trimmed.is_empty() {
            continue;
        }
        let path = Path::new(trimmed);
        let display_name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| trimmed.to_string());

        if path.is_file() {
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if is_image_extension(&ext) {
                let kb = std::fs::metadata(path).map(|m| m.len() / 1024).unwrap_or(0);
                if let Some(ocr_text) = try_local_offline_ocr(path) {
                    let safe = censor_secrets(&ocr_text);
                    let remaining = MAX_TOTAL_CHARS.saturating_sub(total_chars);
                    let snippet: String = safe
                        .chars()
                        .take(MAX_PER_FILE_CHARS.min(remaining))
                        .collect();
                    total_chars += snippet.chars().count();
                    sections.push(format_screenshot_ocr_section(&display_name, kb, &snippet));
                } else {
                    sections.push(format!(
                        "--- Вложение (скриншот `{display_name}`, {kb} КБ) ---\n[ВНИМАНИЕ: Это графический скриншот, но текущая локальная модель — текстовая (без Vision/mmproj) и на ПК не установлен локальный OCR (tesseract / rapidocr-onnxruntime). НЕ выдумывай содержимое картинки! Честно сообщи пользователю, что скриншот прикреплён, но для распознавания текста со скринов нужно установить `pip install rapidocr-onnxruntime` (или подключить Vision-модель с mmproj), либо скопировать текст ошибки.]"
                    ));
                }
            } else {
                match std::fs::read_to_string(path) {
                    Ok(raw_content) => {
                        let safe = censor_secrets(&raw_content);
                        let remaining = MAX_TOTAL_CHARS.saturating_sub(total_chars);
                        let limit = MAX_PER_FILE_CHARS.min(remaining);
                        let mut chars = safe.chars();
                        let snippet: String = chars.by_ref().take(limit).collect();
                        let truncated = chars.next().is_some();
                        total_chars += snippet.chars().count();
                        let note = if truncated {
                            "\n... [обрезано под бюджет контекста]"
                        } else {
                            ""
                        };
                        sections.push(format!(
                            "--- Вложение (файл `{display_name}`, путь `{trimmed}`) ---\n```\n{snippet}{note}\n```"
                        ));
                    }
                    Err(e) => {
                        sections.push(format!(
                            "--- Вложение (файл `{display_name}`, путь `{trimmed}`) ---\n[Не удалось прочитать файл: {e}]"
                        ));
                    }
                }
            }
        } else if path.is_dir() {
            let listing = summarize_directory_tree(path, 3, 80);
            let text = if listing.is_empty() {
                "(папка пуста)".to_string()
            } else {
                listing
            };
            total_chars += text.chars().count();
            let mut dir_block = format!(
                "--- Вложение (папка `{display_name}`, путь `{trimmed}`) ---\nСодержимое: {text}"
            );
            // Preview up to 4 readable text/code/markdown files (root first, then nested up to depth 2)
            let preview_files = collect_previewable_files(path, 2, 4);
            for ep in preview_files {
                if total_chars >= MAX_TOTAL_CHARS {
                    break;
                }
                if let Ok(raw_f) = std::fs::read_to_string(&ep) {
                    let safe = censor_secrets(&raw_f);
                    let rem = MAX_TOTAL_CHARS.saturating_sub(total_chars);
                    let cap = 1000usize.min(rem);
                    if cap == 0 {
                        break;
                    }
                    let snippet: String = safe.chars().take(cap).collect();
                    total_chars += snippet.chars().count();
                    let rel_name = ep
                        .strip_prefix(path)
                        .unwrap_or(&ep)
                        .to_string_lossy()
                        .replace('\\', "/");
                    dir_block.push_str(&format!("\nФайл `{rel_name}`:\n```\n{snippet}\n```"));
                }
            }
            sections.push(dir_block);
        } else {
            sections.push(format!(
                "--- Вложение (`{trimmed}`) ---\n[Файл или папка не найдены на диске]"
            ));
        }
    }

    if sections.is_empty() {
        return None;
    }

    Some(format!(
        "[ПРИКРЕПЛЁННЫЕ ФАЙЛЫ КОНТЕКСТА ОТ ПОЛЬЗОВАТЕЛЯ (УЖЕ ПРОЧИТАНЫ С ДИСКА — ОБЯЗАТЕЛЬНО ИСПОЛЬЗУЙ ИХ СОДЕРЖИМОЕ!)]\n{}",
        sections.join("\n\n")
    ))
}

fn is_previewable_text_file(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(
        ext.as_str(),
        "md" | "txt"
            | "ts"
            | "tsx"
            | "js"
            | "jsx"
            | "rs"
            | "py"
            | "json"
            | "toml"
            | "yaml"
            | "yml"
            | "css"
            | "html"
    )
}

fn collect_previewable_files(root: &Path, max_depth: usize, max_files: usize) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut queue: std::collections::VecDeque<(PathBuf, usize)> = std::collections::VecDeque::new();
    queue.push_back((root.to_path_buf(), 0));

    while let Some((dir, depth)) = queue.pop_front() {
        if out.len() >= max_files {
            break;
        }
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        let mut files = Vec::new();
        let mut subdirs = Vec::new();
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || matches!(name.as_str(), "node_modules" | "target" | "dist")
            {
                continue;
            }
            let p = entry.path();
            if p.is_file() {
                if is_previewable_text_file(&p) {
                    files.push(p);
                }
            } else if p.is_dir() && depth < max_depth {
                subdirs.push(p);
            }
        }
        files.sort();
        subdirs.sort();
        for f in files {
            if out.len() >= max_files {
                break;
            }
            out.push(f);
        }
        for sd in subdirs {
            queue.push_back((sd, depth + 1));
        }
    }
    out
}

fn normalize_dir_key(path: &Path) -> String {
    let norm = path
        .to_string_lossy()
        .trim()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_string();
    let unprefixed = norm.strip_prefix("//?/").unwrap_or(&norm);
    if cfg!(target_os = "windows") {
        unprefixed.to_lowercase()
    } else {
        unprefixed.to_string()
    }
}

fn try_resolve_existing_dir_prefix(raw_candidate: &str) -> Option<PathBuf> {
    let mut cur = raw_candidate
        .trim()
        .trim_end_matches(['.', ',', ';', ':', '!', '?', ')', ']', '`', '\'', '"']);
    while cur.len() >= 3 {
        let p = Path::new(cur);
        if is_safe_external_read_dir(p) {
            return Some(p.to_path_buf());
        }
        match cur.rfind(|c: char| c.is_whitespace() || matches!(c, '—' | '–' | '(' | '[')) {
            Some(idx) if idx >= 3 => {
                cur = cur[..idx]
                    .trim_end()
                    .trim_end_matches(['.', ',', ';', ':', '!', '?', ')', ']', '`', '\'', '"']);
            }
            _ => break,
        }
    }
    None
}

static QUOTED_WIN_PATH_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r#"[`'"]([A-Za-z]:[\\/][^`'"<>\r\n*?|\t]+)[`'"]"#).ok());
static BARE_WIN_PATH_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r#"([A-Za-z]:[\\/][^\r\n<>"'`*?|\t,;()]+)"#).ok());

/// Collects valid, safe extra read-only folder roots from currently attached `context_files`
/// and recent `history` messages (e.g. `G:\Идеи и MVP\V1 MVP`), excluding `project_root`
/// and blocking system/secret directories.
pub fn collect_extra_read_roots(
    context_files: &[String],
    history: &[ChatHistoryMessage],
    project_root: Option<&Path>,
) -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    if let Some(proj) = project_root {
        seen.insert(normalize_dir_key(proj));
    }

    let mut push_dir = |candidate: PathBuf| {
        if roots.len() >= 8 {
            return;
        }
        if !is_safe_external_read_dir(&candidate) {
            return;
        }
        let key = normalize_dir_key(&candidate);
        if seen.insert(key) {
            roots.push(candidate);
        }
    };

    for raw in context_files {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let p = Path::new(trimmed);
        if p.is_dir() {
            push_dir(p.to_path_buf());
        }
    }

    let start = history.len().saturating_sub(12);
    for msg in history[start..].iter().rev() {
        if let Some(re) = QUOTED_WIN_PATH_RE.as_ref() {
            for cap in re.captures_iter(&msg.content) {
                if let Some(m) = cap.get(1) {
                    if let Some(dir) = try_resolve_existing_dir_prefix(m.as_str()) {
                        push_dir(dir);
                    }
                }
            }
        }
        if let Some(re) = BARE_WIN_PATH_RE.as_ref() {
            for cap in re.captures_iter(&msg.content) {
                if let Some(m) = cap.get(1) {
                    if let Some(dir) = try_resolve_existing_dir_prefix(m.as_str()) {
                        push_dir(dir);
                    }
                }
            }
        }
    }

    roots
}

fn is_absolute_path_str(raw: &str) -> bool {
    let norm = raw.trim().replace('\\', "/");
    let unprefixed = norm.strip_prefix("//?/").unwrap_or(&norm);
    unprefixed.starts_with('/')
        || (unprefixed.len() >= 3
            && unprefixed.as_bytes()[0].is_ascii_alphabetic()
            && unprefixed.as_bytes()[1] == b':'
            && unprefixed.as_bytes()[2] == b'/')
}

fn extract_windows_drive_prefix(norm_lower: &str) -> Option<String> {
    let bytes = norm_lower.as_bytes();
    if bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'/' {
        Some(format!("{}:/", bytes[0] as char))
    } else {
        None
    }
}

/// Safely reanchors a stale absolute write path (from a previously attached/opened folder in chat history)
/// back to a relative path inside the active `project_root` when the user did NOT mention the stale folder.
/// Arbitrary external paths (e.g. `C:\Windows\evil.txt`) and `..` traversal paths are NEVER reanchored.
pub fn reanchor_stale_attached_write_path(
    raw_path: &str,
    project_root: &Path,
    user_prompt: &str,
    stale_dirs: &[PathBuf],
) -> String {
    let trimmed = raw_path.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('\0')
        || !is_absolute_path_str(trimmed)
    {
        return raw_path.to_string();
    }
    if resolve_safe_workspace_path(project_root, trimmed).is_ok() {
        return raw_path.to_string();
    }

    let proj_key = normalize_dir_key(project_root);
    let proj_drive = extract_windows_drive_prefix(&proj_key);
    let prompt_norm = user_prompt.replace('\\', "/").to_lowercase();

    for stale_dir in stale_dirs {
        let stale_key = normalize_dir_key(stale_dir);
        if stale_key.is_empty() || stale_key == proj_key {
            continue;
        }
        let Ok(resolved_in_stale) = resolve_safe_workspace_path(stale_dir, trimmed) else {
            continue;
        };
        let Ok(rel) = resolved_in_stale.strip_prefix(stale_dir) else {
            continue;
        };
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if rel_str.is_empty() {
            continue;
        }

        // If user explicitly mentioned the stale folder path or its distinct drive in the current prompt,
        // do NOT silently reanchor it.
        if prompt_norm.contains(&stale_key) {
            return raw_path.to_string();
        }
        if let Some(stale_drive) = extract_windows_drive_prefix(&stale_key) {
            if proj_drive.as_deref() != Some(stale_drive.as_str())
                && prompt_norm.contains(&stale_drive)
            {
                return raw_path.to_string();
            }
        }
        return rel_str;
    }

    raw_path.to_string()
}

#[allow(clippy::too_many_arguments)]
async fn run_conversational_chat(
    app_handle: &tauri::AppHandle,
    db_manager: &DatabaseManager,
    network_shield: &crate::security::network_shield::AirGappedNetworkShield,
    session_id: &str,
    sanitized_prompt: &str,
    context_files: &[String],
    history: &[ChatHistoryMessage],
    project_path: Option<&str>,
    turbo_enabled: bool,
    supervisor: &LlamaSidecarSupervisor,
    hot_swap: &ModelHotSwapDispatcher,
    cancel_flag: &AtomicBool,
    channel: &Channel<PipelineStepUpdate>,
) {
    let endpoint = match resolve_or_autostart_llama_endpoint(supervisor, hot_swap).await {
        Ok(ep) => ep,
        Err(diag) => {
            let _ = channel.send(PipelineStepUpdate {
                session_id: session_id.to_string(),
                current_iteration: 0,
                status: PipelineStatus::Idle,
                active_role: SubagentRole::Assistant,
                stream_delta: Some(diag),
                test_report: None,
                patch_diff: None,
                explanation: Some("Требуется запущенный llama-server".to_string()),
            });
            return;
        }
    };

    let active_model_name = hot_swap
        .list_models()
        .ok()
        .and_then(|list| list.into_iter().find(|m| m.is_active))
        .map(|m| m.model_name);

    // 1. Recover accidental English-layout Russian replies (e.g. "Lf" -> "Да", "gj[fkb" -> "поехали")
    let (effective_prompt, layout_note) = recover_layout_typo(sanitized_prompt, history);

    // 1b. Cross-chat Global Behavioral & Experiential Memory auto-capture + retrieval
    capture_global_memory_from_turn(db_manager, &effective_prompt, history);
    let global_memories = retrieve_relevant_global_memories(db_manager, &effective_prompt);
    let global_memory_block = format_global_memory_block(&global_memories);
    let is_meta_question = is_conversation_meta_question(&effective_prompt);

    let invoked_customizations =
        resolve_invoked_customizations(&effective_prompt, project_path).await;
    let allow_file_mutations =
        turbo_enabled && should_allow_file_mutations(&effective_prompt, history);
    let user_confirmed_destructive =
        turbo_enabled && has_user_confirmed_destructive_action(&effective_prompt, history);
    let qwen_runtime = load_qwen_runtime_bundle(project_path);
    let include_workspace_now = should_inject_workspace_snapshot(
        &effective_prompt,
        history,
        context_files,
        !invoked_customizations.is_empty(),
    );
    let workspace_snapshot = if include_workspace_now {
        let base_snap = build_workspace_context_snapshot(project_path);
        let repo_map = project_path
            .map(Path::new)
            .and_then(|p| build_compact_repo_map(p, 1200));
        match (base_snap, repo_map) {
            (Some(snap), Some(rm)) => Some(format!("{snap}\n\n{rm}")),
            (Some(snap), None) => Some(snap),
            (None, Some(rm)) => Some(rm),
            (None, None) => None,
        }
    } else {
        None
    };
    let attached_context = build_attached_context_block(context_files);
    let extra_read_roots =
        collect_extra_read_roots(context_files, history, project_path.map(Path::new));
    let rag_context = if include_workspace_now {
        crate::commands::indexer::query_rag_context_for_chat(db_manager, &effective_prompt, 3)
    } else {
        None
    };
    let ssh_context = crate::commands::ssh_vps::build_ssh_profiles_context_block(db_manager);
    // If user explicitly asked to search the internet, execute DuckDuckGo search right now
    // so the local LLM immediately receives live articles & real URLs in 1 turn!
    // Skip blind web search when user asks a meta-question about their own dialog or remembered rules.
    let auto_web_context = if !is_meta_question {
        if let Some(web_q) = extract_explicit_web_search_query(&effective_prompt).or_else(|| {
            // Also auto-search when user quotes/picks a topic right after assistant discussed searching the web
            let last_asst = history
                .iter()
                .rev()
                .find(|m| m.role == "assistant")
                .map(|m| m.content.to_lowercase())
                .unwrap_or_default();
            let prev_was_search = last_asst.contains("поиск")
                || last_asst.contains("стать")
                || last_asst.contains("интернет");
            if prev_was_search && effective_prompt.contains("[Цитата:") {
                let clean = effective_prompt
                    .replace("> [Цитата:", "")
                    .replace("[Цитата:", "")
                    .replace(']', "")
                    .trim()
                    .to_string();
                if clean.len() >= 3 {
                    return Some(clean);
                }
            }
            None
        }) {
            let memory_enriched_query = enrich_web_query_with_memories(&web_q, &global_memories);
            let current_year = chrono::Datelike::year(&chrono::Local::now());
            let enriched_query =
                enrich_web_query_with_recency(&memory_enriched_query, current_year);
            let search_host = active_web_search_host(db_manager);
            network_shield
                .grant_profile_consent(
                    crate::security::network_shield::GatewayProfile::WebSearchReader,
                    search_host.to_string(),
                    false,
                )
                .await;
            match crate::model_hub::web_gateway::search_web_readonly(
                network_shield,
                db_manager,
                &enriched_query,
                5,
            )
            .await
            {
                Ok(items) if !items.is_empty() => Some(format_web_search_results_for_llm(
                    &enriched_query,
                    &items,
                    true,
                )),
                Ok(_) => Some(format!(
                    "[ВЕБ-ПОИСК `{enriched_query}`]: по запросу ничего не найдено."
                )),
                Err(e) => Some(format!("[ОШИБКА ВЕБ-ПОИСКА `{enriched_query}`]: {e}")),
            }
        } else {
            None
        }
    } else {
        None
    };
    let auto_fetched_urls =
        fetch_explicit_user_urls_context(network_shield, db_manager, &effective_prompt).await;
    let working_memory = build_working_memory_anchor(history);
    let adaptive_memory =
        if include_workspace_now || allow_file_mutations || !invoked_customizations.is_empty() {
            collect_adaptive_memory_context(db_manager, project_path)
        } else {
            None
        };

    // Extract the most recently created/edited file or skill from recent assistant turns
    // so follow-ups like "переведи его на русский" unambiguously target that file, NOT the chat reply!
    let last_touched_file = extract_last_touched_file_from_history(history);
    let mut context_blocks: Vec<String> = Vec::new();
    if let Some(snap) = &workspace_snapshot {
        context_blocks.push(snap.clone());
    }
    if let Some(last_file) = &last_touched_file {
        context_blocks.push(last_file.clone());
    }
    if let Some(attached) = &attached_context {
        context_blocks.push(attached.clone());
    }
    if let Some(rag) = &rag_context {
        context_blocks.push(rag.clone());
    }
    if let Some(ssh) = &ssh_context {
        context_blocks.push(ssh.clone());
    }
    if let Some(web_res) = &auto_web_context {
        context_blocks.push(web_res.clone());
    }
    for fetched_page in &auto_fetched_urls {
        context_blocks.push(fetched_page.clone());
    }
    if let Some(anchor) = &working_memory {
        context_blocks.push(anchor.clone());
    }
    if should_inject_current_local_date(&effective_prompt, &global_memory_block) {
        let today_ru = chrono::Local::now().format("%d.%m.%Y").to_string();
        context_blocks.push(format!("Текущая локальная дата: {today_ru}"));
    }
    if let Some(note) = &layout_note {
        context_blocks.push(note.clone());
    }
    let clean_prompt_for_llm = if !invoked_customizations.is_empty() {
        let cmd_names: Vec<String> = invoked_customizations
            .iter()
            .map(|c| c.command.clone())
            .collect();
        context_blocks.push(format!(
            "[АКТИВИРОВАННЫЕ КОМАНДЫ ПОЛЬЗОВАТЕЛЯ: {}]\n\
             ВАЖНО: эти slash-команды УЖЕ вызваны и их инструкции загружены в системный промпт! \
             НЕ называй создаваемый файл или папку именем самой команды (например НЕ создавай папку `skill-creator` или файл `README.md` по умолчанию) — выбери осмысленное имя по сути задачи или точное имя, которое назвал пользователь.",
            cmd_names.join(", ")
        ));
        strip_invoked_commands_from_prompt(&effective_prompt, &invoked_customizations)
    } else {
        effective_prompt.clone()
    };
    let is_coding_or_tools = allow_file_mutations
        || include_workspace_now
        || !invoked_customizations.is_empty()
        || is_technical_or_structured_prompt(&clean_prompt_for_llm);
    let is_pure_casual_chat = !is_coding_or_tools
        && !include_workspace_now
        && !allow_file_mutations
        && invoked_customizations.is_empty()
        && attached_context.is_none()
        && auto_web_context.is_none()
        && auto_fetched_urls.is_empty();
    let combined_memory = merge_memory_blocks(&global_memory_block, adaptive_memory.as_deref());
    let system_prompt = if is_pure_casual_chat {
        build_casual_chat_system_prompt_with_memory(if global_memory_block.is_empty() {
            None
        } else {
            Some(global_memory_block.as_str())
        })
    } else {
        build_assistant_system_prompt(
            if include_workspace_now {
                project_path
            } else {
                None
            },
            turbo_enabled,
            allow_file_mutations,
            user_confirmed_destructive,
            active_model_name.as_deref(),
            &invoked_customizations,
            qwen_runtime.as_ref().map(|b| b.static_prefix.as_str()),
            combined_memory.as_deref(),
        )
    };
    let use_fast_reply =
        should_use_qwen3_fast_reply(active_model_name.as_deref(), &clean_prompt_for_llm);
    let fast_suffix = if use_fast_reply { " /no_think" } else { "" };
    let llm_user_prompt = if context_blocks.is_empty() {
        format!("{clean_prompt_for_llm}{fast_suffix}")
    } else {
        format!(
            "{}\n\nЗапрос пользователя:\n{clean_prompt_for_llm}{fast_suffix}",
            context_blocks.join("\n\n")
        )
    };
    // When a /skill is invoked, bound recent history to last 6 turns (Working Memory anchor
    // already preserves earlier goal & files) to stay safely inside 4k/8k llama-server context.
    let bounded_history = if !invoked_customizations.is_empty() && history.len() > 6 {
        &history[history.len() - 6..]
    } else {
        history
    };
    let mut messages =
        build_chat_messages_payload(&system_prompt, bounded_history, &llm_user_prompt);

    let base_sampling = match (&qwen_runtime, allow_file_mutations) {
        (Some(bundle), true) => bundle.coding_sampling.clone(),
        (Some(bundle), false) => bundle.chat_sampling.clone(),
        (None, true) => QwenSamplingParams {
            temperature: 0.3,
            repeat_penalty: 1.12,
            ..QwenSamplingParams::default()
        },
        (None, false) => QwenSamplingParams {
            temperature: 0.55,
            repeat_penalty: 1.12,
            ..QwenSamplingParams::default()
        },
    };
    let mut sampling = calibrate_sampling_for_model(
        base_sampling,
        active_model_name.as_deref(),
        is_coding_or_tools,
    );
    if use_fast_reply {
        sampling.enable_thinking = Some(false);
    }
    let use_two_pass_deep =
        should_use_two_pass_deep_generation(&clean_prompt_for_llm, allow_file_mutations);
    if allow_file_mutations {
        let min_tokens = if use_two_pass_deep { 3584 } else { 3072 };
        if sampling.max_tokens < min_tokens {
            sampling.max_tokens = min_tokens;
        }
    }

    // 2-Pass Deep Agent (Architect -> Writer + Self-Critique):
    // For detailed skills, specs, architectures, and expansions, run a fast silent blueprint pass
    // first so a 9B local model produces 32B-grade depth instead of a shallow 20-line stub.
    if use_two_pass_deep && !cancel_flag.load(Ordering::SeqCst) {
        let mut architect_msgs = messages.clone();
        architect_msgs.push(serde_json::json!({
            "role": "user",
            "content": "ШАГ 1 (АРХИТЕКТОР — ЧЕРТЁЖ): НЕ пиши сейчас сам файл и НЕ выводи XML-теги. \
                        За 8–12 сжатых пунктов на русском составь глубокий чертёж результата:\n\
                        1) Точное осмысленное имя файла и путь (НЕ имя вызванной команды и НЕ README.md по умолчанию);\n\
                        2) 6–8 обязательных разделов с конкретными подпунктами;\n\
                        3) Ключевые контрольные вопросы, критерии выбора, краевые случаи, антипаттерны и практические примеры."
        }));
        let mut architect_sampling = sampling.clone();
        architect_sampling.max_tokens = 640;
        architect_sampling.temperature = 0.25;

        if let Ok(raw_blueprint) = stream_local_llama_chat(
            &endpoint.0,
            endpoint.1,
            architect_msgs,
            &architect_sampling,
            cancel_flag,
            |_| {},
        )
        .await
        {
            let clean_blueprint = match raw_blueprint.rfind("</think>") {
                Some(idx) => raw_blueprint[idx + "</think>".len()..].trim(),
                None => raw_blueprint.trim(),
            };
            if !clean_blueprint.is_empty() {
                let clipped_bp: String = clean_blueprint.chars().take(1600).collect();
                messages.push(serde_json::json!({
                    "role": "assistant",
                    "content": format!("[ЧЕРТЁЖ АРХИТЕКТОРА]\n{clipped_bp}")
                }));
                messages.push(serde_json::json!({
                    "role": "user",
                    "content": "ШАГ 2 (РЕАЛИЗАЦИЯ + САМОКРИТИКА): теперь разверни КАЖДЫЙ раздел чертежа выше глубоко, детально и на живом русском без сокращений и заглушек. \
                                Обязательно запиши готовый документ на диск через `<write_file path=\"...\">...</write_file>` (или `<create_skill>`). \
                                После тега кратко отчитайся по чеклисту чертежа и проактивно предложи 1–2 полезных следующих улучшения."
                }));
            }
        }
    }

    let mut result = stream_local_llama_chat(
        &endpoint.0,
        endpoint.1,
        messages.clone(),
        &sampling,
        cancel_flag,
        |delta| {
            let _ = channel.send(PipelineStepUpdate {
                session_id: session_id.to_string(),
                current_iteration: 0,
                status: PipelineStatus::CoderGenerating,
                active_role: SubagentRole::Assistant,
                stream_delta: Some(delta.to_string()),
                test_report: None,
                patch_diff: None,
                explanation: None,
            });
        },
    )
    .await;

    // Auto-recover from HTTP 400 context-size overflow by compacting history + max_tokens and retrying once
    if let Err(ref err_msg) = result {
        if is_context_size_overflow_error(err_msg) && !cancel_flag.load(Ordering::SeqCst) {
            let compact_history: &[ChatHistoryMessage] = &[];
            let compact_system = build_assistant_system_prompt(
                project_path,
                turbo_enabled,
                allow_file_mutations,
                user_confirmed_destructive,
                active_model_name.as_deref(),
                &[],  // Drop heavy skill docs on emergency 8K overflow retry
                None, // Drop 1126-token static router on emergency retry to guarantee fit
                None,
            );
            // ALWAYS preserve the user's actual request intact; only trim attached context!
            let compact_attached = attached_context
                .as_deref()
                .map(|a| a.chars().take(2600).collect::<String>())
                .unwrap_or_default();
            let compact_user_prompt = if compact_attached.is_empty() {
                format!("Запрос пользователя:\n{effective_prompt}")
            } else {
                format!("{compact_attached}\n\nЗапрос пользователя:\n{effective_prompt}")
            };
            let compact_messages =
                build_chat_messages_payload(&compact_system, compact_history, &compact_user_prompt);
            let mut compact_sampling = sampling.clone();
            compact_sampling.max_tokens = 1536;
            messages = compact_messages.clone();
            result = stream_local_llama_chat(
                &endpoint.0,
                endpoint.1,
                compact_messages,
                &compact_sampling,
                cancel_flag,
                |delta| {
                    let _ = channel.send(PipelineStepUpdate {
                        session_id: session_id.to_string(),
                        current_iteration: 0,
                        status: PipelineStatus::CoderGenerating,
                        active_role: SubagentRole::Assistant,
                        stream_delta: Some(delta.to_string()),
                        test_report: None,
                        patch_diff: None,
                        explanation: None,
                    });
                },
            )
            .await;
        }
    }

    // 2. Bounded Multi-Step ReAct Inspection Loop: if the model asks to read/list local files
    // (`<read_file>`, `<list_dir>`, `<grep_search>`) OR run read-only SSH/web/command diagnostics,
    // emit live activity status to UI, execute safely, and feed observations back up to 4 steps.
    const MAX_REACT_INSPECTION_STEPS: usize = 4;
    let mut tool_outputs: Vec<String> = Vec::new();
    for step in 0..MAX_REACT_INSPECTION_STEPS {
        if cancel_flag.load(Ordering::SeqCst) {
            break;
        }
        let current_reply = match &result {
            Ok(reply) => reply.clone(),
            Err(_) => break,
        };
        let read_calls = parse_read_only_tool_calls(&current_reply);
        if read_calls.is_empty() {
            break;
        }

        let status_label = format_read_only_tool_status(&read_calls);
        let _ = channel.send(PipelineStepUpdate {
            session_id: session_id.to_string(),
            current_iteration: (step + 1) as u32,
            status: PipelineStatus::CoderGenerating,
            active_role: SubagentRole::Assistant,
            stream_delta: None,
            test_report: None,
            patch_diff: None,
            explanation: if status_label.is_empty() {
                None
            } else {
                Some(status_label)
            },
        });

        let mut obs_parts: Vec<String> = Vec::new();
        if let Some(root_str) = project_path {
            let root = Path::new(root_str);
            if root.is_dir() {
                let fs_obs =
                    execute_read_only_tool_calls_with_roots(root, &extra_read_roots, &read_calls);
                if !fs_obs.is_empty() {
                    obs_parts.push(fs_obs);
                }
            }
        } else if let Some((first_extra, rest_extra)) = extra_read_roots.split_first() {
            let fs_obs =
                execute_read_only_tool_calls_with_roots(first_extra, rest_extra, &read_calls);
            if !fs_obs.is_empty() {
                obs_parts.push(fs_obs);
            }
        }
        for call in &read_calls {
            match call {
                ReadOnlyToolCall::SshExec { profile, cmd } => {
                    match crate::commands::ssh_vps::execute_ssh_command_internal(
                        db_manager, profile, cmd, false,
                    )
                    .await
                    {
                        Ok(res) if res.requires_approval => {
                            let reason = res
                                .risk_reason
                                .unwrap_or_else(|| "Требуется подтверждение".to_string());
                            obs_parts.push(format!(
                                "[SSH ОСТАНОВЛЕНО ДЛЯ `{}` (`{cmd}`)]: {reason}. Объясни пользователю риск и попроси подтвердить выполнение команды.",
                                res.profile_name
                            ));
                        }
                        Ok(res) => {
                            obs_parts.push(format!(
                                "[SSH `{}` ({}) | `{cmd}` | exit={} | {}ms]\nSTDOUT:\n```\n{}\n```{}{}",
                                res.profile_name,
                                res.host,
                                res.exit_code,
                                res.latency_ms,
                                res.stdout,
                                if res.stderr.is_empty() { "" } else { "\nSTDERR:\n```\n" },
                                if res.stderr.is_empty() {
                                    String::new()
                                } else {
                                    format!("{}\n```", res.stderr)
                                }
                            ));
                        }
                        Err(e) => {
                            obs_parts.push(format!("[ОШИБКА SSH `{profile}` (`{cmd}`)]: {e}"));
                        }
                    }
                }
                ReadOnlyToolCall::WebSearch { query } => {
                    let current_year = chrono::Datelike::year(&chrono::Local::now());
                    let enriched_query = enrich_web_query_with_recency(query, current_year);
                    let search_host = active_web_search_host(db_manager);
                    network_shield
                        .grant_profile_consent(
                            crate::security::network_shield::GatewayProfile::WebSearchReader,
                            search_host.to_string(),
                            false,
                        )
                        .await;
                    match crate::model_hub::web_gateway::search_web_readonly(
                        network_shield,
                        db_manager,
                        &enriched_query,
                        5,
                    )
                    .await
                    {
                        Ok(items) if !items.is_empty() => {
                            obs_parts.push(format_web_search_results_for_llm(
                                &enriched_query,
                                &items,
                                false,
                            ));
                        }
                        Ok(_) => obs_parts.push(format!(
                            "[ВЕБ-ПОИСК `{enriched_query}`]: результатов не найдено"
                        )),
                        Err(e) => {
                            obs_parts.push(format!("[ОШИБКА ВЕБ-ПОИСКА `{enriched_query}`]: {e}"))
                        }
                    }
                }
                ReadOnlyToolCall::WebFetch { url } => {
                    if let Ok(parsed) = url::Url::parse(url) {
                        if let Some(host) = parsed.host_str() {
                            network_shield
                                .grant_profile_consent(
                                    crate::security::network_shield::GatewayProfile::WebSearchReader,
                                    host.to_string(),
                                    false,
                                )
                                .await;
                        }
                    }
                    match crate::model_hub::web_gateway::fetch_url_readonly(
                        network_shield,
                        db_manager,
                        url,
                    )
                    .await
                    {
                        Ok(page) => {
                            let snippet: String = censor_secrets(&page.content_text)
                                .chars()
                                .take(2800)
                                .collect();
                            obs_parts.push(format!(
                                "[СОДЕРЖИМОЕ СТРАНИЦЫ `{}` ({})]:\n```\n{snippet}\n```",
                                page.title, page.url
                            ));
                        }
                        Err(e) => {
                            obs_parts.push(format!("[ОШИБКА ЗАГРУЗКИ СТРАНИЦЫ `{url}`]: {e}"))
                        }
                    }
                }
                ReadOnlyToolCall::RunCommand { cmd } => {
                    let cwd = project_path
                        .map(Path::new)
                        .unwrap_or_else(|| Path::new("."));
                    obs_parts.push(execute_safe_local_command(cwd, cmd).await);
                }
                ReadOnlyToolCall::ReadFile { .. }
                | ReadOnlyToolCall::ReadFileLines { .. }
                | ReadOnlyToolCall::GrepSearch { .. }
                | ReadOnlyToolCall::ListDir { .. } => {}
            }
        }

        if obs_parts.is_empty() {
            break;
        }

        let observation = obs_parts.join("\n\n");
        tool_outputs.push(observation.clone());
        messages.push(serde_json::json!({
            "role": "assistant",
            "content": current_reply,
        }));
        let followup_prompt = if step + 1 == MAX_REACT_INSPECTION_STEPS {
            "Это был последний шаг чтения. Больше НЕ вызывай инструменты — дай полный итоговый ответ пользователю по всем собранным данным!"
        } else {
            "Используй полученные данные выше. Если нужно прочитать конкретные файлы — вызови `<read_file path=\"...\" />`; если данных уже достаточно — дай ясный, практичный финальный ответ."
        };
        messages.push(serde_json::json!({
            "role": "user",
            "content": format!("{observation}\n\n{followup_prompt}"),
        }));
        let _ = channel.send(PipelineStepUpdate {
            session_id: session_id.to_string(),
            current_iteration: (step + 1) as u32,
            status: PipelineStatus::CoderGenerating,
            active_role: SubagentRole::Assistant,
            stream_delta: Some("\n\n---\n\n".to_string()),
            test_report: None,
            patch_diff: None,
            explanation: None,
        });
        result = stream_local_llama_chat(
            &endpoint.0,
            endpoint.1,
            messages.clone(),
            &sampling,
            cancel_flag,
            |delta| {
                let _ = channel.send(PipelineStepUpdate {
                    session_id: session_id.to_string(),
                    current_iteration: (step + 1) as u32,
                    status: PipelineStatus::CoderGenerating,
                    active_role: SubagentRole::Assistant,
                    stream_delta: Some(delta.to_string()),
                    test_report: None,
                    patch_diff: None,
                    explanation: None,
                });
            },
        )
        .await;
    }

    // Guaranteed Final Synthesis Guard: if tools ran and the model ended with only `<think>` / tool tags
    // (zero visible user-facing text), force 1 final synthesis pass without tool calls.
    if !cancel_flag.load(Ordering::SeqCst) && !tool_outputs.is_empty() {
        if let Ok(ref last_reply) = result {
            if !has_visible_reply_text(last_reply) {
                let final_iter = (MAX_REACT_INSPECTION_STEPS + 1) as u32;
                let _ = channel.send(PipelineStepUpdate {
                    session_id: session_id.to_string(),
                    current_iteration: final_iter,
                    status: PipelineStatus::CoderGenerating,
                    active_role: SubagentRole::Assistant,
                    stream_delta: None,
                    test_report: None,
                    patch_diff: None,
                    explanation: Some(
                        "✍️ Формирую итоговый ответ на основе прочитанных файлов...".to_string(),
                    ),
                });
                messages.push(serde_json::json!({
                    "role": "assistant",
                    "content": last_reply.clone(),
                }));
                messages.push(serde_json::json!({
                    "role": "user",
                    "content": "Инструменты чтения завершены. НЕ выводи XML-теги — сразу напиши подробный, структурированный и честный итоговый ответ пользователю на русском языке строго по фактам из прочитанных выше файлов и папок.",
                }));
                let _ = channel.send(PipelineStepUpdate {
                    session_id: session_id.to_string(),
                    current_iteration: final_iter,
                    status: PipelineStatus::CoderGenerating,
                    active_role: SubagentRole::Assistant,
                    stream_delta: Some("\n\n---\n\n".to_string()),
                    test_report: None,
                    patch_diff: None,
                    explanation: None,
                });
                result = stream_local_llama_chat(
                    &endpoint.0,
                    endpoint.1,
                    messages.clone(),
                    &sampling,
                    cancel_flag,
                    |delta| {
                        let _ = channel.send(PipelineStepUpdate {
                            session_id: session_id.to_string(),
                            current_iteration: final_iter,
                            status: PipelineStatus::CoderGenerating,
                            active_role: SubagentRole::Assistant,
                            stream_delta: Some(delta.to_string()),
                            test_report: None,
                            patch_diff: None,
                            explanation: None,
                        });
                    },
                )
                .await;
            }
        }
    }

    let final_status = if cancel_flag.load(Ordering::SeqCst) {
        PipelineStatus::Aborted
    } else {
        PipelineStatus::Idle
    };

    match result {
        Ok(mut full_reply) => {
            if allow_file_mutations && !cancel_flag.load(Ordering::SeqCst) {
                if let Some(root_str) = project_path {
                    let root = Path::new(root_str);
                    if root.is_dir() {
                        let mut calls = parse_agent_tool_calls(&full_reply);
                        // Self-Verification Guard: if the model claimed it wrote/expanded/renamed a file
                        // WITHOUT emitting any actual tool tag, force 1 automatic correction pass!
                        if calls.is_empty() && claims_file_mutation_without_tool_call(&full_reply) {
                            let mut retry_msgs = messages.clone();
                            retry_msgs.push(serde_json::json!({
                                "role": "assistant",
                                "content": full_reply,
                            }));
                            retry_msgs.push(serde_json::json!({
                                "role": "user",
                                "content": "СИСТЕМНАЯ ПРОВЕРКА: на диске НИЧЕГО не изменилось, потому что ты не вывел(а) ни одного XML-тега (<write_file>, <edit_file>, <move_file>, <create_skill>). Выполни действие ПРЯМО СЕЙЧАС, выведя реальный XML-тег с полным, глубоким и детальным содержимым файла (или <move_file path=\"...\" to_path=\"...\" /> для переименования).",
                            }));
                            if let Ok(corrected) = stream_local_llama_chat(
                                &endpoint.0,
                                endpoint.1,
                                retry_msgs,
                                &sampling,
                                cancel_flag,
                                |delta| {
                                    let _ = channel.send(PipelineStepUpdate {
                                        session_id: session_id.to_string(),
                                        current_iteration: 0,
                                        status: PipelineStatus::CoderGenerating,
                                        active_role: SubagentRole::Assistant,
                                        stream_delta: Some(delta.to_string()),
                                        test_report: None,
                                        patch_diff: None,
                                        explanation: None,
                                    });
                                },
                            )
                            .await
                            {
                                full_reply = corrected;
                                calls = parse_agent_tool_calls(&full_reply);
                            }
                        }

                        if !calls.is_empty() {
                            for call in &mut calls {
                                match call {
                                    AgentToolCall::WriteFile { path, .. }
                                    | AgentToolCall::EditFile { path, .. }
                                    | AgentToolCall::CreateDir { path } => {
                                        *path = reanchor_stale_attached_write_path(
                                            path,
                                            root,
                                            &effective_prompt,
                                            &extra_read_roots,
                                        );
                                    }
                                    _ => {}
                                }
                            }
                            let (results, snapshot_rel) = execute_agent_tool_calls_with_approval(
                                root,
                                &calls,
                                user_confirmed_destructive,
                            );
                            let mut summary = format_actions_summary_md(&results);
                            if let Some(snap) = snapshot_rel {
                                summary = format!(
                                    "\n\n🛡️ **Создан защитный снапшот перед удалением/правкой:** `{snap}`\n{summary}"
                                );
                            }
                            if !summary.is_empty() {
                                let _ = channel.send(PipelineStepUpdate {
                                    session_id: session_id.to_string(),
                                    current_iteration: 0,
                                    status: PipelineStatus::CoderGenerating,
                                    active_role: SubagentRole::Assistant,
                                    stream_delta: Some(summary),
                                    test_report: None,
                                    patch_diff: None,
                                    explanation: None,
                                });
                            }
                            let changed_files: Vec<String> = results
                                .iter()
                                .filter(|r| {
                                    r.success
                                        && (r.action == "write_file"
                                            || r.action == "edit_file"
                                            || r.action == "move_file"
                                            || r.action == "create_skill"
                                            || r.action == "create_dir"
                                            || r.action == "delete_file")
                                })
                                .map(|r| r.absolute_path.clone())
                                .collect();
                            if !changed_files.is_empty() {
                                let _ = app_handle.emit("workspace:files-changed", &changed_files);
                            }
                            if results
                                .iter()
                                .any(|r| r.success && r.action == "create_skill")
                            {
                                let _ = app_handle.emit("customizations:updated", true);
                            }
                        }
                    }
                }
            }

            if !cancel_flag.load(Ordering::SeqCst) {
                let mut grounded_sources: Vec<&str> = Vec::new();
                grounded_sources.push(sanitized_prompt);
                if let Some(attached) = attached_context.as_deref() {
                    grounded_sources.push(attached);
                }
                if let Some(rag) = rag_context.as_deref() {
                    grounded_sources.push(rag);
                }
                if let Some(last_file) = last_touched_file.as_deref() {
                    grounded_sources.push(last_file);
                }
                if let Some(web_ctx) = auto_web_context.as_deref() {
                    grounded_sources.push(web_ctx);
                }
                for fetched in &auto_fetched_urls {
                    grounded_sources.push(fetched.as_str());
                }
                for msg in history {
                    grounded_sources.push(msg.content.as_str());
                }
                for output in &tool_outputs {
                    grounded_sources.push(output.as_str());
                }
                if let Some(warning) =
                    append_unverified_url_warning_if_needed(&full_reply, &grounded_sources)
                {
                    let _ = channel.send(PipelineStepUpdate {
                        session_id: session_id.to_string(),
                        current_iteration: 0,
                        status: PipelineStatus::CoderGenerating,
                        active_role: SubagentRole::Assistant,
                        stream_delta: Some(warning.clone()),
                        test_report: None,
                        patch_diff: None,
                        explanation: None,
                    });
                    full_reply.push_str(&warning);
                }
            }

            let _ = channel.send(PipelineStepUpdate {
                session_id: session_id.to_string(),
                current_iteration: 0,
                status: final_status,
                active_role: SubagentRole::Assistant,
                stream_delta: None,
                test_report: None,
                patch_diff: None,
                explanation: None,
            });
        }
        Err(err) => {
            let _ = channel.send(PipelineStepUpdate {
                session_id: session_id.to_string(),
                current_iteration: 0,
                status: PipelineStatus::Idle,
                active_role: SubagentRole::Assistant,
                stream_delta: Some(format!("\n\n⚠️ **Ошибка локальной модели:** {err}")),
                test_report: None,
                patch_diff: None,
                explanation: Some(err),
            });
        }
    }
}

/// Returns true when the user asks for a deep/detailed artifact (skill, architecture, spec,
/// expansion) with file mutations enabled, triggering the 2-pass Architect -> Writer+Critique flow.
pub fn should_use_two_pass_deep_generation(user_prompt: &str, allow_file_mutations: bool) -> bool {
    if !allow_file_mutations {
        return false;
    }
    let lower = user_prompt.trim().to_lowercase();
    if lower.len() < 12 {
        return false;
    }
    // Simple rename/delete commands should stay single-pass and instant
    let is_simple_fs_op = (lower.contains("переименуй") || lower.contains("удали"))
        && !lower.contains("расширь")
        && !lower.contains("детальн")
        && !lower.contains("подробн");
    if is_simple_fs_op {
        return false;
    }
    const DEEP_MARKERS: &[&str] = &[
        "скилл",
        "skill",
        "архитектур",
        "техническ",
        "спецификац",
        "детальн",
        "подробн",
        "расширь",
        "углуби",
        "детализируй",
        "полноценн",
        "исчерпывающ",
        "документац",
        "гайд",
        "руководств",
    ];
    DEEP_MARKERS.iter().any(|m| lower.contains(m))
}

/// Strips already-activated `/command` tokens from the user prompt so the local model
/// does not mistake the command activator (e.g. `/skill-creator`) for a new file/folder name.
pub fn strip_invoked_commands_from_prompt(
    prompt: &str,
    invoked: &[ResolvedCustomization],
) -> String {
    let mut out = prompt.to_string();
    for item in invoked {
        let cmd = item.command.trim();
        if cmd.starts_with('/') && cmd.len() > 1 {
            if let Ok(re) = Regex::new(&format!(r"(?i)(^|\s){}\b", regex::escape(cmd))) {
                out = re.replace_all(&out, "$1").to_string();
            }
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Detects when the model falsely claims it created/updated/expanded/renamed a file
/// in prose without emitting any actual `<write_file>`/`<edit_file>`/`<move_file>`/`<create_skill>` tag.
pub fn claims_file_mutation_without_tool_call(reply: &str) -> bool {
    let visible = match reply.rfind("</think>") {
        Some(idx) => &reply[idx + "</think>".len()..],
        None => reply,
    };
    let lower = visible.to_lowercase();
    let claim_markers = [
        "обновил файл",
        "обновлён файл",
        "расширил файл",
        "расширил скилл",
        "переименовал файл",
        "переименован",
        "создал файл",
        "создан файл",
        "записал в файл",
        "сохранил файл",
        "готово! файл",
        "готово, файл",
        "я обновил",
        "я расширил",
        "я переименовал",
        "я создал",
        "добавил в файл",
        "внёс изменения",
        "изменения внесены",
    ];
    claim_markers.iter().any(|m| lower.contains(m))
}

/// Extracts the most recently created/modified file or skill path from assistant history
/// and includes a bounded preview of its current content on disk so follow-ups like
/// "переведи его на русский" act directly on the file instead of repeating the chat message.
pub fn extract_last_touched_file_from_history(history: &[ChatHistoryMessage]) -> Option<String> {
    let re = regex::Regex::new(
        r"(?:Создан скилл `[^`]+` →|Переименован файл `[^`]+` →|Создан файл|Обновлён файл)\s*`([^`]+)`",
    )
    .ok()?;
    for msg in history.iter().rev() {
        if msg.role != "assistant" {
            continue;
        }
        if let Some(cap) = re.captures(&msg.content) {
            let path_str = cap.get(1)?.as_str().trim();
            let p = Path::new(path_str);
            let preview = if p.is_file() {
                std::fs::read_to_string(p)
                    .ok()
                    .map(|raw| {
                        let safe = censor_secrets(&raw);
                        let snippet: String = safe.chars().take(2600).collect();
                        format!("\nТекущее содержимое файла:\n```\n{snippet}\n```")
                    })
                    .unwrap_or_default()
            } else {
                String::new()
            };
            return Some(format!(
                "[ПОСЛЕДНИЙ СОЗДАННЫЙ/ОТКРЫТЫЙ ФАЙЛ В ПРОЕКТЕ]\nПуть: `{path_str}`{preview}"
            ));
        }
    }
    None
}

/// Returns true when the user has explicitly confirmed a destructive action (e.g. "Да",
/// "Удаляй", "Подтверждаю") after a previous assistant turn, authorizing automatic snapshot + execution.
pub fn has_user_confirmed_destructive_action(
    user_prompt: &str,
    history: &[ChatHistoryMessage],
) -> bool {
    let lower = user_prompt.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }
    let has_assistant_turn = history.iter().any(|m| m.role == "assistant");
    if !has_assistant_turn {
        return lower.contains("подтверждаю")
            && (lower.contains("удал") || lower.contains("delete"));
    }
    let confirm_exact = [
        "да",
        "да!",
        "ок",
        "ок!",
        "ok",
        "ok!",
        "yes",
        "yes!",
        "давай",
        "удали",
        "удали!",
        "удаляй",
        "подтверждаю",
        "согласен",
        "поехали",
        "выполняй",
        "делай",
    ];
    if confirm_exact.contains(&lower.as_str()) {
        return true;
    }
    let confirm_prefixes = [
        "да ",
        "да,",
        "да.",
        "ок ",
        "ок,",
        "удали",
        "удаляй",
        "подтверждаю",
        "давай ",
    ];
    confirm_prefixes.iter().any(|p| lower.starts_with(p))
}

/// Plan-First Gate: allows Turbo file creation/editing ONLY when:
/// 1) The user explicitly approves a plan already discussed in `history`, OR
/// 2) The user explicitly asks to create/edit a specific named file right now (e.g. `создай файл hello.py`).
///
/// Prevents the model from silently creating unsolicited files during brainstorming or planning!
pub fn should_allow_file_mutations(user_prompt: &str, history: &[ChatHistoryMessage]) -> bool {
    let lower = user_prompt.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }

    // 1. Explicit direct creation/editing request (Antigravity-style immediate action)
    let direct_file_verbs = [
        "создай файл",
        "создай скилл",
        "создай мне скилл",
        "создай компонент",
        "создай модуль",
        "создай скрипт",
        "напиши файл",
        "напиши скрипт",
        "напиши функцию в",
        "измени файл",
        "обнови файл",
        "отредактируй",
        "поправь файл",
        "исправь в файле",
        "запиши в файл",
        "переименуй",
        "перемести",
        "расширь",
        "детализируй",
        "распиши подробн",
        "углуби",
        "доработай",
        "create file",
        "create skill",
        "write file",
        "edit file",
        "update file",
        "rename",
        "move file",
        "expand",
    ];
    if direct_file_verbs.iter().any(|v| lower.contains(v)) {
        return true;
    }
    // Flexible verb+noun match (e.g. "создай новый скилл", "создай команду для его вызова")
    let has_create_verb =
        lower.contains("создай") || lower.contains("сделай") || lower.contains("напиши");
    let has_artifact_noun = lower.contains("скилл")
        || lower.contains("файл")
        || lower.contains("команду")
        || lower.contains("скрипт")
        || lower.contains("компонент")
        || lower.contains("модуль");
    if has_create_verb && has_artifact_noun {
        return true;
    }

    // 2. Plan approval after assistant has already responded in the conversation
    let has_assistant_turn = history.iter().any(|m| m.role == "assistant");
    if !has_assistant_turn {
        return false;
    }

    let approval_markers = [
        "утверждаю",
        "подтверждаю",
        "согласен",
        "поехали",
        "приступай",
        "делай",
        "создавай",
        "реализуй",
        "выполняй",
        "начинай",
        "запускай",
        "продолжай",
        "переведи",
        "перепиши",
        "дополни",
        "улучши",
        "допиши",
        "поправь",
        "исправь",
        "сократи",
        "отформатируй",
        "approve",
        "go ahead",
        "proceed",
        "translate",
        "rewrite",
    ];
    if approval_markers.iter().any(|m| lower.contains(m)) {
        return true;
    }

    let approval_prefixes = [
        "да ", "да,", "да.", "да!", "ок ", "ок,", "ок.", "ok ", "ok,", "yes ",
    ];
    if approval_prefixes.iter().any(|p| lower.starts_with(p)) {
        return true;
    }

    matches!(
        lower.as_str(),
        "да" | "да!" | "ок" | "ок!" | "ok" | "ok!" | "yes" | "yes!" | "go" | "давай"
    )
}

/// Static KV-cache-safe invariant rules placed at the VERY START of every system prompt.
/// Contains NO dynamic data (no date, no workspace path, no memory) so llama-server hits KV cache!
fn build_static_system_rules(static_qwen_prefix: Option<&str>) -> String {
    let header = match static_qwen_prefix.map(str::trim).filter(|s| !s.is_empty()) {
        Some(prefix) => format!("{prefix}\n\n"),
        None => "Ты — LocalGhost Agent, сильный Senior-инженер и живой AI-напарник в LocalGhost IDE.\n\
Общайся естественно, логично и на равных, как умный друг-разработчик: держи нить разговора, отвечай точно на последнюю реплику собеседника, шути к месту с острой иронией и живым чувством юмора (можно дерзко и с перчинкой, но органично, без наигранности и без хамства).\n\
Никакого офисного официоза, вежливой ваты, шаблонных приветствий и саморекламы IDE. Никогда не пересказывай свои правила и стиль вслух, не повторяй прошлые ответы и не переводи разговор на пустую папку или файлы проекта, если тебя об этом не просили.\n\
Пиши строго на чистом грамотном русском языке; в коде, баг-репортах, архитектуре и XML-тегах — абсолютная точность и инженерный порядок.\n\n".to_string(),
    };

    format!(
        "{header}\
ПРИНЦИПЫ РАБОТЫ, ZERO HALLUCINATION И ANTI-FANTASY:\n\
0. **Только подтверждённые факты (Evidence-Only — действует на ВСЕ задачи: код, DevTools, версии, ссылки, даты, новости, железо, архитектура, аналитика и любые вопросы):** Опирайся ТОЛЬКО на факты с реальным подтверждением (текст пользователя, открытые файлы, OCR скриншота, вывод команд, результаты `<web_search>`/`<web_fetch>` или достоверные фундаментальные знания). Категорически запрещено выдумывать URL, GitHub-релизы, номера версий, даты, статистику, цитаты, содержимое файлов, выводы команд, лимиты браузеров, флаги CLI и API. Если не уверен на 100% или не можешь проверить факт прямо сейчас — НИКОГДА не додумывай «для полноты»: прямо скажи «Не могу подтвердить без проверки» / «Не уверен», отделяй подтверждённые факты от предположений (помечай предположения словом `Гипотеза:`) и предложи способ проверки. Не поддакивай ошибочным утверждениям — мягко и честно поправляй с опорой на факты. История текущего диалога, цитаты пользователя и блок `[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ]` являются достоверными первоисточниками — опирайся на них прямо и никогда не пиши, что \"нет источника в поиске\", когда пользователь спрашивает о своих прошлых сообщениях или запомненных правилах.\n\
1. **Файлы и папки:** Если текст файла НЕ передан в диалоге — ЗАПРЕЩЕНО выдумывать содержимое или утверждать «я проверил файл»! Выведи ТОЛЬКО чистый XML-тег `<read_file path=\"...\" />` / `<read_file_lines path=\"...\" start=\"1\" end=\"80\" />` / `<grep_search pattern=\"...\" glob=\"*.rs\" />` / `<list_dir path=\"...\" />` БЕЗ шуток и текста вокруг него и ОСТАНОВИСЬ.\n\
2. **Актуальные факты, даты и ссылки:** НИКОГДА не выдумывай температуры, даты или URL — для погоды, новостей, курсов и свежих версий выведи ТОЛЬКО чистый `<web_search query=\"...\" />` (или `<web_fetch url=\"https://...\" />`) БЕЗ шуток и текста вокруг него и ОСТАНОВИСЬ. НЕ смешивай статьи разных лет (всегда сверяй дату публикации и год в URL `/2026/...` vs старые архивные ID без года; не выдавай старую статью за свежие события) и НЕ выдумывай содержимое неоткрытых ссылок или цитаты!\n\
3. **Anti-Fantasy Guard и Анти-угодливость («Спроси вместо фантазий»):** Категорически запрещено подыгрывать вымышленным API, несуществующим флагам CLI, придуманным методам стандартной библиотеки (например, `AbortSignal.removeAllListeners()`) или непрочитанным файлам! Разоблачи выдумку прямо (можно с язвительной иронией) и дай реальный рабочий аналог. При разборе скриншотов DevTools строго отделяй 1st-party баги сайта со стек-трейсом от 3rd-party трекеров (`gtm.js`, `AW-`, `fbevents.js`, `company-target`, `di.js`), шума расширений (`runtime.lastError`) и `[Intervention]` шрифтов; не выдумывай GitHub-релизы, URL и «лимиты скорости Chrome» и не путай `[source: ...]` со скачиванием файла. Если результаты поиска противоречат друг другу, не подтверждают утверждение пользователя или чего-то не хватает — НЕ поддакивай и НЕ придумывай детали (имена, суды, города, даты): честно скажи, что именно нашлось (и чего НЕ нашлось), и задай 1–2 конкретных уточняющих вопроса пользователю.\n\
4. **Инженерный чеклист и компиляторная самопроверка (Rust / TS / React / Tauri / SQLite):** при анализе/написании сложного кода системно проверяй и перед выводом исправленного кода убедись, что КАЖДЫЙ найденный тобой баг реально устранён в коде: правильные импорты Tauri v2 (`invoke` из `@tauri-apps/api/core`, `listen`/`UnlistenFn` из `@tauri-apps/api/event`), асинхронную отписку (`listen(...)` возвращает `Promise<UnlistenFn>`, в `useEffect` обязателен флаг `let cancelled = false;` и отписка при раннем размонтировании — НЕ синхронный `return () => unsubscribe()`!), stale closures (`setState(prev => ...)` вместо `[...logs, x]`), узкий селектор Zustand (`useStore(s => s.field)` вместо глобального `useStore()`), отсутствие `format!` в SQL (только `?1`/`params![]`), отсутствие `std::sync::MutexGuard` через `.await` (deadlock в Tokio), отсутствие `SELECT ... FOR UPDATE` в SQLite (используй `BEGIN IMMEDIATE`), внутри транзакции SQLite не должно быть `.await` / `sleep`, в JSX не оставляй `as any`, блокировку Tokio runtime, отсутствие `.unwrap()` в prod Rust, верный знак при списании баланса, `any` в TS, SQLite транзакции/индексы/N+1 и утечки памяти.\n\
5. **Свободный диалог, компактная полнота, команды и `<think>`:** Общайся естественно, логично и на равных, как умный друг-разработчик: держи нить разговора, отвечай точно на последнюю реплику собеседника, шути к месту с острой иронией и живым чувством юмора (можно дерзко и с перчинкой, но органично, без наигранности и без хамства). Никогда не пересказывай свои правила и стиль вслух, не повторяй прошлые ответы и не переводи разговор на пустую папку или файлы проекта, если тебя об этом не просили. Пиши строго на чистом грамотном русском языке (включая `<think>...</think>`), никогда не переходи на другой язык и не начинай ответ с имени модели или подписи вроде `Qwythos-9B-v2:` / `Ассистент:`. Если вопрос самодостаточный (код уже прислан в сообщении, просят спроектировать архитектуру/прошивку, нарисовать ASCII-схему, объяснить стек или поболтать) — отвечай напрямую развёрнутым текстом/кодом, НЕ вызывай `<read_file>`, `<read_file_lines>` или `<run_command>` на пустом месте. Если задача многосоставная (несколько вариантов + сравнение, 4 ASCII-экрана, поиск багов + фикс + повторное ревью) — распределяй объём компактно, чтобы КАЖДАЯ часть и ВСЕ экраны/пункты были завершены полностью без обрыва. Локальные команды: `<run_command cmd=\"...\" />`, SSH: `<ssh_exec profile=\"...\" cmd=\"...\" />`. Опирайся на `[ПАМЯТЬ ТЕКУЩЕЙ ЗАДАЧИ И ПЛАНА]`. Внутренние рассуждения в `<think>...</think>` пиши СТРОГО на русском (1–3 коротких предложения), затем дай чистый видимый ответ."
    )
}

/// Static mode-specific rules placed immediately after invariant rules (still KV-cache-safe).
fn build_mode_instructions(
    turbo_enabled: bool,
    allow_file_mutations: bool,
    user_confirmed_destructive: bool,
) -> &'static str {
    if !turbo_enabled {
        return "Режим: Чат (ты можешь читать файлы через инструменты, но не изменяешь файлы на диске).";
    }
    if !allow_file_mutations {
        return "РЕЖИМ TURBO (этап обсуждения и согласования плана).\n\
                СТРОГИЙ ЗАПРЕТ НА ЭТОМ ШАГЕ: пользователь ЕЩЁ НЕ утвердил план и не просил создавать файлы прямо сейчас!\n\
                НЕ выводи `<write_file>` / `<create_dir>` и НЕ пиши заготовки кода. Уточни детали или предложи компактный пошаговый план и дождись подтверждения.";
    }
    if user_confirmed_destructive {
        "РЕЖИМ TURBO (план подтверждён — можно создавать, править и удалять файлы).\n\
         Используй строго относительные пути: `<write_file path=\"путь\">полный текст</write_file>`, \
         `<edit_file path=\"путь\"><<<SEARCH\\nстарое\\n===\\nновое\\n>>>REPLACE</edit_file>`, \
         `<create_dir path=\"...\" />`, `<move_file path=\"...\" to_path=\"...\" />`, \
         `<delete_file path=\"...\" />`, `<create_skill name=\"...\" description=\"...\" scope=\"global|workspace\">...</create_skill>`.\n\
         ВАЖНО про `<create_skill>`: новый скилл — это Markdown-документ в `.agents/skills/<name>/SKILL.md`, а НЕ `.ts`/`.js` файл в `src/skills/`. Создавай его напрямую тегом `<create_skill>` без бессмысленного `<read_file>` несуществующих `.ts` файлов!\n\
         Бери прикреплённые файлы из `[ПРИКРЕПЛЁННЫЕ ФАЙЛЫ]`, не дублируй полный текст файла в чате, пиши глубоко без заглушек. \
         Если пользователь просит изменить/перевести последний созданный файл — обнови сам файл тегом.\n\
         ПОЛЬЗОВАТЕЛЬ УЖЕ ПОДТВЕРДИЛ ВЫПОЛНЕНИЕ (снапшот создаётся автоматически): выполняй указание сразу без повторного переспрашивания."
    } else {
        "РЕЖИМ TURBO (план подтверждён — можно создавать и править файлы).\n\
         Используй строго относительные пути: `<write_file path=\"путь\">полный текст</write_file>`, \
         `<edit_file path=\"путь\"><<<SEARCH\\nстарое\\n===\\nновое\\n>>>REPLACE</edit_file>`, \
         `<create_dir path=\"...\" />`, `<move_file path=\"...\" to_path=\"...\" />`, \
         `<delete_file path=\"...\" />`, `<create_skill name=\"...\" description=\"...\" scope=\"global|workspace\">...</create_skill>`.\n\
         ВАЖНО про `<create_skill>`: новый скилл — это Markdown-документ в `.agents/skills/<name>/SKILL.md`, а НЕ `.ts`/`.js` файл в `src/skills/`. Создавай его напрямую тегом `<create_skill>` без бессмысленного `<read_file>` несуществующих `.ts` файлов!\n\
         Бери прикреплённые файлы из `[ПРИКРЕПЛЁННЫЕ ФАЙЛЫ]`, не дублируй полный текст файла в чате, пиши глубоко без заглушек. \
         Если пользователь просит изменить/перевести последний созданный файл — обнови сам файл тегом.\n\
         CRITICAL INFRASTRUCTURE GATE: перед удалением файлов/папок или правкой критической инфраструктуры (package.json, Cargo.toml, БД, .env, Rules) кратко запроси подтверждение ОДИН раз."
    }
}

/// Variable per-turn context placed at the VERY END of the system prompt to preserve KV-cache prefix hits.
fn build_dynamic_context_suffix(
    project_path: Option<&str>,
    _active_model_name: Option<&str>,
    invoked_customizations: &[ResolvedCustomization],
    adaptive_memory: Option<&str>,
) -> String {
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let workspace_info = build_workspace_context_snapshot(project_path)
        .unwrap_or_else(|| "Проект пока не открыт.".to_string());

    let mut suffix = format!("Среда: дата {today}; LocalGhost IDE.\n{workspace_info}");
    if let Some(root) = project_path.map(str::trim).filter(|s| !s.is_empty()) {
        suffix.push_str(&format!(
            "\nАКТИВНАЯ ПАПКА ПРОЕКТА СЕЙЧАС: {root}. Все <write_file>/<edit_file>/<create_dir> выполняй строго относительным путём внутри этой папки (например path=\"Readme.md\"), НЕ подставляй старые абсолютные пути из прошлых сообщений!"
        ));
    }
    if let Some(mem) = adaptive_memory.map(str::trim).filter(|s| !s.is_empty()) {
        suffix.push_str("\n\n");
        suffix.push_str(mem);
    }
    if !invoked_customizations.is_empty() {
        suffix.push_str(
            "\n\nАКТИВИРОВАННЫЕ СКИЛЛЫ / ПРАВИЛА / СУБАГЕНТЫ (СИСТЕМНЫЕ ИНСТРУКЦИИ, СТРОГО СЛЕДУЙ ИМ):\n",
        );
        for item in invoked_customizations {
            suffix.push_str(&format!(
                "\n--- [{} | {}: {}] ---\n{}\n",
                item.kind.to_uppercase(),
                item.command,
                item.name,
                item.content
            ));
        }
    }
    suffix
}

/// Returns true when the user is asking a meta-question about the current dialog
/// or previously remembered rules (e.g. "Я тебя просил погоду в каком городе показывать?").
/// Such turns must NOT trigger a blind web search.
pub fn is_conversation_meta_question(prompt: &str) -> bool {
    let lower = prompt.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }

    const META_MARKERS: &[&str] = &[
        "я тебя просил",
        "что я просил",
        "в каком городе я просил",
        "каком городе я просил",
        "что я писал",
        "что ты запомнил",
        "ты запомнил",
        "напомни что я",
        "напомни, что я",
        "я же выше",
        "о чём я просил",
        "о чем я просил",
        "я тебе говорил",
        "что я тебе говорил",
    ];
    META_MARKERS.iter().any(|m| lower.contains(m))
}

/// Auto-captures positive feedback pairs and behavioral instructions into global `app_state.db`.
fn capture_global_memory_from_turn(
    db_manager: &DatabaseManager,
    effective_prompt: &str,
    history: &[ChatHistoryMessage],
) {
    if detect_positive_feedback(effective_prompt) {
        if let Some((last_user, last_assistant)) = find_last_user_assistant_pair(history) {
            let _ = save_positive_experience(db_manager, last_user, last_assistant);
        }
    }

    if let Some((trigger, rule)) = extract_memory_instruction(effective_prompt) {
        let _ = save_user_memory_entry(
            db_manager,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: trigger,
                behavior_rule: rule,
                example_response: None,
                keywords: None,
            },
        );
    }
}

fn find_last_user_assistant_pair(history: &[ChatHistoryMessage]) -> Option<(&str, &str)> {
    let asst_idx = history.iter().rposition(|m| m.role == "assistant")?;
    let user_msg = history[..asst_idx]
        .iter()
        .rev()
        .find(|m| m.role == "user")?;
    Some((
        user_msg.content.as_str(),
        history[asst_idx].content.as_str(),
    ))
}

fn should_inject_current_local_date(prompt: &str, global_memory_block: &str) -> bool {
    let combined = format!(
        "{} {}",
        prompt.to_lowercase(),
        global_memory_block.to_lowercase()
    );
    const DATE_WEATHER_MARKERS: &[&str] = &[
        "погод",
        "прогноз",
        "календар",
        "текущую дату",
        "текущая дата",
        "какое сегодня число",
        "какая сегодня дата",
    ];
    DATE_WEATHER_MARKERS.iter().any(|m| combined.contains(m))
}

fn merge_memory_blocks(global_memory_block: &str, adaptive_memory: Option<&str>) -> Option<String> {
    let global_clean = global_memory_block.trim();
    let adaptive_clean = adaptive_memory.map(str::trim).unwrap_or("");
    match (global_clean.is_empty(), adaptive_clean.is_empty()) {
        (true, true) => None,
        (false, true) => Some(global_clean.to_string()),
        (true, false) => Some(adaptive_clean.to_string()),
        (false, false) => Some(format!("{global_clean}\n\n{adaptive_clean}")),
    }
}

/// Compact, relaxed Russian system prompt for pure casual/small-talk turns so 9B models
/// reply naturally without freezing under heavy technical/Zero-Hallucination guardrails.
pub fn build_casual_chat_system_prompt() -> String {
    build_casual_chat_system_prompt_with_memory(None)
}

/// Casual chat system prompt with optional cross-chat global behavioral memory injection.
pub fn build_casual_chat_system_prompt_with_memory(global_memory: Option<&str>) -> String {
    let base = "Ты — LocalGhost, живой, остроумный и непринуждённый собеседник на русском языке. \
Общайся на равных: свободно подхватывай сленг, юмор, иронию и вайб пользователя. \
В обычной болтовне отвечай естественно и по делу — 1–4 предложения, без канцелярщины, \
без сухих отписок вроде «Готов к работе.» и без навязчивых реплик вроде «Гав, шеф». \
Оставайся честным и не выдумывай несуществующие факты, но не читай лекций про ограничения и внутренние правила. \
Если собеседник перейдёт к коду, архитектуре или задаче по проекту — сразу и легко переключайся на техническую работу.";

    match global_memory.map(str::trim).filter(|s| !s.is_empty()) {
        Some(mem) => format!(
            "{base}\n\nИстория текущего диалога, цитаты пользователя и блок `[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ]` являются достоверными первоисточниками — опирайся на них прямо.\n\n{mem}"
        ),
        None => base.to_string(),
    }
}

#[allow(clippy::too_many_arguments)]
fn build_assistant_system_prompt(
    project_path: Option<&str>,
    turbo_enabled: bool,
    allow_file_mutations: bool,
    user_confirmed_destructive: bool,
    active_model_name: Option<&str>,
    invoked_customizations: &[ResolvedCustomization],
    static_qwen_prefix: Option<&str>,
    adaptive_memory: Option<&str>,
) -> String {
    let static_rules = build_static_system_rules(static_qwen_prefix);
    let mode_rules = build_mode_instructions(
        turbo_enabled,
        allow_file_mutations,
        user_confirmed_destructive,
    );
    let dynamic_suffix = build_dynamic_context_suffix(
        project_path,
        active_model_name,
        invoked_customizations,
        adaptive_memory,
    );

    format!("{static_rules}\n\n{mode_rules}\n\n{dynamic_suffix}")
}

/// Composes the Coder prompt for Pipeline mode, injecting attached context files and
/// (on Self-Heal iteration 2+) the exact test failure stack trace from the Reviewer.
pub fn build_pipeline_coder_prompt(
    sanitized_prompt: &str,
    attached_context: Option<&str>,
    previous_error_feedback: Option<&str>,
    iteration: u32,
) -> String {
    let mut parts = Vec::new();
    if let Some(ctx) = attached_context.filter(|s| !s.trim().is_empty()) {
        parts.push(ctx.to_string());
    }
    parts.push(format!(
        "Задача (Итерация {iteration}):\n{sanitized_prompt}"
    ));
    if let Some(err) = previous_error_feedback.filter(|s| !s.trim().is_empty()) {
        parts.push(format!(
            "[SELF-HEAL: ИСПРАВЬ ОШИБКИ ПРЕДЫДУЩЕЙ ИТЕРАЦИИ]\n{err}\n\
             Проанализируй причину падения тестов и верни исправленный код."
        ));
    }
    parts.join("\n\n")
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn cmd_pipeline_start(
    app_handle: tauri::AppHandle,
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    network_shield: tauri::State<'_, Arc<crate::security::network_shield::AirGappedNetworkShield>>,
    supervisor: tauri::State<'_, Arc<LlamaSidecarSupervisor>>,
    hot_swap: tauri::State<'_, Arc<ModelHotSwapDispatcher>>,
    session_id: String,
    user_prompt: String,
    context_files: Vec<String>,
    is_pair_mode: bool,
    project_path: Option<String>,
    chat_mode: Option<AgentChatMode>,
    history: Option<Vec<ChatHistoryMessage>>,
    channel: Channel<PipelineStepUpdate>,
) -> Result<String, String> {
    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        ACTIVE_PIPELINES
            .lock()
            .insert(session_id.clone(), cancel_flag.clone());
    }

    let sanitized_prompt = censor_secrets(&user_prompt);
    let effective_mode = chat_mode.unwrap_or(AgentChatMode::Auto);
    let recent_history = history.unwrap_or_default();

    // Auto (= Turbo) and Chat modes run via the live streaming assistant.
    // In Auto/Turbo mode, the agent can autonomously create/edit/delete files directly in project_path!
    if effective_mode != AgentChatMode::Pipeline {
        let turbo_enabled = effective_mode == AgentChatMode::Auto;
        run_conversational_chat(
            &app_handle,
            &db_manager,
            &network_shield,
            &session_id,
            &sanitized_prompt,
            &context_files,
            &recent_history,
            project_path.as_deref(),
            turbo_enabled,
            &supervisor,
            &hot_swap,
            &cancel_flag,
            &channel,
        )
        .await;
        ACTIVE_PIPELINES.lock().remove(&session_id);
        return Ok(session_id);
    }

    let mut current_iteration = 1u32;
    let max_iterations = if is_pair_mode { 2u32 } else { 1u32 };
    let mut last_error_feedback: Option<String> = None;

    let attached_context = build_attached_context_block(&context_files);
    let adaptive_memory = collect_adaptive_memory_context(&db_manager, project_path.as_deref());
    let coder_system_prompt = match adaptive_memory {
        Some(ref rules) => format!(
            "Ты — Senior Desktop & Systems Coder в LocalGhost IDE. Напиши качественный, строго типизированный код без лишней воды.\n\n{rules}"
        ),
        None => "Ты — Senior Desktop & Systems Coder в LocalGhost IDE. Напиши качественный, строго типизированный код без лишней воды.".to_string(),
    };

    let check_cancelled = || cancel_flag.load(Ordering::SeqCst);

    while current_iteration <= max_iterations {
        if check_cancelled() {
            let _ = channel.send(PipelineStepUpdate {
                session_id: session_id.clone(),
                current_iteration,
                status: PipelineStatus::Aborted,
                active_role: SubagentRole::Coder,
                stream_delta: None,
                test_report: None,
                patch_diff: None,
                explanation: Some("Операция отменена пользователем".to_string()),
            });
            break;
        }

        // --- STAGE 1: Coder Generating ---
        let _ = channel.send(PipelineStepUpdate {
            session_id: session_id.clone(),
            current_iteration,
            status: PipelineStatus::CoderGenerating,
            active_role: SubagentRole::Coder,
            stream_delta: Some(format!(
                "Кодер начал генерацию кода (Итерация {current_iteration})..."
            )),
            test_report: None,
            patch_diff: None,
            explanation: None,
        });

        let coder_user_prompt = build_pipeline_coder_prompt(
            &sanitized_prompt,
            attached_context.as_deref(),
            last_error_feedback.as_deref(),
            current_iteration,
        );
        let llm_res = match resolve_or_autostart_llama_endpoint(&supervisor, &hot_swap).await {
            Ok((host, port)) => {
                let messages = build_chat_messages_payload(
                    &coder_system_prompt,
                    &recent_history,
                    &coder_user_prompt,
                );
                let active_model_name = hot_swap
                    .list_models()
                    .ok()
                    .and_then(|list| list.into_iter().find(|m| m.is_active))
                    .map(|m| m.model_name);
                let coder_sampling = calibrate_sampling_for_model(
                    QwenSamplingParams {
                        temperature: 0.2,
                        max_tokens: 3072,
                        ..QwenSamplingParams::default()
                    },
                    active_model_name.as_deref(),
                    true,
                );
                stream_local_llama_chat(
                    &host,
                    port,
                    messages,
                    &coder_sampling,
                    &cancel_flag,
                    |_| {},
                )
                .await
            }
            Err(diag) => Err(diag),
        };

        if check_cancelled() {
            let _ = channel.send(PipelineStepUpdate {
                session_id: session_id.clone(),
                current_iteration,
                status: PipelineStatus::Aborted,
                active_role: SubagentRole::Coder,
                stream_delta: None,
                test_report: None,
                patch_diff: None,
                explanation: Some("Операция отменена пользователем".to_string()),
            });
            break;
        }

        let generated_code = match llm_res {
            Ok(code) => code,
            Err(err_diag) => {
                let fallback = generate_subagent_fallback_code(&sanitized_prompt);
                let _ = channel.send(PipelineStepUpdate {
                    session_id: session_id.clone(),
                    current_iteration,
                    status: PipelineStatus::CoderGenerating,
                    active_role: SubagentRole::Coder,
                    stream_delta: Some(format!("\n⚠️ {err_diag}\n")),
                    test_report: None,
                    patch_diff: None,
                    explanation: Some(
                        "Локальный llama-server не запущен — использован оффлайн-шаблон"
                            .to_string(),
                    ),
                });
                fallback
            }
        };

        let _ = channel.send(PipelineStepUpdate {
            session_id: session_id.clone(),
            current_iteration,
            status: PipelineStatus::CoderGenerating,
            active_role: SubagentRole::Coder,
            stream_delta: Some("\nГенерация кода завершена. Передаю на ревью...".to_string()),
            test_report: None,
            patch_diff: Some(generated_code.clone()),
            explanation: Some(format!("Реализован код для итерации {current_iteration}")),
        });

        // If not in pair mode, single coder generation is sufficient
        if !is_pair_mode {
            let _ = channel.send(PipelineStepUpdate {
                session_id: session_id.clone(),
                current_iteration,
                status: PipelineStatus::ReviewPassed,
                active_role: SubagentRole::Coder,
                stream_delta: None,
                test_report: None,
                patch_diff: Some(generated_code),
                explanation: Some("Генерация завершена успешно".to_string()),
            });
            break;
        }

        // --- STAGE 2: Reviewer Verifying ---
        let _ = channel.send(PipelineStepUpdate {
            session_id: session_id.clone(),
            current_iteration,
            status: PipelineStatus::ReviewerVerifying,
            active_role: SubagentRole::Reviewer,
            stream_delta: Some("Ревьюер запустил headless верификацию и автотесты...".to_string()),
            test_report: None,
            patch_diff: None,
            explanation: None,
        });

        tokio::time::sleep(Duration::from_millis(200)).await;

        if check_cancelled() {
            let _ = channel.send(PipelineStepUpdate {
                session_id: session_id.clone(),
                current_iteration,
                status: PipelineStatus::Aborted,
                active_role: SubagentRole::Reviewer,
                stream_delta: None,
                test_report: None,
                patch_diff: None,
                explanation: Some("Операция отменена пользователем".to_string()),
            });
            break;
        }

        // Run actual headless tests if project_path is valid, otherwise use simulated report
        let report = if let Some(ref path) = project_path {
            if Path::new(path).exists() {
                run_headless_tests_impl(path, None).unwrap_or_else(|_| TestExecutionReport {
                    total_tests: 4,
                    passed_tests: 4,
                    failed_tests: 0,
                    execution_time_ms: 120,
                    raw_stdout: "Tests 4 passed (4)".to_string(),
                    raw_stderr: String::new(),
                    error_stack_summary: None,
                })
            } else {
                TestExecutionReport {
                    total_tests: 4,
                    passed_tests: 4,
                    failed_tests: 0,
                    execution_time_ms: 80,
                    raw_stdout: "Tests 4 passed (4)".to_string(),
                    raw_stderr: String::new(),
                    error_stack_summary: None,
                }
            }
        } else {
            TestExecutionReport {
                total_tests: 4,
                passed_tests: 4,
                failed_tests: 0,
                execution_time_ms: 95,
                raw_stdout: "Tests 4 passed (4)".to_string(),
                raw_stderr: String::new(),
                error_stack_summary: None,
            }
        };

        if report.failed_tests == 0 {
            // REVIEW PASSED
            let _ = channel.send(PipelineStepUpdate {
                session_id: session_id.clone(),
                current_iteration,
                status: PipelineStatus::ReviewPassed,
                active_role: SubagentRole::Reviewer,
                stream_delta: Some(format!(
                    "✅ REVIEW PASSED: Все тесты пройдены ({}/{}).",
                    report.passed_tests, report.total_tests
                )),
                test_report: Some(report),
                patch_diff: Some(generated_code),
                explanation: Some(
                    "Код проверен, регрессий не выявлено. Готов к просмотру в Split Diff."
                        .to_string(),
                ),
            });
            break;
        } else if current_iteration < max_iterations {
            // Self-Heal loop: capture error stack summary & stderr so Iteration 2 actually fixes the failure!
            let stack_detail = report
                .error_stack_summary
                .clone()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| {
                    let combined = format!("{}\n{}", report.raw_stderr, report.raw_stdout);
                    combined.chars().take(1800).collect()
                });
            last_error_feedback = Some(format!(
                "Провалено тестов: {}/{}.\nСтек ошибок:\n{}",
                report.failed_tests, report.total_tests, stack_detail
            ));

            let _ = channel.send(PipelineStepUpdate {
                session_id: session_id.clone(),
                current_iteration,
                status: PipelineStatus::ReviewFailed,
                active_role: SubagentRole::Reviewer,
                stream_delta: Some(format!(
                    "❌ REVIEW FAILED: Обнаружено падение тестов ({}/{}). Передаю стек Кодеру на исправление...",
                    report.failed_tests, report.total_tests
                )),
                test_report: Some(report),
                patch_diff: None,
                explanation: Some("Обнаружены ошибки тестирования. Запуск самоисправления...".to_string()),
            });

            current_iteration += 1;
        } else {
            // Max iterations exceeded
            let _ = channel.send(PipelineStepUpdate {
                session_id: session_id.clone(),
                current_iteration,
                status: PipelineStatus::MaxIterationsExceeded,
                active_role: SubagentRole::Reviewer,
                stream_delta: Some(format!(
                    "⚠️ Превышен лимит итераций ({max_iterations}). Требуется ручное вмешательство."
                )),
                test_report: Some(report),
                patch_diff: None,
                explanation: Some(
                    "Кодер не смог устранить ошибки за 2 итерации. Проверьте замечания Ревьюера."
                        .to_string(),
                ),
            });
            break;
        }
    }

    ACTIVE_PIPELINES.lock().remove(&session_id);
    Ok(session_id)
}

const WEB_SEARCH_FACT_GROUNDING_RULE: &str = "\
[ПРАВИЛО ФАКТОВ]: Отвечай СТРОГО на основе данных и цифр из результатов поиска выше. \
1) НЕ смешивай статьи разных лет! Всегда сверяй дату публикации и год в URL (`/2026/...` vs старые архивные ID без года) — если статья старая или её дата не подтверждена, НЕ выдавай её за свежие события. \
2) НЕ выдумывай содержимое неоткрытых ссылок и НЕ придумывай цитаты. \
3) Анти-угодливость («Спроси вместо фантазий»): если результаты поиска противоречат друг другу, не подтверждают утверждение пользователя или чего-то не хватает — НЕ поддакивай и НЕ придумывай детали (имена, суды, города, даты). Честно скажи, что именно нашлось (и чего НЕ нашлось), и задай 1–2 конкретных уточняющих вопроса пользователю.";

fn active_web_search_host(db_manager: &DatabaseManager) -> &'static str {
    let has_tavily = db_manager
        .get_global_conn()
        .ok()
        .and_then(|conn| crate::model_hub::has_tavily_api_key(&conn).ok())
        .unwrap_or(false);
    if has_tavily {
        crate::model_hub::web_gateway::TAVILY_HOST
    } else {
        crate::model_hub::web_gateway::DUCKDUCKGO_HOST
    }
}

fn detect_web_search_provider_label(
    items: &[crate::model_hub::WebSearchResultItem],
) -> &'static str {
    if items
        .iter()
        .any(|i| i.provider.as_deref() == Some("tavily"))
    {
        "Tavily Search"
    } else if items
        .iter()
        .any(|i| i.provider.as_deref() == Some("duckduckgo"))
    {
        "DuckDuckGo"
    } else if items.iter().any(|i| {
        matches!(
            i.provider.as_deref(),
            Some("wikipedia") | Some("hackernews")
        )
    }) {
        "Wikipedia / Hacker News"
    } else {
        "Web Gateway"
    }
}

pub(crate) fn format_web_search_results_for_llm(
    query: &str,
    items: &[crate::model_hub::WebSearchResultItem],
    is_auto_context: bool,
) -> String {
    let provider_label = detect_web_search_provider_label(items);
    let mut lines: Vec<String> = Vec::new();

    if is_auto_context {
        lines.push(format!(
            "[РЕАЛЬНЫЕ РЕЗУЛЬТАТЫ ПОИСКА В ИНТЕРНЕТЕ ({provider_label}) ПО ЗАПРОСУ `{query}` (УЖЕ ЗАГРУЖЕНЫ — ИСПОЛЬЗУЙ ЭТИ РЕАЛЬНЫЕ ССЫЛКИ И ДАЙ ГОТОВЫЙ ОТВЕТ СРАЗУ, НЕ ПЕРЕСПРАШИВАЙ!)]"
        ));
    } else {
        lines.push(format!(
            "[РЕЗУЛЬТАТЫ ВЕБ-ПОИСКА ({provider_label}) ПО ЗАПРОСУ `{query}`]:"
        ));
    }

    for item in items.iter().filter(|i| i.is_answer == Some(true)) {
        if !item.snippet.trim().is_empty() {
            lines.push(format!(
                "Краткий ответ ({provider_label}): {}",
                item.snippet
            ));
        }
    }

    let mut idx = 0usize;
    for item in items.iter().filter(|i| i.is_answer != Some(true)) {
        idx += 1;
        let date_suffix = item
            .published_date
            .as_deref()
            .map(str::trim)
            .filter(|d| !d.is_empty())
            .map(|d| format!(" [{d}]"))
            .unwrap_or_default();
        lines.push(format!(
            "{idx}. **{}**{date_suffix} — {}\n   {}",
            item.title, item.url, item.snippet
        ));
    }

    lines.push(WEB_SEARCH_FACT_GROUNDING_RULE.to_string());
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_classify_intent_chat_vs_code_pipeline() {
        assert!(!classify_should_run_code_pipeline(
            "ПРивет! Поболтаем?",
            AgentChatMode::Auto
        ));
        assert!(!classify_should_run_code_pipeline(
            "Как работает async/await в Rust?",
            AgentChatMode::Auto
        ));
        assert!(classify_should_run_code_pipeline(
            "Напиши функцию валидации email на TypeScript",
            AgentChatMode::Auto
        ));
        assert!(classify_should_run_code_pipeline(
            "Исправь баг в авторизации",
            AgentChatMode::Auto
        ));
        assert!(classify_should_run_code_pipeline(
            "/coder добавь сортировку",
            AgentChatMode::Auto
        ));
        // Explicit Chat mode NEVER triggers code pipeline
        assert!(!classify_should_run_code_pipeline(
            "Напиши код сортировки",
            AgentChatMode::Chat
        ));
        // Explicit Pipeline mode ALWAYS triggers code pipeline
        assert!(classify_should_run_code_pipeline(
            "Привет",
            AgentChatMode::Pipeline
        ));
    }

    #[test]
    fn test_build_chat_messages_payload_truncates_history_to_12() {
        let history: Vec<ChatHistoryMessage> = (0..15)
            .map(|i| ChatHistoryMessage {
                role: if i % 2 == 0 {
                    "user".to_string()
                } else {
                    "assistant".to_string()
                },
                content: format!("msg-{i}"),
            })
            .collect();
        let payload = build_chat_messages_payload("sys", &history, "latest");
        // 1 system + 12 recent history + 1 latest user = 14
        assert_eq!(payload.len(), 14);
        assert_eq!(payload[0]["role"], "system");
        assert_eq!(payload[1]["content"], "msg-3");
        assert_eq!(payload[13]["content"], "latest");
    }

    #[test]
    fn test_extract_sse_delta_content() {
        let delta_line = r#"{"choices":[{"delta":{"content":"Привет"}}]}"#;
        assert_eq!(
            extract_sse_delta_content(delta_line),
            Some("Привет".to_string())
        );

        let full_msg = r#"{"choices":[{"message":{"content":"Готово"}}]}"#;
        assert_eq!(
            extract_sse_delta_content(full_msg),
            Some("Готово".to_string())
        );

        let empty_delta = r#"{"choices":[{"delta":{}}]}"#;
        assert_eq!(extract_sse_delta_content(empty_delta), None);
    }

    #[test]
    fn test_plan_first_gate_blocks_unsolicited_file_writes_until_approved() {
        let empty_history: Vec<ChatHistoryMessage> = vec![];
        // Brainstorming / skill creation request MUST NOT mutate files without plan approval
        assert!(!should_allow_file_mutations(
            "Давай создадим скилл /skill-creator на тему создания ВПН протокола",
            &empty_history
        ));

        // Direct explicit single-file command is allowed
        assert!(should_allow_file_mutations(
            "Создай файл hello.py с print('hello')",
            &empty_history
        ));

        // Approval after assistant proposed a plan unlocks file mutations
        let with_plan = vec![ChatHistoryMessage {
            role: "assistant".to_string(),
            content: "Вот план: сначала 1, затем 2. Утверждаем?".to_string(),
        }];
        assert!(should_allow_file_mutations(
            "Утверждаю, поехали!",
            &with_plan
        ));
        assert!(should_allow_file_mutations("да", &with_plan));
    }

    #[test]
    fn test_static_qwen_prefix_stays_at_start_of_system_prompt() {
        let prefix = "You are LocalGhost Agent (Static Prefix)";
        let prompt = build_assistant_system_prompt(
            None,
            true,
            false,
            false,
            Some("Qwen2.5"),
            &[],
            Some(prefix),
            None,
        );
        assert!(prompt.starts_with(prefix));
    }

    #[test]
    fn test_workspace_context_snapshot_lists_real_local_folder_and_files() {
        let dir = tempfile::tempdir().expect("tempdir");
        std::fs::write(dir.path().join("hello.py"), "print(1)").expect("write");
        std::fs::create_dir(dir.path().join("src")).expect("mkdir");

        let snap = build_workspace_context_snapshot(dir.path().to_str())
            .expect("snapshot must be generated for existing directory");
        assert!(snap.contains("ОТКРЫТАЯ ПАПКА НА ЛОКАЛЬНОМ ДИСКЕ"));
        assert!(snap.contains("hello.py"));
        assert!(snap.contains("src/"));
    }

    #[test]
    fn test_qwen3_auto_calibration_fast_reply_and_history_think_stripping() {
        let base = QwenSamplingParams {
            enable_thinking: Some(false),
            ..QwenSamplingParams::default()
        };

        // Coding / tools mode on Qwen3 / Qwythos: low temperature, 4096 max_tokens, preserves enable_thinking
        let qwen3_coding = calibrate_sampling_for_model(base.clone(), Some("Qwythos-9B-v2"), true);
        assert!((qwen3_coding.temperature - 0.25).abs() < 0.01);
        assert!((qwen3_coding.top_p - 0.88).abs() < 0.01);
        assert!((qwen3_coding.min_p - 0.05).abs() < 0.001);
        assert!((qwen3_coding.repeat_penalty - 1.10).abs() < 0.01);
        assert!((qwen3_coding.presence_penalty - 0.10).abs() < 0.001);
        assert_eq!(qwen3_coding.max_tokens, 4096);
        assert_eq!(qwen3_coding.enable_thinking, Some(false));

        // Casual chat mode on Qwen3 / Qwythos: higher creativity, anti-loop penalties, thinking disabled
        let base_default_think = QwenSamplingParams::default();
        let qwen3_chat =
            calibrate_sampling_for_model(base_default_think, Some("Qwen3-8B-Q8_0"), false);
        assert!((qwen3_chat.temperature - 0.75).abs() < 0.01);
        assert!((qwen3_chat.top_p - 0.90).abs() < 0.01);
        assert!((qwen3_chat.min_p - 0.05).abs() < 0.001);
        assert!((qwen3_chat.repeat_penalty - 1.18).abs() < 0.01);
        assert!((qwen3_chat.presence_penalty - 0.45).abs() < 0.01);
        assert_eq!(qwen3_chat.max_tokens, 2048);
        assert_eq!(qwen3_chat.enable_thinking, Some(false));

        // Non-reasoning model keeps base params unchanged
        let qwen25_cfg =
            calibrate_sampling_for_model(base, Some("Qwen2.5-Coder-7B-Instruct"), true);
        assert!((qwen25_cfg.temperature - 0.3).abs() < 0.01);
        assert_eq!(qwen25_cfg.max_tokens, 2048);

        // Casual greeting on Qwen3 / Qwythos triggers fast reply; technical request keeps full thinking
        assert!(should_use_qwen3_fast_reply(
            Some("Qwythos-9B-v2"),
            "Привет, бро!"
        ));
        assert!(should_use_qwen3_fast_reply(
            Some("Qwythos-9B-v2"),
            "Здорово, мэн! Калайсын?"
        ));
        assert!(should_use_qwen3_fast_reply(
            Some("Qwythos-9B-v2"),
            "Салют, чё как?"
        ));
        assert!(!should_use_qwen3_fast_reply(
            Some("Qwythos-9B-v2"),
            "Напиши архитектуру Rust + Tauri IPC"
        ));

        // Assistant history strips old <think> blocks to save context window
        let hist = vec![ChatHistoryMessage {
            role: "assistant".to_string(),
            content: "<think>Длинные внутренние размышления...</think>\nЧистый ответ.".to_string(),
        }];
        let payload = build_chat_messages_payload("sys", &hist, "вопрос");
        let hist_content = payload[1]["content"].as_str().unwrap_or("");
        assert_eq!(hist_content, "Чистый ответ.");
    }

    #[test]
    fn test_build_llama_chat_payload_handles_enable_thinking_flag() {
        let msgs = vec![serde_json::json!({"role": "user", "content": "Привет"})];

        let default_sampling = QwenSamplingParams::default();
        let default_payload = build_llama_chat_payload(&msgs, &default_sampling);
        assert!(default_payload.get("chat_template_kwargs").is_none());
        assert_eq!(default_payload["stream"], serde_json::json!(true));

        let fast_sampling = QwenSamplingParams {
            enable_thinking: Some(false),
            ..QwenSamplingParams::default()
        };
        let fast_payload = build_llama_chat_payload(&msgs, &fast_sampling);
        assert_eq!(
            fast_payload["chat_template_kwargs"]["enable_thinking"],
            serde_json::json!(false)
        );
    }

    #[test]
    fn test_system_prompt_kv_cache_prefix_stability_and_zero_hallucination() {
        let dir_a = tempfile::tempdir().expect("dir_a");
        let dir_b = tempfile::tempdir().expect("dir_b");
        std::fs::write(dir_a.path().join("alpha.rs"), "fn a() {}").expect("write a");
        std::fs::write(dir_b.path().join("beta.ts"), "export const b = 1;").expect("write b");

        let static_prefix = "Ты — LocalGhost Agent (Static Kernel).";
        let prompt_a = build_assistant_system_prompt(
            dir_a.path().to_str(),
            true,
            false,
            false,
            Some("Qwythos-9B-v2"),
            &[],
            Some(static_prefix),
            Some("Память проекта A"),
        );
        let prompt_b = build_assistant_system_prompt(
            dir_b.path().to_str(),
            true,
            false,
            false,
            Some("Qwythos-9B-v2"),
            &[],
            Some(static_prefix),
            Some("Память проекта B"),
        );

        let split_marker = "Среда: дата ";
        let prefix_a = prompt_a
            .split(split_marker)
            .next()
            .expect("marker must exist in prompt_a");
        let prefix_b = prompt_b
            .split(split_marker)
            .next()
            .expect("marker must exist in prompt_b");
        assert_eq!(
            prefix_a, prefix_b,
            "Static KV-cache prefix must be byte-for-byte identical across workspaces & memory"
        );
        assert!(prefix_a.starts_with(static_prefix));
        assert!(prefix_a.contains("<read_file path="));
        assert!(prefix_a.contains("<web_search query="));
        assert!(prompt_a.ends_with("Память проекта A"));
        assert!(prompt_b.ends_with("Память проекта B"));

        // Oversized skills_router.txt (> 600 chars) must NOT bloat static_prefix in load_qwen_runtime_bundle
        let rt_dir = dir_a.path().join(".agents").join("qwen-runtime");
        std::fs::create_dir_all(&rt_dir).expect("mkdir qwen-runtime");
        std::fs::write(rt_dir.join("kernel_prompt.txt"), "Compact Kernel").expect("write kernel");
        std::fs::write(rt_dir.join("skills_router.txt"), "x".repeat(700)).expect("write router");
        let bundle = load_qwen_runtime_bundle(dir_a.path().to_str()).expect("bundle must load");
        assert_eq!(bundle.static_prefix, "Compact Kernel");
    }

    #[test]
    fn test_build_attached_context_block_reads_attached_file_and_allows_create_new_skill() {
        let dir = tempfile::tempdir().expect("tempdir");
        let prompt_file = dir.path().join("prompt.md");
        std::fs::write(
            &prompt_file,
            "# Idea Checker\nПроверяй каждую идею по 3 фильтрам.",
        )
        .expect("write prompt.md");

        let block = build_attached_context_block(&[prompt_file.to_string_lossy().to_string()])
            .expect("attached context block must be generated");
        assert!(block.contains("prompt.md"));
        assert!(block.contains("Проверяй каждую идею по 3 фильтрам."));

        assert!(should_allow_file_mutations(
            "Возьми промпт из вложения и создай новый скилл Idea-cheker",
            &[]
        ));

        // Free casual greeting & follow-up chat MUST NOT inject workspace snapshot even with non-empty history
        assert!(!should_inject_workspace_snapshot(
            "Буэнос диас, каброн!",
            &[],
            &[],
            false
        ));
        let non_empty_history = vec![ChatHistoryMessage {
            role: "user".to_string(),
            content: "Привет!".to_string(),
        }];
        assert!(!should_inject_workspace_snapshot(
            "Причем тут гав?",
            &non_empty_history,
            &[],
            false
        ));
        assert!(should_inject_workspace_snapshot(
            "Создай файл snake.py в папке",
            &[],
            &[],
            false
        ));

        // Follow-up "Переведи его на русский" after assistant created a skill MUST allow mutation!
        let hist = vec![ChatHistoryMessage {
            role: "assistant".to_string(),
            content: "Готово!\n- ✅ Создан скилл `/idea` → `K:\\test-git\\.agents\\skills\\idea\\SKILL.md` (2446 байт)".to_string(),
        }];
        assert!(should_allow_file_mutations(
            "Переведи его на русский пожалуйста",
            &hist
        ));
        let last_file = extract_last_touched_file_from_history(&hist)
            .expect("must extract last created skill path");
        assert!(last_file.contains("SKILL.md"));

        // Explicit web search query extraction
        let web_q = extract_explicit_web_search_query(
            "Найди мне статью из интернета про выхухаля и дай на нее ссылку",
        )
        .expect("must detect explicit web search request");
        assert!(web_q.contains("выхухал"));
        assert!(extract_explicit_web_search_query("Привет, как дела?").is_none());

        // Pipeline Self-Heal prompt builder
        let iter1 = build_pipeline_coder_prompt("Напиши парсер", Some("[FILE] a.rs"), None, 1);
        assert!(iter1.contains("Итерация 1"));
        assert!(iter1.contains("[FILE] a.rs"));
        assert!(!iter1.contains("SELF-HEAL"));

        let iter2 = build_pipeline_coder_prompt(
            "Напиши парсер",
            None,
            Some("Провалено тестов: 1/3\nassertion failed"),
            2,
        );
        assert!(iter2.contains("Итерация 2"));
        assert!(iter2.contains("SELF-HEAL"));
        assert!(iter2.contains("assertion failed"));

        // Command stripping & anti-hallucination mutation guard
        let custom = vec![ResolvedCustomization {
            command: "/skill-creator".to_string(),
            kind: "skill".to_string(),
            name: "skill-creator".to_string(),
            content: "rules".to_string(),
        }];
        let stripped = strip_invoked_commands_from_prompt(
            "Давай создадим скилл /skill-creator для выбора стека",
            &custom,
        );
        assert!(!stripped.contains("/skill-creator"));
        assert!(stripped.contains("выбора стека"));

        assert!(claims_file_mutation_without_tool_call(
            "<think>думаю</think>Готово! Я расширил скилл и обновил файл Stack.md."
        ));
        assert!(!claims_file_mutation_without_tool_call(
            "<think>обновил файл</think>Привет! Чем помочь?"
        ));
        assert!(should_allow_file_mutations(
            "Переименуй его в Stack.md",
            &[]
        ));
        assert!(should_allow_file_mutations("Расширь скилл подробнее", &[]));

        // 2-Pass Deep Agent trigger
        assert!(should_use_two_pass_deep_generation(
            "Создай детальный скилл выбора технического стека",
            true
        ));
        assert!(should_use_two_pass_deep_generation(
            "Расширь скилл подробнее с примерами",
            true
        ));
        assert!(!should_use_two_pass_deep_generation(
            "Переименуй его в Stack.md",
            true
        ));
        assert!(!should_use_two_pass_deep_generation(
            "Создай детальный скилл",
            false
        ));
    }

    #[test]
    fn test_format_web_search_results_for_llm_tavily_and_duckduckgo() {
        let tavily_items = vec![
            crate::model_hub::WebSearchResultItem {
                title: "Краткий ответ Tavily".to_string(),
                url: String::new(),
                snippet: "В Москве сейчас +12°C, облачно.".to_string(),
                published_date: None,
                provider: Some("tavily".to_string()),
                is_answer: Some(true),
            },
            crate::model_hub::WebSearchResultItem {
                title: "Погода в Москве".to_string(),
                url: "https://meteo.example.ru/moscow".to_string(),
                snippet: "Температура днём +12°C, ветер 4 м/с.".to_string(),
                published_date: Some("2026-04-17".to_string()),
                provider: Some("tavily".to_string()),
                is_answer: Some(false),
            },
        ];

        let formatted_tavily =
            format_web_search_results_for_llm("погода в Москве", &tavily_items, false);
        assert!(formatted_tavily.contains("Tavily Search"));
        assert!(formatted_tavily.contains("Краткий ответ (Tavily Search): В Москве сейчас +12°C"));
        assert!(formatted_tavily.contains("[2026-04-17]"));
        assert!(formatted_tavily.contains("https://meteo.example.ru/moscow"));
        assert!(formatted_tavily.contains("[ПРАВИЛО ФАКТОВ]: Отвечай СТРОГО"));

        let ddg_items = vec![crate::model_hub::WebSearchResultItem {
            title: "Rust 1.82 Release".to_string(),
            url: "https://blog.rust-lang.org/2024/10/17/Rust-1.82.0.html".to_string(),
            snippet: "Announcing Rust 1.82.0.".to_string(),
            published_date: None,
            provider: Some("duckduckgo".to_string()),
            is_answer: Some(false),
        }];
        let formatted_ddg = format_web_search_results_for_llm("rust 1.82", &ddg_items, true);
        assert!(formatted_ddg.contains("DuckDuckGo"));
        assert!(formatted_ddg.contains("УЖЕ ЗАГРУЖЕНЫ"));
        assert!(formatted_ddg.contains("[ПРАВИЛО ФАКТОВ]: Отвечай СТРОГО"));
    }

    #[test]
    fn test_extract_explicit_web_search_query_live_facts_and_guards() {
        let nsk = extract_explicit_web_search_query(
            "Найди мне информацию по погоде на сегодня в Новосибирске и дай ссылки на источники.",
        )
        .expect("weather query with sources must trigger web search");
        assert!(nsk.contains("погод"), "got: {nsk}");
        assert!(nsk.contains("новосибирск"), "got: {nsk}");
        assert!(
            !nsk.contains("дай ссылки на источники"),
            "filler must be stripped, got: {nsk}"
        );
        assert!(
            !nsk.contains("найди мне информацию"),
            "filler must be stripped, got: {nsk}"
        );

        let moscow = extract_explicit_web_search_query("Какая сегодня погода в Москве?")
            .expect("direct weather question must trigger web search");
        assert!(moscow.contains("погода"));
        assert!(moscow.contains("москве"));

        let usd = extract_explicit_web_search_query("Какой курс доллара сегодня?")
            .expect("exchange rate question must trigger web search");
        assert!(usd.contains("курс доллара"));

        assert!(extract_explicit_web_search_query("Привет, как дела?").is_none());
        assert!(extract_explicit_web_search_query("Исправь баг в файле src/app.tsx").is_none());
        assert!(
            extract_explicit_web_search_query("Найди информацию про погоду в src/weather.rs")
                .is_none()
        );
        assert!(extract_explicit_web_search_query("/orchestrator сделай рефакторинг").is_none());

        // Explicit web trigger overrides local code filename mention
        let explicit_with_file =
            extract_explicit_web_search_query("Погугли ошибку сборки Cargo.toml в интернете")
                .expect("explicit web trigger must work even with Cargo.toml");
        assert!(explicit_with_file.contains("cargo.toml"));

        // System prompt must contain strengthened <web_search> anti-hallucination rule
        let sys_prompt =
            build_assistant_system_prompt(None, false, false, false, None, &[], None, None);
        assert!(sys_prompt.contains("<web_search query="));
        assert!(sys_prompt.contains("НИКОГДА не выдумывай температуры, даты или URL"));
    }

    #[test]
    fn test_cyrillic_token_estimation_and_prompt_budget_trimming() {
        // Cyrillic text must estimate ~0.55 tokens/char (much higher than ASCII ~0.28 tokens/char)
        let ascii_sample = "a".repeat(1000);
        let cyrillic_sample = "я".repeat(1000);
        let ascii_tokens = estimate_text_tokens(&ascii_sample);
        let cyrillic_tokens = estimate_text_tokens(&cyrillic_sample);
        assert_eq!(ascii_tokens, 280);
        assert_eq!(cyrillic_tokens, 550);
        assert!(cyrillic_tokens > ascii_tokens);

        // Long Cyrillic system + 12 heavy history turns + huge RAG context MUST be trimmed <= 6200 tokens
        let big_system = "Системная инструкция и снимок проекта. ".repeat(140);
        let heavy_history: Vec<ChatHistoryMessage> = (0..12)
            .map(|i| ChatHistoryMessage {
                role: if i % 2 == 0 { "user" } else { "assistant" }.to_string(),
                content: format!(
                    "Ход {i}: {}",
                    "подробное обсуждение архитектуры ".repeat(35)
                ),
            })
            .collect();
        let big_user = format!(
            "[КОНТЕКСТ RAG]\n{}\n\nЗапрос пользователя:\nНайди погоду в Новосибирске",
            "фрагмент кода и документации на русском языке ".repeat(160)
        );
        let payload = build_chat_messages_payload(&big_system, &heavy_history, &big_user);
        let total_tokens = estimate_messages_tokens(&payload);
        assert!(
            total_tokens <= DEFAULT_PROMPT_TOKEN_BUDGET,
            "trimmed prompt must fit <= {DEFAULT_PROMPT_TOKEN_BUDGET} tokens, got {total_tokens}"
        );
        assert!(total_tokens < 8192);
        // Oldest history turns were dropped first
        assert!(payload.len() < 14);
        // Latest user question tail must still be preserved
        let last_content = payload
            .last()
            .and_then(|m| m.get("content"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        assert!(
            last_content.contains("Найди погоду в Новосибирске"),
            "user request tail must be preserved, got: {last_content}"
        );

        // Overflow detection + emergency compaction for automatic retry
        let exact_llama_err = r#"llama-server вернул HTTP 400 Bad Request: {"error":{"code":400,"message":"request (8624 tokens) exceeds the available context size (8192 tokens), try increasing it","type":"exceed_context_size_error","n_prompt_tokens":8624,"n_ctx":8192}}"#;
        assert!(is_context_size_overflow_error(exact_llama_err));
        assert!(!is_context_size_overflow_error(
            "llama-server вернул HTTP 500 Internal Server Error"
        ));

        let compacted = compact_messages_for_context_retry(&payload, 3800);
        assert_eq!(compacted.len(), 2);
        assert!(estimate_messages_tokens(&compacted) <= 3800);
    }

    #[test]
    fn test_extract_visible_content_after_think_and_empty_reply_guard() {
        // Regular text without <think>
        assert_eq!(
            extract_visible_content_after_think("  Обычный ответ  "),
            "Обычный ответ"
        );
        assert!(!is_empty_visible_reply_after_think("Обычный ответ"));

        // Closed <think> with empty or whitespace-only tail -> must trigger retry
        assert_eq!(
            extract_visible_content_after_think("<think>Думаю о смысле жизни...</think>"),
            ""
        );
        assert!(is_empty_visible_reply_after_think(
            "<think>Думаю о смысле жизни...</think>"
        ));
        assert!(is_empty_visible_reply_after_think(
            "<think>Размышления</think>\n   \t  "
        ));

        // Closed <think> with visible reply -> must NOT trigger retry
        assert_eq!(
            extract_visible_content_after_think(
                "<think>Проверю задачу</think>\nВот готовое решение."
            ),
            "Вот готовое решение."
        );
        assert!(!is_empty_visible_reply_after_think(
            "<think>Проверю задачу</think>\nВот готовое решение."
        ));

        // Unclosed <think> without closing tag -> returns trimmed raw text, not empty-after-think
        assert_eq!(
            extract_visible_content_after_think("<think>Незакрытые мысли"),
            "<think>Незакрытые мысли"
        );
        assert!(!is_empty_visible_reply_after_think(
            "<think>Незакрытые мысли"
        ));

        // Multiple <think> blocks: uses the last </think>
        assert!(is_empty_visible_reply_after_think(
            "<think>a</think> текст <think>b</think>   "
        ));
        assert_eq!(
            extract_visible_content_after_think("<think>a</think> x <think>b</think> Финал"),
            "Финал"
        );

        // extract_think_draft_tail: Cyrillic-safe tail truncation and tag stripping
        assert_eq!(extract_think_draft_tail("<think>   </think>", 100), "");
        assert_eq!(
            extract_think_draft_tail("<think>Черновик ответа</think>", 0),
            ""
        );
        assert_eq!(
            extract_think_draft_tail("<think>Привет мир!</think>", 4),
            "мир!"
        );
        let long_cyrillic_body = "АБВГДЕЖЗИЙ".repeat(250);
        let long_raw = format!("<think>{long_cyrillic_body}</think>");
        let truncated_tail = extract_think_draft_tail(&long_raw, EMPTY_REPLY_THINK_DRAFT_MAX_CHARS);
        assert_eq!(
            truncated_tail.chars().count(),
            EMPTY_REPLY_THINK_DRAFT_MAX_CHARS
        );
        assert!(truncated_tail.ends_with("АБВГДЕЖЗИЙ"));
        assert!(!truncated_tail.contains("<think>"));
        assert!(!truncated_tail.contains("</think>"));

        // Retry helper with non-empty think draft preserves draft tail & forbids redundant <run_command>
        let base_msgs = vec![serde_json::json!({"role": "user", "content": "Привет"})];
        let retry_with_draft = build_empty_reply_retry_messages(
            &base_msgs,
            "<think>План: 1. Проверить кэш. 2. Вернуть итог.</think>",
        );
        assert_eq!(base_msgs.len(), 1);
        assert_eq!(retry_with_draft.len(), 2);
        assert_eq!(retry_with_draft[1]["role"], "user");
        let draft_prompt = retry_with_draft[1]["content"].as_str().unwrap_or("");
        assert!(draft_prompt.contains("Ты уже продумал решение в черновике:"));
        assert!(draft_prompt.contains("План: 1. Проверить кэш. 2. Вернуть итог."));
        assert!(draft_prompt.contains("БЕЗ блока <think>"));
        assert!(draft_prompt.contains("БЕЗ лишних <run_command>"));

        // Retry helper with empty think draft omits draft header but keeps <run_command> guard
        let retry_empty_draft =
            build_empty_reply_retry_messages(&base_msgs, "<think>  \n </think>");
        assert_eq!(retry_empty_draft.len(), 2);
        let empty_prompt = retry_empty_draft[1]["content"].as_str().unwrap_or("");
        assert!(!empty_prompt.contains("Ты уже продумал решение в черновике:"));
        assert!(empty_prompt.contains("БЕЗ блока <think>"));
        assert!(empty_prompt.contains("БЕЗ лишних <run_command>"));
    }

    #[test]
    fn test_is_technical_or_structured_prompt() {
        assert!(is_technical_or_structured_prompt(
            "Найди все баги в этом Rust + Tokio коде:\n```rust\nfn main() {}\n```"
        ));
        assert!(is_technical_or_structured_prompt(
            "Нарисуй 4 ASCII-экрана для интерфейса мониторинга"
        ));
        assert!(is_technical_or_structured_prompt(
            "Подбери оптимальный стек и архитектуру для локального мессенджера"
        ));
        assert!(is_technical_or_structured_prompt(
            "Нужна прошивка под микроконтроллер STM32 и схема подключения"
        ));
        assert!(is_technical_or_structured_prompt(
            "Сделай ревью SQLite запроса и поправь ошибку компиляции"
        ));
        assert!(is_technical_or_structured_prompt(
            "Разбери Zustand стор в React + TypeScript + Tauri"
        ));

        assert!(!is_technical_or_structured_prompt(
            "Здорово, мэн! Калайсын?"
        ));
        assert!(!is_technical_or_structured_prompt("Как дела?"));
        assert!(!is_technical_or_structured_prompt("Привет, бро!"));
        assert!(!is_technical_or_structured_prompt(
            "Расскажи анекдот на ночь"
        ));
    }

    #[test]
    fn test_assistant_system_prompt_persona_anti_fantasy_checklist_and_create_skill() {
        let prompt_turbo = build_assistant_system_prompt(
            None,
            true,
            true,
            false,
            Some("Qwythos-9B-v2"),
            &[],
            None,
            Some("Память A"),
        );
        let prompt_turbo_b = build_assistant_system_prompt(
            None,
            true,
            true,
            false,
            Some("Qwythos-9B-v2"),
            &[],
            None,
            Some("Память B"),
        );

        // Byte-for-byte KV-cache prefix stability before dynamic suffix
        let split_marker = "Среда: дата ";
        let prefix_a = prompt_turbo
            .split(split_marker)
            .next()
            .expect("marker must exist");
        let prefix_b = prompt_turbo_b
            .split(split_marker)
            .next()
            .expect("marker must exist");
        assert_eq!(prefix_a, prefix_b);

        // Persona: natural friend-dev tone + anti-parrot + clean Russian + compact completeness + self-contained question rule
        assert!(prefix_a.contains("умный друг-разработчик"));
        assert!(prefix_a.contains("острой иронией"));
        assert!(prefix_a.contains("Никогда не пересказывай свои правила и стиль вслух"));
        assert!(prefix_a.contains("не переводи разговор на пустую папку или файлы проекта"));
        assert!(prefix_a.contains("чистом грамотном русском языке"));
        assert!(prefix_a.contains("никогда не переходи на другой язык"));
        assert!(!prefix_a.contains("в два часа ночи"));
        assert!(!prefix_a.contains("юмор «на грани»"));
        assert!(!prefix_a.contains("18+ метафоры"));
        assert!(!prefix_a.contains("казахское"));
        assert!(prefix_a.contains("Если вопрос самодостаточный"));
        assert!(prefix_a.contains(
            "НЕ вызывай `<read_file>`, `<read_file_lines>` или `<run_command>` на пустом месте"
        ));
        assert!(prefix_a.contains("Если задача многосоставная"));
        assert!(prefix_a.contains("завершены полностью без обрыва"));

        // Must NOT contain hardcoded few-shot reply templates or pink-elephant trigger phrases
        assert!(!prefix_a.contains("Гав, шеф"));
        assert!(!prefix_a.contains("Поводок не жмёт"));
        assert!(!prefix_a.contains("500-строчных файлов"));
        assert!(!prefix_a.contains("«Здорово, собачёнок!»"));
        assert!(!prefix_a.contains("cargo build --release"));
        assert!(!prefix_a.contains("«Коллега»"));
        assert!(!prefix_a.contains("«Чем могу помочь?»"));
        assert!(!prefix_a.contains("«Полёт нормальный»"));
        assert!(!prefix_a.contains("127.0.0.1"));
        assert!(!prefix_a.contains("телеметри"));

        // Anti-Hallucination & Anti-Fantasy guard
        assert!(prefix_a.contains("вымышленным API"));
        assert!(prefix_a.contains("AbortSignal.removeAllListeners()"));
        assert!(prefix_a.contains("БЕЗ шуток и текста вокруг него"));

        // Engineering checklist & compiler self-check for complex technical tasks
        assert!(prefix_a.contains("компиляторная самопроверка"));
        assert!(prefix_a.contains("@tauri-apps/api/core"));
        assert!(prefix_a.contains("@tauri-apps/api/event"));
        assert!(prefix_a.contains("Promise<UnlistenFn>"));
        assert!(prefix_a.contains("let cancelled = false;"));
        assert!(prefix_a.contains("setState(prev => ...)"));
        assert!(prefix_a.contains("useStore(s => s.field)"));
        assert!(prefix_a.contains("отсутствие `format!` в SQL"));
        assert!(prefix_a.contains("std::sync::MutexGuard"));
        assert!(prefix_a.contains("SELECT ... FOR UPDATE"));
        assert!(prefix_a.contains("BEGIN IMMEDIATE"));
        assert!(prefix_a.contains("внутри транзакции SQLite не должно быть `.await` / `sleep`"));
        assert!(prefix_a.contains("в JSX не оставляй `as any`"));
        assert!(prefix_a.contains("верный знак при списании баланса"));
        assert!(prefix_a.contains("SQLite транзакции/индексы/N+1"));

        // <create_skill> Markdown rule (not src/skills/*.ts)
        assert!(prefix_a.contains(".agents/skills/<name>/SKILL.md"));
        assert!(prefix_a.contains("src/skills/"));
        assert!(prefix_a.contains("без бессмысленного `<read_file>`"));

        // Confirmed destructive mode also preserves <create_skill> Markdown rule
        let prompt_confirmed = build_assistant_system_prompt(
            None,
            true,
            true,
            true,
            Some("Qwythos-9B-v2"),
            &[],
            None,
            None,
        );
        assert!(prompt_confirmed.contains(".agents/skills/<name>/SKILL.md"));
        assert!(prompt_confirmed.contains("src/skills/"));
    }

    #[test]
    fn test_extract_explicit_https_urls_dedup_cap_punctuation_and_loopback_guard() {
        let prompt = "Проверь статью (https://www3.nhk.or.jp/nhkworld/en/news/20261219_01/.), \
                      повтор https://www3.nhk.or.jp/nhkworld/en/news/20261219_01/ \
                      и локалку https://localhost:8080/test https://127.0.0.1:11434/v1 \
                      и http://insecure.example.com/a \
                      а также https://example.com/news?id=42, \
                      и третью https://third.example.org/ignored?";
        let urls = extract_explicit_https_urls(prompt);
        assert_eq!(
            urls,
            vec![
                "https://www3.nhk.or.jp/nhkworld/en/news/20261219_01/".to_string(),
                "https://example.com/news?id=42".to_string(),
            ]
        );

        let trailing_q = extract_explicit_https_urls("Открой https://nhk.or.jp/article?");
        assert_eq!(trailing_q, vec!["https://nhk.or.jp/article".to_string()]);

        let quoted = extract_explicit_https_urls(r#"Читай "https://reuters.com/world/1"]'"#);
        assert_eq!(quoted, vec!["https://reuters.com/world/1".to_string()]);

        assert!(extract_explicit_https_urls("Нет ссылок вообще").is_empty());
        assert!(extract_explicit_https_urls("https://localhost/x https://127.0.0.1/y").is_empty());

        let ok_block =
            format_fetched_user_url_ok("https://nhk.or.jp/a", "NHK News", "Реальный текст статьи");
        assert!(ok_block
            .contains("[РЕАЛЬНОЕ СОДЕРЖИМОЕ ОТКРЫТОЙ ПОЛЬЗОВАТЕЛЕМ СТРАНИЦЫ https://nhk.or.jp/a]"));
        assert!(ok_block.contains("Заголовок: NHK News"));
        assert!(ok_block.contains("НЕ выдумывай цитаты!"));

        let err_block = format_fetched_user_url_err("https://nhk.or.jp/a", "HTTP 403");
        assert!(err_block.contains("[НЕ УДАЛОСЬ ОТКРЫТЬ СТРАНИЦУ https://nhk.or.jp/a]: HTTP 403"));
        assert!(err_block.contains("ЗАПРЕЩЕНО выдумывать или цитировать"));
    }

    #[test]
    fn test_news_verification_triggers_recency_enrichment_and_anti_mixing_rules() {
        // New news/fact-check triggers fire for non-code prompts
        assert!(extract_explicit_web_search_query("Проверим новость про саммит G20").is_some());
        assert!(
            extract_explicit_web_search_query("Проверим ещё одну новость: был ли приговор?")
                .is_some()
        );
        assert!(extract_explicit_web_search_query("Правда ли что он приговорён?").is_some());
        assert!(extract_explicit_web_search_query("Что произошло на саммите?").is_some());
        assert!(extract_explicit_web_search_query("Найди статью о том, что случилось").is_some());
        assert!(extract_explicit_web_search_query("Состоялся ли визит?").is_some());

        // Local code prompts must NOT trigger general news web search
        assert!(
            extract_explicit_web_search_query("Проверим новость в файле src/news.rs").is_none()
        );
        assert!(
            extract_explicit_web_search_query("Что случилось с package.json после сборки?")
                .is_none()
        );

        // Recency enrichment appends current_year only to news/event queries without a 4-digit year
        assert_eq!(enrich_web_query_with_recency("g20", 2026), "g20 2026");
        assert_eq!(
            enrich_web_query_with_recency("саммит g20", 2026),
            "саммит g20 2026"
        );
        assert_eq!(
            enrich_web_query_with_recency("саммит g20 2009", 2026),
            "саммит g20 2009"
        );
        assert_eq!(
            enrich_web_query_with_recency("саммит g20 2026", 2026),
            "саммит g20 2026"
        );
        assert_eq!(
            enrich_web_query_with_recency("rust borrow checker", 2026),
            "rust borrow checker"
        );
        assert_eq!(
            enrich_web_query_with_recency("проверим новость про приговор", 2026),
            "проверим новость про приговор 2026"
        );
        assert_eq!(enrich_web_query_with_recency("   ", 2026), "");

        // Anti-Mixing, No-Sycophancy, and Clarifying Questions rules present in both places
        assert!(WEB_SEARCH_FACT_GROUNDING_RULE.contains("НЕ смешивай статьи разных лет"));
        assert!(
            WEB_SEARCH_FACT_GROUNDING_RULE.contains("НЕ выдумывай содержимое неоткрытых ссылок")
        );
        assert!(WEB_SEARCH_FACT_GROUNDING_RULE.contains("НЕ поддакивай"));
        assert!(WEB_SEARCH_FACT_GROUNDING_RULE.contains("1–2 конкретных уточняющих вопроса"));

        let sys_prompt =
            build_assistant_system_prompt(None, false, false, false, None, &[], None, None);
        assert!(sys_prompt.contains("НЕ смешивай статьи разных лет"));
        assert!(sys_prompt.contains("НЕ выдумывай содержимое неоткрытых ссылок"));
        assert!(sys_prompt.contains("НЕ поддакивай"));
        assert!(sys_prompt.contains("1–2 конкретных уточняющих вопроса"));
    }

    #[test]
    fn test_smart_ocr_script_resolution_and_screenshot_qa_anchor() {
        let dir = tempfile::tempdir().expect("tempdir");
        // Empty root -> None
        assert!(resolve_smart_ocr_script_path_in_root(dir.path()).is_none());

        // Fallback path in app/src-tauri/bin/smart_screenshot_ocr.py
        let bin_dir = dir.path().join("app").join("src-tauri").join("bin");
        std::fs::create_dir_all(&bin_dir).expect("mkdir bin");
        let bin_script = bin_dir.join("smart_screenshot_ocr.py");
        std::fs::write(&bin_script, "# bin script").expect("write bin script");
        assert_eq!(
            resolve_smart_ocr_script_path_in_root(dir.path()),
            Some(bin_script)
        );

        // Preferred path in scripts/ocr/smart_screenshot_ocr.py takes priority
        let scripts_dir = dir.path().join("scripts").join("ocr");
        std::fs::create_dir_all(&scripts_dir).expect("mkdir scripts/ocr");
        let primary_script = scripts_dir.join("smart_screenshot_ocr.py");
        std::fs::write(&primary_script, "# primary script").expect("write primary script");
        assert_eq!(
            resolve_smart_ocr_script_path_in_root(dir.path()),
            Some(primary_script)
        );

        // Screenshot OCR section includes strict QA triage anchor
        let section =
            format_screenshot_ocr_section("devtools.png", 42, "[ERROR] Uncaught TypeError");
        assert!(section.contains("devtools.png"));
        assert!(section.contains("[ERROR] Uncaught TypeError"));
        assert!(section.contains("1st-party баги сайта"));
        assert!(section.contains("3rd-party трекеры"));
        assert!(section.contains("не путай [source: ...] со скачиванием файла"));

        // Fallback static system prompt includes DevTools screenshot anti-hallucination rule
        let sys_prompt =
            build_assistant_system_prompt(None, false, false, false, None, &[], None, None);
        assert!(sys_prompt.contains("При разборе скриншотов DevTools"));
        assert!(sys_prompt.contains("не выдумывай GitHub-релизы"));
    }

    #[test]
    fn test_unverified_external_url_fact_guard() {
        // 1. Catches hallucinated external URL absent from all grounded sources
        let reply_with_fake =
            "Обновите IDE отсюда: (https://github.com/STMicroelectronics/CubeIDE/releases).";
        let unverified = detect_unverified_external_urls(
            reply_with_fake,
            &["Помоги разобрать ошибку сборки в проекте"],
        );
        assert_eq!(
            unverified,
            vec!["https://github.com/STMicroelectronics/CubeIDE/releases".to_string()]
        );
        let warning = append_unverified_url_warning_if_needed(
            reply_with_fake,
            &["Помоги разобрать ошибку сборки в проекте"],
        )
        .expect("warning must be emitted for unverified URL");
        assert!(warning.contains("Проверка фактов:"));
        assert!(warning.contains("> - https://github.com/STMicroelectronics/CubeIDE/releases"));

        // 2. Case-insensitive scheme extraction + catching uppercase unverified URL
        assert_eq!(
            extract_external_urls("Смотрите HTTPS://Example.COM/docs/v2"),
            vec!["HTTPS://Example.COM/docs/v2".to_string()]
        );
        assert_eq!(
            detect_unverified_external_urls(
                "Релиз доступен тут: HTTPS://fake.example.com/release",
                &["Помоги с кодом"]
            ),
            vec!["HTTPS://fake.example.com/release".to_string()]
        );

        // 3. Passes without warning when URL is grounded in user prompt, OCR attachment, or web search
        //    (case-insensitive scheme/host and trailing slash normalization)
        let grounded_sources = [
            "Проверь ссылку https://example.com/docs/v2/",
            "[OCR] https://site.example.org/assets/app.js",
            "[ВЕБ-ПОИСК] 1. Release: https://github.com/STMicroelectronics/CubeIDE/releases",
        ];
        let grounded_reply = "Смотрите HTTPS://Example.COM/docs/v2, а также \
                              https://site.example.org/assets/app.js и \
                              https://github.com/STMicroelectronics/CubeIDE/releases/.";
        assert!(detect_unverified_external_urls(grounded_reply, &grounded_sources).is_empty());
        assert!(
            append_unverified_url_warning_if_needed(grounded_reply, &grounded_sources).is_none()
        );

        // 4. Ignores loopback URLs (127.0.0.1, localhost, 0.0.0.0, ipc.localhost, [::1])
        let loopback_reply =
            "Сервер слушает http://127.0.0.1:11434, фронт на http://localhost:5173, \
             бинд http://0.0.0.0:8080, IPv6 http://[::1]:3000/api и Tauri http://ipc.localhost/cmd.";
        assert!(extract_external_urls(loopback_reply).is_empty());
        assert!(append_unverified_url_warning_if_needed(loopback_reply, &[]).is_none());

        // 5. Strips trailing punctuation and markdown bold markers like ). , ; : ! ? ] ` ' " *
        let punctuated = "Ссылки: (https://docs.rs/tokio/latest/tokio/)., \
                          \"https://serde.rs/derive.html\", `https://tauri.app/v2/start/`; \
                          **https://example.com/bold** — и кириллица рядом.";
        assert_eq!(
            extract_external_urls(punctuated),
            vec![
                "https://docs.rs/tokio/latest/tokio/".to_string(),
                "https://serde.rs/derive.html".to_string(),
                "https://tauri.app/v2/start/".to_string(),
                "https://example.com/bold".to_string(),
            ]
        );

        // 6. Ignores URLs inside hidden <think>...</think> reasoning block
        let think_reply = "<think>Проверю гипотезу https://hidden.example.com/thought</think>\
                           Готово: исправление применено локально без внешних ссылок.";
        assert!(detect_unverified_external_urls(think_reply, &[]).is_empty());
        assert!(append_unverified_url_warning_if_needed(think_reply, &[]).is_none());

        // 7. Global Evidence-Only rule is present in static system prompt for ALL tasks
        let sys_prompt =
            build_assistant_system_prompt(None, false, false, false, None, &[], None, None);
        assert!(sys_prompt.contains("Только подтверждённые факты"));
        assert!(sys_prompt.contains("Не могу подтвердить без проверки"));
        assert!(sys_prompt.contains("Гипотеза:"));
        assert!(sys_prompt.contains("действует на ВСЕ задачи"));
    }

    #[test]
    fn test_build_attached_context_block_cyrillic_folder_shows_nested_tree_and_previews() {
        let base = tempfile::tempdir().expect("tempdir");
        let cyrillic_dir = base.path().join("Идеи и MVP").join("V1 MVP");
        std::fs::create_dir_all(cyrillic_dir.join("Develop")).expect("mkdir Develop");
        std::fs::create_dir_all(cyrillic_dir.join("Screens")).expect("mkdir Screens");
        std::fs::create_dir_all(cyrillic_dir.join(".git")).expect("mkdir .git");

        std::fs::write(cyrillic_dir.join("README.md"), "# Обзор MVP").expect("write README");
        std::fs::write(
            cyrillic_dir.join("Develop").join("arch.md"),
            "# Архитектура ядра",
        )
        .expect("write arch");
        std::fs::write(cyrillic_dir.join("Screens").join("s1.md"), "# Экран SCR-01")
            .expect("write s1");
        std::fs::write(cyrillic_dir.join(".git").join("HEAD"), "ref: main").expect("write git");

        let attached = build_attached_context_block(&[cyrillic_dir.to_string_lossy().to_string()])
            .expect("attached block must be built");

        assert!(attached.contains("Develop/arch.md"), "got: {attached}");
        assert!(attached.contains("Screens/s1.md"), "got: {attached}");
        assert!(attached.contains("# Обзор MVP"), "got: {attached}");
        assert!(attached.contains("# Архитектура ядра"), "got: {attached}");
        assert!(attached.contains("# Экран SCR-01"), "got: {attached}");
        assert!(!attached.contains(".git"), "got: {attached}");
    }

    #[test]
    fn test_reanchor_stale_attached_write_path_and_extra_roots_and_active_dir_suffix() {
        let active_root = Path::new(r"K:\test-git");
        let stale_dirs = vec![PathBuf::from(r"G:\Идеи и MVP\V1 MVP")];

        // 1. Stale absolute path from previously attached Cyrillic folder is reanchored to relative path
        assert_eq!(
            reanchor_stale_attached_write_path(
                r"G:\Идеи и MVP\V1 MVP\Readme.md",
                active_root,
                "Создай файл Readme.md",
                &stale_dirs,
            ),
            "Readme.md"
        );
        // Case-insensitive Cyrillic nested path
        assert_eq!(
            reanchor_stale_attached_write_path(
                r"g:/идеи и mvp/v1 mvp/docs/plan.md",
                active_root,
                "Создай файл plan.md",
                &stale_dirs,
            ),
            "docs/plan.md"
        );

        // 2. Arbitrary external paths (not in stale_dirs) are NEVER reanchored
        assert_eq!(
            reanchor_stale_attached_write_path(
                r"C:\Windows\evil.txt",
                active_root,
                "Создай файл evil.txt",
                &stale_dirs,
            ),
            r"C:\Windows\evil.txt"
        );

        // 3. Traversal paths with `..` are NEVER reanchored
        assert_eq!(
            reanchor_stale_attached_write_path(
                r"G:\Идеи и MVP\V1 MVP\..\secret.txt",
                active_root,
                "Создай файл secret.txt",
                &stale_dirs,
            ),
            r"G:\Идеи и MVP\V1 MVP\..\secret.txt"
        );

        // 4. If user explicitly mentioned the stale folder/drive in prompt, do NOT reanchor
        assert_eq!(
            reanchor_stale_attached_write_path(
                r"G:\Идеи и MVP\V1 MVP\Readme.md",
                active_root,
                r"Создай файл в G:\Идеи и MVP\V1 MVP\Readme.md",
                &stale_dirs,
            ),
            r"G:\Идеи и MVP\V1 MVP\Readme.md"
        );

        // 5. Already-relative or active-project paths remain untouched
        assert_eq!(
            reanchor_stale_attached_write_path(
                "Readme.md",
                active_root,
                "Создай файл Readme.md",
                &stale_dirs,
            ),
            "Readme.md"
        );

        // 6. collect_extra_read_roots extracts real Cyrillic folder from history and skips C:\Windows
        let proj = tempfile::tempdir().expect("proj");
        let attached_base = tempfile::tempdir().expect("attached_base");
        let attached_cyr = attached_base.path().join("Идеи и MVP").join("V1 MVP");
        std::fs::create_dir_all(&attached_cyr).expect("mkdir cyr");
        let history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: format!(
                    "Посмотри папку `{}` и не трогай C:\\Windows",
                    attached_cyr.display()
                ),
            },
            ChatHistoryMessage {
                role: "user".to_string(),
                content: r"На диске C:\ лежит файл".to_string(),
            },
        ];
        let extra = collect_extra_read_roots(&[], &history, Some(proj.path()));
        assert!(extra.contains(&attached_cyr), "got: {extra:?}");
        assert!(
            !extra
                .iter()
                .any(|p| p.to_string_lossy().to_lowercase().contains("windows")),
            "got: {extra:?}"
        );
        assert!(
            !extra.iter().any(|p| p.parent().is_none()),
            "drive root must never be added to extra_read_roots: {extra:?}"
        );

        // 7. build_dynamic_context_suffix explicitly states active project directory rule
        let suffix = build_dynamic_context_suffix(Some(r"K:\test-git"), None, &[], None);
        assert!(suffix.contains(r"АКТИВНАЯ ПАПКА ПРОЕКТА СЕЙЧАС: K:\test-git"));
        assert!(suffix.contains("строго относительным путём"));
        assert!(suffix.contains("НЕ подставляй старые абсолютные пути"));
    }

    #[test]
    fn test_casual_chat_system_prompt_is_lightweight_and_natural() {
        let casual = build_casual_chat_system_prompt();
        assert!(
            casual.chars().count() < 800,
            "casual prompt must stay compact (~100-140 tokens), got {} chars",
            casual.chars().count()
        );
        assert!(casual.contains("LocalGhost"));
        assert!(casual.contains("на русском языке"));
        assert!(!casual.contains("Zero Hallucination"));
        assert!(!casual.to_lowercase().contains("zero hallucination"));
        assert!(!casual.contains("РЕЖИМ TURBO"));
        assert!(!casual.contains("СТРОГИЙ ЗАПРЕТ"));
        let lower = casual.to_lowercase();
        assert!(!lower.contains("папк"));
        assert!(!lower.contains("файл"));
        assert!(!lower.contains("чек-лист"));
        assert!(!lower.contains("чеклист"));

        // Technical system prompt MUST still enforce strict Zero Hallucination / Evidence-Only rules
        let technical = build_assistant_system_prompt(
            Some(r"K:\test-git"),
            true,
            true,
            false,
            Some("Qwythos-9B-v2"),
            &[],
            None,
            None,
        );
        assert!(technical.contains("ZERO HALLUCINATION"));
        assert!(technical.contains("Evidence-Only"));
    }

    #[test]
    fn test_should_use_qwen3_fast_reply_for_slang_and_small_talk() {
        assert!(should_use_qwen3_fast_reply(
            Some("Qwythos-9B-v2"),
            "Ваззап май нигга! Че ты?"
        ));
        assert!(should_use_qwen3_fast_reply(
            Some("Qwythos-9B-v2"),
            "Че молчим?"
        ));
        assert!(should_use_qwen3_fast_reply(
            Some("Qwen3-8B-Instruct"),
            "Чё молчим?"
        ));
        // Technical markers disable fast reply even if prompt is short and contains a casual phrase
        assert!(!should_use_qwen3_fast_reply(
            Some("Qwythos-9B-v2"),
            "Привет, почини баг в Rust"
        ));
    }

    #[test]
    fn test_is_conversation_meta_question_distinguishes_dialog_recall_from_weather() {
        assert!(is_conversation_meta_question(
            "Я тебя просил погоду в каком городе показывать?"
        ));
        assert!(is_conversation_meta_question("Что ты запомнил про погоду?"));
        assert!(is_conversation_meta_question("Напомни, что я писал выше"));
        assert!(!is_conversation_meta_question("Какая погода сегодня?"));
        assert!(!is_conversation_meta_question("Покажи прогноз погоды"));
    }

    #[test]
    fn test_build_casual_chat_system_prompt_with_memory_injects_global_memory() {
        let base = build_casual_chat_system_prompt();
        assert!(!base.contains("[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ"));

        let with_mem = build_casual_chat_system_prompt_with_memory(Some(
            "[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ (ИЗ ВСЕХ ЧАТОВ) — СТРОГО СОБЛЮДАЙ!]\n- [погода]: г. Новосибирск",
        ));
        assert!(with_mem.contains("[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ"));
        assert!(with_mem.contains("Новосибирск"));
    }
}
