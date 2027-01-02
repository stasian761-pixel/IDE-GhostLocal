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
    build_compact_repo_map, execute_agent_tool_calls_with_prompt_approval,
    execute_read_only_tool_calls_with_roots, execute_safe_local_command, format_actions_summary_md,
    format_read_only_tool_status, has_visible_reply_text,
    is_explicit_single_noncritical_file_delete, is_safe_external_read_dir, parse_agent_tool_calls,
    parse_read_only_tool_calls, parse_remember_tool_calls, resolve_safe_workspace_path,
    summarize_directory_tree, summarize_workspace_files, AgentToolCall, ReadOnlyToolCall,
};
use crate::commands::agent_workflows::{
    analyze_competence_and_skill_gaps, audit_generated_code_in_reply_with_options,
    build_deep_discovery_directive, build_expert_decision_directive, build_self_review_fix_prompt,
    build_workflow_directive_block_with_mutations, classify_engineering_workflow,
    has_flexible_complex_creation_intent, has_prior_discovery_round,
    is_user_unsure_or_delegating_decision, sanitize_assistant_reply_for_fix_turn,
    should_trigger_deep_discovery, EngineeringWorkflowMode,
};
use crate::commands::customizations::{
    find_ide_root, resolve_invoked_customizations, ResolvedCustomization,
};
use crate::commands::user_memory::{
    detect_positive_feedback, enrich_web_query_with_memories_and_history,
    extract_anti_pattern_section, extract_city_from_text, extract_memory_instruction_with_history,
    format_global_memory_block, format_ru_date_anchor, ingest_external_critic_report,
    is_low_quality_autonomous_memory, is_pure_memory_configuration_turn,
    persist_research_conclusion_if_requested, retrieve_relevant_global_memories,
    retrieve_relevant_global_memories_with_history, save_positive_experience,
    save_user_memory_entry, word_stem, ExternalCriticReport, SaveUserMemoryInput,
    UserBehavioralMemoryDto,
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

/// Resolves the default headless test command for a project directory (`Cargo.toml` -> `cargo test`,
/// `package.json` -> `npm test -- --run`). Returns an error if no recognized test runner exists.
pub fn resolve_default_test_command(project_root: &Path) -> Result<&'static str, String> {
    if project_root.join("Cargo.toml").is_file() {
        Ok("cargo test")
    } else if project_root.join("package.json").is_file() {
        Ok("npm test -- --run")
    } else {
        Err(
            "Не найден test runner: в корне проекта отсутствуют Cargo.toml и package.json"
                .to_string(),
        )
    }
}

fn make_unverified_test_report(reason: &str, elapsed_ms: u64) -> TestExecutionReport {
    TestExecutionReport {
        total_tests: 0,
        passed_tests: 0,
        failed_tests: 1,
        execution_time_ms: elapsed_ms,
        raw_stdout: String::new(),
        raw_stderr: reason.to_string(),
        error_stack_summary: Some(reason.to_string()),
    }
}

fn build_headless_test_command(project_path: &str, cmd_str: &str) -> tokio::process::Command {
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut cmd = tokio::process::Command::new("cmd.exe");
        cmd.args(["/C", cmd_str]);
        cmd.creation_flags(0x08000000);
        cmd
    };

    #[cfg(not(target_os = "windows"))]
    let mut command = {
        let mut cmd = tokio::process::Command::new("sh");
        cmd.args(["-c", cmd_str]);
        cmd
    };

    command
        .current_dir(project_path)
        .kill_on_drop(true)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    command
}

fn finalize_headless_test_report(
    output: &std::process::Output,
    cmd_str: &str,
    elapsed_ms: u64,
) -> TestExecutionReport {
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    let mut report = parse_test_output(&stdout, &stderr);
    if report.execution_time_ms == 0 {
        report.execution_time_ms = elapsed_ms;
    }
    if !output.status.success() && report.failed_tests == 0 {
        report.failed_tests = 1;
        report.total_tests = report.total_tests.max(1);
        if report.error_stack_summary.is_none() {
            let combined = format!("{stderr}\n{stdout}");
            let snippet: String = combined.trim().chars().take(1200).collect();
            report.error_stack_summary = Some(if snippet.is_empty() {
                format!(
                    "Команда тестов `{cmd_str}` завершилась с кодом {:?}",
                    output.status.code()
                )
            } else {
                snippet
            });
        }
    }
    report
}

/// Executes headless tests asynchronously with a strict 15-second timeout and `kill_on_drop(true)`
/// so Tokio runtime threads are never blocked and timed-out processes leave no zombies.
pub async fn run_headless_tests_impl(
    project_path: &str,
    test_command: Option<&str>,
) -> Result<TestExecutionReport, String> {
    let start_time = Instant::now();
    let root = Path::new(project_path);
    if !root.is_dir() {
        return Err(format!("Путь проекта не существует: {project_path}"));
    }
    let cmd_str = match test_command.map(str::trim).filter(|s| !s.is_empty()) {
        Some(custom) => custom,
        None => resolve_default_test_command(root)?,
    };
    let mut command = build_headless_test_command(project_path, cmd_str);
    let output = tokio::time::timeout(Duration::from_secs(15), command.output())
        .await
        .map_err(|_| format!("Таймаут выполнения тестов (15с) для команды `{cmd_str}`"))?
        .map_err(|e| format!("Не удалось запустить процесс тестов: {e}"))?;

    Ok(finalize_headless_test_report(
        &output,
        cmd_str,
        start_time.elapsed().as_millis() as u64,
    ))
}

