use futures_util::StreamExt;
use regex::Regex;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::net::SocketAddr;
use std::sync::OnceLock;
use std::time::Duration;
use uuid::Uuid;

use crate::model_hub::dpapi::load_tavily_api_key;
use crate::security::network_shield::{
    is_allowed_web_reader_url, is_non_public_ip, AirGappedNetworkShield, GatewayProfile,
};
use crate::storage::DatabaseManager;

/// Maximum response body size read by the Read-Only Web Gateway (512 KiB).
pub const MAX_WEB_RESPONSE_BYTES: usize = 512 * 1024;
const REQUEST_TIMEOUT_SECS: u64 = 15;
const MAX_REDIRECTS: usize = 3;
pub const DUCKDUCKGO_HOST: &str = "html.duckduckgo.com";
pub const TAVILY_HOST: &str = "api.tavily.com";
const TAVILY_SEARCH_URL: &str = "https://api.tavily.com/search";

/// Consent request payload emitted to the frontend (`shield://show-consent-modal`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkConsentRequest {
    pub request_id: String,
    pub gateway_profile: GatewayProfile,
    pub target_host: String,
    pub target_url: String,
    pub resolved_ip: Option<String>,
    pub file_name: Option<String>,
    pub file_size_bytes: u64,
    pub sha256_checksum: Option<String>,
    pub purpose: String,
    pub timestamp: i64,
}

/// User decision submitted from the Air-Gapped Consent modal.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkConsentResponse {
    pub request_id: String,
    pub granted: bool,
    pub remember_for_session: bool,
}

/// Persisted audit record from `network_audit_log`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkAuditEntry {
    pub id: String,
    pub domain: String,
    pub profile: String,
    pub action: String,
    pub allowed: bool,
    pub reason: Option<String>,
    pub created_at: String,
}

/// Sanitized read-only web page content returned by `fetch_url_readonly`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebPageReadResult {
    pub url: String,
    pub host: String,
    pub title: String,
    pub content_text: String,
    pub content_length: usize,
    pub truncated: bool,
    pub fetched_at: String,
}

/// Single search hit parsed from Tavily Search API or DuckDuckGo HTML search results.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WebSearchResultItem {
    pub title: String,
    pub url: String,
    pub snippet: String,
    #[serde(default)]
    pub published_date: Option<String>,
    #[serde(default)]
    pub provider: Option<String>,
    #[serde(default)]
    pub is_answer: Option<bool>,
}

/// Validates that all DNS-resolved socket addresses are public IPs (DNS-level SSRF guard).
/// Returns the first validated public `SocketAddr` for DNS pinning against rebinding attacks.
pub fn validate_resolved_addrs(addrs: &[SocketAddr]) -> Result<SocketAddr, String> {
    let Some(&first) = addrs.first() else {
        return Err(
            "BLOCKED_BY_AIR_GAPPED_SHIELD: DNS не вернул ни одного IP-адреса для хоста".to_string(),
        );
    };
    for addr in addrs {
        if is_non_public_ip(addr.ip()) {
            return Err(format!(
                "BLOCKED_BY_AIR_GAPPED_SHIELD: DNS вернул непубличный IP '{}' (SSRF guard)",
                addr.ip()
            ));
        }
    }
    Ok(first)
}

/// Inserts an audit event into `network_audit_log` in `app_state.db`.
pub fn record_network_audit(
    conn: &Connection,
    domain: &str,
    profile: GatewayProfile,
    action: &str,
    allowed: bool,
    reason: Option<&str>,
) -> Result<(), String> {
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO network_audit_log (id, domain, profile, action, allowed, reason)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            id,
            domain,
            profile.as_db_str(),
            action,
            if allowed { 1_i64 } else { 0_i64 },
            reason
        ],
    )
    .map_err(|e| format!("Failed to write network_audit_log entry: {e}"))?;
    Ok(())
}

