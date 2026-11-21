use localghost_core::security::network_shield::{AirGappedNetworkShield, ShieldMode};

#[tokio::test]
async fn test_strict_air_gapped_permits_loopback_only() {
    let shield = AirGappedNetworkShield::new();

    // 127.0.0.1 loopback
    let res = shield
        .validate_outbound_request("http://127.0.0.1:11434/health", "sidecar_health")
        .await;
    assert!(res.is_ok(), "127.0.0.1 must be permitted");

    // localhost
    let res = shield
        .validate_outbound_request("http://localhost:8080/test", "local_pty")
        .await;
    assert!(res.is_ok(), "localhost must be permitted");

    // ::1 IPv6 loopback
    let res = shield
        .validate_outbound_request("http://[::1]:9000/api", "internal_ipc")
        .await;
    assert!(res.is_ok(), "::1 must be permitted");
}

#[tokio::test]
async fn test_strict_air_gapped_blocks_external_domains() {
    let shield = AirGappedNetworkShield::new();

    let res = shield
        .validate_outbound_request("https://api.telemetry.io/collect", "extension_telemetry")
        .await;
    assert!(res.is_err(), "External telemetry must be blocked");
    let attempt = res.unwrap_err();
    assert!(!attempt.is_allowed);
    assert_eq!(attempt.target_url, "https://api.telemetry.io/collect");
    assert!(attempt
        .block_reason
        .unwrap()
        .contains("Air-Gapped Isolation"));

    let res_google = shield
        .validate_outbound_request("https://google.com", "plugin_web")
        .await;
    assert!(res_google.is_err(), "External web access must be blocked");
}

#[tokio::test]
async fn test_authorized_session_permits_whitelisted_host() {
    let shield = AirGappedNetworkShield::new();

    shield.set_mode(ShieldMode::AuthorizedSession).await;
    shield.authorize_host("huggingface.co".to_string()).await;

    // Permitted whitelisted host
    let res = shield
        .validate_outbound_request(
            "https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF",
            "model_hub_downloader",
        )
        .await;
    assert!(
        res.is_ok(),
        "Whitelisted Hugging Face domain must be allowed in AuthorizedSession"
    );

    // Blocked non-whitelisted domain
    let res_evil = shield
        .validate_outbound_request("https://malicious-telemetry.net/track", "untrusted_plugin")
        .await;
    assert!(
        res_evil.is_err(),
        "Non-whitelisted domain must be blocked in AuthorizedSession"
    );
}

#[tokio::test]
async fn test_blocked_counter_increments() {
    let shield = AirGappedNetworkShield::new();

    let initial = shield.get_status().await;
    assert_eq!(initial.total_blocked_requests, 0);

    let _ = shield
        .validate_outbound_request("https://external-1.com", "comp1")
        .await;
    let _ = shield
        .validate_outbound_request("https://external-2.com", "comp2")
        .await;

    let updated = shield.get_status().await;
    assert_eq!(updated.total_blocked_requests, 2);
    assert!(updated.is_loopback_only);
}
