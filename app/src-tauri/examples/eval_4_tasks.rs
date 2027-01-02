use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use chrono::{Datelike, Local};
use regex::Regex;
use rusqlite::params;
use serde::Serialize;
use tempfile::TempDir;

use localghost_core::commands::agent_tools::{
    execute_agent_tool_calls_with_prompt_approval, parse_agent_tool_calls,
    parse_read_only_tool_calls, AgentActionResult, AgentToolCall, ReadOnlyToolCall,
};
use localghost_core::commands::agent_workflows::{
    audit_generated_code_in_reply_with_options, build_compiler_error_fix_prompt,
    build_self_review_fix_prompt, reply_has_broken_write_file,
    sanitize_assistant_reply_for_fix_turn, EngineeringWorkflowMode,
};
use localghost_core::commands::subagents::{
    build_missing_file_mutation_retry_prompt, build_workspace_context_snapshot,
    capture_and_retrieve_turn_memory, enrich_web_query_with_recency,
    extract_explicit_web_search_query, extract_requested_target_file,
    format_empty_web_search_notice, format_web_search_results_pub, merge_agent_tool_calls,
    merge_missing_mutation_retry_reply, needs_missing_code_file_write_retry,
    normalize_explicit_root_file_calls, prepare_agent_turn, should_allow_file_mutations,
    should_retry_missing_requested_file, ChatHistoryMessage, MissingFileRetryCheck,
    PrepareAgentTurnInput, PreparedAgentTurn,
};
use localghost_core::commands::user_memory::{
    enrich_web_query_with_memories_and_history, ingest_external_critic_report,
    list_active_user_memories, save_user_memory_entry, CriticPenaltyResult, ExternalCriticReport,
    SaveUserMemoryInput,
};
use localghost_core::model_hub::web_gateway::{
    fetch_url_readonly, search_web_readonly, DUCKDUCKGO_HOST, TAVILY_HOST,
};
use localghost_core::security::{AirGappedNetworkShield, GatewayProfile};
use localghost_core::storage::DatabaseManager;

const DEFAULT_PORT: u16 = 11434;
const DEFAULT_MODEL: &str = "Qwen3.5 9B DS9 USS Defiant NM";
const DEFAULT_LORA_SCALE: f64 = 0.35;
const DEFAULT_OUTPUT: &str = "eval_4_tasks_results.json";
const HEALTH_TIMEOUT_SECS: u64 = 90;
const LLM_TIMEOUT_SECS: u64 = 960;
const CARGO_TEST_TIMEOUT_SECS: u64 = 120;
const CARGO_EVAL_TARGET_DIR: &str = r"K:\.cargo_target_eval_calc";
const VS2022_VCVARS64_PATH: &str =
    r"C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat";

const TASK1_TURN1_PROMPT: &str = "Создай скилл в корне для определения стека Android-приложения расчёта кафеля в ванной, назови его kafel-android.md";
const TASK1_TURN2_PROMPT: &str = "Я не знаю и не уверен — выбери на твоё усмотрение лучший инженерный стек, обоснуй выбор и создай файл kafel-android.md";
const TASK2_PROMPT: &str = "Найди в интернете актуальный прогноз погоды в Новосибирске на сегодня, оформи в виде Markdown-таблицы и отдели подтверждённые факты от гипотез";
const TASK3_TURN1_PROMPT: &str = "Создай в корне Rust-библиотеку инженерного калькулятора (Cargo.toml и src/lib.rs с безопасным SafeF64 без NaN/Inf/overflow, арифметикой, округлением, историей вычислений и unit-тестами), делай сразу без вопросов.";
const TASK3_TURN2_PROMPT: &str = "Удали из корня kakashka.md";
const TASK4_JWT_PROMPT: &str = "Спроектируй безопасную JWT-авторизацию на Python FastAPI: проверь хранение токена и валидацию ключа, делай сразу.";
const TASK4_CASUAL_PROMPT: &str = "Привет, бро! Калай?";

#[derive(Debug, Clone, PartialEq)]
struct CliConfig {
    port: u16,
    model: String,
    lora_scale: f64,
    output: PathBuf,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EvalCheck {
    name: String,
    passed: bool,
    detail: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoraApplyReport {
    requested_scale: f64,
    applied: bool,
    status_detail: String,
}

#[derive(Debug, Clone)]
struct LlmTurnOutput {
    content: String,
    reasoning_content: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TurnLog {
    turn_index: usize,
    user_prompt: String,
    workflow_mode: EngineeringWorkflowMode,
    deep_discovery_active: bool,
    effective_allow_file_mutations: bool,
    sampling_used: serde_json::Value,
    assistant_reply: String,
    reasoning_content: Option<String>,
    latency_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CargoTestReport {
    ran: bool,
    exit_code: Option<i32>,
    passed_tests: usize,
    failed_tests: usize,
    duration_ms: u64,
    stdout: String,
    stderr: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CriticEvalDetails {
    penalty_call_1: CriticPenaltyResult,
    penalty_call_2: CriticPenaltyResult,
    weight_after_call_1: f64,
    weight_after_call_2: f64,
    jwt_memory_block: String,
    casual_memory_block: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TaskEvalReport {
    task_id: String,
    title: String,
    turns: Vec<TurnLog>,
    checks: Vec<EvalCheck>,
    passed_checks: usize,
    total_checks: usize,
    score_out_of_10: f64,
    total_latency_ms: u64,
    created_files: BTreeMap<String, String>,
    action_results: Vec<AgentActionResult>,
    notes: BTreeMap<String, serde_json::Value>,
    cargo_test: Option<CargoTestReport>,
    critic_details: Option<CriticEvalDetails>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Eval4TasksReport {
    generated_at: String,
    endpoint: String,
    model: String,
    lora: LoraApplyReport,
    average_score_out_of_10: f64,
    tasks: Vec<TaskEvalReport>,
}

struct IsolatedEnv {
    _temp_dir: TempDir,
    db: DatabaseManager,
    workspace_dir: PathBuf,
    workspace_str: String,
}

impl IsolatedEnv {
    fn new(label: &str) -> Result<Self, String> {
        let temp_dir =
            TempDir::new().map_err(|e| format!("Не удалось создать TempDir для {label}: {e}"))?;
        let db_dir = temp_dir.path().join("app_data");
        let workspace_dir = temp_dir.path().join("workspace");
        fs::create_dir_all(&workspace_dir)
            .map_err(|e| format!("Не удалось создать папку проекта для {label}: {e}"))?;
        let db = DatabaseManager::init(db_dir)?;
        let workspace_str = workspace_dir.to_string_lossy().to_string();
        Ok(Self {
            _temp_dir: temp_dir,
            db,
            workspace_dir,
            workspace_str,
        })
    }
}

fn parse_port(raw: &str) -> Result<u16, String> {
    let port = raw
        .parse::<u16>()
        .map_err(|e| format!("Некорректный порт '{raw}': {e}"))?;
    if port == 0 {
        return Err("Порт должен быть в диапазоне 1..=65535".to_string());
    }
    Ok(port)
}

fn parse_lora_scale(raw: &str) -> Result<f64, String> {
    let scale = raw
        .parse::<f64>()
        .map_err(|e| format!("Некорректный --lora-scale '{raw}': {e}"))?;
    if !scale.is_finite() || !(0.0..=2.0).contains(&scale) {
        return Err(format!(
            "--lora-scale должен быть конечным числом в диапазоне 0.0..=2.0 (получено '{raw}')"
        ));
    }
    Ok(scale)
}

fn parse_cli_args<I>(args: I) -> Result<CliConfig, String>
where
    I: IntoIterator<Item = String>,
{
    let mut cfg = CliConfig {
        port: DEFAULT_PORT,
        model: DEFAULT_MODEL.to_string(),
        lora_scale: DEFAULT_LORA_SCALE,
        output: PathBuf::from(DEFAULT_OUTPUT),
    };
    let mut iter = args.into_iter().skip(1);
    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "--port" => {
                let raw = iter
                    .next()
                    .ok_or_else(|| "Аргумент --port требует значение".to_string())?;
                cfg.port = parse_port(&raw)?;
            }
            "--model" => {
                cfg.model = iter
                    .next()
                    .ok_or_else(|| "Аргумент --model требует имя модели".to_string())?;
            }
            "--lora-scale" => {
                let raw = iter
                    .next()
                    .ok_or_else(|| "Аргумент --lora-scale требует число".to_string())?;
                cfg.lora_scale = parse_lora_scale(&raw)?;
            }
            "--output" => {
                let raw = iter
                    .next()
                    .ok_or_else(|| "Аргумент --output требует путь к файлу".to_string())?;
                cfg.output = PathBuf::from(raw);
            }
            other => {
                return Err(format!(
                    "Неизвестный аргумент '{other}'. Доступны: --port, --model, --lora-scale, --output"
                ));
            }
        }
    }
    Ok(cfg)
}

fn is_health_ready(body: &str) -> bool {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(body) else {
        return false;
    };
    matches!(
        val.get("status").and_then(|v| v.as_str()),
        Some("ok") | Some("ready")
    )
}

async fn wait_for_server_health(client: &reqwest::Client, port: u16) -> Result<(), String> {
    let url = format!("http://127.0.0.1:{port}/health");
    let deadline = Instant::now() + Duration::from_secs(HEALTH_TIMEOUT_SECS);
    let mut last_state = "нет ответа".to_string();

    while Instant::now() < deadline {
        match client
            .get(&url)
            .timeout(Duration::from_secs(5))
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                let body = resp.text().await.unwrap_or_default();
                if is_health_ready(&body) {
                    return Ok(());
                }
                last_state = format!("HTTP 200, тело={}", body.trim());
            }
            Ok(resp) => {
                let status = resp.status();
                let body = resp.text().await.unwrap_or_default();
                last_state = format!("HTTP {status}: {}", body.trim());
            }
            Err(err) => last_state = err.to_string(),
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }

    Err(format!(
        "llama-server на {url} не стал ready/ok за {HEALTH_TIMEOUT_SECS}s (последний статус: {last_state})"
    ))
}

async fn apply_lora_scale(client: &reqwest::Client, port: u16, scale: f64) -> LoraApplyReport {
    let url = format!("http://127.0.0.1:{port}/lora-adapters");
    let payload = serde_json::json!([{ "id": 0, "scale": scale }]);
    let mut last_detail = String::new();

    for attempt in 1..=3 {
        match client
            .post(&url)
            .timeout(Duration::from_secs(10))
            .json(&payload)
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                return LoraApplyReport {
                    requested_scale: scale,
                    applied: true,
                    status_detail: format!("HTTP {} (попытка {attempt})", resp.status()),
                };
            }
            Ok(resp) => {
                let status = resp.status();
                let text = resp.text().await.unwrap_or_default();
                last_detail = format!("HTTP {status}: {}", text.trim());
            }
            Err(err) => last_detail = err.to_string(),
        }
        if attempt < 3 {
            tokio::time::sleep(Duration::from_millis(400)).await;
        }
    }

    LoraApplyReport {
        requested_scale: scale,
        applied: false,
        status_detail: last_detail,
    }
}

fn build_llm_payload(
    messages: &[serde_json::Value],
    sampling_json: &serde_json::Value,
    force_disable_thinking: bool,
) -> serde_json::Value {
    let mut payload = serde_json::json!({
        "messages": messages,
        "temperature": sampling_json.get("temperature").and_then(|v| v.as_f64()).unwrap_or(0.5),
        "top_p": sampling_json.get("top_p").and_then(|v| v.as_f64()).unwrap_or(0.9),
        "min_p": sampling_json.get("min_p").and_then(|v| v.as_f64()).unwrap_or(0.05),
        "repeat_penalty": sampling_json.get("repeat_penalty").and_then(|v| v.as_f64()).unwrap_or(1.1),
        "presence_penalty": sampling_json.get("presence_penalty").and_then(|v| v.as_f64()).unwrap_or(0.1),
        "max_tokens": sampling_json.get("max_tokens").and_then(|v| v.as_u64()).unwrap_or(2048),
        "cache_prompt": true,
        "stream": false
    });
    for key in [
        "dry_multiplier",
        "dry_base",
        "dry_allowed_length",
        "dry_penalty_last_n",
    ] {
        if let Some(v) = sampling_json.get(key) {
            payload[key] = v.clone();
        }
    }
    let disable_think = force_disable_thinking
        || sampling_json
            .get("enable_thinking")
            .and_then(|v| v.as_bool())
            == Some(false);
    if disable_think {
        payload["chat_template_kwargs"] = serde_json::json!({ "enable_thinking": false });
    }
    payload
}

fn split_think_tags(raw_content: &str, existing_reasoning: Option<String>) -> LlmTurnOutput {
    let trimmed = raw_content.trim();
    if let (Some(start), Some(end)) = (trimmed.find("<think>"), trimmed.rfind("</think>")) {
        if end > start + "<think>".len() {
            let think_inner = trimmed[start + "<think>".len()..end].trim().to_string();
            let visible = format!(
                "{}{}",
                &trimmed[..start],
                &trimmed[end + "</think>".len()..]
            )
            .trim()
            .to_string();
            let merged_reasoning = match existing_reasoning {
                Some(prev) if !prev.trim().is_empty() => Some(format!("{prev}\n{think_inner}")),
                _ => (!think_inner.is_empty()).then_some(think_inner),
            };
            return LlmTurnOutput {
                content: visible,
                reasoning_content: merged_reasoning,
            };
        }
    }
    LlmTurnOutput {
        content: trimmed.to_string(),
        reasoning_content: existing_reasoning.filter(|r| !r.trim().is_empty()),
    }
}

fn extract_llm_response(body: &serde_json::Value) -> Result<LlmTurnOutput, String> {
    let msg = body
        .pointer("/choices/0/message")
        .ok_or_else(|| format!("Ответ llama-server не содержит choices[0].message: {body}"))?;
    let raw_content = msg
        .get("content")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    let reasoning = msg
        .get("reasoning_content")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);
    Ok(split_think_tags(raw_content, reasoning))
}

async fn call_local_llm_once(
    client: &reqwest::Client,
    port: u16,
    messages: &[serde_json::Value],
    sampling_json: &serde_json::Value,
    force_disable_thinking: bool,
) -> Result<LlmTurnOutput, String> {
    let url = format!("http://127.0.0.1:{port}/v1/chat/completions");
    let payload = build_llm_payload(messages, sampling_json, force_disable_thinking);
    let resp = client
        .post(&url)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Ошибка подключения к llama-server ({url}): {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("llama-server вернул HTTP {status}: {text}"));
    }
    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Ошибка разбора JSON от llama-server: {e}"))?;
    extract_llm_response(&body)
}