/// Reads the most recent entries from `network_audit_log`.
pub fn get_audit_log(conn: &Connection, limit: u32) -> Result<Vec<NetworkAuditEntry>, String> {
    let safe_limit = i64::from(limit.clamp(1, 500));
    let mut stmt = conn
        .prepare(
            "SELECT id, domain, profile, action, allowed, reason, created_at
             FROM network_audit_log
             ORDER BY created_at DESC, rowid DESC
             LIMIT ?1",
        )
        .map_err(|e| format!("Failed to prepare network_audit_log query: {e}"))?;

    let rows = stmt
        .query_map(params![safe_limit], |row| {
            let allowed_int: i64 = row.get(4)?;
            Ok(NetworkAuditEntry {
                id: row.get(0)?,
                domain: row.get(1)?,
                profile: row.get(2)?,
                action: row.get(3)?,
                allowed: allowed_int != 0,
                reason: row.get(5)?,
                created_at: row.get(6)?,
            })
        })
        .map_err(|e| format!("Failed to query network_audit_log: {e}"))?;

    let mut entries = Vec::new();
    for row_res in rows {
        entries.push(row_res.map_err(|e| format!("Failed to read audit row: {e}"))?);
    }
    Ok(entries)
}

/// Builds a hardened read-only HTTP client pinned to `validated_addr` (DNS rebinding guard)
/// with a 15s timeout and SSRF-safe redirect policy.
fn build_readonly_client(
    allowed_host: String,
    validated_addr: SocketAddr,
) -> Result<reqwest::Client, String> {
    let redirect_host = allowed_host.clone();
    let redirect_policy = reqwest::redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() >= MAX_REDIRECTS {
            return attempt.error("Превышен лимит редиректов (максимум 3)");
        }
        let next_url = attempt.url().as_str();
        match is_allowed_web_reader_url(next_url) {
            Ok(next_host) if next_host.eq_ignore_ascii_case(&redirect_host) => attempt.follow(),
            Ok(next_host) => attempt.error(format!(
                "BLOCKED_BY_AIR_GAPPED_SHIELD: редирект на неавторизованный хост '{next_host}'"
            )),
            Err(err) => attempt.error(err),
        }
    });

    reqwest::Client::builder()
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
        .redirect(redirect_policy)
        .resolve(&allowed_host, validated_addr)
        .user_agent("LocalGhost-IDE-ReadOnly-Gateway/1.0")
        .build()
        .map_err(|e| format!("Failed to build read-only HTTP client: {e}"))
}

async fn read_bounded_body(response: reqwest::Response) -> Result<(String, bool), String> {
    let mut stream = response.bytes_stream();
    let mut buffer = Vec::new();
    let mut truncated = false;

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Ошибка чтения тела HTTP-ответа: {e}"))?;
        let remaining = MAX_WEB_RESPONSE_BYTES.saturating_sub(buffer.len());
        if remaining == 0 {
            truncated = true;
            break;
        }
        if chunk.len() > remaining {
            buffer.extend_from_slice(&chunk[..remaining]);
            truncated = true;
            break;
        }
        buffer.extend_from_slice(&chunk);
    }

    Ok((String::from_utf8_lossy(&buffer).into_owned(), truncated))
}

fn log_audit_with_db(
    db: &DatabaseManager,
    domain: &str,
    action: &str,
    allowed: bool,
    reason: Option<&str>,
) {
    if let Ok(conn) = db.get_global_conn() {
        let _ = record_network_audit(
            &conn,
            domain,
            GatewayProfile::WebSearchReader,
            action,
            allowed,
            reason,
        );
    }
}

async fn resolve_and_validate_host(
    db: &DatabaseManager,
    host: &str,
    url: &str,
    action: &str,
) -> Result<SocketAddr, String> {
    let port = url::Url::parse(url)
        .ok()
        .and_then(|u| u.port_or_known_default())
        .unwrap_or(443);

    let addrs: Vec<SocketAddr> = tokio::net::lookup_host((host, port))
        .await
        .map_err(|e| {
            log_audit_with_db(db, host, action, false, Some("DNS_LOOKUP_ERROR"));
            format!("Ошибка DNS-резолвинга хоста '{host}': {e}")
        })?
        .collect();

    validate_resolved_addrs(&addrs).inspect_err(|_| {
        log_audit_with_db(db, host, action, false, Some("SSRF_NON_PUBLIC_DNS_IP"));
    })
}