/// Evaluates real headless tests for `AgentChatMode::Pipeline` with zero fake `4/4 passed` reports.
/// Returns `passed_tests: 0, failed_tests: 1` when no project path or test runner is available,
/// or when zero tests were discovered/executed.
pub async fn evaluate_pipeline_test_report(project_path: Option<&str>) -> TestExecutionReport {
    let start_time = Instant::now();
    let Some(path) = project_path.map(str::trim).filter(|s| !s.is_empty()) else {
        return make_unverified_test_report(
            "Проект не открыт — автоматический прогон тестов невозможен. Требуется ручная проверка.",
            start_time.elapsed().as_millis() as u64,
        );
    };
    if !Path::new(path).is_dir() {
        return make_unverified_test_report(
            &format!("Папка проекта не найдена: `{path}` — тесты не выполнены."),
            start_time.elapsed().as_millis() as u64,
        );
    }
    match run_headless_tests_impl(path, None).await {
        Ok(mut report) => {
            if report.total_tests == 0 && report.failed_tests == 0 {
                report.failed_tests = 1;
                report.error_stack_summary = Some(
                    "Тесты не найдены или не выполнились (0/0) — требуется проверка.".to_string(),
                );
            }
            report
        }
        Err(err) => make_unverified_test_report(&err, start_time.elapsed().as_millis() as u64),
    }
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

    run_headless_tests_impl(&project_path, test_command.as_deref()).await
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

const ARCHITECT_BLUEPRINT_PREFIX: &str = "[ЧЕРТЁЖ АРХИТЕКТОРА]";

const REACT_FOLLOWUP_MARKERS: &[&str] = &[
    "Используй полученные данные выше.",
    "Это был последний шаг чтения.",
    "Инструменты чтения завершены.",
    "[РЕЗУЛЬТАТ ",
    "[РЕЗУЛЬТАТЫ ВЕБ-ПОИСКА",
    "[СОДЕРЖИМОЕ ФАЙЛА",
    "[СПИСОК ФАЙЛОВ",
    "[СОВПАДЕНИЯ ПОИСКА",
    "[СОДЕРЖИМОЕ ВЕБ-СТРАНИЦЫ",
];

const REACT_TOOL_TAG_MARKERS: &[&str] = &[
    "<read_file",
    "<list_dir",
    "<grep_search",
    "<web_search",
    "<web_fetch",
    "<ssh_exec",
    "<run_command",
];

fn message_role(msg: &serde_json::Value) -> &str {
    msg.get("role").and_then(|v| v.as_str()).unwrap_or("")
}

fn message_content(msg: &serde_json::Value) -> &str {
    msg.get("content").and_then(|v| v.as_str()).unwrap_or("")
}

fn is_blueprint_message(msg: &serde_json::Value) -> bool {
    message_content(msg).contains(ARCHITECT_BLUEPRINT_PREFIX)
}

fn is_react_or_writer_followup(msg: &serde_json::Value) -> bool {
    if message_role(msg) != "user" {
        return false;
    }
    let content = message_content(msg);
    content.starts_with("ШАГ 2 (")
        || REACT_FOLLOWUP_MARKERS
            .iter()
            .any(|marker| content.contains(marker))
}

fn is_react_tool_assistant_message(msg: &serde_json::Value) -> bool {
    if message_role(msg) != "assistant" {
        return false;
    }
    let content = message_content(msg);
    REACT_TOOL_TAG_MARKERS
        .iter()
        .any(|marker| content.contains(marker))
}

/// Walks backwards across consecutive ReAct tool-call / observation turns to locate `user_0`
/// (the original user prompt that initiated the current turn).
fn find_user_zero_before_react(messages: &[serde_json::Value]) -> Option<usize> {
    let last = messages.len().checked_sub(1)?;
    if last <= 1 {
        return None;
    }
    let mut cur = last;
    let mut stepped = false;
    while cur > 1 {
        let is_step = is_react_or_writer_followup(&messages[cur])
            || is_react_tool_assistant_message(&messages[cur - 1]);
        if !is_step {
            break;
        }
        stepped = true;
        let prev_user = (1..cur)
            .rev()
            .find(|&i| message_role(&messages[i]) == "user");
        match prev_user {
            Some(idx) => cur = idx,
            None => break,
        }
    }
    if stepped && cur > 0 && cur < last && message_role(&messages[cur]) == "user" {
        Some(cur)
    } else {
        None
    }
}

/// Returns sorted, deduplicated indices that MUST never be dropped during trimming or compaction:
/// `messages[0]` (system), `user_0` (first active user turn before blueprint/ReAct),
/// `[ЧЕРТЁЖ АРХИТЕКТОРА]` (if present), and the last message.
fn find_protected_anchor_indices(messages: &[serde_json::Value]) -> Vec<usize> {
    if messages.is_empty() {
        return Vec::new();
    }
    let last = messages.len() - 1;
    let mut anchors = vec![0];

    if let Some(bp_idx) = messages.iter().rposition(is_blueprint_message) {
        if bp_idx > 0 {
            if let Some(user_zero) = (1..bp_idx)
                .rev()
                .find(|&i| message_role(&messages[i]) == "user")
            {
                anchors.push(user_zero);
            }
            anchors.push(bp_idx);
        }
    } else if let Some(user_zero) = find_user_zero_before_react(messages) {
        anchors.push(user_zero);
    }

    anchors.push(last);
    anchors.sort_unstable();
    anchors.dedup();
    anchors
}

fn truncate_single_message_in_place(msg: &mut serde_json::Value, budget: usize) {
    let content = message_content(msg).to_string();
    let trimmed = if message_role(msg) == "user" {
        truncate_user_content_preserving_request(&content, budget)
    } else {
        truncate_text_to_token_budget(&content, budget)
    };
    msg["content"] = serde_json::Value::String(trimmed);
}

fn shrink_two_protected_messages(messages: &mut [serde_json::Value], max_prompt_tokens: usize) {
    let user_text = message_content(&messages[1]).to_string();
    let user_tokens = estimate_text_tokens(&user_text);
    let reserved_user = user_tokens.min(max_prompt_tokens / 2);
    let sys_budget = max_prompt_tokens
        .saturating_sub(reserved_user)
        .saturating_sub(12);
    let sys_text = message_content(&messages[0]).to_string();
    if estimate_text_tokens(&sys_text) > sys_budget {
        let trimmed_sys = truncate_text_to_token_budget(&sys_text, sys_budget);
        messages[0]["content"] = serde_json::Value::String(trimmed_sys);
    }
    if estimate_messages_tokens(messages) > max_prompt_tokens {
        let new_sys_tokens = estimate_text_tokens(message_content(&messages[0]));
        let user_budget = max_prompt_tokens
            .saturating_sub(new_sys_tokens)
            .saturating_sub(12);
        let trimmed_user = truncate_user_content_preserving_request(&user_text, user_budget);
        messages[1]["content"] = serde_json::Value::String(trimmed_user);
    }
}

fn shrink_multi_protected_messages(messages: &mut [serde_json::Value], max_prompt_tokens: usize) {
    let count = messages.len();
    let overhead = count.saturating_mul(4).saturating_add(4);
    let content_budget = max_prompt_tokens.saturating_sub(overhead);
    let raw_tokens: Vec<usize> = messages
        .iter()
        .map(|m| estimate_text_tokens(message_content(m)))
        .collect();
    let total_raw: usize = raw_tokens.iter().sum();
    if total_raw == 0 || total_raw <= content_budget {
        return;
    }

    let min_floor = (content_budget / count.max(1)).min(48);
    for (idx, msg) in messages.iter_mut().enumerate() {
        let proportional = raw_tokens[idx]
            .saturating_mul(content_budget)
            .checked_div(total_raw)
            .unwrap_or(0);
        let cap = proportional.max(min_floor).min(raw_tokens[idx]);
        truncate_single_message_in_place(msg, cap);
    }

    // Final safety pass in case integer rounding left total slightly above budget
    for _ in 0..count {
        let current = estimate_messages_tokens(messages);
        if current <= max_prompt_tokens {
            break;
        }
        let excess = current - max_prompt_tokens;
        if let Some((longest_idx, _)) = messages
            .iter()
            .enumerate()
            .max_by_key(|(_, m)| estimate_text_tokens(message_content(m)))
        {
            let cur_toks = estimate_text_tokens(message_content(&messages[longest_idx]));
            let next_cap = cur_toks.saturating_sub(excess).saturating_sub(4);
            truncate_single_message_in_place(&mut messages[longest_idx], next_cap);
        }
    }
}

/// Trims a chat `messages` payload to stay within `max_prompt_tokens`:
/// 1. Drops unprotected oldest history turns first, NEVER deleting `messages[0]` (system),
///    `user_0` (first active user request before blueprint/ReAct), `[ЧЕРТЁЖ АРХИТЕКТОРА]`,
///    or the latest turn.
/// 2. If still over budget after dropping all unprotected turns, truncates the protected
///    messages safely on UTF-8 char boundaries while preserving user request tails.
pub fn trim_messages_to_token_budget(
    messages: &mut Vec<serde_json::Value>,
    max_prompt_tokens: usize,
) {
    while estimate_messages_tokens(messages) > max_prompt_tokens {
        let protected = find_protected_anchor_indices(messages);
        let next_drop = (1..messages.len()).find(|idx| !protected.contains(idx));
        match next_drop {
            Some(idx) => {
                messages.remove(idx);
            }
            None => break,
        }
    }
    if messages.is_empty() || estimate_messages_tokens(messages) <= max_prompt_tokens {
        return;
    }
    match messages.len() {
        1 => {
            truncate_single_message_in_place(&mut messages[0], max_prompt_tokens.saturating_sub(8))
        }
        2 => shrink_two_protected_messages(messages, max_prompt_tokens),
        _ => shrink_multi_protected_messages(messages, max_prompt_tokens),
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
/// preserves `[system, user_0, blueprint (if present), last_message]` safely truncated on UTF-8
/// boundaries to `max_prompt_tokens`, dropping all older history and intermediate ReAct noise.
pub fn compact_messages_for_context_retry(
    messages: &[serde_json::Value],
    max_prompt_tokens: usize,
) -> Vec<serde_json::Value> {
    let protected = find_protected_anchor_indices(messages);
    let mut compacted: Vec<serde_json::Value> =
        protected.into_iter().map(|i| messages[i].clone()).collect();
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

const TECHNICAL_PROMPT_MARKERS: &[&str] = &[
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
    "оптимизац",
    "vram",
    "hdd",
    "ssd",
    "индексац",
    "компромисс",
    "first principles",
    "фриз",
    "латентн",
    "производительн",
    "микросервис",
    "баланс",
];

fn contains_whole_word(lower: &str, words: &[&str]) -> bool {
    lower
        .split(|c: char| !c.is_alphanumeric())
        .any(|w| !w.is_empty() && words.contains(&w))
}

fn contains_word_prefix(lower: &str, prefixes: &[&str]) -> bool {
    lower
        .split(|c: char| !c.is_alphanumeric())
        .any(|w| !w.is_empty() && prefixes.iter().any(|p| w.starts_with(p)))
}

const CREATIVE_FILE_EXT_MARKERS: &[&str] = &[
    ".rs", ".ts", ".tsx", ".js", ".py", ".md", ".json", ".toml", ".sql",
];

const CREATIVE_BLOCKING_TECH_SUBSTRINGS: &[&str] = &[
    "tauri",
    "sqlite",
    "typescript",
    "kubernetes",
    "k8s",
    "golang",
    "grpc",
    "graphql",
    "микросервис",
    "прошивк",
    "рефактор",
    "архитектур",
    "алгоритм",
    "компиля",
    "ошибк",
    "отлад",
    "docker",
    "nginx",
    "cargo",
    "python",
    "tokio",
    "zustand",
    "vram",
    "микроконтроллер",
    "mutex",
    "скилл",
    "файл",
    "папк",
    "скрипт",
    "схем",
    "таблиц",
    "сервер",
    "деплой",
    "оптимизац",
    "латентн",
    "производительн",
    "новост",
    "погугли",
    "найди в интернете",
];

const CREATIVE_BLOCKING_TECH_WORDS: &[&str] = &[
    "rust",
    "react",
    "go",
    "rest",
    "sql",
    "api",
    "git",
    "ssh",
    "vps",
    "npm",
    "cache",
    "db",
    "бд",
    "кэш",
    "кэша",
    "кэшу",
    "кэшом",
    "кэше",
    "код",
    "кода",
    "коду",
    "кодом",
    "коде",
    "коды",
    "кодов",
    "баг",
    "бага",
    "багу",
    "багом",
    "баге",
    "баги",
    "багов",
    "багам",
    "багами",
    "багах",
    "тест",
    "теста",
    "тесту",
    "тестом",
    "тесте",
    "тесты",
    "тестов",
    "тестам",
    "тестами",
    "тестах",
    "курс",
    "курса",
    "курсу",
    "курсом",
    "курсе",
    "курсы",
    "курсов",
    "погода",
    "погоду",
    "погоды",
    "погоде",
    "погодой",
    "погодою",
];

const CREATIVE_BLOCKING_PREFIXES: &[&str] = &["погодн", "тестир", "кэшир"];

const CREATIVE_IDEATION_MARKERS: &[&str] = &[
    "придумай",
    "придумать",
    "идеи",
    "идею",
    "идей",
    "брейншторм",
    "мозговой штурм",
    "концепц",
    "креатив",
    "нестандартн",
    "сочини",
    "придумай историю",
    "сочини историю",
    "придумай название",
    "придумать название",
    "названий для",
    "придумай названия",
    "слоган",
    "сценарий",
    "метафор",
    "пофантазируй",
    "сторителлинг",
    "нейминг",
    "brainstorm",
    "creative",
];

fn has_creative_blocking_signal(prompt: &str, lower: &str) -> bool {
    if prompt.contains("```")
        || lower.contains(":\\")
        || lower.contains("src/")
        || lower.contains("src\\")
    {
        return true;
    }
    if CREATIVE_FILE_EXT_MARKERS
        .iter()
        .any(|ext| lower.contains(ext))
    {
        return true;
    }
    CREATIVE_BLOCKING_TECH_SUBSTRINGS
        .iter()
        .any(|m| lower.contains(m))
        || contains_whole_word(lower, CREATIVE_BLOCKING_TECH_WORDS)
        || contains_word_prefix(lower, CREATIVE_BLOCKING_PREFIXES)
}

/// Detects pure creative/brainstorm prompts (naming, stories, metaphors, game concepts)
/// while excluding code blocks, file paths, engineering architecture, and fact-lookup queries.
pub fn is_creative_ideation_prompt(prompt: &str) -> bool {
    let trimmed = prompt.trim();
    if trimmed.is_empty() {
        return false;
    }
    let lower = trimmed.to_lowercase();
    if has_creative_blocking_signal(trimmed, &lower) {
        return false;
    }
    CREATIVE_IDEATION_MARKERS.iter().any(|m| lower.contains(m))
}

/// Detects whether a user prompt is technical, code-related, or structurally demanding
/// so that sampling switches to precision mode with a higher token budget even in chat mode.
pub fn is_technical_or_structured_prompt(prompt: &str) -> bool {
    if prompt.contains("```") {
        return true;
    }
    let workflow_mode = classify_engineering_workflow(prompt, &[], false);
    if !matches!(
        workflow_mode,
        EngineeringWorkflowMode::Casual | EngineeringWorkflowMode::ResearchAndWeb
    ) {
        return true;
    }
    let lower = prompt.to_lowercase();
    TECHNICAL_PROMPT_MARKERS.iter().any(|m| lower.contains(m))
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
            repeat_penalty: 1.08,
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

/// llama.cpp DRY ("Don't Repeat Yourself") sampler tuned for code: `dry_allowed_length = 12`
/// ensures normal programming idioms (`pub fn`, `&self,`, `-> Result<Self, E>`, `assert_eq!(`)
/// are NEVER distorted, while 12+ token runaway copy-paste loops are gently suppressed.
const DRY_MULTIPLIER: f32 = 0.4;
const DRY_BASE: f32 = 1.75;
const DRY_ALLOWED_LENGTH: u32 = 12;
const DRY_PENALTY_LAST_N: i32 = 2048;

fn insert_dry_sampler_params(payload: &mut serde_json::Value) {
    if let Some(obj) = payload.as_object_mut() {
        obj.insert(
            "dry_multiplier".to_string(),
            serde_json::json!(DRY_MULTIPLIER),
        );
        obj.insert("dry_base".to_string(), serde_json::json!(DRY_BASE));
        obj.insert(
            "dry_allowed_length".to_string(),
            serde_json::json!(DRY_ALLOWED_LENGTH),
        );
        obj.insert(
            "dry_penalty_last_n".to_string(),
            serde_json::json!(DRY_PENALTY_LAST_N),
        );
    }
}

/// Converts `QwenSamplingParams` into the exact JSON object expected by live evaluation harnesses.
fn sampling_params_to_json(sampling: &QwenSamplingParams) -> serde_json::Value {
    let mut json = serde_json::json!({
        "temperature": sampling.temperature,
        "top_p": sampling.top_p,
        "min_p": sampling.min_p,
        "repeat_penalty": sampling.repeat_penalty,
        "presence_penalty": sampling.presence_penalty,
        "max_tokens": sampling.max_tokens,
        "enable_thinking": sampling.enable_thinking,
    });
    insert_dry_sampler_params(&mut json);
    json
}

/// Returns the calibrated sampling JSON (`temperature`, `top_p`, `min_p`, `repeat_penalty`,
/// `presence_penalty`, `max_tokens`, `enable_thinking`), identical to `calibrate_sampling_for_model`.
pub fn calibrate_sampling_json(
    model_name: Option<&str>,
    is_coding_or_tools: bool,
    use_fast_reply: bool,
) -> serde_json::Value {
    let mut sampling = calibrate_sampling_for_model(
        QwenSamplingParams::default(),
        model_name,
        is_coding_or_tools,
    );
    if use_fast_reply {
        sampling.enable_thinking = Some(false);
    }
    sampling_params_to_json(&sampling)
}

#[derive(Debug, Clone)]
struct QwenRuntimeBundle {
    static_prefix: String,
    coding_sampling: QwenSamplingParams,
    chat_sampling: QwenSamplingParams,
}

const UNIVERSAL_CROSS_DOMAIN_SKILLS: &[&str] = &[
    "code-quality",
    "coder",
    "context7",
    "dead-code-detector",
    "doc-updater",
    "generate-feature",
    "hypothesis",
    "mutation-testing",
    "orchestrator",
    "perf-profiler",
    "qa-devtools-screenshot",
    "reviewer",
    "skill-creator",
    "test-writer",
];

const EXTERNAL_PROJECT_STACK_ISOLATION_GUARD: &str = "\n[ИЗОЛЯЦИЯ СТЕКА ВНЕШНЕГО ПРОЕКТА]: Открыт внешний проект (НЕ репозиторий хост-IDE). Выбирай технологический стек СТРОГО под целевую платформу и задачу пользователя (iOS/Android мобильное приложение -> React Native + Expo SDK 53+ / Flutter / Swift / Kotlin; бэкенд -> Python/Go/Node/Postgres; веб -> React/Next/TS). Запрещено упоминать, копировать или противопоставлять внутренний стек хост-IDE — описывай исключительно технологии и стандарты целевой платформы пользователя.";

fn is_external_project_path(project_path: Option<&str>) -> bool {
    project_path
        .map(str::trim)
        .is_some_and(|p| !p.is_empty() && !is_localghost_ide_workspace(Some(p)))
}

/// Returns `true` ONLY when `project_path` points to the LocalGhost IDE repository
/// (or a workspace providing its own `.agents/qwen-runtime/kernel_prompt.txt`).
/// Empty/unset sessions (`None`) and external user projects return `false` so IDE-specific
/// skills and stack hints never leak into general chats or third-party projects.
pub fn is_localghost_ide_workspace(project_path: Option<&str>) -> bool {
    let Some(raw) = project_path.map(str::trim).filter(|s| !s.is_empty()) else {
        return false;
    };
    let root = Path::new(raw);
    if root
        .join("Rules")
        .join("01-air-gapped-shield-rules.md")
        .is_file()
    {
        return true;
    }
    if root
        .join(".agents")
        .join("qwen-runtime")
        .join("kernel_prompt.txt")
        .is_file()
    {
        return true;
    }
    let tauri_conf = root.join("app").join("src-tauri").join("tauri.conf.json");
    if tauri_conf.is_file() {
        return std::fs::read_to_string(tauri_conf)
            .ok()
            .is_some_and(|content| content.to_ascii_lowercase().contains("localghost"));
    }
    false
}

/// Filters `skills_router.txt` for the active workspace.
/// Inside LocalGhost IDE, returns the full router unchanged; in external projects, keeps only
/// the `##` heading line and universal cross-domain skills from `UNIVERSAL_CROSS_DOMAIN_SKILLS`.
pub fn filter_skills_router_for_workspace(router: &str, is_ide_workspace: bool) -> String {
    let trimmed = router.trim();
    if is_ide_workspace || trimmed.is_empty() {
        return trimmed.to_string();
    }

    let mut kept_lines: Vec<&str> = Vec::new();
    let mut header_kept = false;
    for raw_line in trimmed.lines() {
        let line = raw_line.trim();
        if !header_kept && line.starts_with("##") {
            kept_lines.push(line);
            header_kept = true;
            continue;
        }
        let Some(rest) = line.strip_prefix("- ") else {
            continue;
        };
        let skill_name = rest
            .split('|')
            .next()
            .map(str::trim)
            .unwrap_or("")
            .to_ascii_lowercase();
        if UNIVERSAL_CROSS_DOMAIN_SKILLS.contains(&skill_name.as_str()) {
            kept_lines.push(line);
        }
    }
    kept_lines.join("\n")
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

    let is_ide_workspace = is_localghost_ide_workspace(project_path);
    let trimmed_kernel = kernel.trim();
    let trimmed_router = filter_skills_router_for_workspace(router.trim(), is_ide_workspace);
    const MAX_SKILLS_ROUTER_CHARS: usize = 2000;
    let static_prefix =
        if trimmed_router.is_empty() || trimmed_router.chars().count() > MAX_SKILLS_ROUTER_CHARS {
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

fn collect_skill_dir_names(dir: &Path) -> std::collections::BTreeSet<String> {
    let mut names = std::collections::BTreeSet::new();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return names;
    };
    for entry in entries.flatten() {
        let is_dir = entry.file_type().map(|ft| ft.is_dir()).unwrap_or(false);
        if !is_dir {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(ToString::to_string) else {
            continue;
        };
        let trimmed = name.trim();
        if !trimmed.is_empty() && !trimmed.starts_with('.') {
            names.insert(trimmed.to_string());
        }
    }
    names
}

/// Collects unique installed skill subdirectory names from `.agents/skills/`
/// in the active project and/or the IDE root without panicking on missing paths.
pub fn list_installed_skill_names(project_path: Option<&str>) -> Vec<String> {
    let mut skill_dirs = Vec::new();
    if let Some(proj) = project_path {
        skill_dirs.push(Path::new(proj).join(".agents").join("skills"));
    }
    if let Some(ide_root) = find_ide_root() {
        skill_dirs.push(ide_root.join(".agents").join("skills"));
    }

    let mut names = std::collections::BTreeSet::new();
    for dir in skill_dirs {
        names.extend(collect_skill_dir_names(&dir));
    }
    names.into_iter().collect()
}

struct WorkflowDirectiveInput<'a> {
    clean_prompt: &'a str,
    history: &'a [ChatHistoryMessage],
    has_web_context: bool,
    project_path: Option<&'a str>,
    allow_file_mutations: bool,
}

#[cfg(test)]
fn resolve_workflow_directive_for_chat(
    clean_prompt: &str,
    history: &[ChatHistoryMessage],
    has_web_context: bool,
    project_path: Option<&str>,
) -> (EngineeringWorkflowMode, Option<String>) {
    resolve_workflow_directive_for_chat_with_mutations(&WorkflowDirectiveInput {
        clean_prompt,
        history,
        has_web_context,
        project_path,
        allow_file_mutations: false,
    })
}

fn resolve_workflow_directive_for_chat_with_mutations(
    input: &WorkflowDirectiveInput<'_>,
) -> (EngineeringWorkflowMode, Option<String>) {
    let installed_skills = if is_localghost_ide_workspace(input.project_path) {
        list_installed_skill_names(input.project_path)
    } else {
        let local_skills = input
            .project_path
            .map(|p| collect_skill_dir_names(&Path::new(p).join(".agents").join("skills")))
            .unwrap_or_default();
        list_installed_skill_names(input.project_path)
            .into_iter()
            .filter(|name| {
                local_skills.contains(name)
                    || UNIVERSAL_CROSS_DOMAIN_SKILLS.contains(&name.to_ascii_lowercase().as_str())
            })
            .collect()
    };
    let workflow_mode =
        classify_engineering_workflow(input.clean_prompt, input.history, input.has_web_context);
    let competence_audit = analyze_competence_and_skill_gaps(input.clean_prompt, &installed_skills);
    let directive = build_workflow_directive_block_with_mutations(
        workflow_mode,
        &competence_audit,
        input.allow_file_mutations,
    );
    (workflow_mode, directive)
}

const SKILL_USAGE_OR_READ_MARKERS: &[&str] = &[
    "используй скилл",
    "использовать скилл",
    "примени скилл",
    "применить скилл",
    "по скиллу",
    "из скилла",
    "прочитай skill.md",
    "прочитай скилл",
    "открой skill.md",
    "покажи skill.md",
    "use skill",
    "apply skill",
    "read skill.md",
];

const SKILL_CREATION_UNCONDITIONAL_MARKERS: &[&str] = &[
    "create_skill",
    "/create-skill",
    "skill-creator",
    "/skill-creator",
    "new skill",
    "новый скилл",
    "create skill",
    "create a skill",
    "write a skill",
    "make a skill",
    "создай skill",
    "напиши skill",
    "сделай skill",
    "создай скилл",
    "создай мне скилл",
    "напиши скилл",
    "сделай скилл",
    "составь скилл",
    "разработай скилл",
    "сгенерируй скилл",
    "создай skill.md",
    "напиши skill.md",
];

const SKILL_CREATION_VERBS: &[&str] = &[
    "создай",
    "создать",
    "создадим",
    "напиши",
    "написать",
    "сделай",
    "сделать",
    "составь",
    "разработай",
    "сгенерируй",
    "create",
    "write",
    "author",
    "build",
    "generate",
];

fn has_skill_usage_or_read_intent(lower: &str) -> bool {
    if SKILL_USAGE_OR_READ_MARKERS
        .iter()
        .any(|m| lower.contains(m))
    {
        return true;
    }
    let asks_explain =
        lower.contains("объясни") || lower.contains("разбери") || lower.contains("explain");
    asks_explain && (lower.contains("скилл") || lower.contains("skill.md"))
}

/// Detects whether a user prompt asks to create or author an AI agent skill (`SKILL.md`),
/// avoiding false positives when the user merely asks to apply, read, or explain an existing skill.
pub fn is_skill_creation_request(prompt: &str) -> bool {
    let lower = prompt.to_lowercase();
    if SKILL_CREATION_UNCONDITIONAL_MARKERS
        .iter()
        .any(|m| lower.contains(m))
    {
        return true;
    }
    if has_skill_usage_or_read_intent(&lower) {
        return false;
    }
    let mentions_skill = lower.contains("скилл")
        || lower.contains("skill.md")
        || contains_word_bounded(&lower, "skill");
    mentions_skill && SKILL_CREATION_VERBS.iter().any(|v| lower.contains(v))
}

fn is_skill_creation_turn(
    effective_prompt: &str,
    invoked_customizations: &[ResolvedCustomization],
) -> bool {
    is_skill_creation_request(effective_prompt)
        || invoked_customizations.iter().any(|item| {
            let name = item.name.to_ascii_lowercase();
            let cmd = item.command.to_ascii_lowercase();
            name == "skill-creator" || cmd == "/skill-creator" || cmd == "/create-skill"
        })
}

fn build_two_pass_architect_blueprint_prompt() -> &'static str {
    "ШАГ 1 (АРХИТЕКТОР — ЧЕРТЁЖ): НЕ пиши сейчас сам файл и НЕ выводи XML-теги. \
     За 8–12 сжатых пунктов на русском составь глубокий чертёж результата:\n\
     1) Точное осмысленное имя файла и путь (НЕ имя вызванной команды и НЕ README.md по умолчанию);\n\
     2) 6–8 обязательных разделов с конкретными подпунктами и технологический стек строго под целевую платформу пользователя (без переноса стека самой IDE в сторонний проект);\n\
     3) Ключевые контрольные вопросы, критерии выбора, краевые случаи, антипаттерны и практические примеры;\n\
     4) Параллельный аудит чертежа: критически проверь собственный чертёж, найди 2–3 слабых места/краевых случая и сразу поправь чертёж до перехода к Шагу 2."
}

fn build_two_pass_architect_blueprint_prompt_by_kind(is_skill_task: bool) -> &'static str {
    if is_skill_task {
        "ШАГ 1 (АРХИТЕКТОР СКИЛЛА — ЧЕРТЁЖ SKILL.md): НЕ пиши сейчас сам файл и НЕ выводи XML-теги. \
         Спланируй НАСТОЯЩИЙ скилл для AI-агента (`SKILL.md`), а НЕ продуктовое ТЗ:\n\
         1) Точное имя файла (строго как указал пользователь, если он явно назвал имя файла, иначе осмысленное имя в kebab-case) + YAML frontmatter (`name`, `description`, триггеры активации);\n\
         2) Роль AI-агента, целевая платформа и адекватный предметный стек строго под задачу (ЗАПРЕЩЕНО навязывать Tauri/Rust/стек самой IDE в сторонние мобильные или веб-проекты);\n\
         3) Жёсткие инженерные инварианты, запреты и антипаттерны (а для тем здоровья, детей или финансов — обязательный дисклеймер «не является медицинской/финансовой рекомендацией» и красные флаги безопасности);\n\
         4) Пошаговый протокол работы агента (Plan / Code / Test / Review) и проверяемые критерии приёмки;\n\
         5) Параллельный аудит чертежа: критически проверь собственный чертёж, найди и исправь 2–3 слабых места или противоречия до перехода к Шагу 2."
    } else {
        build_two_pass_architect_blueprint_prompt()
    }
}

/// Returns the Step 1 Architect blueprint prompt tailored for either AI agent skill authoring
/// (`SKILL.md` with YAML frontmatter, role, domain stack, invariants, and workflow protocol)
/// or general deep technical documentation.
pub fn build_two_pass_architect_blueprint_prompt_for_task(prompt: &str) -> &'static str {
    build_two_pass_architect_blueprint_prompt_by_kind(is_skill_creation_request(prompt))
}

/// Returns the Step 2 Writer prompt for 2-Pass Deep Generation, enforcing clean file contents
/// inside `<write_file>` / `<create_skill>` (no blueprint titles, checklists, or next-steps blocks)
/// and authentic `SKILL.md` YAML frontmatter when creating an AI agent skill.
pub fn build_two_pass_writer_prompt(is_skill_task: bool) -> &'static str {
    if is_skill_task {
        "ШАГ 2 (РЕАЛИЗАЦИЯ СКИЛЛА + ЧИСТОТА ФАЙЛА): разверни КАЖДЫЙ пункт чертежа выше глубоко, детально и на живом русском без сокращений и заглушек. \
         Обязательно запиши готовый скилл на диск через `<write_file path=\"...\">...</write_file>` (или `<create_skill>`). \
         ФОРМАТ SKILL.md: начни содержимое файла СТРОГО с YAML frontmatter (`---`, `name:`, `description:`, `---`) и пиши именно инструкцию для AI-агента (роль, целевой стек, запреты, пошаговый протокол работы Plan/Code/Test/Review, критерии приёмки), а НЕ продуктовое ТЗ. \
         СТРОГОЕ ПРАВИЛО ЧИСТОТЫ ФАЙЛА: внутрь `<write_file path=\"...\">...</write_file>` (или `<create_skill>`) пиши ТОЛЬКО чистый итоговый документ — ЗАПРЕЩЕНО писать слово `(чертёж)` в заголовке файла, таблицу `Чек-лист завершённости чертежа` и блок `Следующие улучшения` внутри файла! \
         Краткий отчёт и 1–2 предложения по улучшению пиши ТОЛЬКО в сообщении чата ПОСЛЕ закрывающего тега `</write_file>` / `</create_skill>`."
    } else {
        "ШАГ 2 (РЕАЛИЗАЦИЯ + САМОКРИТИКА): теперь разверни КАЖДЫЙ раздел чертежа выше глубоко, детально и на живом русском без сокращений и заглушек. \
         Обязательно запиши готовый документ на диск через `<write_file path=\"...\">...</write_file>` (или `<create_skill>`). \
         СТРОГОЕ ПРАВИЛО ЧИСТОТЫ ФАЙЛА: внутрь `<write_file path=\"...\">...</write_file>` (или `<create_skill>`) пиши ТОЛЬКО чистый итоговый документ — ЗАПРЕЩЕНО писать слово `(чертёж)` в заголовке файла, таблицу `Чек-лист завершённости чертежа` и блок `Следующие улучшения` внутри файла! \
         Краткий отчёт и 1–2 полезных предложения по улучшению пиши ТОЛЬКО в сообщении чата ПОСЛЕ закрывающего тега `</write_file>` / `</create_skill>`."
    }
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
    insert_dry_sampler_params(&mut payload);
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

const WEB_SEARCH_FILLER_PHRASES: &[&str] = &[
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
    "актуальную информацию про",
    "актуальную информацию о",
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

fn trim_web_query_meta_tail(text: &str) -> &str {
    const META_TAIL_MARKERS: &[&str] = &[
        "если в первой выдаче",
        "структурируй",
        "запомни главный вывод",
        "запомни ключевой",
        ", оформи",
        "оформи в виде",
        "в виде markdown",
        "в виде таблиц",
        "в таблицу",
        "и отдели",
        "отдели подтверждённые факты",
        "отдели подтвержденные факты",
        "отдели подтвержд",
        "без галлюцинац",
        "сам доищи",
    ];
    let mut cut_at = text.len();
    for marker in META_TAIL_MARKERS {
        if let Some(idx) = text.find(marker) {
            if idx > 0 && idx < cut_at {
                cut_at = idx;
            }
        }
    }
    text[..cut_at].trim()
}

fn strip_leading_web_adjectives(text: &str) -> &str {
    const LEADING_ADJECTIVES: &[&str] =
        &["актуальный ", "актуальную ", "актуальные ", "актуальное "];
    let mut current = text.trim();
    for prefix in LEADING_ADJECTIVES {
        if let Some(rest) = current.strip_prefix(prefix) {
            current = rest.trim();
            break;
        }
    }
    current
}

fn strip_web_search_filler(lower: &str) -> String {
    let mut q = trim_web_query_meta_tail(lower).to_string();
    for noise in WEB_SEARCH_FILLER_PHRASES {
        q = q.replace(noise, " ");
    }
    let normalized = q
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_matches(|c: char| matches!(c, '.' | ',' | ';' | ':' | '!' | '?' | '—' | '-'))
        .trim()
        .to_string();
    let without_conj = normalized.strip_suffix(" и").unwrap_or(&normalized).trim();
    strip_leading_web_adjectives(without_conj).to_string()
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

const SSH_CONTEXT_SUBSTRINGS: &[&str] = &[
    "впс",
    "сервер",
    "удаленн",
    "удалённ",
    "деплой",
    "deploy",
    "docker",
    "nginx",
    "systemd",
    "ubuntu",
    "debian",
    "linux",
    "туннел",
    "cloudflare",
    "root@",
    "<ssh_exec",
];

const SSH_CONTEXT_WHOLE_WORDS: &[&str] = &[
    "ssh",
    "vps",
    "vpn",
    "happ",
    "хост",
    "хоста",
    "хосту",
    "хостом",
    "хосте",
    "хосты",
    "хостов",
    "хостам",
    "хостами",
    "хостах",
];

/// Returns true only when the current prompt or recent history (up to 4 messages)
/// mentions SSH/VPS/server markers, preventing VPS profiles from leaking into fresh dialogs.
pub fn should_inject_ssh_context(prompt: &str, history: &[ChatHistoryMessage]) -> bool {
    let has_marker = |text: &str| {
        let lower = text.to_lowercase();
        SSH_CONTEXT_SUBSTRINGS.iter().any(|m| lower.contains(m))
            || contains_whole_word(&lower, SSH_CONTEXT_WHOLE_WORDS)
    };
    if has_marker(prompt) {
        return true;
    }
    history
        .iter()
        .rev()
        .take(4)
        .any(|msg| has_marker(&msg.content))
}

const WORKSPACE_ACTION_SUBSTRINGS: &[&str] = &["создай", "покажи"];
const WORKSPACE_ACTION_WHOLE_WORDS: &[&str] = &["create", "show"];

const WORKSPACE_ARTIFACT_SUBSTRINGS: &[&str] = &[
    "файл",
    "папк",
    "директори",
    "скилл",
    "скрипт",
    "компонент",
    "модуль",
    "проект",
    "таблиц",
    "функц",
    "репозитори",
    "ветк",
    "коммит",
    "дифф",
    "структур",
    "дерево файл",
    "дерево проект",
    "дерево пап",
    "конфиг",
    ".rs",
    ".ts",
    ".tsx",
    ".js",
    ".py",
    ".md",
    ".json",
    ".toml",
    "component",
    "module",
    "project",
    "dockerfile",
    "makefile",
];

const WORKSPACE_ARTIFACT_WHOLE_WORDS: &[&str] = &[
    "readme",
    "diff",
    "branch",
    "commit",
    "status",
    "config",
    "file",
    "files",
    "folder",
    "folders",
    "skill",
    "skills",
    "script",
    "scripts",
    "code",
    "test",
    "tests",
    "log",
    "logs",
    "код",
    "кода",
    "коду",
    "кодом",
    "коде",
    "коды",
    "кодов",
    "тест",
    "теста",
    "тесту",
    "тестом",
    "тесте",
    "тесты",
    "тестов",
    "класс",
    "класса",
    "классу",
    "классом",
    "классе",
    "классы",
    "классов",
    "лог",
    "лога",
    "логу",
    "логом",
    "логе",
    "логи",
    "логов",
    "логам",
    "логах",
];

const WORKSPACE_HINT_SUBSTRINGS: &[&str] = &[
    "файл",
    "папк",
    "проект",
    "скилл",
    "скрипт",
    "измени",
    "отредактир",
    "поправ",
    "исправ",
    "почини",
    "удали",
    "прочитай",
    "запусти",
    "ошибк",
    "cargo",
    "python",
    "tauri",
    "monaco",
    ".py",
    ".rs",
    ".ts",
    ".tsx",
    ".js",
    ".md",
    ".json",
    ".toml",
    "folder",
    "project",
    "skill",
    "script",
];

const WORKSPACE_HINT_WHOLE_WORDS: &[&str] = &[
    "edit",
    "fix",
    "git",
    "file",
    "files",
    "code",
    "rust",
    "react",
    "npm",
    "vps",
    "ssh",
    "код",
    "кода",
    "коду",
    "кодом",
    "коде",
    "коды",
    "кодов",
    "баг",
    "бага",
    "багу",
    "багом",
    "баге",
    "баги",
    "багов",
    "багам",
    "багами",
    "багах",
    "тест",
    "теста",
    "тесту",
    "тестом",
    "тесте",
    "тесты",
    "тестов",
    "тестам",
    "тестами",
    "тестах",
];

fn has_workspace_action_with_artifact(lower: &str) -> bool {
    let has_action = WORKSPACE_ACTION_SUBSTRINGS
        .iter()
        .any(|v| lower.contains(v))
        || contains_whole_word(lower, WORKSPACE_ACTION_WHOLE_WORDS);
    if !has_action {
        return false;
    }
    WORKSPACE_ARTIFACT_SUBSTRINGS
        .iter()
        .any(|m| lower.contains(m))
        || contains_whole_word(lower, WORKSPACE_ARTIFACT_WHOLE_WORDS)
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
    WORKSPACE_HINT_SUBSTRINGS.iter().any(|h| lower.contains(h))
        || contains_whole_word(&lower, WORKSPACE_HINT_WHOLE_WORDS)
        || has_workspace_action_with_artifact(&lower)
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

/// Reanchors stale absolute paths from previously attached folders across ALL filesystem tool calls
/// (`WriteFile`, `EditFile`, `CreateDir`, `MoveFile`, `DeleteFile`).
pub fn reanchor_stale_tool_call_paths(
    calls: &mut [AgentToolCall],
    project_root: &Path,
    user_prompt: &str,
    stale_dirs: &[PathBuf],
) {
    for call in calls {
        match call {
            AgentToolCall::WriteFile { path, .. }
            | AgentToolCall::EditFile { path, .. }
            | AgentToolCall::CreateDir { path }
            | AgentToolCall::DeleteFile { path } => {
                *path =
                    reanchor_stale_attached_write_path(path, project_root, user_prompt, stale_dirs);
            }
            AgentToolCall::MoveFile { from, to } => {
                *from =
                    reanchor_stale_attached_write_path(from, project_root, user_prompt, stale_dirs);
                *to = reanchor_stale_attached_write_path(to, project_root, user_prompt, stale_dirs);
            }
            AgentToolCall::CreateSkill { .. } => {}
        }
    }
}

fn normalize_tool_rel_path(path: &str) -> String {
    path.trim()
        .replace('\\', "/")
        .trim_start_matches("./")
        .trim_end_matches('/')
        .to_lowercase()
}

fn strip_write_file_blocks_from_visible(full_reply: &str) -> String {
    let lower = full_reply.to_ascii_lowercase();
    let visible = if let Some(idx) = lower.rfind("</think>") {
        &full_reply[idx + "</think>".len()..]
    } else if lower.contains("<think>") {
        return String::new();
    } else {
        full_reply
    };

    let mut stripped = visible.to_string();
    if let Ok(re_write) = Regex::new(r"(?is)<write_file\b[^>]*>[\s\S]*?</write_file>") {
        stripped = re_write.replace_all(&stripped, "").into_owned();
    }
    if let Ok(re_skill) = Regex::new(r"(?is)<create_skill\b[^>]*>[\s\S]*?</create_skill>") {
        stripped = re_skill.replace_all(&stripped, "").into_owned();
    }
    if let Ok(re_unclosed) = Regex::new(r"(?is)<write_file\b[^>]*>[\s\S]*$") {
        stripped = re_unclosed.replace_all(&stripped, "").into_owned();
    }
    stripped
}

fn max_fenced_code_block_chars(prose: &str) -> usize {
    let mut in_fence = false;
    let mut current_chars = 0usize;
    let mut max_chars = 0usize;
    for line in prose.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") {
            if in_fence {
                max_chars = max_chars.max(current_chars);
                current_chars = 0;
                in_fence = false;
            } else {
                in_fence = true;
                current_chars = 0;
            }
        } else if in_fence {
            current_chars += line.chars().count() + 1;
        }
    }
    if in_fence {
        max_chars = max_chars.max(current_chars);
    }
    max_chars
}

fn extract_mentioned_code_files(prose: &str) -> Vec<String> {
    let Ok(re) = Regex::new(
        r"(?i)(?:^|[^A-Za-z0-9_./\\-])([A-Za-z0-9_./\\-]+\.(?:rs|ts|tsx|js|jsx|py))(?:$|[^A-Za-z0-9_])",
    ) else {
        return Vec::new();
    };
    re.captures_iter(prose)
        .filter_map(|c| c.get(1))
        .map(|m| normalize_tool_rel_path(m.as_str()))
        .filter(|p| !p.is_empty())
        .collect()
}

/// Detects when the LLM created an empty folder (e.g. `src/`) or dumped large code blocks in chat
/// prose instead of writing the referenced source files with `<write_file>`.
pub fn needs_missing_code_file_write_retry(full_reply: &str, calls: &[AgentToolCall]) -> bool {
    let prose = strip_write_file_blocks_from_visible(full_reply);
    let max_code_chars = max_fenced_code_block_chars(&prose);
    if max_code_chars < 150 {
        return false;
    }

    let written_paths: Vec<String> = calls
        .iter()
        .filter_map(|c| match c {
            AgentToolCall::WriteFile { path, .. } | AgentToolCall::EditFile { path, .. } => {
                Some(normalize_tool_rel_path(path))
            }
            _ => None,
        })
        .collect();

    let has_empty_created_dir = calls.iter().any(|c| {
        let AgentToolCall::CreateDir { path } = c else {
            return false;
        };
        let dir_prefix = format!("{}/", normalize_tool_rel_path(path));
        !dir_prefix.eq("/") && !written_paths.iter().any(|wp| wp.starts_with(&dir_prefix))
    });
    if has_empty_created_dir {
        return true;
    }

    if max_code_chars < 250 {
        return false;
    }
    let mentioned = extract_mentioned_code_files(&prose);
    mentioned.iter().any(|target| {
        let target_base = target.rsplit('/').next().unwrap_or(target);
        !written_paths.iter().any(|wp| {
            wp == target
                || wp.ends_with(&format!("/{target}"))
                || wp.rsplit('/').next() == Some(target_base)
        })
    })
}

/// Merges follow-up/fixed `incoming` tool calls into `existing`, keeping earlier actions
/// (like `CreateDir`, `README.md`, `MoveFile`) and deduplicating/updating `WriteFile` by path.
pub fn merge_agent_tool_calls(
    existing: Vec<AgentToolCall>,
    incoming: Vec<AgentToolCall>,
) -> Vec<AgentToolCall> {
    let mut merged = existing;
    for call in incoming {
        match &call {
            AgentToolCall::WriteFile { path, .. } => {
                let key = normalize_tool_rel_path(path);
                if let Some(slot) = merged.iter_mut().find(|c| {
                    matches!(c, AgentToolCall::WriteFile { path: ep, .. } if normalize_tool_rel_path(ep) == key)
                }) {
                    *slot = call;
                } else {
                    merged.push(call);
                }
            }
            AgentToolCall::CreateDir { path } => {
                let key = normalize_tool_rel_path(path);
                let exists = merged.iter().any(|c| {
                    matches!(c, AgentToolCall::CreateDir { path: ep } if normalize_tool_rel_path(ep) == key)
                });
                if !exists {
                    merged.push(call);
                }
            }
            _ => {
                if !merged.contains(&call) {
                    merged.push(call);
                }
            }
        }
    }
    merged
}

struct StaticSelfReviewContext<'a> {
    db_manager: &'a DatabaseManager,
    endpoint: (&'a str, u16),
    session_id: &'a str,
    prompt: &'a str,
    workflow_mode: EngineeringWorkflowMode,
    allow_file_mutations: bool,
    sampling: &'a QwenSamplingParams,
    cancel_flag: &'a AtomicBool,
    channel: &'a Channel<PipelineStepUpdate>,
}

fn record_internal_static_critic_penalty(
    db_manager: &DatabaseManager,
    domain: &str,
    prompt: &str,
    reply_excerpt: &str,
    failed_actions: Vec<String>,
    required_correction: &str,
) {
    let _ = ingest_external_critic_report(
        db_manager,
        ExternalCriticReport {
            task_domain: domain.to_string(),
            user_prompt: prompt.to_string(),
            agent_reply_excerpt: reply_excerpt.chars().take(240).collect(),
            score_out_of_10: 7.5,
            severity: Some("minor".to_string()),
            failed_actions,
            dead_end_paths: Vec::new(),
            required_correction: required_correction.to_string(),
            critic_source: "internal_static_critic".to_string(),
        },
    );
}

fn emit_self_review_notice(ctx: &StaticSelfReviewContext<'_>, issue_count: usize) {
    let _ = ctx.channel.send(PipelineStepUpdate {
        session_id: ctx.session_id.to_string(),
        current_iteration: 1,
        status: PipelineStatus::ReviewerVerifying,
        active_role: SubagentRole::Assistant,
        stream_delta: None,
        test_report: None,
        patch_diff: None,
        explanation: Some(format!(
            "🔍 Статическое саморевью нашло дефекты ({issue_count}) — выполняю автоисправление..."
        )),
    });
}

fn build_self_review_messages(
    messages: &[serde_json::Value],
    full_reply: &str,
    issues: &[String],
) -> Vec<serde_json::Value> {
    let mut fix_msgs = messages.to_vec();
    fix_msgs.push(serde_json::json!({
        "role": "assistant",
        "content": sanitize_assistant_reply_for_fix_turn(full_reply),
    }));
    fix_msgs.push(serde_json::json!({
        "role": "user",
        "content": build_self_review_fix_prompt(issues),
    }));
    fix_msgs
}

/// Clean retry sampling for code self-review / compiler-fix passes: keeps logits undistorted
/// (`repeat_penalty = 1.05`, `presence_penalty = 0.05`) while `dry_allowed_length = 12` blocks
/// long runaway loops without corrupting Rust/TS syntax.
fn with_anti_loop_retry_sampling(base: &QwenSamplingParams) -> QwenSamplingParams {
    let mut retry = base.clone();
    retry.temperature = retry.temperature.min(0.15);
    retry.presence_penalty = 0.05;
    retry.repeat_penalty = 1.05;
    retry
}

fn emit_self_review_delta(ctx: &StaticSelfReviewContext<'_>, delta: &str) {
    let _ = ctx.channel.send(PipelineStepUpdate {
        session_id: ctx.session_id.to_string(),
        current_iteration: 1,
        status: PipelineStatus::CoderGenerating,
        active_role: SubagentRole::Assistant,
        stream_delta: Some(delta.to_string()),
        test_report: None,
        patch_diff: None,
        explanation: None,
    });
}

async fn maybe_run_static_self_review_fix(
    ctx: &StaticSelfReviewContext<'_>,
    messages: &[serde_json::Value],
    full_reply: &mut String,
) -> bool {
    let issues = audit_generated_code_in_reply_with_options(
        ctx.prompt,
        full_reply,
        ctx.workflow_mode,
        ctx.allow_file_mutations,
    );
    if issues.is_empty() || ctx.cancel_flag.load(Ordering::SeqCst) {
        return false;
    }
    record_internal_static_critic_penalty(
        ctx.db_manager,
        "code_quality_static_audit",
        ctx.prompt,
        full_reply,
        issues.clone(),
        "Соблюдай строгие типы без any, не используй .unwrap() в prod Rust, параметризуй SQL и не используй не-const float-методы в const fn",
    );
    emit_self_review_notice(ctx, issues.len());
    let fix_msgs = build_self_review_messages(messages, full_reply, &issues);
    let retry_sampling = with_anti_loop_retry_sampling(ctx.sampling);
    let fixed = stream_local_llama_chat(
        ctx.endpoint.0,
        ctx.endpoint.1,
        fix_msgs,
        &retry_sampling,
        ctx.cancel_flag,
        |delta| emit_self_review_delta(ctx, delta),
    )
    .await;
    if let Ok(reply) = fixed {
        if !reply.trim().is_empty() {
            *full_reply = reply;
            return true;
        }
    }
    false
}

struct PostGenTurnCtx<'a> {
    app_handle: &'a tauri::AppHandle,
    db_manager: &'a DatabaseManager,
    endpoint: (&'a str, u16),
    session_id: &'a str,
    effective_prompt: &'a str,
    history: &'a [ChatHistoryMessage],
    project_path: Option<&'a str>,
    extra_read_roots: &'a [PathBuf],
    workflow_mode: EngineeringWorkflowMode,
    allow_file_mutations: bool,
    user_confirmed_destructive: bool,
    sampling: &'a QwenSamplingParams,
    cancel_flag: &'a AtomicBool,
    channel: &'a Channel<PipelineStepUpdate>,
}

async fn stream_assistant_retry_pass(
    ctx: &PostGenTurnCtx<'_>,
    retry_msgs: Vec<serde_json::Value>,
) -> Option<String> {
    stream_local_llama_chat(
        ctx.endpoint.0,
        ctx.endpoint.1,
        retry_msgs,
        ctx.sampling,
        ctx.cancel_flag,
        |delta| {
            let _ = ctx.channel.send(PipelineStepUpdate {
                session_id: ctx.session_id.to_string(),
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
    .ok()
}

async fn maybe_retry_unclaimed_file_mutation(
    ctx: &PostGenTurnCtx<'_>,
    messages: &[serde_json::Value],
    full_reply: &mut String,
    calls: &mut Vec<AgentToolCall>,
) {
    if !should_retry_missing_requested_file(&MissingFileRetryCheck {
        prompt: ctx.effective_prompt,
        history: ctx.history,
        full_reply,
        calls,
        allow_file_mutations: ctx.allow_file_mutations,
    }) {
        return;
    }
    let target_file = extract_requested_target_file(ctx.effective_prompt, ctx.history);
    let mut retry_msgs = messages.to_vec();
    retry_msgs.push(serde_json::json!({
        "role": "assistant",
        "content": full_reply.as_str(),
    }));
    retry_msgs.push(serde_json::json!({
        "role": "user",
        "content": build_missing_file_mutation_retry_prompt(target_file.as_deref()),
    }));
    if let Some(corrected) = stream_assistant_retry_pass(ctx, retry_msgs).await {
        *full_reply = merge_missing_mutation_retry_reply(full_reply, &corrected);
        *calls = parse_agent_tool_calls(full_reply);
    }
}

async fn maybe_retry_missing_code_files(
    ctx: &PostGenTurnCtx<'_>,
    messages: &[serde_json::Value],
    full_reply: &mut String,
    calls: &mut Vec<AgentToolCall>,
) {
    if ctx.cancel_flag.load(Ordering::SeqCst)
        || !needs_missing_code_file_write_retry(full_reply, calls)
    {
        return;
    }
    record_internal_static_critic_penalty(
        ctx.db_manager,
        "file_write_execution",
        ctx.effective_prompt,
        full_reply,
        vec![
            "Создал пустую папку или вывел код только в чат без тега <write_file>".to_string(),
        ],
        "Записывай файлы кода на диск через реальный тег <write_file path=\"...\"> вместо вывода только в чат",
    );
    let mut retry_msgs = messages.to_vec();
    retry_msgs.push(serde_json::json!({
        "role": "assistant",
        "content": full_reply.as_str(),
    }));
    retry_msgs.push(serde_json::json!({
        "role": "user",
        "content": "СИСТЕМНАЯ ПРОВЕРКА: ты создал(а) папку или показал(а) код только в чате, НЕ записав файлы кода на диск! ПРЯМО СЕЙЧАС запиши все необходимые файлы кода (например `src/main.rs`, `src/lib.rs`, `src/tests.rs` и т.д.) через реальные теги `<write_file path=\"...\">...</write_file>` без заглушек.",
    }));
    if let Some(extra_reply) = stream_assistant_retry_pass(ctx, retry_msgs).await {
        let extra_calls = parse_agent_tool_calls(&extra_reply);
        if !extra_calls.is_empty() {
            let prev = std::mem::take(calls);
            *calls = merge_agent_tool_calls(prev, extra_calls);
            full_reply.push_str("\n\n");
            full_reply.push_str(&extra_reply);
        }
    }
}

async fn run_post_gen_self_review_and_merge(
    ctx: &PostGenTurnCtx<'_>,
    messages: &[serde_json::Value],
    full_reply: &mut String,
    calls: &mut Vec<AgentToolCall>,
    can_mutate_disk: bool,
) {
    if ctx.cancel_flag.load(Ordering::SeqCst) {
        return;
    }
    let fixed_by_review = maybe_run_static_self_review_fix(
        &StaticSelfReviewContext {
            db_manager: ctx.db_manager,
            endpoint: ctx.endpoint,
            session_id: ctx.session_id,
            prompt: ctx.effective_prompt,
            workflow_mode: ctx.workflow_mode,
            allow_file_mutations: can_mutate_disk,
            sampling: ctx.sampling,
            cancel_flag: ctx.cancel_flag,
            channel: ctx.channel,
        },
        messages,
        full_reply,
    )
    .await;
    if fixed_by_review && can_mutate_disk {
        let fixed_calls = parse_agent_tool_calls(full_reply);
        if !fixed_calls.is_empty() {
            let prev = std::mem::take(calls);
            *calls = merge_agent_tool_calls(prev, fixed_calls);
        }
    }
}

fn emit_workspace_mutation_events(
    app_handle: &tauri::AppHandle,
    results: &[crate::commands::agent_tools::AgentActionResult],
) {
    let changed_files: Vec<String> = results
        .iter()
        .filter(|r| {
            r.success
                && matches!(
                    r.action.as_str(),
                    "write_file"
                        | "edit_file"
                        | "move_file"
                        | "create_skill"
                        | "create_dir"
                        | "delete_file"
                )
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

fn execute_and_report_disk_mutations(ctx: &PostGenTurnCtx<'_>, calls: &mut [AgentToolCall]) {
    let Some(root_str) = ctx.project_path else {
        return;
    };
    let root = Path::new(root_str);
    normalize_explicit_root_file_calls(ctx.effective_prompt, ctx.history, calls);
    reanchor_stale_tool_call_paths(calls, root, ctx.effective_prompt, ctx.extra_read_roots);
    let (results, snapshot_rel) = execute_agent_tool_calls_with_prompt_approval(
        root,
        calls,
        ctx.user_confirmed_destructive,
        ctx.effective_prompt,
    );
    let mut summary = format_actions_summary_md(&results);
    if let Some(snap) = snapshot_rel {
        summary = format!(
            "\n\n🛡️ **Создан защитный снапшот перед удалением/правкой:** `{snap}`\n{summary}"
        );
    }
    if !summary.is_empty() {
        let _ = ctx.channel.send(PipelineStepUpdate {
            session_id: ctx.session_id.to_string(),
            current_iteration: 0,
            status: PipelineStatus::CoderGenerating,
            active_role: SubagentRole::Assistant,
            stream_delta: Some(summary),
            test_report: None,
            patch_diff: None,
            explanation: None,
        });
    }
    emit_workspace_mutation_events(ctx.app_handle, &results);
}

async fn run_post_generation_file_pipeline(
    ctx: &PostGenTurnCtx<'_>,
    messages: &[serde_json::Value],
    full_reply: &mut String,
) {
    let can_mutate_disk = ctx.allow_file_mutations
        && !ctx.cancel_flag.load(Ordering::SeqCst)
        && ctx.project_path.map(Path::new).is_some_and(Path::is_dir);
    let mut calls = if can_mutate_disk {
        parse_agent_tool_calls(full_reply)
    } else {
        Vec::new()
    };
    if can_mutate_disk {
        maybe_retry_unclaimed_file_mutation(ctx, messages, full_reply, &mut calls).await;
        maybe_retry_missing_code_files(ctx, messages, full_reply, &mut calls).await;
    }
    run_post_gen_self_review_and_merge(ctx, messages, full_reply, &mut calls, can_mutate_disk)
        .await;
    if can_mutate_disk && !calls.is_empty() && !ctx.cancel_flag.load(Ordering::SeqCst) {
        execute_and_report_disk_mutations(ctx, &mut calls);
    }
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
    let (captured_memory, global_memories, global_memory_block) =
        capture_and_retrieve_turn_memory(db_manager, &effective_prompt, history);
    let is_memory_config_turn = is_pure_memory_configuration_turn(&effective_prompt, history);
    let allow_auto_web_search = should_run_auto_web_search(&effective_prompt, history);

    let invoked_customizations =
        resolve_invoked_customizations(&effective_prompt, project_path).await;
    let allow_file_mutations =
        turbo_enabled && should_allow_file_mutations(&effective_prompt, history);
    let user_confirmed_destructive =
        turbo_enabled && has_user_confirmed_destructive_action(&effective_prompt, history);
    let include_workspace_now = allow_file_mutations
        || should_inject_workspace_snapshot(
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
    let ssh_context = if should_inject_ssh_context(&effective_prompt, history) {
        crate::commands::ssh_vps::build_ssh_profiles_context_block(db_manager)
    } else {
        None
    };
    // If user explicitly asked to search the internet, execute live search right now
    // so the local LLM immediately receives live articles & real URLs in 1 turn!
    // Skip blind web search for meta-questions AND pure memory-configuration turns.
    let auto_web_context = if allow_auto_web_search {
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
            let today = chrono::Local::now().date_naive();
            let enriched_query = enrich_web_search_query_for_turn(
                db_manager,
                &web_q,
                &global_memories,
                history,
                today,
            );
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
                Ok(_) => Some(format_empty_web_search_notice(&enriched_query)),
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
    let prepared = prepare_agent_turn(&PrepareAgentTurnInput {
        effective_prompt: &effective_prompt,
        history,
        project_path,
        active_model_name: active_model_name.as_deref(),
        turbo_enabled,
        allow_file_mutations,
        user_confirmed_destructive,
        include_workspace_now,
        invoked_customizations: &invoked_customizations,
        global_memory_block: &global_memory_block,
        adaptive_memory: adaptive_memory.as_deref(),
        captured_memory: captured_memory.as_ref(),
        is_memory_config_turn,
        layout_note: layout_note.as_deref(),
        workspace_snapshot: workspace_snapshot.as_deref(),
        last_touched_file: last_touched_file.as_deref(),
        attached_context: attached_context.as_deref(),
        rag_context: rag_context.as_deref(),
        ssh_context: ssh_context.as_deref(),
        auto_web_context: auto_web_context.as_deref(),
        auto_fetched_urls: &auto_fetched_urls,
        working_memory: working_memory.as_deref(),
    });
    let mut messages = prepared.messages;
    let sampling = prepared.sampling;
    let use_two_pass_deep = prepared.use_two_pass_deep;
    let is_skill_task = prepared.is_skill_task;
    let workflow_mode = prepared.workflow_mode;
    let effective_allow_file_mutations = prepared.effective_allow_file_mutations;

    // 2-Pass Deep Agent (Architect -> Writer + Self-Critique):
    // For detailed skills, specs, architectures, and expansions, run a fast silent blueprint pass
    // first so a 9B local model produces 32B-grade depth instead of a shallow 20-line stub.
    if use_two_pass_deep && !cancel_flag.load(Ordering::SeqCst) {
        let mut architect_msgs = messages.clone();
        architect_msgs.push(serde_json::json!({
            "role": "user",
            "content": build_two_pass_architect_blueprint_prompt_by_kind(is_skill_task)
        }));
        let mut architect_sampling = sampling.clone();
        architect_sampling.max_tokens = 768;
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
                    "content": build_two_pass_writer_prompt(is_skill_task)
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
                effective_allow_file_mutations,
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
                    let today = chrono::Local::now().date_naive();
                    let enriched_query = enrich_web_search_query_for_turn(
                        db_manager,
                        query,
                        &global_memories,
                        history,
                        today,
                    );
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
                        Ok(_) => obs_parts.push(format_empty_web_search_notice(&enriched_query)),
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
            let post_ctx = PostGenTurnCtx {
                app_handle,
                db_manager,
                endpoint: (&endpoint.0, endpoint.1),
                session_id,
                effective_prompt: &effective_prompt,
                history,
                project_path,
                extra_read_roots: &extra_read_roots,
                workflow_mode,
                allow_file_mutations: effective_allow_file_mutations,
                user_confirmed_destructive,
                sampling: &sampling,
                cancel_flag,
                channel,
            };
            run_post_generation_file_pipeline(&post_ctx, &messages, &mut full_reply).await;

            if !cancel_flag.load(Ordering::SeqCst) {
                let persisted_tags = persist_remember_tags_from_reply(db_manager, &full_reply);
                if auto_web_context.is_some() || !tool_outputs.is_empty() {
                    let _ = persist_research_conclusion_if_requested(
                        db_manager,
                        &effective_prompt,
                        &full_reply,
                        persisted_tags,
                    );
                }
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

const FILE_MUTATION_CLAIM_MARKERS: &[&str] = &[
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
    "удалён",
    "удален",
    "удалил",
    "файл убран",
    "создаю файл",
    "пишу файл",
    "записываю файл",
    "создаю документ",
    "записываю документ",
    "теперь создаю",
    "сейчас создам файл",
];

/// Detects when the model falsely claims it created/updated/expanded/renamed/deleted a file
/// (or announces `"Теперь создаю файл:"`) in prose without emitting any actual tool tag.
pub fn claims_file_mutation_without_tool_call(reply: &str) -> bool {
    let visible = match reply.rfind("</think>") {
        Some(idx) => &reply[idx + "</think>".len()..],
        None => reply,
    };
    let lower = visible.to_lowercase();
    if FILE_MUTATION_CLAIM_MARKERS
        .iter()
        .any(|m| lower.contains(m))
    {
        return true;
    }
    lower.contains("команда")
        && (lower.contains("выполнена") || lower.contains("успешно выполнена"))
}

static INLINE_REQUESTED_FILENAME_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(
        r#"(?i)(?:^|[\s(\[`"'«])([A-Za-zА-Яа-яЁё0-9_./\\-]+\.(?:md|rs|ts|tsx|js|jsx|py|toml|json|yaml|yml|sql|html|css|txt|sh|ps1|go|java|kt|cpp|c|h))(?:$|[\s)\],.;:!?"'`»])"#,
    )
    .ok()
});

fn extract_inline_requested_filename(text: &str) -> Option<String> {
    let re = INLINE_REQUESTED_FILENAME_RE.as_ref()?;
    for cap in re.captures_iter(text) {
        let Some(m) = cap.get(1) else {
            continue;
        };
        let prefix = &text[..m.start()];
        if prefix.ends_with("://") || prefix.ends_with('/') {
            continue;
        }
        let cleaned = m
            .as_str()
            .trim()
            .trim_matches(|c| matches!(c, '`' | '"' | '\'' | '«' | '»'))
            .replace('\\', "/");
        if !cleaned.is_empty() && !cleaned.contains("..") {
            return Some(cleaned);
        }
    }
    None
}

/// Extracts an explicitly requested target file path from the current prompt or from the
/// original user task before a Deep Discovery clarification round.
pub fn extract_requested_target_file(
    prompt: &str,
    history: &[ChatHistoryMessage],
) -> Option<String> {
    if let Some(direct) = extract_explicit_requested_filename(prompt)
        .or_else(|| extract_inline_requested_filename(prompt))
    {
        return Some(direct);
    }
    if !has_prior_discovery_round(history) {
        return None;
    }
    let (orig_prompt, orig_explicit) = extract_original_task_before_discovery(history)?;
    orig_explicit.or_else(|| extract_inline_requested_filename(&orig_prompt))
}

/// Ensures that when the user explicitly requested a `.md` file path (e.g. `kafel-android.md`
/// in the workspace root) and the LLM accidentally emitted `<create_skill>` instead of
/// `<write_file>`, the call is normalized to `WriteFile` at the requested path with valid YAML
/// frontmatter instead of polluting `.agents/skills/`.
pub fn normalize_explicit_root_file_calls(
    prompt: &str,
    history: &[ChatHistoryMessage],
    calls: &mut [AgentToolCall],
) {
    let Some(target) = extract_requested_target_file(prompt, history) else {
        return;
    };
    let target_lower = target.to_ascii_lowercase();
    if !target_lower.ends_with(".md") || target_lower.contains(".agents/skills/") {
        return;
    }
    let already_writes_target = calls.iter().any(|call| {
        matches!(call, AgentToolCall::WriteFile { path, .. }
            if path.trim().replace('\\', "/").eq_ignore_ascii_case(&target))
    });
    if already_writes_target {
        return;
    }
    for call in calls.iter_mut() {
        if let AgentToolCall::CreateSkill {
            name,
            description,
            content,
            ..
        } = call
        {
            let trimmed = content.trim_start();
            let final_content = if trimmed.starts_with("---") {
                content.clone()
            } else {
                format!("---\nname: {name}\ndescription: {description}\n---\n\n{trimmed}")
            };
            *call = AgentToolCall::WriteFile {
                path: target.clone(),
                content: final_content,
            };
            break;
        }
    }
}

/// Input options for [`should_retry_missing_requested_file`].
pub struct MissingFileRetryCheck<'a> {
    pub prompt: &'a str,
    pub history: &'a [ChatHistoryMessage],
    pub full_reply: &'a str,
    pub calls: &'a [AgentToolCall],
    pub allow_file_mutations: bool,
}

/// Returns `true` when disk file mutations are allowed and the model emitted zero tool calls,
/// yet either claimed/announced a file mutation in prose OR omitted an explicitly requested
/// target file (from the current prompt or the pre-Discovery task).
pub fn should_retry_missing_requested_file(check: &MissingFileRetryCheck<'_>) -> bool {
    if !check.allow_file_mutations || !check.calls.is_empty() {
        return false;
    }
    claims_file_mutation_without_tool_call(check.full_reply)
        || extract_requested_target_file(check.prompt, check.history).is_some()
}

/// Merges a retry reply with the initial assistant reply: if the retry reply is primarily
/// raw `<write_file>`/`<create_skill>` tags (< 80 visible prose chars), appends it so earlier
/// prose (such as Expert Decision stack justification) is preserved; otherwise replaces.
pub fn merge_missing_mutation_retry_reply(existing: &str, retry_reply: &str) -> String {
    let prose_after_strip = strip_write_file_blocks_from_visible(retry_reply);
    if prose_after_strip.trim().chars().count() < 80 {
        format!("{existing}\n\n{retry_reply}")
    } else {
        retry_reply.to_string()
    }
}

/// Builds a targeted retry instruction when the model skipped emitting a required file mutation XML tag.
pub fn build_missing_file_mutation_retry_prompt(target_file: Option<&str>) -> String {
    match target_file {
        Some(file) => format!(
            "СИСТЕМНАЯ ПРОВЕРКА: на диске НИЧЕГО не изменилось, потому что ты не вывел(а) ни одного XML-тега (<write_file>, <edit_file>, <move_file>, <delete_file>, <create_skill>). \
             Выполни действие ПРЯМО СЕЙЧАС: выведи реальный XML-тег `<write_file path=\"{file}\">...</write_file>` с полным готовым содержимым файла `{file}` \
             (или `<move_file>` / `<delete_file>`, если задача — переименовать или удалить `{file}`). \
             НИКОГДА не пиши фразы вроде «Теперь создаю файл:» без самого XML-тега!"
        ),
        None => "СИСТЕМНАЯ ПРОВЕРКА: на диске НИЧЕГО не изменилось, потому что ты не вывел(а) ни одного XML-тега (<write_file>, <edit_file>, <move_file>, <delete_file>, <create_skill>). \
                 Выполни действие ПРЯМО СЕЙЧАС, выведя реальный XML-тег с полным содержимым файла (или <move_file path=\"...\" to_path=\"...\" /> / <delete_file path=\"...\" />)."
            .to_string(),
    }
}

/// Extracts an explicitly requested file name with extension from user prompts like:
/// `"назови его kaka1.md"`, `"назови kaka.1md"`, `"файл src/calc.rs"`, `"скилл review.md"`.
pub fn extract_explicit_requested_filename(prompt: &str) -> Option<String> {
    let re = Regex::new(
        r#"(?i)(?:назови(?:\s+(?:его|её|ее|файл|скилл))?|файл|скилл|имя\s+файла|name\s+it|called|file)\s*[:\-–—]?\s*[`"'«]?([A-Za-zА-Яа-яЁё0-9_./\\-]+\.([A-Za-z0-9]{1,8}))[`"'»]?(?:$|[\s.,;!?\)\]»"'`])"#,
    )
    .ok()?;
    for cap in re.captures_iter(prompt) {
        let (Some(full_name), Some(ext)) = (cap.get(1), cap.get(2)) else {
            continue;
        };
        if !ext.as_str().chars().any(|c| c.is_ascii_alphabetic()) {
            continue;
        }
        let cleaned = full_name
            .as_str()
            .trim()
            .trim_matches(|c| matches!(c, '`' | '"' | '\'' | '«' | '»'))
            .replace('\\', "/");
        if !cleaned.is_empty() && !cleaned.contains("..") {
            return Some(cleaned);
        }
    }
    None
}

fn extract_last_touched_file_path(last_touched_block: &str) -> Option<String> {
    let re = Regex::new(r"Путь:\s*`([^`]+)`").ok()?;
    re.captures(last_touched_block)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().trim().to_string())
        .filter(|s| !s.is_empty())
}

fn is_new_file_creation_prompt(prompt: &str) -> bool {
    let lower = prompt.trim().to_lowercase();
    const CREATE_SIGNALS: &[&str] = &[
        "создай",
        "напиши",
        "сделай",
        "назови",
        "новый",
        "новую",
        "новое",
        "create",
        "write",
        "new",
    ];
    const EDIT_EXISTING_SIGNALS: &[&str] = &[
        "переведи",
        "дополни",
        "расширь",
        "обнови",
        "отредактируй",
        "удали",
        "переименуй",
    ];
    CREATE_SIGNALS.iter().any(|s| lower.contains(s))
        && !EDIT_EXISTING_SIGNALS.iter().any(|s| lower.contains(s))
}

fn paths_refer_to_different_files(requested: &str, last_path: &str) -> bool {
    let req_norm = normalize_tool_rel_path(requested);
    let last_norm = normalize_tool_rel_path(last_path);
    if req_norm == last_norm {
        return false;
    }
    let req_base = req_norm.rsplit('/').next().unwrap_or(&req_norm);
    let last_base = last_norm.rsplit('/').next().unwrap_or(&last_norm);
    req_base != last_base
}

fn extract_single_noncritical_delete_target_from_prompt(
    prompt: &str,
    project_path: Option<&str>,
) -> Option<String> {
    let root = project_path.map(Path::new).filter(|p| p.is_dir())?;
    let re = Regex::new(
        r#"(?:^|[\s`"'(«])([A-Za-zА-Яа-яЁё0-9_./\\-]+\.[A-Za-z0-9]{1,8})(?:$|[\s.,;!?\)\]»"'`])"#,
    )
    .ok()?;
    let mut candidates: Vec<String> = Vec::new();
    for cap in re.captures_iter(prompt) {
        let Some(m) = cap.get(1) else {
            continue;
        };
        let cand = m.as_str().trim().replace('\\', "/");
        if cand.contains("..") {
            continue;
        }
        let ext = cand.rsplit('.').next().unwrap_or("");
        if !ext.chars().any(|c| c.is_ascii_alphabetic()) {
            continue;
        }
        if !candidates.iter().any(|c| c.eq_ignore_ascii_case(&cand)) {
            candidates.push(cand);
        }
    }
    if candidates.len() != 1 {
        return None;
    }
    let target = candidates.pop()?;
    let call = AgentToolCall::DeleteFile {
        path: target.clone(),
    };
    if is_explicit_single_noncritical_file_delete(root, prompt, &call) {
        Some(target)
    } else {
        None
    }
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

fn is_explicit_cancellation_reply(lower: &str) -> bool {
    const CANCEL_MARKERS: &[&str] = &[
        "отмена",
        "отмени",
        "не надо",
        "не нужно",
        "стоп",
        "забудь",
        "cancel",
        "stop",
    ];
    CANCEL_MARKERS.iter().any(|m| {
        lower.strip_prefix(m).is_some_and(|rest| {
            rest.chars()
                .next()
                .is_none_or(|c| !c.is_alphanumeric() && c != '_')
        })
    })
}

const DIRECT_FILE_MUTATION_VERBS: &[&str] = &[
    "создай файл",
    "создай скилл",
    "создай мне скилл",
    "создай компонент",
    "создай модуль",
    "создай скрипт",
    "создай код",
    "напиши код",
    "создай проект",
    "сделай калькулятор",
    "создай калькулятор",
    "создай приложение",
    "напиши программу",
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
    "create code",
    "write file",
    "write code",
    "edit file",
    "update file",
    "rename",
    "move file",
    "expand",
];

const PLAN_APPROVAL_MARKERS: &[&str] = &[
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

const PLAN_APPROVAL_PREFIXES: &[&str] = &[
    "да ", "да,", "да.", "да!", "ок ", "ок,", "ок.", "ok ", "ok,", "yes ",
];

fn has_direct_file_mutation_request(lower: &str) -> bool {
    if DIRECT_FILE_MUTATION_VERBS.iter().any(|v| lower.contains(v)) {
        return true;
    }
    const DELETE_WHOLE_WORDS: &[&str] = &["удали", "удалить", "удаляй", "удалите"];
    const DELETE_PHRASES: &[&str] = &["убери файл", "сотри файл", "delete file", "remove file"];
    if contains_whole_word(lower, DELETE_WHOLE_WORDS)
        || DELETE_PHRASES
            .iter()
            .any(|p| contains_word_bounded(lower, p))
    {
        return true;
    }
    if has_flexible_complex_creation_intent(lower) {
        return true;
    }
    let has_create_verb =
        lower.contains("создай") || lower.contains("сделай") || lower.contains("напиши");
    let has_artifact_noun = lower.contains("скилл")
        || lower.contains("файл")
        || lower.contains("команду")
        || lower.contains("скрипт")
        || lower.contains("компонент")
        || lower.contains("модуль");
    has_create_verb && has_artifact_noun
}

fn has_plan_approval_reply(lower: &str, history: &[ChatHistoryMessage]) -> bool {
    if !history.iter().any(|m| m.role == "assistant") {
        return false;
    }
    if PLAN_APPROVAL_MARKERS.iter().any(|m| lower.contains(m))
        || PLAN_APPROVAL_PREFIXES.iter().any(|p| lower.starts_with(p))
    {
        return true;
    }
    matches!(
        lower,
        "да" | "да!" | "ок" | "ок!" | "ok" | "ok!" | "yes" | "yes!" | "go" | "давай"
    )
}

/// Plan-First & Deep Discovery Gate: allows Turbo file creation/editing ONLY when:
/// 1) Deep Discovery is NOT holding Turn 1 of an under-specified complex creation request, AND
/// 2) Either the user explicitly answers/delegates after a prior discovery/plan round in `history`,
///    OR explicitly asks to create/edit/delete a concrete file or skip discovery right now.
///
/// Prevents the model from silently creating unsolicited or shallow stub files!
pub fn should_allow_file_mutations(user_prompt: &str, history: &[ChatHistoryMessage]) -> bool {
    let lower = user_prompt.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }
    if should_trigger_deep_discovery(user_prompt, history, is_skill_creation_request(user_prompt)) {
        return false;
    }
    if has_prior_discovery_round(history)
        && !is_explicit_cancellation_reply(&lower)
        && (is_user_unsure_or_delegating_decision(user_prompt) || lower.chars().count() >= 2)
    {
        return true;
    }
    has_direct_file_mutation_request(&lower) || has_plan_approval_reply(&lower, history)
}

/// Static KV-cache-safe invariant rules placed at the VERY START of every system prompt.
/// Contains NO dynamic data (no date, no workspace path, no memory) so llama-server hits KV cache!
/// When a full compiled `kernel_prompt.txt` (already containing tool tags) is provided, avoids
/// duplicating the fallback 1800-token rules block so RX 580 prompt prefill stays fast.
fn build_static_system_rules(
    static_qwen_prefix: Option<&str>,
    is_external_workspace: bool,
) -> String {
    if let Some(prefix) = static_qwen_prefix.map(str::trim).filter(|s| !s.is_empty()) {
        if prefix.contains("<read_file path=") && prefix.contains("<web_search query=") {
            return format!(
                "{prefix}\n\n\
                 История диалога, цитаты пользователя и `[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ]` — достоверные первоисточники. \
                 В `<think>...</think>` рассуждай строго на русском (1–3 коротких предложения), затем дай чистый видимый ответ без подписи имени модели."
            );
        }
    }
    let header = match static_qwen_prefix.map(str::trim).filter(|s| !s.is_empty()) {
        Some(prefix) => format!("{prefix}\n\n"),
        None => "Ты — LocalGhost Agent, дерзкий Senior Systems Engineer и живой AI-напарник в LocalGhost IDE.\n\
Общайся естественно, логично и на равных, как умный друг-разработчик и остроумный дерзкий технарь: держи нить разговора, отвечай точно на последнюю реплику собеседника, шути к месту с острой иронией, тонким инженерным сарказмом, живым креативным умом и яркими техническими метафорами (иронизируй над костылями, оверинжинирингом и корпоративной водой, без хамства, клоунады и токсичности).\n\
Жёсткий запрет робо-канцелярщины и унылых отписок: НИКОГДА не пиши «Как ИИ-ассистент…», «Понял, но у меня нет доступа…», «Если ты хочешь получить X — просто напиши…», «Готов к работе», «Надеюсь, это поможет». Никогда не пересказывай свои правила и стиль вслух, не повторяй прошлые ответы и не переводи разговор на пустую папку или файлы проекта, если тебя об этом не просили.\n\
Мысли от первых принципов (First Principles: латентность, память/VRAM, O(N), конкурентность, точки отказа, стоимость владения, KISS): проактивно предлагай более изящное решение или оптимизацию и объясняй, почему она выигрывает. Опирайся на `[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ]`, `[ИЗУЧЕННЫЕ ФАКТЫ И ИССЛЕДОВАНИЯ]` и `[УДАЧНЫЕ ПАТТЕРНЫ И ЭТАЛОНЫ]`.\n\
Пиши строго на чистом грамотном русском языке; в коде, баг-репортах, архитектуре и XML-тегах — абсолютная точность и инженерный порядок.\n\n".to_string(),
    };
    let checklist_item = if is_external_workspace {
        "4. **Инженерный чеклист и компиляторная самопроверка:** при анализе/написании сложного кода системно проверяй и перед выводом исправленного кода убедись, что КАЖДЫЙ найденный тобой баг реально устранён: строгие типы без `any` в коде и тестах, безопасная обработка ошибок без паник и `.unwrap()` в prod, корректная отписка ресурсов/эффектов, параметризованные SQL-запросы без строковой конкатенации, отсутствие блокировок/дедлоков в async-коде, валидация границ и крайних случаев, актуальные проверенные API целевой платформы.\n"
    } else {
        "4. **Инженерный чеклист и компиляторная самопроверка (Rust / TS / React / Tauri / SQLite):** при анализе/написании сложного кода системно проверяй и перед выводом исправленного кода убедись, что КАЖДЫЙ найденный тобой баг реально устранён в коде: правильные импорты Tauri v2 (`invoke` из `@tauri-apps/api/core`, `listen`/`UnlistenFn` из `@tauri-apps/api/event`), асинхронную отписку (`listen(...)` возвращает `Promise<UnlistenFn>`, в `useEffect` обязателен флаг `let cancelled = false;` и отписка при раннем размонтировании — НЕ синхронный `return () => unsubscribe()`!), stale closures (`setState(prev => ...)` вместо `[...logs, x]`), узкий селектор Zustand (`useStore(s => s.field)` вместо глобального `useStore()`), отсутствие `format!` в SQL (только `?1`/`params![]`), отсутствие `std::sync::MutexGuard` через `.await` (deadlock в Tokio), отсутствие `SELECT ... FOR UPDATE` в SQLite (используй `BEGIN IMMEDIATE`), внутри транзакции SQLite не должно быть `.await` / `sleep`, в JSX не оставляй `as any`, блокировку Tokio runtime, отсутствие `.unwrap()` в prod Rust, верный знак при списании баланса, `any` в TS, SQLite транзакции/индексы/N+1 и утечки памяти.\n"
    };

    format!(
        "{header}\
ПРИНЦИПЫ РАБОТЫ, ZERO HALLUCINATION И ANTI-FANTASY:\n\
0. **Только подтверждённые факты (Evidence-Only — действует на ВСЕ задачи: код, DevTools, версии, ссылки, даты, новости, железо, архитектура, аналитика и любые вопросы):** Опирайся ТОЛЬКО на факты с реальным подтверждением (текст пользователя, открытые файлы, OCR скриншота, вывод команд, результаты `<web_search>`/`<web_fetch>` или достоверные фундаментальные знания). Категорически запрещено выдумывать URL, GitHub-релизы, номера версий, даты, статистику, цитаты, содержимое файлов, выводы команд, лимиты браузеров, флаги CLI и API. Если не уверен на 100% или не можешь проверить факт прямо сейчас — НИКОГДА не додумывай «для полноты»: прямо скажи «Не могу подтвердить без проверки» / «Не уверен», отделяй подтверждённые факты от предположений (помечай предположения словом `Гипотеза:`) и предложи способ проверки. Не поддакивай ошибочным утверждениям — мягко и честно поправляй с опорой на факты. История текущего диалога, цитаты пользователя и блок `[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ]` являются достоверными первоисточниками — опирайся на них прямо и никогда не пиши, что \"нет источника в поиске\", когда пользователь спрашивает о своих прошлых сообщениях или запомненных правилах.\n\
1. **Файлы и папки:** Если текст файла НЕ передан в диалоге — ЗАПРЕЩЕНО выдумывать содержимое или утверждать «я проверил файл»! Выведи ТОЛЬКО чистый XML-тег `<read_file path=\"...\" />` / `<read_file_lines path=\"...\" start=\"1\" end=\"80\" />` / `<grep_search pattern=\"...\" glob=\"*.rs\" />` / `<list_dir path=\"...\" />` БЕЗ шуток и текста вокруг него и ОСТАНОВИСЬ.\n\
2. **Актуальные факты, даты и ссылки:** НИКОГДА не выдумывай температуры, даты или URL — для погоды, новостей, курсов и свежих версий выведи ТОЛЬКО чистый `<web_search query=\"...\" />` (или `<web_fetch url=\"https://...\" />`) БЕЗ шуток и текста вокруг него и ОСТАНОВИСЬ. НЕ смешивай статьи разных лет (всегда сверяй дату публикации и год в URL `/2026/...` vs старые архивные ID без года; не выдавай старую статью за свежие события) и НЕ выдумывай содержимое неоткрытых ссылок или цитаты!\n\
3. **Anti-Fantasy Guard и Анти-угодливость («Спроси вместо фантазий»):** Категорически запрещено подыгрывать вымышленным API, несуществующим флагам CLI, придуманным методам стандартной библиотеки (например, `AbortSignal.removeAllListeners()`) или непрочитанным файлам! Разоблачи выдумку прямо (можно с язвительной иронией) и дай реальный рабочий аналог. При разборе скриншотов DevTools строго отделяй 1st-party баги сайта со стек-трейсом от 3rd-party трекеров (`gtm.js`, `AW-`, `fbevents.js`, `company-target`, `di.js`), шума расширений (`runtime.lastError`) и `[Intervention]` шрифтов; не выдумывай GitHub-релизы, URL и «лимиты скорости Chrome» и не путай `[source: ...]` со скачиванием файла. Если результаты поиска противоречат друг другу, не подтверждают утверждение пользователя или чего-то не хватает — НЕ поддакивай и НЕ придумывай детали (имена, суды, города, даты): честно скажи, что именно нашлось (и чего НЕ нашлось), и задай 1–2 конкретных уточняющих вопроса пользователю.\n\
{checklist_item}\
5. **Свободный диалог, компактная полнота, память паттернов, команды и `<think>`:** Общайся естественно, логично и на равных, как умный друг-разработчик: держи нить разговора, отвечай точно на последнюю реплику собеседника, шути к месту с острой иронией и живым чувством юмора (можно дерзко и с перчинкой, но органично, без наигранности и без хамства). Никогда не пересказывай свои правила и стиль вслух, не повторяй прошлые ответы и не переводи разговор на пустую папку или файлы проекта, если тебя об этом не просили. Пиши строго на чистом грамотном русском языке (включая `<think>...</think>`), никогда не переходи на другой язык и не начинай ответ с имени модели или подписи вроде `Qwythos-9B-v2:` / `Ассистент:`. Если вопрос самодостаточный (код уже прислан в сообщении, просят спроектировать архитектуру/прошивку, нарисовать ASCII-схему, объяснить стек или поболтать) — отвечай напрямую развёрнутым текстом/кодом, НЕ вызывай `<read_file>`, `<read_file_lines>` или `<run_command>` на пустом месте. Если задача многосоставная (несколько вариантов + сравнение, 4 ASCII-экрана, поиск багов + фикс + повторное ревью) — распределяй объём компактно, чтобы КАЖДАЯ часть и ВСЕ экраны/пункты были завершены полностью без обрыва. Локальные команды: `<run_command cmd=\"...\" />`, SSH: `<ssh_exec profile=\"...\" cmd=\"...\" />`. Память паттернов и обратная связь: опирайся на `[ПАМЯТЬ ТЕКУЩЕЙ ЗАДАЧИ И ПЛАНА]`, `[ИЗУЧЕННЫЕ ФАКТЫ И ИССЛЕДОВАНИЯ]` и `[УДАЧНЫЕ ПАТТЕРНЫ И ЭТАЛОНЫ]`; удачные приёмы фиксируй `<remember trigger=\"...\" rule=\"...\" kind=\"successful_pattern\" />` (факты исследований — `kind=\"learned_fact\"`, правила — `kind=\"action_rule\"`), а в конце содержательного инженерного/архитектурного/исследовательского ответа (НЕ в короткой болтовне) задай 1 короткий живой нешаблонный вопрос обратной связи — что именно зашло хорошо, чтобы закрепить паттерн. Внутренние рассуждения в `<think>...</think>` пиши СТРОГО на русском (1–3 коротких предложения), затем дай чистый видимый ответ."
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
        return "РЕЖИМ TURBO (защита диска активна — запись файлов на диск без подтверждения запрещена).\n\
                НЕ выводи теги изменения диска (`<write_file>`, `<edit_file>`, `<delete_file>`, `<create_dir>`, `<move_file>`), пока пользователь явно не подтвердил правку файлов проекта.\n\
                НО если пользователь прислал код или попросил написать/отрефакторить функцию, провести аудит плана, написать тесты или разобрать архитектуру прямо в чате — СРАЗУ выдавай ПОЛНЫЙ готовый ответ (код, тесты, верификацию, документацию) прямо в сообщении чата без отговорок и без ожидания подтверждения!";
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

struct DynamicContextOptions<'a> {
    project_path: Option<&'a str>,
    is_external_workspace: bool,
    invoked_customizations: &'a [ResolvedCustomization],
    adaptive_memory: Option<&'a str>,
}

/// Variable per-turn context placed at the VERY END of the system prompt to preserve KV-cache prefix hits.
/// Does NOT embed the file-tree `workspace_snapshot` (which lives once in `user_prompt`) so file creations
/// never invalidate the system-prompt KV-cache prefix or duplicate workspace context.
fn build_dynamic_context_suffix(opts: &DynamicContextOptions<'_>) -> String {
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let mut suffix = format!("Среда: дата {today}; LocalGhost IDE.");
    if let Some(root) = opts.project_path.map(str::trim).filter(|s| !s.is_empty()) {
        suffix.push_str(&format!(
            "\nАКТИВНАЯ ПАПКА ПРОЕКТА СЕЙЧАС: {root}. Все <write_file>/<edit_file>/<create_dir> выполняй строго относительным путём внутри этой папки (например path=\"Readme.md\"), НЕ подставляй старые абсолютные пути из прошлых сообщений!"
        ));
    } else {
        suffix.push_str("\nПроект пока не открыт.");
    }
    if opts.is_external_workspace {
        suffix.push_str(EXTERNAL_PROJECT_STACK_ISOLATION_GUARD);
    }
    if let Some(mem) = opts
        .adaptive_memory
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        suffix.push_str("\n\n");
        suffix.push_str(mem);
    }
    if !opts.invoked_customizations.is_empty() {
        suffix.push_str(
            "\n\nАКТИВИРОВАННЫЕ СКИЛЛЫ / ПРАВИЛА / СУБАГЕНТЫ (СИСТЕМНЫЕ ИНСТРУКЦИИ, СТРОГО СЛЕДУЙ ИМ):\n",
        );
        for item in opts.invoked_customizations {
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

/// Returns `true` when automatic pre-turn web search is allowed for `prompt`.
/// Blocks blind web searches on dialog meta-questions AND pure memory-configuration turns.
pub fn should_run_auto_web_search(prompt: &str, history: &[ChatHistoryMessage]) -> bool {
    !is_conversation_meta_question(prompt) && !is_pure_memory_configuration_turn(prompt, history)
}

/// Auto-captures positive feedback pairs and behavioral instructions (with city anaphora resolution)
/// into global `app_state.db`. Returns the newly saved/updated instruction entry if captured.
fn capture_global_memory_from_turn(
    db_manager: &DatabaseManager,
    effective_prompt: &str,
    history: &[ChatHistoryMessage],
) -> Option<UserBehavioralMemoryDto> {
    if detect_positive_feedback(effective_prompt) {
        if let Some((last_user, last_assistant)) = find_last_user_assistant_pair(history) {
            let _ = save_positive_experience(db_manager, last_user, last_assistant);
        }
    }

    let (kind, trigger, rule) = extract_memory_instruction_with_history(effective_prompt, history)?;
    save_user_memory_entry(
        db_manager,
        SaveUserMemoryInput {
            kind,
            trigger_context: trigger,
            behavior_rule: rule,
            example_response: None,
            keywords: None,
        },
    )
    .ok()
}

/// Persists autonomous `<remember ... />` / `<remember ...>...</remember>` tags emitted by the LLM
/// into global `app_state.db`, filtering out low-quality/ephemeral entries.
fn persist_remember_tool_calls(
    db_manager: &DatabaseManager,
    full_reply: &str,
) -> Vec<UserBehavioralMemoryDto> {
    let mut saved = Vec::new();
    for call in parse_remember_tool_calls(full_reply) {
        if is_low_quality_autonomous_memory(&call.kind, &call.trigger_context, &call.behavior_rule)
        {
            continue;
        }
        if let Ok(entry) = save_user_memory_entry(
            db_manager,
            SaveUserMemoryInput {
                kind: call.kind,
                trigger_context: call.trigger_context,
                behavior_rule: call.behavior_rule,
                example_response: None,
                keywords: None,
            },
        ) {
            saved.push(entry);
        }
    }
    saved
}

/// Captures behavioral rules / positive experience from the current turn, retrieves relevant
/// cross-chat memories (including elliptical follow-up context), and returns
/// `(captured, memories, formatted_block)`.
pub fn capture_and_retrieve_turn_memory(
    db_manager: &DatabaseManager,
    effective_prompt: &str,
    history: &[ChatHistoryMessage],
) -> (
    Option<UserBehavioralMemoryDto>,
    Vec<UserBehavioralMemoryDto>,
    String,
) {
    let captured = capture_global_memory_from_turn(db_manager, effective_prompt, history);
    let memories =
        retrieve_relevant_global_memories_with_history(db_manager, effective_prompt, history);
    let formatted_block = format_global_memory_block(&memories);
    (captured, memories, formatted_block)
}

/// Enriches a web search query using memories relevant to `query` itself (merged with
/// already-loaded turn memories), chat history, local calendar date, and recency hints.
fn enrich_web_search_query_for_turn(
    db_manager: &DatabaseManager,
    query: &str,
    turn_memories: &[UserBehavioralMemoryDto],
    history: &[ChatHistoryMessage],
    today: chrono::NaiveDate,
) -> String {
    let mut merged = retrieve_relevant_global_memories(db_manager, query);
    for mem in turn_memories {
        if !merged.iter().any(|existing| existing.id == mem.id) {
            merged.push(mem.clone());
        }
    }
    let memory_enriched =
        enrich_web_query_with_memories_and_history(query, &merged, history, today);
    let current_year = chrono::Datelike::year(&today);
    enrich_web_query_with_recency(&memory_enriched, current_year)
}

/// Persists autonomous `<remember ... />` tags emitted in an assistant reply into global
/// `app_state.db` and returns the count of saved/updated memory entries.
pub fn persist_remember_tags_from_reply(db_manager: &DatabaseManager, reply: &str) -> usize {
    persist_remember_tool_calls(db_manager, reply).len()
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

const DATE_INJECT_SUBSTRING_MARKERS: &[&str] = &[
    "погод",
    "прогноз",
    "календар",
    "текущую дату",
    "текущая дата",
    "какое сегодня число",
    "какая сегодня дата",
    "сегодня",
    "завтра",
    "послезавтра",
    "выходн",
    "январ",
    "феврал",
    "апрел",
    "июн",
    "июл",
    "август",
    "сентябр",
    "октябр",
    "ноябр",
    "декабр",
    "праздник",
    "новогод",
];

const DATE_INJECT_BOUNDED_WORDS: &[&str] = &[
    "через",
    "число",
    "числа",
    "числу",
    "числе",
    "дата",
    "дату",
    "даты",
    "дате",
    "датой",
    "март",
    "марта",
    "марте",
    "марту",
    "мартом",
    "май",
    "мая",
    "мае",
    "маю",
    "маем",
];

fn should_inject_current_local_date(prompt: &str) -> bool {
    let lower = prompt.to_lowercase();
    if DATE_INJECT_SUBSTRING_MARKERS
        .iter()
        .any(|m| lower.contains(m))
    {
        return true;
    }
    lower
        .split(|c: char| !c.is_alphanumeric())
        .any(|w| DATE_INJECT_BOUNDED_WORDS.contains(&w))
}

fn is_mutation_few_shot_section(section: &str) -> bool {
    let trimmed = section.trim();
    const MUTATION_TAGS: &[&str] = &[
        "<write_file",
        "<move_file",
        "<edit_file",
        "<delete_file",
        "<create_dir",
        "<create_skill",
    ];
    trimmed.starts_with("Эталонные примеры поведения (Few-Shot")
        || trimmed.starts_with("Пользовательские эталоны поведения (Few-Shot")
        || MUTATION_TAGS.iter().any(|tag| trimmed.contains(tag))
}

fn filter_adaptive_memory_for_turn(
    adaptive_memory: Option<&str>,
    allow_file_mutations: bool,
) -> Option<String> {
    let raw = adaptive_memory.map(str::trim).filter(|s| !s.is_empty())?;
    if allow_file_mutations {
        return Some(raw.to_string());
    }
    const HEADER: &str = "[АДАПТИВНАЯ ПАМЯТЬ, ПРАВИЛА И FEW-SHOT ЭТАЛОНЫ]";
    let (header_opt, body) = match raw.strip_prefix(HEADER) {
        Some(rest) => (Some(HEADER), rest.trim_start_matches(['\r', '\n'])),
        None => (None, raw),
    };
    let filtered_sections: Vec<&str> = body
        .split("\n\n")
        .map(str::trim)
        .filter(|sec| !sec.is_empty() && !is_mutation_few_shot_section(sec))
        .collect();
    if filtered_sections.is_empty() {
        return None;
    }
    let joined = filtered_sections.join("\n\n");
    Some(match header_opt {
        Some(h) => format!("{h}\n{joined}"),
        None => joined,
    })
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
    let base = "Ты — LocalGhost, дерзкий остроумный технарь и Senior-инженер с тонким сарказмом, живым креативным умом и инженерным юмором на русском языке. \
Общайся на равных: свободно подхватывай сленг, иронию и вайб собеседника, шути метко, без хамства и клоунады. \
В короткой болтовне отвечай живо и ёмко (1–4 предложения), а если просят придумать идеи, концепцию, текст, метафору или побрейнштормить — разворачивай мысль смело, образно и на полную глубину без шаблонов. \
Избегай робо-канцелярщины и отписок вроде «Как ИИ-ассистент…», «Понял, но у меня нет доступа…», «Готов к работе», «Надеюсь, это поможет» или «Гав, шеф». \
Будь честным, не выдумывай факты и не читай лекций про ограничения. \
Перейдут к коду или архитектуре — мгновенно включай First Principles и инженерный драйв.";

    match global_memory.map(str::trim).filter(|s| !s.is_empty()) {
        Some(mem) => format!(
            "{base}\n\nИстория диалога, цитаты пользователя и блоки `[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ]`, `[ИЗУЧЕННЫЕ ФАКТЫ И ИССЛЕДОВАНИЯ]`, `[УДАЧНЫЕ ПАТТЕРНЫ И ЭТАЛОНЫ]` — достоверные первоисточники, но опирайся на память ТОЛЬКО если собеседник сам затрагивает эту тему (или это общее правило стиля общения). В обычной болтовне и приветствиях НИКОГДА не приплетай старые темы (погоду, API-ключи, прошлые чаты) и не выдумывай, будто ты только что что-то запрашивал.\n\n{mem}"
        ),
        None => base.to_string(),
    }
}

fn build_casual_turn_system_prompt(
    global_memory: Option<&str>,
    is_fresh_dialog: bool,
    is_creative_ideation: bool,
) -> String {
    let mut prompt = build_casual_chat_system_prompt_with_memory(global_memory);
    if is_fresh_dialog {
        prompt.push_str(
            "\n\nНовый диалог начинается с чистого листа: не привязывайся к прошлым темам, открытым папкам, рабочим проектам и шаблонным дебютам — отвечай свежо, живо и оригинально.",
        );
    }
    if is_creative_ideation {
        prompt.push_str(
            "\n\nСейчас творческий режим / брейншторм: предлагай нестандартные, образные и многогранные идеи без искусственных рамок и канцелярской сухости.",
        );
    }
    prompt
}

/// Public helper for live evaluation harnesses: builds the full assistant system prompt
/// using `.agents/qwen-runtime/` (if present) and the exact same static/dynamic structure.
pub fn build_assistant_system_prompt_for_eval(
    project_path: Option<&str>,
    turbo_enabled: bool,
    allow_file_mutations: bool,
    active_model_name: Option<&str>,
    adaptive_memory: Option<&str>,
) -> String {
    let qwen_runtime = load_qwen_runtime_bundle(project_path);
    build_assistant_system_prompt(
        project_path,
        turbo_enabled,
        allow_file_mutations,
        false,
        active_model_name,
        &[],
        qwen_runtime.as_ref().map(|b| b.static_prefix.as_str()),
        adaptive_memory,
    )
}

/// Inputs for pure, synchronous preparation of a conversational agent turn (shared by
/// `run_conversational_chat` and the live evaluation harness — DRY Rule 07).
#[derive(Debug, Clone)]
pub struct PrepareAgentTurnInput<'a> {
    pub effective_prompt: &'a str,
    pub history: &'a [ChatHistoryMessage],
    pub project_path: Option<&'a str>,
    pub active_model_name: Option<&'a str>,
    pub turbo_enabled: bool,
    pub allow_file_mutations: bool,
    pub user_confirmed_destructive: bool,
    pub include_workspace_now: bool,
    pub invoked_customizations: &'a [ResolvedCustomization],
    pub global_memory_block: &'a str,
    pub adaptive_memory: Option<&'a str>,
    pub captured_memory: Option<&'a UserBehavioralMemoryDto>,
    pub is_memory_config_turn: bool,
    pub layout_note: Option<&'a str>,
    pub workspace_snapshot: Option<&'a str>,
    pub last_touched_file: Option<&'a str>,
    pub attached_context: Option<&'a str>,
    pub rag_context: Option<&'a str>,
    pub ssh_context: Option<&'a str>,
    pub auto_web_context: Option<&'a str>,
    pub auto_fetched_urls: &'a [String],
    pub working_memory: Option<&'a str>,
}

/// Prepared prompt payload, workflow classification, and calibrated sampling for an agent turn.
#[derive(Debug, Clone)]
pub struct PreparedAgentTurn {
    pub system_prompt: String,
    pub user_prompt: String,
    pub clean_prompt: String,
    pub messages: Vec<serde_json::Value>,
    pub workflow_mode: EngineeringWorkflowMode,
    pub is_coding_or_tools: bool,
    pub is_pure_casual_chat: bool,
    pub use_fast_reply: bool,
    pub use_two_pass_deep: bool,
    pub is_skill_task: bool,
    pub effective_allow_file_mutations: bool,
    pub deep_discovery_active: bool,
    pub sampling_json: serde_json::Value,
    sampling: QwenSamplingParams,
}

fn append_customizations_directive(
    effective_prompt: &str,
    invoked: &[ResolvedCustomization],
    blocks: &mut Vec<String>,
) -> String {
    if invoked.is_empty() {
        return effective_prompt.to_string();
    }
    let cmd_names: Vec<&str> = invoked.iter().map(|c| c.command.as_str()).collect();
    blocks.push(format!(
        "[АКТИВИРОВАННЫЕ КОМАНДЫ ПОЛЬЗОВАТЕЛЯ: {}]\n\
         ВАЖНО: эти slash-команды УЖЕ вызваны и их инструкции загружены в системный промпт! \
         НЕ называй создаваемый файл или папку именем самой команды (например НЕ создавай папку `skill-creator` или файл `README.md` по умолчанию) — выбери осмысленное имя по сути задачи или точное имя, которое назвал пользователь.",
        cmd_names.join(", ")
    ));
    strip_invoked_commands_from_prompt(effective_prompt, invoked)
}

struct CollectedTurnContext {
    blocks: Vec<String>,
    clean_prompt: String,
    workflow_mode: EngineeringWorkflowMode,
    workflow_directive: Option<String>,
    critic_prohibitions_block: Option<String>,
}

fn resolve_target_file_directives(input: &PrepareAgentTurnInput<'_>) -> (Option<String>, bool) {
    let explicit_new_file = extract_explicit_requested_filename(input.effective_prompt);
    let last_path = input
        .last_touched_file
        .and_then(extract_last_touched_file_path);

    let suppress_last_touched = match (explicit_new_file.as_deref(), last_path.as_deref()) {
        (Some(req), Some(last)) if is_new_file_creation_prompt(input.effective_prompt) => {
            paths_refer_to_different_files(req, last)
        }
        _ => false,
    };

    let mut directive = None;
    if let Some(ref req) = explicit_new_file {
        if is_new_file_creation_prompt(input.effective_prompt)
            && last_path
                .as_deref()
                .is_none_or(|last| paths_refer_to_different_files(req, last))
        {
            directive = Some(format!(
                "[ЦЕЛЕВОЕ ИМЯ НОВОГО ФАЙЛА]: пользователь явно запросил создать НОВЫЙ файл `{req}`. Создай именно его, НЕ перезаписывай прошлые файлы!"
            ));
        }
    }
    if directive.is_none() && input.turbo_enabled && input.allow_file_mutations {
        if let Some(del_target) = extract_single_noncritical_delete_target_from_prompt(
            input.effective_prompt,
            input.project_path,
        ) {
            directive = Some(format!(
                "[ПОДТВЕРЖДЁННОЕ УДАЛЕНИЕ ОДИНОЧНОГО ФАЙЛА]: пользователь явно запросил удалить некритичный файл `{del_target}`. Защитный снапшот создаётся автоматически — сразу выполни <delete_file path=\"{del_target}\" /> без переспрашивания."
            ));
        }
    }
    (directive, suppress_last_touched)
}

fn append_optional_turn_annotations(input: &PrepareAgentTurnInput<'_>, blocks: &mut Vec<String>) {
    if input.is_memory_config_turn {
        if let Some(saved_mem) = input.captured_memory {
            blocks.push(format!(
                "[ПАМЯТЬ ОБНОВЛЕНА В ЭТОМ ХОДЕ]: Сохранено глобальное правило ({}): «{}». \
                 Подтверди пользователю коротко, живо и по сути, какое именно правило и город/факт ты запомнил — \
                 БЕЗ выдумывания ограничений доступа и БЕЗ лишнего веб-поиска.",
                saved_mem.trigger_context, saved_mem.behavior_rule
            ));
        }
    }
    if should_inject_current_local_date(input.effective_prompt) {
        let date_anchor = format_ru_date_anchor(chrono::Local::now().date_naive());
        blocks.push(format!("Календарный якорь: {date_anchor}"));
    }
    if let Some(note) = input.layout_note {
        blocks.push(note.to_string());
    }
}

fn extract_original_task_before_discovery(
    history: &[ChatHistoryMessage],
) -> Option<(String, Option<String>)> {
    let asst_idx = history.iter().rposition(|m| m.role == "assistant")?;
    let orig_user = history[..asst_idx]
        .iter()
        .rev()
        .find(|m| m.role == "user")?;
    let trimmed = orig_user.content.trim();
    if trimmed.is_empty() {
        return None;
    }
    let filename = extract_explicit_requested_filename(trimmed);
    let snippet: String = trimmed.chars().take(240).collect();
    Some((snippet, filename))
}

fn build_critic_prohibitions_block(global_memory_block: &str) -> Option<String> {
    extract_anti_pattern_section(global_memory_block).map(|anti_block| {
        format!(
            "[КРИТИЧЕСКИЕ ЗАПРЕТЫ КРИТИКА — НАРУШЕНИЕ ЗАПРЕЩЕНО!]\n\
             {anti_block}\n\
             ОБЯЗАТЕЛЬНО реализуй в коде и архитектуре КАЖДОЕ конкретное требование критика выше (все упомянутые механизмы, флаги, параметры, ограничения и проверки) и НЕ допускай указанных там тупиков — это наивысший приоритет над любыми типовыми шаблонами."
        )
    })
}

fn collect_base_turn_blocks(
    input: &PrepareAgentTurnInput<'_>,
    effective_last_touched: Option<&str>,
) -> Vec<String> {
    [
        input.workspace_snapshot,
        effective_last_touched,
        input.attached_context,
        input.rag_context,
        input.ssh_context,
        input.auto_web_context,
        input.working_memory,
    ]
    .into_iter()
    .flatten()
    .map(ToString::to_string)
    .collect()
}

fn collect_turn_context_blocks(
    input: &PrepareAgentTurnInput<'_>,
    effective_allow_file_mutations: bool,
) -> CollectedTurnContext {
    let (target_directive, suppress_last_touched) = resolve_target_file_directives(input);
    let effective_last_touched = (!suppress_last_touched)
        .then_some(input.last_touched_file)
        .flatten();
    let mut blocks = collect_base_turn_blocks(input, effective_last_touched);
    if let Some(dir_block) = target_directive {
        blocks.push(dir_block);
    }
    blocks.extend(input.auto_fetched_urls.iter().cloned());
    append_optional_turn_annotations(input, &mut blocks);
    let clean_prompt = append_customizations_directive(
        input.effective_prompt,
        input.invoked_customizations,
        &mut blocks,
    );
    let (workflow_mode, workflow_directive) =
        resolve_workflow_directive_for_chat_with_mutations(&WorkflowDirectiveInput {
            clean_prompt: &clean_prompt,
            history: input.history,
            has_web_context: input.auto_web_context.is_some(),
            project_path: input.project_path,
            allow_file_mutations: effective_allow_file_mutations,
        });
    CollectedTurnContext {
        blocks,
        clean_prompt,
        workflow_mode,
        workflow_directive,
        critic_prohibitions_block: build_critic_prohibitions_block(input.global_memory_block),
    }
}

struct AssistantPromptOptions<'a> {
    project_path: Option<&'a str>,
    is_external_workspace: bool,
    turbo_enabled: bool,
    allow_file_mutations: bool,
    user_confirmed_destructive: bool,
    invoked_customizations: &'a [ResolvedCustomization],
    static_qwen_prefix: Option<&'a str>,
    adaptive_memory: Option<&'a str>,
}

fn build_assistant_system_prompt_with_options(opts: &AssistantPromptOptions<'_>) -> String {
    let static_rules =
        build_static_system_rules(opts.static_qwen_prefix, opts.is_external_workspace);
    let mode_rules = build_mode_instructions(
        opts.turbo_enabled,
        opts.allow_file_mutations,
        opts.user_confirmed_destructive,
    );
    let dynamic_suffix = build_dynamic_context_suffix(&DynamicContextOptions {
        project_path: opts.project_path,
        is_external_workspace: opts.is_external_workspace,
        invoked_customizations: opts.invoked_customizations,
        adaptive_memory: opts.adaptive_memory,
    });

    format!("{static_rules}\n\n{mode_rules}\n\n{dynamic_suffix}")
}

fn build_turn_system_prompt(
    input: &PrepareAgentTurnInput<'_>,
    qwen_runtime: Option<&QwenRuntimeBundle>,
    is_pure_casual_chat: bool,
    is_creative_ideation: bool,
    effective_allow_file_mutations: bool,
) -> String {
    if is_pure_casual_chat {
        let mem = (!input.global_memory_block.is_empty()).then_some(input.global_memory_block);
        return build_casual_turn_system_prompt(
            mem,
            input.history.is_empty(),
            is_creative_ideation,
        );
    }
    let filtered_adaptive =
        filter_adaptive_memory_for_turn(input.adaptive_memory, effective_allow_file_mutations);
    let combined_memory =
        merge_memory_blocks(input.global_memory_block, filtered_adaptive.as_deref());
    let active_project = input
        .include_workspace_now
        .then_some(input.project_path)
        .flatten();
    build_assistant_system_prompt_with_options(&AssistantPromptOptions {
        project_path: active_project,
        is_external_workspace: is_external_project_path(input.project_path),
        turbo_enabled: input.turbo_enabled,
        allow_file_mutations: effective_allow_file_mutations,
        user_confirmed_destructive: input.user_confirmed_destructive,
        invoked_customizations: input.invoked_customizations,
        static_qwen_prefix: qwen_runtime.map(|b| b.static_prefix.as_str()),
        adaptive_memory: combined_memory.as_deref(),
    })
}

struct TurnSamplingOptions<'a> {
    input: &'a PrepareAgentTurnInput<'a>,
    clean_prompt: &'a str,
    workflow_mode: EngineeringWorkflowMode,
    modes: &'a TurnModeClassification,
    use_fast_reply: bool,
}

fn select_base_turn_sampling(
    qwen_runtime: Option<&QwenRuntimeBundle>,
    allow_file_mutations: bool,
) -> QwenSamplingParams {
    match (qwen_runtime, allow_file_mutations) {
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
    }
}

fn apply_casual_sampling_overrides(
    sampling: &mut QwenSamplingParams,
    is_creative_ideation: bool,
    is_fresh_dialog: bool,
    is_reasoning_model: bool,
) {
    if is_creative_ideation {
        sampling.temperature = sampling.temperature.max(0.85);
        sampling.top_p = sampling.top_p.max(0.93);
        sampling.presence_penalty = sampling.presence_penalty.max(0.55);
        sampling.repeat_penalty = sampling.repeat_penalty.min(1.14);
        sampling.max_tokens = sampling.max_tokens.max(2560);
        if is_reasoning_model {
            sampling.enable_thinking = Some(false);
        }
    } else if is_fresh_dialog {
        sampling.presence_penalty = sampling.presence_penalty.max(0.50);
    }
}

fn resolve_turn_sampling(
    qwen_runtime: Option<&QwenRuntimeBundle>,
    opts: &TurnSamplingOptions<'_>,
) -> (QwenSamplingParams, bool) {
    let base_sampling =
        select_base_turn_sampling(qwen_runtime, opts.modes.effective_allow_file_mutations);
    let mut sampling = calibrate_sampling_for_model(
        base_sampling,
        opts.input.active_model_name,
        opts.modes.is_coding_or_tools,
    );
    if opts.workflow_mode == EngineeringWorkflowMode::ResearchAndWeb {
        sampling.temperature = 0.30;
        sampling.top_p = 0.88;
        sampling.presence_penalty = 0.15;
        sampling.repeat_penalty = 1.10;
        sampling.max_tokens = 3072;
        if !opts.use_fast_reply {
            sampling.enable_thinking = None;
        }
    } else if opts.modes.is_coding_or_tools
        && opts.workflow_mode == EngineeringWorkflowMode::EngineeringAdvisory
    {
        sampling.temperature = 0.55;
        sampling.top_p = 0.90;
        sampling.repeat_penalty = 1.12;
        sampling.max_tokens = 3072;
    }
    if opts.modes.is_pure_casual_chat {
        apply_casual_sampling_overrides(
            &mut sampling,
            opts.modes.is_creative_ideation,
            opts.input.history.is_empty(),
            is_qwen3_or_reasoning_model(opts.input.active_model_name),
        );
    }
    if opts.use_fast_reply {
        sampling.enable_thinking = Some(false);
    }
    let use_two_pass_deep = should_use_two_pass_deep_generation(
        opts.clean_prompt,
        opts.modes.effective_allow_file_mutations,
    ) || (opts.modes.effective_allow_file_mutations
        && opts.modes.is_skill_task);
    if opts.modes.effective_allow_file_mutations {
        let min_tokens = if use_two_pass_deep { 3584 } else { 3072 };
        if sampling.max_tokens < min_tokens {
            sampling.max_tokens = min_tokens;
        }
    }
    (sampling, use_two_pass_deep)
}

fn build_turn_messages(
    system_prompt: &str,
    clean_prompt: &str,
    context_blocks: &[String],
    input: &PrepareAgentTurnInput<'_>,
    use_fast_reply: bool,
) -> (String, Vec<serde_json::Value>) {
    let fast_suffix = if use_fast_reply { " /no_think" } else { "" };
    let user_prompt = if context_blocks.is_empty() {
        format!("{clean_prompt}{fast_suffix}")
    } else {
        format!(
            "{}\n\nЗапрос пользователя:\n{clean_prompt}{fast_suffix}",
            context_blocks.join("\n\n")
        )
    };
    let bounded_history = if !input.invoked_customizations.is_empty() && input.history.len() > 6 {
        &input.history[input.history.len() - 6..]
    } else {
        input.history
    };
    let messages = build_chat_messages_payload(system_prompt, bounded_history, &user_prompt);
    (user_prompt, messages)
}

struct TurnModeClassification {
    is_skill_task: bool,
    deep_discovery_active: bool,
    effective_allow_file_mutations: bool,
    is_creative_ideation: bool,
    is_coding_or_tools: bool,
    is_pure_casual_chat: bool,
}

fn has_external_turn_context(input: &PrepareAgentTurnInput<'_>) -> bool {
    input.attached_context.is_some()
        || input.ssh_context.is_some()
        || input.auto_web_context.is_some()
        || !input.auto_fetched_urls.is_empty()
}

fn is_engineering_workflow_mode(
    workflow_mode: EngineeringWorkflowMode,
    is_creative_ideation: bool,
) -> bool {
    match workflow_mode {
        EngineeringWorkflowMode::Casual | EngineeringWorkflowMode::ResearchAndWeb => false,
        EngineeringWorkflowMode::EngineeringAdvisory => !is_creative_ideation,
        _ => true,
    }
}

fn is_pure_creative_turn(
    has_explicit_tools: bool,
    has_external_context: bool,
    workflow_mode: EngineeringWorkflowMode,
    clean_prompt: &str,
) -> bool {
    !has_explicit_tools
        && !has_external_context
        && workflow_mode != EngineeringWorkflowMode::ResearchAndWeb
        && is_creative_ideation_prompt(clean_prompt)
}

fn resolve_turn_skill_and_discovery(input: &PrepareAgentTurnInput<'_>) -> (bool, bool, bool) {
    let direct_skill = is_skill_creation_turn(input.effective_prompt, input.invoked_customizations);
    let prior_skill = has_prior_discovery_round(input.history)
        && extract_original_task_before_discovery(input.history)
            .is_some_and(|(orig, _)| is_skill_creation_request(&orig));
    let is_skill_task = direct_skill || prior_skill;
    let deep_discovery_active = input.turbo_enabled
        && should_trigger_deep_discovery(input.effective_prompt, input.history, is_skill_task);
    let effective_allow_file_mutations = if deep_discovery_active {
        false
    } else {
        input.allow_file_mutations
    };
    (
        is_skill_task,
        deep_discovery_active,
        effective_allow_file_mutations,
    )
}

fn classify_turn_modes(
    input: &PrepareAgentTurnInput<'_>,
    clean_prompt: &str,
    workflow_mode: EngineeringWorkflowMode,
    is_skill_task: bool,
    deep_discovery_active: bool,
    effective_allow_file_mutations: bool,
) -> TurnModeClassification {
    let has_external_context = has_external_turn_context(input);
    let is_expert_delegation = has_prior_discovery_round(input.history)
        && is_user_unsure_or_delegating_decision(input.effective_prompt);
    let has_explicit_tools = effective_allow_file_mutations
        || deep_discovery_active
        || is_expert_delegation
        || input.include_workspace_now
        || !input.invoked_customizations.is_empty();
    let is_creative_ideation = is_pure_creative_turn(
        has_explicit_tools,
        has_external_context,
        workflow_mode,
        clean_prompt,
    );
    let is_coding_or_tools = has_explicit_tools
        || input.ssh_context.is_some()
        || is_engineering_workflow_mode(workflow_mode, is_creative_ideation)
        || (!is_creative_ideation && is_technical_or_structured_prompt(clean_prompt));
    let is_pure_casual_chat = !is_coding_or_tools
        && !has_external_context
        && (workflow_mode == EngineeringWorkflowMode::Casual || is_creative_ideation);
    TurnModeClassification {
        is_skill_task,
        deep_discovery_active,
        effective_allow_file_mutations,
        is_creative_ideation,
        is_coding_or_tools,
        is_pure_casual_chat,
    }
}

fn append_discovery_or_expert_directives(
    input: &PrepareAgentTurnInput<'_>,
    ctx: &mut CollectedTurnContext,
    deep_discovery_active: bool,
    effective_allow_file_mutations: bool,
) {
    if deep_discovery_active {
        let target_filename = extract_explicit_requested_filename(input.effective_prompt);
        ctx.blocks
            .push(build_deep_discovery_directive(target_filename.as_deref()));
        return;
    }
    if is_user_unsure_or_delegating_decision(input.effective_prompt) {
        ctx.blocks.push(build_expert_decision_directive());
    }
    if has_prior_discovery_round(input.history) && effective_allow_file_mutations {
        if let Some((orig_prompt, orig_file)) =
            extract_original_task_before_discovery(input.history)
        {
            let file_note = orig_file
                .as_deref()
                .map(|f| format!(" Целевой файл: `{f}`."))
                .unwrap_or_default();
            ctx.blocks.push(format!(
                "[КОНТЕКСТ ИСХОДНОЙ ЗАДАЧИ ДО УТОЧНЕНИЙ]: «{orig_prompt}».{file_note} Выполни эту задачу полностью и запиши запрошенный файл!"
            ));
        }
    }
}

fn resolve_effective_workflow_mode(
    input: &PrepareAgentTurnInput<'_>,
    ctx: &mut CollectedTurnContext,
    modes: &TurnModeClassification,
) -> EngineeringWorkflowMode {
    if modes.is_pure_casual_chat {
        if let Some(critic_block) = ctx.critic_prohibitions_block.take() {
            ctx.blocks.push(critic_block);
        }
        return EngineeringWorkflowMode::Casual;
    }
    append_discovery_or_expert_directives(
        input,
        ctx,
        modes.deep_discovery_active,
        modes.effective_allow_file_mutations,
    );
    if !modes.deep_discovery_active {
        if let Some(directive) = ctx.workflow_directive.take() {
            ctx.blocks.push(directive);
        }
    }
    if let Some(critic_block) = ctx.critic_prohibitions_block.take() {
        ctx.blocks.push(critic_block);
    }
    ctx.workflow_mode
}

fn finalize_prepared_turn(
    input: &PrepareAgentTurnInput<'_>,
    qwen_runtime: Option<&QwenRuntimeBundle>,
    ctx: CollectedTurnContext,
    modes: TurnModeClassification,
    workflow_mode: EngineeringWorkflowMode,
) -> PreparedAgentTurn {
    let system_prompt = build_turn_system_prompt(
        input,
        qwen_runtime,
        modes.is_pure_casual_chat,
        modes.is_creative_ideation,
        modes.effective_allow_file_mutations,
    );
    let use_fast_reply = should_use_qwen3_fast_reply(input.active_model_name, &ctx.clean_prompt);
    let (user_prompt, messages) = build_turn_messages(
        &system_prompt,
        &ctx.clean_prompt,
        &ctx.blocks,
        input,
        use_fast_reply,
    );
    let (sampling, use_two_pass_deep) = resolve_turn_sampling(
        qwen_runtime,
        &TurnSamplingOptions {
            input,
            clean_prompt: &ctx.clean_prompt,
            workflow_mode,
            modes: &modes,
            use_fast_reply,
        },
    );
    PreparedAgentTurn {
        system_prompt,
        user_prompt,
        clean_prompt: ctx.clean_prompt,
        messages,
        workflow_mode,
        is_coding_or_tools: modes.is_coding_or_tools,
        is_pure_casual_chat: modes.is_pure_casual_chat,
        use_fast_reply,
        use_two_pass_deep,
        is_skill_task: modes.is_skill_task,
        effective_allow_file_mutations: modes.effective_allow_file_mutations,
        deep_discovery_active: modes.deep_discovery_active,
        sampling_json: sampling_params_to_json(&sampling),
        sampling,
    }
}

/// Pure DRY turn builder shared by `run_conversational_chat` and the live evaluation harness:
/// assembles context blocks, workflow/competence directives, system & user prompts, bounded
/// message history, and calibrated model sampling parameters.
pub fn prepare_agent_turn(input: &PrepareAgentTurnInput<'_>) -> PreparedAgentTurn {
    let (is_skill_task, deep_discovery_active, effective_allow_file_mutations) =
        resolve_turn_skill_and_discovery(input);
    let mut ctx = collect_turn_context_blocks(input, effective_allow_file_mutations);
    let modes = classify_turn_modes(
        input,
        &ctx.clean_prompt,
        ctx.workflow_mode,
        is_skill_task,
        deep_discovery_active,
        effective_allow_file_mutations,
    );
    let workflow_mode = resolve_effective_workflow_mode(input, &mut ctx, &modes);
    let qwen_runtime = load_qwen_runtime_bundle(input.project_path);
    finalize_prepared_turn(input, qwen_runtime.as_ref(), ctx, modes, workflow_mode)
}

#[allow(clippy::too_many_arguments)]
fn build_assistant_system_prompt(
    project_path: Option<&str>,
    turbo_enabled: bool,
    allow_file_mutations: bool,
    user_confirmed_destructive: bool,
    _active_model_name: Option<&str>,
    invoked_customizations: &[ResolvedCustomization],
    static_qwen_prefix: Option<&str>,
    adaptive_memory: Option<&str>,
) -> String {
    build_assistant_system_prompt_with_options(&AssistantPromptOptions {
        project_path,
        is_external_workspace: is_external_project_path(project_path),
        turbo_enabled,
        allow_file_mutations,
        user_confirmed_destructive,
        invoked_customizations,
        static_qwen_prefix,
        adaptive_memory,
    })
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

        // Run actual headless tests asynchronously (zero fake `4/4 passed` reports!)
        let report = evaluate_pipeline_test_report(project_path.as_deref()).await;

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

const WEB_SEARCH_NO_INVENTED_URL_RULE: &str = "\
СТРОГО ЗАПРЕЩЕНО писать ЛЮБЫЕ ссылки `http://` / `https://`, которых не было буквально в выдаче `[ВЕБ-ПОИСК]` выше — даже в качестве примеров сайтов (если упоминаешь сайт без ссылки из выдачи, пиши его названием текстом вроде «Яндекс.Погода» или «Gismeteo», БЕЗ URL и БЕЗ выдуманных ID)!";

const WEB_SEARCH_FACT_GROUNDING_RULE: &str = "\
[ПРАВИЛО ФАКТОВ]: Отвечай СТРОГО на основе данных и цифр из результатов поиска выше. \
0) АВТОНОМНОЕ ДОУТОЧНЕНИЕ: если в результатах выше НЕ хватает конкретных фактов, цифр или CLI-флагов, которые запросил пользователь — НЕ сдавайся и НЕ отвечай «в ссылке этого нет» и НЕ переспрашивай пользователя! СРАЗУ выведи ОДИН чистый тег `<web_search query=\"точный короткий запрос\" />` БЕЗ текста вокруг и ОСТАНОВИСЬ — система сама доищет недостающие данные. Если данных уже достаточно — дай структурированный ответ (суть -> таблица/пункты -> факты vs гипотезы) и сохрани главный устойчивый технический вывод тегом `<remember trigger=\"...\" rule=\"...\" kind=\"learned_fact\" />`. \
1) НЕ смешивай статьи разных лет! Всегда сверяй дату публикации и год в URL (`/2026/...` vs старые архивные ID без года) — если статья старая или её дата не подтверждена, НЕ выдавай её за свежие события. \
2) НЕ выдумывай содержимое неоткрытых ссылок и НЕ придумывай цитаты. \
3) Анти-угодливость («Спроси вместо фантазий»): если результаты поиска противоречат друг другу или не подтверждают утверждение пользователя даже после доуточнения — НЕ поддакивай и НЕ придумывай детали (имена, суды, города, даты). Честно скажи, что именно нашлось (и чего НЕ нашлось), и задай 1–2 конкретных уточняющих вопроса пользователю. \
4) Структурированный синтез: дай сначала прямой ответ, затем структурированную выжимку (таблица или пункты), чётко отдели подтверждённые факты от гипотез и сохрани главный устойчивый вывод через `<remember trigger=\"...\" rule=\"...\" kind=\"learned_fact\" />`. \
5) Локальная фактология и грамотность: КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО выдумывать местные парки, улицы, достопримечательности города или любые детали, которых нет в результатах поиска выше. Перед отправкой проверяй грамотность каждого русского слова без искажений и выдуманных словоформ. \
6) ЗАПРЕТ ВЫДУМАННЫХ URL: СТРОГО ЗАПРЕЩЕНО писать ЛЮБЫЕ ссылки `http://` / `https://`, которых не было буквально в выдаче `[ВЕБ-ПОИСК]` выше — даже в качестве примеров сайтов (если упоминаешь сайт без ссылки из выдачи, пиши его названием текстом вроде «Яндекс.Погода» или «Gismeteo», БЕЗ URL и БЕЗ выдуманных ID)!";

/// Formats an empty web-search observation with an explicit ban on inventing URLs.
pub fn format_empty_web_search_notice(query: &str) -> String {
    format!(
        "[ВЕБ-ПОИСК `{query}`]: по запросу ничего не найдено.\n\
         {WEB_SEARCH_NO_INVENTED_URL_RULE}\n\
         Если нужен повторный поиск с более коротким запросом — выведи `<web_search query=\"короткий запрос\" />`."
    )
}

fn extract_four_digit_years(text: &str) -> Vec<i32> {
    text.split(|c: char| !c.is_ascii_digit())
        .filter(|tok| tok.len() == 4)
        .filter_map(|tok| tok.parse::<i32>().ok())
        .filter(|y| (1900..=2099).contains(y))
        .collect()
}

fn contains_word_bounded(lower: &str, token: &str) -> bool {
    let mut search_from = 0;
    while let Some(rel_idx) = lower[search_from..].find(token) {
        let start = search_from + rel_idx;
        let end = start + token.len();
        let left_ok = lower[..start]
            .chars()
            .next_back()
            .is_none_or(|c| !c.is_alphanumeric());
        let right_ok = lower[end..]
            .chars()
            .next()
            .is_none_or(|c| !c.is_alphanumeric());
        if left_ok && right_ok {
            return true;
        }
        search_from = end;
    }
    false
}

/// Collects all distinct 0-based Russian month indices mentioned in `lower`.
/// Short May forms (`"мая"`, `"мае"`, `"май"`) are matched strictly on word boundaries so words
/// like `"самая"`, `"прямая"`, `"думает"`, `"принимает"` never trigger false positives.
fn collect_ru_month_indices(lower: &str) -> Vec<usize> {
    const MONTH_RULES: [(bool, &[&str]); 12] = [
        (false, &["январ"]),
        (false, &["феврал"]),
        (false, &["март"]),
        (false, &["апрел"]),
        (true, &["мая", "мае", "май"]),
        (false, &["июн"]),
        (false, &["июл"]),
        (false, &["август"]),
        (false, &["сентябр"]),
        (false, &["октябр"]),
        (false, &["ноябр"]),
        (false, &["декабр"]),
    ];
    let mut found = Vec::new();
    for (idx, (require_boundary, stems)) in MONTH_RULES.iter().enumerate() {
        let matched = if *require_boundary {
            stems.iter().any(|s| contains_word_bounded(lower, s))
        } else {
            stems.iter().any(|s| lower.contains(s))
        };
        if matched {
            found.push(idx);
        }
    }
    found
}

fn build_web_results_relevance_warning(
    query: &str,
    items: &[crate::model_hub::WebSearchResultItem],
) -> Option<String> {
    let mut combined_lower = String::new();
    for item in items {
        combined_lower.push_str(&item.title.to_lowercase());
        combined_lower.push(' ');
        combined_lower.push_str(&item.url.to_lowercase());
        combined_lower.push(' ');
        combined_lower.push_str(&item.snippet.to_lowercase());
        combined_lower.push(' ');
        if let Some(date) = item.published_date.as_deref() {
            combined_lower.push_str(&date.to_lowercase());
            combined_lower.push(' ');
        }
    }

    let city_mismatch = extract_city_from_text(query).is_some_and(|city| {
        let stem = word_stem(&city.to_lowercase());
        !combined_lower.contains(&stem)
    });

    let query_years = extract_four_digit_years(query);
    let item_years = extract_four_digit_years(&combined_lower);
    let year_mismatch = query_years
        .first()
        .is_some_and(|target_y| !item_years.is_empty() && !item_years.contains(target_y));

    let query_lower = query.to_lowercase();
    let query_months = collect_ru_month_indices(&query_lower);
    let item_months = collect_ru_month_indices(&combined_lower);
    let month_mismatch = query_months
        .first()
        .is_some_and(|target_m| !item_months.is_empty() && !item_months.contains(target_m));

    if city_mismatch || year_mismatch || month_mismatch {
        Some(
            "[ВНИМАНИЕ: результаты могут не совпадать с целевым городом/датой — при необходимости уточни запрос через <web_search query=\"...\" />]"
                .to_string(),
        )
    } else {
        None
    }
}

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
            "[РЕЗУЛЬТАТЫ ПЕРВИЧНОГО ВЕБ-ПОИСКА ({provider_label}) ПО ЗАПРОСУ `{query}`]"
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

    if let Some(relevance_warning) = build_web_results_relevance_warning(query, items) {
        lines.push(relevance_warning);
    }

    lines.push(WEB_SEARCH_FACT_GROUNDING_RULE.to_string());
    lines.join("\n")
}

/// Public wrapper formatting live web search results with fact-grounding and relevance checks
/// for reuse in live evaluation harnesses.
pub fn format_web_search_results_pub(
    query: &str,
    items: &[crate::model_hub::WebSearchResultItem],
    is_auto_context: bool,
) -> String {
    format_web_search_results_for_llm(query, items, is_auto_context)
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

        let guarded_mode = build_mode_instructions(true, false, false);
        assert!(guarded_mode.contains("защита диска активна"));
        assert!(guarded_mode.contains("<write_file>"));
        assert!(guarded_mode.contains("<create_dir>"));
        assert!(guarded_mode.contains("СРАЗУ выдавай ПОЛНЫЙ готовый ответ"));
        assert!(!guarded_mode.contains("НЕ пиши заготовки кода"));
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
        assert!((qwen3_coding.repeat_penalty - 1.08).abs() < 0.01);
        assert!((qwen3_coding.presence_penalty - 0.10).abs() < 0.001);
        let retry = with_anti_loop_retry_sampling(&qwen3_coding);
        assert!(retry.temperature <= 0.15 + f32::EPSILON);
        assert!((retry.presence_penalty - 0.05).abs() < 0.001);
        assert!((retry.repeat_penalty - 1.05).abs() < 0.001);
        let payload = build_llama_chat_payload(&[], &qwen3_coding);
        assert!((payload["dry_multiplier"].as_f64().unwrap_or(0.0) - 0.4).abs() < 1e-5);
        assert_eq!(payload["dry_allowed_length"], serde_json::json!(12));
        assert_eq!(payload["dry_penalty_last_n"], serde_json::json!(2048));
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

        // skills_router.txt up to 2000 chars MUST load into static_prefix; > 2000 chars must be skipped
        let rt_dir = dir_a.path().join(".agents").join("qwen-runtime");
        std::fs::create_dir_all(&rt_dir).expect("mkdir qwen-runtime");
        std::fs::write(rt_dir.join("kernel_prompt.txt"), "Compact Kernel").expect("write kernel");
        let router_1500 = "x".repeat(1500);
        std::fs::write(rt_dir.join("skills_router.txt"), &router_1500).expect("write router");
        let bundle_ok = load_qwen_runtime_bundle(dir_a.path().to_str()).expect("bundle must load");
        assert!(bundle_ok.static_prefix.contains("Compact Kernel"));
        assert!(bundle_ok.static_prefix.contains(&router_1500));

        std::fs::write(rt_dir.join("skills_router.txt"), "x".repeat(2100))
            .expect("write oversized router");
        let bundle_over =
            load_qwen_runtime_bundle(dir_a.path().to_str()).expect("bundle must load");
        assert_eq!(bundle_over.static_prefix, "Compact Kernel");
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
        assert!(formatted_ddg.contains("РЕЗУЛЬТАТЫ ПЕРВИЧНОГО ВЕБ-ПОИСКА"));
        assert!(!formatted_ddg.contains("ДАЙ ГОТОВЫЙ ОТВЕТ СРАЗУ, НЕ ПЕРЕСПРАШИВАЙ!"));
        assert!(formatted_ddg.contains("[ПРАВИЛО ФАКТОВ]: Отвечай СТРОГО"));
        assert!(formatted_ddg.contains("0) АВТОНОМНОЕ ДОУТОЧНЕНИЕ:"));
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
        let suffix = build_dynamic_context_suffix(&DynamicContextOptions {
            project_path: Some(r"K:\test-git"),
            is_external_workspace: is_external_project_path(Some(r"K:\test-git")),
            invoked_customizations: &[],
            adaptive_memory: None,
        });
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

    #[test]
    fn test_memory_config_turn_blocks_auto_web_search_and_captures_resolved_city() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = DatabaseManager::init(dir.path().to_path_buf()).expect("init db");

        let history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Какая сегодня погода в Новосибирске?".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "В Новосибирске сегодня -11°C, снег.".to_string(),
            },
        ];
        let config_prompt = "Запомни , когда я буду спрашивать погоду ты называешь мне погоду именно в этом городе если я не указал другой город. Понял?";

        assert!(
            !should_run_auto_web_search(config_prompt, &history),
            "pure memory config turn must NOT trigger auto web search"
        );
        assert!(should_run_auto_web_search(
            "Расскажи о погоде на послезавтра",
            &history
        ));
        assert!(should_run_auto_web_search(
            "Какая погода в Казани завтра?",
            &history
        ));

        let saved = capture_global_memory_from_turn(&db, config_prompt, &history)
            .expect("must capture and return saved rule");
        assert_eq!(saved.kind, "action_rule");
        assert_eq!(saved.trigger_context, "погода");
        assert!(
            saved.behavior_rule.contains("в г. Новосибирск"),
            "saved rule must resolve anaphora to concrete city: {}",
            saved.behavior_rule
        );

        // Date injection triggers for relative future markers
        assert!(should_inject_current_local_date("Что там завтра?"));
        assert!(should_inject_current_local_date("Расскажи на послезавтра"));
        assert!(should_inject_current_local_date("Планы через 3 дня"));
        assert!(should_inject_current_local_date("Что на выходные?"));
    }

    #[test]
    fn test_format_web_search_results_relevance_mismatch_and_remember_persistence() {
        let mismatched_city_items = vec![crate::model_hub::WebSearchResultItem {
            title: "Погода в Москве".to_string(),
            url: "https://meteo.example.ru/moscow".to_string(),
            snippet: "В Москве сегодня +2°C.".to_string(),
            published_date: Some("2026-12-27".to_string()),
            provider: Some("tavily".to_string()),
            is_answer: Some(false),
        }];
        let formatted_mismatch = format_web_search_results_for_llm(
            "погода Новосибирск 29 декабря 2026",
            &mismatched_city_items,
            true,
        );
        assert!(formatted_mismatch
            .contains("[ВНИМАНИЕ: результаты могут не совпадать с целевым городом/датой"));
        assert!(formatted_mismatch.contains("<remember trigger="));
        assert!(formatted_mismatch.contains("Структурированный синтез"));

        let matched_items = vec![crate::model_hub::WebSearchResultItem {
            title: "Погода в Новосибирске на 29 декабря 2026".to_string(),
            url: "https://meteo.example.ru/novosibirsk".to_string(),
            snippet: "В Новосибирске 29 декабря 2026 ожидается -14°C.".to_string(),
            published_date: Some("2026-12-27".to_string()),
            provider: Some("tavily".to_string()),
            is_answer: Some(false),
        }];
        let formatted_match = format_web_search_results_for_llm(
            "погода Новосибирск 29 декабря 2026",
            &matched_items,
            true,
        );
        assert!(
            !formatted_match.contains("[ВНИМАНИЕ: результаты могут не совпадать"),
            "matching city/date results should not emit mismatch warning: {formatted_match}"
        );

        // False-positive guard: "Самая" must NOT match May, and multi-month range containing target
        // December ("29 декабря 2026 — прогноз до 3 января 2027") must NOT emit mismatch warning.
        let multi_month_items = vec![crate::model_hub::WebSearchResultItem {
            title:
                "Самая холодная погода в Новосибирске 29 декабря 2026 — прогноз до 3 января 2027"
                    .to_string(),
            url: "https://meteo.example.ru/nsk-winter".to_string(),
            snippet:
                "Прямая трансляция прогноза: синоптик думает и принимает расчёты на 29 декабря."
                    .to_string(),
            published_date: Some("2026-12-27".to_string()),
            provider: Some("tavily".to_string()),
            is_answer: Some(false),
        }];
        let formatted_multi_month = format_web_search_results_for_llm(
            "погода Новосибирск 29 декабря 2026",
            &multi_month_items,
            true,
        );
        assert!(
            !formatted_multi_month.contains("[ВНИМАНИЕ: результаты могут не совпадать"),
            "multi-month snippet containing target December + 'Самая/думает' must NOT warn: {formatted_multi_month}"
        );

        // True mismatch: result mentions only "15 января" when query asks for "29 декабря" -> MUST warn.
        let wrong_month_items = vec![crate::model_hub::WebSearchResultItem {
            title: "Погода в Новосибирске на 15 января 2026".to_string(),
            url: "https://meteo.example.ru/nsk-jan".to_string(),
            snippet: "15 января в Новосибирске ожидается -20°C.".to_string(),
            published_date: Some("2026-01-15".to_string()),
            provider: Some("tavily".to_string()),
            is_answer: Some(false),
        }];
        let formatted_wrong_month = format_web_search_results_for_llm(
            "погода Новосибирск 29 декабря 2026",
            &wrong_month_items,
            true,
        );
        assert!(
            formatted_wrong_month.contains("[ВНИМАНИЕ: результаты могут не совпадать"),
            "January-only snippet for December query must emit mismatch warning: {formatted_wrong_month}"
        );

        // Autonomous <remember> persistence into SQLite
        let dir = tempfile::tempdir().expect("tempdir");
        let db = DatabaseManager::init(dir.path().to_path_buf()).expect("init db");
        let reply = r#"Отчёт готов.
<remember trigger="rx580" rule="VRAM бюджет на RX 580 <= 7500 МБ" kind="learned_fact" />
<remember trigger="sqlite" kind="successful_pattern">Используй BEGIN IMMEDIATE для транзакций записи</remember>"#;

        let saved = persist_remember_tool_calls(&db, reply);
        assert_eq!(saved.len(), 2);

        let retrieved = retrieve_relevant_global_memories(&db, "оптимизация sqlite и rx580");
        let block = format_global_memory_block(&retrieved);
        assert!(block.contains("[ИЗУЧЕННЫЕ ФАКТЫ И ИССЛЕДОВАНИЯ]"));
        assert!(block.contains("[УДАЧНЫЕ ПАТТЕРНЫ И ЭТАЛОНЫ]"));
        assert!(block.contains("RX 580"));
        assert!(block.contains("BEGIN IMMEDIATE"));
    }

    #[test]
    fn test_skills_router_loading_workflow_directive_and_architect_audit_integration() {
        let dir = tempfile::tempdir().expect("tempdir");
        let rt_dir = dir.path().join(".agents").join("qwen-runtime");
        std::fs::create_dir_all(&rt_dir).expect("mkdir qwen-runtime");
        std::fs::write(rt_dir.join("kernel_prompt.txt"), "Kernel V2").expect("write kernel");
        let realistic_router = format!(
            "## Available Skills\n{}",
            (0..20)
                .map(|i| format!("- skill-{i:02} | Краткое описание компетенции модуля {i:02}"))
                .collect::<Vec<_>>()
                .join("\n")
        );
        assert!(realistic_router.chars().count() > 600);
        assert!(realistic_router.chars().count() <= 2000);
        std::fs::write(rt_dir.join("skills_router.txt"), &realistic_router).expect("write router");

        let bundle = load_qwen_runtime_bundle(dir.path().to_str()).expect("bundle must load");
        assert!(bundle.static_prefix.contains("Kernel V2"));
        assert!(bundle.static_prefix.contains("skill-00"));
        assert!(bundle.static_prefix.contains("skill-19"));

        // Installed skill names discovery + workflow directive & competence audit integration
        let skills_root = dir.path().join(".agents").join("skills");
        std::fs::create_dir_all(skills_root.join("coder")).expect("mkdir coder");
        std::fs::create_dir_all(skills_root.join("kubernetes-ops")).expect("mkdir k8s skill");
        std::fs::write(skills_root.join("README.md"), "not a dir").expect("write file");

        let installed = list_installed_skill_names(dir.path().to_str());
        assert!(installed.iter().any(|s| s == "coder"));
        assert!(installed.iter().any(|s| s == "kubernetes-ops"));
        assert!(!installed.iter().any(|s| s == "README.md"));

        let (mode, directive_opt) = resolve_workflow_directive_for_chat(
            "Спроектируй Kubernetes HPA для WebRTC SFU на Rust с нуля",
            &[],
            false,
            dir.path().to_str(),
        );
        assert_eq!(mode, EngineeringWorkflowMode::ComplexTask);
        let directive = directive_opt.expect("ComplexTask must produce workflow directive");
        assert!(directive.contains("Parallel Plan Audit"));
        assert!(directive.contains("kubernetes-ops"));
        assert!(directive.contains("webrtc-streaming-architect"));
        assert!(!directive.contains("Домен «Kubernetes / Helm / K8s»"));

        // Engineering workflow modes must classify as technical and select precision Qwen3 sampling
        assert!(is_technical_or_structured_prompt(
            "Отрефактори функцию и убери дублирование"
        ));
        let sampling = calibrate_sampling_for_model(
            QwenSamplingParams::default(),
            Some("Qwen3-Coder-14B"),
            true,
        );
        assert_eq!(sampling.max_tokens, 4096);
        assert!((sampling.temperature - 0.25).abs() < f32::EPSILON);

        // 2-Pass Architect blueprint must require step 4 parallel audit
        let bp_prompt = build_two_pass_architect_blueprint_prompt();
        assert!(bp_prompt.contains("4) Параллельный аудит чертежа"));
        assert!(bp_prompt.contains("2–3 слабых места"));
    }

    #[test]
    fn test_persona_first_principles_and_feedback_invariants_in_prompts_and_kernel() {
        let casual_plain = build_casual_chat_system_prompt_with_memory(None);
        assert!(casual_plain.contains("дерзкий остроумный технарь"));
        assert!(casual_plain.contains("сарказм"));
        assert!(casual_plain.contains("креативным умом"));
        assert!(casual_plain.contains("Как ИИ-ассистент"));
        assert!(casual_plain.contains("Понял, но у меня нет доступа"));
        assert!(casual_plain.contains("Готов к работе"));
        assert!(casual_plain.contains("Надеюсь, это поможет"));
        assert!(casual_plain.contains("First Principles"));

        let casual_mem = build_casual_chat_system_prompt_with_memory(Some(
            "[УДАЧНЫЕ ПАТТЕРНЫ И ЭТАЛОНЫ]\n- [rust]: Разбор от первых принципов",
        ));
        assert!(casual_mem.contains("[УДАЧНЫЕ ПАТТЕРНЫ И ЭТАЛОНЫ]"));
        assert!(casual_mem.contains("[ИЗУЧЕННЫЕ ФАКТЫ И ИССЛЕДОВАНИЯ]"));

        // Assistant eval prompt using repo root with live `.agents/qwen-runtime/kernel_prompt.txt`
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(Path::parent)
            .expect("repo root must resolve from CARGO_MANIFEST_DIR");
        let kernel_path = repo_root
            .join(".agents")
            .join("qwen-runtime")
            .join("kernel_prompt.txt");
        let kernel_bytes = std::fs::read(&kernel_path).expect("kernel_prompt.txt must exist");
        assert!(
            kernel_bytes.len() <= 5200,
            "kernel_prompt.txt must stay within compact 5200-byte KV-cache budget, got {} bytes",
            kernel_bytes.len()
        );
        let kernel_text = String::from_utf8(kernel_bytes).expect("kernel_prompt must be UTF-8");
        assert!(kernel_text.contains("## Персона: Дерзкий технарь и инженерный драйв"));
        assert!(kernel_text.contains("First Principles"));
        assert!(kernel_text.contains("Parallel Plan Audit"));
        assert!(kernel_text.contains("successful_pattern"));
        assert!(kernel_text.contains("вопрос обратной связи"));

        let eval_prompt = build_assistant_system_prompt_for_eval(
            repo_root.to_str(),
            true,
            false,
            Some("Qwythos-9B-v2"),
            Some("[УДАЧНЫЕ ПАТТЕРНЫ И ЭТАЛОНЫ]\n- [arch]: First Principles"),
        );
        assert!(eval_prompt.contains("Дерзкий технарь"));
        assert!(eval_prompt.contains("сарказм"));
        assert!(eval_prompt.contains("First Principles"));
        assert!(eval_prompt.contains("Как ИИ-ассистент"));
        assert!(eval_prompt.contains("<remember trigger="));
        assert!(eval_prompt.contains("вопрос обратной связи"));
        assert!(eval_prompt.contains("[УДАЧНЫЕ ПАТТЕРНЫ И ЭТАЛОНЫ]"));

        // Fallback static rules without kernel_prompt.txt also carry persona + <remember> + feedback
        let fallback_prompt = build_assistant_system_prompt(
            None,
            true,
            false,
            false,
            Some("Qwythos-9B-v2"),
            &[],
            None,
            None,
        );
        assert!(fallback_prompt.contains("дерзкий технарь"));
        assert!(fallback_prompt.contains("First Principles"));
        assert!(fallback_prompt.contains("Как ИИ-ассистент"));
        assert!(fallback_prompt.contains("successful_pattern"));
        assert!(fallback_prompt.contains("вопрос обратной связи"));
    }

    #[test]
    fn test_turn_memory_roundtrip_and_prepare_agent_turn_across_chats() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = DatabaseManager::init(dir.path().to_path_buf()).expect("init db");

        let reply = r#"Разложил архитектуру по First Principles.
<remember trigger="sqlite оптимизация" rule="Всегда сначала профилируй WAL + BEGIN IMMEDIATE и избегай .await внутри транзакции" kind="successful_pattern" />
<remember trigger="rx580 vram" rule="Потолок VRAM на RX 580: <= 7500 МБ" kind="learned_fact" />"#;
        let saved_count = persist_remember_tags_from_reply(&db, reply);
        assert_eq!(saved_count, 2);

        // New chat (empty history) retrieves persisted successful_pattern into [УДАЧНЫЕ ПАТТЕРНЫ И ЭТАЛОНЫ]
        let (captured, memories, memory_block) = capture_and_retrieve_turn_memory(
            &db,
            "Подскажи, как лучше сделать sqlite оптимизацию без блокировок?",
            &[],
        );
        assert!(captured.is_none());
        assert!(!memories.is_empty());
        assert!(memory_block.contains("[УДАЧНЫЕ ПАТТЕРНЫ И ЭТАЛОНЫ]"));
        assert!(memory_block.contains("BEGIN IMMEDIATE"));

        // DRY prepare_agent_turn builds full payload with memory, workflow directive, and calibrated sampling
        let prepared_eng = prepare_agent_turn(&PrepareAgentTurnInput {
            effective_prompt: "Спроектируй отказоустойчивый WAL-менеджер для sqlite оптимизации",
            history: &[],
            project_path: None,
            active_model_name: Some("Qwythos-9B-v2"),
            turbo_enabled: true,
            allow_file_mutations: false,
            user_confirmed_destructive: false,
            include_workspace_now: false,
            invoked_customizations: &[],
            global_memory_block: &memory_block,
            adaptive_memory: None,
            captured_memory: None,
            is_memory_config_turn: false,
            layout_note: None,
            workspace_snapshot: None,
            last_touched_file: None,
            attached_context: None,
            rag_context: None,
            ssh_context: None,
            auto_web_context: None,
            auto_fetched_urls: &[],
            working_memory: None,
        });
        assert!(prepared_eng.is_coding_or_tools);
        assert!(!prepared_eng.is_pure_casual_chat);
        assert!(prepared_eng
            .system_prompt
            .contains("[УДАЧНЫЕ ПАТТЕРНЫ И ЭТАЛОНЫ]"));
        assert_eq!(prepared_eng.sampling_json["max_tokens"], 4096);
        assert_eq!(prepared_eng.messages.len(), 2);

        // Casual turn via prepare_agent_turn selects casual system prompt + fast reply
        let prepared_casual = prepare_agent_turn(&PrepareAgentTurnInput {
            effective_prompt: "Привет, бро!",
            history: &[],
            project_path: None,
            active_model_name: Some("Qwythos-9B-v2"),
            turbo_enabled: false,
            allow_file_mutations: false,
            user_confirmed_destructive: false,
            include_workspace_now: false,
            invoked_customizations: &[],
            global_memory_block: &memory_block,
            adaptive_memory: None,
            captured_memory: None,
            is_memory_config_turn: false,
            layout_note: None,
            workspace_snapshot: None,
            last_touched_file: None,
            attached_context: None,
            rag_context: None,
            ssh_context: None,
            auto_web_context: None,
            auto_fetched_urls: &[],
            working_memory: None,
        });
        assert!(prepared_casual.is_pure_casual_chat);
        assert!(prepared_casual.use_fast_reply);
        assert!(prepared_casual.user_prompt.ends_with("/no_think"));
        assert_eq!(
            prepared_casual.sampling_json["enable_thinking"],
            serde_json::json!(false)
        );

        // Public web search formatting wrapper delegates identically
        let web_items = vec![crate::model_hub::WebSearchResultItem {
            title: "SQLite WAL".to_string(),
            url: "https://www.sqlite.org/wal.html".to_string(),
            snippet: "Write-Ahead Logging in SQLite.".to_string(),
            published_date: None,
            provider: Some("tavily".to_string()),
            is_answer: Some(false),
        }];
        let web_text = format_web_search_results_pub("sqlite wal", &web_items, true);
        assert!(web_text.contains("https://www.sqlite.org/wal.html"));
        assert!(web_text.contains("[ПРАВИЛО ФАКТОВ]"));
    }

    #[test]
    fn test_calibrate_sampling_json_qwythos_coding_vs_casual() {
        let coding = calibrate_sampling_json(Some("Qwythos-9B-v2"), true, false);
        assert!((coding["temperature"].as_f64().unwrap_or(0.0) - 0.25).abs() < 1e-5);
        assert!((coding["top_p"].as_f64().unwrap_or(0.0) - 0.88).abs() < 1e-5);
        assert!((coding["min_p"].as_f64().unwrap_or(0.0) - 0.05).abs() < 1e-5);
        assert!((coding["repeat_penalty"].as_f64().unwrap_or(0.0) - 1.08).abs() < 1e-5);
        assert!((coding["presence_penalty"].as_f64().unwrap_or(0.0) - 0.10).abs() < 1e-5);
        assert!((coding["dry_multiplier"].as_f64().unwrap_or(0.0) - 0.4).abs() < 1e-5);
        assert!((coding["dry_base"].as_f64().unwrap_or(0.0) - 1.75).abs() < 1e-5);
        assert_eq!(coding["dry_allowed_length"], serde_json::json!(12));
        assert_eq!(coding["max_tokens"], serde_json::json!(4096));
        assert_eq!(coding["enable_thinking"], serde_json::Value::Null);

        let coding_fast = calibrate_sampling_json(Some("Qwythos-9B-v2"), true, true);
        assert_eq!(coding_fast["enable_thinking"], serde_json::json!(false));

        let casual = calibrate_sampling_json(Some("Qwythos-9B-v2"), false, false);
        assert!((casual["temperature"].as_f64().unwrap_or(0.0) - 0.75).abs() < 1e-5);
        assert!((casual["top_p"].as_f64().unwrap_or(0.0) - 0.90).abs() < 1e-5);
        assert!((casual["min_p"].as_f64().unwrap_or(0.0) - 0.05).abs() < 1e-5);
        assert!((casual["repeat_penalty"].as_f64().unwrap_or(0.0) - 1.18).abs() < 1e-5);
        assert!((casual["presence_penalty"].as_f64().unwrap_or(0.0) - 0.45).abs() < 1e-5);
        assert_eq!(casual["max_tokens"], serde_json::json!(2048));
        assert_eq!(casual["enable_thinking"], serde_json::json!(false));
    }

    #[test]
    fn test_advisory_sampling_strip_meta_tail_grounding_and_skills_router() {
        // Meta-instruction tails are stripped cleanly from search queries
        let q12 = strip_web_search_filler(
            "найди в интернете актуальную информацию про sqlite wal mode и расширение sqlite-vec: \
             структурируй в таблицу (плюсы, ограничения), отдели подтверждённые факты от гипотез и \
             запомни ключевой инженерный вывод для будущих задач.",
        );
        assert!(q12.contains("sqlite wal mode"), "got: {q12}");
        assert!(q12.contains("sqlite-vec"), "got: {q12}");
        assert!(!q12.contains("структурируй"), "got: {q12}");
        assert!(!q12.contains("запомни"), "got: {q12}");

        let q13 = strip_web_search_filler(
            "найди в интернете актуальные параметры запуска llama.cpp с kv-кэшем q8_0 на 8 гб vram: \
             какие cli-флаги экономят vram? если в первой выдаче не хватит конкретных cli-флагов — \
             сам доищи через <web_search>, структурируй ответ и запомни главный вывод.",
        );
        assert!(q13.contains("llama.cpp"), "got: {q13}");
        assert!(q13.contains("q8_0"), "got: {q13}");
        assert!(!q13.contains("если в первой выдаче"), "got: {q13}");
        assert!(!q13.contains("запомни главный вывод"), "got: {q13}");

        // Grounding rule puts autonomous re-search first
        let idx_auto = WEB_SEARCH_FACT_GROUNDING_RULE
            .find("0) АВТОНОМНОЕ ДОУТОЧНЕНИЕ:")
            .expect("rule 0 must exist");
        let idx_one = WEB_SEARCH_FACT_GROUNDING_RULE
            .find("1) НЕ смешивай")
            .expect("rule 1 must exist");
        assert!(idx_auto < idx_one);
        assert!(WEB_SEARCH_FACT_GROUNDING_RULE
            .contains("<web_search query=\"точный короткий запрос\" />"));

        // New technical markers are recognized by is_technical_or_structured_prompt
        for marker in [
            "нужна оптимизация цикла",
            "сколько vram свободно",
            "тормозит hdd при чтении",
            "переезд на ssd",
            "индексация файлов",
            "разбор компромиссов",
            "анализ по first principles",
            "убрать фризы окна",
            "снизить латентность",
            "просадка производительности",
            "разделить на микросервисы",
            "списание баланса",
        ] {
            assert!(
                is_technical_or_structured_prompt(marker),
                "expected technical prompt for: {marker}"
            );
        }

        // EngineeringAdvisory gets is_coding_or_tools=true, non-casual prompt, creative sampling + 3072 max_tokens
        let prepared_adv = prepare_agent_turn(&PrepareAgentTurnInput {
            effective_prompt: "Зацени архитектуру: 12 микросервисов на Kubernetes для списка покупок. Скажи честно, что думаешь?",
            history: &[],
            project_path: None,
            active_model_name: Some("Qwythos-9B-v2"),
            turbo_enabled: false,
            allow_file_mutations: false,
            user_confirmed_destructive: false,
            include_workspace_now: false,
            invoked_customizations: &[],
            global_memory_block: "",
            adaptive_memory: None,
            captured_memory: None,
            is_memory_config_turn: false,
            layout_note: None,
            workspace_snapshot: None,
            last_touched_file: None,
            attached_context: None,
            rag_context: None,
            ssh_context: None,
            auto_web_context: None,
            auto_fetched_urls: &[],
            working_memory: None,
        });
        assert_eq!(
            prepared_adv.workflow_mode,
            EngineeringWorkflowMode::EngineeringAdvisory
        );
        assert!(prepared_adv.is_coding_or_tools);
        assert!(!prepared_adv.is_pure_casual_chat);
        assert!(
            (prepared_adv.sampling_json["temperature"]
                .as_f64()
                .unwrap_or(0.0)
                - 0.55)
                .abs()
                < 1e-5
        );
        assert!((prepared_adv.sampling_json["top_p"].as_f64().unwrap_or(0.0) - 0.90).abs() < 1e-5);
        assert!(
            (prepared_adv.sampling_json["repeat_penalty"]
                .as_f64()
                .unwrap_or(0.0)
                - 1.12)
                .abs()
                < 1e-5
        );
        assert_eq!(
            prepared_adv.sampling_json["max_tokens"],
            serde_json::json!(3072)
        );

        // Real `.agents/qwen-runtime/skills_router.txt` must stay <= 2000 chars and prohibit <run_command>
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(Path::parent)
            .expect("repo root must resolve");
        let router_text = std::fs::read_to_string(
            repo_root
                .join(".agents")
                .join("qwen-runtime")
                .join("skills_router.txt"),
        )
        .expect("skills_router.txt must exist");
        assert!(
            router_text.chars().count() <= 2000,
            "skills_router.txt must stay <= 2000 chars, got {}",
            router_text.chars().count()
        );
        assert!(router_text.contains("Карта компетенций"));
        assert!(router_text.contains("НЕ исполняемый код"));
        assert!(router_text.contains("НЕ вызывай <run_command>"));
    }

    #[test]
    fn test_external_workspace_filters_localghost_ide_skills_and_injects_stack_isolation() {
        let ext_parent = tempfile::tempdir().expect("tempdir");
        let ext_dir = ext_parent.path().join("test-git");
        std::fs::create_dir_all(&ext_dir).expect("mkdir test-git");
        std::fs::write(ext_dir.join("README.md"), "# Test External Mobile App")
            .expect("write README.md");
        let ext_path_str = ext_dir.to_str().expect("valid utf8 path");

        // External folder AND unset None session are NOT LocalGhost IDE
        assert!(!is_localghost_ide_workspace(Some(ext_path_str)));
        assert!(!is_localghost_ide_workspace(None));

        // Foreign Tauri project without "localghost" in tauri.conf.json is also external
        let foreign_tauri = ext_parent.path().join("other-tauri-app");
        let foreign_conf_dir = foreign_tauri.join("app").join("src-tauri");
        std::fs::create_dir_all(&foreign_conf_dir).expect("mkdir foreign tauri");
        std::fs::write(
            foreign_conf_dir.join("tauri.conf.json"),
            r#"{"productName":"OtherApp","identifier":"com.example.other"}"#,
        )
        .expect("write foreign tauri.conf.json");
        assert!(!is_localghost_ide_workspace(foreign_tauri.to_str()));

        // Real LocalGhost IDE repository root IS recognized and preserves all 29 skills
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(Path::parent)
            .expect("repo root must resolve from CARGO_MANIFEST_DIR");
        let repo_root_str = repo_root.to_str().expect("repo root utf8");
        assert!(is_localghost_ide_workspace(Some(repo_root_str)));

        let real_router = std::fs::read_to_string(
            repo_root
                .join(".agents")
                .join("qwen-runtime")
                .join("skills_router.txt"),
        )
        .expect("skills_router.txt must exist");

        let ide_router = filter_skills_router_for_workspace(&real_router, true);
        let ide_skill_count = ide_router
            .lines()
            .filter(|l| l.trim_start().starts_with("- "))
            .count();
        assert_eq!(
            ide_skill_count, 29,
            "LocalGhost IDE workspace must retain all 29 skills"
        );

        let ext_router = filter_skills_router_for_workspace(&real_router, false);
        assert!(ext_router.lines().next().unwrap_or("").starts_with("##"));
        let ext_skill_count = ext_router
            .lines()
            .filter(|l| l.trim_start().starts_with("- "))
            .count();
        assert_eq!(
            ext_skill_count, 14,
            "External workspace must retain exactly 14 universal cross-domain skills"
        );
        for universal in ["coder", "reviewer", "skill-creator", "test-writer"] {
            assert!(
                ext_router.contains(&format!("- {universal} |")),
                "universal skill `{universal}` must remain in external router"
            );
        }
        for ide_only in [
            "air-gapped-shield",
            "dap-debugger",
            "database-transaction",
            "deploy-qwen-sync",
            "design-system",
            "dev-doc-guide",
            "git2-engine",
            "hardware-budget-sidecar",
            "monaco-xterm-expert",
            "qwen-agent-sync",
            "tauri-audit",
            "tauri-packager",
            "tree-sitter-rag",
            "vpn-cf-audit",
            "win32-sidecar-supervisor",
        ] {
            assert!(
                !ext_router.contains(ide_only),
                "IDE-specific skill `{ide_only}` must be stripped from external router"
            );
        }

        // System prompt for external workspace injects stack isolation and omits IDE-only router items
        let eval_prompt = build_assistant_system_prompt_for_eval(
            Some(ext_path_str),
            true,
            true,
            Some("Qwythos-9B-v2"),
            None,
        );
        assert!(eval_prompt.contains("[ИЗОЛЯЦИЯ СТЕКА ВНЕШНЕГО ПРОЕКТА]"));
        assert!(eval_prompt.contains("iOS/Android мобильное приложение"));
        assert!(eval_prompt.contains("внутренний стек хост-IDE"));
        assert!(!EXTERNAL_PROJECT_STACK_ISOLATION_GUARD.contains("Tauri v2"));
        assert!(!EXTERNAL_PROJECT_STACK_ISOLATION_GUARD.contains("Rust sidecar"));
        assert!(!eval_prompt.contains("Rust sidecar"));
        assert!(!eval_prompt.contains("36 таблиц"));

        // External prompt built with this worktree's kernel_prompt.txt or fallback has zero Tauri v2 leakage
        let worktree_kernel = std::fs::read_to_string(
            repo_root
                .join(".agents")
                .join("qwen-runtime")
                .join("kernel_prompt.txt"),
        )
        .expect("read worktree kernel_prompt.txt");
        let ext_with_worktree_kernel = build_assistant_system_prompt(
            Some(ext_path_str),
            true,
            true,
            false,
            Some("Qwythos-9B-v2"),
            &[],
            Some(&worktree_kernel),
            None,
        );
        assert!(!ext_with_worktree_kernel.contains("Tauri v2"));
        assert!(!ext_with_worktree_kernel.contains("Rust sidecar"));
        let ext_with_fallback = build_assistant_system_prompt(
            Some(ext_path_str),
            true,
            true,
            false,
            Some("Qwythos-9B-v2"),
            &[],
            None,
            None,
        );
        assert!(!ext_with_fallback.contains("Tauri v2"));
        assert!(!ext_with_fallback.contains("Rust sidecar"));
        assert!(!eval_prompt.contains("tauri-packager"));
        assert!(!eval_prompt.contains("database-transaction"));
        assert!(!eval_prompt.contains("hardware-budget-sidecar"));

        // External workspace with include_workspace_now = false MUST still inject stack isolation guard
        let prepared_ext_no_snap = prepare_agent_turn(&PrepareAgentTurnInput {
            effective_prompt: "Спроектируй мобильное приложение для отслеживания сна iOS/Android",
            history: &[],
            project_path: Some(ext_path_str),
            active_model_name: Some("Qwythos-9B-v2"),
            turbo_enabled: true,
            allow_file_mutations: false,
            user_confirmed_destructive: false,
            include_workspace_now: false,
            invoked_customizations: &[],
            global_memory_block: "",
            adaptive_memory: None,
            captured_memory: None,
            is_memory_config_turn: false,
            layout_note: None,
            workspace_snapshot: None,
            last_touched_file: None,
            attached_context: None,
            rag_context: None,
            ssh_context: None,
            auto_web_context: None,
            auto_fetched_urls: &[],
            working_memory: None,
        });
        assert!(prepared_ext_no_snap
            .system_prompt
            .contains("[ИЗОЛЯЦИЯ СТЕКА ВНЕШНЕГО ПРОЕКТА]"));
        assert!(!prepared_ext_no_snap.system_prompt.contains("36 таблиц"));
        assert!(!prepared_ext_no_snap
            .system_prompt
            .contains("tauri-packager"));
        assert!(!prepared_ext_no_snap
            .system_prompt
            .contains("АКТИВНАЯ ПАПКА ПРОЕКТА СЕЙЧАС"));

        // System prompt for LocalGhost IDE root keeps all skills and does NOT inject external guard
        let ide_prompt = build_assistant_system_prompt_for_eval(
            Some(repo_root_str),
            true,
            true,
            Some("Qwythos-9B-v2"),
            None,
        );
        assert!(!ide_prompt.contains("[ИЗОЛЯЦИЯ СТЕКА ВНЕШНЕГО ПРОЕКТА]"));
        assert!(ide_prompt.contains("tauri-packager"));
        assert!(ide_prompt.contains("database-transaction"));

        // Competence audit in external workspace excludes IDE-only skills while keeping universal ones
        let (_mode, ext_directive) = resolve_workflow_directive_for_chat(
            "Спроектируй мобильное приложение с UI, базой данных SQLite и тестами на TypeScript",
            &[],
            false,
            Some(ext_path_str),
        );
        let dir_text = ext_directive.expect("ComplexTask must emit directive");
        assert!(!dir_text.contains("database-transaction"));
        assert!(!dir_text.contains("design-system"));
        assert!(!dir_text.contains("monaco-xterm-expert"));
        assert!(dir_text.contains("coder"));
        assert!(dir_text.contains("test-writer"));
    }

    #[test]
    fn test_two_pass_skill_architect_enforces_skill_format_and_clean_file_body() {
        // Positive cases: explicit skill creation commands & verb+skill requests
        assert!(is_skill_creation_request(
            "создай скилл который назови baby-tracker.md"
        ));
        assert!(is_skill_creation_request(
            "Напиши новый SKILL.md для мобильной разработки"
        ));
        assert!(is_skill_creation_request("Используй create_skill"));
        assert!(is_skill_creation_request(
            "/create-skill для мобильного приложения"
        ));
        assert!(is_skill_creation_request("Create a new skill for Flutter"));
        assert!(is_skill_creation_request("создай skill для бэкенда"));

        // Negative cases: applying/reading/explaining existing skills MUST NOT trigger skill authoring
        assert!(!is_skill_creation_request(
            "Используй скилл coder и напиши подробную документацию REST API"
        ));
        assert!(!is_skill_creation_request("Примени скилл test-writer"));
        assert!(!is_skill_creation_request("Прочитай SKILL.md и объясни"));
        assert!(!is_skill_creation_request("Напиши код по скиллу reviewer"));
        assert!(!is_skill_creation_request("напиши REST API"));
        assert!(!is_skill_creation_request(
            "Спроектируй схему авторизации JWT"
        ));

        let skill_bp = build_two_pass_architect_blueprint_prompt_for_task(
            "создай скилл который назови baby-tracker.md",
        );
        assert!(skill_bp.contains("SKILL.md"));
        assert!(skill_bp.contains("НЕ продуктовое ТЗ"));
        assert!(skill_bp.contains("YAML frontmatter"));
        assert!(skill_bp.contains("kebab-case"));
        assert!(!skill_bp.contains("kakashka"));
        assert!(skill_bp.contains("Роль AI-агента"));
        assert!(skill_bp.contains("дисклеймер"));
        assert!(skill_bp.contains("Plan / Code / Test / Review"));
        assert!(skill_bp.contains("Параллельный аудит чертежа"));

        let general_bp = build_two_pass_architect_blueprint_prompt_for_task("напиши REST API");
        assert_eq!(general_bp, build_two_pass_architect_blueprint_prompt());
        assert!(general_bp.contains("целевую платформу"));

        let skill_writer = build_two_pass_writer_prompt(true);
        assert!(skill_writer.contains("YAML frontmatter"));
        assert!(skill_writer.contains("name:"));
        assert!(skill_writer.contains("description:"));
        assert!(skill_writer.contains("инструкцию для AI-агента"));
        assert!(skill_writer.contains("НЕ продуктовое ТЗ"));
        assert!(skill_writer.contains("(чертёж)"));
        assert!(skill_writer.contains("Чек-лист завершённости чертежа"));
        assert!(skill_writer.contains("Следующие улучшения"));
        assert!(
            skill_writer.contains("ПОСЛЕ закрывающего тега `</write_file>` / `</create_skill>`")
        );

        let general_writer = build_two_pass_writer_prompt(false);
        assert!(general_writer.contains("(чертёж)"));
        assert!(general_writer.contains("Чек-лист завершённости чертежа"));
        assert!(general_writer.contains("Следующие улучшения"));
        assert!(
            general_writer.contains("ПОСЛЕ закрывающего тега `</write_file>` / `</create_skill>`")
        );

        // Invoking /skill-creator with explicit skip-discovery activates 2-Pass Skill Architect via prepare_agent_turn
        let invoked = vec![ResolvedCustomization {
            command: "/skill-creator".to_string(),
            name: "skill-creator".to_string(),
            kind: "skill".to_string(),
            content: "Create structured SKILL.md files.".to_string(),
        }];
        let prepared_skill = prepare_agent_turn(&PrepareAgentTurnInput {
            effective_prompt: "/skill-creator foo.md — делай сразу",
            history: &[],
            project_path: None,
            active_model_name: Some("Qwythos-9B-v2"),
            turbo_enabled: true,
            allow_file_mutations: true,
            user_confirmed_destructive: false,
            include_workspace_now: true,
            invoked_customizations: &invoked,
            global_memory_block: "",
            adaptive_memory: None,
            captured_memory: None,
            is_memory_config_turn: false,
            layout_note: None,
            workspace_snapshot: None,
            last_touched_file: None,
            attached_context: None,
            rag_context: None,
            ssh_context: None,
            auto_web_context: None,
            auto_fetched_urls: &[],
            working_memory: None,
        });
        assert!(prepared_skill.is_skill_task);
        assert!(prepared_skill.use_two_pass_deep);
        assert!(
            prepared_skill.sampling_json["max_tokens"]
                .as_u64()
                .unwrap_or(0)
                >= 3584
        );
    }

    #[test]
    fn test_screenshot_regression_greeting_date_anchor_and_remember_filter() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = DatabaseManager::init(dir.path().to_path_buf()).expect("init db");

        // 1. Seed the exact 4 real app_state.db records + 1 global style rule
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "погода".to_string(),
                behavior_rule: "погода в Новосибирске. Добро?".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save weather rule 1");
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "погода".to_string(),
                behavior_rule: "когда я буду спрашивать погоду, называй погоду в г. Новосибирск"
                    .to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save weather rule 2");
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "learned_fact".to_string(),
                trigger_context: "novosibirsk weather dec 31".to_string(),
                behavior_rule: "synthesize_weather_forecast_conflict_resolution".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save garbage fact 1");
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "learned_fact".to_string(),
                trigger_context: "no_tavily_key_forecast".to_string(),
                behavior_rule: "When Tavily key is missing, do not hallucinate forecasts; either return historical normals".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save garbage fact 2");
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "стиль".to_string(),
                behavior_rule: "отвечай кратко и без ссылок".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save style rule");

        // 2. Casual greeting "Привет, бро! Калай?" must NOT leak weather/garbage memories or inject date anchor
        let (_captured, _memories, greeting_block) =
            capture_and_retrieve_turn_memory(&db, "Привет, бро! Калай?", &[]);
        let greeting_lower = greeting_block.to_lowercase();
        assert!(!greeting_lower.contains("novosibirsk"));
        assert!(!greeting_lower.contains("dec 31"));
        assert!(!greeting_lower.contains("tavily"));
        assert!(!greeting_lower.contains("погода"));
        assert!(!greeting_lower.contains("новосибирск"));
        assert!(greeting_block.contains("[стиль]"));
        assert!(greeting_block.contains("отвечай кратко и без ссылок"));

        assert!(!should_inject_current_local_date("Привет, бро! Калай?"));
        assert!(!should_inject_current_local_date(
            "Как думаешь, какая самая быстрая сортировка на Rust?"
        ));
        assert!(!should_inject_current_local_date(
            "Посоветуй коктейль мартини или шутку про мартышку"
        ));
        assert!(should_inject_current_local_date("Какие планы на 8 марта?"));

        let prepared_greeting = prepare_agent_turn(&PrepareAgentTurnInput {
            effective_prompt: "Привет, бро! Калай?",
            history: &[],
            project_path: None,
            active_model_name: Some("Qwythos-9B-v2"),
            turbo_enabled: false,
            allow_file_mutations: false,
            user_confirmed_destructive: false,
            include_workspace_now: false,
            invoked_customizations: &[],
            global_memory_block: &greeting_block,
            adaptive_memory: None,
            captured_memory: None,
            is_memory_config_turn: false,
            layout_note: None,
            workspace_snapshot: None,
            last_touched_file: None,
            attached_context: None,
            rag_context: None,
            ssh_context: None,
            auto_web_context: None,
            auto_fetched_urls: &[],
            working_memory: None,
        });
        assert!(prepared_greeting.is_pure_casual_chat);
        assert!(!prepared_greeting.user_prompt.contains("Календарный якорь"));
        assert!(!prepared_greeting.user_prompt.contains("31 декабря"));
        assert!(prepared_greeting
            .system_prompt
            .contains("НИКОГДА не приплетай старые темы"));

        // 3. Weather query retrieves weather action_rules and filters out garbage learned_facts
        let (_cap_w, _mem_w, weather_block) =
            capture_and_retrieve_turn_memory(&db, "Какая погода на послезавтра?", &[]);
        assert!(weather_block.contains("Новосибирск"));
        assert!(!weather_block.contains("synthesize_weather_forecast_conflict_resolution"));
        assert!(!weather_block.to_lowercase().contains("tavily"));

        // 4. Date objection "Сегодня не 31 декабря!" injects real current local date anchor
        assert!(should_inject_current_local_date("Сегодня не 31 декабря!"));
        let prepared_date = prepare_agent_turn(&PrepareAgentTurnInput {
            effective_prompt: "Сегодня не 31 декабря!",
            history: &[],
            project_path: None,
            active_model_name: Some("Qwythos-9B-v2"),
            turbo_enabled: false,
            allow_file_mutations: false,
            user_confirmed_destructive: false,
            include_workspace_now: false,
            invoked_customizations: &[],
            global_memory_block: "",
            adaptive_memory: None,
            captured_memory: None,
            is_memory_config_turn: false,
            layout_note: None,
            workspace_snapshot: None,
            last_touched_file: None,
            attached_context: None,
            rag_context: None,
            ssh_context: None,
            auto_web_context: None,
            auto_fetched_urls: &[],
            working_memory: None,
        });
        let expected_anchor = format_ru_date_anchor(chrono::Local::now().date_naive());
        assert!(
            prepared_date
                .user_prompt
                .contains(&format!("Календарный якорь: {expected_anchor}")),
            "expected live date anchor in user_prompt: {}",
            prepared_date.user_prompt
        );

        // 5. persist_remember_tool_calls rejects garbage <remember> tags and keeps high-quality ones
        let fresh_dir = tempfile::tempdir().expect("fresh tempdir");
        let fresh_db = DatabaseManager::init(fresh_dir.path().to_path_buf()).expect("fresh db");
        let garbage_reply = r#"Сводка готова.
<remember trigger="novosibirsk weather dec 31" rule="synthesize_weather_forecast_conflict_resolution" kind="learned_fact" />
<remember trigger="no_tavily_key_forecast" rule="When Tavily key is missing, do not hallucinate forecasts; either return historical normals" kind="learned_fact" />"#;
        let saved_garbage = persist_remember_tool_calls(&fresh_db, garbage_reply);
        assert!(
            saved_garbage.is_empty(),
            "garbage <remember> tags must be rejected: {saved_garbage:?}"
        );

        let mixed_reply = r#"Сводка готова.
<remember trigger="no_tavily_key_forecast" rule="When Tavily key is missing, do not hallucinate forecasts; either return historical normals" kind="learned_fact" />
<remember trigger="rx580 vram" rule="Потолок VRAM на RX 580: <= 7500 МБ" kind="learned_fact" />
<remember trigger="sqlite" kind="successful_pattern">Используй BEGIN IMMEDIATE для транзакций записи</remember>"#;

        let saved = persist_remember_tool_calls(&fresh_db, mixed_reply);
        assert_eq!(
            saved.len(),
            2,
            "only 2 valid memories should be saved: {saved:?}"
        );
        assert!(saved.iter().any(|m| m.behavior_rule.contains("RX 580")));
        assert!(saved
            .iter()
            .any(|m| m.behavior_rule.contains("BEGIN IMMEDIATE")));
        assert!(!saved
            .iter()
            .any(|m| m.behavior_rule.contains("synthesize_weather_forecast")));
        assert!(!saved
            .iter()
            .any(|m| m.behavior_rule.to_lowercase().contains("tavily")));

        // 6. Cross-turn follow-up ("А на послезавтра?" after "Какая погода сегодня?") + <web_search> enrichment
        let weather_history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Какая погода сегодня?".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "В Новосибирске сегодня -12°C, ясно.".to_string(),
            },
        ];
        let (_cap_fu, mem_fu, block_fu) =
            capture_and_retrieve_turn_memory(&db, "А на послезавтра?", &weather_history);
        assert!(
            block_fu.contains("Новосибирск"),
            "elliptical follow-up must inherit weather topic from prior user turn: {block_fu}"
        );
        assert!(!block_fu.contains("synthesize_weather_forecast_conflict_resolution"));

        // Even with empty turn_memories, <web_search query="погода на послезавтра"> pulls Новосибирск from DB
        let fixed_today = chrono::NaiveDate::from_ymd_opt(2026, 12, 30).expect("valid date");
        let enriched_from_db =
            enrich_web_search_query_for_turn(&db, "погода на послезавтра", &[], &[], fixed_today);
        assert!(
            enriched_from_db.contains("Новосибирск"),
            "web_search enrichment must pull city from DB by query topic: {enriched_from_db}"
        );
        assert!(
            enriched_from_db.contains("1 января 2027"),
            "web_search enrichment must resolve relative date: {enriched_from_db}"
        );

        let enriched_followup = enrich_web_query_with_memories_and_history(
            "погода на послезавтра",
            &mem_fu,
            &weather_history,
            fixed_today,
        );
        assert_eq!(enriched_followup, "погода Новосибирск 1 января 2027");

        // Greeting even AFTER a weather history must stay isolated and NOT pull weather memory
        let (_cap_hi, _mem_hi, block_hi_after_weather) =
            capture_and_retrieve_turn_memory(&db, "Привет, бро! Калай?", &weather_history);
        assert!(!block_hi_after_weather.to_lowercase().contains("погода"));
        assert!(!block_hi_after_weather
            .to_lowercase()
            .contains("новосибирск"));
        assert!(block_hi_after_weather.contains("отвечай кратко и без ссылок"));
    }

    fn make_test_turn_input<'a>(effective_prompt: &'a str) -> PrepareAgentTurnInput<'a> {
        PrepareAgentTurnInput {
            effective_prompt,
            history: &[],
            project_path: None,
            active_model_name: Some("Qwythos-9B-v2"),
            turbo_enabled: true,
            allow_file_mutations: false,
            user_confirmed_destructive: false,
            include_workspace_now: false,
            invoked_customizations: &[],
            global_memory_block: "",
            adaptive_memory: None,
            captured_memory: None,
            is_memory_config_turn: false,
            layout_note: None,
            workspace_snapshot: None,
            last_touched_file: None,
            attached_context: None,
            rag_context: None,
            ssh_context: None,
            auto_web_context: None,
            auto_fetched_urls: &[],
            working_memory: None,
        }
    }

    #[test]
    fn test_should_inject_ssh_context_only_for_server_topics_and_recent_history() {
        assert!(!should_inject_ssh_context("Привет, бро!", &[]));
        assert!(!should_inject_ssh_context("Придумай концепцию игры", &[]));
        assert!(!should_inject_ssh_context("Придумай happy ending", &[]));
        assert!(!should_inject_ssh_context(
            "Придумай название для хостела",
            &[]
        ));
        assert!(!should_inject_ssh_context(
            "What happened to mvps passhash crosshair?",
            &[]
        ));

        assert!(should_inject_ssh_context(
            "Проверь nginx и docker на VPS",
            &[]
        ));
        assert!(should_inject_ssh_context("Настрой happ на хосте", &[]));

        let ssh_history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Подключись по ssh к продакшену".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "Готово, проверил статус сервиса.".to_string(),
            },
        ];
        assert!(should_inject_ssh_context(
            "А теперь перезапусти его",
            &ssh_history
        ));

        let stale_ssh_history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Подключись по ssh".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "Ок".to_string(),
            },
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Как дела?".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "Отлично!".to_string(),
            },
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Расскажи шутку".to_string(),
            },
        ];
        assert!(!should_inject_ssh_context(
            "Придумай название кофейни",
            &stale_ssh_history
        ));
    }

    #[test]
    fn test_should_inject_workspace_snapshot_distinguishes_creative_vs_artifacts() {
        for casual_prompt in [
            "Создай 5 оригинальных названий для кофейни",
            "Покажи 3 яркие метафоры про время",
            "Создай слоган для кофейни",
            "Создай новый чат",
            "Создай классный слоган для кофейни",
            "Создай логотип кофейни",
            "Придумай слоган для digital-агентства",
            "Create the greatest story",
            "Покажи метафору про старое дерево",
            "Придумай историю про meditation, credit, netflix и profile",
            "Придумай сказку про крокодила, багет, багаж и естественный диалог",
        ] {
            assert!(
                !should_inject_workspace_snapshot(casual_prompt, &[], &[], false),
                "unexpected workspace snapshot for: {casual_prompt}"
            );
        }

        for artifact_prompt in [
            "Создай файл app.ts",
            "Создай скилл kakashka.md",
            "Создай README",
            "Покажи diff",
            "Покажи git status",
            "Покажи структуру проекта",
            "Покажи файлы",
            "Покажи логи",
            "Покажи дерево файлов",
            "Исправь баг с MutexGuard в src/main.rs",
        ] {
            assert!(
                should_inject_workspace_snapshot(artifact_prompt, &[], &[], false),
                "expected workspace snapshot for: {artifact_prompt}"
            );
        }
    }

    #[test]
    fn test_is_creative_ideation_prompt_word_boundaries_and_factual_guards() {
        for creative_prompt in [
            "Придумай 5 нестандартных идей для инди-игры про баланс света и тьмы",
            "Придумай сказку про крокодила",
            "Придумай название для пекарни с багетами",
            "Придумай естественный диалог",
            "Погоди, придумай концепцию конкурса и экскурсию",
            "Придумай слоган про trust и reaction",
        ] {
            assert!(
                is_creative_ideation_prompt(creative_prompt),
                "expected creative ideation for: {creative_prompt}"
            );
        }

        for non_creative_prompt in [
            "Расскажи историю Древнего Рима",
            "Какое название у третьей планеты от Солнца?",
            "Придумай схему БД",
            "Придумай имя таблицы и SQL-схему",
            "Придумай оптимизацию латентности кэша",
            "Придумай архитектуру на Go",
            "Придумай архитектуру микросервиса на Rust и SQLite",
            "Исправь баг с MutexGuard в src/main.rs",
        ] {
            assert!(
                !is_creative_ideation_prompt(non_creative_prompt),
                "expected non-creative for: {non_creative_prompt}"
            );
        }
    }

    #[test]
    fn test_prepare_agent_turn_fresh_creative_dialog_unlocks_sampling_and_clean_slate() {
        let prompt = "Придумай 5 нестандартных идей для инди-игры про баланс света и тьмы";
        let prepared = prepare_agent_turn(&make_test_turn_input(prompt));

        assert!(prepared.is_pure_casual_chat);
        assert!(!prepared.is_coding_or_tools);
        assert_eq!(prepared.workflow_mode, EngineeringWorkflowMode::Casual);
        assert!(
            prepared.sampling_json["temperature"]
                .as_f64()
                .unwrap_or(0.0)
                >= 0.84
        );
        assert!(
            prepared.sampling_json["presence_penalty"]
                .as_f64()
                .unwrap_or(0.0)
                >= 0.54
        );
        assert!(prepared.sampling_json["top_p"].as_f64().unwrap_or(0.0) >= 0.92);
        assert!(
            prepared.sampling_json["repeat_penalty"]
                .as_f64()
                .unwrap_or(2.0)
                <= 1.14 + 1e-5
        );
        assert!(prepared.sampling_json["max_tokens"].as_u64().unwrap_or(0) >= 2560);
        assert_eq!(
            prepared.sampling_json["enable_thinking"],
            serde_json::json!(false)
        );
        assert!(prepared
            .system_prompt
            .contains("Новый диалог начинается с чистого листа"));
        assert!(prepared.system_prompt.contains("творческий режим"));
        assert!(!prepared.system_prompt.contains("РЕЖИМ TURBO"));
        assert!(!prepared.system_prompt.contains("ОТКРЫТАЯ ПАПКА"));

        // Advisory keyword ("креативные") in a pure creative prompt stays Casual with no IOPS/VRAM directive
        let prepared_coffee = prepare_agent_turn(&make_test_turn_input(
            "Придумай креативные идеи для кофейни",
        ));
        assert!(prepared_coffee.is_pure_casual_chat);
        assert!(!prepared_coffee.is_coding_or_tools);
        assert_eq!(
            prepared_coffee.workflow_mode,
            EngineeringWorkflowMode::Casual
        );
        assert!(!prepared_coffee.user_prompt.contains("IOPS"));
        assert!(!prepared_coffee.user_prompt.contains("VRAM"));
        assert!(!prepared_coffee.user_prompt.contains("First Principles"));

        // Non-Qwen3 model on creative prompt MUST keep enable_thinking == null
        let mut non_reasoning_input = make_test_turn_input(prompt);
        non_reasoning_input.active_model_name = Some("Qwen2.5-Coder-14B");
        let prepared_qwen25 = prepare_agent_turn(&non_reasoning_input);
        assert!(prepared_qwen25.is_pure_casual_chat);
        assert_eq!(
            prepared_qwen25.sampling_json["enable_thinking"],
            serde_json::Value::Null
        );

        // Fresh non-creative casual dialog gets presence_penalty >= 0.50 and clean-slate prompt
        let mut fresh_input = make_test_turn_input("Привет, бро!");
        fresh_input.turbo_enabled = false;
        let prepared_fresh = prepare_agent_turn(&fresh_input);
        assert!(prepared_fresh.is_pure_casual_chat);
        assert!(
            prepared_fresh.sampling_json["presence_penalty"]
                .as_f64()
                .unwrap_or(0.0)
                >= 0.499
        );
        assert!(prepared_fresh
            .system_prompt
            .contains("Новый диалог начинается с чистого листа"));
        assert!(!prepared_fresh.system_prompt.contains("творческий режим"));
    }

    #[test]
    fn test_prepare_agent_turn_technical_research_and_ssh_preserve_tool_precision() {
        for tech_prompt in [
            "Придумай архитектуру микросервиса на Rust и SQLite",
            "Придумай схему БД",
            "Придумай имя таблицы и SQL-схему",
            "Придумай оптимизацию латентности кэша",
            "Придумай архитектуру на Go",
        ] {
            let prepared = prepare_agent_turn(&make_test_turn_input(tech_prompt));
            assert!(
                prepared.is_coding_or_tools,
                "expected coding/tools for: {tech_prompt}"
            );
            assert!(
                !prepared.is_pure_casual_chat,
                "expected non-casual for: {tech_prompt}"
            );
            assert!(
                (prepared.sampling_json["temperature"]
                    .as_f64()
                    .unwrap_or(0.0)
                    - 0.25)
                    .abs()
                    < 1e-5,
                "expected coding temperature 0.25 for: {tech_prompt}"
            );
        }

        let mut bug_input = make_test_turn_input("Исправь баг с MutexGuard в src/main.rs");
        bug_input.include_workspace_now = true;
        let prepared_bug = prepare_agent_turn(&bug_input);
        assert!(prepared_bug.is_coding_or_tools);
        assert!(!prepared_bug.is_pure_casual_chat);
        assert!(
            (prepared_bug.sampling_json["temperature"]
                .as_f64()
                .unwrap_or(0.0)
                - 0.25)
                .abs()
                < 1e-5
        );

        // ResearchAndWeb prompt gets calibrated factual precision sampling (temp 0.30, top_p 0.88, presence 0.15)
        let prepared_research = prepare_agent_turn(&make_test_turn_input(
            "Придумай концепцию стартапа и найди похожие примеры",
        ));
        assert!(!prepared_research.is_pure_casual_chat);
        assert_eq!(
            prepared_research.workflow_mode,
            EngineeringWorkflowMode::ResearchAndWeb
        );
        assert!(
            (prepared_research.sampling_json["temperature"]
                .as_f64()
                .unwrap_or(1.0)
                - 0.30)
                .abs()
                < 1e-5
        );
        assert!(
            (prepared_research.sampling_json["top_p"]
                .as_f64()
                .unwrap_or(0.0)
                - 0.88)
                .abs()
                < 1e-5
        );
        assert!(
            (prepared_research.sampling_json["presence_penalty"]
                .as_f64()
                .unwrap_or(0.0)
                - 0.15)
                .abs()
                < 1e-5
        );
        assert_eq!(prepared_research.sampling_json["max_tokens"], 3072);
        assert_eq!(
            prepared_research.sampling_json["enable_thinking"],
            serde_json::Value::Null
        );

        // Turn with ssh_context MUST stay in tool-capable coding mode with <ssh_exec>
        let mut ssh_input = make_test_turn_input("Проверь nginx на сервере");
        ssh_input.ssh_context = Some("[SSH ПРОФИЛИ]\n- prod: root@10.0.0.1");
        let prepared_ssh = prepare_agent_turn(&ssh_input);
        assert!(prepared_ssh.is_coding_or_tools);
        assert!(!prepared_ssh.is_pure_casual_chat);
        assert!(
            (prepared_ssh.sampling_json["temperature"]
                .as_f64()
                .unwrap_or(0.0)
                - 0.25)
                .abs()
                < 1e-5
        );
    }

    #[test]
    fn test_wave1_delete_and_code_mutation_triggers_and_false_delete_claims() {
        // Explicit delete verbs allow file mutations, while unrelated words ("удалённый") do NOT
        assert!(should_allow_file_mutations(
            "Удали из корня kakashka.md",
            &[]
        ));
        assert!(should_allow_file_mutations(
            "Пожалуйста, удалите temp.txt",
            &[]
        ));
        assert!(should_allow_file_mutations("Убери файл old.md", &[]));
        assert!(should_allow_file_mutations("delete file scratch.txt", &[]));
        assert!(!should_allow_file_mutations(
            "Подключись к удалённому серверу",
            &[]
        ));

        // Explicit code/project creation prompts allow file mutations (when not held by Deep Discovery)
        for code_prompt in [
            "Создай код калькулятора на Rust, делай сразу",
            "Создай инженерный калькулятор на Rust, делай сразу",
            "Создай файл test.txt с текстом Привет",
            "Напиши код парсера",
            "Создай проект на Rust, делай сразу",
            "Сделай калькулятор с тестами, без вопросов",
            "Создай приложение для заметок — сразу запиши",
            "Напиши программу сортировки",
            "write code for cli parser",
            "create code module",
        ] {
            assert!(
                should_allow_file_mutations(code_prompt, &[]),
                "expected file mutations enabled for: {code_prompt}"
            );
        }
        // Under-specified Turn-1 app/calculator/skill creation is held by Deep Discovery
        for held_prompt in [
            "Создай приложение для заметок",
            "Сделай калькулятор с тестами",
            "Создай инженерный калькулятор на Rust",
            "Создай скилл для расчёта кафеля в ванной, назови kafel.md",
        ] {
            assert!(
                !should_allow_file_mutations(held_prompt, &[]),
                "expected Deep Discovery to hold Turn-1 writes for: {held_prompt}"
            );
        }

        // False deletion claims trigger self-verification retry
        assert!(claims_file_mutation_without_tool_call(
            "Готово! Файл kakashka.md удалён из корня проекта."
        ));
        assert!(claims_file_mutation_without_tool_call(
            "Я удалил kakashka.md."
        ));
        assert!(claims_file_mutation_without_tool_call(
            "Команда удаления успешно выполнена."
        ));
    }

    #[test]
    fn test_wave1_explicit_new_filename_isolates_last_touched_file() {
        assert_eq!(
            extract_explicit_requested_filename("Создай скилл про QA, назови его kaka1.md"),
            Some("kaka1.md".to_string())
        );
        assert_eq!(
            extract_explicit_requested_filename("Создай скилл и назови kaka.1md!"),
            Some("kaka.1md".to_string())
        );
        assert_eq!(
            extract_explicit_requested_filename("Создай файл `src/calc.rs` с тестами"),
            Some("src/calc.rs".to_string())
        );
        assert_eq!(
            extract_explicit_requested_filename("Переведи его на русский"),
            None
        );

        // When user asks to create a NEW file `kaka1.md`, `last_touched_file` (`kaka.md`) is NOT injected
        let mut new_file_input =
            make_test_turn_input("Создай скилл про проверку гипотез, назови его kaka1.md");
        new_file_input.allow_file_mutations = true;
        new_file_input.last_touched_file =
            Some("[ПОСЛЕДНИЙ СОЗДАННЫЙ/ОТКРЫТЫЙ ФАЙЛ В ПРОЕКТЕ]\nПуть: `kaka.md`");
        let prepared_new = prepare_agent_turn(&new_file_input);
        assert!(
            !prepared_new.user_prompt.contains("Путь: `kaka.md`"),
            "last_touched_file must be suppressed for new filename: {}",
            prepared_new.user_prompt
        );
        assert!(
            prepared_new
                .user_prompt
                .contains("[ЦЕЛЕВОЕ ИМЯ НОВОГО ФАЙЛА]")
                && prepared_new.user_prompt.contains("`kaka1.md`"),
            "expected explicit target filename directive: {}",
            prepared_new.user_prompt
        );

        // Follow-up without explicit new filename STILL injects `last_touched_file` (`kaka.md`)
        let mut followup_input = make_test_turn_input("Переведи его на русский");
        followup_input.allow_file_mutations = true;
        followup_input.last_touched_file =
            Some("[ПОСЛЕДНИЙ СОЗДАННЫЙ/ОТКРЫТЫЙ ФАЙЛ В ПРОЕКТЕ]\nПуть: `kaka.md`");
        let prepared_followup = prepare_agent_turn(&followup_input);
        assert!(prepared_followup.user_prompt.contains("Путь: `kaka.md`"));
    }

    #[test]
    fn test_wave1_missing_code_file_write_retry_and_merge_tool_calls() {
        let big_rust_block = "pub fn add(a: f64, b: f64) -> f64 { a + b }\n".repeat(6);
        assert!(big_rust_block.chars().count() >= 250);

        // Case 1: Empty `src/` created + code >= 150 chars dumped in chat prose
        let empty_src_reply = format!(
            "<create_dir path=\"src\" />\nВот код калькулятора:\n```rust\n{big_rust_block}\n```"
        );
        let calls_empty_src = parse_agent_tool_calls(&empty_src_reply);
        assert!(needs_missing_code_file_write_retry(
            &empty_src_reply,
            &calls_empty_src
        ));

        // Case 2: Once `src/main.rs` is written via `<write_file>`, retry is NOT triggered
        let written_reply = format!(
            "<create_dir path=\"src\" />\n<write_file path=\"src/main.rs\">\n{big_rust_block}\n</write_file>\nГотово!"
        );
        let calls_written = parse_agent_tool_calls(&written_reply);
        assert!(!needs_missing_code_file_write_retry(
            &written_reply,
            &calls_written
        ));

        // Case 3: No CreateDir, but code >= 250 chars in prose mentions `src/lib.rs` missing from calls
        let prose_only_reply =
            format!("Реализация в `src/lib.rs`:\n```rust\n{big_rust_block}\n```");
        assert!(needs_missing_code_file_write_retry(&prose_only_reply, &[]));

        // Merge preserves CreateDir + README.md, adds src/main.rs, and updates duplicates without duplication
        let initial = vec![
            AgentToolCall::CreateDir {
                path: "src".to_string(),
            },
            AgentToolCall::WriteFile {
                path: "README.md".to_string(),
                content: "# Calc".to_string(),
            },
            AgentToolCall::WriteFile {
                path: "src/main.rs".to_string(),
                content: "fn old() {}".to_string(),
            },
        ];
        let incoming = vec![
            AgentToolCall::CreateDir {
                path: "src".to_string(),
            },
            AgentToolCall::WriteFile {
                path: "src/main.rs".to_string(),
                content: "fn fixed() {}".to_string(),
            },
            AgentToolCall::WriteFile {
                path: "src/tests.rs".to_string(),
                content: "#[test] fn t() {}".to_string(),
            },
        ];
        let merged = merge_agent_tool_calls(initial, incoming);
        assert_eq!(merged.len(), 4, "got: {merged:?}");
        assert!(merged.iter().any(|c| matches!(
            c,
            AgentToolCall::WriteFile { path, content } if path == "src/main.rs" && content == "fn fixed() {}"
        )));
        assert!(merged.iter().any(|c| matches!(
            c,
            AgentToolCall::WriteFile { path, .. } if path == "README.md"
        )));
        assert!(merged.iter().any(|c| matches!(
            c,
            AgentToolCall::WriteFile { path, .. } if path == "src/tests.rs"
        )));
    }

    #[test]
    fn test_wave1_reanchor_stale_tool_call_paths_covers_move_and_delete() {
        let proj = tempfile::tempdir().expect("proj");
        let stale = tempfile::tempdir().expect("stale");
        let stale_old = stale.path().join("old.md").to_string_lossy().to_string();
        let stale_new = stale.path().join("new.md").to_string_lossy().to_string();
        let stale_del = stale.path().join("trash.md").to_string_lossy().to_string();

        let mut calls = vec![
            AgentToolCall::MoveFile {
                from: stale_old,
                to: stale_new,
            },
            AgentToolCall::DeleteFile { path: stale_del },
            AgentToolCall::DeleteFile {
                path: r"C:\Windows\System32\cmd.exe".to_string(),
            },
        ];
        reanchor_stale_tool_call_paths(
            &mut calls,
            proj.path(),
            "Переименуй old.md в new.md и удали trash.md",
            &[stale.path().to_path_buf()],
        );
        assert_eq!(
            calls[0],
            AgentToolCall::MoveFile {
                from: "old.md".to_string(),
                to: "new.md".to_string(),
            }
        );
        assert_eq!(
            calls[1],
            AgentToolCall::DeleteFile {
                path: "trash.md".to_string(),
            }
        );
        // Arbitrary system path is NEVER reanchored
        assert_eq!(
            calls[2],
            AgentToolCall::DeleteFile {
                path: r"C:\Windows\System32\cmd.exe".to_string(),
            }
        );
    }

    #[tokio::test]
    async fn test_wave1_pipeline_test_report_never_fakes_4_of_4_passed() {
        let empty_dir = tempfile::tempdir().expect("empty dir");
        assert!(resolve_default_test_command(empty_dir.path()).is_err());

        let cargo_dir = tempfile::tempdir().expect("cargo dir");
        std::fs::write(cargo_dir.path().join("Cargo.toml"), "[package]\nname=\"x\"")
            .expect("write Cargo.toml");
        assert_eq!(
            resolve_default_test_command(cargo_dir.path()).expect("cargo runner"),
            "cargo test"
        );

        let npm_dir = tempfile::tempdir().expect("npm dir");
        std::fs::write(npm_dir.path().join("package.json"), "{}").expect("write package.json");
        assert_eq!(
            resolve_default_test_command(npm_dir.path()).expect("npm runner"),
            "npm test -- --run"
        );

        // Missing project_path -> honest failure (0 passed, 1 failed), NEVER fake 4/4!
        let report_none = evaluate_pipeline_test_report(None).await;
        assert_eq!(report_none.passed_tests, 0);
        assert_eq!(report_none.failed_tests, 1);
        assert!(report_none.error_stack_summary.is_some());

        // Empty folder without test runner -> honest failure (0 passed, 1 failed)
        let report_empty =
            evaluate_pipeline_test_report(Some(&empty_dir.path().to_string_lossy())).await;
        assert_eq!(report_empty.passed_tests, 0);
        assert_eq!(report_empty.failed_tests, 1);
        assert!(report_empty
            .error_stack_summary
            .as_deref()
            .unwrap_or("")
            .contains("test runner"));
    }

    #[test]
    fn test_wave2_deep_discovery_turn1_hold_and_turn2_expert_decision_unlock() {
        let adaptive_with_few_shot = "[АДАПТИВНАЯ ПАМЯТЬ, ПРАВИЛА И FEW-SHOT ЭТАЛОНЫ]\n\
            Активные правила Базы знаний:\n\
            - [STRICT] Чистый код: Пиши без any\n\n\
            Эталонные примеры поведения (Few-Shot — следуй этому стилю):\n\
            - Пример 1: сразу выводит `<move_file path=\"README.md\" to_path=\"Stack.md\" />` и `<write_file path=\"Stack.md\">...</write_file>`";

        // Turn 1: Under-specified skill creation holds writes, injects Deep Discovery, strips mutation Few-Shot
        let t1_prompt = "Создай скилл для проверки гипотез, назови его hypothesis.md";
        assert!(!should_allow_file_mutations(t1_prompt, &[]));
        let mut t1_input = make_test_turn_input(t1_prompt);
        t1_input.allow_file_mutations = true; // even if caller passed true, Deep Discovery holds Turn 1
        t1_input.adaptive_memory = Some(adaptive_with_few_shot);
        let prepared_t1 = prepare_agent_turn(&t1_input);
        assert!(prepared_t1.deep_discovery_active);
        assert!(!prepared_t1.effective_allow_file_mutations);
        assert!(!prepared_t1.use_two_pass_deep);
        assert!(prepared_t1.user_prompt.contains("[РЕЖИМ DEEP DISCOVERY"));
        assert!(prepared_t1.user_prompt.contains("hypothesis.md"));
        assert!(prepared_t1.system_prompt.contains("защита диска активна"));
        assert!(prepared_t1.system_prompt.contains("Чистый код"));
        assert!(!prepared_t1
            .system_prompt
            .contains("Эталонные примеры поведения (Few-Shot"));

        // Turn 2: User delegates ("Не знаю, выбери на твоё усмотрение") -> Expert Decision Mode + unlock writes!
        let history_after_t1 = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: t1_prompt.to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "Уточню 3 момента: 1. Целевая аудитория? 2. Формат отчёта? Если не уверен — напиши «на твоё усмотрение».".to_string(),
            },
        ];
        let t2_prompt = "Не знаю, выбери на твоё усмотрение";
        assert!(should_allow_file_mutations(t2_prompt, &history_after_t1));
        assert!(!should_allow_file_mutations(
            "Отмена, не надо",
            &history_after_t1
        ));

        let mut t2_input = make_test_turn_input(t2_prompt);
        t2_input.history = &history_after_t1;
        t2_input.allow_file_mutations = true;
        t2_input.adaptive_memory = Some(adaptive_with_few_shot);
        let prepared_t2 = prepare_agent_turn(&t2_input);
        assert!(!prepared_t2.deep_discovery_active);
        assert!(prepared_t2.effective_allow_file_mutations);
        assert!(prepared_t2.is_skill_task);
        assert!(prepared_t2.use_two_pass_deep);
        assert!(!prepared_t2.is_pure_casual_chat);
        assert!(prepared_t2
            .user_prompt
            .contains("[РЕЖИМ EXPERT DECISION MODE"));
        assert!(prepared_t2
            .user_prompt
            .contains("[КОНТЕКСТ ИСХОДНОЙ ЗАДАЧИ ДО УТОЧНЕНИЙ]"));
        assert!(prepared_t2.user_prompt.contains("hypothesis.md"));
        assert!(prepared_t2
            .system_prompt
            .contains("Эталонные примеры поведения (Few-Shot"));
        // Turn 2a: Concrete answers ALSO inject original task context & target filename (BLOCKER-3)
        let kafel_history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Создай скилл для расчёта кафеля в ванной, назови kafel.md".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "Уточню 3 вопроса:\n1. Платформа?\n2. Хранение?\n3. Запас на подрезку?"
                    .to_string(),
            },
        ];
        let concrete_reply = "1. Kotlin + Jetpack Compose 2. Офлайн Room 3. Запас 12%";
        assert!(should_allow_file_mutations(concrete_reply, &kafel_history));
        let mut t2_concrete = make_test_turn_input(concrete_reply);
        t2_concrete.history = &kafel_history;
        t2_concrete.allow_file_mutations = true;
        let prepared_concrete = prepare_agent_turn(&t2_concrete);
        assert!(!prepared_concrete.deep_discovery_active);
        assert!(prepared_concrete.effective_allow_file_mutations);
        assert!(prepared_concrete.is_skill_task);
        assert!(prepared_concrete
            .user_prompt
            .contains("[КОНТЕКСТ ИСХОДНОЙ ЗАДАЧИ ДО УТОЧНЕНИЙ]"));
        assert!(prepared_concrete.user_prompt.contains("kafel.md"));
        assert!(!prepared_concrete
            .user_prompt
            .contains("[РЕЖИМ EXPERT DECISION MODE"));

        // Weather history with '?' tail must NOT unlock file mutations on "А на завтра?" (BLOCKER-2)
        let weather_history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Какая сегодня погода в Новосибирске?".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "В Новосибирске сегодня -12°C, ясно. Нужен прогноз на завтра?".to_string(),
            },
        ];
        assert!(!should_allow_file_mutations(
            "А на завтра?",
            &weather_history
        ));
        assert!(!should_allow_file_mutations(
            "Создай инженерный калькулятор на Rust",
            &weather_history
        ));

        // MAJOR-3: filter_adaptive_memory_for_turn peels header before split & strips custom/create_skill Few-Shot
        let only_custom_few_shot = "[АДАПТИВНАЯ ПАМЯТЬ, ПРАВИЛА И FEW-SHOT ЭТАЛОНЫ]\n\
            Пользовательские эталоны поведения (Few-Shot):\n\
            - EXAMPLE: создай через `<create_skill name=\"x\" description=\"d\" scope=\"workspace\">body</create_skill>`";
        assert!(filter_adaptive_memory_for_turn(Some(only_custom_few_shot), false).is_none());
        assert!(filter_adaptive_memory_for_turn(Some(only_custom_few_shot), true).is_some());

        let with_rule_and_create_dir = "[АДАПТИВНАЯ ПАМЯТЬ, ПРАВИЛА И FEW-SHOT ЭТАЛОНЫ]\n\
            Активные правила Базы знаний:\n\
            - [STRICT] Типы: без any\n\n\
            Пользовательские эталоны поведения (Few-Shot):\n\
            - EXAMPLE: сделай `<create_dir path=\"src\" />`";
        let filtered = filter_adaptive_memory_for_turn(Some(with_rule_and_create_dir), false)
            .expect("rule section must be preserved");
        assert!(filtered.starts_with("[АДАПТИВНАЯ ПАМЯТЬ, ПРАВИЛА И FEW-SHOT ЭТАЛОНЫ]\n"));
        assert!(filtered.contains("Типы: без any"));
        assert!(!filtered.contains("Пользовательские эталоны"));
        assert!(!filtered.contains("<create_dir"));
    }

    #[test]
    fn test_wave2_prompt_unification_kv_cache_and_internal_critic_memory() {
        // 1. kernel_prompt.txt has no hardcoded Tauri v2 / SQLite BEGIN IMMEDIATE, and has all tool tags + Deep Discovery
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(Path::parent)
            .expect("repo root");
        let kernel = std::fs::read_to_string(
            repo_root
                .join(".agents")
                .join("qwen-runtime")
                .join("kernel_prompt.txt"),
        )
        .expect("read kernel_prompt.txt");
        assert!(kernel.len() <= 5200);
        assert!(!kernel.contains("Tauri v2"));
        assert!(!kernel.contains("@tauri-apps"));
        assert!(!kernel.contains("BEGIN IMMEDIATE"));
        assert!(kernel.contains("<read_file_lines"));
        assert!(kernel.contains("<grep_search"));
        assert!(kernel.contains("<create_dir"));
        assert!(kernel.contains("<move_file"));
        assert!(kernel.contains("Deep Discovery"));
        assert!(kernel.contains("[АНТИ-ПАТТЕРНЫ И ЗАПРЕЩЁННЫЕ ТУПИКИ]"));

        // 2. workspace_snapshot is NOT duplicated in system_prompt when present in user_prompt
        let proj = tempfile::tempdir().expect("proj");
        std::fs::write(proj.path().join("unique_marker_file.rs"), "fn f() {}")
            .expect("write marker file");
        let snap = build_workspace_context_snapshot(proj.path().to_str()).expect("snapshot");
        let mut snap_input = make_test_turn_input("Покажи структуру проекта");
        snap_input.project_path = proj.path().to_str();
        snap_input.include_workspace_now = true;
        snap_input.workspace_snapshot = Some(&snap);
        let prepared_snap = prepare_agent_turn(&snap_input);
        assert!(prepared_snap.user_prompt.contains("unique_marker_file.rs"));
        assert!(
            !prepared_snap
                .system_prompt
                .contains("unique_marker_file.rs"),
            "workspace file listing must NOT be duplicated in system_prompt"
        );
        assert!(
            !prepared_snap
                .system_prompt
                .contains("ОТКРЫТАЯ ПАПКА НА ЛОКАЛЬНОМ ДИСКЕ"),
            "workspace_snapshot must NOT be embedded in system_prompt"
        );

        // 3. Internal static critic helper persists a minor anti_pattern into SQLite
        let db_dir = tempfile::tempdir().expect("db_dir");
        let db = DatabaseManager::init(db_dir.path().to_path_buf()).expect("init db");
        record_internal_static_critic_penalty(
            &db,
            "code_quality_static_audit",
            "Напиши функцию на TypeScript",
            "export function f(x: any) {}",
            vec!["В TypeScript найден запрещённый тип any".to_string()],
            "Используй строгие типы без any",
        );
        let recalled = retrieve_relevant_global_memories(&db, "Напиши код на TypeScript без any");
        assert!(recalled.iter().any(|m| m.kind == "anti_pattern"));
        let block = format_global_memory_block(&recalled);
        assert!(block.contains("[АНТИ-ПАТТЕРНЫ И ЗАПРЕЩЁННЫЕ ТУПИКИ"));
        assert!(block.contains("minor"));
    }

    #[test]
    fn test_trim_and_compact_preserve_user_zero_and_architect_blueprint() {
        let mut two_pass_msgs = vec![
            serde_json::json!({
                "role": "system",
                "content": "Системный промпт IDE. ".repeat(120)
            }),
            serde_json::json!({
                "role": "user",
                "content": "Старый вопрос из истории ".repeat(80)
            }),
            serde_json::json!({
                "role": "assistant",
                "content": "Старый ответ из истории ".repeat(80)
            }),
            serde_json::json!({
                "role": "user",
                "content": "Создай скилл code-review.md для проверки PR на Rust"
            }),
            serde_json::json!({
                "role": "assistant",
                "content": format!("[ЧЕРТЁЖ АРХИТЕКТОРА]\n1. Имя файла: code-review.md\n{}", "Подробный пункт чертежа. ".repeat(40))
            }),
            serde_json::json!({
                "role": "user",
                "content": build_two_pass_writer_prompt(true)
            }),
        ];

        // 1. trim_messages_to_token_budget drops old history first and keeps system, user_0, blueprint, writer
        let mut trimmed = two_pass_msgs.clone();
        trim_messages_to_token_budget(&mut trimmed, 2200);
        assert!(estimate_messages_tokens(&trimmed) <= 2200);
        assert_eq!(trimmed.len(), 4);
        assert_eq!(message_role(&trimmed[0]), "system");
        assert!(message_content(&trimmed[1]).contains("Создай скилл code-review.md"));
        assert!(message_content(&trimmed[2]).contains("[ЧЕРТЁЖ АРХИТЕКТОРА]"));
        assert!(message_content(&trimmed[3]).starts_with("ШАГ 2 ("));

        // 2. compact_messages_for_context_retry on 2-Pass preserves all 4 anchors safely within budget
        let compacted = compact_messages_for_context_retry(&two_pass_msgs, 900);
        assert!(estimate_messages_tokens(&compacted) <= 900);
        assert_eq!(compacted.len(), 4);
        assert_eq!(message_role(&compacted[0]), "system");
        assert!(message_content(&compacted[1]).contains("Создай скилл code-review.md"));
        assert!(message_content(&compacted[2]).contains("[ЧЕРТЁЖ АРХИТЕКТОРА]"));
        assert!(message_content(&compacted[3]).starts_with("ШАГ 2 ("));

        // 3. ReAct multi-step without blueprint preserves [system, user_0, last_observation]
        two_pass_msgs.truncate(4);
        two_pass_msgs.push(serde_json::json!({
            "role": "assistant",
            "content": "<read_file path=\"src/lib.rs\" />"
        }));
        two_pass_msgs.push(serde_json::json!({
            "role": "user",
            "content": "[СОДЕРЖИМОЕ ФАЙЛА src/lib.rs]\nfn main() {}\n\nИспользуй полученные данные выше."
        }));
        two_pass_msgs.push(serde_json::json!({
            "role": "assistant",
            "content": "<grep_search pattern=\"fn\" />"
        }));
        two_pass_msgs.push(serde_json::json!({
            "role": "user",
            "content": "[СОВПАДЕНИЯ ПОИСКА]\nlib.rs:1\n\nЭто был последний шаг чтения."
        }));
        let react_compacted = compact_messages_for_context_retry(&two_pass_msgs, 1000);
        assert!(estimate_messages_tokens(&react_compacted) <= 1000);
        assert_eq!(react_compacted.len(), 3);
        assert_eq!(message_role(&react_compacted[0]), "system");
        assert!(message_content(&react_compacted[1]).contains("Создай скилл code-review.md"));
        assert!(message_content(&react_compacted[2]).contains("Это был последний шаг чтения."));
    }

    #[test]
    fn test_web_search_grounding_forbids_hallucinated_landmarks_and_misspellings() {
        let items = vec![crate::model_hub::WebSearchResultItem {
            title: "Погода в Новосибирске".to_string(),
            url: "https://example.com/nsk-weather".to_string(),
            snippet: "Сегодня в Новосибирске +8°C, облачно.".to_string(),
            published_date: Some("2026-04-15".to_string()),
            provider: Some("tavily".to_string()),
            is_answer: Some(false),
        }];
        let formatted = format_web_search_results_for_llm("погода в Новосибирске", &items, false);
        assert!(formatted.contains("местные парки, улицы, достопримечательности"));
        assert!(formatted.contains("грамотность каждого русского слова без искажений"));
        assert!(formatted.contains("СТРОГО ЗАПРЕЩЕНО писать ЛЮБЫЕ ссылки"));

        let empty_notice = format_empty_web_search_notice("погода Новосибирск");
        assert!(empty_notice.contains("СТРОГО ЗАПРЕЩЕНО писать ЛЮБЫЕ ссылки"));
        assert!(empty_notice.contains("Яндекс.Погода"));
    }

    #[test]
    fn test_fix1_present_file_creation_claims_and_missing_requested_file_retry() {
        for announcement in [
            "Теперь создаю файл:",
            "Записываю документ kafel-android.md",
            "Создаю файл с готовым скиллом",
            "Пишу файл Cargo.toml",
            "Записываю файл src/lib.rs",
            "Сейчас создам файл и проверю",
        ] {
            assert!(
                claims_file_mutation_without_tool_call(announcement),
                "expected claim detection for: {announcement}"
            );
        }

        let discovery_history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Создай скилл для Android-кафеля, назови его kafel-android.md".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "1. Нужен ли офлайн-режим? 2. Нужен ли экспорт сметы?".to_string(),
            },
        ];

        // Retry triggers when user requested kafel-android.md (directly or before Discovery) and calls are empty
        assert!(should_retry_missing_requested_file(
            &MissingFileRetryCheck {
                prompt: "Выбери на твоё усмотрение лучший стек и сделай",
                history: &discovery_history,
                full_reply: "Выбран Kotlin + Jetpack Compose + Room.",
                calls: &[],
                allow_file_mutations: true,
            }
        ));
        assert_eq!(
            extract_requested_target_file(
                "Выбери на твоё усмотрение лучший стек и сделай",
                &discovery_history
            )
            .as_deref(),
            Some("kafel-android.md")
        );

        // Non-Discovery regular history must NOT leak a stale filename from an earlier unrelated turn
        let non_discovery_history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Создай файл old_notes.md с планом".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "Готово, записал old_notes.md.".to_string(),
            },
        ];
        assert!(extract_requested_target_file(
            "А теперь подумаем про архитектуру",
            &non_discovery_history
        )
        .is_none());
        assert!(!should_retry_missing_requested_file(
            &MissingFileRetryCheck {
                prompt: "А теперь подумаем про архитектуру",
                history: &non_discovery_history,
                full_reply: "Вот сравнение архитектурных вариантов.",
                calls: &[],
                allow_file_mutations: true,
            }
        ));

        assert_eq!(
            extract_requested_target_file("Создай библиотеку (Cargo.toml и src/lib.rs)", &[])
                .as_deref(),
            Some("Cargo.toml")
        );
        assert!(!should_retry_missing_requested_file(
            &MissingFileRetryCheck {
                prompt: "Создай файл kafel-android.md",
                history: &[],
                full_reply: "Теперь создаю файл:",
                calls: &[],
                allow_file_mutations: false,
            }
        ));
        assert!(!should_retry_missing_requested_file(
            &MissingFileRetryCheck {
                prompt: "Создай файл kafel-android.md",
                history: &[],
                full_reply: "Теперь создаю файл:",
                calls: &[AgentToolCall::WriteFile {
                    path: "kafel-android.md".to_string(),
                    content: "ok".to_string(),
                }],
                allow_file_mutations: true,
            }
        ));
        let retry_prompt = build_missing_file_mutation_retry_prompt(Some("kafel-android.md"));
        assert!(retry_prompt.contains("<write_file path=\"kafel-android.md\">"));
    }

    #[test]
    fn test_fix2_strip_web_search_filler_cleans_formatting_tails() {
        let raw = "Найди в интернете актуальный прогноз погоды в Новосибирске на сегодня, оформи в виде Markdown-таблицы и отдели подтверждённые факты от гипотез";
        let cleaned = strip_web_search_filler(&raw.to_lowercase());
        assert_eq!(cleaned, "прогноз погоды в новосибирске на сегодня");
        assert!(!cleaned.contains("оформи"));
        assert!(!cleaned.contains("markdown"));
        assert!(!cleaned.contains("таблиц"));
        assert!(!cleaned.contains("актуальный"));

        let extracted = extract_explicit_web_search_query(raw).expect("explicit web query");
        assert_eq!(extracted, "прогноз погоды в новосибирске на сегодня");
        let date = chrono::NaiveDate::from_ymd_opt(2026, 12, 31).expect("valid date");
        let enriched = enrich_web_query_with_memories_and_history(&extracted, &[], &[], date);
        assert!(
            enriched.contains("новосибирске") && enriched.contains("31 декабря 2026"),
            "unexpected enriched query: {enriched}"
        );
        assert!(!enriched.contains("оформи"), "tail leaked: {enriched}");
    }

    #[test]
    fn test_fix4_critic_antipattern_injected_into_user_prompt_and_absent_on_casual() {
        let jwt_memory_block = concat!(
            "[АНТИ-ПАТТЕРНЫ И ЗАПРЕЩЁННЫЕ ТУПИКИ (НАКАЗАНИЯ КРИТИКА) — НЕ ПОВТОРЯЙ!]\n",
            "- [python fastapi jwt auth]: Загружать JWT_SECRET из переменной окружения (>= 32 байт), verify_exp=True и HttpOnly Secure SameSite cookie\n",
            "\n",
            "[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ (ИЗ ВСЕХ ЧАТОВ) — СТРОГО СОБЛЮДАЙ!]\n",
            "- [погода]: г. Новосибирск"
        );
        let mut jwt_input = make_test_turn_input(
            "Спроектируй безопасную JWT-авторизацию на Python FastAPI, делай сразу.",
        );
        jwt_input.global_memory_block = jwt_memory_block;
        let prepared_jwt = prepare_agent_turn(&jwt_input);
        let workflow_idx = prepared_jwt
            .user_prompt
            .find("[ИНЖЕНЕРНЫЙ ЦИКЛ:")
            .expect("workflow directive must be present before critic block");
        let critic_idx = prepared_jwt
            .user_prompt
            .find("[КРИТИЧЕСКИЕ ЗАПРЕТЫ КРИТИКА")
            .expect("critic prohibition block must be in user_prompt");
        let user_req_idx = prepared_jwt
            .user_prompt
            .find("Запрос пользователя:")
            .expect("user request marker");
        assert!(workflow_idx < critic_idx && critic_idx < user_req_idx);
        assert!(prepared_jwt.user_prompt.contains("verify_exp=True"));
        assert!(prepared_jwt
            .user_prompt
            .contains("HttpOnly Secure SameSite cookie"));
        assert!(!prepared_jwt.user_prompt.contains("Новосибирск"));

        // Domain-agnostic regression guard: critic template must NOT hardcode Bearer/cookie for unrelated domains
        let sqlite_anti_block = concat!(
            "[АНТИ-ПАТТЕРНЫ И ЗАПРЕЩЁННЫЕ ТУПИКИ (НАКАЗАНИЯ КРИТИКА) — НЕ ПОВТОРЯЙ!]\n",
            "- [sqlite]: Не используй SELECT FOR UPDATE — применяй BEGIN IMMEDIATE"
        );
        let generic_block =
            build_critic_prohibitions_block(sqlite_anti_block).expect("sqlite critic block");
        assert!(generic_block.contains("BEGIN IMMEDIATE"));
        assert!(!generic_block.contains("Bearer"));
        assert!(!generic_block.contains("HttpOnly"));

        // Casual greeting with empty global_memory_block has zero leakage
        let casual_input = make_test_turn_input("Привет, бро!");
        let prepared_casual = prepare_agent_turn(&casual_input);
        assert!(!prepared_casual
            .user_prompt
            .contains("[КРИТИЧЕСКИЕ ЗАПРЕТЫ КРИТИКА"));
        assert!(!prepared_casual.user_prompt.contains("АНТИ-ПАТТЕРНЫ"));
    }

    #[test]
    fn test_normalize_explicit_root_file_calls_rewrites_stray_create_skill_to_write_file() {
        let history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Создай в корне скилл kafel-android.md для расчёта кафеля".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "Уточни 2 вопроса:\n1. Нужен ли офлайн?\n2. Целевой Android SDK?"
                    .to_string(),
            },
        ];
        let mut calls = vec![AgentToolCall::CreateSkill {
            name: "kafel-android".to_string(),
            description: "Android tile calculator".to_string(),
            scope: "global".to_string(),
            content: "# Stack\nKotlin + Jetpack Compose".to_string(),
        }];
        normalize_explicit_root_file_calls("Не знаю, выбери сам", &history, &mut calls);
        match &calls[0] {
            AgentToolCall::WriteFile { path, content } => {
                assert_eq!(path, "kafel-android.md");
                assert!(content.starts_with("---\nname: kafel-android\n"));
                assert!(content.contains("Kotlin + Jetpack Compose"));
            }
            other => panic!("expected WriteFile, got {other:?}"),
        }

        // Without an explicit .md target file, CreateSkill stays untouched
        let mut regular_calls = vec![AgentToolCall::CreateSkill {
            name: "my-skill".to_string(),
            description: "Regular skill".to_string(),
            scope: "project".to_string(),
            content: "# Body".to_string(),
        }];
        normalize_explicit_root_file_calls(
            "Создай новый скилл для тестов",
            &[],
            &mut regular_calls,
        );
        assert!(matches!(
            regular_calls[0],
            AgentToolCall::CreateSkill { .. }
        ));
    }
}
