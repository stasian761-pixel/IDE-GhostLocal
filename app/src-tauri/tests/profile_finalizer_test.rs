use localghost_core::hardware::profile_finalizer::{
    FinalBenchmarkMetrics, FinalHardwareProfile, FinalInferenceConfig, HardwareProfileFinalizer,
    HardwareSpecsRecord,
};
use localghost_core::storage::db_manager::DatabaseManager;
use std::path::PathBuf;

fn create_temp_test_dir(test_name: &str) -> PathBuf {
    let base = std::env::temp_dir();
    let unique = format!(
        "localghost_finalizer_test_{}_{}",
        test_name,
        uuid::Uuid::new_v4()
    );
    let path = base.join(unique);
    std::fs::create_dir_all(&path).expect("Failed to create temp test directory");
    path
}

fn sample_profile() -> FinalHardwareProfile {
    FinalHardwareProfile {
        profile_id: "prof-test-rx580-001".to_string(),
        created_at: "2026-11-21T15:30:00Z".to_string(),
        hardware: HardwareSpecsRecord {
            gpu_name: "AMD Radeon RX 580 2048SP".to_string(),
            vram_total_mb: 8192,
            vulkan_driver_version: "1.3.268".to_string(),
            cpu_brand: "Intel(R) Xeon(R) CPU E5-2630 v4 @ 2.20GHz".to_string(),
            cpu_cores_physical: 10,
            cpu_has_avx2: true,
            total_ram_mb: 24576,
        },
        inference_config: FinalInferenceConfig {
            active_model_code: "qwen2.5-coder-7b".to_string(),
            model_file_path: "models/qwen2.5-coder-7b-instruct-q4_k_m.gguf".to_string(),
            offload_layers: 28,
            context_size: 16384,
            kv_cache_quant: "q8_0".to_string(),
            threads: 10,
        },
        benchmark_metrics: FinalBenchmarkMetrics {
            eval_tokens_per_sec: 29.4,
            ttft_ms: 480,
            peak_vram_mb: 7120,
        },
        is_air_gapped_enforced: true,
    }
}

#[test]
fn test_profile_serialization_roundtrip() {
    let profile = sample_profile();
    let json = serde_json::to_string_pretty(&profile).expect("Serialization failed");
    assert!(json.contains("AMD Radeon RX 580 2048SP"));
    assert!(json.contains("qwen2.5-coder-7b"));
    assert!(json.contains("29.4"));

    let deserialized: FinalHardwareProfile =
        serde_json::from_str(&json).expect("Deserialization failed");
    assert_eq!(profile, deserialized);
}

#[test]
fn test_atomic_finalize_and_load() {
    let temp_dir = create_temp_test_dir("atomic_finalize");
    let profile = sample_profile();

    let result_path = HardwareProfileFinalizer::finalize(&temp_dir, &profile);
    assert!(result_path.is_ok(), "Finalize failed: {:?}", result_path);

    let path = result_path.unwrap();
    assert!(path.exists());
    assert_eq!(
        path.file_name().unwrap(),
        HardwareProfileFinalizer::PROFILE_FILENAME
    );

    // Verify loading from disk
    let loaded = HardwareProfileFinalizer::load_profile(&temp_dir)
        .expect("Load profile failed")
        .expect("Profile should exist");

    assert_eq!(loaded.profile_id, "prof-test-rx580-001");
    assert_eq!(loaded.hardware.gpu_name, "AMD Radeon RX 580 2048SP");
    assert_eq!(loaded.benchmark_metrics.eval_tokens_per_sec, 29.4);
    assert!(loaded.is_air_gapped_enforced);

    let _ = std::fs::remove_dir_all(&temp_dir);
}

#[test]
fn test_atomic_overwrite_resilience() {
    let temp_dir = create_temp_test_dir("overwrite_resilience");
    let mut profile = sample_profile();

    HardwareProfileFinalizer::finalize(&temp_dir, &profile).expect("First finalize failed");

    // Update metrics and overwrite
    profile.benchmark_metrics.eval_tokens_per_sec = 33.1;
    profile.inference_config.offload_layers = 28;

    HardwareProfileFinalizer::finalize(&temp_dir, &profile).expect("Second finalize failed");

    let loaded = HardwareProfileFinalizer::load_profile(&temp_dir)
        .expect("Load failed")
        .expect("Profile should exist");

    assert_eq!(loaded.benchmark_metrics.eval_tokens_per_sec, 33.1);

    // Verify no stray .tmp files left in the directory
    let entries: Vec<_> = std::fs::read_dir(&temp_dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .collect();
    assert_eq!(entries.len(), 1, "Only hardware_profile.json should remain");

    let _ = std::fs::remove_dir_all(&temp_dir);
}

#[test]
fn test_database_persistence_wizard_completed() {
    let temp_dir = create_temp_test_dir("db_wizard_persistence");
    let db_manager = DatabaseManager::init(temp_dir.clone()).expect("DatabaseManager init failed");
    let conn = db_manager
        .get_global_conn()
        .expect("Failed to get global conn");

    // Upsert app_settings wizard_completed
    conn.execute(
        "INSERT INTO app_settings (id, user_id, setting_key, setting_value, created_at, updated_at)
         VALUES ('setting-wizard-completed', 'usr-default', 'wizard_completed', 'true', datetime('now'), datetime('now'))
         ON CONFLICT(id) DO UPDATE SET setting_value = 'true', updated_at = datetime('now')",
        [],
    )
    .expect("Failed to set wizard_completed in app_settings");

    // Verify setting value
    let val: String = conn
        .query_row(
            "SELECT setting_value FROM app_settings WHERE setting_key = 'wizard_completed'",
            [],
            |r| r.get(0),
        )
        .expect("Query wizard_completed failed");
    assert_eq!(val, "true");

    // Upsert hardware profile
    let profile = sample_profile();
    conn.execute(
        "INSERT INTO hardware_profiles (
            id, user_id, profile_name, gpu_name, gpu_vram_total_mb,
            gpu_backend, cpu_threads_recommended, optimal_layers_offload,
            tokens_per_second_smoke, created_at, updated_at
        ) VALUES (?1, 'usr-default', 'Auto Profile RX 580', ?2, ?3, 'vulkan', ?4, ?5, ?6, datetime('now'), datetime('now'))
        ON CONFLICT(id) DO UPDATE SET
            gpu_name = excluded.gpu_name,
            gpu_vram_total_mb = excluded.gpu_vram_total_mb,
            cpu_threads_recommended = excluded.cpu_threads_recommended,
            optimal_layers_offload = excluded.optimal_layers_offload,
            tokens_per_second_smoke = excluded.tokens_per_second_smoke,
            updated_at = datetime('now')",
        rusqlite::params![
            profile.profile_id,
            profile.hardware.gpu_name,
            profile.hardware.vram_total_mb as i64,
            profile.inference_config.threads as i64,
            profile.inference_config.offload_layers as i64,
            profile.benchmark_metrics.eval_tokens_per_sec,
        ],
    )
    .expect("Failed to insert hardware profile");

    let loaded_tps: f64 = conn
        .query_row(
            "SELECT tokens_per_second_smoke FROM hardware_profiles WHERE id = ?1",
            rusqlite::params![profile.profile_id],
            |r| r.get(0),
        )
        .expect("Query profile failed");
    assert_eq!(loaded_tps, 29.4);

    let _ = std::fs::remove_dir_all(&temp_dir);
}