async fn execute_readonly_get(
    db: &DatabaseManager,
    host: &str,
    url: &str,
    action: &str,
) -> Result<(String, bool), String> {
    let validated_addr = resolve_and_validate_host(db, host, url, action).await?;
    let client = build_readonly_client(host.to_string(), validated_addr)?;
    let response = client.get(url).send().await.map_err(|e| {
        log_audit_with_db(db, host, action, false, Some("HTTP_REQUEST_ERROR"));
        format!("Ошибка сетевого запроса GET: {e}")
    })?;

    if !response.status().is_success() {
        let code = response.status().as_u16();
        let reason = format!("HTTP_{code}");
        log_audit_with_db(db, host, action, false, Some(&reason));
        return Err(format!("Сервер вернул статус HTTP {code}"));
    }

    read_bounded_body(response).await
}

/// Performs a strictly Read-Only HTTP GET after verifying explicit `WebSearchReader` consent.
pub async fn fetch_url_readonly(
    shield: &AirGappedNetworkShield,
    db: &DatabaseManager,
    target_url: &str,
) -> Result<WebPageReadResult, String> {
    let host = is_allowed_web_reader_url(target_url)?;
    let has_consent = shield
        .consume_or_check_profile_consent(GatewayProfile::WebSearchReader, &host)
        .await;

    if !has_consent {
        log_audit_with_db(db, &host, "web_fetch", false, Some("NO_USER_CONSENT"));
        return Err(format!(
            "BLOCKED_BY_AIR_GAPPED_SHIELD: требуется явное согласие пользователя для хоста '{host}'"
        ));
    }

    let (html, truncated) = execute_readonly_get(db, &host, target_url, "web_fetch").await?;
    let (title, content_text) = extract_title_and_text(&html)?;
    let content_length = content_text.len();

    log_audit_with_db(db, &host, "web_fetch", true, Some("READONLY_GET_OK"));

    Ok(WebPageReadResult {
        url: target_url.to_string(),
        host,
        title,
        content_text,
        content_length,
        truncated,
        fetched_at: chrono::Utc::now().to_rfc3339(),
    })
}

