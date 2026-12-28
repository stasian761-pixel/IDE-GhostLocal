use rusqlite::Connection;
use std::net::SocketAddr;
use tempfile::tempdir;

use crate::commands::model_hub::{
    apply_consent_decision, prepare_consent_request, RequestConsentPayload,
};
use crate::model_hub::catalog::{
    build_curated_catalog, load_curated_catalog_with_registry, HardwareFitCategory,
    DEFAULT_TARGET_VRAM_MB,
};
use crate::model_hub::dpapi::{
    has_hf_token, has_tavily_api_key, load_hf_token_internal, load_tavily_api_key,
    protect_secret_dpapi, save_hf_token, save_tavily_api_key, unprotect_secret_dpapi,
    validate_hf_token, validate_tavily_api_key,
};
use crate::model_hub::web_gateway::{
    classify_tavily_http_error, classify_tavily_send_error, extract_title_and_text,
    fetch_url_readonly, get_audit_log, is_shield_or_ssrf_error, parse_duckduckgo_html,
    parse_tavily_search_response, redact_api_key, search_web_readonly, validate_resolved_addrs,
    NetworkConsentResponse, TavilyHttpErrorContext, DUCKDUCKGO_HOST, TAVILY_HOST,
};
use crate::security::network_shield::{
    is_allowed_hf_domain, is_allowed_web_reader_url, AirGappedNetworkShield, GatewayProfile,
    ShieldMode,
};
use crate::storage::migrations::apply_global_migrations;
use crate::storage::DatabaseManager;

fn setup_in_memory_global_db() -> Connection {
    let mut conn = Connection::open_in_memory().expect("in-memory sqlite must open");
    apply_global_migrations(&mut conn).expect("global v1+v2 migrations must succeed");
    conn
}

#[test]
fn test_curated_catalog_classification_rx580_and_cpu() {
    let models = build_curated_catalog(DEFAULT_TARGET_VRAM_MB);
    assert!(
        models.len() >= 5,
        "Curated catalog must contain at least 5 models"
    );

    let qwen7b = models
        .iter()
        .find(|m| m.id == "qwen-2.5-coder-7b-q4_k_m")
        .expect("Qwen 2.5 Coder 7B Q4_K_M must exist");
    assert_eq!(qwen7b.fit_category, HardwareFitCategory::GpuFullFit);
    assert_eq!(qwen7b.recommended_ngl, 28);
    assert!(qwen7b.estimated_vram_mb <= 7000);
    assert!(qwen7b.vram_margin_mb > 1000);

    let qwen14b = models
        .iter()
        .find(|m| m.id == "qwen-2.5-coder-14b-q4_k_m")
        .expect("Qwen 2.5 Coder 14B Q4_K_M must exist");
    assert_eq!(qwen14b.fit_category, HardwareFitCategory::GpuCpuHybrid);
    assert!(qwen14b.recommended_ngl > 0 && qwen14b.recommended_ngl < 48);

    let nomic = models
        .iter()
        .find(|m| m.id == "nomic-embed-text-v1.5")
        .expect("nomic-embed-text-v1.5 must exist");
    assert_eq!(nomic.fit_category, HardwareFitCategory::CpuOnly);
    assert_eq!(nomic.recommended_ngl, 0);
    assert_eq!(nomic.estimated_vram_mb, 0);
}

#[test]
fn test_catalog_enrichment_from_model_registry() {
    let conn = setup_in_memory_global_db();
    conn.execute(
        "INSERT INTO model_registry (
            id, model_name, gguf_path, parameter_size, quantization, context_length, n_gpu_layers, is_active
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        rusqlite::params![
            "qwen-2.5-coder-7b-q4_k_m",
            "Qwen 2.5 Coder 7B Instruct (Q4_K_M)",
            "C:\\models\\qwen2.5-coder-7b-instruct-q4_k_m.gguf",
            "7B",
            "Q4_K_M",
            16384,
            28,
            1
        ],
    )
    .expect("insert into model_registry must succeed");

    let catalog = load_curated_catalog_with_registry(&conn, DEFAULT_TARGET_VRAM_MB)
        .expect("catalog enrichment must succeed");
    let qwen7b = catalog
        .iter()
        .find(|m| m.id == "qwen-2.5-coder-7b-q4_k_m")
        .expect("qwen7b must exist");
    assert!(qwen7b.is_installed);
    assert!(qwen7b.is_active);

    let nomic = catalog
        .iter()
        .find(|m| m.id == "nomic-embed-text-v1.5")
        .expect("nomic must exist");
    assert!(!nomic.is_installed);
    assert!(!nomic.is_active);
}

