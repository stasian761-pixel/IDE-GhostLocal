use localghost_core::inference::sidecar::{LlamaServerConfig, LlamaSidecarSupervisor};
use localghost_core::inference::vulkan_client::{InferenceRequest, StreamTokenChunk};

#[test]
fn test_llama_server_config_defaults_for_rx580() {
    let config = LlamaServerConfig::default();
    assert_eq!(
        config.n_gpu_layers, 28,
        "Must offload 28 layers for AMD RX 580 8GB"
    );
    assert_eq!(config.ctx_size, 16384, "Context size must be 16k tokens");
    assert_eq!(config.batch_size, 512, "Batch size must be 512");
    assert_eq!(
        config.threads, 10,
        "Threads must match 10 physical cores of Xeon E5-2630 v4"
    );
    assert_eq!(
        config.cache_type_k, "q8_0",
        "KV cache K must be quantized to q8_0"
    );
    assert_eq!(
        config.cache_type_v, "q8_0",
        "KV cache V must be quantized to q8_0"
    );
    assert_eq!(
        config.host, "127.0.0.1",
        "Must bind strictly to loopback interface"
    );

    let args = config.build_args();
    assert!(args.contains(&"-ngl".to_string()));
    assert!(args.contains(&"28".to_string()));
    assert!(args.contains(&"-c".to_string()));
    assert!(args.contains(&"16384".to_string()));
    assert!(args.contains(&"-t".to_string()));
    assert!(args.contains(&"10".to_string()));
    assert!(args.contains(&"--cont-batching".to_string()));
    assert!(args.contains(&"--cont-batching".to_string()));
}

#[test]
fn test_parse_health_response_variants() {
    assert!(LlamaSidecarSupervisor::parse_health_response(
        r#"{"status":"ok"}"#
    ));
    assert!(LlamaSidecarSupervisor::parse_health_response(
        r#"{"status":"ready"}"#
    ));
    assert!(!LlamaSidecarSupervisor::parse_health_response(
        r#"{"status":"loading model"}"#
    ));
    assert!(LlamaSidecarSupervisor::parse_health_response("ok"));
    assert!(LlamaSidecarSupervisor::parse_health_response("OK\n"));

    assert!(!LlamaSidecarSupervisor::parse_health_response(
        r#"{"status":"error"}"#
    ));
    assert!(!LlamaSidecarSupervisor::parse_health_response(
        r#"{"error":"failed to load weights"}"#
    ));
    assert!(!LlamaSidecarSupervisor::parse_health_response("failed"));
    assert!(!LlamaSidecarSupervisor::parse_health_response(""));
}

#[tokio::test]
async fn test_supervisor_initial_status_and_lifecycle() {
    let config = LlamaServerConfig::default();
    let supervisor = LlamaSidecarSupervisor::new(config.clone(), None)
        .expect("Failed to create supervisor without JobObject in test");

    let status = supervisor.get_status().await;
    assert!(!status.is_running, "Sidecar must not be running initially");
    assert_eq!(status.host, "127.0.0.1");
    assert_eq!(status.port, 11434);
    assert_eq!(status.n_gpu_layers, 28);
    assert_eq!(status.ctx_size, 16384);

    let current_cfg = supervisor.get_config().await;
    assert_eq!(current_cfg.port, 11434);
}

#[test]
fn test_inference_request_defaults() {
    let req = InferenceRequest::default();
    assert_eq!(req.max_tokens, 512);
    assert!(req.temperature > 0.0);
    assert!(!req.prompt.is_empty());
}

#[test]
fn test_stream_token_chunk_serialization() {
    let chunk = StreamTokenChunk {
        token: "fn".to_string(),
        is_finished: false,
        tokens_per_second: 28.5,
    };

    let json = serde_json::to_string(&chunk).expect("Serialization failed");
    assert!(json.contains(r#""token":"fn""#));
    assert!(json.contains(r#""isFinished":false"#));
    assert!(json.contains(r#""tokensPerSecond":28.5"#));
}