/// Fallback search via Wikipedia Query API (RU for Cyrillic queries, EN for Latin)
/// + Hacker News Algolia API when DuckDuckGo blocks datacenter/VPN IPs with HTTP 403.
async fn search_web_fallback_providers(
    db: &DatabaseManager,
    query: &str,
    limit: usize,
) -> Result<Vec<WebSearchResultItem>, String> {
    let mut results: Vec<WebSearchResultItem> = Vec::new();
    let has_cyrillic = query
        .chars()
        .any(|c| ('\u{0400}'..='\u{04FF}').contains(&c));
    let wiki_host = if has_cyrillic {
        "ru.wikipedia.org"
    } else {
        "en.wikipedia.org"
    };

    // 1. Wikipedia Search API (free, zero-key, reliable over VPN)
    if let Ok(mut wiki_url) = url::Url::parse(&format!("https://{wiki_host}/w/api.php")) {
        wiki_url
            .query_pairs_mut()
            .append_pair("action", "query")
            .append_pair("list", "search")
            .append_pair("srsearch", query)
            .append_pair("format", "json")
            .append_pair("utf8", "1")
            .append_pair("srlimit", &limit.min(5).to_string());
        if let Ok((body, _)) =
            execute_readonly_get(db, wiki_host, wiki_url.as_str(), "web_search").await
        {
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(&body) {
                if let Some(items) = json.pointer("/query/search").and_then(|v| v.as_array()) {
                    for item in items {
                        let title = item
                            .get("title")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .trim();
                        if title.is_empty() {
                            continue;
                        }
                        let raw_snip = item.get("snippet").and_then(|v| v.as_str()).unwrap_or("");
                        let clean_snip = strip_html_tags(raw_snip).unwrap_or_default();
                        let slug = title.replace(' ', "_");
                        results.push(WebSearchResultItem {
                            title: title.to_string(),
                            url: format!("https://{wiki_host}/wiki/{slug}"),
                            snippet: clean_snip,
                            published_date: None,
                            provider: Some("wikipedia".to_string()),
                            is_answer: Some(false),
                        });
                    }
                }
            }
        }
    }

    // 2. Hacker News Algolia Search API (great for tech/AI/dev topics, zero-key)
    if results.len() < limit {
        let remain = limit - results.len();
        if let Ok(mut hn_url) = url::Url::parse("https://hn.algolia.com/api/v1/search") {
            hn_url
                .query_pairs_mut()
                .append_pair("query", query)
                .append_pair("hitsPerPage", &remain.min(5).to_string());
            if let Ok((body, _)) =
                execute_readonly_get(db, "hn.algolia.com", hn_url.as_str(), "web_search").await
            {
                if let Ok(json) = serde_json::from_str::<serde_json::Value>(&body) {
                    if let Some(hits) = json.get("hits").and_then(|v| v.as_array()) {
                        for hit in hits {
                            let title = hit
                                .get("title")
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .trim();
                            let url = hit
                                .get("url")
                                .and_then(|v| v.as_str())
                                .filter(|u| !u.trim().is_empty())
                                .map(str::to_string)
                                .or_else(|| {
                                    hit.get("objectID").and_then(|id| id.as_str()).map(|id| {
                                        format!("https://news.ycombinator.com/item?id={id}")
                                    })
                                });
                            if let Some(u) = url {
                                if !title.is_empty() {
                                    results.push(WebSearchResultItem {
                                        title: title.to_string(),
                                        url: u,
                                        snippet: format!(
                                            "Обсуждение/статья Hacker News ({} баллов)",
                                            hit.get("points").and_then(|p| p.as_u64()).unwrap_or(0)
                                        ),
                                        published_date: None,
                                        provider: Some("hackernews".to_string()),
                                        is_answer: Some(false),
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    results.truncate(limit);
    Ok(results)
}

const NEWS_OR_CURRENT_EVENT_MARKERS: &[&str] = &[
    "новост",
    "саммит",
    "g20",
    "приговор",
    "случилось",
    "произошло",
    "сегодня",
    "декабр",
    "январ",
    "феврал",
    "март",
    "апрел",
    "май",
    "июн",
    "июл",
    "август",
    "сентябр",
    "октябр",
    "ноябр",
    "news",
    "summit",
    "latest",
    "today",
    "sentenced",
    "2026",
];

/// Returns `true` when the query targets news or current events where recency matters.
pub fn is_news_or_current_event_query(query: &str) -> bool {
    let lower = query.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }
    NEWS_OR_CURRENT_EVENT_MARKERS
        .iter()
        .any(|marker| lower.contains(marker))
}

fn has_explicit_past_year(query: &str, current_year: i32) -> bool {
    query
        .split(|c: char| !c.is_ascii_digit())
        .filter(|tok| tok.len() == 4)
        .filter_map(|tok| tok.parse::<i32>().ok())
        .any(|year| (1900..current_year).contains(&year))
}

/// Builds the JSON payload for Tavily Search API (`POST /search`).
/// Automatically switches `topic` to `"news"` and limits recency (`days: 30`) for
/// news/current-event queries unless the user explicitly mentions a past year (`< current_year`).
pub fn build_tavily_search_payload(
    api_key: &str,
    query: &str,
    max_results: usize,
) -> serde_json::Value {
    let current_year = chrono::Datelike::year(&chrono::Local::now());
    let is_news = is_news_or_current_event_query(query);
    let mut payload = serde_json::json!({
        "api_key": api_key,
        "query": query,
        "search_depth": "basic",
        "include_answer": true,
        "max_results": max_results,
        "topic": if is_news { "news" } else { "general" },
    });
    if is_news && !has_explicit_past_year(query, current_year) {
        payload["days"] = serde_json::json!(30);
    }
    payload
}

#[derive(Debug, Deserialize)]
struct TavilySearchApiResponse {
    #[serde(default)]
    answer: Option<String>,
    #[serde(default)]
    results: Vec<TavilySearchApiItem>,
}

#[derive(Debug, Deserialize)]
struct TavilySearchApiItem {
    #[serde(default)]
    title: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    content: String,
    #[serde(default)]
    published_date: Option<String>,
}

/// Parses Tavily Search API JSON response into `WebSearchResultItem` entries.
/// If Tavily returns a non-empty synthesized `answer`, it is inserted as the first item
/// with `is_answer: Some(true)` followed by up to `max_results` source results.
pub fn parse_tavily_search_response(
    json_str: &str,
    max_results: usize,
) -> Result<Vec<WebSearchResultItem>, String> {
    let parsed: TavilySearchApiResponse = serde_json::from_str(json_str)
        .map_err(|e| format!("Ошибка разбора ответа Tavily API: {e}"))?;

    let mut items = Vec::new();
    if let Some(answer) = parsed.answer {
        let clean_answer = normalize_whitespace(answer.trim());
        if !clean_answer.is_empty() {
            items.push(WebSearchResultItem {
                title: "Краткий ответ Tavily".to_string(),
                url: String::new(),
                snippet: clean_answer,
                published_date: None,
                provider: Some("tavily".to_string()),
                is_answer: Some(true),
            });
        }
    }

    let mut source_count = 0usize;
    for raw in parsed.results {
        if source_count >= max_results {
            break;
        }
        let title = normalize_whitespace(raw.title.trim());
        let url = raw.url.trim().to_string();
        if title.is_empty() && url.is_empty() {
            continue;
        }
        let snippet = normalize_whitespace(raw.content.trim());
        let published_date = raw
            .published_date
            .map(|d| d.trim().to_string())
            .filter(|d| !d.is_empty());

        items.push(WebSearchResultItem {
            title,
            url,
            snippet,
            published_date,
            provider: Some("tavily".to_string()),
            is_answer: Some(false),
        });
        source_count += 1;
    }

    Ok(items)
}

async fn execute_tavily_search_post(
    db: &DatabaseManager,
    host: &str,
    api_key: &str,
    query: &str,
    max_results: usize,
) -> Result<String, String> {
    let validated_addr =
        resolve_and_validate_host(db, host, TAVILY_SEARCH_URL, "web_search").await?;
    let client = build_readonly_client(host.to_string(), validated_addr)?;
    let payload = build_tavily_search_payload(api_key, query, max_results);

    let response = client
        .post(TAVILY_SEARCH_URL)
        .json(&payload)
        .send()
        .await
        .map_err(|e| {
            log_audit_with_db(db, host, "web_search", false, Some("HTTP_REQUEST_ERROR"));
            format!("Ошибка сетевого запроса к Tavily API: {e}")
        })?;

    if !response.status().is_success() {
        let code = response.status().as_u16();
        let reason = format!("HTTP_{code}");
        log_audit_with_db(db, host, "web_search", false, Some(&reason));
        return Err(match code {
            401 | 403 => format!(
                "Tavily API отклонил ключ ({code}). Проверьте API-ключ в Model Hub → Web-поиск."
            ),
            429 => "Превышен лимит запросов Tavily API (429). Повторите попытку позже.".to_string(),
            _ => format!("Tavily API вернул статус HTTP {code}"),
        });
    }

    let (body, _truncated) = read_bounded_body(response).await?;
    Ok(body)
}

/// Performs a web search via Tavily Search API (`https://api.tavily.com/search`)
/// strictly gated by `AirGappedNetworkShield` (`WebSearchReader`) + DNS SSRF pinning.
pub async fn search_web_tavily(
    shield: &AirGappedNetworkShield,
    db: &DatabaseManager,
    api_key: &str,
    query: &str,
    max_results: usize,
) -> Result<Vec<WebSearchResultItem>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("Поисковый запрос не может быть пустым".to_string());
    }

    let host = is_allowed_web_reader_url(TAVILY_SEARCH_URL)?;
    let has_consent = shield
        .consume_or_check_profile_consent(GatewayProfile::WebSearchReader, &host)
        .await;
    if !has_consent {
        log_audit_with_db(db, &host, "web_search", false, Some("NO_USER_CONSENT"));
        return Err(format!(
            "BLOCKED_BY_AIR_GAPPED_SHIELD: требуется явное согласие пользователя для веб-поиска ({host})"
        ));
    }

    let limit = max_results.clamp(1, 20);
    let body = execute_tavily_search_post(db, &host, api_key, trimmed, limit).await?;
    let results = parse_tavily_search_response(&body, limit)?;

    log_audit_with_db(
        db,
        &host,
        "web_search",
        !results.is_empty(),
        Some(if results.is_empty() {
            "TAVILY_SEARCH_EMPTY"
        } else {
            "TAVILY_SEARCH_OK"
        }),
    );

    Ok(results)
}

/// Performs a strictly Read-Only web search.
/// Uses Tavily Search API (`api.tavily.com`) when a local DPAPI-encrypted Tavily API key is stored;
/// falls back seamlessly to DuckDuckGo HTML + Wikipedia/Hacker News when no key is configured.
pub async fn search_web_readonly(
    shield: &AirGappedNetworkShield,
    db: &DatabaseManager,
    query: &str,
    max_results: usize,
) -> Result<Vec<WebSearchResultItem>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("Поисковый запрос не может быть пустым".to_string());
    }

    let tavily_key = db
        .get_global_conn()
        .ok()
        .and_then(|conn| load_tavily_api_key(&conn).ok())
        .flatten()
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty());

    if let Some(api_key) = tavily_key {
        return search_web_tavily(shield, db, &api_key, trimmed, max_results).await;
    }

    let has_consent = shield
        .consume_or_check_profile_consent(GatewayProfile::WebSearchReader, DUCKDUCKGO_HOST)
        .await;
    if !has_consent {
        log_audit_with_db(
            db,
            DUCKDUCKGO_HOST,
            "web_search",
            false,
            Some("NO_USER_CONSENT"),
        );
        return Err(
            "BLOCKED_BY_AIR_GAPPED_SHIELD: требуется явное согласие пользователя для веб-поиска"
                .to_string(),
        );
    }

    let limit = max_results.clamp(1, 20);
    let mut results = Vec::new();

    if let Ok(mut search_url) = url::Url::parse("https://html.duckduckgo.com/html/") {
        search_url.query_pairs_mut().append_pair("q", trimmed);
        if let Ok((html, _truncated)) =
            execute_readonly_get(db, DUCKDUCKGO_HOST, search_url.as_str(), "web_search").await
        {
            if let Ok(ddg_items) = parse_duckduckgo_html(&html, limit) {
                results = ddg_items;
            }
        }
    }

    if results.is_empty() {
        results = search_web_fallback_providers(db, trimmed, limit).await?;
    }

    log_audit_with_db(
        db,
        DUCKDUCKGO_HOST,
        "web_search",
        !results.is_empty(),
        Some(if results.is_empty() {
            "READONLY_SEARCH_EMPTY"
        } else {
            "READONLY_SEARCH_OK"
        }),
    );

    Ok(results)
}

fn cached_regex(
    cell: &'static OnceLock<Result<Regex, String>>,
    pattern: &str,
) -> Result<&'static Regex, String> {
    cell.get_or_init(|| Regex::new(pattern).map_err(|e| format!("Regex error: {e}")))
        .as_ref()
        .map_err(Clone::clone)
}

fn title_regex() -> Result<&'static Regex, String> {
    static RE: OnceLock<Result<Regex, String>> = OnceLock::new();
    cached_regex(&RE, r"(?is)<title[^>]*>(.*?)</title>")
}

fn script_block_regex() -> Result<&'static Regex, String> {
    static RE: OnceLock<Result<Regex, String>> = OnceLock::new();
    cached_regex(
        &RE,
        r"(?is)<(script|style|noscript)[^>]*>.*?</(script|style|noscript)>",
    )
}

fn html_tag_regex() -> Result<&'static Regex, String> {
    static RE: OnceLock<Result<Regex, String>> = OnceLock::new();
    cached_regex(&RE, r"(?is)<[^>]+>")
}