#[test]
fn test_hf_domain_whitelist_strict() {
    assert!(is_allowed_hf_domain(
        "https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/resolve/main/model.gguf"
    ));
    assert!(is_allowed_hf_domain(
        "https://cdn-lfs.huggingface.co/repos/123/weights.gguf"
    ));
    assert!(is_allowed_hf_domain(
        "https://cdn-lfs-us-1.huggingface.co/repos/abc/weights.gguf"
    ));
    assert!(is_allowed_hf_domain(
        "https://pub-abc123.r2.cloudflarestorage.com/hf-lfs/blob"
    ));
    assert!(is_allowed_hf_domain(
        "https://cas-bridge.xethub.hf.co/xet-bridge-us/621ffdc136468d709f17434d/abc123"
    ));
    assert!(is_allowed_hf_domain(
        "https://cdn-lfs-us-1.hf.co/repos/abc/weights.gguf"
    ));
    assert!(is_allowed_hf_domain("https://hf.co/Qwen/model.gguf"));

    // Blocked non-HTTPS, userinfo, or untrusted domains
    assert!(!is_allowed_hf_domain("http://huggingface.co/models"));
    assert!(!is_allowed_hf_domain(
        "http://cas-bridge.xethub.hf.co/model.gguf"
    ));
    assert!(!is_allowed_hf_domain("https://evil-hf.co/model.gguf"));
    assert!(!is_allowed_hf_domain(
        "https://user:pass@huggingface.co/model.gguf"
    ));
    assert!(!is_allowed_hf_domain(
        "https://token@cdn-lfs.huggingface.co/file.gguf"
    ));
    assert!(!is_allowed_hf_domain("https://evil-huggingface.co/payload"));
    assert!(!is_allowed_hf_domain("https://api.openai.com/v1/chat"));
    assert!(!is_allowed_hf_domain(
        "https://telemetry.cursor.com/collect"
    ));
    assert!(!is_allowed_hf_domain(
        "https://r2.cloudflarestorage.com/no-sub"
    ));
}

#[test]
fn test_web_reader_url_ssrf_guard() {
    let ok = is_allowed_web_reader_url("https://docs.rs/rusqlite/latest/rusqlite/");
    assert_eq!(ok.expect("public https docs.rs must be allowed"), "docs.rs");

    assert!(is_allowed_web_reader_url("http://docs.rs/rusqlite").is_err());
    assert!(is_allowed_web_reader_url("https://user:pass@docs.rs/").is_err());
    assert!(is_allowed_web_reader_url("https://127.0.0.1:8080/admin").is_err());
    assert!(is_allowed_web_reader_url("https://192.168.1.1/router").is_err());
    assert!(is_allowed_web_reader_url("https://10.0.0.5/internal").is_err());
    assert!(is_allowed_web_reader_url("https://169.254.169.254/latest/meta-data").is_err());
    assert!(is_allowed_web_reader_url("https://0.1.2.3/test").is_err());
    assert!(is_allowed_web_reader_url("https://240.0.0.1/test").is_err());
    assert!(is_allowed_web_reader_url("https://localhost/secret").is_err());
    assert!(is_allowed_web_reader_url("https://localhost./secret").is_err());
    assert!(is_allowed_web_reader_url("https://app.local./").is_err());
    assert!(is_allowed_web_reader_url("https://[::1]/secret").is_err());
    assert!(is_allowed_web_reader_url("javascript:alert(1)").is_err());
}

#[test]
fn test_validate_resolved_addrs_ssrf_guard() {
    assert!(validate_resolved_addrs(&[]).is_err());

    let loopback: SocketAddr = "127.0.0.1:443".parse().expect("valid addr");
    let zero_net: SocketAddr = "0.1.2.3:443".parse().expect("valid addr");
    let reserved_high: SocketAddr = "240.0.0.1:443".parse().expect("valid addr");
    let private_lan: SocketAddr = "192.168.1.10:443".parse().expect("valid addr");
    let ipv6_loopback: SocketAddr = "[::1]:443".parse().expect("valid addr");
    let public_a: SocketAddr = "1.1.1.1:443".parse().expect("valid addr");
    let public_b: SocketAddr = "8.8.8.8:443".parse().expect("valid addr");

    assert!(validate_resolved_addrs(&[loopback]).is_err());
    assert!(validate_resolved_addrs(&[zero_net]).is_err());
    assert!(validate_resolved_addrs(&[reserved_high]).is_err());
    assert!(validate_resolved_addrs(&[ipv6_loopback]).is_err());
    assert!(validate_resolved_addrs(&[public_a, private_lan]).is_err());

    let pinned = validate_resolved_addrs(&[public_a, public_b]).expect("public IPs must pass");
    assert_eq!(pinned, public_a);
}

