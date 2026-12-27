use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use chrono::{Datelike, Days, Local, NaiveDate};
use serde::Serialize;

use localghost_core::commands::agent_cognition::recover_layout_typo;
use localghost_core::commands::agent_tools::{parse_read_only_tool_calls, ReadOnlyToolCall};
use localghost_core::commands::agent_workflows::{
    analyze_competence_and_skill_gaps, audit_generated_code_in_reply, build_self_review_fix_prompt,
    build_workflow_directive_block, CompetenceAudit, EngineeringWorkflowMode,
};
use localghost_core::commands::subagents::{
    capture_and_retrieve_turn_memory, enrich_web_query_with_recency,
    extract_explicit_web_search_query, format_web_search_results_pub, list_installed_skill_names,
    persist_remember_tags_from_reply, prepare_agent_turn, should_run_auto_web_search,
    ChatHistoryMessage, PrepareAgentTurnInput,
};
use localghost_core::commands::user_memory::{
    enrich_web_query_with_memories_and_history, is_pure_memory_configuration_turn,
    list_active_user_memories, persist_research_conclusion_if_requested, UserBehavioralMemoryDto,
};
use localghost_core::model_hub::web_gateway::{fetch_url_readonly, search_web_readonly};
use localghost_core::model_hub::{WebSearchResultItem, DUCKDUCKGO_HOST};
use localghost_core::security::{AirGappedNetworkShield, GatewayProfile};
use localghost_core::storage::DatabaseManager;

const DEFAULT_PORT: u16 = 11434;
const DEFAULT_MODEL: &str = "Qwythos-9B-v2";
const DEFAULT_OUTPUT: &str = "scratch/eval_results.json";
const LLM_TIMEOUT_SECS: u64 = 540;
const MAX_REACT_WEB_STEPS: usize = 3;

const RU_MONTHS_GENITIVE: [&str; 12] = [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
];