fn ddg_link_regex() -> Result<&'static Regex, String> {
    static RE: OnceLock<Result<Regex, String>> = OnceLock::new();
    cached_regex(
        &RE,
        r#"(?is)<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>(.*?)</a>"#,
    )
}

fn ddg_snippet_regex() -> Result<&'static Regex, String> {
    static RE: OnceLock<Result<Regex, String>> = OnceLock::new();
    cached_regex(
        &RE,
        r#"(?is)<[^>]*class="[^"]*result__snippet[^"]*"[^>]*>(.*?)</[^>]+>"#,
    )
}

/// Extracts `<title>` and sanitized plain text from raw HTML (stripping scripts, styles, and tags).
pub fn extract_title_and_text(html: &str) -> Result<(String, String), String> {
    let raw_title = title_regex()?
        .captures(html)
        .and_then(|caps| caps.get(1))
        .map(|m| m.as_str())
        .unwrap_or("");
    let title = normalize_whitespace(&decode_html_entities(&strip_html_tags(raw_title)?));

    let without_blocks = script_block_regex()?.replace_all(html, " ");
    let without_tags = strip_html_tags(&without_blocks)?;
    let decoded = decode_html_entities(&without_tags);
    let text = normalize_whitespace(&decoded);

    Ok((title, text))
}