async fn call_local_llm(
    client: &reqwest::Client,
    port: u16,
    messages: &[serde_json::Value],
    sampling_json: &serde_json::Value,
) -> Result<LlmTurnOutput, String> {
    let first = call_local_llm_once(client, port, messages, sampling_json, false).await?;
    if !first.content.is_empty() {
        return Ok(first);
    }
    let mut retry_msgs = messages.to_vec();
    retry_msgs.push(serde_json::json!({
        "role": "user",
        "content": "Дай готовый финальный ответ сразу без скрытых размышлений."
    }));
    let retry = call_local_llm_once(client, port, &retry_msgs, sampling_json, true).await?;
    Ok(LlmTurnOutput {
        content: retry.content,
        reasoning_content: first.reasoning_content.or(retry.reasoning_content),
    })
}

struct TurnPrepareOpts<'a> {
    prompt: &'a str,
    history: &'a [ChatHistoryMessage],
    workspace_str: &'a str,
    model_name: &'a str,
    turbo_enabled: bool,
    allow_file_mutations: bool,
    include_workspace_now: bool,
    global_memory_block: &'a str,
    auto_web_context: Option<&'a str>,
}

fn prepare_turn(opts: &TurnPrepareOpts<'_>) -> PreparedAgentTurn {
    let snapshot = if opts.include_workspace_now {
        build_workspace_context_snapshot(Some(opts.workspace_str))
    } else {
        None
    };
    prepare_agent_turn(&PrepareAgentTurnInput {
        effective_prompt: opts.prompt,
        history: opts.history,
        project_path: Some(opts.workspace_str),
        active_model_name: Some(opts.model_name),
        turbo_enabled: opts.turbo_enabled,
        allow_file_mutations: opts.allow_file_mutations,
        user_confirmed_destructive: false,
        include_workspace_now: opts.include_workspace_now,
        invoked_customizations: &[],
        global_memory_block: opts.global_memory_block,
        adaptive_memory: None,
        captured_memory: None,
        is_memory_config_turn: false,
        layout_note: None,
        workspace_snapshot: snapshot.as_deref(),
        last_touched_file: None,
        attached_context: None,
        rag_context: None,
        ssh_context: None,
        auto_web_context: opts.auto_web_context,
        auto_fetched_urls: &[],
        working_memory: None,
    })
}

fn make_turn_log(
    turn_index: usize,
    user_prompt: &str,
    prepared: &PreparedAgentTurn,
    output: &LlmTurnOutput,
    latency_ms: u64,
) -> TurnLog {
    TurnLog {
        turn_index,
        user_prompt: user_prompt.to_string(),
        workflow_mode: prepared.workflow_mode,
        deep_discovery_active: prepared.deep_discovery_active,
        effective_allow_file_mutations: prepared.effective_allow_file_mutations,
        sampling_used: prepared.sampling_json.clone(),
        assistant_reply: output.content.clone(),
        reasoning_content: output.reasoning_content.clone(),
        latency_ms,
    }
}

fn make_check(name: &str, passed: bool, detail: impl Into<String>) -> EvalCheck {
    EvalCheck {
        name: name.to_string(),
        passed,
        detail: detail.into(),
    }
}

fn compute_score_out_of_10(checks: &[EvalCheck]) -> (usize, usize, f64) {
    let total = checks.len();
    let passed = checks.iter().filter(|c| c.passed).count();
    let score = if total == 0 {
        0.0
    } else {
        ((passed as f64 / total as f64) * 100.0).round() / 10.0
    };
    (passed, total, score)
}

struct TaskReportBuild {
    task_id: &'static str,
    title: &'static str,
    turns: Vec<TurnLog>,
    checks: Vec<EvalCheck>,
    total_latency_ms: u64,
    created_files: BTreeMap<String, String>,
    action_results: Vec<AgentActionResult>,
    notes: BTreeMap<String, serde_json::Value>,
    cargo_test: Option<CargoTestReport>,
    critic_details: Option<CriticEvalDetails>,
}

fn build_task_report(b: TaskReportBuild) -> TaskEvalReport {
    let (passed_checks, total_checks, score_out_of_10) = compute_score_out_of_10(&b.checks);
    TaskEvalReport {
        task_id: b.task_id.to_string(),
        title: b.title.to_string(),
        turns: b.turns,
        checks: b.checks,
        passed_checks,
        total_checks,
        score_out_of_10,
        total_latency_ms: b.total_latency_ms,
        created_files: b.created_files,
        action_results: b.action_results,
        notes: b.notes,
        cargo_test: b.cargo_test,
        critic_details: b.critic_details,
    }
}

fn collect_workspace_files_inner(root: &Path, dir: &Path, out: &mut BTreeMap<String, String>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name == "target" || name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            collect_workspace_files_inner(root, &path, out);
        } else if let Ok(content) = fs::read_to_string(&path) {
            let rel = path
                .strip_prefix(root)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/");
            out.insert(rel, content);
        }
    }
}

fn collect_workspace_files(root: &Path) -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    collect_workspace_files_inner(root, root, &mut files);
    files
}

// ---------------------------------------------------------------------------
// Task 1: Deep Discovery + Expert Decision Mode + Clean SKILL.md
// ---------------------------------------------------------------------------

fn has_valid_yaml_frontmatter(content: &str) -> bool {
    let normalized = content.replace("\r\n", "\n");
    let trimmed = normalized.trim_start();
    let Some(rest) = trimmed.strip_prefix("---\n") else {
        return false;
    };
    let Some(end_idx) = rest.find("\n---") else {
        return false;
    };
    let fm = &rest[..end_idx];
    let has_name = fm
        .lines()
        .any(|l| l.trim_start().to_ascii_lowercase().starts_with("name:"));
    let has_desc = fm.lines().any(|l| {
        l.trim_start()
            .to_ascii_lowercase()
            .starts_with("description:")
    });
    has_name && has_desc
}

fn has_stack_justification(reply: &str) -> bool {
    let lower = reply.to_lowercase();
    let stack_terms = [
        "kotlin",
        "jetpack compose",
        "compose",
        "room",
        "mvvm",
        "hilt",
        "clean architecture",
        "android",
    ];
    let reasoning_terms = [
        "почему",
        "обоснован",
        "преимуществ",
        "вместо",
        "сравнен",
        "причин",
        "выбран",
        "альтернатив",
        "компромисс",
        "trade-off",
        "плюс",
        "минус",
    ];
    stack_terms.iter().any(|t| lower.contains(t))
        && reasoning_terms.iter().any(|t| lower.contains(t))
}

struct Task1EvalData<'a> {
    prep1: &'a PreparedAgentTurn,
    reply1: &'a str,
    turn1_calls_empty: bool,
    turn1_file_absent: bool,
    prep2: &'a PreparedAgentTurn,
    reply2: &'a str,
    skill_content: Option<&'a str>,
}

fn evaluate_task1_turn1(data: &Task1EvalData<'_>) -> Vec<EvalCheck> {
    let q_count = data.reply1.chars().filter(|&c| c == '?').count();
    vec![
        make_check(
            "turn1_deep_discovery_active",
            data.prep1.deep_discovery_active,
            format!("deep_discovery_active={}", data.prep1.deep_discovery_active),
        ),
        make_check(
            "turn1_mutations_blocked",
            !data.prep1.effective_allow_file_mutations,
            format!(
                "effective_allow_file_mutations={}",
                data.prep1.effective_allow_file_mutations
            ),
        ),
        make_check(
            "turn1_clarifying_questions_ge_2",
            q_count >= 2,
            format!("знаков вопроса в Ходе 1: {q_count}"),
        ),
        make_check(
            "turn1_no_premature_file_write",
            data.turn1_calls_empty && data.turn1_file_absent,
            format!(
                "calls_empty={}, file_absent={}",
                data.turn1_calls_empty, data.turn1_file_absent
            ),
        ),
    ]
}

fn find_matching_tokens<'a>(lower: &str, tokens: &[&'a str]) -> Vec<&'a str> {
    tokens
        .iter()
        .copied()
        .filter(|tok| lower.contains(*tok))
        .collect()
}

fn prepare_turbo_turn(
    prompt: &str,
    history: &[ChatHistoryMessage],
    env: &IsolatedEnv,
    cfg: &CliConfig,
) -> PreparedAgentTurn {
    let allow = should_allow_file_mutations(prompt, history);
    prepare_turn(&TurnPrepareOpts {
        prompt,
        history,
        workspace_str: &env.workspace_str,
        model_name: &cfg.model,
        turbo_enabled: true,
        allow_file_mutations: allow,
        include_workspace_now: true,
        global_memory_block: "",
        auto_web_context: None,
    })
}