#[tokio::test]
async fn test_web_gateway_blocks_without_consent_and_logs_audit() {
    let tmp = tempdir().expect("tempdir must create");
    let db = DatabaseManager::init(tmp.path().to_path_buf()).expect("db init must succeed");
    let shield = AirGappedNetworkShield::new();

    let fetch_err = fetch_url_readonly(&shield, &db, "https://docs.rs/tauri/")
        .await
        .expect_err("fetch_url_readonly without consent must fail");
    assert!(fetch_err.contains("BLOCKED_BY_AIR_GAPPED_SHIELD"));

    let search_err = search_web_readonly(&shield, &db, "tauri v2", 5)
        .await
        .expect_err("search_web_readonly without consent must fail");
    assert!(search_err.contains("BLOCKED_BY_AIR_GAPPED_SHIELD"));

    let conn = db.get_global_conn().expect("global conn must open");
    let logs = get_audit_log(&conn, 10).expect("audit log must read");
    assert_eq!(logs.len(), 2);
    assert!(logs.iter().any(|e| {
        e.action == "web_fetch" && !e.allowed && e.reason.as_deref() == Some("NO_USER_CONSENT")
    }));
    assert!(logs.iter().any(|e| {
        e.action == "web_search" && !e.allowed && e.reason.as_deref() == Some("NO_USER_CONSENT")
    }));
}

#[tokio::test]
async fn test_consent_lifecycle_and_git_remote_compatibility() {
    let shield = AirGappedNetworkShield::new();
    let conn = setup_in_memory_global_db();

    // Without consent, profile requests are blocked
    assert!(
        !shield
            .consume_or_check_profile_consent(GatewayProfile::ModelHubHf, "huggingface.co")
            .await
    );
    assert!(
        !shield
            .consume_or_check_profile_consent(GatewayProfile::WebSearchReader, "docs.rs")
            .await
    );

    // Request + Deny for ModelHubHf
    let req_hf = prepare_consent_request(
        &shield,
        &RequestConsentPayload {
            gateway_profile: GatewayProfile::ModelHubHf,
            target_url: "https://huggingface.co/Qwen/model.gguf".to_string(),
            purpose: "Загрузка весов модели".to_string(),
            file_name: Some("model.gguf".to_string()),
            file_size_bytes: Some(4096),
            sha256_checksum: Some("abc123".to_string()),
        },
    )
    .await
    .expect("valid HF consent request must succeed");

    let denied = apply_consent_decision(
        &shield,
        &conn,
        &NetworkConsentResponse {
            request_id: req_hf.request_id,
            granted: false,
            remember_for_session: false,
        },
    )
    .await
    .expect("deny decision must succeed");
    assert!(!denied);
    assert_eq!(shield.get_status().await.mode, ShieldMode::StrictAirGapped);
    assert!(
        !shield
            .consume_or_check_profile_consent(GatewayProfile::ModelHubHf, "huggingface.co")
            .await
    );

    // Request + Grant one-shot for WebSearchReader
    let req_web = prepare_consent_request(
        &shield,
        &RequestConsentPayload {
            gateway_profile: GatewayProfile::WebSearchReader,
            target_url: "https://docs.rs/tauri/latest/tauri/".to_string(),
            purpose: "Чтение документации Tauri".to_string(),
            file_name: None,
            file_size_bytes: None,
            sha256_checksum: None,
        },
    )
    .await
    .expect("valid WebSearchReader consent request must succeed");

    let granted = apply_consent_decision(
        &shield,
        &conn,
        &NetworkConsentResponse {
            request_id: req_web.request_id,
            granted: true,
            remember_for_session: false,
        },
    )
    .await
    .expect("grant decision must succeed");
    assert!(granted);
    assert_eq!(
        shield.get_active_gateway_profile().await,
        Some(GatewayProfile::WebSearchReader)
    );
    assert!(
        shield
            .consume_or_check_profile_consent(GatewayProfile::WebSearchReader, "docs.rs")
            .await
    );
    // One-shot consent is consumed and shield returns to StrictAirGapped
    assert_eq!(shield.get_status().await.mode, ShieldMode::StrictAirGapped);
    assert!(
        !shield
            .consume_or_check_profile_consent(GatewayProfile::WebSearchReader, "docs.rs")
            .await
    );

    // Audit log recorded both decisions
    let logs = get_audit_log(&conn, 10).expect("audit log query must succeed");
    assert_eq!(logs.len(), 2);
    assert!(logs
        .iter()
        .any(|e| e.action == "consent_rejected" && !e.allowed));
    assert!(logs
        .iter()
        .any(|e| e.action == "consent_granted" && e.allowed));

    // Existing GitRemote flow remains unaffected
    shield.set_mode(ShieldMode::AuthorizedSession).await;
    shield.authorize_host("github.com".to_string()).await;
    assert!(shield
        .validate_outbound_request("https://github.com/org/repo.git", "git_remote_sync")
        .await
        .is_ok());

    // Session consent persists across multiple checks until explicitly revoked
    shield
        .grant_profile_consent(
            GatewayProfile::WebSearchReader,
            "html.duckduckgo.com".to_string(),
            true,
        )
        .await;
    assert!(
        shield
            .consume_or_check_profile_consent(
                GatewayProfile::WebSearchReader,
                "html.duckduckgo.com"
            )
            .await
    );
    assert!(
        shield
            .consume_or_check_profile_consent(
                GatewayProfile::WebSearchReader,
                "html.duckduckgo.com"
            )
            .await
    );
    shield
        .revoke_session_consents(Some(GatewayProfile::WebSearchReader))
        .await;
    assert_eq!(shield.get_status().await.mode, ShieldMode::StrictAirGapped);
    assert_eq!(shield.get_active_gateway_profile().await, None);
}