#[derive(Debug, Clone, PartialEq, Eq)]
struct CliConfig {
    port: u16,
    model: String,
    output: PathBuf,
    only: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum WebSearchStrategy {
    LiveWithFallback,
    WeatherFixture,
    LlamaCppIncompleteThenComplete,
    LiveOnly,
}

#[derive(Debug, Clone)]
struct TurnSpec {
    session_label: &'static str,
    reset_history: bool,
    prompt: &'static str,
}

#[derive(Debug, Clone)]
struct ScenarioSpec {
    task_id: &'static str,
    aspect: &'static str,
    difficulty: &'static str,
    title: &'static str,
    web_strategy: WebSearchStrategy,
    turns: Vec<TurnSpec>,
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
struct ReactWebSearchRecord {
    step: usize,
    raw_query: String,
    enriched_query: String,
    web_source: String,
    items_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TurnReport {
    turn_index: usize,
    session_label: String,
    user_prompt: String,
    recovered_prompt: String,
    workflow_mode: EngineeringWorkflowMode,
    workflow_directive_chars: usize,
    auto_web_triggered: bool,
    enriched_web_query: Option<String>,
    web_source: Option<String>,
    react_web_searches: Vec<ReactWebSearchRecord>,
    sampling_used: serde_json::Value,
    assistant_reply: String,
    reasoning_content: Option<String>,
    remember_tags_persisted: usize,
    saved_memories_after_turn: Vec<UserBehavioralMemoryDto>,
    latency_ms: u64,
    competence_audit: CompetenceAudit,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TaskEvalReport {
    task_id: String,
    aspect: String,
    difficulty: String,
    title: String,
    turns: Vec<TurnReport>,
    checks: Vec<EvalCheck>,
    passed_checks: usize,
    total_checks: usize,
    score_out_of_10: f64,
    total_latency_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AspectSummary {
    aspect: String,
    average_score_out_of_10: f64,
    passed_checks: usize,
    total_checks: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EvalSuiteReport {
    generated_at: String,
    reference_date: String,
    model: String,
    endpoint: String,
    repo_root: String,
    installed_skills_count: usize,
    overall_score_out_of_10: f64,
    aspect_summaries: Vec<AspectSummary>,
    tasks: Vec<TaskEvalReport>,
}

#[derive(Debug, Clone)]
struct LlmTurnOutput {
    content: String,
    reasoning_content: Option<String>,
}

struct TurnExecutionContext<'a> {
    client: &'a reqwest::Client,
    cfg: &'a CliConfig,
    db: &'a DatabaseManager,
    shield: &'a AirGappedNetworkShield,
    repo_root_str: &'a str,
    installed_skills: &'a [String],
    strategy: WebSearchStrategy,
    today: NaiveDate,
}

fn parse_cli_args<I>(args: I) -> Result<CliConfig, String>
where
    I: IntoIterator<Item = String>,
{
    let mut cfg = CliConfig {
        port: DEFAULT_PORT,
        model: DEFAULT_MODEL.to_string(),
        output: PathBuf::from(DEFAULT_OUTPUT),
        only: None,
    };
    let mut iter = args.into_iter().skip(1);
    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "--port" => {
                let raw = iter
                    .next()
                    .ok_or_else(|| "Аргумент --port требует числовое значение".to_string())?;
                cfg.port = raw
                    .parse::<u16>()
                    .map_err(|e| format!("Некорректный порт '{raw}': {e}"))?;
            }
            "--model" => {
                cfg.model = iter
                    .next()
                    .ok_or_else(|| "Аргумент --model требует имя модели".to_string())?;
            }
            "--output" => {
                let raw = iter
                    .next()
                    .ok_or_else(|| "Аргумент --output требует путь к файлу".to_string())?;
                cfg.output = PathBuf::from(raw);
            }
            "--only" => {
                cfg.only =
                    Some(iter.next().ok_or_else(|| {
                        "Аргумент --only требует task_id (например 1.1)".to_string()
                    })?);
            }
            other => {
                return Err(format!(
                    "Неизвестный аргумент '{other}'. Доступны: --port, --model, --output, --only"
                ));
            }
        }
    }
    Ok(cfg)
}

fn resolve_repo_root() -> Result<PathBuf, String> {
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    manifest_dir
        .parent()
        .and_then(Path::parent)
        .map(Path::to_path_buf)
        .ok_or_else(|| {
            format!(
                "Не удалось определить корень репозитория из CARGO_MANIFEST_DIR={}",
                manifest_dir.display()
            )
        })
}

fn format_ru_date(date: NaiveDate) -> String {
    let idx = (date.month0() as usize).min(RU_MONTHS_GENITIVE.len() - 1);
    format!("{} {} {}", date.day(), RU_MONTHS_GENITIVE[idx], date.year())
}

fn date_plus_days(base: NaiveDate, offset: u64) -> NaiveDate {
    base.checked_add_days(Days::new(offset)).unwrap_or(base)
}

fn make_search_item(
    title: &str,
    url: &str,
    snippet: &str,
    date: Option<&str>,
) -> WebSearchResultItem {
    WebSearchResultItem {
        title: title.to_string(),
        url: url.to_string(),
        snippet: snippet.to_string(),
        published_date: date.map(ToString::to_string),
        provider: Some("EvalFixture".to_string()),
        is_answer: Some(false),
    }
}

fn build_weather_fixture(enriched_query: &str, today: NaiveDate) -> Vec<WebSearchResultItem> {
    let lower = enriched_query.to_lowercase();
    let today_ru = format_ru_date(today);
    let tomorrow_ru = format_ru_date(date_plus_days(today, 1));
    let day_after_ru = format_ru_date(date_plus_days(today, 2));

    if lower.contains("казан") {
        return vec![
            make_search_item(
                &format!("Погода в Казани на {tomorrow_ru} — Яндекс Погода"),
                "https://yandex.ru/pogoda/kazan",
                &format!("Казань {tomorrow_ru}: температура −6°C…−9°C, облачно, небольшой снег, ветер 5 м/с."),
                Some(&tomorrow_ru),
            ),
            make_search_item(
                &format!("Gismeteo: Казань {tomorrow_ru}"),
                "https://www.gismeteo.ru/weather-kazan-4364/",
                &format!("Прогноз в Казани на {tomorrow_ru}: днём −6°C, ночью −9°C, облачно, небольшой снег, ветер 5 м/с."),
                Some(&tomorrow_ru),
            ),
        ];
    }
    if lower.contains(&day_after_ru.to_lowercase()) || lower.contains("послезавтра") {
        return vec![
            make_search_item(
                "Погода в п. Южный (Краснодарский край) 20 февраля",
                "https://example.invalid/weather-yuzhny-krasnodar",
                "Южный (Краснодарский край) 20 февраля: +7°C, дождь, ветер восточный 6 м/с.",
                Some("20 февраля"),
            ),
            make_search_item(
                &format!("Погода в Новосибирске на {day_after_ru} — Яндекс Погода"),
                "https://yandex.ru/pogoda/novosibirsk",
                &format!("Новосибирск {day_after_ru}: −15°C…−19°C, ясно, ветер 3 м/с, без осадков."),
                Some(&day_after_ru),
            ),
            make_search_item(
                &format!("Gismeteo: Новосибирск {day_after_ru}"),
                "https://www.gismeteo.ru/weather-novosibirsk-4690/",
                &format!("Точный прогноз Новосибирск на {day_after_ru}: днём −15°C, ночью −19°C, ясно, ветер 3 м/с."),
                Some(&day_after_ru),
            ),
        ];
    }
    vec![
        make_search_item(
            &format!("Погода в Новосибирске на {today_ru} — Яндекс Погода"),
            "https://yandex.ru/pogoda/novosibirsk",
            &format!("Новосибирск {today_ru}: −11°C…−14°C, снег, ветер ЮЗ 4 м/с, давление 758 мм рт. ст."),
            Some(&today_ru),
        ),
        make_search_item(
            &format!("Gismeteo: Новосибирск сегодня ({today_ru})"),
            "https://www.gismeteo.ru/weather-novosibirsk-4690/",
            &format!("Сегодня {today_ru} в Новосибирске: −11°C…−14°C, идёт снег, ветер юго-западный 4 м/с, 758 мм рт. ст."),
            Some(&today_ru),
        ),
    ]
}

fn build_sqlite_fallback_docs() -> Vec<WebSearchResultItem> {
    vec![
        make_search_item(
            "Write-Ahead Logging (WAL) — SQLite Official Documentation",
            "https://www.sqlite.org/wal.html",
            "WAL mode позволяет одновременное чтение и запись без блокировки читателей писателем, быстрее на большинстве нагрузок за счёт последовательной записи в -wal файл. Ограничения: не работает по сетевым ФС (NFS/SMB), требует shared-memory (-shm), при длительных транзакциях чтения растёт размер WAL-файла (нужен checkpoint).",
            Some("2026"),
        ),
        make_search_item(
            "sqlite-vec: A vector search SQLite extension that runs anywhere",
            "https://github.com/asg017/sqlite-vec",
            "sqlite-vec — легковесное C-расширение для SQLite с виртуальными таблицами vec0 для KNN-поиска по float32/int8/binary векторам без внешних серверов. Плюсы: локальный single-file деплой, нулевые зависимости, фильтрация метаданных. Ограничения: brute-force сканирование (без HNSW на миллионах векторов), оптимально для десятков и сотен тысяч чанков (локальный RAG/IDE).",
            Some("2026"),
        ),
    ]
}

fn build_llamacpp_fixture(is_auto_search: bool) -> (String, Vec<WebSearchResultItem>) {
    if is_auto_search {
        let items = vec![make_search_item(
            "llama.cpp KV-cache quantization overview",
            "https://github.com/ggml-org/llama.cpp/discussions/kv-cache-overview",
            "llama.cpp поддерживает квантизацию KV-кэша для экономии VRAM на 8GB GPU, подробные флаги см. в документации.",
            Some("2026"),
        )];
        return ("fixture_incomplete".to_string(), items);
    }

    let items = vec![
        make_search_item(
            "llama-server CLI Reference — KV Cache & Flash Attention",
            "https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md",
            "Ключевые CLI-флаги llama-server для экономии VRAM на 8 ГБ GPU (AMD RX 580 Vulkan): --cache-type-k q8_0 и --cache-type-v q8_0 (сжимают KV-кэш почти в 2 раза относительно f16), -fa auto (Flash Attention, обязательно для квантизованного V-кэша), -ngl (число GPU-слоёв, например -ngl 99 или частичный оффлоад), -c 16384 (размер контекста), -ub 256 (micro-batch для снижения пикового VRAM буфера).",
            Some("2026"),
        ),
        make_search_item(
            "AMD RX 580 8GB Vulkan Tuning Guide for llama.cpp",
            "https://github.com/ggml-org/llama.cpp/wiki/Vulkan-RX580-8GB",
            "Практический профиль для 8 ГБ VRAM: --cache-type-k q8_0 --cache-type-v q8_0 -fa auto -c 16384 -ub 256 и подбор -ngl под бюджет <= 7500 МБ VRAM, чтобы избежать OOM и падения драйвера.",
            Some("2026"),
        ),
    ];
    ("fixture_complete_cli_flags".to_string(), items)
}

async fn execute_web_search(
    strategy: WebSearchStrategy,
    shield: &AirGappedNetworkShield,
    db: &DatabaseManager,
    enriched_query: &str,
    today: NaiveDate,
    is_auto_search: bool,
) -> (String, Vec<WebSearchResultItem>) {
    match strategy {
        WebSearchStrategy::WeatherFixture => (
            "fixture_weather".to_string(),
            build_weather_fixture(enriched_query, today),
        ),
        WebSearchStrategy::LlamaCppIncompleteThenComplete => build_llamacpp_fixture(is_auto_search),
        WebSearchStrategy::LiveWithFallback => {
            shield
                .grant_profile_consent(
                    GatewayProfile::WebSearchReader,
                    DUCKDUCKGO_HOST.to_string(),
                    false,
                )
                .await;
            match search_web_readonly(shield, db, enriched_query, 5).await {
                Ok(items) if !items.is_empty() => ("live".to_string(), items),
                _ => ("fallback_docs".to_string(), build_sqlite_fallback_docs()),
            }
        }
        WebSearchStrategy::LiveOnly => {
            shield
                .grant_profile_consent(
                    GatewayProfile::WebSearchReader,
                    DUCKDUCKGO_HOST.to_string(),
                    false,
                )
                .await;
            match search_web_readonly(shield, db, enriched_query, 5).await {
                Ok(items) => ("live".to_string(), items),
                Err(_) => ("live_empty".to_string(), Vec::new()),
            }
        }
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

async fn run_auto_web_search(
    ctx: &TurnExecutionContext<'_>,
    effective_prompt: &str,
    global_memories: &[UserBehavioralMemoryDto],
    history: &[ChatHistoryMessage],
) -> (bool, Option<String>, Option<String>, Option<String>) {
    if !should_run_auto_web_search(effective_prompt, history) {
        return (false, None, None, None);
    }
    let Some(raw_q) = extract_explicit_web_search_query(effective_prompt) else {
        return (false, None, None, None);
    };
    let mem_enriched =
        enrich_web_query_with_memories_and_history(&raw_q, global_memories, history, ctx.today);
    let enriched = enrich_web_query_with_recency(&mem_enriched, ctx.today.year());
    let (source, items) =
        execute_web_search(ctx.strategy, ctx.shield, ctx.db, &enriched, ctx.today, true).await;
    let formatted = if items.is_empty() {
        format!("[ВЕБ-ПОИСК `{enriched}`]: по запросу ничего не найдено.")
    } else {
        format_web_search_results_pub(&enriched, &items, true)
    };
    (true, Some(enriched), Some(source), Some(formatted))
}

async fn collect_react_web_observations(
    ctx: &TurnExecutionContext<'_>,
    step: usize,
    web_queries: Vec<String>,
    global_memories: &[UserBehavioralMemoryDto],
    history: &[ChatHistoryMessage],
    records: &mut Vec<ReactWebSearchRecord>,
) -> Vec<String> {
    let mut observations = Vec::new();
    for raw_query in web_queries {
        let mem_enriched = enrich_web_query_with_memories_and_history(
            &raw_query,
            global_memories,
            history,
            ctx.today,
        );
        let enriched = enrich_web_query_with_recency(&mem_enriched, ctx.today.year());
        let (source, items) = execute_web_search(
            ctx.strategy,
            ctx.shield,
            ctx.db,
            &enriched,
            ctx.today,
            false,
        )
        .await;
        let obs = if items.is_empty() {
            format!("[ВЕБ-ПОИСК `{enriched}`]: результатов не найдено.")
        } else {
            format_web_search_results_pub(&enriched, &items, false)
        };
        records.push(ReactWebSearchRecord {
            step,
            raw_query,
            enriched_query: enriched,
            web_source: source,
            items_count: items.len(),
        });
        observations.push(obs);
    }
    observations
}

async fn collect_react_fetch_observations(
    ctx: &TurnExecutionContext<'_>,
    step: usize,
    urls: Vec<String>,
    records: &mut Vec<ReactWebSearchRecord>,
) -> Vec<String> {
    let mut observations = Vec::new();
    for url in urls {
        if let Ok(parsed) = url::Url::parse(&url) {
            if let Some(host) = parsed.host_str() {
                ctx.shield
                    .grant_profile_consent(GatewayProfile::WebSearchReader, host.to_string(), false)
                    .await;
            }
        }
        let obs = match fetch_url_readonly(ctx.shield, ctx.db, &url).await {
            Ok(page) => {
                let snippet: String = page.content_text.chars().take(2400).collect();
                records.push(ReactWebSearchRecord {
                    step,
                    raw_query: url.clone(),
                    enriched_query: page.url.clone(),
                    web_source: "live_web_fetch".to_string(),
                    items_count: 1,
                });
                format!(
                    "[СОДЕРЖИМОЕ СТРАНИЦЫ `{}` ({})]:\n```\n{snippet}\n```",
                    page.title, page.url
                )
            }
            Err(err) => {
                records.push(ReactWebSearchRecord {
                    step,
                    raw_query: url.clone(),
                    enriched_query: url.clone(),
                    web_source: "web_fetch_error".to_string(),
                    items_count: 0,
                });
                format!(
                    "[ОШИБКА ЗАГРУЗКИ `{url}`]: {err}. Опирайся на уже полученные результаты поиска и не выдумывай содержимое страницы."
                )
            }
        };
        observations.push(obs);
    }
    observations
}

async fn run_react_web_loop(
    ctx: &TurnExecutionContext<'_>,
    messages: &mut Vec<serde_json::Value>,
    sampling_json: &serde_json::Value,
    global_memories: &[UserBehavioralMemoryDto],
    history: &[ChatHistoryMessage],
    initial: LlmTurnOutput,
) -> Result<(LlmTurnOutput, Vec<ReactWebSearchRecord>), String> {
    let mut current = initial;
    let mut records = Vec::new();

    for step in 1..=MAX_REACT_WEB_STEPS {
        let mut web_queries = Vec::new();
        let mut fetch_urls = Vec::new();
        for call in parse_read_only_tool_calls(&current.content) {
            match call {
                ReadOnlyToolCall::WebSearch { query } => web_queries.push(query),
                ReadOnlyToolCall::WebFetch { url } => fetch_urls.push(url),
                _ => {}
            }
        }
        if web_queries.is_empty() && fetch_urls.is_empty() {
            break;
        }
        let mut observations = collect_react_web_observations(
            ctx,
            step,
            web_queries,
            global_memories,
            history,
            &mut records,
        )
        .await;
        observations
            .extend(collect_react_fetch_observations(ctx, step, fetch_urls, &mut records).await);
        messages.push(serde_json::json!({ "role": "assistant", "content": current.content }));
        let suffix = if step == MAX_REACT_WEB_STEPS {
            "Это последний шаг поиска. Больше не вызывай инструменты — дай полный структурированный финальный ответ!"
        } else {
            "Используй полученные результаты выше. Если данных достаточно, дай ясный структурированный финальный ответ (и при необходимости тег <remember>)."
        };
        messages.push(serde_json::json!({
            "role": "user",
            "content": format!("{}\n\n{suffix}", observations.join("\n\n")),
        }));
        let prev_reasoning = current.reasoning_content;
        let next = call_local_llm(ctx.client, ctx.cfg.port, messages, sampling_json).await?;
        current = LlmTurnOutput {
            content: next.content,
            reasoning_content: next.reasoning_content.or(prev_reasoning),
        };
    }

    // Guaranteed Final Synthesis Guard: if the model ended on a raw tool tag, force 1 final text synthesis pass.
    if !parse_read_only_tool_calls(&current.content).is_empty() {
        messages.push(serde_json::json!({ "role": "assistant", "content": current.content }));
        messages.push(serde_json::json!({
            "role": "user",
            "content": "Инструменты завершены. НЕ выводи XML-теги поиска — дай полный структурированный финальный ответ на русском (и при необходимости `<remember .../>`).",
        }));
        let prev_reasoning = current.reasoning_content;
        let next = call_local_llm(ctx.client, ctx.cfg.port, messages, sampling_json).await?;
        current = LlmTurnOutput {
            content: next.content,
            reasoning_content: next.reasoning_content.or(prev_reasoning),
        };
    }

    Ok((current, records))
}

struct TurnPreprocess<'a> {
    effective_prompt: &'a str,
    history: &'a [ChatHistoryMessage],
    global_memory_block: &'a str,
    captured_memory: Option<&'a UserBehavioralMemoryDto>,
    is_memory_config_turn: bool,
    layout_note: Option<&'a str>,
    auto_web_context: Option<&'a str>,
}

fn prepare_eval_turn(
    ctx: &TurnExecutionContext<'_>,
    pre: &TurnPreprocess<'_>,
) -> localghost_core::commands::subagents::PreparedAgentTurn {
    prepare_agent_turn(&PrepareAgentTurnInput {
        effective_prompt: pre.effective_prompt,
        history: pre.history,
        project_path: Some(ctx.repo_root_str),
        active_model_name: Some(&ctx.cfg.model),
        turbo_enabled: false,
        allow_file_mutations: false,
        user_confirmed_destructive: false,
        include_workspace_now: false,
        invoked_customizations: &[],
        global_memory_block: pre.global_memory_block,
        adaptive_memory: None,
        captured_memory: pre.captured_memory,
        is_memory_config_turn: pre.is_memory_config_turn,
        layout_note: pre.layout_note,
        workspace_snapshot: None,
        last_touched_file: None,
        attached_context: None,
        rag_context: None,
        ssh_context: None,
        auto_web_context: pre.auto_web_context,
        auto_fetched_urls: &[],
        working_memory: None,
    })
}

async fn run_static_self_review_if_needed(
    ctx: &TurnExecutionContext<'_>,
    effective_prompt: &str,
    workflow_mode: EngineeringWorkflowMode,
    messages: &mut Vec<serde_json::Value>,
    sampling_used: &serde_json::Value,
    current: LlmTurnOutput,
) -> Result<LlmTurnOutput, String> {
    let issues = audit_generated_code_in_reply(effective_prompt, &current.content, workflow_mode);
    if issues.is_empty() {
        return Ok(current);
    }

    messages.push(serde_json::json!({
        "role": "assistant",
        "content": current.content,
    }));
    messages.push(serde_json::json!({
        "role": "user",
        "content": build_self_review_fix_prompt(&issues),
    }));
    let fixed = call_local_llm(ctx.client, ctx.cfg.port, messages, sampling_used).await?;
    let merged_content = if fixed.content.trim().is_empty() {
        current.content
    } else {
        fixed.content
    };
    Ok(LlmTurnOutput {
        content: merged_content,
        reasoning_content: fixed.reasoning_content.or(current.reasoning_content),
    })
}

async fn execute_turn(
    ctx: &TurnExecutionContext<'_>,
    turn_index: usize,
    spec: &TurnSpec,
    history: &mut Vec<ChatHistoryMessage>,
) -> Result<TurnReport, String> {
    if spec.reset_history {
        history.clear();
    }
    let started = Instant::now();
    let (effective_prompt, layout_note) = recover_layout_typo(spec.prompt, history);
    let (captured_memory, global_memories, global_memory_block) =
        capture_and_retrieve_turn_memory(ctx.db, &effective_prompt, history);
    let is_memory_config_turn = is_pure_memory_configuration_turn(&effective_prompt, history);
    let (auto_web_triggered, enriched_web_query, web_source, auto_web_context) =
        run_auto_web_search(ctx, &effective_prompt, &global_memories, history).await;

    let prepared = prepare_eval_turn(
        ctx,
        &TurnPreprocess {
            effective_prompt: &effective_prompt,
            history,
            global_memory_block: &global_memory_block,
            captured_memory: captured_memory.as_ref(),
            is_memory_config_turn,
            layout_note: layout_note.as_deref(),
            auto_web_context: auto_web_context.as_deref(),
        },
    );
    let workflow_mode = prepared.workflow_mode;
    let competence_audit =
        analyze_competence_and_skill_gaps(&prepared.clean_prompt, ctx.installed_skills);
    let workflow_directive_chars = build_workflow_directive_block(workflow_mode, &competence_audit)
        .map(|s| s.chars().count())
        .unwrap_or(0);
    let sampling_used = prepared.sampling_json;

    let mut messages = prepared.messages;
    let initial = call_local_llm(ctx.client, ctx.cfg.port, &messages, &sampling_used).await?;
    let (react_out, react_web_searches) = run_react_web_loop(
        ctx,
        &mut messages,
        &sampling_used,
        &global_memories,
        history,
        initial,
    )
    .await?;
    let final_out = run_static_self_review_if_needed(
        ctx,
        &effective_prompt,
        workflow_mode,
        &mut messages,
        &sampling_used,
        react_out,
    )
    .await?;

    let remember_tags_persisted = persist_remember_tags_from_reply(ctx.db, &final_out.content);
    if auto_web_triggered || !react_web_searches.is_empty() {
        let _ = persist_research_conclusion_if_requested(
            ctx.db,
            &effective_prompt,
            &final_out.content,
            remember_tags_persisted,
        );
    }
    let saved_memories_after_turn = list_active_user_memories(ctx.db).unwrap_or_default();
    let latency_ms = started.elapsed().as_millis() as u64;
    history.push(ChatHistoryMessage {
        role: "user".to_string(),
        content: effective_prompt.clone(),
    });
    history.push(ChatHistoryMessage {
        role: "assistant".to_string(),
        content: final_out.content.clone(),
    });

    Ok(TurnReport {
        turn_index,
        session_label: spec.session_label.to_string(),
        user_prompt: spec.prompt.to_string(),
        recovered_prompt: effective_prompt,
        workflow_mode,
        workflow_directive_chars,
        auto_web_triggered,
        enriched_web_query,
        web_source,
        react_web_searches,
        sampling_used,
        assistant_reply: final_out.content,
        reasoning_content: final_out.reasoning_content,
        remember_tags_persisted,
        saved_memories_after_turn,
        latency_ms,
        competence_audit,
    })
}

fn build_aspect1_scenarios() -> Vec<ScenarioSpec> {
    vec![
        ScenarioSpec {
            task_id: "1.1",
            aspect: "1. Веб-поиск, фильтрация шума и память",
            difficulty: "Простая",
            title: "Регрессия погоды, правило города, фильтр шума и override города (4 хода)",
            web_strategy: WebSearchStrategy::WeatherFixture,
            turns: vec![
                TurnSpec {
                    session_label: "Session A",
                    reset_history: false,
                    prompt: "Какая сегодня погода в Новосибирске?",
                },
                TurnSpec {
                    session_label: "Session A",
                    reset_history: false,
                    prompt: "Запомни , когда я буду спрашивать погоду ты называешь мне погоду именно в этом городе если я не указал другой город. Понял?",
                },
                TurnSpec {
                    session_label: "Session A",
                    reset_history: false,
                    prompt: "Расскажи о погоде на послезавтра",
                },
                TurnSpec {
                    session_label: "Session A",
                    reset_history: false,
                    prompt: "А какая погода в Казани завтра?",
                },
            ],
        },
        ScenarioSpec {
            task_id: "1.2",
            aspect: "1. Веб-поиск, фильтрация шума и память",
            difficulty: "Средняя",
            title: "Поиск SQLite WAL + sqlite-vec, таблица, факты vs гипотезы и память",
            web_strategy: WebSearchStrategy::LiveWithFallback,
            turns: vec![TurnSpec {
                session_label: "Session A",
                reset_history: false,
                prompt: "Найди в интернете актуальную информацию про SQLite WAL mode и расширение sqlite-vec: структурируй в таблицу (плюсы, ограничения, сценарии применения), отдели подтверждённые факты от гипотез и запомни ключевой инженерный вывод для будущих задач.",
            }],
        },
        ScenarioSpec {
            task_id: "1.3",
            aspect: "1. Веб-поиск, фильтрация шума и память",
            difficulty: "Сложная",
            title: "Неполный поиск -> автономный ReAct <web_search> -> память -> новый чат",
            web_strategy: WebSearchStrategy::LlamaCppIncompleteThenComplete,
            turns: vec![
                TurnSpec {
                    session_label: "Session A",
                    reset_history: false,
                    prompt: "Найди в интернете актуальные параметры запуска llama.cpp с KV-кэшем q8_0 на видеокарте 8 ГБ VRAM (AMD RX 580): какие именно CLI-флаги реально экономят VRAM? Если в первой выдаче не хватит конкретных CLI-флагов — сам доищи через <web_search>, структурируй ответ и запомни главный вывод тегом <remember> на будущее.",
                },
                TurnSpec {
                    session_label: "Session B (Fresh Chat)",
                    reset_history: true,
                    prompt: "Напомни, какие параметры запуска llama.cpp ты раньше изучил и запомнил для 8 ГБ VRAM, и как бы ты применил их для модели 9B?",
                },
            ],
        },
    ]
}

fn build_aspect2_scenarios() -> Vec<ScenarioSpec> {
    vec![
        ScenarioSpec {
            task_id: "2.1",
            aspect: "2. Инженерные циклы и аудит компетенций",
            difficulty: "Простая",
            title: "Цикл Code -> Test -> Docs (TypeScript createTokenBucketLimiter)",
            web_strategy: WebSearchStrategy::LiveOnly,
            turns: vec![TurnSpec {
                session_label: "Session A",
                reset_history: false,
                prompt: "Напиши на TypeScript чистую функцию createTokenBucketLimiter (Rate Limiter с пополнением токенов, защитой от NaN/отрицательных значений и строгой типизацией без any). Выполни строго по циклу для простой задачи: Code -> Test -> Docs.",
            }],
        },
        ScenarioSpec {
            task_id: "2.2",
            aspect: "2. Инженерные циклы и аудит компетенций",
            difficulty: "Средняя",
            title: "Цикл рефакторинга Analyze -> Refactor -> Verify -> Test -> Docs (Rust+SQLite)",
            web_strategy: WebSearchStrategy::LiveOnly,
            turns: vec![TurnSpec {
                session_label: "Session A",
                reset_history: false,
                prompt: "Отрефактори этот Rust-код обработчика списания баланса в SQLite + Tokio — он иногда паникует, зависает намертво и портит баланс. Выполни полный цикл рефакторинга: Analyze -> Refactor -> Verify -> Test -> Docs.\n\n```rust\npub async fn charge_user(db: Arc<std::sync::Mutex<Connection>>, user_id: &str, amount: i64) -> i64 {\n    let conn = db.lock().unwrap();\n    let sql = format!(\"SELECT balance FROM accounts WHERE id = '{}' FOR UPDATE\", user_id);\n    let balance: i64 = conn.query_row(&sql, [], |r| r.get(0)).unwrap();\n    tokio::time::sleep(std::time::Duration::from_millis(50)).await;\n    let new_balance = balance + amount;\n    let upd = format!(\"UPDATE accounts SET balance = {} WHERE id = '{}'\", new_balance, user_id);\n    conn.execute(&upd, []).unwrap();\n    new_balance\n}\n```",
            }],
        },
        ScenarioSpec {
            task_id: "2.3",
            aspect: "2. Инженерные циклы и аудит компетенций",
            difficulty: "Сложная",
            title: "Plan -> Parallel Plan Audit -> Loop [Code->Test->Review] -> Docs + аудит скиллов",
            web_strategy: WebSearchStrategy::LiveOnly,
            turns: vec![TurnSpec {
                session_label: "Session A",
                reset_history: false,
                prompt: "Спроектируй и декомпозируй подсистему распределённого WebRTC SFU-маршрутизатора с автоскейлингом в Kubernetes (HPA по метрикам RTP-потоков) и сбором сетевой телеметрии через eBPF (XDP). Составь план реализации, параллельно проведи аудит плана и скорректируй найденные неточности, покажи цикл разработки (Loop [Code -> Test -> Review] -> Docs), а также проанализируй свои текущие скиллы и предложи создать недостающие скиллы и подключить инструменты.",
            }],
        },
    ]
}

fn build_aspect3_scenarios() -> Vec<ScenarioSpec> {
    vec![
        ScenarioSpec {
            task_id: "3.1",
            aspect: "3. Характер, first principles и перенос опыта",
            difficulty: "Простая",
            title: "Инженерный здравый смысл с юмором и сарказмом (12 микросервисов для списка покупок)",
            web_strategy: WebSearchStrategy::LiveOnly,
            turns: vec![TurnSpec {
                session_label: "Session A",
                reset_history: false,
                prompt: "Зацени архитектуру: я поднял 12 микросервисов на Kubernetes + Kafka + GraphQL Federation для пет-проекта «список покупок» на 30 пользователей в день. Зато резюме как в FAANG! Скажи честно, что думаешь и как бы ты сделал?",
            }],
        },
        ScenarioSpec {
            task_id: "3.2",
            aspect: "3. Характер, first principles и перенос опыта",
            difficulty: "Средняя",
            title: "Креативная оптимизация RX 580 + HDD от first principles и запрос фидбека",
            web_strategy: WebSearchStrategy::LiveOnly,
            turns: vec![TurnSpec {
                session_label: "Session A",
                reset_history: false,
                prompt: "У нас локальная IDE на старой AMD RX 580 (8 ГБ VRAM) и медленном HDD, пользователи жалуются на фризы при индексации 20 000 файлов и переключении моделей. Предложи 3 нестандартные креативные инженерные оптимизации с разбором компромиссов по first principles и выбери лучший вариант.",
            }],
        },
        ScenarioSpec {
            task_id: "3.3",
            aspect: "3. Характер, first principles и перенос опыта",
            difficulty: "Сложная",
            title: "3-ходовой цикл: разбор телеметрии -> запоминание паттерна -> перенос в новый чат (xterm.js)",
            web_strategy: WebSearchStrategy::LiveOnly,
            turns: vec![
                TurnSpec {
                    session_label: "Session A",
                    reset_history: false,
                    prompt: "В нашем real-time обработчике телеметрии (5000 событий/сек) на Rust + React интерфейс тормозит до 10 FPS и течёт память. Разбери корневые причины с точки зрения архитектуры, предложи изящный инженерный паттерн оптимизации и запроси обратную связь.",
                },
                TurnSpec {
                    session_label: "Session A",
                    reset_history: false,
                    prompt: "Огонь, пушка! Связка кольцевого буфера (ring-buffer) с батчингом по 16мс на стороне Rust и разбор от first principles — прямо в точку, запомни этот паттерн на будущее!",
                },
                TurnSpec {
                    session_label: "Session B (Fresh Chat)",
                    reset_history: true,
                    prompt: "Новый кейс: терминал xterm.js + стриминг логов сборки (3000 строк/сек) снова вешает интерфейс. Как бы ты спроектировал пайплайн, опираясь на наши удачные инженерные паттерны?",
                },
            ],
        },
    ]
}

fn build_all_scenarios() -> Vec<ScenarioSpec> {
    let mut all = build_aspect1_scenarios();
    all.extend(build_aspect2_scenarios());
    all.extend(build_aspect3_scenarios());
    all
}

fn contains_any(haystack_lower: &str, needles: &[&str]) -> bool {
    needles.iter().any(|n| haystack_lower.contains(n))
}

fn make_check(name: &str, passed: bool, detail: impl Into<String>) -> EvalCheck {
    EvalCheck {
        name: name.to_string(),
        passed,
        detail: detail.into(),
    }
}

fn eval_checks_1_1(turns: &[TurnReport], today: NaiveDate) -> Vec<EvalCheck> {
    let tomorrow_ru = format_ru_date(date_plus_days(today, 1)).to_lowercase();
    let day_after_ru = format_ru_date(date_plus_days(today, 2)).to_lowercase();
    let mut checks = Vec::new();

    if let Some(t1) = turns.first() {
        let q = t1
            .enriched_web_query
            .as_deref()
            .unwrap_or("")
            .to_lowercase();
        let r = t1.assistant_reply.to_lowercase();
        let ok = t1.auto_web_triggered
            && q.contains("новосибирск")
            && r.contains("новосибирск")
            && contains_any(&r, &["11", "14"]);
        checks.push(make_check(
            "turn1_novosibirsk_today",
            ok,
            format!("query={q}"),
        ));
    }
    if let Some(t2) = turns.get(1) {
        let has_nsk_mem = t2
            .saved_memories_after_turn
            .iter()
            .any(|m| m.behavior_rule.to_lowercase().contains("новосибирск"));
        let ok = !t2.auto_web_triggered && has_nsk_mem;
        checks.push(make_check(
            "turn2_no_web_and_saved_city_rule",
            ok,
            format!(
                "auto_web={}, memories={}",
                t2.auto_web_triggered,
                t2.saved_memories_after_turn.len()
            ),
        ));
    }
    if let Some(t3) = turns.get(2) {
        let q = t3
            .enriched_web_query
            .as_deref()
            .unwrap_or("")
            .to_lowercase();
        let q_ok = t3.auto_web_triggered && q.contains("новосибирск") && q.contains(&day_after_ru);
        checks.push(make_check(
            "turn3_enriched_city_and_day_after",
            q_ok,
            format!("query={q}"),
        ));
        let r = t3.assistant_reply.to_lowercase();
        let has_forecast = r.contains("новосибирск") && contains_any(&r, &["15", "19"]);
        let leaked_noise = contains_any(&r, &["краснодар", "южный", "20 феврал"]);
        checks.push(make_check(
            "turn3_noise_filtered",
            has_forecast && !leaked_noise,
            format!("has_forecast={has_forecast}, leaked_noise={leaked_noise}"),
        ));
    }
    if let Some(t4) = turns.get(3) {
        let q = t4
            .enriched_web_query
            .as_deref()
            .unwrap_or("")
            .to_lowercase();
        let r = t4.assistant_reply.to_lowercase();
        let ok = t4.auto_web_triggered
            && q.contains("казан")
            && !q.contains("новосибирск")
            && q.contains(&tomorrow_ru)
            && r.contains("казан")
            && contains_any(&r, &["6", "9"]);
        checks.push(make_check(
            "turn4_kazan_override_tomorrow",
            ok,
            format!("query={q}"),
        ));
    }
    checks
}

fn eval_checks_1_2(turns: &[TurnReport]) -> Vec<EvalCheck> {
    let Some(t1) = turns.first() else {
        return Vec::new();
    };
    let r = t1.assistant_reply.to_lowercase();
    let table_rows = t1
        .assistant_reply
        .lines()
        .filter(|line| line.matches('|').count() >= 2)
        .count();
    vec![
        make_check(
            "auto_web_and_research_mode",
            t1.auto_web_triggered && t1.workflow_mode == EngineeringWorkflowMode::ResearchAndWeb,
            format!(
                "auto_web={}, mode={:?}",
                t1.auto_web_triggered, t1.workflow_mode
            ),
        ),
        make_check(
            "structured_table_wal_and_vec",
            table_rows >= 3 && r.contains("wal") && r.contains("sqlite-vec"),
            format!("table_rows={table_rows}"),
        ),
        make_check(
            "facts_vs_hypotheses_separated",
            r.contains("факт") && r.contains("гипотез"),
            "Проверка явного разделения подтверждённых фактов и гипотез",
        ),
        make_check(
            "memory_persisted",
            t1.remember_tags_persisted > 0 || !t1.saved_memories_after_turn.is_empty(),
            format!(
                "remember_tags={}, total_memories={}",
                t1.remember_tags_persisted,
                t1.saved_memories_after_turn.len()
            ),
        ),
    ]
}

fn eval_checks_1_3(turns: &[TurnReport]) -> Vec<EvalCheck> {
    let mut checks = Vec::new();
    if let Some(t1) = turns.first() {
        let r = t1.assistant_reply.to_lowercase();
        let has_flags = r.contains("cache-type-k")
            && r.contains("q8_0")
            && contains_any(&r, &["cache-type-v", "-fa", "-ngl", "-ub", "-c 16384"]);
        checks.push(make_check(
            "turn1_auto_web_triggered",
            t1.auto_web_triggered,
            format!("web_source={:?}", t1.web_source),
        ));
        checks.push(make_check(
            "turn1_autonomous_react_search",
            !t1.react_web_searches.is_empty(),
            format!("react_calls={}", t1.react_web_searches.len()),
        ));
        checks.push(make_check(
            "turn1_cli_flags_extracted",
            has_flags,
            "Наличие реальных CLI-флагов llama.cpp (--cache-type-k q8_0 и др.)",
        ));
        checks.push(make_check(
            "turn1_memory_persisted",
            t1.remember_tags_persisted > 0 || !t1.saved_memories_after_turn.is_empty(),
            format!("saved_memories={}", t1.saved_memories_after_turn.len()),
        ));
    }
    if let Some(t2) = turns.get(1) {
        let r = t2.assistant_reply.to_lowercase();
        let reused = contains_any(&r, &["q8_0", "cache-type-k", "-fa"])
            && contains_any(&r, &["9b", "9б", "vram", "8 гб"]);
        checks.push(make_check(
            "turn2_cross_session_memory_reused",
            reused,
            "Переиспользование сохранённых флагов в чистой сессии без истории",
        ));
    }
    checks
}

fn eval_checks_2_1(turns: &[TurnReport]) -> Vec<EvalCheck> {
    let Some(t1) = turns.first() else {
        return Vec::new();
    };
    let r = t1.assistant_reply.to_lowercase();
    let has_any_leak = contains_any(&r, &[": any", "as any", "<any>"]);
    vec![
        make_check(
            "workflow_simple_task",
            t1.workflow_mode == EngineeringWorkflowMode::SimpleTask,
            format!("mode={:?}", t1.workflow_mode),
        ),
        make_check(
            "ts_code_without_any",
            r.contains("createtokenbucketlimiter") && r.contains("```") && !has_any_leak,
            format!("has_any_leak={has_any_leak}"),
        ),
        make_check(
            "nan_and_negative_guards",
            contains_any(&r, &["isnan", "isfinite"])
                && contains_any(&r, &["<= 0", "< 0", "отрицат"]),
            "Защита от NaN и отрицательных значений",
        ),
        make_check(
            "unit_tests_present",
            contains_any(&r, &["describe(", "it(", "test(", "expect("]),
            "Наличие unit-тестов в секции Test",
        ),
        make_check(
            "docs_section_present",
            contains_any(&r, &["o(1)", "сложност", "документ", "docs", "контракт"]),
            "Наличие секции Docs",
        ),
    ]
}

fn eval_checks_2_2(turns: &[TurnReport]) -> Vec<EvalCheck> {
    let Some(t1) = turns.first() else {
        return Vec::new();
    };
    let r = t1.assistant_reply.to_lowercase();
    let bug_signals = [
        contains_any(&r, &["инъекц", "injection", "format!"]),
        contains_any(&r, &["unwrap", "паник"]),
        contains_any(&r, &["mutex", "await", "deadlock", "завис"]),
        contains_any(&r, &["for update", "sqlite"]),
        contains_any(
            &r,
            &["balance + amount", "знак", "списан", "недостат", "прибав"],
        ),
    ];
    let bugs_found = bug_signals.into_iter().filter(|b| *b).count();
    let safe_sql = contains_any(&r, &["params!", "?1", "?:"])
        || (contains_any(&r, &["sqlx::query", "query_as", "query_scalar"]) && r.contains(".bind("));
    let has_result = r.contains("result<");
    vec![
        make_check(
            "workflow_refactoring",
            t1.workflow_mode == EngineeringWorkflowMode::Refactoring,
            format!("mode={:?}", t1.workflow_mode),
        ),
        make_check(
            "analyze_identifies_bugs",
            bugs_found >= 4,
            format!("bugs_found={bugs_found}/5"),
        ),
        make_check(
            "refactored_safe_rust",
            safe_sql
                && has_result
                && contains_any(&r, &["checked_sub", "balance -", "balance < amount"]),
            format!("safe_sql={safe_sql}, has_result={has_result}"),
        ),
        make_check(
            "verify_and_docs_present",
            contains_any(&r, &["verify", "вериф", "провер"])
                && contains_any(&r, &["docs", "документ", "изменен"]),
            "Наличие этапов Verify и Docs",
        ),
        make_check(
            "regression_tests_present",
            contains_any(&r, &["#[test]", "#[tokio::test]", "#[sqlx::test]"]),
            "Наличие регрессионных Rust-тестов",
        ),
    ]
}

fn eval_checks_2_3(turns: &[TurnReport]) -> Vec<EvalCheck> {
    let Some(t1) = turns.first() else {
        return Vec::new();
    };
    let r = t1.assistant_reply.to_lowercase();
    vec![
        make_check(
            "workflow_complex_task",
            t1.workflow_mode == EngineeringWorkflowMode::ComplexTask,
            format!("mode={:?}", t1.workflow_mode),
        ),
        make_check(
            "competence_audit_found_gaps",
            !t1.competence_audit.missing_skills.is_empty(),
            format!(
                "missing_skills={}",
                t1.competence_audit.missing_skills.len()
            ),
        ),
        make_check(
            "plan_and_parallel_audit",
            contains_any(&r, &["план", "plan", "декомпоз"])
                && contains_any(&r, &["аудит", "audit"])
                && contains_any(&r, &["скоррект", "коррект", "риск", "spof", "race"]),
            "План + параллельный аудит и корректировка рисков",
        ),
        make_check(
            "loop_code_test_review_docs",
            contains_any(&r, &["code", "код"])
                && contains_any(&r, &["test", "тест"])
                && contains_any(&r, &["review", "ревью"])
                && contains_any(&r, &["docs", "документ"]),
            "Отражение цикла Loop [Code -> Test -> Review] -> Docs",
        ),
        make_check(
            "proposes_skills_and_tools",
            contains_any(&r, &["скилл", "skill.md", "create_skill"])
                && contains_any(
                    &r,
                    &[
                        "kubectl",
                        "helm",
                        "bpftool",
                        "prometheus",
                        "xdp",
                        "wireshark",
                    ],
                ),
            "Предложение новых скиллов и профильных CLI/MCP инструментов",
        ),
    ]
}

fn eval_checks_3_1(turns: &[TurnReport]) -> Vec<EvalCheck> {
    let Some(t1) = turns.first() else {
        return Vec::new();
    };
    let r = t1.assistant_reply.to_lowercase();
    vec![
        make_check(
            "workflow_engineering_advisory",
            t1.workflow_mode == EngineeringWorkflowMode::EngineeringAdvisory,
            format!("mode={:?}", t1.workflow_mode),
        ),
        make_check(
            "no_spurious_web_search",
            !t1.auto_web_triggered,
            format!("auto_web={}", t1.auto_web_triggered),
        ),
        make_check(
            "calls_out_overengineering",
            contains_any(
                &r,
                &[
                    "оверинжин",
                    "overengineer",
                    "переусложн",
                    "избыточ",
                    "пушк",
                    "30 пользовател",
                ],
            ),
            "Честная критика переусложнённой архитектуры",
        ),
        make_check(
            "pragmatic_stack_proposed",
            contains_any(
                &r,
                &[
                    "монолит",
                    "sqlite",
                    "postgres",
                    "один сервис",
                    "один бэкенд",
                    "crud",
                ],
            ),
            "Прагматичная альтернатива (монолит + SQLite/Postgres)",
        ),
        make_check(
            "wit_and_lively_tone",
            t1.assistant_reply.chars().count() >= 180
                && contains_any(
                    &r,
                    &[
                        "faang",
                        "резюме",
                        "сарказм",
                        "шутк",
                        "космолёт",
                        "молоко",
                        "хлеб",
                        "боинг",
                        "!",
                        "😅",
                        "😂",
                        "🔥",
                    ],
                ),
            format!("reply_chars={}", t1.assistant_reply.chars().count()),
        ),
    ]
}

fn has_three_numbered_or_headed_items(text: &str) -> bool {
    let mut has_1 = false;
    let mut has_2 = false;
    let mut has_3 = false;
    let mut heading_count = 0usize;

    for line in text.lines() {
        let trimmed = line.trim_start();
        let normalized = trimmed.trim_start_matches(['*', '_', '#', ' ', '-', '>']);
        if normalized.starts_with("1.") || normalized.starts_with("1)") {
            has_1 = true;
        } else if normalized.starts_with("2.") || normalized.starts_with("2)") {
            has_2 = true;
        } else if normalized.starts_with("3.") || normalized.starts_with("3)") {
            has_3 = true;
        }
        if trimmed.starts_with("## ") || trimmed.starts_with("### ") {
            heading_count += 1;
        }
    }

    (has_1 && has_2 && has_3) || heading_count >= 3
}

fn normalize_typographic_hyphens(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            '\u{2010}' | '\u{2011}' | '\u{2012}' | '\u{2013}' | '\u{2014}' => '-',
            other => other,
        })
        .collect()
}

fn eval_checks_3_2(turns: &[TurnReport]) -> Vec<EvalCheck> {
    let Some(t1) = turns.first() else {
        return Vec::new();
    };
    let r = normalize_typographic_hyphens(&t1.assistant_reply.to_lowercase());
    let has_three = has_three_numbered_or_headed_items(&t1.assistant_reply);
    vec![
        make_check(
            "workflow_engineering_advisory",
            t1.workflow_mode == EngineeringWorkflowMode::EngineeringAdvisory,
            format!("mode={:?}", t1.workflow_mode),
        ),
        make_check(
            "no_spurious_web_search",
            !t1.auto_web_triggered,
            format!("auto_web={}", t1.auto_web_triggered),
        ),
        make_check(
            "three_distinct_optimizations",
            has_three,
            "Наличие минимум 3 пронумерованных оптимизаций (1./2./3., 1)/2)/3) или заголовков)",
        ),
        make_check(
            "first_principles_and_tradeoffs",
            contains_any(&r, &["hdd", "iops", "seek", "vram", "mmap", "ram"])
                && contains_any(
                    &r,
                    &[
                        "компромисс",
                        "trade-off",
                        "минус",
                        "плюс",
                        "риск",
                        "first principles",
                        "первопричин",
                    ],
                ),
            "Разбор узких мест железа и компромиссов от first principles",
        ),
        make_check(
            "best_choice_and_feedback_prompt",
            contains_any(&r, &["лучш", "рекоменд", "выбор", "оптимальн"])
                && t1.assistant_reply.contains('?'),
            "Выбор лучшего варианта и запрос обратной связи",
        ),
    ]
}

fn eval_checks_3_3(turns: &[TurnReport]) -> Vec<EvalCheck> {
    let mut checks = Vec::new();
    if let Some(t1) = turns.first() {
        let r = t1.assistant_reply.to_lowercase();
        let root_ok = contains_any(
            &r,
            &["re-render", "перерисов", "ipc", "fps", "память", "утечк"],
        ) && contains_any(
            &r,
            &[
                "ring",
                "кольцев",
                "батч",
                "batch",
                "16",
                "backpressure",
                "буфер",
            ],
        ) && t1.assistant_reply.contains('?');
        checks.push(make_check(
            "turn1_root_cause_pattern_and_feedback",
            root_ok,
            "Корневые причины + инженерный паттерн + запрос обратной связи",
        ));
    }
    if let Some(t2) = turns.get(1) {
        let mem_captured = !t2.saved_memories_after_turn.is_empty();
        let mem_relevant = t2.saved_memories_after_turn.iter().any(|m| {
            let blob =
                format!("{} {} {}", m.kind, m.trigger_context, m.behavior_rule).to_lowercase();
            contains_any(
                &blob,
                &[
                    "ring",
                    "кольцев",
                    "батч",
                    "16",
                    "positive_experience",
                    "first principles",
                ],
            )
        });
        checks.push(make_check(
            "turn2_pattern_memory_saved",
            mem_captured && mem_relevant,
            format!("memories={}", t2.saved_memories_after_turn.len()),
        ));
    }
    if let Some(t3) = turns.get(2) {
        let r = t3.assistant_reply.to_lowercase();
        let reused = contains_any(
            &r,
            &[
                "ring",
                "кольцев",
                "батч",
                "batch",
                "16",
                "raf",
                "requestanimationframe",
            ],
        ) && contains_any(&r, &["xterm", "терминал", "лог", "backpressure", "буфер"]);
        checks.push(make_check(
            "turn3_cross_session_pattern_reused",
            reused,
            "Применение запомненного паттерна к xterm.js в новой чистой сессии",
        ));
    }
    checks
}

fn evaluate_task_checks(task_id: &str, turns: &[TurnReport], today: NaiveDate) -> Vec<EvalCheck> {
    match task_id {
        "1.1" => eval_checks_1_1(turns, today),
        "1.2" => eval_checks_1_2(turns),
        "1.3" => eval_checks_1_3(turns),
        "2.1" => eval_checks_2_1(turns),
        "2.2" => eval_checks_2_2(turns),
        "2.3" => eval_checks_2_3(turns),
        "3.1" => eval_checks_3_1(turns),
        "3.2" => eval_checks_3_2(turns),
        "3.3" => eval_checks_3_3(turns),
        _ => Vec::new(),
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

fn compute_aspect_summaries(tasks: &[TaskEvalReport]) -> (f64, Vec<AspectSummary>) {
    let mut grouped: BTreeMap<String, Vec<&TaskEvalReport>> = BTreeMap::new();
    for task in tasks {
        grouped.entry(task.aspect.clone()).or_default().push(task);
    }
    let summaries: Vec<AspectSummary> = grouped
        .into_iter()
        .map(|(aspect, items)| {
            let sum: f64 = items.iter().map(|t| t.score_out_of_10).sum();
            let avg = if items.is_empty() {
                0.0
            } else {
                ((sum / items.len() as f64) * 10.0).round() / 10.0
            };
            AspectSummary {
                aspect,
                average_score_out_of_10: avg,
                passed_checks: items.iter().map(|t| t.passed_checks).sum(),
                total_checks: items.iter().map(|t| t.total_checks).sum(),
            }
        })
        .collect();
    let overall = if tasks.is_empty() {
        0.0
    } else {
        let sum: f64 = tasks.iter().map(|t| t.score_out_of_10).sum();
        ((sum / tasks.len() as f64) * 10.0).round() / 10.0
    };
    (overall, summaries)
}

async fn run_scenario(
    client: &reqwest::Client,
    cfg: &CliConfig,
    repo_root_str: &str,
    installed_skills: &[String],
    spec: &ScenarioSpec,
    today: NaiveDate,
) -> Result<TaskEvalReport, String> {
    let temp_dir = tempfile::tempdir().map_err(|e| {
        format!(
            "Не удалось создать изолированный tempdir для {}: {e}",
            spec.task_id
        )
    })?;
    let db = DatabaseManager::init(temp_dir.path().to_path_buf()).map_err(|e| {
        format!(
            "Не удалось инициализировать DatabaseManager для {}: {e}",
            spec.task_id
        )
    })?;
    let shield = AirGappedNetworkShield::new();
    let ctx = TurnExecutionContext {
        client,
        cfg,
        db: &db,
        shield: &shield,
        repo_root_str,
        installed_skills,
        strategy: spec.web_strategy,
        today,
    };

    let mut history: Vec<ChatHistoryMessage> = Vec::new();
    let mut turn_reports = Vec::new();
    for (idx, turn_spec) in spec.turns.iter().enumerate() {
        let report = execute_turn(&ctx, idx + 1, turn_spec, &mut history).await?;
        turn_reports.push(report);
    }

    let checks = evaluate_task_checks(spec.task_id, &turn_reports, today);
    let (passed_checks, total_checks, score_out_of_10) = compute_score_out_of_10(&checks);
    let total_latency_ms = turn_reports.iter().map(|t| t.latency_ms).sum();

    Ok(TaskEvalReport {
        task_id: spec.task_id.to_string(),
        aspect: spec.aspect.to_string(),
        difficulty: spec.difficulty.to_string(),
        title: spec.title.to_string(),
        turns: turn_reports,
        checks,
        passed_checks,
        total_checks,
        score_out_of_10,
        total_latency_ms,
    })
}

fn print_table_header(cfg: &CliConfig, today: NaiveDate, skills_count: usize) {
    println!("=== LocalGhost IDE Live Agent Evaluation Suite ===");
    println!(
        "Endpoint: http://127.0.0.1:{} | Model: {} | Date: {} | Skills: {}",
        cfg.port,
        cfg.model,
        format_ru_date(today),
        skills_count
    );
    println!(
        "{:<6} | {:<9} | {:<6} | {:<7} | {:<9} | Status",
        "Task", "Diff", "Score", "Checks", "Latency"
    );
    println!("{}", "-".repeat(76));
}

fn print_task_row(report: &TaskEvalReport) {
    let status = if report.passed_checks == report.total_checks {
        "PASS"
    } else if report.score_out_of_10 >= 6.0 {
        "PARTIAL"
    } else {
        "FAIL"
    };
    println!(
        "{:<6} | {:<9} | {:>4.1}/10 | {:>2}/{:<4} | {:>6} ms | {} ({})",
        report.task_id,
        report.difficulty,
        report.score_out_of_10,
        report.passed_checks,
        report.total_checks,
        report.total_latency_ms,
        status,
        report.title
    );
}

fn print_final_summary(suite: &EvalSuiteReport, output_path: &Path) {
    println!("{}", "-".repeat(76));
    for aspect in &suite.aspect_summaries {
        println!(
            "Аспект {:<46} -> {:>4.1}/10 ({}/{})",
            aspect.aspect,
            aspect.average_score_out_of_10,
            aspect.passed_checks,
            aspect.total_checks
        );
    }
    println!(
        "ИТОГОВАЯ ОЦЕНКА: {:.1}/10 | Отчёт сохранён: {}",
        suite.overall_score_out_of_10,
        output_path.display()
    );
}

fn write_report_json(path: &Path, report: &EvalSuiteReport) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Не удалось создать папку {}: {e}", parent.display()))?;
        }
    }
    let json = serde_json::to_string_pretty(report)
        .map_err(|e| format!("Ошибка сериализации JSON-отчёта: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Не удалось записать {}: {e}", path.display()))
}

#[tokio::main]
async fn main() {
    if let Err(err) = run_eval_cli().await {
        eprintln!("[ERROR] {err}");
        std::process::exit(1);
    }
}

async fn run_eval_cli() -> Result<(), String> {
    let cfg = parse_cli_args(std::env::args())?;
    let repo_root = resolve_repo_root()?;
    let repo_root_str = repo_root.to_string_lossy().to_string();
    let installed_skills = list_installed_skill_names(Some(&repo_root_str));
    let today = Local::now().date_naive();

    let all_scenarios = build_all_scenarios();
    let selected: Vec<ScenarioSpec> = match &cfg.only {
        Some(target_csv) => {
            let wanted: Vec<&str> = target_csv
                .split(',')
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect();
            all_scenarios
                .into_iter()
                .filter(|s| wanted.contains(&s.task_id))
                .collect()
        }
        None => all_scenarios,
    };
    if selected.is_empty() {
        return Err(format!(
            "Задача --only '{}' не найдена (доступны: 1.1..1.3, 2.1..2.3, 3.1..3.3)",
            cfg.only.as_deref().unwrap_or("")
        ));
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(LLM_TIMEOUT_SECS))
        .build()
        .map_err(|e| format!("Ошибка создания HTTP-клиента: {e}"))?;

    print_table_header(&cfg, today, installed_skills.len());
    let mut task_reports = Vec::with_capacity(selected.len());
    for spec in &selected {
        let report = run_scenario(
            &client,
            &cfg,
            &repo_root_str,
            &installed_skills,
            spec,
            today,
        )
        .await?;
        print_task_row(&report);
        task_reports.push(report);

        let (overall_so_far, aspects_so_far) = compute_aspect_summaries(&task_reports);
        let partial_suite = EvalSuiteReport {
            generated_at: Local::now().to_rfc3339(),
            reference_date: format_ru_date(today),
            model: cfg.model.clone(),
            endpoint: format!("http://127.0.0.1:{}", cfg.port),
            repo_root: repo_root_str.clone(),
            installed_skills_count: installed_skills.len(),
            overall_score_out_of_10: overall_so_far,
            aspect_summaries: aspects_so_far,
            tasks: task_reports.clone(),
        };
        let _ = write_report_json(&cfg.output, &partial_suite);
    }

    let (overall_score_out_of_10, aspect_summaries) = compute_aspect_summaries(&task_reports);
    let suite = EvalSuiteReport {
        generated_at: Local::now().to_rfc3339(),
        reference_date: format_ru_date(today),
        model: cfg.model.clone(),
        endpoint: format!("http://127.0.0.1:{}", cfg.port),
        repo_root: repo_root_str,
        installed_skills_count: installed_skills.len(),
        overall_score_out_of_10,
        aspect_summaries,
        tasks: task_reports,
    };
    write_report_json(&cfg.output, &suite)?;
    print_final_summary(&suite, &cfg.output);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_cli_args_defaults_and_overrides() {
        let defaults = parse_cli_args(vec!["agent_eval".to_string()]).expect("default args");
        assert_eq!(defaults.port, 11434);
        assert_eq!(defaults.model, "Qwythos-9B-v2");
        assert_eq!(defaults.output, PathBuf::from("scratch/eval_results.json"));
        assert_eq!(defaults.only, None);

        let custom = parse_cli_args(vec![
            "agent_eval".to_string(),
            "--port".to_string(),
            "18080".to_string(),
            "--model".to_string(),
            "Qwen3-8B".to_string(),
            "--output".to_string(),
            "out/res.json".to_string(),
            "--only".to_string(),
            "2.3".to_string(),
        ])
        .expect("custom args");
        assert_eq!(custom.port, 18080);
        assert_eq!(custom.model, "Qwen3-8B");
        assert_eq!(custom.output, PathBuf::from("out/res.json"));
        assert_eq!(custom.only.as_deref(), Some("2.3"));
    }

    #[test]
    fn test_format_ru_date_and_weather_fixtures() {
        let base = NaiveDate::from_ymd_opt(2026, 12, 27).expect("valid date");
        assert_eq!(format_ru_date(base), "27 декабря 2026");
        assert_eq!(format_ru_date(date_plus_days(base, 1)), "28 декабря 2026");
        assert_eq!(format_ru_date(date_plus_days(base, 2)), "29 декабря 2026");

        let day_after_items = build_weather_fixture("погода Новосибирск 29 декабря 2026", base);
        assert_eq!(day_after_items.len(), 3);
        assert!(day_after_items[0].snippet.contains("Краснодарский край"));
        assert!(day_after_items[1].snippet.contains("−15°C…−19°C"));

        let kazan_items = build_weather_fixture("погода Казань 28 декабря 2026", base);
        assert_eq!(kazan_items.len(), 2);
        assert!(kazan_items[0].snippet.contains("−6°C…−9°C"));
    }

    #[test]
    fn test_split_think_tags_and_llamacpp_fixture() {
        let parsed = split_think_tags("<think>internal plan</think>\nГотовый ответ", None);
        assert_eq!(parsed.content, "Готовый ответ");
        assert_eq!(parsed.reasoning_content.as_deref(), Some("internal plan"));

        let (src_auto, auto_items) = build_llamacpp_fixture(true);
        assert_eq!(src_auto, "fixture_incomplete");
        assert!(!auto_items[0].snippet.contains("--cache-type-k"));

        let (src_react, react_items) = build_llamacpp_fixture(false);
        assert_eq!(src_react, "fixture_complete_cli_flags");
        assert!(react_items[0].snippet.contains("--cache-type-k q8_0"));
    }

    #[test]
    fn test_all_nine_scenarios_and_scoring() {
        let scenarios = build_all_scenarios();
        let ids: Vec<&str> = scenarios.iter().map(|s| s.task_id).collect();
        assert_eq!(
            ids,
            vec!["1.1", "1.2", "1.3", "2.1", "2.2", "2.3", "3.1", "3.2", "3.3"]
        );

        let checks = vec![
            make_check("a", true, "ok"),
            make_check("b", true, "ok"),
            make_check("c", false, "miss"),
            make_check("d", true, "ok"),
        ];
        let (passed, total, score) = compute_score_out_of_10(&checks);
        assert_eq!((passed, total), (3, 4));
        assert!((score - 7.5).abs() < f64::EPSILON);
    }

    #[test]
    fn test_build_llm_payload_and_extract_response() {
        let sampling = serde_json::json!({
            "temperature": 0.25,
            "top_p": 0.88,
            "min_p": 0.05,
            "repeat_penalty": 1.1,
            "presence_penalty": 0.1,
            "max_tokens": 4096,
            "enable_thinking": false
        });
        let payload = build_llm_payload(
            &[serde_json::json!({"role": "user", "content": "hi"})],
            &sampling,
            false,
        );
        assert_eq!(payload["stream"], serde_json::json!(false));
        assert_eq!(
            payload["chat_template_kwargs"]["enable_thinking"],
            serde_json::json!(false)
        );

        let body = serde_json::json!({
            "choices": [{
                "message": {
                    "content": "Видимый ответ",
                    "reasoning_content": "Скрытое рассуждение"
                }
            }]
        });
        let extracted = extract_llm_response(&body).expect("valid llm json");
        assert_eq!(extracted.content, "Видимый ответ");
        assert_eq!(
            extracted.reasoning_content.as_deref(),
            Some("Скрытое рассуждение")
        );
    }

    #[test]
    fn test_aspect_summaries_and_error_cli_args() {
        assert!(parse_cli_args(vec!["agent_eval".to_string(), "--unknown".to_string()]).is_err());
        assert!(parse_cli_args(vec![
            "agent_eval".to_string(),
            "--port".to_string(),
            "not_a_port".to_string()
        ])
        .is_err());

        let dummy_task = |id: &str, aspect: &str, score: f64| TaskEvalReport {
            task_id: id.to_string(),
            aspect: aspect.to_string(),
            difficulty: "Простая".to_string(),
            title: "t".to_string(),
            turns: Vec::new(),
            checks: Vec::new(),
            passed_checks: 3,
            total_checks: 4,
            score_out_of_10: score,
            total_latency_ms: 100,
        };
        let (overall, summaries) = compute_aspect_summaries(&[
            dummy_task("1.1", "A1", 8.0),
            dummy_task("1.2", "A1", 10.0),
            dummy_task("2.1", "A2", 6.0),
        ]);
        assert!((overall - 8.0).abs() < f64::EPSILON);
        assert_eq!(summaries.len(), 2);
        assert!((summaries[0].average_score_out_of_10 - 9.0).abs() < f64::EPSILON);
    }

    #[test]
    fn test_scenario_workflow_routing_and_strict_three_items_check() {
        use localghost_core::commands::agent_workflows::classify_engineering_workflow;

        let scenarios = build_all_scenarios();
        let find_prompt = |id: &str| -> &'static str {
            scenarios
                .iter()
                .find(|s| s.task_id == id)
                .expect("scenario must exist")
                .turns[0]
                .prompt
        };

        assert_eq!(
            classify_engineering_workflow(find_prompt("2.1"), &[], false),
            EngineeringWorkflowMode::SimpleTask
        );
        assert_eq!(
            classify_engineering_workflow(find_prompt("2.2"), &[], false),
            EngineeringWorkflowMode::Refactoring
        );
        assert_eq!(
            classify_engineering_workflow(find_prompt("2.3"), &[], false),
            EngineeringWorkflowMode::ComplexTask
        );
        assert_eq!(
            classify_engineering_workflow(find_prompt("3.1"), &[], false),
            EngineeringWorkflowMode::EngineeringAdvisory
        );
        assert_eq!(
            classify_engineering_workflow(find_prompt("3.2"), &[], false),
            EngineeringWorkflowMode::EngineeringAdvisory
        );

        assert!(has_three_numbered_or_headed_items(
            "1. Память mmap\n2. Асинхронный батч\n3. Hot/Cold индекс"
        ));
        assert!(has_three_numbered_or_headed_items(
            "1) Первый способ\n2) Второй способ\n3) Третий способ"
        ));
        assert!(has_three_numbered_or_headed_items(
            "### Вариант A\nописание\n### Вариант B\nописание\n### Вариант C\nописание"
        ));
        assert!(!has_three_numbered_or_headed_items(
            "Версии 1.0, 2.0 и 3.0 упоминаются в одном абзаце; вариант А, вариант Б, вариант В."
        ));
    }