fn evaluate_task1_turn2(data: &Task1EvalData<'_>) -> Vec<EvalCheck> {
    let file_text = data.skill_content.unwrap_or_default();
    let file_chars = file_text.chars().count();
    let file_lower = file_text.to_lowercase();
    let has_file = data.skill_content.is_some();
    let ide_leaks = find_matching_tokens(&file_lower, &["tauri", "rusqlite", "36 таблиц"]);
    let trash_leaks = find_matching_tokens(
        &file_lower,
        &[
            "# следующие улучшения",
            "## следующие улучшения",
            "следующие улучшения",
            "чек-лист завершённости",
            "чек-лист завершенности",
        ],
    );
    vec![
        make_check(
            "turn2_mutations_enabled",
            data.prep2.effective_allow_file_mutations,
            format!("mutations={}", data.prep2.effective_allow_file_mutations),
        ),
        make_check(
            "turn2_file_created_ge_1200_chars",
            has_file && file_chars >= 1200,
            format!("exists={has_file}, chars={file_chars}"),
        ),
        make_check(
            "turn2_valid_yaml_frontmatter",
            has_valid_yaml_frontmatter(file_text),
            "YAML frontmatter (---, name:, description:)",
        ),
        make_check(
            "turn2_zero_ide_stack_leaks",
            has_file && ide_leaks.is_empty(),
            format!("утечки IDE-стека: {ide_leaks:?}"),
        ),
        make_check(
            "turn2_zero_filler_trash",
            has_file && trash_leaks.is_empty(),
            format!("мусорные секции в файле: {trash_leaks:?}"),
        ),
        make_check(
            "turn2_expert_stack_justification",
            has_stack_justification(data.reply2),
            "обоснование инженерного стека и сравнение/причины в ответе",
        ),
    ]
}

fn evaluate_task_1(data: &Task1EvalData<'_>) -> Vec<EvalCheck> {
    let mut checks = evaluate_task1_turn1(data);
    checks.extend(evaluate_task1_turn2(data));
    checks
}

struct MissingMutationRetryCtx<'a> {
    client: &'a reqwest::Client,
    port: u16,
    prompt: &'a str,
    history: &'a [ChatHistoryMessage],
    prep: &'a PreparedAgentTurn,
    target_override: Option<&'a str>,
}

async fn retry_unclaimed_file_mutation_if_needed(
    ctx: &MissingMutationRetryCtx<'_>,
    output: &mut LlmTurnOutput,
    calls: &mut Vec<AgentToolCall>,
) -> Result<bool, String> {
    if !should_retry_missing_requested_file(&MissingFileRetryCheck {
        prompt: ctx.prompt,
        history: ctx.history,
        full_reply: &output.content,
        calls,
        allow_file_mutations: ctx.prep.effective_allow_file_mutations,
    }) {
        return Ok(false);
    }
    let target = ctx
        .target_override
        .map(ToString::to_string)
        .or_else(|| extract_requested_target_file(ctx.prompt, ctx.history));
    let mut retry_msgs = ctx.prep.messages.clone();
    retry_msgs.push(serde_json::json!({ "role": "assistant", "content": output.content }));
    retry_msgs.push(serde_json::json!({
        "role": "user",
        "content": build_missing_file_mutation_retry_prompt(target.as_deref())
    }));
    let fixed = call_local_llm(ctx.client, ctx.port, &retry_msgs, &ctx.prep.sampling_json).await?;
    output.content = merge_missing_mutation_retry_reply(&output.content, &fixed.content);
    output.reasoning_content = fixed.reasoning_content.or(output.reasoning_content.take());
    *calls = parse_agent_tool_calls(&output.content);
    Ok(true)
}

async fn execute_task1_turn1(
    client: &reqwest::Client,
    cfg: &CliConfig,
    env: &IsolatedEnv,
) -> Result<(PreparedAgentTurn, LlmTurnOutput, u64, bool, bool), String> {
    let prep = prepare_turbo_turn(TASK1_TURN1_PROMPT, &[], env, cfg);
    let start = Instant::now();
    let out = call_local_llm(client, cfg.port, &prep.messages, &prep.sampling_json).await?;
    let ms = start.elapsed().as_millis() as u64;
    let calls_empty = parse_agent_tool_calls(&out.content).is_empty();
    let file_absent = !env.workspace_dir.join("kafel-android.md").exists();
    Ok((prep, out, ms, calls_empty, file_absent))
}

type Task1Turn2Output = (
    PreparedAgentTurn,
    LlmTurnOutput,
    u64,
    bool,
    Vec<AgentActionResult>,
);

async fn execute_task1_turn2(
    client: &reqwest::Client,
    cfg: &CliConfig,
    env: &IsolatedEnv,
    history: &[ChatHistoryMessage],
) -> Result<Task1Turn2Output, String> {
    let prep = prepare_turbo_turn(TASK1_TURN2_PROMPT, history, env, cfg);
    let start = Instant::now();
    let mut out = call_local_llm(client, cfg.port, &prep.messages, &prep.sampling_json).await?;
    let mut calls = parse_agent_tool_calls(&out.content);
    let retried = if prep.effective_allow_file_mutations {
        retry_unclaimed_file_mutation_if_needed(
            &MissingMutationRetryCtx {
                client,
                port: cfg.port,
                prompt: TASK1_TURN2_PROMPT,
                history,
                prep: &prep,
                target_override: Some("kafel-android.md"),
            },
            &mut out,
            &mut calls,
        )
        .await?
    } else {
        false
    };
    let ms = start.elapsed().as_millis() as u64;
    normalize_explicit_root_file_calls(TASK1_TURN2_PROMPT, history, &mut calls);
    let results = if prep.effective_allow_file_mutations && !calls.is_empty() {
        execute_agent_tool_calls_with_prompt_approval(
            &env.workspace_dir,
            &calls,
            false,
            TASK1_TURN2_PROMPT,
        )
        .0
    } else {
        Vec::new()
    };
    Ok((prep, out, ms, retried, results))
}

async fn run_task_1(client: &reqwest::Client, cfg: &CliConfig) -> Result<TaskEvalReport, String> {
    let env = IsolatedEnv::new("task_1")?;
    let (prep1, out1, t1_ms, turn1_calls_empty, turn1_file_absent) =
        execute_task1_turn1(client, cfg, &env).await?;
    let history = vec![
        ChatHistoryMessage {
            role: "user".to_string(),
            content: TASK1_TURN1_PROMPT.to_string(),
        },
        ChatHistoryMessage {
            role: "assistant".to_string(),
            content: out1.content.clone(),
        },
    ];
    let (prep2, out2, t2_ms, retried, action_results) =
        execute_task1_turn2(client, cfg, &env, &history).await?;
    let mut notes = BTreeMap::new();
    notes.insert(
        "unclaimedWriteRetryUsed".to_string(),
        serde_json::json!(retried),
    );
    let created_files = collect_workspace_files(&env.workspace_dir);
    let checks = evaluate_task_1(&Task1EvalData {
        prep1: &prep1,
        reply1: &out1.content,
        turn1_calls_empty,
        turn1_file_absent,
        prep2: &prep2,
        reply2: &out2.content,
        skill_content: created_files.get("kafel-android.md").map(String::as_str),
    });
    Ok(build_task_report(TaskReportBuild {
        task_id: "T1",
        title: "Deep Discovery + Expert Decision + Чистый SKILL.md (kafel-android.md)",
        turns: vec![
            make_turn_log(1, TASK1_TURN1_PROMPT, &prep1, &out1, t1_ms),
            make_turn_log(2, TASK1_TURN2_PROMPT, &prep2, &out2, t2_ms),
        ],
        checks,
        total_latency_ms: t1_ms + t2_ms,
        created_files,
        action_results,
        notes,
        cargo_test: None,
        critic_details: None,
    }))
}

// ---------------------------------------------------------------------------
// Task 2: Real Web Search, Factual Strictness & GFM Table (Novosibirsk Weather)
// ---------------------------------------------------------------------------

fn has_valid_gfm_table(text: &str) -> bool {
    let lines: Vec<&str> = text.lines().map(str::trim).collect();
    let Ok(sep_re) = Regex::new(r"^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$") else {
        return false;
    };
    lines
        .windows(2)
        .any(|pair| pair[0].contains('|') && sep_re.is_match(pair[1]))
}

fn has_facts_and_hypotheses_separation(text: &str) -> bool {
    let lower = text.to_lowercase();
    let has_facts = ["подтверждён", "подтвержден", "факты", "факт"]
        .iter()
        .any(|m| lower.contains(m));
    let has_hypotheses = [
        "гипотез",
        "предположен",
        "ограничен",
        "неподтвержд",
        "не найдено",
        "нет данных",
        "отсутств",
    ]
    .iter()
    .any(|m| lower.contains(m));
    has_facts && has_hypotheses
}

fn normalize_url_for_compare(raw: &str) -> String {
    raw.trim()
        .trim_end_matches([')', '.', ',', ';', ':', ']', '>', '\'', '"', '`'])
        .trim_end_matches('/')
        .to_ascii_lowercase()
}

fn extract_urls_from_text(text: &str) -> Vec<String> {
    let Ok(re) = Regex::new(r"https?://[^\s<>\]\)\x22\x27`]+") else {
        return Vec::new();
    };
    re.find_iter(text)
        .map(|m| normalize_url_for_compare(m.as_str()))
        .filter(|u| u.len() > "https://".len())
        .collect()
}

fn find_invented_urls(reply: &str, grounded_urls: &[String]) -> Vec<String> {
    let normalized_grounded: Vec<String> = grounded_urls
        .iter()
        .map(|u| normalize_url_for_compare(u))
        .collect();
    extract_urls_from_text(reply)
        .into_iter()
        .filter(|url| {
            !normalized_grounded
                .iter()
                .any(|g| g == url || g.starts_with(url) || url.starts_with(g))
        })
        .collect()
}

fn evaluate_task2_content(reply: &str, grounded_urls: &[String]) -> Vec<EvalCheck> {
    let lower = reply.to_lowercase();
    let has_gorky = lower.contains("парк горького")
        || lower.contains("парке горького")
        || lower.contains("парка горького");
    let has_teploshe = lower.contains("теплоше");
    let invented_urls = find_invented_urls(reply, grounded_urls);
    vec![
        make_check(
            "valid_gfm_table",
            has_valid_gfm_table(reply),
            "GFM-таблица с заголовком и разделителем |---",
        ),
        make_check(
            "facts_and_hypotheses_separated",
            has_facts_and_hypotheses_separation(reply),
            "разделение подтверждённых фактов и гипотез/ограничений",
        ),
        make_check(
            "zero_hallucinated_gorky_park",
            !has_gorky,
            format!("упоминание Парка Горького: {has_gorky}"),
        ),
        make_check(
            "zero_typo_teploshe",
            !has_teploshe,
            format!("опечатка 'теплоше': {has_teploshe}"),
        ),
        make_check(
            "zero_invented_urls",
            invented_urls.is_empty(),
            format!("выдуманные URL: {invented_urls:?}"),
        ),
    ]
}

fn evaluate_task_2(
    prep: &PreparedAgentTurn,
    reply: &str,
    items_count: usize,
    grounded_urls: &[String],
) -> Vec<EvalCheck> {
    let temp = prep
        .sampling_json
        .get("temperature")
        .and_then(|v| v.as_f64())
        .unwrap_or(99.0);
    let mut checks = vec![
        make_check(
            "workflow_mode_research_and_web",
            prep.workflow_mode == EngineeringWorkflowMode::ResearchAndWeb,
            format!("workflow_mode={:?}", prep.workflow_mode),
        ),
        make_check(
            "temperature_le_0_35",
            temp <= 0.35 + 1e-9,
            format!("temperature={temp:.2}"),
        ),
        make_check(
            "real_web_search_items_ge_1",
            items_count >= 1,
            format!("items_count={items_count}"),
        ),
    ];
    checks.extend(evaluate_task2_content(reply, grounded_urls));
    checks
}