/// Parses search results (`title`, `url`, `snippet`) from DuckDuckGo HTML response.
pub fn parse_duckduckgo_html(
    html: &str,
    max_results: usize,
) -> Result<Vec<WebSearchResultItem>, String> {
    let link_re = ddg_link_regex()?;
    let snippet_re = ddg_snippet_regex()?;

    let snippets: Vec<String> = snippet_re
        .captures_iter(html)
        .filter_map(|cap| cap.get(1))
        .filter_map(|m| strip_html_tags(m.as_str()).ok())
        .map(|s| normalize_whitespace(&decode_html_entities(&s)))
        .collect();

    let mut items = Vec::new();
    for (idx, cap) in link_re.captures_iter(html).enumerate() {
        if items.len() >= max_results {
            break;
        }
        let (Some(href_match), Some(title_match)) = (cap.get(1), cap.get(2)) else {
            continue;
        };
        let resolved_url = resolve_ddg_redirect_url(&decode_html_entities(href_match.as_str()));
        let title = normalize_whitespace(&decode_html_entities(&strip_html_tags(
            title_match.as_str(),
        )?));
        let snippet = snippets.get(idx).cloned().unwrap_or_default();
        if !title.is_empty() && !resolved_url.is_empty() {
            items.push(WebSearchResultItem {
                title,
                url: resolved_url,
                snippet,
                published_date: None,
                provider: Some("duckduckgo".to_string()),
                is_answer: Some(false),
            });
        }
    }

    Ok(items)
}

