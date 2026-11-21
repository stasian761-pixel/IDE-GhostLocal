use localghost_core::hardware::vram_calculator::{
    ModelArchitectureSpecs, VramCalculationInput, VramCalculator, VramSafetyStatus,
};
use localghost_core::storage::db_manager::DatabaseManager;
use std::path::PathBuf;
use std::time::Instant;

fn create_temp_test_dir(test_name: &str) -> PathBuf {
    let base = std::env::temp_dir();
    let unique = format!(
        "localghost_vram_test_{}_{}",
        test_name,
        uuid::Uuid::new_v4()
    );
    let path = base.join(unique);
    std::fs::create_dir_all(&path).expect("Failed to create temp test directory");
    path
}

#[test]
fn test_vram_calculation_qwen_7b_safe() {
    let specs = ModelArchitectureSpecs {
        name: "Qwen2.5-Coder-7B".to_string(),
        total_layers: 28,
        hidden_size: 3584,
        num_attention_heads: 28,
        num_kv_heads: 4,
        weight_size_mb: 4400,
    };

    let input = VramCalculationInput {
        model_specs: specs,
        offloaded_layers: 28,
        context_size: 16384,
        kv_cache_quant: "q8_0".to_string(),
        total_vram_mb: 8192,
    };

    let result = VramCalculator::calculate(&input);

    assert!(
        result.is_safe,
        "Qwen 7B 28 layers with 16k context must be safe on RX 580"
    );
    assert_eq!(result.safety_status, VramSafetyStatus::Safe);
    assert_eq!(result.weights_vram_mb, 4400);
    assert_eq!(result.base_os_vram_mb, 450);
    assert_eq!(result.compute_scratch_vram_mb, 250);
    assert!(
        result.total_estimated_vram_mb <= 7000,
        "Total estimated VRAM must be <= 7000 MB, got {}",
        result.total_estimated_vram_mb
    );
    assert!(
        result.safety_margin_mb > 1192,
        "Safety margin should be ample for 8GB VRAM"
    );
    assert_eq!(result.recommended_layers, 28);
}

#[test]
fn test_vram_calculation_qwen_7b_danger_oom() {
    let specs = ModelArchitectureSpecs {
        name: "Qwen2.5-Coder-7B-Heavy".to_string(),
        total_layers: 28,
        hidden_size: 3584,
        num_attention_heads: 28,
        num_kv_heads: 4,
        weight_size_mb: 5120, // Q5_K_M heavy
    };

    let input = VramCalculationInput {
        model_specs: specs,
        offloaded_layers: 28,
        context_size: 32768,               // Huge 32k context
        kv_cache_quant: "f16".to_string(), // Unquantized f16 KV cache (2 bytes)
        total_vram_mb: 8192,
    };

    let result = VramCalculator::calculate(&input);

    assert!(
        !result.is_safe,
        "Unquantized 32k context on heavy 7B should trigger OOM Safeguard"
    );
    assert_eq!(result.safety_status, VramSafetyStatus::DangerOom);
    assert!(
        result.total_estimated_vram_mb > 7400,
        "Total estimated VRAM must exceed 7400 MB safe threshold, got {}",
        result.total_estimated_vram_mb
    );
}

#[test]
fn test_optimal_layers_for_qwen_14b_hybrid() {
    let specs = ModelArchitectureSpecs {
        name: "Qwen2.5-Coder-14B".to_string(),
        total_layers: 48,
        hidden_size: 5120,
        num_attention_heads: 40,
        num_kv_heads: 8,
        weight_size_mb: 9200,
    };

    // Full 48 layers would overflow VRAM
    let input_full = VramCalculationInput {
        model_specs: specs.clone(),
        offloaded_layers: 48,
        context_size: 16384,
        kv_cache_quant: "q4_0".to_string(),
        total_vram_mb: 8192,
    };

    let result_full = VramCalculator::calculate(&input_full);
    assert!(
        !result_full.is_safe,
        "Full 48 layers for 14B model must not fit on 8GB GPU"
    );
    assert_eq!(result_full.safety_status, VramSafetyStatus::DangerOom);

    // Verify auto-tuner finds safe layer split
    let optimal_layers = VramCalculator::find_optimal_layers(&input_full);
    assert_eq!(
        optimal_layers, 30,
        "Optimal layers for 14B on RX 580 must be exactly 30 GPU layers per NFR specification"
    );

    // Verify recalculation with optimal layers is safe
    let mut input_optimal = input_full.clone();
    input_optimal.offloaded_layers = optimal_layers;
    let result_optimal = VramCalculator::calculate(&input_optimal);

    assert!(result_optimal.is_safe);
    assert!(result_optimal.total_estimated_vram_mb <= 7000);
}