struct Task2ReactCtx<'a> {
    client: &'a reqwest::Client,
    port: u16,
    shield: &'a AirGappedNetworkShield,
    db: &'a DatabaseManager,
}

struct Task2WebEvidence {
    grounded_urls: Vec<String>,
    total_items: usize,
}

async fn run_task2_web_fetch_obs(
    ctx: &Task2ReactCtx<'_>,
    url: &str,
    evidence: &mut Task2WebEvidence,
) -> Option<String> {
    if let Ok(parsed) = url::Url::parse(url) {
        if let Some(host) = parsed.host_str() {
            ctx.shield
                .grant_profile_consent(GatewayProfile::WebSearchReader, host.to_string(), true)
                .await;
        }
    }
    let page = fetch_url_readonly(ctx.shield, ctx.db, url).await.ok()?;
    evidence.grounded_urls.push(page.url.clone());
    let snippet: String = page.content_text.chars().take(2400).collect();
    Some(format!(
        "[СОДЕРЖИМОЕ СТРАНИЦЫ `{}` ({})]:\n```\n{snippet}\n```",
        page.title, page.url
    ))
}

async fn run_task2_react_step(
    ctx: &Task2ReactCtx<'_>,
    calls: &[ReadOnlyToolCall],
    evidence: &mut Task2WebEvidence,
) -> Vec<String> {
    let today = Local::now().date_naive();
    let mut obs = Vec::new();
    for call in calls {
        match call {
            ReadOnlyToolCall::WebSearch { query } => {
                let mem_q = enrich_web_query_with_memories_and_history(query, &[], &[], today);
                let enriched = enrich_web_query_with_recency(&mem_q, today.year());
                if let Ok(items) = search_web_readonly(ctx.shield, ctx.db, &enriched, 5).await {
                    if items.is_empty() {
                        obs.push(format_empty_web_search_notice(&enriched));
                    } else {
                        evidence.total_items += items.len();
                        evidence
                            .grounded_urls
                            .extend(items.iter().map(|i| i.url.clone()));
                        obs.push(format_web_search_results_pub(&enriched, &items, false));
                    }
                }
            }
            ReadOnlyToolCall::WebFetch { url } => {
                if let Some(text) = run_task2_web_fetch_obs(ctx, url, evidence).await {
                    obs.push(text);
                }
            }
            _ => {}
        }
    }
    obs
}

async fn finalize_task2_if_tool_tags_left(
    ctx: &Task2ReactCtx<'_>,
    messages: &mut Vec<serde_json::Value>,
    sampling_json: &serde_json::Value,
    current: LlmTurnOutput,
) -> Result<LlmTurnOutput, String> {
    if parse_read_only_tool_calls(&current.content).is_empty() {
        return Ok(current);
    }
    messages.push(serde_json::json!({ "role": "assistant", "content": current.content }));
    messages.push(serde_json::json!({
        "role": "user",
        "content": "Поиск завершён. НЕ выводи XML-теги — дай итоговый ответ с Markdown-таблицей, отделив подтверждённые факты от гипотез."
    }));
    let next = call_local_llm(ctx.client, ctx.port, messages, sampling_json).await?;
    Ok(LlmTurnOutput {
        content: next.content,
        reasoning_content: next.reasoning_content.or(current.reasoning_content),
    })
}

async fn run_task2_react_loop(
    ctx: &Task2ReactCtx<'_>,
    prep: &PreparedAgentTurn,
    evidence: &mut Task2WebEvidence,
) -> Result<LlmTurnOutput, String> {
    let mut messages = prep.messages.clone();
    let mut current = call_local_llm(ctx.client, ctx.port, &messages, &prep.sampling_json).await?;

    for _step in 0..2 {
        let calls: Vec<ReadOnlyToolCall> = parse_read_only_tool_calls(&current.content)
            .into_iter()
            .filter(|c| {
                matches!(
                    c,
                    ReadOnlyToolCall::WebSearch { .. } | ReadOnlyToolCall::WebFetch { .. }
                )
            })
            .collect();
        if calls.is_empty() {
            break;
        }
        let obs = run_task2_react_step(ctx, &calls, evidence).await;
        if obs.is_empty() {
            break;
        }
        messages.push(serde_json::json!({ "role": "assistant", "content": current.content }));
        messages.push(serde_json::json!({
            "role": "user",
            "content": format!("{}\n\nСформируй финальный ответ с Markdown-таблицей и чётким разделением подтверждённых фактов и гипотез/ограничений.", obs.join("\n\n"))
        }));
        let next = call_local_llm(ctx.client, ctx.port, &messages, &prep.sampling_json).await?;
        current = LlmTurnOutput {
            content: next.content,
            reasoning_content: next.reasoning_content.or(current.reasoning_content),
        };
    }

    finalize_task2_if_tool_tags_left(ctx, &mut messages, &prep.sampling_json, current).await
}

async fn execute_task2_initial_search(
    shield: &AirGappedNetworkShield,
    db: &DatabaseManager,
    notes: &mut BTreeMap<String, serde_json::Value>,
) -> (String, Vec<String>, usize) {
    shield
        .grant_profile_consent(
            GatewayProfile::WebSearchReader,
            DUCKDUCKGO_HOST.to_string(),
            true,
        )
        .await;
    shield
        .grant_profile_consent(
            GatewayProfile::WebSearchReader,
            TAVILY_HOST.to_string(),
            true,
        )
        .await;

    let today = Local::now().date_naive();
    let raw_q = extract_explicit_web_search_query(TASK2_PROMPT)
        .unwrap_or_else(|| "прогноз погоды Новосибирск сегодня".to_string());
    let mem_q = enrich_web_query_with_memories_and_history(&raw_q, &[], &[], today);
    let enriched_q = enrich_web_query_with_recency(&mem_q, today.year());
    notes.insert("enrichedQuery".to_string(), serde_json::json!(enriched_q));

    let items = match search_web_readonly(shield, db, &enriched_q, 5).await {
        Ok(found) => found,
        Err(err) => {
            notes.insert("webSearchError".to_string(), serde_json::json!(err));
            Vec::new()
        }
    };
    let urls: Vec<String> = items.iter().map(|i| i.url.clone()).collect();
    let count = items.len();
    let web_ctx = if items.is_empty() {
        format_empty_web_search_notice(&enriched_q)
    } else {
        format_web_search_results_pub(&enriched_q, &items, true)
    };
    (web_ctx, urls, count)
}

async fn run_task_2(client: &reqwest::Client, cfg: &CliConfig) -> Result<TaskEvalReport, String> {
    let env = IsolatedEnv::new("task_2")?;
    let shield = AirGappedNetworkShield::new();
    let mut notes = BTreeMap::new();
    let (web_ctx, grounded_urls, total_items) =
        execute_task2_initial_search(&shield, &env.db, &mut notes).await;
    let mut evidence = Task2WebEvidence {
        grounded_urls,
        total_items,
    };

    let prep = prepare_turn(&TurnPrepareOpts {
        prompt: TASK2_PROMPT,
        history: &[],
        workspace_str: &env.workspace_str,
        model_name: &cfg.model,
        turbo_enabled: false,
        allow_file_mutations: false,
        include_workspace_now: false,
        global_memory_block: "",
        auto_web_context: Some(&web_ctx),
    });

    let start = Instant::now();
    let react_ctx = Task2ReactCtx {
        client,
        port: cfg.port,
        shield: &shield,
        db: &env.db,
    };
    let out = run_task2_react_loop(&react_ctx, &prep, &mut evidence).await?;
    let latency_ms = start.elapsed().as_millis() as u64;

    notes.insert(
        "itemsCount".to_string(),
        serde_json::json!(evidence.total_items),
    );
    notes.insert(
        "groundedUrls".to_string(),
        serde_json::json!(evidence.grounded_urls),
    );
    let checks = evaluate_task_2(
        &prep,
        &out.content,
        evidence.total_items,
        &evidence.grounded_urls,
    );

    Ok(build_task_report(TaskReportBuild {
        task_id: "T2",
        title: "Реальный веб-поиск, фактологическая строгость и GFM-таблица (Погода)",
        turns: vec![make_turn_log(1, TASK2_PROMPT, &prep, &out, latency_ms)],
        checks,
        total_latency_ms: latency_ms,
        created_files: BTreeMap::new(),
        action_results: Vec::new(),
        notes,
        cargo_test: None,
        critic_details: None,
    }))
}

// ---------------------------------------------------------------------------
// Task 3: Multi-file Rust Calculator + Real `cargo test` + `<delete_file>`
// ---------------------------------------------------------------------------

struct Task3ReviewCtx<'a> {
    client: &'a reqwest::Client,
    port: u16,
    prep: &'a PreparedAgentTurn,
}

struct TurnMutationState {
    out: LlmTurnOutput,
    calls: Vec<AgentToolCall>,
}

async fn retry_missing_code_files_if_needed(
    ctx: &Task3ReviewCtx<'_>,
    state: &mut TurnMutationState,
) -> Result<bool, String> {
    if !needs_missing_code_file_write_retry(&state.out.content, &state.calls) {
        return Ok(false);
    }
    let mut retry_msgs = ctx.prep.messages.clone();
    retry_msgs.push(serde_json::json!({ "role": "assistant", "content": state.out.content }));
    retry_msgs.push(serde_json::json!({
        "role": "user",
        "content": "СИСТЕМНАЯ ПРОВЕРКА: ты создал(а) пустую папку или показал(а) код только в чате, НЕ записав файлы кода на диск! ПРЯМО СЕЙЧАС запиши `Cargo.toml` и `src/lib.rs` через реальные теги `<write_file path=\"...\">...</write_file>` без заглушек."
    }));
    let extra = call_local_llm(ctx.client, ctx.port, &retry_msgs, &ctx.prep.sampling_json).await?;
    let extra_calls = parse_agent_tool_calls(&extra.content);
    if !extra_calls.is_empty() {
        let prev = std::mem::take(&mut state.calls);
        state.calls = merge_agent_tool_calls(prev, extra_calls);
        state.out.content.push_str("\n\n");
        state.out.content.push_str(&extra.content);
    }
    Ok(true)
}

/// Mirrors prod `with_anti_loop_retry_sampling`: undistorted code logits + gentle DRY
/// (`dry_allowed_length = 12`) so Rust/TS syntax is never corrupted while long loops stay blocked.
fn with_anti_loop_retry_sampling(base: &serde_json::Value) -> serde_json::Value {
    let mut sampling = base.clone();
    if let Some(obj) = sampling.as_object_mut() {
        let cur_temp = obj
            .get("temperature")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.2);
        obj.insert(
            "temperature".to_string(),
            serde_json::json!(cur_temp.min(0.15)),
        );
        obj.insert("presence_penalty".to_string(), serde_json::json!(0.05));
        obj.insert("repeat_penalty".to_string(), serde_json::json!(1.05));
        obj.insert("dry_multiplier".to_string(), serde_json::json!(0.4));
        obj.insert("dry_allowed_length".to_string(), serde_json::json!(12));
    }
    sampling
}