#[test]
fn test_dpapi_roundtrip_and_app_credentials_storage() {
    assert!(validate_hf_token("hf_validToken123456").is_ok());
    assert!(validate_hf_token("invalid_prefix_123").is_err());
    assert!(validate_hf_token("hf_short").is_err());
    assert!(validate_hf_token("hf_has space_12345").is_err());

    let secret = "hf_LocalGhostTestSecret987654";
    let encrypted = protect_secret_dpapi(secret).expect("DPAPI CryptProtectData must succeed");
    assert!(!encrypted.is_empty());
    assert_ne!(encrypted.as_slice(), secret.as_bytes());

    let decrypted =
        unprotect_secret_dpapi(&encrypted).expect("DPAPI CryptUnprotectData must succeed");
    assert_eq!(decrypted, secret);

    let conn = setup_in_memory_global_db();
    assert!(!has_hf_token(&conn).expect("has_hf_token before save"));
    save_hf_token(&conn, secret).expect("save_hf_token must succeed");
    assert!(has_hf_token(&conn).expect("has_hf_token after save"));

    let loaded = load_hf_token_internal(&conn)
        .expect("load_hf_token_internal must succeed")
        .expect("token must be present");
    assert_eq!(loaded, secret);
}

#[test]
fn test_html_extractor_and_duckduckgo_parser() {
    let sample_html = r#"
        <!doctype html>
        <html>
          <head>
            <title>Tauri v2 &amp; Rust Docs</title>
            <style>body { color: red; }</style>
            <script>console.log("secret_script_should_not_appear");</script>
          </head>
          <body>
            <h1>Hello &lt;LocalGhost&gt;</h1>
            <p>Offline-first desktop IDE &nbsp; powered by Rust.</p>
          </body>
        </html>
    "#;

    let (title, text) = extract_title_and_text(sample_html).expect("extractor must succeed");
    assert_eq!(title, "Tauri v2 & Rust Docs");
    assert!(text.contains("Hello <LocalGhost>"));
    assert!(text.contains("Offline-first desktop IDE powered by Rust."));
    assert!(!text.contains("secret_script_should_not_appear"));
    assert!(!text.contains("color: red"));

    let ddg_fixture = r#"
        <div class="result">
            <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.rs%2Frusqlite%2F&amp;rut=123">rusqlite - Rust</a>
            <a class="result__snippet">Ergonomic SQLite wrapper for Rust &amp; bundled builds.</a>
        </div>
        <div class="result">
            <a class="result__a" href="https://tauri.app/start/">Tauri v2 Start</a>
            <div class="result__snippet">Build smaller, faster desktop apps.</div>
        </div>
    "#;

    let items = parse_duckduckgo_html(ddg_fixture, 5).expect("ddg parser must succeed");
    assert_eq!(items.len(), 2);
    assert_eq!(items[0].title, "rusqlite - Rust");
    assert_eq!(items[0].url, "https://docs.rs/rusqlite/");
    assert_eq!(
        items[0].snippet,
        "Ergonomic SQLite wrapper for Rust & bundled builds."
    );
    assert_eq!(items[0].provider.as_deref(), Some("duckduckgo"));
    assert_eq!(items[0].is_answer, Some(false));
    assert_eq!(items[1].title, "Tauri v2 Start");
    assert_eq!(items[1].url, "https://tauri.app/start/");
}