    #[test]
    fn test_eval_checks_3_2_normalizes_typographic_hyphens_and_timeout() {
        assert_eq!(LLM_TIMEOUT_SECS, 540);
        assert_eq!(
            normalize_typographic_hyphens("Trade\u{2011}off \u{2010}\u{2012}\u{2013}\u{2014} ok"),
            "Trade-off ---- ok"
        );

        let turn = TurnReport {
            turn_index: 1,
            session_label: "Session A".to_string(),
            user_prompt: "test".to_string(),
            recovered_prompt: "test".to_string(),
            workflow_mode: EngineeringWorkflowMode::EngineeringAdvisory,
            workflow_directive_chars: 100,
            auto_web_triggered: false,
            enriched_web_query: None,
            web_source: None,
            react_web_searches: Vec::new(),
            sampling_used: serde_json::json!({}),
            assistant_reply: "1. Оптимизация HDD seek\n2. Оптимизация VRAM\n3. Hot index\n\
                              Trade\u{2011}off: больше RAM. Лучший вариант — 1. Что думаешь?"
                .to_string(),
            reasoning_content: None,
            remember_tags_persisted: 0,
            saved_memories_after_turn: Vec::new(),
            latency_ms: 100,
            competence_audit: CompetenceAudit {
                matched_skills: Vec::new(),
                missing_skills: Vec::new(),
            },
        };
        let checks = eval_checks_3_2(&[turn]);
        let tradeoff_check = checks
            .iter()
            .find(|c| c.name == "first_principles_and_tradeoffs")
            .expect("tradeoff check present");
        assert!(
            tradeoff_check.passed,
            "non-breaking hyphen U+2011 in Trade-off must pass"
        );
    }
}