#[test]
fn test_kv_cache_quantization_comparison() {
    let specs = ModelArchitectureSpecs {
        name: "Qwen2.5-Coder-7B".to_string(),
        total_layers: 28,
        hidden_size: 3584,
        num_attention_heads: 28,
        num_kv_heads: 4,
        weight_size_mb: 4400,
    };

    let base_input = VramCalculationInput {
        model_specs: specs,
        offloaded_layers: 28,
        context_size: 32768,
        kv_cache_quant: "q4_0".to_string(),
        total_vram_mb: 8192,
    };

    let res_q4 = VramCalculator::calculate(&base_input);

    let mut input_q8 = base_input.clone();
    input_q8.kv_cache_quant = "q8_0".to_string();
    let res_q8 = VramCalculator::calculate(&input_q8);

    let mut input_f16 = base_input.clone();
    input_f16.kv_cache_quant = "f16".to_string();
    let res_f16 = VramCalculator::calculate(&input_f16);

    assert!(
        res_q4.kv_cache_vram_mb < res_q8.kv_cache_vram_mb,
        "q4_0 KV cache must be smaller than q8_0 ({} < {})",
        res_q4.kv_cache_vram_mb,
        res_q8.kv_cache_vram_mb
    );
    assert!(
        res_q8.kv_cache_vram_mb < res_f16.kv_cache_vram_mb,
        "q8_0 KV cache must be smaller than f16 ({} < {})",
        res_q8.kv_cache_vram_mb,
        res_f16.kv_cache_vram_mb
    );
}

#[test]
fn test_presets_structure() {
    let presets = VramCalculator::get_recommended_presets();
    assert_eq!(presets.len(), 3, "Expected 3 default model presets");

    let rec = presets
        .iter()
        .find(|p| p.is_recommended)
        .expect("Must have one recommended preset");
    assert_eq!(rec.id, "qwen2.5-coder-7b");
    assert_eq!(rec.default_layers, 28);
    assert_eq!(rec.default_context, 16384);
}

#[test]
fn test_vram_calculation_performance_sla() {
    let specs = ModelArchitectureSpecs {
        name: "Qwen2.5-Coder-7B".to_string(),
        total_layers: 28,
        hidden_size: 3584,
        num_attention_heads: 28,
        num_kv_heads: 4,
        weight_size_mb: 4400,
    };

    let input = VramCalculationInput {
        model_specs: specs,
        offloaded_layers: 28,
        context_size: 16384,
        kv_cache_quant: "q8_0".to_string(),
        total_vram_mb: 8192,
    };

    let start = Instant::now();
    for _ in 0..1000 {
        let _ = VramCalculator::calculate(&input);
    }
    let duration = start.elapsed();

    // 1000 calculations should complete in well under 15 ms
    assert!(
        duration.as_millis() < 15,
        "1000 VRAM calculations took {:?}, exceeding 15ms SLA",
        duration
    );
}

#[test]
fn test_db_persistence_model_profile() {
    let temp_dir = create_temp_test_dir("db_model_profile");
    let db_manager = DatabaseManager::init(temp_dir.clone()).expect("DatabaseManager init failed");
    let conn = db_manager
        .get_global_conn()
        .expect("Failed to get global conn");

    // Insert new model profile
    let insert_res = conn.execute(
        "INSERT INTO model_registry (
            id, model_name, gguf_path, parameter_size, quantization,
            context_length, n_gpu_layers, is_active, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, datetime('now'), datetime('now'))",
        rusqlite::params![
            "qwen2.5-coder-7b",
            "Qwen 2.5 Coder 7B",
            "models/qwen2.5-coder-7b.gguf",
            "7B",
            "Q4_K_M",
            16384,
            28,
        ],
    );
    assert!(
        insert_res.is_ok(),
        "Insert into model_registry failed: {:?}",
        insert_res
    );

    // Verify row
    let mut stmt = conn
        .prepare("SELECT model_name, context_length, n_gpu_layers, is_active FROM model_registry WHERE id = ?1")
        .expect("Prepare select failed");
    let row = stmt.query_row(rusqlite::params!["qwen2.5-coder-7b"], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, i64>(2)?,
            r.get::<_, i64>(3)?,
        ))
    });

    assert!(row.is_ok());
    let (name, ctx, layers, is_active) = row.unwrap();
    assert_eq!(name, "Qwen 2.5 Coder 7B");
    assert_eq!(ctx, 16384);
    assert_eq!(layers, 28);
    assert_eq!(is_active, 1);

    let _ = std::fs::remove_dir_all(&temp_dir);
}