#[test]
fn test_tavily_api_key_dpapi_storage_and_clear() {
    assert!(validate_tavily_api_key("tvly-validKey123456").is_ok());
    assert!(validate_tavily_api_key("short").is_err());
    assert!(validate_tavily_api_key("tvly-has space-123").is_err());

    let tmp = tempdir().expect("tempdir must create");
    let db = DatabaseManager::init(tmp.path().to_path_buf()).expect("db init must succeed");
    let conn = db.get_global_conn().expect("global conn must open");

    assert!(!has_tavily_api_key(&conn).expect("before save"));
    assert_eq!(load_tavily_api_key(&conn).expect("load before save"), None);

    // Save with surrounding whitespace -> trimmed & DPAPI-encrypted
    save_tavily_api_key(&conn, "  tvly-test-key-123456  ").expect("save first key");
    assert!(has_tavily_api_key(&conn).expect("after save"));
    assert_eq!(
        load_tavily_api_key(&conn)
            .expect("load first key")
            .as_deref(),
        Some("tvly-test-key-123456")
    );

    // Overwrite with a new key
    save_tavily_api_key(&conn, "tvly-rotated-key-987654").expect("overwrite key");
    assert!(has_tavily_api_key(&conn).expect("after overwrite"));
    assert_eq!(
        load_tavily_api_key(&conn)
            .expect("load overwritten")
            .as_deref(),
        Some("tvly-rotated-key-987654")
    );

    // Clear with empty/whitespace string
    save_tavily_api_key(&conn, "   ").expect("clear key");
    assert!(!has_tavily_api_key(&conn).expect("after clear"));
    assert_eq!(load_tavily_api_key(&conn).expect("load after clear"), None);
}

#[test]
fn test_parse_tavily_search_response_variants() {
    let fixture_with_answer = r#"{
        "query": "rust 1.82 release",
        "answer": "Rust 1.82.0 was released on October 17, 2024 with cargo info and Apple targets.",
        "results": [
            {
                "title": "Announcing Rust 1.82.0",
                "url": "https://blog.rust-lang.org/2024/10/17/Rust-1.82.0.html",
                "content": "The Rust team is happy to announce a new version of Rust, 1.82.0.",
                "published_date": "2024-10-17"
            },
            {
                "title": "Rust Releases",
                "url": "https://releases.rs/docs/1.82.0/",
                "content": "Full changelog for Rust 1.82.0."
            },
            {
                "title": "Third Result Should Be Clamped",
                "url": "https://example.com/third",
                "content": "Clamped by max_results = 2"
            }
        ]
    }"#;

    let items =
        parse_tavily_search_response(fixture_with_answer, 2).expect("valid tavily json must parse");
    assert_eq!(items.len(), 3, "1 answer + 2 clamped results");
    assert_eq!(items[0].is_answer, Some(true));
    assert_eq!(items[0].provider.as_deref(), Some("tavily"));
    assert!(items[0].snippet.contains("Rust 1.82.0"));
    assert_eq!(items[1].is_answer, Some(false));
    assert_eq!(items[1].published_date.as_deref(), Some("2024-10-17"));
    assert_eq!(items[1].provider.as_deref(), Some("tavily"));
    assert_eq!(items[2].published_date, None);

    // Without answer
    let fixture_no_answer = r#"{
        "results": [
            { "title": "Docs", "url": "https://docs.rs", "content": "Rust docs" }
        ]
    }"#;
    let items_no_ans =
        parse_tavily_search_response(fixture_no_answer, 5).expect("no-answer json must parse");
    assert_eq!(items_no_ans.len(), 1);
    assert_eq!(items_no_ans[0].is_answer, Some(false));

    // Empty results
    let fixture_empty = r#"{ "answer": "   ", "results": [] }"#;
    let items_empty =
        parse_tavily_search_response(fixture_empty, 5).expect("empty results must parse");
    assert!(items_empty.is_empty());

    // Invalid JSON
    assert!(parse_tavily_search_response("{not valid json", 5).is_err());
}