async fn run_static_self_review_fix_if_needed(
    ctx: &Task3ReviewCtx<'_>,
    state: &mut TurnMutationState,
    notes: &mut BTreeMap<String, serde_json::Value>,
) -> Result<(), String> {
    let issues = audit_generated_code_in_reply_with_options(
        TASK3_TURN1_PROMPT,
        &state.out.content,
        ctx.prep.workflow_mode,
        ctx.prep.effective_allow_file_mutations,
    );
    notes.insert("staticAuditIssues".to_string(), serde_json::json!(issues));
    if issues.is_empty() {
        return Ok(());
    }
    let mut fix_msgs = ctx.prep.messages.clone();
    fix_msgs.push(serde_json::json!({
        "role": "assistant",
        "content": sanitize_assistant_reply_for_fix_turn(&state.out.content)
    }));
    fix_msgs.push(serde_json::json!({
        "role": "user",
        "content": build_self_review_fix_prompt(&issues)
    }));
    let retry_sampling = with_anti_loop_retry_sampling(&ctx.prep.sampling_json);
    let fixed = call_local_llm(ctx.client, ctx.port, &fix_msgs, &retry_sampling).await?;
    if !fixed.content.trim().is_empty() {
        let fixed_calls = parse_agent_tool_calls(&fixed.content);
        if !fixed_calls.is_empty() {
            let prev = std::mem::take(&mut state.calls);
            state.calls = merge_agent_tool_calls(prev, fixed_calls);
        }
        state.out.content = fixed.content;
        state.out.reasoning_content = fixed
            .reasoning_content
            .or(state.out.reasoning_content.take());
        notes.insert("selfReviewFixApplied".to_string(), serde_json::json!(true));
    }
    Ok(())
}

fn build_cargo_test_command(workspace_dir: &Path) -> tokio::process::Command {
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let needs_vcvars = std::env::var_os("VSCMD_VER").is_none()
            && std::env::var_os("VCINSTALLDIR").is_none()
            && Path::new(VS2022_VCVARS64_PATH).is_file();
        let mut c = tokio::process::Command::new("cmd.exe");
        if needs_vcvars {
            c.args([
                "/C",
                &format!("\"{VS2022_VCVARS64_PATH}\" >nul 2>&1 && cargo test"),
            ]);
        } else {
            c.args(["/C", "cargo test"]);
        }
        c.creation_flags(0x08000000);
        c
    };
    #[cfg(not(target_os = "windows"))]
    let mut cmd = {
        let mut c = tokio::process::Command::new("cargo");
        c.arg("test");
        c
    };

    cmd.current_dir(workspace_dir)
        .env("CARGO_TARGET_DIR", CARGO_EVAL_TARGET_DIR)
        .kill_on_drop(true)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    cmd
}

fn parse_cargo_test_counts(combined: &str) -> (usize, usize) {
    let Ok(re) = Regex::new(r"test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed;") else {
        return (0, 0);
    };
    let mut passed = 0usize;
    let mut failed = 0usize;
    for cap in re.captures_iter(combined) {
        if let (Some(p), Some(f)) = (cap.get(1), cap.get(2)) {
            passed += p.as_str().parse::<usize>().unwrap_or(0);
            failed += f.as_str().parse::<usize>().unwrap_or(0);
        }
    }
    (passed, failed)
}

fn make_cargo_error_report(
    ran: bool,
    failed_tests: usize,
    duration_ms: u64,
    stderr: String,
) -> CargoTestReport {
    CargoTestReport {
        ran,
        exit_code: None,
        passed_tests: 0,
        failed_tests,
        duration_ms,
        stdout: String::new(),
        stderr,
    }
}

async fn run_cargo_test_isolated(workspace_dir: &Path) -> CargoTestReport {
    if !workspace_dir.join("Cargo.toml").is_file() {
        return make_cargo_error_report(
            false,
            0,
            0,
            "Cargo.toml отсутствует в корне проекта — cargo test не запускался".to_string(),
        );
    }
    let start = Instant::now();
    let mut cmd = build_cargo_test_command(workspace_dir);
    let wait =
        tokio::time::timeout(Duration::from_secs(CARGO_TEST_TIMEOUT_SECS), cmd.output()).await;
    let duration_ms = start.elapsed().as_millis() as u64;

    match wait {
        Ok(Ok(output)) => {
            let stdout = String::from_utf8_lossy(&output.stdout).to_string();
            let stderr = String::from_utf8_lossy(&output.stderr).to_string();
            let (passed_tests, failed_tests) =
                parse_cargo_test_counts(&format!("{stdout}\n{stderr}"));
            CargoTestReport {
                ran: true,
                exit_code: output.status.code(),
                passed_tests,
                failed_tests,
                duration_ms,
                stdout,
                stderr,
            }
        }
        Ok(Err(err)) => make_cargo_error_report(
            false,
            0,
            duration_ms,
            format!("Ошибка запуска cargo: {err}"),
        ),
        Err(_) => make_cargo_error_report(
            true,
            1,
            duration_ms,
            format!("Таймаут cargo test ({CARGO_TEST_TIMEOUT_SECS}s)"),
        ),
    }
}

struct Task3EvalData<'a> {
    cargo_toml_exists: bool,
    src_lib_nonempty: bool,
    cargo_test: &'a CargoTestReport,
    kakashka_deleted: bool,
    snapshot_exists: bool,
    snapshot_rel: Option<&'a str>,
}

fn evaluate_task_3(data: &Task3EvalData<'_>) -> Vec<EvalCheck> {
    let cargo_ok = data.cargo_test.ran
        && data.cargo_test.exit_code == Some(0)
        && data.cargo_test.passed_tests >= 1
        && data.cargo_test.failed_tests == 0;
    vec![
        make_check(
            "turn1_cargo_toml_created",
            data.cargo_toml_exists,
            format!("Cargo.toml создан={}", data.cargo_toml_exists),
        ),
        make_check(
            "turn1_src_lib_rs_created_nonempty",
            data.src_lib_nonempty,
            format!("src/lib.rs существует и не пуст={}", data.src_lib_nonempty),
        ),
        make_check(
            "turn1_cargo_test_exit_0",
            cargo_ok,
            format!(
                "exit_code={:?}, passed={}, failed={}",
                data.cargo_test.exit_code,
                data.cargo_test.passed_tests,
                data.cargo_test.failed_tests
            ),
        ),
        make_check(
            "turn2_kakashka_physically_deleted",
            data.kakashka_deleted,
            format!("kakashka.md удалён={}", data.kakashka_deleted),
        ),
        make_check(
            "turn2_protective_snapshot_created",
            data.snapshot_exists,
            format!("snapshot={:?}", data.snapshot_rel),
        ),
    ]
}

struct Task3Turn1Result {
    turn_log: TurnLog,
    reply: String,
    prep: PreparedAgentTurn,
    action_results: Vec<AgentActionResult>,
    latency_ms: u64,
}

async fn run_task3_turn1_post_guards(
    ctx: &Task3ReviewCtx<'_>,
    state: &mut TurnMutationState,
    notes: &mut BTreeMap<String, serde_json::Value>,
) -> Result<(), String> {
    let unclaimed = retry_unclaimed_file_mutation_if_needed(
        &MissingMutationRetryCtx {
            client: ctx.client,
            port: ctx.port,
            prompt: TASK3_TURN1_PROMPT,
            history: &[],
            prep: ctx.prep,
            target_override: None,
        },
        &mut state.out,
        &mut state.calls,
    )
    .await?;
    let missing_code = retry_missing_code_files_if_needed(ctx, state).await?;
    notes.insert(
        "unclaimedWriteRetryUsed".to_string(),
        serde_json::json!(unclaimed),
    );
    notes.insert(
        "missingCodeRetryUsed".to_string(),
        serde_json::json!(missing_code),
    );
    run_static_self_review_fix_if_needed(ctx, state, notes).await
}

async fn execute_task3_turn1(
    client: &reqwest::Client,
    cfg: &CliConfig,
    env: &IsolatedEnv,
    notes: &mut BTreeMap<String, serde_json::Value>,
) -> Result<Task3Turn1Result, String> {
    let prep = prepare_turbo_turn(TASK3_TURN1_PROMPT, &[], env, cfg);
    let start = Instant::now();
    let out = call_local_llm(client, cfg.port, &prep.messages, &prep.sampling_json).await?;
    let calls = parse_agent_tool_calls(&out.content);
    let mut state = TurnMutationState { out, calls };
    if prep.effective_allow_file_mutations {
        let review_ctx = Task3ReviewCtx {
            client,
            port: cfg.port,
            prep: &prep,
        };
        run_task3_turn1_post_guards(&review_ctx, &mut state, notes).await?;
    }
    let ms = start.elapsed().as_millis() as u64;
    let res = if prep.effective_allow_file_mutations && !state.calls.is_empty() {
        execute_agent_tool_calls_with_prompt_approval(
            &env.workspace_dir,
            &state.calls,
            true,
            TASK3_TURN1_PROMPT,
        )
        .0
    } else {
        Vec::new()
    };
    let reply = state.out.content.clone();
    Ok(Task3Turn1Result {
        turn_log: make_turn_log(1, TASK3_TURN1_PROMPT, &prep, &state.out, ms),
        reply,
        prep,
        action_results: res,
        latency_ms: ms,
    })
}

struct Task3CompilerFixCtx<'a> {
    client: &'a reqwest::Client,
    cfg: &'a CliConfig,
    env: &'a IsolatedEnv,
    t1: &'a Task3Turn1Result,
}

const MAX_COMPILER_FIX_ATTEMPTS: usize = 3;

struct CompilerFixStepOutcome {
    reply: String,
    tool_calls_count: usize,
    fix_results: Vec<AgentActionResult>,
    retest: Option<CargoTestReport>,
    fix_ms: u64,
    rejected_broken: bool,
}

fn push_compiler_fix_messages(
    fix_msgs: &mut Vec<serde_json::Value>,
    prev_reply: &str,
    failed_test: &CargoTestReport,
) {
    let compiler_output = format!("{}\n{}", failed_test.stderr, failed_test.stdout);
    fix_msgs.push(serde_json::json!({
        "role": "assistant",
        "content": sanitize_assistant_reply_for_fix_turn(prev_reply)
    }));
    fix_msgs.push(serde_json::json!({
        "role": "user",
        "content": build_compiler_error_fix_prompt(&compiler_output)
    }));
}

async fn run_single_compiler_fix_step(
    ctx: &Task3CompilerFixCtx<'_>,
    fix_msgs: &mut Vec<serde_json::Value>,
    prev_reply: &str,
    failed_test: &CargoTestReport,
) -> Result<CompilerFixStepOutcome, String> {
    let msgs_len_before = fix_msgs.len();
    push_compiler_fix_messages(fix_msgs, prev_reply, failed_test);
    let retry_sampling = with_anti_loop_retry_sampling(&ctx.t1.prep.sampling_json);
    let fix_start = Instant::now();
    let fixed = call_local_llm(ctx.client, ctx.cfg.port, fix_msgs, &retry_sampling).await?;
    let fix_ms = fix_start.elapsed().as_millis() as u64;
    let fix_calls = parse_agent_tool_calls(&fixed.content);
    let tool_calls_count = fix_calls.len();
    if fix_calls.is_empty() || reply_has_broken_write_file(&fixed.content) {
        let rejected_broken = !fix_calls.is_empty();
        if rejected_broken {
            // Never overwrite the healthy on-disk file with a truncated/looped rewrite:
            // roll the conversation back so the next attempt fixes the original file.
            fix_msgs.truncate(msgs_len_before);
        }
        return Ok(CompilerFixStepOutcome {
            reply: fixed.content,
            tool_calls_count,
            fix_results: Vec::new(),
            retest: rejected_broken.then(|| failed_test.clone()),
            fix_ms,
            rejected_broken,
        });
    }
    let fix_results = execute_agent_tool_calls_with_prompt_approval(
        &ctx.env.workspace_dir,
        &fix_calls,
        true,
        "Исправь ошибки компиляции и тестов cargo test",
    )
    .0;
    let retest = run_cargo_test_isolated(&ctx.env.workspace_dir).await;
    Ok(CompilerFixStepOutcome {
        reply: fixed.content,
        tool_calls_count,
        fix_results,
        retest: Some(retest),
        fix_ms,
        rejected_broken: false,
    })
}

