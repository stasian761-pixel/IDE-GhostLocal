use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelArchitectureSpecs {
    pub name: String,
    pub total_layers: u32,
    pub hidden_size: u32,
    pub num_attention_heads: u32,
    pub num_kv_heads: u32,
    pub weight_size_mb: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VramCalculationInput {
    pub model_specs: ModelArchitectureSpecs,
    pub offloaded_layers: u32,
    pub context_size: u32,
    pub kv_cache_quant: String, // "f16", "q8_0", "q4_0"
    pub total_vram_mb: u64,     // 8192 MB for RX 580
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum VramSafetyStatus {
    Safe,      // <= 7000 MB (Emerald)
    Warning,   // 7001 - 7400 MB (Amber)
    DangerOom, // > 7400 MB (Rose, blocked by OOM Shield)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VramCalculationResult {
    pub base_os_vram_mb: u64,
    pub weights_vram_mb: u64,
    pub kv_cache_vram_mb: u64,
    pub compute_scratch_vram_mb: u64,
    pub total_estimated_vram_mb: u64,
    pub safety_margin_mb: i64,
    pub is_safe: bool,
    pub safety_status: VramSafetyStatus,
    pub recommended_layers: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelPreset {
    pub id: String,
    pub name: String,
    pub filename: String,
    pub specs: ModelArchitectureSpecs,
    pub default_layers: u32,
    pub default_context: u32,
    pub default_quant: String,
    pub is_recommended: bool,
    pub description: String,
    pub expected_tps: String,
}

pub struct VramCalculator;

impl VramCalculator {
    pub const OS_DWM_RESERVE_MB: u64 = 450;
    pub const SCRATCH_BUFFER_MB: u64 = 250;
    pub const RX580_SAFE_CEILING_MB: u64 = 7400; // Safe threshold (<= 90% of 8192 MB)
    pub const RX580_OPTIMAL_THRESHOLD_MB: u64 = 7000;

    /// Estimates VRAM components: (weights_mb, kv_cache_mb, total_estimated_mb)
    pub fn estimate_vram_components(
        specs: &ModelArchitectureSpecs,
        offloaded_layers: u32,
        context_size: u32,
        kv_cache_quant: &str,
    ) -> (u64, u64, u64) {
        let layers = offloaded_layers.min(specs.total_layers);

        let weights_vram_mb = specs
            .weight_size_mb
            .saturating_mul(layers as u64)
            .checked_div(specs.total_layers as u64)
            .unwrap_or(0);

        let head_dim = specs
            .hidden_size
            .checked_div(specs.num_attention_heads)
            .unwrap_or(128);

        let bytes_per_element = match kv_cache_quant {
            "q4_0" => 0.5625,
            "q8_0" => 1.0625,
            _ => 2.0, // "f16" or fallback
        };

        let kv_bytes_per_token =
            2.0 * layers as f64 * specs.num_kv_heads as f64 * head_dim as f64 * bytes_per_element;

        let kv_cache_vram_mb =
            ((kv_bytes_per_token * context_size as f64) / (1024.0 * 1024.0)).round() as u64;

        let total_estimated =
            Self::OS_DWM_RESERVE_MB + weights_vram_mb + kv_cache_vram_mb + Self::SCRATCH_BUFFER_MB;

        (weights_vram_mb, kv_cache_vram_mb, total_estimated)
    }

    /// Calculate estimated VRAM consumption based on model weights, KV-cache, and system buffers.
    pub fn calculate(input: &VramCalculationInput) -> VramCalculationResult {
        let (weights_vram_mb, kv_cache_vram_mb, total_estimated) = Self::estimate_vram_components(
            &input.model_specs,
            input.offloaded_layers,
            input.context_size,
            &input.kv_cache_quant,
        );

        let safety_margin_mb = input.total_vram_mb as i64 - total_estimated as i64;

        let (is_safe, safety_status) = if total_estimated <= Self::RX580_OPTIMAL_THRESHOLD_MB {
            (true, VramSafetyStatus::Safe)
        } else if total_estimated <= Self::RX580_SAFE_CEILING_MB {
            (true, VramSafetyStatus::Warning)
        } else {
            (false, VramSafetyStatus::DangerOom)
        };

        let recommended_layers = Self::find_optimal_layers(input);

        VramCalculationResult {
            base_os_vram_mb: Self::OS_DWM_RESERVE_MB,
            weights_vram_mb,
            kv_cache_vram_mb,
            compute_scratch_vram_mb: Self::SCRATCH_BUFFER_MB,
            total_estimated_vram_mb: total_estimated,
            safety_margin_mb,
            is_safe,
            safety_status,
            recommended_layers,
        }
    }

    /// Automatically determine maximum safe layer offload count within 7000 MB budget.
    pub fn find_optimal_layers(input: &VramCalculationInput) -> u32 {
        for l in (0..=input.model_specs.total_layers).rev() {
            let (_, _, total_estimated) = Self::estimate_vram_components(
                &input.model_specs,
                l,
                input.context_size,
                &input.kv_cache_quant,
            );
            if total_estimated <= Self::RX580_OPTIMAL_THRESHOLD_MB {
                return l;
            }
        }
        0
    }

    /// Default model presets tuned for AMD Radeon RX 580 (8GB) and Intel Xeon Broadwell.
    pub fn get_recommended_presets() -> Vec<ModelPreset> {
        vec![
            ModelPreset {
                id: "qwen2.5-coder-7b".to_string(),
                name: "Qwen2.5-Coder-7B-Instruct (Q4_K_M)".to_string(),
                filename: "qwen2.5-coder-7b-instruct-q4_k_m.gguf".to_string(),
                specs: ModelArchitectureSpecs {
                    name: "Qwen2.5-Coder-7B".to_string(),
                    total_layers: 28,
                    hidden_size: 3584,
                    num_attention_heads: 28,
                    num_kv_heads: 4,
                    weight_size_mb: 4400,
                },
                default_layers: 28,
                default_context: 16384,
                default_quant: "q8_0".to_string(),
                is_recommended: true,
                description: "Рекомендуется для AMD RX 580 (100% GPU Offload, ~30-34 т/с)"
                    .to_string(),
                expected_tps: "30-34 т/с".to_string(),
            },
            ModelPreset {
                id: "qwen2.5-coder-1.5b".to_string(),
                name: "Qwen2.5-Coder-1.5B-Instruct (Q8_0)".to_string(),
                filename: "qwen2.5-coder-1.5b-instruct-q8_0.gguf".to_string(),
                specs: ModelArchitectureSpecs {
                    name: "Qwen2.5-Coder-1.5B".to_string(),
                    total_layers: 28,
                    hidden_size: 1536,
                    num_attention_heads: 12,
                    num_kv_heads: 2,
                    weight_size_mb: 1890,
                },
                default_layers: 28,
                default_context: 32768,
                default_quant: "q8_0".to_string(),
                is_recommended: false,
                description: "Ультра-скорость и минимальная нагрузка VRAM (~65-75 т/с)".to_string(),
                expected_tps: "65-75 т/с".to_string(),
            },
            ModelPreset {
                id: "qwen2.5-coder-14b".to_string(),
                name: "Qwen2.5-Coder-14B-Instruct (Q4_K_M)".to_string(),
                filename: "qwen2.5-coder-14b-instruct-q4_k_m.gguf".to_string(),
                specs: ModelArchitectureSpecs {
                    name: "Qwen2.5-Coder-14B".to_string(),
                    total_layers: 48,
                    hidden_size: 5120,
                    num_attention_heads: 40,
                    num_kv_heads: 8,
                    weight_size_mb: 9200,
                },
                default_layers: 30, // 30 GPU / 18 CPU hybrid
                default_context: 16384,
                default_quant: "q4_0".to_string(),
                is_recommended: false,
                description: "Тяжелая модель (Гибридный оффлоад: 30 GPU / 18 CPU, ~4-7 т/с)"
                    .to_string(),
                expected_tps: "4-7 т/с".to_string(),
            },
        ]
    }
}