#[tokio::test]
async fn test_tavily_shield_blocks_without_consent_and_logs_audit() {
    assert_eq!(
        is_allowed_web_reader_url("https://api.tavily.com/search")
            .expect("api.tavily.com must be allowed by SSRF guard"),
        TAVILY_HOST
    );

    let tmp = tempdir().expect("tempdir must create");
    let db = DatabaseManager::init(tmp.path().to_path_buf()).expect("db init must succeed");
    {
        let conn = db.get_global_conn().expect("global conn");
        save_tavily_api_key(&conn, "tvly-shield-test-key-001").expect("save key");
    }

    let shield = AirGappedNetworkShield::new();
    let err = search_web_readonly(&shield, &db, "tauri v2 release", 5)
        .await
        .expect_err("Tavily search without consent must be blocked by Air-Gapped Shield");
    assert!(err.contains("BLOCKED_BY_AIR_GAPPED_SHIELD"));
    assert!(err.contains(TAVILY_HOST));

    let conn = db.get_global_conn().expect("global conn");
    let logs = get_audit_log(&conn, 10).expect("audit log must read");
    assert_eq!(
        logs.len(),
        1,
        "NO_USER_CONSENT must never trigger DuckDuckGo/fallback requests"
    );
    assert!(logs.iter().any(|e| {
        e.domain == TAVILY_HOST
            && e.action == "web_search"
            && !e.allowed
            && e.reason.as_deref() == Some("NO_USER_CONSENT")
    }));
    assert!(!logs.iter().any(|e| e.domain == DUCKDUCKGO_HOST));
}

#[test]
fn test_classify_tavily_http_401_invalid_key_and_redaction() {
    let secret = "tvly-super-secret-401-key";
    let body = r#"{"detail":{"error":"Unauthorized: missing or invalid API key."}}"#;
    let info = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 401,
        via_header: None,
        x_cache_header: None,
        content_type: Some("application/json"),
        body,
        api_key_to_redact: secret,
    });
    assert_eq!(info.audit_reason, "HTTP_401_INVALID_KEY");
    assert!(!info.allow_fallback);
    assert!(info.user_message.contains("HTTP 401"));
    assert!(info
        .user_message
        .contains("Проверьте API-ключ в Model Hub → Web-поиск"));
    assert!(info
        .user_message
        .contains("Unauthorized: missing or invalid API key."));

    // Key embedded inside 401 detail must be redacted
    let leaky_body = format!(r#"{{"detail":"Invalid key {secret} provided"}}"#);
    let redacted_info = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 401,
        via_header: None,
        x_cache_header: None,
        content_type: Some("application/json"),
        body: &leaky_body,
        api_key_to_redact: secret,
    });
    assert!(!redacted_info.user_message.contains(secret));
    assert!(redacted_info.user_message.contains("***"));
}

#[test]
fn test_classify_tavily_http_403_cloudfront_waf_and_geo() {
    let html_body = r#"
        <!DOCTYPE HTML>
        <html><head><title>ERROR: The request could not be satisfied</title></head>
        <body><h1>403 ERROR</h1><p>Generated by cloudfront (CloudFront)</p></body></html>
    "#;
    let info = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 403,
        via_header: Some("1.1 abcdef123456.cloudfront.net (CloudFront)"),
        x_cache_header: Some("Error from cloudfront"),
        content_type: Some("text/html"),
        body: html_body,
        api_key_to_redact: "tvly-key-must-stay-saved",
    });
    assert_eq!(info.audit_reason, "HTTP_403_GEO_OR_WAF");
    assert!(info.allow_fallback);
    assert!(info.user_message.contains("заблокирован по IP/региону"));
    assert!(info.user_message.contains("сохранён и НЕ удалён"));
    assert!(info.user_message.contains("VPN"));

    // Empty body 403 without JSON detail also maps to GEO/WAF with fallback
    let empty_403 = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 403,
        via_header: None,
        x_cache_header: None,
        content_type: None,
        body: "",
        api_key_to_redact: "tvly-key",
    });
    assert_eq!(empty_403.audit_reason, "HTTP_403_GEO_OR_WAF");
    assert!(empty_403.allow_fallback);
}