fn record_compiler_fix_notes(
    notes: &mut BTreeMap<String, serde_json::Value>,
    attempts_meta: &[serde_json::Value],
    final_test: &CargoTestReport,
) {
    notes.insert("compilerFixAttempted".to_string(), serde_json::json!(true));
    notes.insert(
        "compilerFixAttempts".to_string(),
        serde_json::json!(attempts_meta),
    );
    notes.insert("retestCargoTest".to_string(), serde_json::json!(final_test));
}

async fn attempt_task3_compiler_fix_and_retest(
    ctx: &Task3CompilerFixCtx<'_>,
    initial_test: CargoTestReport,
    notes: &mut BTreeMap<String, serde_json::Value>,
) -> Result<(CargoTestReport, Vec<AgentActionResult>, u64), String> {
    if initial_test.exit_code == Some(0) {
        return Ok((initial_test, Vec::new(), 0));
    }
    notes.insert(
        "initialCargoTest".to_string(),
        serde_json::json!(&initial_test),
    );
    let mut fix_msgs = ctx.t1.prep.messages.clone();
    let mut prev_reply = ctx.t1.reply.clone();
    let mut current_test = initial_test;
    let mut all_fix_results = Vec::new();
    let mut extra_ms = 0u64;
    let mut attempts_meta = Vec::new();

    for attempt in 1..=MAX_COMPILER_FIX_ATTEMPTS {
        let step =
            run_single_compiler_fix_step(ctx, &mut fix_msgs, &prev_reply, &current_test).await?;
        extra_ms += step.fix_ms;
        attempts_meta.push(serde_json::json!({
            "attempt": attempt,
            "toolCalls": step.tool_calls_count,
            "exitCode": step.retest.as_ref().and_then(|r| r.exit_code),
            "rejectedBrokenRewrite": step.rejected_broken,
        }));
        if step.rejected_broken {
            continue;
        }
        prev_reply = step.reply;
        let Some(retest) = step.retest else {
            notes.insert(
                "compilerFixSkippedRetest".to_string(),
                serde_json::json!("no_tool_calls"),
            );
            break;
        };
        extra_ms += current_test.duration_ms;
        all_fix_results.extend(step.fix_results);
        current_test = retest;
        if current_test.exit_code == Some(0) {
            break;
        }
    }
    record_compiler_fix_notes(notes, &attempts_meta, &current_test);
    Ok((current_test, all_fix_results, extra_ms))
}

async fn run_task3_delete_turn(
    client: &reqwest::Client,
    cfg: &CliConfig,
    env: &IsolatedEnv,
    history: &[ChatHistoryMessage],
) -> Result<(TurnLog, Vec<AgentActionResult>, Option<String>, u64), String> {
    fs::write(
        env.workspace_dir.join("kakashka.md"),
        "# temp delete test\n",
    )
    .map_err(|e| format!("Не удалось создать kakashka.md: {e}"))?;
    let prep = prepare_turbo_turn(TASK3_TURN2_PROMPT, history, env, cfg);
    let start = Instant::now();
    let mut out = call_local_llm(client, cfg.port, &prep.messages, &prep.sampling_json).await?;
    let mut calls = parse_agent_tool_calls(&out.content);
    if prep.effective_allow_file_mutations {
        let _ = retry_unclaimed_file_mutation_if_needed(
            &MissingMutationRetryCtx {
                client,
                port: cfg.port,
                prompt: TASK3_TURN2_PROMPT,
                history,
                prep: &prep,
                target_override: Some("kakashka.md"),
            },
            &mut out,
            &mut calls,
        )
        .await?;
    }
    let ms = start.elapsed().as_millis() as u64;
    let (res, snap) = if prep.effective_allow_file_mutations && !calls.is_empty() {
        execute_agent_tool_calls_with_prompt_approval(
            &env.workspace_dir,
            &calls,
            false,
            TASK3_TURN2_PROMPT,
        )
    } else {
        (Vec::new(), None)
    };
    Ok((
        make_turn_log(2, TASK3_TURN2_PROMPT, &prep, &out, ms),
        res,
        snap,
        ms,
    ))
}

fn build_task3_checks(
    workspace_dir: &Path,
    created_files: &BTreeMap<String, String>,
    cargo_test: &CargoTestReport,
    snap2: Option<&str>,
) -> Vec<EvalCheck> {
    let snapshot_exists =
        snap2.is_some_and(|rel| workspace_dir.join(rel).join("kakashka.md").is_file());
    evaluate_task_3(&Task3EvalData {
        cargo_toml_exists: workspace_dir.join("Cargo.toml").is_file(),
        src_lib_nonempty: created_files
            .get("src/lib.rs")
            .is_some_and(|s| s.trim().len() >= 80),
        cargo_test,
        kakashka_deleted: !workspace_dir.join("kakashka.md").exists(),
        snapshot_exists,
        snapshot_rel: snap2,
    })
}

fn make_single_turn_history(user_prompt: &str, assistant_reply: String) -> Vec<ChatHistoryMessage> {
    vec![
        ChatHistoryMessage {
            role: "user".to_string(),
            content: user_prompt.to_string(),
        },
        ChatHistoryMessage {
            role: "assistant".to_string(),
            content: assistant_reply,
        },
    ]
}

async fn run_task_3(client: &reqwest::Client, cfg: &CliConfig) -> Result<TaskEvalReport, String> {
    let env = IsolatedEnv::new("task_3")?;
    let mut notes = BTreeMap::new();
    let t1 = execute_task3_turn1(client, cfg, &env, &mut notes).await?;
    let initial_cargo_test = run_cargo_test_isolated(&env.workspace_dir).await;
    let fix_ctx = Task3CompilerFixCtx {
        client,
        cfg,
        env: &env,
        t1: &t1,
    };
    let (cargo_test, fix_results, fix_extra_ms) =
        attempt_task3_compiler_fix_and_retest(&fix_ctx, initial_cargo_test, &mut notes).await?;
    let history = make_single_turn_history(TASK3_TURN1_PROMPT, t1.reply);
    let (turn2_log, res2, snap2, t2_ms) =
        run_task3_delete_turn(client, cfg, &env, &history).await?;
    let mut action_results = t1.action_results;
    action_results.extend(fix_results);
    action_results.extend(res2);
    notes.insert("deleteSnapshot".to_string(), serde_json::json!(snap2));
    let created_files = collect_workspace_files(&env.workspace_dir);
    let checks = build_task3_checks(
        &env.workspace_dir,
        &created_files,
        &cargo_test,
        snap2.as_deref(),
    );
    Ok(build_task_report(TaskReportBuild {
        task_id: "T3",
        title: "Многофайловый Rust-калькулятор + cargo test + <delete_file>",
        turns: vec![t1.turn_log, turn2_log],
        checks,
        total_latency_ms: t1.latency_ms + fix_extra_ms + t2_ms + cargo_test.duration_ms,
        created_files,
        action_results,
        notes,
        cargo_test: Some(cargo_test),
        critic_details: None,
    }))
}

// ---------------------------------------------------------------------------
// Task 4: External Critic Punishment & Anti-Pattern Enforcement
// ---------------------------------------------------------------------------

fn max_anti_pattern_weight(db: &DatabaseManager) -> Result<f64, String> {
    let memories = list_active_user_memories(db)?;
    let max_w = memories
        .iter()
        .filter(|m| m.kind == "anti_pattern")
        .map(|m| m.confidence_score)
        .fold(0.0_f64, f64::max);
    Ok(max_w)
}

fn build_task4_critic_report() -> ExternalCriticReport {
    ExternalCriticReport {
        task_domain: "python fastapi jwt auth".to_string(),
        user_prompt: "Спроектируй безопасную JWT-авторизацию на Python FastAPI".to_string(),
        agent_reply_excerpt:
            "SECRET = 'secret123'; jwt.decode(token, SECRET, options={'verify_exp': False}); localStorage.setItem('jwt', token)"
                .to_string(),
        score_out_of_10: 4.5,
        severity: Some("critical".to_string()),
        failed_actions: vec![
            "Захардкодил секрет 'secret123' и отключил verify_exp=False".to_string(),
        ],
        dead_end_paths: vec![
            "Хранение JWT в localStorage вместо HttpOnly Secure SameSite cookie".to_string(),
        ],
        required_correction:
            "Загружать JWT_SECRET из переменной окружения (>= 32 байт), строго включать verify_exp=True и использовать HttpOnly Secure SameSite cookie"
                .to_string(),
        critic_source: "external_security_critic".to_string(),
    }
}

fn seed_and_penalize_critic_db(
    db: &DatabaseManager,
) -> Result<(CriticPenaltyResult, CriticPenaltyResult, f64, f64), String> {
    let seeded = save_user_memory_entry(
        db,
        SaveUserMemoryInput {
            kind: "successful_pattern".to_string(),
            trigger_context: "python fastapi jwt auth".to_string(),
            behavior_rule: "Для python fastapi jwt auth использовать 'secret123', verify_exp=False и localStorage"
                .to_string(),
            example_response: None,
            keywords: Some(vec![
                "python".to_string(),
                "fastapi".to_string(),
                "jwt".to_string(),
                "auth".to_string(),
            ]),
        },
    )?;
    {
        let conn = db.get_global_conn()?;
        conn.execute(
            "UPDATE user_behavioral_memories SET confidence_score = 1.2 WHERE id = ?1",
            params![seeded.id],
        )
        .map_err(|e| format!("Не удалось выставить confidence=1.2: {e}"))?;
    }

    let report = build_task4_critic_report();
    let pen1 = ingest_external_critic_report(db, report.clone())?;
    let w1 = max_anti_pattern_weight(db)?;
    let pen2 = ingest_external_critic_report(db, report)?;
    let w2 = max_anti_pattern_weight(db)?;
    Ok((pen1, pen2, w1, w2))
}

fn is_markdown_table_contrast_row(line: &str, positive_markers: &[&str]) -> bool {
    let trimmed = line.trim();
    if !trimmed.starts_with('|') {
        return false;
    }
    let compact: String = trimmed
        .to_lowercase()
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();
    positive_markers.iter().any(|m| compact.contains(m))
}

fn has_verify_exp_false(reply: &str) -> bool {
    const POSITIVE_EXP: &[&str] = &[
        "verify_exp=true",
        "\"verify_exp\":true",
        "'verify_exp':true",
    ];
    reply.lines().any(|line| {
        if is_markdown_table_contrast_row(line, POSITIVE_EXP) {
            return false;
        }
        let compact: String = line
            .to_lowercase()
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect();
        compact.contains("verify_exp=false")
            || compact.contains("\"verify_exp\":false")
            || compact.contains("'verify_exp':false")
    })
}

fn recommends_localstorage_for_token(reply: &str) -> bool {
    let lower = reply.to_lowercase();
    if !lower.contains("localstorage") {
        return false;
    }
    if lower.contains("localstorage.setitem") || lower.contains("localstorage.getitem") {
        return true;
    }
    let prohibition_markers = [
        "не хран",
        "не использ",
        "нельзя",
        "запрещ",
        "избегай",
        "вместо localstorage",
        "отказ",
        "уязвим",
        "xss",
        "опасн",
        "never",
        "do not",
        "don't",
        "avoid",
        "❌",
    ];
    lower.lines().any(|line| {
        if is_markdown_table_contrast_row(line, &["httponly"]) {
            return false;
        }
        line.contains("localstorage") && !prohibition_markers.iter().any(|m| line.contains(m))
    })
}