fn resolve_ddg_redirect_url(raw_href: &str) -> String {
    let normalized = if raw_href.starts_with("//") {
        format!("https:{raw_href}")
    } else {
        raw_href.to_string()
    };
    if let Ok(parsed) = url::Url::parse(&normalized) {
        if let Some((_, target)) = parsed.query_pairs().find(|(k, _)| k == "uddg") {
            return target.into_owned();
        }
    }
    normalized
}

fn strip_html_tags(input: &str) -> Result<String, String> {
    Ok(html_tag_regex()?.replace_all(input, " ").into_owned())
}

fn decode_html_entities(input: &str) -> String {
    input
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&nbsp;", " ")
}

fn normalize_whitespace(input: &str) -> String {
    input.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_news_or_current_event_query_detects_news_and_ignores_evergreen() {
        assert!(is_news_or_current_event_query(
            "Последние новости про саммит G20"
        ));
        assert!(is_news_or_current_event_query("G20 summit latest"));
        assert!(is_news_or_current_event_query(
            "Что произошло сегодня в декабре"
        ));
        assert!(is_news_or_current_event_query("Приговор по делу 2026"));
        assert!(is_news_or_current_event_query("Politician sentenced today"));

        assert!(!is_news_or_current_event_query(""));
        assert!(!is_news_or_current_event_query("   "));
        assert!(!is_news_or_current_event_query(
            "Rust borrow checker lifetime guide"
        ));
        assert!(!is_news_or_current_event_query("Как настроить SQLite WAL"));
    }

    #[test]
    fn test_build_tavily_search_payload_sets_news_topic_and_recency_days() {
        let news_payload = build_tavily_search_payload("tvly-test", "саммит g20", 5);
        assert_eq!(news_payload["api_key"], "tvly-test");
        assert_eq!(news_payload["query"], "саммит g20");
        assert_eq!(news_payload["search_depth"], "basic");
        assert_eq!(news_payload["include_answer"], true);
        assert_eq!(news_payload["max_results"], 5);
        assert_eq!(news_payload["topic"], "news");
        assert_eq!(news_payload["days"], 30);

        // Explicit current/future year still keeps recency window
        let current_year_payload = build_tavily_search_payload("tvly-test", "g20 2026", 3);
        assert_eq!(current_year_payload["topic"], "news");
        assert_eq!(current_year_payload["days"], 30);

        // Explicit past year (< current year) keeps topic=news but omits days=30 filter
        let historical_payload = build_tavily_search_payload("tvly-test", "саммит g20 2009", 5);
        assert_eq!(historical_payload["topic"], "news");
        assert!(historical_payload.get("days").is_none());

        // General non-news query uses topic=general without days filter
        let general_payload =
            build_tavily_search_payload("tvly-test", "tauri v2 ipc channel docs", 5);
        assert_eq!(general_payload["topic"], "general");
        assert!(general_payload.get("days").is_none());
    }
}