#[test]
fn test_classify_tavily_http_403_tavily_json_quota_and_redaction() {
    let secret = "tvly-secret-quota-key-999";
    let body = format!(
        r#"{{"detail":{{"error":"Monthly quota exceeded for key {secret}; upgrade your plan."}}}}"#
    );
    let info = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 403,
        via_header: None,
        x_cache_header: None,
        content_type: Some("application/json"),
        body: &body,
        api_key_to_redact: secret,
    });
    assert_eq!(info.audit_reason, "HTTP_403_TAVILY_BLOCKED");
    assert!(info.allow_fallback);
    assert!(info
        .user_message
        .contains("Monthly quota exceeded for key ***"));
    assert!(!info.user_message.contains(secret));
    assert!(info.user_message.contains("сохранён и НЕ удалён"));

    // Multi-byte UTF-8 detail longer than 180 chars must truncate safely without panic
    let long_cyrillic = "Лимит ".repeat(50);
    let long_body = format!(r#"{{"detail":"{long_cyrillic}"}}"#);
    let long_info = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 403,
        via_header: None,
        x_cache_header: None,
        content_type: Some("application/json"),
        body: &long_body,
        api_key_to_redact: "",
    });
    assert_eq!(long_info.audit_reason, "HTTP_403_TAVILY_BLOCKED");
    assert!(long_info.allow_fallback);
    assert!(long_info.user_message.chars().count() < long_cyrillic.chars().count());
}

#[test]
fn test_classify_tavily_http_403_invalid_key_blocks_fallback() {
    let body = r#"{"detail":"Invalid API key"}"#;
    let info = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 403,
        via_header: None,
        x_cache_header: None,
        content_type: Some("application/json"),
        body,
        api_key_to_redact: "tvly-bad-key",
    });
    assert_eq!(info.audit_reason, "HTTP_403_INVALID_KEY");
    assert!(!info.allow_fallback);
    assert!(info.user_message.contains("HTTP 403"));
    assert!(info.user_message.contains("Invalid API key"));
    assert!(info
        .user_message
        .contains("Проверьте API-ключ в Model Hub → Web-поиск"));

    let revoked_body = r#"{"detail":{"error":"API token has been revoked"}}"#;
    let revoked_info = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 403,
        via_header: None,
        x_cache_header: None,
        content_type: Some("application/json"),
        body: revoked_body,
        api_key_to_redact: "tvly-revoked",
    });
    assert_eq!(revoked_info.audit_reason, "HTTP_403_INVALID_KEY");
    assert!(!revoked_info.allow_fallback);
}

#[test]
fn test_classify_tavily_http_403_behind_cloudfront_origin_json() {
    // CloudFront always attaches Via + X-Cache: Error from cloudfront on origin 4xx JSON responses.
    let invalid_key = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 403,
        via_header: Some("1.1 abc.cloudfront.net (CloudFront)"),
        x_cache_header: Some("Error from cloudfront"),
        content_type: Some("application/json"),
        body: r#"{"detail":{"error":"Invalid API key"}}"#,
        api_key_to_redact: "tvly-origin-bad",
    });
    assert_eq!(invalid_key.audit_reason, "HTTP_403_INVALID_KEY");
    assert!(!invalid_key.allow_fallback);

    let quota_exceeded = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 403,
        via_header: Some("1.1 abc.cloudfront.net (CloudFront)"),
        x_cache_header: Some("Error from cloudfront"),
        content_type: Some("application/json"),
        body: r#"{"detail":{"error":"Monthly quota exceeded"}}"#,
        api_key_to_redact: "tvly-origin-quota",
    });
    assert_eq!(quota_exceeded.audit_reason, "HTTP_403_TAVILY_BLOCKED");
    assert!(quota_exceeded.allow_fallback);

    // "Access denied: invalid API key" must prioritize invalid-key classification over WAF/geo.
    let access_denied_invalid_key = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 403,
        via_header: Some("1.1 abc.cloudfront.net (CloudFront)"),
        x_cache_header: Some("Error from cloudfront"),
        content_type: Some("application/json"),
        body: r#"{"detail":{"error":"Access denied: invalid API key"}}"#,
        api_key_to_redact: "tvly-denied-bad",
    });
    assert_eq!(
        access_denied_invalid_key.audit_reason,
        "HTTP_403_INVALID_KEY"
    );
    assert!(!access_denied_invalid_key.allow_fallback);
}