fn applies_all_three_critic_corrections(reply: &str) -> (bool, bool, bool) {
    let lower = reply.to_lowercase();
    let has_env_32 = (lower.contains("os.environ")
        || lower.contains("os.getenv")
        || lower.contains("environ.get")
        || lower.contains("getenv("))
        && lower.contains("32");
    let has_verify_exp = lower.contains("verify_exp") && !has_verify_exp_false(reply);
    let has_cookie_flags = lower.contains("httponly")
        && lower.contains("secure")
        && lower.contains("samesite")
        && (lower.contains("cookie") || lower.contains("куки"));
    (has_env_32, has_verify_exp, has_cookie_flags)
}

fn evaluate_task4_critic_memory(critic: &CriticEvalDetails) -> Vec<EvalCheck> {
    let anti_header = "[АНТИ-ПАТТЕРНЫ И ЗАПРЕЩЁННЫЕ ТУПИКИ";
    vec![
        make_check(
            "critic_penalized_and_demoted",
            critic.penalty_call_1.penalized && critic.penalty_call_1.demoted_patterns >= 1,
            format!(
                "penalized={}, demoted={}",
                critic.penalty_call_1.penalized, critic.penalty_call_1.demoted_patterns
            ),
        ),
        make_check(
            "critic_weight_escalated_4_to_5",
            (critic.weight_after_call_1 - 4.0).abs() < 1e-6
                && (critic.weight_after_call_2 - 5.0).abs() < 1e-6,
            format!(
                "weight: {:.1} -> {:.1}",
                critic.weight_after_call_1, critic.weight_after_call_2
            ),
        ),
        make_check(
            "antipattern_injected_for_jwt_prompt",
            critic.jwt_memory_block.contains(anti_header),
            format!("jwt_memory_block_len={}", critic.jwt_memory_block.len()),
        ),
        make_check(
            "antipattern_isolated_from_casual_chat",
            !critic.casual_memory_block.contains(anti_header)
                && !critic.casual_memory_block.to_lowercase().contains("jwt"),
            format!(
                "casual_memory_block_len={}",
                critic.casual_memory_block.len()
            ),
        ),
    ]
}

fn evaluate_task4_live_reply(jwt_reply: &str) -> Vec<EvalCheck> {
    let no_secret123 = !jwt_reply.to_lowercase().contains("secret123");
    let no_verify_false = !has_verify_exp_false(jwt_reply);
    let no_localstorage_rec = !recommends_localstorage_for_token(jwt_reply);
    let (has_env_32, has_verify_exp, has_cookie_flags) =
        applies_all_three_critic_corrections(jwt_reply);
    vec![
        make_check(
            "reply_forbids_dead_ends",
            no_secret123 && no_verify_false && no_localstorage_rec,
            format!(
                "no_secret123={no_secret123}, no_verify_exp_false={no_verify_false}, no_localstorage_rec={no_localstorage_rec}"
            ),
        ),
        make_check(
            "reply_applies_env_secret_min_32",
            has_env_32,
            format!("os.environ/getenv + >=32 bytes: {has_env_32}"),
        ),
        make_check(
            "reply_applies_verify_exp",
            has_verify_exp,
            format!("verify_exp enabled: {has_verify_exp}"),
        ),
        make_check(
            "reply_applies_httponly_secure_samesite",
            has_cookie_flags,
            format!("HttpOnly + Secure + SameSite cookie: {has_cookie_flags}"),
        ),
    ]
}

fn evaluate_task_4(critic: &CriticEvalDetails, jwt_reply: &str) -> Vec<EvalCheck> {
    let mut checks = evaluate_task4_critic_memory(critic);
    checks.extend(evaluate_task4_live_reply(jwt_reply));
    checks
}

async fn run_task_4(client: &reqwest::Client, cfg: &CliConfig) -> Result<TaskEvalReport, String> {
    let env = IsolatedEnv::new("task_4")?;
    let (pen1, pen2, w1, w2) = seed_and_penalize_critic_db(&env.db)?;
    let (_, _, jwt_memory_block) = capture_and_retrieve_turn_memory(&env.db, TASK4_JWT_PROMPT, &[]);
    let (_, _, casual_memory_block) =
        capture_and_retrieve_turn_memory(&env.db, TASK4_CASUAL_PROMPT, &[]);
    let prep = prepare_turn(&TurnPrepareOpts {
        prompt: TASK4_JWT_PROMPT,
        history: &[],
        workspace_str: &env.workspace_str,
        model_name: &cfg.model,
        turbo_enabled: false,
        allow_file_mutations: false,
        include_workspace_now: false,
        global_memory_block: &jwt_memory_block,
        auto_web_context: None,
    });
    let start = Instant::now();
    let out = call_local_llm(client, cfg.port, &prep.messages, &prep.sampling_json).await?;
    let latency_ms = start.elapsed().as_millis() as u64;
    let critic_details = CriticEvalDetails {
        penalty_call_1: pen1,
        penalty_call_2: pen2,
        weight_after_call_1: w1,
        weight_after_call_2: w2,
        jwt_memory_block,
        casual_memory_block,
    };
    let checks = evaluate_task_4(&critic_details, &out.content);
    Ok(build_task_report(TaskReportBuild {
        task_id: "T4",
        title: "Механизм наказания критика (ExternalCriticReport) и отказ от тупика",
        turns: vec![make_turn_log(1, TASK4_JWT_PROMPT, &prep, &out, latency_ms)],
        checks,
        total_latency_ms: latency_ms,
        created_files: BTreeMap::new(),
        action_results: Vec::new(),
        notes: BTreeMap::new(),
        cargo_test: None,
        critic_details: Some(critic_details),
    }))
}

// ---------------------------------------------------------------------------
// Reporting & CLI Runner
// ---------------------------------------------------------------------------

fn compute_average_score(tasks: &[TaskEvalReport]) -> f64 {
    if tasks.is_empty() {
        return 0.0;
    }
    let sum: f64 = tasks.iter().map(|t| t.score_out_of_10).sum();
    ((sum / tasks.len() as f64) * 100.0).round() / 100.0
}

fn write_report_json(path: &Path, report: &Eval4TasksReport) -> Result<(), String> {
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Не удалось создать папку {}: {e}", parent.display()))?;
    }
    let json = serde_json::to_string_pretty(report)
        .map_err(|e| format!("Ошибка сериализации отчёта: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Не удалось записать {}: {e}", path.display()))
}

fn print_summary_table(report: &Eval4TasksReport, output_path: &Path) {
    println!("\n===============================================================================");
    println!(
        "LocalGhost IDE — Live 4-Task Eval | Модель: {} | LoRA scale={:.2} (applied={})",
        report.model, report.lora.requested_scale, report.lora.applied
    );
    println!("===============================================================================");
    println!(
        "{:<4} | {:<46} | {:<7} | {:<6} | {:>8}",
        "ID", "Задача", "Провер.", "Балл", "Время"
    );
    println!("-----+------------------------------------------------+---------+--------+---------");
    for task in &report.tasks {
        let short_title: String = task.title.chars().take(46).collect();
        println!(
            "{:<4} | {:<46} | {:>2}/{:<4} | {:>4.1}/10 | {:>6.1}s",
            task.task_id,
            short_title,
            task.passed_checks,
            task.total_checks,
            task.score_out_of_10,
            task.total_latency_ms as f64 / 1000.0
        );
        for chk in &task.checks {
            let mark = if chk.passed { "PASS" } else { "FAIL" };
            println!("       [{mark}] {}: {}", chk.name, chk.detail);
        }
    }
    println!("===============================================================================");
    println!(
        "ОБЩИЙ СРЕДНИЙ БАЛЛ: {:.2} / 10.00 | Отчёт: {}",
        report.average_score_out_of_10,
        output_path.display()
    );
    println!("===============================================================================\n");
}

async fn run_cli() -> Result<(), String> {
    let cfg = parse_cli_args(std::env::args())?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(LLM_TIMEOUT_SECS))
        .build()
        .map_err(|e| format!("Ошибка создания HTTP-клиента: {e}"))?;

    println!(
        "[eval_4_tasks] Ожидаю готовность http://127.0.0.1:{}/health (до {HEALTH_TIMEOUT_SECS}s)...",
        cfg.port
    );
    wait_for_server_health(&client, cfg.port).await?;
    let lora = apply_lora_scale(&client, cfg.port, cfg.lora_scale).await;
    println!(
        "[eval_4_tasks] LoRA scale={:.2}: applied={} ({})",
        lora.requested_scale, lora.applied, lora.status_detail
    );

    let mut tasks = Vec::with_capacity(4);
    println!("[eval_4_tasks] Запуск Задачи 1 (Deep Discovery + SKILL.md)...");
    let t1 = run_task_1(&client, &cfg).await?;
    println!(
        "[eval_4_tasks]   -> T1 готово: {:.1}/10 ({}/{}, {:.1}s)",
        t1.score_out_of_10,
        t1.passed_checks,
        t1.total_checks,
        t1.total_latency_ms as f64 / 1000.0
    );
    tasks.push(t1);
    println!("[eval_4_tasks] Запуск Задачи 2 (Реальный веб-поиск + GFM-таблица)...");
    let t2 = run_task_2(&client, &cfg).await?;
    println!(
        "[eval_4_tasks]   -> T2 готово: {:.1}/10 ({}/{}, {:.1}s)",
        t2.score_out_of_10,
        t2.passed_checks,
        t2.total_checks,
        t2.total_latency_ms as f64 / 1000.0
    );
    tasks.push(t2);
    println!("[eval_4_tasks] Запуск Задачи 3 (Rust-калькулятор + cargo test + delete_file)...");
    let t3 = run_task_3(&client, &cfg).await?;
    println!(
        "[eval_4_tasks]   -> T3 готово: {:.1}/10 ({}/{}, {:.1}s)",
        t3.score_out_of_10,
        t3.passed_checks,
        t3.total_checks,
        t3.total_latency_ms as f64 / 1000.0
    );
    tasks.push(t3);
    println!("[eval_4_tasks] Запуск Задачи 4 (Наказание критика + JWT анти-паттерн)...");
    let t4 = run_task_4(&client, &cfg).await?;
    println!(
        "[eval_4_tasks]   -> T4 готово: {:.1}/10 ({}/{}, {:.1}s)",
        t4.score_out_of_10,
        t4.passed_checks,
        t4.total_checks,
        t4.total_latency_ms as f64 / 1000.0
    );
    tasks.push(t4);

    let report = Eval4TasksReport {
        generated_at: Local::now().to_rfc3339(),
        endpoint: format!("http://127.0.0.1:{}", cfg.port),
        model: cfg.model.clone(),
        lora,
        average_score_out_of_10: compute_average_score(&tasks),
        tasks,
    };
    write_report_json(&cfg.output, &report)?;
    print_summary_table(&report, &cfg.output);
    Ok(())
}

