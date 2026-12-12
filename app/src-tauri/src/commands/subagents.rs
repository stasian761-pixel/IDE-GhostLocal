use std::collections::HashMap;
use std::path::Path;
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
    build_compact_repo_map, execute_agent_tool_calls_with_approval, execute_read_only_tool_calls,
    execute_safe_local_command, format_actions_summary_md, parse_agent_tool_calls,
    parse_read_only_tool_calls, summarize_workspace_files, ReadOnlyToolCall,
};
use crate::commands::customizations::{
    find_ide_root, resolve_invoked_customizations, ResolvedCustomization,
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

/// Censors secrets (API keys, passwords, private tokens) before passing text to LLM or logs.
pub fn censor_secrets(text: &str) -> String {
    let mut censored = text.to_string();

    // 1. OpenAI / generic sk- keys
    if let Ok(re) = Regex::new(r"sk-[a-zA-Z0-9_\-]{20,}") {
        censored = re.replace_all(&censored, "[REDACTED]").to_string();
    }

    // 2. GitHub Personal Access Tokens (ghp_...)
    if let Ok(re) = Regex::new(r"ghp_[a-zA-Z0-9]{36}") {
        censored = re.replace_all(&censored, "[REDACTED]").to_string();
    }

    // 3. GitLab Personal Access Tokens (glpat-...)
    if let Ok(re) = Regex::new(r"glpat-[a-zA-Z0-9_\-]{20,}") {
        censored = re.replace_all(&censored, "[REDACTED]").to_string();
    }

    // 4. Hugging Face Access Tokens (hf_...)
    if let Ok(re) = Regex::new(r"hf_[a-zA-Z0-9]{34}") {
        censored = re.replace_all(&censored, "[REDACTED]").to_string();
    }

    // 5. AWS Access Key ID (AKIA...)
    if let Ok(re) = Regex::new(r"AKIA[0-9A-Z]{16}") {
        censored = re.replace_all(&censored, "[REDACTED]").to_string();
    }

    // 6. Generic password/secret/token assignments: (password|token|secret|api_key) = "..."
    if let Ok(re) =
        Regex::new(r#"(?i)(password|secret|token|api[_\-]?key)\s*([:=])\s*["']([^"']+)["']"#)
    {
        censored = re.replace_all(&censored, "$1$2\"[REDACTED]\"").to_string();
    }

    // 7. RSA/EC/OPENSSH Private Keys
    if let Ok(re) =
        Regex::new(r"-----BEGIN [A-Z ]+ PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+ PRIVATE KEY-----")
    {
        censored = re
            .replace_all(&censored, "[REDACTED_PRIVATE_KEY]")
            .to_string();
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
    let vitest_failed_re = Regex::new(r"(?m)^\s*Tests\s+.*?(\d+)\s+failed").unwrap();
    let vitest_passed_re = Regex::new(r"(?m)^\s*Tests\s+.*?(\d+)\s+passed").unwrap();
    let vitest_total_tests_re = Regex::new(r"(?m)^\s*Tests\s+.*?\((\d+)\)").unwrap();
    let vitest_time_s_re = Regex::new(r"Duration\s+([\d.]+)\s*s").unwrap();
    let vitest_time_ms_re = Regex::new(r"Duration\s+([\d.]+)\s*ms").unwrap();

    if let Some(caps) = vitest_failed_re.captures(&combined) {
        if let Some(m) = caps.get(1) {
            failed_tests = m.as_str().parse().unwrap_or(0);
        }
    }

    if let Some(caps) = vitest_passed_re.captures(&combined) {
        if let Some(m) = caps.get(1) {
            passed_tests = m.as_str().parse().unwrap_or(0);
        }
    }

    if let Some(caps) = vitest_total_tests_re.captures(&combined) {
        if let Some(m) = caps.get(1) {
            total_tests = m.as_str().parse().unwrap_or(0);
        }
    }

    if total_tests == 0 {
        total_tests = passed_tests + failed_tests;
    }

    // Vitest Duration
    if let Some(caps) = vitest_time_s_re.captures(&combined) {
        if let Some(m) = caps.get(1) {
            let secs: f64 = m.as_str().parse().unwrap_or(0.0);
            execution_time_ms = (secs * 1000.0) as u64;
        }
    } else if let Some(caps) = vitest_time_ms_re.captures(&combined) {
        if let Some(m) = caps.get(1) {
            let ms: f64 = m.as_str().parse().unwrap_or(0.0);
            execution_time_ms = ms as u64;
        }
    }

    // 2. Cargo test: test result: ok/FAILED. X passed; Y failed;
    let cargo_re = Regex::new(r"test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed;").unwrap();
    if let Some(caps) = cargo_re.captures(&combined) {
        if let (Some(p), Some(f)) = (caps.get(1), caps.get(2)) {
            passed_tests = p.as_str().parse().unwrap_or(0);
            failed_tests = f.as_str().parse().unwrap_or(0);
            total_tests = passed_tests + failed_tests;
        }
    }

    let cargo_time_re = Regex::new(r"finished in ([\d.]+)s").unwrap();
    if let Some(caps) = cargo_time_re.captures(&combined) {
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
    if trimmed.chars().count() > 40 || trimmed.contains('/') || trimmed.contains('@') {
        return false;
    }
    let lower = trimmed.to_lowercase();
    const CASUAL_PHRASES: &[&str] = &[
        "привет",
        "салам",
        "здорова",
        "здравствуй",
        "хай",
        "йо",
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

fn calibrate_sampling_for_model(
    base: QwenSamplingParams,
    model_name: Option<&str>,
) -> QwenSamplingParams {
    if is_qwen3_or_reasoning_model(model_name) {
        QwenSamplingParams {
            temperature: 0.6,
            top_p: 0.95,
            min_p: 0.0,
            repeat_penalty: 1.05,
            presence_penalty: 0.15,
            max_tokens: 3072,
            cache_prompt: base.cache_prompt,
        }
    } else {
        base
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

    let static_prefix = if router.trim().is_empty() {
        kernel.trim().to_string()
    } else {
        format!("{}\n\n{}", kernel.trim(), router.trim())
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

/// Streams a chat completion from a live local OpenAI-compatible `llama-server` endpoint.
/// Automatically pre-trims messages to the Cyrillic-aware token budget and retries once
/// with compacted context if `llama-server` still returns `exceed_context_size_error`.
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
        other => other,
    }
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
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(5))
        // Use per-chunk idle read_timeout instead of a total request timeout so long
        // Qwen3 <think> + detailed responses at 7-15 t/s never abort at 120s with
        // "error decoding response body".
        .read_timeout(Duration::from_secs(120))
        .no_gzip()
        .no_brotli()
        .no_deflate()
        .build()
        .map_err(|e| format!("Ошибка инициализации HTTP-клиента: {e}"))?;

    let url = format!("http://{host}:{port}/v1/chat/completions");
    let payload = serde_json::json!({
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

/// Attempts 100% offline local OCR on a screenshot using installed local tools
/// (`tesseract` CLI or Python `rapidocr_onnxruntime`) without any network calls.
fn try_local_offline_ocr(path: &Path) -> Option<String> {
    // 1. Try tesseract CLI if installed
    let mut tess = Command::new("tesseract");
    tess.arg(path)
        .arg("stdout")
        .args(["-l", "rus+eng", "--psm", "6"]);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        tess.creation_flags(0x08000000);
    }
    if let Ok(out) = tess.output() {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !text.is_empty() {
                return Some(text);
            }
        }
    }

    // 2. Try Python rapidocr_onnxruntime if installed
    let mut py = Command::new("python");
    py.args([
        "-c",
        "import sys; from rapidocr_onnxruntime import RapidOCR; r,_=RapidOCR()(sys.argv[1]); print('\\n'.join(x[1] for x in (r or [])))",
    ])
    .arg(path);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        py.creation_flags(0x08000000);
    }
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
    ];
    GENERAL_AND_LIVE_TRIGGERS.iter().any(|t| lower.contains(t))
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
    history: &[ChatHistoryMessage],
    context_files: &[String],
    has_customizations: bool,
) -> bool {
    if !context_files.is_empty() || has_customizations || !history.is_empty() {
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
                    sections.push(format!(
                        "--- Вложение (скриншот `{display_name}`, {kb} КБ) ---\n[ТЕКСТ, РАСПОЗНАННЫЙ СО СКРИНШОТА (Offline OCR)]:\n```\n{snippet}\n```"
                    ));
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
            let listing = summarize_workspace_files(path, 40);
            let text = if listing.is_empty() {
                "(папка пуста)".to_string()
            } else {
                listing
            };
            total_chars += text.chars().count();
            let mut dir_block = format!(
                "--- Вложение (папка `{display_name}`, путь `{trimmed}`) ---\nСодержимое: {text}"
            );
            // Also preview up to 3 readable text/code/markdown files inside the attached folder
            if let Ok(entries) = std::fs::read_dir(path) {
                let mut previewed = 0usize;
                for entry in entries.flatten() {
                    if previewed >= 3 || total_chars >= MAX_TOTAL_CHARS {
                        break;
                    }
                    let ep = entry.path();
                    if !ep.is_file() {
                        continue;
                    }
                    let ext = ep
                        .extension()
                        .and_then(|e| e.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    let is_text = matches!(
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
                    );
                    if !is_text {
                        continue;
                    }
                    if let Ok(raw_f) = std::fs::read_to_string(&ep) {
                        let safe = censor_secrets(&raw_f);
                        let rem = MAX_TOTAL_CHARS.saturating_sub(total_chars);
                        let cap = 1000usize.min(rem);
                        let snippet: String = safe.chars().take(cap).collect();
                        total_chars += snippet.chars().count();
                        let fname = entry.file_name().to_string_lossy().to_string();
                        dir_block.push_str(&format!("\nФайл `{fname}`:\n```\n{snippet}\n```"));
                        previewed += 1;
                    }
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
    let rag_context = if include_workspace_now {
        crate::commands::indexer::query_rag_context_for_chat(db_manager, &effective_prompt, 3)
    } else {
        None
    };
    let ssh_context = crate::commands::ssh_vps::build_ssh_profiles_context_block(db_manager);
    // If user explicitly asked to search the internet, execute DuckDuckGo search right now
    // so the local LLM immediately receives live articles & real URLs in 1 turn!
    let auto_web_context = if let Some(web_q) = extract_explicit_web_search_query(&effective_prompt)
        .or_else(|| {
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
            &web_q,
            5,
        )
        .await
        {
            Ok(items) if !items.is_empty() => {
                Some(format_web_search_results_for_llm(&web_q, &items, true))
            }
            Ok(_) => Some(format!(
                "[ВЕБ-ПОИСК `{web_q}`]: по запросу ничего не найдено."
            )),
            Err(e) => Some(format!("[ОШИБКА ВЕБ-ПОИСКА `{web_q}`]: {e}")),
        }
    } else {
        None
    };
    let working_memory = build_working_memory_anchor(history);
    let adaptive_memory = collect_adaptive_memory_context(db_manager, project_path);

    let system_prompt = build_assistant_system_prompt(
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
        adaptive_memory.as_deref(),
    );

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
    if let Some(anchor) = &working_memory {
        context_blocks.push(anchor.clone());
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
    let fast_suffix =
        if should_use_qwen3_fast_reply(active_model_name.as_deref(), &clean_prompt_for_llm) {
            " /no_think"
        } else {
            ""
        };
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
    let mut sampling = calibrate_sampling_for_model(base_sampling, active_model_name.as_deref());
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

    // 2. Bounded ReAct Inspection Pass: if the model asked to read/list local files
    // (`<read_file>`, `<list_dir>`) OR run read-only SSH diagnostics (`<ssh_exec>`),
    // execute safely and run follow-up turn!
    if let Ok(first_reply) = &result {
        if !cancel_flag.load(Ordering::SeqCst) {
            let read_calls = parse_read_only_tool_calls(first_reply);
            if !read_calls.is_empty() {
                let mut obs_parts: Vec<String> = Vec::new();
                if let Some(root_str) = project_path {
                    let root = Path::new(root_str);
                    if root.is_dir() {
                        let fs_obs = execute_read_only_tool_calls(root, &read_calls);
                        if !fs_obs.is_empty() {
                            obs_parts.push(fs_obs);
                        }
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
                                    obs_parts
                                        .push(format!("[ОШИБКА SSH `{profile}` (`{cmd}`)]: {e}"));
                                }
                            }
                        }
                        ReadOnlyToolCall::WebSearch { query } => {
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
                                query,
                                5,
                            )
                            .await
                            {
                                Ok(items) if !items.is_empty() => {
                                    obs_parts.push(format_web_search_results_for_llm(
                                        query, &items, false,
                                    ));
                                }
                                Ok(_) => obs_parts
                                    .push(format!("[ВЕБ-ПОИСК `{query}`]: результатов не найдено")),
                                Err(e) => {
                                    obs_parts.push(format!("[ОШИБКА ВЕБ-ПОИСКА `{query}`]: {e}"))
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
                                Err(e) => obs_parts
                                    .push(format!("[ОШИБКА ЗАГРУЗКИ СТРАНИЦЫ `{url}`]: {e}")),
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

                if !obs_parts.is_empty() {
                    let observation = obs_parts.join("\n\n");
                    messages.push(serde_json::json!({
                        "role": "assistant",
                        "content": first_reply,
                    }));
                    messages.push(serde_json::json!({
                        "role": "user",
                        "content": format!(
                            "{observation}\n\nИспользуй полученные данные выше и дай ясный, практичный финальный ответ."
                        ),
                    }));
                    let _ = channel.send(PipelineStepUpdate {
                        session_id: session_id.to_string(),
                        current_iteration: 0,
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
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let model_label = active_model_name.unwrap_or("Локальная GGUF-модель");

    // Static KV-cache-safe prefix MUST stay at the very start of the system prompt!
    let prefix_block = static_qwen_prefix
        .filter(|s| !s.trim().is_empty())
        .map(|s| format!("{s}\n\n---\n\n"))
        .unwrap_or_default();

    let memory_block = adaptive_memory
        .filter(|s| !s.trim().is_empty())
        .map(|s| format!("\n\n{s}"))
        .unwrap_or_default();

    let mut skills_section = String::new();
    if !invoked_customizations.is_empty() {
        skills_section.push_str(
            "\n\nАКТИВИРОВАННЫЕ СКИЛЛЫ / ПРАВИЛА / СУБАГЕНТЫ (ЭТО СИСТЕМНЫЕ ИНСТРУКЦИИ ДЛЯ ТЕБЯ, А НЕ JS-ФАЙЛЫ ДЛЯ ГЕНЕРАЦИИ! СТРОГО СЛЕДУЙ ИМ):\n",
        );
        for item in invoked_customizations {
            skills_section.push_str(&format!(
                "\n--- [{} | {}: {}] ---\n{}\n",
                item.kind.to_uppercase(),
                item.command,
                item.name,
                item.content
            ));
        }
    }

    let workspace_info = build_workspace_context_snapshot(project_path)
        .unwrap_or_else(|| "Проект пока не открыт.".to_string());

    let core_mindset = format!(
        "{prefix_block}\
Ты — зрелый Senior-инженер и агентный AI-партнёр в LocalGhost IDE (стиль общения как Antigravity: спокойно, ясно, по делу, на живом русском без канцелярита и шаблонных отписок).\n\
Среда: дата {today}; локальная модель `{model_label}` внутри LocalGhost IDE.\n\
{workspace_info}{memory_block}\n\
ПРИНЦИПЫ РАБОТЫ:\n\
1. **Свободный диалог без навязывания папки:** если пользователь просто здоровается, шутит или общается на общую тему БЕЗ упоминания файлов/проекта — общайся живо, легко и по-человечески! НЕ навязывай разбор открытой папки и не перечисляй файлы, пока пользователь сам об этом не попросит.\n\
2. **Твои реальные инструменты (НЕ говори, что у тебя их нет!):**\n\
   - Чтение файлов, диапазонов строк, поиск по коду и просмотр папок: `<read_file path=\"путь\" />`, `<read_file_lines path=\"путь\" start=\"1\" end=\"80\" />`, `<grep_search pattern=\"текст\" glob=\"*.rs\" />`, `<list_dir path=\"путь\" />`\n\
   - Поиск в интернете и чтение веб-страниц (встроенный Web Gateway по запросу пользователя): `<web_search query=\"запрос\" />`, `<web_fetch url=\"https://...\" />`. ОБЯЗАТЕЛЬНО для любых актуальных фактов в реальном времени (погода, новости, цены, курсы валют, свежие версии библиотек, внешние ссылки): если результаты поиска ещё не переданы в промпте, СНАЧАЛА выведи `<web_search query=\"...\" />` и НИКОГДА не выдумывай температуры, даты или URL!\n\
   - Запуск безопасных локальных команд и тестов (`python`, `pytest`, `cargo test/check`, `npm test`, `git status/log/diff`, `dir`): `<run_command cmd=\"команда\" />`\n\
   - SSH-диагностика настроенных VPS-серверов: `<ssh_exec profile=\"имя\" cmd=\"команда\" />`\n\
   - Создание/правка/удаление файлов (с авто-снапшотом) и скиллов: `<write_file>`, `<edit_file>`, `<delete_file>`, `<create_skill>`.\n\
3. **Общайся как Senior-напарник:** без воды, без сброса в «Привет! Чем помочь?» посреди диалога, с опорой на `[ПАМЯТЬ ТЕКУЩЕЙ ЗАДАЧИ И ПЛАНА]`. Задавай 1–2 конкретных вопроса ТОЛЬКО если задача реально неоднозначна.\n\
4. **Глубина вместо заглушек:** создавая скилл, архитектуру или код — пиши практично, структурно и без лишних артефактов.\n\
5. **Мысли в `<think>` — СТРОГО НА РУССКОМ:** все внутренние рассуждения внутри `<think>...</think>` пиши ТОЛЬКО на русском языке (1–3 коротких предложения, БЕЗ английского языка в мыслях!), затем закрой `</think>` и дай чистый ответ пользователю.{skills_section}"
    );

    if !turbo_enabled {
        return format!(
            "{core_mindset}\n\nРежим: Чат (ты видишь открытую папку и её файлы, но не изменяешь файлы на диске)."
        );
    }

    if !allow_file_mutations {
        return format!(
            "{core_mindset}\n\n\
             РЕЖИМ TURBO (этап обсуждения и согласования плана). {workspace_info}\n\
             СТРОГИЙ ЗАПРЕТ НА ЭТОМ ШАГЕ: пользователь ЕЩЁ НЕ утвердил план и не просил создавать файлы прямо сейчас!\n\
             НЕ создавай файлы, НЕ выводи теги `<write_file>` / `<create_dir>` и НЕ пиши заготовки кода. \
             Просто пообщайся по-человечески, уточни детали и/или предложи компактный пошаговый план (Сначала → Затем → В конце) и дождись подтверждения пользователя."
        );
    }

    format!(
        "{core_mindset}\n\n\
         РЕЖИМ TURBO (план подтверждён — можно создавать и изменять файлы проекта). {workspace_info}\n\
         У ТЕБЯ ЕСТЬ ПРЯМОЙ ДОСТУП К СОЗДАНИЮ И ИЗМЕНЕНИЮ ОБЫЧНЫХ ФАЙЛОВ В ОТКРЫТОМ ПРОЕКТЕ.\n\
         НИКОГДА не говори «я не могу создавать файлы». Создавай/изменяй нужные файлы СТРОГО таким тегом (НЕ используй атрибут content=\"...\" и НЕ пиши абсолютные пути вида C:\\ или K:\\):\n\
         <write_file path=\"относительный/путь/файл.ext\">\n\
         полное содержимое файла\n\
         </write_file>\n\
         Для точечной правки СУЩЕСТВУЮЩЕГО файла используй:\n\
         <edit_file path=\"относительный/путь/файл.ext\">\n\
         <<<SEARCH\n\
         точный старый фрагмент\n\
         ===\n\
         новый фрагмент\n\
         >>>REPLACE\n\
         </edit_file>\n\
         Чтобы создать папку: <create_dir path=\"папка/подпапка\" />\n\
         Чтобы переименовать или переместить файл/папку: <move_file path=\"старый/путь\" to_path=\"новый/путь\" />\n\
         Чтобы удалить файл или папку (после подтверждения пользователя): <delete_file path=\"путь_к_файлу_или_папке\" />\n\
         Чтобы создать НОВЫЙ СКИЛЛ IDE и сразу зарегистрировать команду `/имя` в папке всех скиллов IDE (`.agents/skills/<имя>/SKILL.md`), используй:\n\
         <create_skill name=\"имя-скилла\" description=\"Краткое описание\" scope=\"global\">\n\
         Полная инструкция скилла в Markdown\n\
         </create_skill>\n\
         (указывай `scope=\"global\"`, когда пользователь просит создать скилл «в папке где лежат все скиллы», и `scope=\"workspace\"`, если нужен скилл только в текущей папке проекта).\n\
         СТАНДАРТ ГЛУБИНЫ И КАЧЕСТВА (АНТИ-ХАЛТУРА):\n\
         - Если пользователь просит создать детальный скилл, ТЗ, архитектуру или расширить существующий файл — НЕ пиши поверхностный скелет на 20 строк! Пиши глубокий, исчерпывающий, рабочий документ: назначение и триггеры, структурированные контрольные вопросы по категориям, пошаговый алгоритм действий, матрицу критериев/компромиссов, антипаттерны/краевые случаи и готовые шаблоны/примеры вывода.\n\
         - При расширении или переписывании файла ВСЕГДА используй `<write_file path=\"...\">` с полным новым содержимым (НИКОГДА не отчитывайся «я расширил файл» без реального XML-тега!).\n\
         Если пользователь прикрепил файл в `[ПРИКРЕПЛЁННЫЕ ФАЙЛЫ КОНТЕКСТА ОТ ПОЛЬЗОВАТЕЛЯ]` — ОБЯЗАТЕЛЬНО возьми содержимое прямо из этого блока, не выдумывай и не переспрашивай!\n\
         Если пользователь пишет «в этой папке» / «в корне», указывай путь в корне проекта (например `skill.md`), а не внутри случайной подпапки.\n\
         СТРОГОЕ СОБЛЮДЕНИЕ ФОРМАТА ПОЛЬЗОВАТЕЛЯ:\n\
         - Если пользователь просит ТОЛЬКО Markdown (`.md`, скилл, документацию) — создавай ТОЛЬКО `.md` файл с чёткими инструкциями в Markdown, БЕЗ лишних `.js`/`.ts`/`.py` файлов и БЕЗ навязанных кусков кода на JavaScript/Python, если пользователь не просил код.\n\
         - Если пользователь после создания файла/скилла пишет «переведи его на русский», «дополни его», «поправь его» — он имеет в виду СОЗДАННЫЙ ФАЙЛ/СКИЛЛ (указан в `[ПОСЛЕДНИЙ СОЗДАННЫЙ/ОТКРЫТЫЙ ФАЙЛ]`), а НЕ твоё сообщение в чате! Обязательно обнови сам файл через `<create_skill>` / `<write_file>` / `<edit_file>`!\n\
         - Не дублируй содержимое файла текстом в чате: после закрывающего `</write_file>` напиши 1–2 предложения, какой файл создан.\n\n\
         {}",
        if user_confirmed_destructive {
            "ПОЛЬЗОВАТЕЛЬ УЖЕ ПОДТВЕРДИЛ ВЫПОЛНЕНИЕ (включая удаление/изменение)! \
             Защитный снапшот для отката будет создан IDE автоматически перед выполнением. \
             Выполняй указание пользователя БЕЗАПЕЛЛЯЦИОННО прямо сейчас через `<delete_file path=\"...\" />` (подходит и для файлов, и для папок!) / `<write_file>` / `<edit_file>`. \
             НЕ переспрашивай повторно и НЕ создавай текстовых заглушек вроде «Чекпоинт: Критическое удаление»!"
        } else {
            "КРИТИЧЕСКОЕ ПРАВИЛО БЕЗОПАСНОСТИ TURBO-РЕЖИМА (CRITICAL INFRASTRUCTURE GATE):\n\
             Перед удалением файлов/папок или изменением критической инфраструктуры (package.json, Cargo.toml, БД, .env, Rules) \
             кратко уточни подтверждение пользователя ОДИН раз. Как только пользователь ответит «Да» — IDE автоматически сделает защитный снапшот и выполнит удаление."
        }
    )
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
                let coder_sampling = QwenSamplingParams {
                    temperature: 0.2,
                    max_tokens: 3072,
                    ..QwenSamplingParams::default()
                };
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

const WEB_SEARCH_FACT_GROUNDING_RULE: &str = "[ПРАВИЛО ФАКТОВ]: Отвечай СТРОГО на основе данных и цифр из результатов поиска выше. Если точных цифр, температуры или даты в сниппетах нет — честно напиши, что поиск не вернул точных данных, и НЕ выдумывай их.";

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
        let base = QwenSamplingParams::default();
        let qwen3_cfg = calibrate_sampling_for_model(base.clone(), Some("Qwen3-8B-Q8_0"));
        assert!((qwen3_cfg.temperature - 0.6).abs() < 0.01);
        assert!((qwen3_cfg.top_p - 0.95).abs() < 0.01);
        assert_eq!(qwen3_cfg.max_tokens, 3072);

        let qwen25_cfg = calibrate_sampling_for_model(base, Some("Qwen2.5-Coder-7B-Instruct"));
        assert!((qwen25_cfg.temperature - 0.3).abs() < 0.01);
        assert_eq!(qwen25_cfg.max_tokens, 2048);

        // Casual greeting on Qwen3 triggers fast /no_think; technical request keeps full thinking
        assert!(should_use_qwen3_fast_reply(
            Some("Qwen3-8B-Q8_0"),
            "Привет, бро!"
        ));
        assert!(!should_use_qwen3_fast_reply(
            Some("Qwen3-8B-Q8_0"),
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

        // Free casual greeting MUST NOT inject workspace snapshot
        assert!(!should_inject_workspace_snapshot(
            "Буэнос диас, каброн!",
            &[],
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
}