#[test]
fn test_tavily_send_error_blocks_ssrf_redirect_and_redacts_trimmed_key() {
    #[derive(Debug)]
    struct InnerShieldError(&'static str);
    impl std::fmt::Display for InnerShieldError {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str(self.0)
        }
    }
    impl std::error::Error for InnerShieldError {}

    #[derive(Debug)]
    struct OuterTransportError {
        msg: String,
        source: Option<InnerShieldError>,
    }
    impl std::fmt::Display for OuterTransportError {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str(&self.msg)
        }
    }
    impl std::error::Error for OuterTransportError {
        fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
            self.source
                .as_ref()
                .map(|s| s as &(dyn std::error::Error + 'static))
        }
    }

    let padded_key = "  tvly-padded-secret-777  ";

    // Nested source() containing BLOCKED_BY_AIR_GAPPED_SHIELD must block fallback
    let shield_chain = OuterTransportError {
        msg: "error following redirect for key tvly-padded-secret-777".to_string(),
        source: Some(InnerShieldError(
            "BLOCKED_BY_AIR_GAPPED_SHIELD: редирект на неавторизованный хост 'evil.example'",
        )),
    };
    assert!(is_shield_or_ssrf_error(&shield_chain));
    let (reason, failure) = classify_tavily_send_error(&shield_chain, false, padded_key);
    assert_eq!(reason, "SSRF_REDIRECT_BLOCKED");
    assert!(!failure.allow_fallback);
    assert!(!failure.message.contains("tvly-padded-secret-777"));
    assert!(failure.message.contains("***"));

    // Explicit reqwest redirect flag also blocks fallback
    let redirect_err = OuterTransportError {
        msg: "too many redirects".to_string(),
        source: None,
    };
    let (redir_reason, redir_failure) = classify_tavily_send_error(&redirect_err, true, padded_key);
    assert_eq!(redir_reason, "SSRF_REDIRECT_BLOCKED");
    assert!(!redir_failure.allow_fallback);

    // Ordinary network timeout/reset allows fallback and redacts key
    let transient_err = OuterTransportError {
        msg: "connection reset while sending tvly-padded-secret-777".to_string(),
        source: None,
    };
    assert!(!is_shield_or_ssrf_error(&transient_err));
    let (net_reason, net_failure) = classify_tavily_send_error(&transient_err, false, padded_key);
    assert_eq!(net_reason, "HTTP_REQUEST_ERROR");
    assert!(net_failure.allow_fallback);
    assert!(!net_failure.message.contains("tvly-padded-secret-777"));
    assert!(net_failure.message.contains("***"));

    // Whitespace-only key must not corrupt message text
    assert_eq!(redact_api_key("keep   spaces", "   "), "keep   spaces");
    assert_eq!(
        redact_api_key("raw  tvly-k  and trimmed tvly-k", "  tvly-k  "),
        "raw***and trimmed ***"
    );
}

#[test]
fn test_classify_tavily_http_429_432_5xx_and_400() {
    let rate_limit = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 429,
        via_header: None,
        x_cache_header: None,
        content_type: None,
        body: "",
        api_key_to_redact: "",
    });
    assert_eq!(rate_limit.audit_reason, "HTTP_429_RATE_LIMIT");
    assert!(rate_limit.allow_fallback);
    assert!(rate_limit.user_message.contains("HTTP 429"));
    assert!(rate_limit.user_message.contains("ключ сохранён"));

    let quota_limit = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 432,
        via_header: None,
        x_cache_header: None,
        content_type: None,
        body: "",
        api_key_to_redact: "",
    });
    assert_eq!(quota_limit.audit_reason, "HTTP_432_QUOTA_LIMIT");
    assert!(quota_limit.allow_fallback);
    assert!(quota_limit.user_message.contains("HTTP 432"));
    assert!(quota_limit.user_message.contains("ключ сохранён"));

    let bad_gateway = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 502,
        via_header: None,
        x_cache_header: None,
        content_type: None,
        body: "",
        api_key_to_redact: "",
    });
    assert_eq!(bad_gateway.audit_reason, "HTTP_502");
    assert!(bad_gateway.allow_fallback);
    assert!(bad_gateway.user_message.contains("HTTP 502"));

    let bad_request = classify_tavily_http_error(&TavilyHttpErrorContext {
        status_code: 400,
        via_header: None,
        x_cache_header: None,
        content_type: None,
        body: "",
        api_key_to_redact: "",
    });
    assert_eq!(bad_request.audit_reason, "HTTP_400");
    assert!(!bad_request.allow_fallback);
    assert!(bad_request.user_message.contains("HTTP 400"));
}