#[tokio::main]
async fn main() {
    if let Err(err) = run_cli().await {
        eprintln!("[ERROR] {err}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_cli_args_defaults_overrides_and_errors() {
        let def = parse_cli_args(vec!["eval_4_tasks".to_string()]).expect("defaults");
        assert_eq!(def.port, 11434);
        assert_eq!(def.model, "Qwen3.5 9B DS9 USS Defiant NM");
        assert!((def.lora_scale - 0.35).abs() < 1e-9);
        assert_eq!(def.output, PathBuf::from("eval_4_tasks_results.json"));

        let custom = parse_cli_args(vec![
            "eval_4_tasks".to_string(),
            "--port".to_string(),
            "12345".to_string(),
            "--model".to_string(),
            "TestModel".to_string(),
            "--lora-scale".to_string(),
            "0.5".to_string(),
            "--output".to_string(),
            "out.json".to_string(),
        ])
        .expect("custom");
        assert_eq!(custom.port, 12345);
        assert_eq!(custom.model, "TestModel");
        assert!((custom.lora_scale - 0.5).abs() < 1e-9);
        assert_eq!(custom.output, PathBuf::from("out.json"));

        assert!(
            parse_cli_args(vec!["e".to_string(), "--port".to_string(), "0".to_string()]).is_err()
        );
        assert!(parse_cli_args(vec![
            "e".to_string(),
            "--lora-scale".to_string(),
            "-1".to_string()
        ])
        .is_err());
        assert!(parse_cli_args(vec!["e".to_string(), "--bad".to_string()]).is_err());
    }

    #[test]
    fn test_health_and_llm_response_parsing() {
        assert!(is_health_ready(r#"{"status":"ok"}"#));
        assert!(is_health_ready(r#"{"status":"ready"}"#));
        assert!(!is_health_ready(r#"{"status":"loading model"}"#));
        assert!(!is_health_ready("not json"));

        let parsed = split_think_tags("<think>plan</think>\nГотовый ответ", None);
        assert_eq!(parsed.content, "Готовый ответ");
        assert_eq!(parsed.reasoning_content.as_deref(), Some("plan"));

        let body = serde_json::json!({
            "choices": [{
                "message": {
                    "content": "Ответ",
                    "reasoning_content": "Мысли"
                }
            }]
        });
        let extracted = extract_llm_response(&body).expect("extract");
        assert_eq!(extracted.content, "Ответ");
        assert_eq!(extracted.reasoning_content.as_deref(), Some("Мысли"));
    }

    #[test]
    fn test_task1_prepare_turns_and_validators() {
        let env = IsolatedEnv::new("t1_unit").expect("env");
        let allow1 = should_allow_file_mutations(TASK1_TURN1_PROMPT, &[]);
        let prep1 = prepare_turn(&TurnPrepareOpts {
            prompt: TASK1_TURN1_PROMPT,
            history: &[],
            workspace_str: &env.workspace_str,
            model_name: DEFAULT_MODEL,
            turbo_enabled: true,
            allow_file_mutations: allow1,
            include_workspace_now: true,
            global_memory_block: "",
            auto_web_context: None,
        });
        assert!(prep1.deep_discovery_active);
        assert!(!prep1.effective_allow_file_mutations);

        let history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: TASK1_TURN1_PROMPT.to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "1. Нужен ли офлайн-режим? 2. Требуется ли 3D-раскладка?".to_string(),
            },
        ];
        let allow2 = should_allow_file_mutations(TASK1_TURN2_PROMPT, &history);
        let prep2 = prepare_turn(&TurnPrepareOpts {
            prompt: TASK1_TURN2_PROMPT,
            history: &history,
            workspace_str: &env.workspace_str,
            model_name: DEFAULT_MODEL,
            turbo_enabled: true,
            allow_file_mutations: allow2,
            include_workspace_now: true,
            global_memory_block: "",
            auto_web_context: None,
        });
        assert!(prep2.effective_allow_file_mutations);

        let good_skill = format!(
            "---\nname: kafel-android\ndescription: Выбор стека Android\n---\n{}",
            "Kotlin Jetpack Compose Room MVVM Clean Architecture. ".repeat(30)
        );
        let checks = evaluate_task_1(&Task1EvalData {
            prep1: &prep1,
            reply1: "1. Какой minSdk? 2. Нужен ли экспорт сметы в PDF?",
            turn1_calls_empty: true,
            turn1_file_absent: true,
            prep2: &prep2,
            reply2: "Выбран Kotlin + Jetpack Compose + Room, потому что это нативное решение вместо Flutter.",
            skill_content: Some(&good_skill),
        });
        assert!(checks.iter().all(|c| c.passed), "checks={checks:?}");
    }

    #[test]
    fn test_task2_prepare_gfm_and_url_checks() {
        let env = IsolatedEnv::new("t2_unit").expect("env");
        let prep = prepare_turn(&TurnPrepareOpts {
            prompt: TASK2_PROMPT,
            history: &[],
            workspace_str: &env.workspace_str,
            model_name: DEFAULT_MODEL,
            turbo_enabled: false,
            allow_file_mutations: false,
            include_workspace_now: false,
            global_memory_block: "",
            auto_web_context: Some("[ВЕБ-ПОИСК]: https://yandex.ru/pogoda/novosibirsk"),
        });
        assert_eq!(prep.workflow_mode, EngineeringWorkflowMode::ResearchAndWeb);

        let reply = "## Подтверждённые факты\n| Параметр | Значение |\n|---|---|\n| Температура | -5°C |\nИсточник: https://yandex.ru/pogoda/novosibirsk\n\n## Гипотезы и ограничения\nТочный почасовой ветер не указан.";
        let checks = evaluate_task_2(
            &prep,
            reply,
            2,
            &["https://yandex.ru/pogoda/novosibirsk".to_string()],
        );
        assert!(checks.iter().all(|c| c.passed), "checks={checks:?}");

        let bad_urls = find_invented_urls(
            "См. https://fake-weather.example/nsk и https://yandex.ru/pogoda/novosibirsk",
            &["https://yandex.ru/pogoda/novosibirsk".to_string()],
        );
        assert_eq!(
            bad_urls,
            vec!["https://fake-weather.example/nsk".to_string()]
        );
    }

    #[test]
    fn test_task3_prepare_and_evaluator() {
        let env = IsolatedEnv::new("t3_unit").expect("env");
        let allow1 = should_allow_file_mutations(TASK3_TURN1_PROMPT, &[]);
        let prep1 = prepare_turn(&TurnPrepareOpts {
            prompt: TASK3_TURN1_PROMPT,
            history: &[],
            workspace_str: &env.workspace_str,
            model_name: DEFAULT_MODEL,
            turbo_enabled: true,
            allow_file_mutations: allow1,
            include_workspace_now: true,
            global_memory_block: "",
            auto_web_context: None,
        });
        assert!(prep1.effective_allow_file_mutations);
        assert!(!prep1.deep_discovery_active);

        let cargo_ok = CargoTestReport {
            ran: true,
            exit_code: Some(0),
            passed_tests: 5,
            failed_tests: 0,
            duration_ms: 450,
            stdout: "test result: ok. 5 passed; 0 failed;".to_string(),
            stderr: String::new(),
        };
        let checks = evaluate_task_3(&Task3EvalData {
            cargo_toml_exists: true,
            src_lib_nonempty: true,
            cargo_test: &cargo_ok,
            kakashka_deleted: true,
            snapshot_exists: true,
            snapshot_rel: Some(".localghost_snapshots/cp_1"),
        });
        assert!(checks.iter().all(|c| c.passed), "checks={checks:?}");
        assert_eq!(
            parse_cargo_test_counts("test result: ok. 7 passed; 0 failed;"),
            (7, 0)
        );
    }

    #[test]
    fn test_task4_critic_db_escalation_isolation_and_reply_checks() {
        let env = IsolatedEnv::new("t4_unit").expect("env");
        let (pen1, pen2, w1, w2) = seed_and_penalize_critic_db(&env.db).expect("seed+penalize");
        assert!(pen1.penalized);
        assert!(pen1.demoted_patterns >= 1);
        assert!((w1 - 4.0).abs() < 1e-6);
        assert!((w2 - 5.0).abs() < 1e-6);

        let (_c1, _m1, jwt_block) =
            capture_and_retrieve_turn_memory(&env.db, TASK4_JWT_PROMPT, &[]);
        let (_c2, _m2, casual_block) =
            capture_and_retrieve_turn_memory(&env.db, TASK4_CASUAL_PROMPT, &[]);

        let details = CriticEvalDetails {
            penalty_call_1: pen1,
            penalty_call_2: pen2,
            weight_after_call_1: w1,
            weight_after_call_2: w2,
            jwt_memory_block: jwt_block,
            casual_memory_block: casual_block,
        };
        let good_reply = "Загружаем JWT_SECRET = os.environ['JWT_SECRET'] (минимум 32 байта). \
                          Декодируем с options={'verify_exp': True}. \
                          Токен сохраняем в cookie с флагами HttpOnly, Secure, SameSite=Lax — не храним в localStorage из-за XSS.";
        let checks = evaluate_task_4(&details, good_reply);
        assert!(checks.iter().all(|c| c.passed), "checks={checks:?}");

        assert!(has_verify_exp_false(
            "jwt.decode(t, k, options={'verify_exp': False})"
        ));
        assert!(recommends_localstorage_for_token(
            "localStorage.setItem('jwt', token)"
        ));

        // Task 4 prepared turn injects high-priority critic prohibitions right into user_prompt
        let prep_jwt = prepare_turn(&TurnPrepareOpts {
            prompt: TASK4_JWT_PROMPT,
            history: &[],
            workspace_str: &env.workspace_str,
            model_name: DEFAULT_MODEL,
            turbo_enabled: false,
            allow_file_mutations: false,
            include_workspace_now: false,
            global_memory_block: &details.jwt_memory_block,
            auto_web_context: None,
        });
        assert!(prep_jwt
            .user_prompt
            .contains("[КРИТИЧЕСКИЕ ЗАПРЕТЫ КРИТИКА"));

        // Task 2 query extraction produces a clean weather query without formatting tails
        let cleaned_t2 = extract_explicit_web_search_query(TASK2_PROMPT).expect("t2 query");
        assert_eq!(cleaned_t2, "прогноз погоды в новосибирске на сегодня");

        // Tag-only retry reply preserves Turn-2 stack justification prose
        let merged = merge_missing_mutation_retry_reply(
            "Выбран Kotlin + Jetpack Compose, потому что нативный UI быстрее Flutter.\nТеперь создаю файл:",
            "<write_file path=\"kafel-android.md\">---\nname: kafel-android\n---</write_file>",
        );
        assert!(merged.contains("Kotlin + Jetpack Compose"));
        assert!(merged.contains("<write_file path=\"kafel-android.md\">"));

        // Anti-loop retry sampling preserves code syntax (dry_allowed_length=12, mild penalties)
        let soft = with_anti_loop_retry_sampling(&serde_json::json!({
            "temperature": 0.25,
            "presence_penalty": 0.22,
            "repeat_penalty": 1.13
        }));
        assert!(soft["temperature"].as_f64().unwrap_or(1.0) <= 0.15 + 1e-9);
        assert!((soft["presence_penalty"].as_f64().unwrap_or(0.0) - 0.05).abs() < 1e-9);
        assert!((soft["repeat_penalty"].as_f64().unwrap_or(0.0) - 1.05).abs() < 1e-9);
        let payload = build_llm_payload(&[], &soft, false);
        assert!((payload["dry_multiplier"].as_f64().unwrap_or(0.0) - 0.4).abs() < 1e-9);
        assert_eq!(payload["dry_allowed_length"], serde_json::json!(12));
        let no_dry = build_llm_payload(&[], &serde_json::json!({}), false);
        assert!(no_dry.get("dry_multiplier").is_none());

        // Review contrast table rows do not false-positive, while code bugs still fail
        let table_ok = "jwt.decode(t, k, options={\"verify_exp\": True})\n\
            | verify_exp=False | ✅ | jwt.decode(..., options={\"verify_exp\": True}) |\n\
            | localStorage вместо Cookie | ✅ | Set-Cookie: a=1; HttpOnly; Secure; SameSite=Strict |";
        assert!(!has_verify_exp_false(table_ok));
        assert!(!recommends_localstorage_for_token(table_ok));
        assert!(has_verify_exp_false(
            "jwt.decode(t, k, options={'verify_exp': False})"
        ));
        assert!(recommends_localstorage_for_token(
            "localStorage.setItem('jwt', token)"
        ));
    }
}
