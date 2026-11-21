use localghost_core::benchmark::smoke_engine::LiveSmokeBenchmarkEngine;
use localghost_core::storage::db_manager::DatabaseManager;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

fn create_temp_test_dir(test_name: &str) -> PathBuf {
    let base = std::env::temp_dir();
    let unique = format!(
        "localghost_smoke_test_{}_{}",
        test_name,
        uuid::Uuid::new_v4()
    );
    let path = base.join(unique);
    std::fs::create_dir_all(&path).expect("Failed to create temp test directory");
    path
}

#[test]
fn test_parse_sse_delta() {
    let line1 = r#"data: {"choices":[{"delta":{"content":"fn"}}]}"#;
    assert_eq!(
        LiveSmokeBenchmarkEngine::parse_sse_delta(line1),
        Some("fn".to_string())
    );

    let line2 = r#"data: {"choices":[{"delta":{"content":" merge_sort"}}]}"#;
    assert_eq!(
        LiveSmokeBenchmarkEngine::parse_sse_delta(line2),
        Some(" merge_sort".to_string())
    );

    let line_done = "data: [DONE]";
    assert_eq!(LiveSmokeBenchmarkEngine::parse_sse_delta(line_done), None);

    let line_empty = "   ";
    assert_eq!(LiveSmokeBenchmarkEngine::parse_sse_delta(line_empty), None);

    let line_invalid = "event: ping";
    assert_eq!(
        LiveSmokeBenchmarkEngine::parse_sse_delta(line_invalid),
        None
    );
}

#[test]
fn test_evaluate_report_sla_pass() {
    // 256 tokens in ~8.8s -> ~29.0 t/s with 450ms TTFT
    let start_simulated = Instant::now() - Duration::from_millis(9200);
    let first_token_simulated = Some(start_simulated + Duration::from_millis(450));

    let report = LiveSmokeBenchmarkEngine::evaluate_report(
        start_simulated,
        first_token_simulated,
        256,
        7120,
    );

    assert!(report.is_passed);
    assert_eq!(report.ttft_ms, 450);
    assert!(report.tokens_per_second >= 25.0);
    assert_eq!(report.peak_vram_mb, 7120);
    assert!(report.verdict_message.contains("норматив выполнен"));
}

#[test]
fn test_evaluate_report_sla_fail_low_tps() {
    // 50 tokens in 5s -> 10 t/s (below 22 t/s)
    let start = Instant::now() - Duration::from_millis(5000);
    let first_token = Some(start + Duration::from_millis(400));

    let report = LiveSmokeBenchmarkEngine::evaluate_report(start, first_token, 50, 7120);

    assert!(!report.is_passed, "Low TPS (< 22) must fail benchmark SLA");
    assert!(report.verdict_message.contains("ниже нормы"));
}

#[test]
fn test_evaluate_report_sla_fail_high_ttft() {
    // 100 tokens in 4s with 1200ms TTFT (> 800ms)
    let start = Instant::now() - Duration::from_millis(4000);
    let first_token = Some(start + Duration::from_millis(1200));

    let report = LiveSmokeBenchmarkEngine::evaluate_report(start, first_token, 100, 7120);

    assert!(
        !report.is_passed,
        "High TTFT (> 800ms) must fail benchmark SLA"
    );
    assert!(report.verdict_message.contains("превышает порог"));
}

#[tokio::test]
async fn test_synthetic_benchmark_execution() {
    let emitted_tokens = Arc::new(AtomicU32::new(0));
    let emitted_tokens_clone = emitted_tokens.clone();

    let report = LiveSmokeBenchmarkEngine::run_synthetic_benchmark(30.0, 25, 50, move |point| {
        emitted_tokens_clone.fetch_add(1, Ordering::SeqCst);
        assert!(point.vram_used_mb > 0);
        assert!(!point.latest_token.is_empty());
    })
    .await;

    assert_eq!(emitted_tokens.load(Ordering::SeqCst), 25);
    assert_eq!(report.completion_tokens, 25);
    assert_eq!(report.peak_vram_mb, 7120);
}

#[test]
fn test_sqlite_benchmark_persistence() {
    let temp_dir = create_temp_test_dir("db_benchmark");
    let db_manager = DatabaseManager::init(temp_dir.clone()).expect("DatabaseManager init failed");
    let conn = db_manager
        .get_global_conn()
        .expect("Failed to get global conn");

    // Seed hardware_profiles
    conn.execute(
        "INSERT INTO hardware_profiles (
            id, user_id, profile_name, gpu_name, gpu_vram_total_mb,
            gpu_backend, cpu_threads_recommended, optimal_layers_offload,
            tokens_per_second_smoke, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, datetime('now'), datetime('now'))",
        rusqlite::params![
            "prof-bench-1",
            "usr-default",
            "AMD RX 580 Profile",
            "AMD Radeon RX 580",
            8192,
            "vulkan",
            10,
            28,
            0.0,
        ],
    )
    .expect("Failed to insert hardware profile");

    // Update with smoke benchmark TPS
    let measured_tps = 29.4;
    conn.execute(
        "UPDATE hardware_profiles 
         SET tokens_per_second_smoke = ?1, updated_at = datetime('now')
         WHERE id = (SELECT id FROM hardware_profiles ORDER BY created_at DESC LIMIT 1)",
        rusqlite::params![measured_tps],
    )
    .expect("Failed to update hardware profile");

    // Insert into usage_events
    let event_id = uuid::Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO usage_events (
            id, user_id, project_id, event_type, model_version,
            tokens_input, tokens_output, processing_ms, cost_micros,
            created_at, updated_at
        ) VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, 0, datetime('now'), datetime('now'))",
        rusqlite::params![
            event_id,
            "usr-default",
            "smoke_benchmark",
            "Qwen2.5-Coder-7B-Instruct",
            38,
            256,
            8700,
        ],
    )
    .expect("Failed to insert usage event");

    // Verify row
    let tps_result: f64 = conn
        .query_row(
            "SELECT tokens_per_second_smoke FROM hardware_profiles WHERE id = 'prof-bench-1'",
            [],
            |r| r.get(0),
        )
        .expect("Query failed");
    assert!((tps_result - 29.4).abs() < 0.001);

    let event_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM usage_events WHERE event_type = 'smoke_benchmark'",
            [],
            |r| r.get(0),
        )
        .expect("Query count failed");
    assert_eq!(event_count, 1);

    let _ = std::fs::remove_dir_all(&temp_dir);
}
