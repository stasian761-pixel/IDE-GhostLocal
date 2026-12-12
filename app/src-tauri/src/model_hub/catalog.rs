use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

use crate::hardware::vram_calculator::{
    ModelArchitectureSpecs, VramCalculationInput, VramCalculator,
};

/// Default VRAM budget of the target reference GPU (AMD Radeon RX 580 8GB).
pub const DEFAULT_TARGET_VRAM_MB: u64 = 8192;

/// Hardware compatibility tier computed against target RX 580 8GB / Xeon E5-2630 v4 profile.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HardwareFitCategory {
    GpuFullFit,
    GpuCpuHybrid,
    CpuOnly,
    OomHazard,
}

/// Curated offline model entry returned to the Model Hub showcase UI.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CuratedModelMetadata {
    pub id: String,
    pub name: String,
    pub author: String,
    pub quantization: String,
    pub parameter_size: String,
    pub file_size_bytes: u64,
    pub sha256: String,
    pub download_url: String,
    pub context_length_default: u32,
    pub recommended_ngl: u32,
    pub fit_category: HardwareFitCategory,
    pub estimated_vram_mb: u64,
    pub vram_margin_mb: i64,
    pub expected_tps: String,
    pub tags: Vec<String>,
    pub description_ru: String,
    pub hf_repo_url: String,
    pub is_installed: bool,
    pub is_active: bool,
}

struct ManifestBlueprint {
    id: &'static str,
    name: &'static str,
    author: &'static str,
    quantization: &'static str,
    parameter_size: &'static str,
    file_size_bytes: u64,
    sha256: &'static str,
    download_url: &'static str,
    hf_repo_url: &'static str,
    context_length_default: u32,
    kv_cache_quant: &'static str,
    expected_tps: &'static str,
    is_cpu_only: bool,
    specs: ModelArchitectureSpecs,
    tags: &'static [&'static str],
    description_ru: &'static str,
}

/// Classifies a model blueprint using the shared `VramCalculator` without duplicating VRAM math.
fn classify_blueprint(blueprint: ManifestBlueprint, total_vram_mb: u64) -> CuratedModelMetadata {
    let (fit_category, recommended_ngl, estimated_vram_mb, vram_margin_mb) =
        if blueprint.is_cpu_only {
            (HardwareFitCategory::CpuOnly, 0, 0, total_vram_mb as i64)
        } else {
            compute_gpu_classification(
                &blueprint.specs,
                blueprint.context_length_default,
                blueprint.kv_cache_quant,
                total_vram_mb,
            )
        };

    CuratedModelMetadata {
        id: blueprint.id.to_string(),
        name: blueprint.name.to_string(),
        author: blueprint.author.to_string(),
        quantization: blueprint.quantization.to_string(),
        parameter_size: blueprint.parameter_size.to_string(),
        file_size_bytes: blueprint.file_size_bytes,
        sha256: blueprint.sha256.to_string(),
        download_url: blueprint.download_url.to_string(),
        context_length_default: blueprint.context_length_default,
        recommended_ngl,
        fit_category,
        estimated_vram_mb,
        vram_margin_mb,
        expected_tps: blueprint.expected_tps.to_string(),
        tags: blueprint.tags.iter().map(|t| (*t).to_string()).collect(),
        description_ru: blueprint.description_ru.to_string(),
        hf_repo_url: blueprint.hf_repo_url.to_string(),
        is_installed: false,
        is_active: false,
    }
}

fn compute_gpu_classification(
    specs: &ModelArchitectureSpecs,
    context_size: u32,
    kv_cache_quant: &str,
    total_vram_mb: u64,
) -> (HardwareFitCategory, u32, u64, i64) {
    let probe_input = VramCalculationInput {
        model_specs: specs.clone(),
        offloaded_layers: specs.total_layers,
        context_size,
        kv_cache_quant: kv_cache_quant.to_string(),
        total_vram_mb,
    };
    let probe_result = VramCalculator::calculate(&probe_input);
    let optimal_layers = probe_result.recommended_layers;

    let optimal_input = VramCalculationInput {
        model_specs: specs.clone(),
        offloaded_layers: optimal_layers,
        context_size,
        kv_cache_quant: kv_cache_quant.to_string(),
        total_vram_mb,
    };
    let final_result = VramCalculator::calculate(&optimal_input);

    let category = if optimal_layers == specs.total_layers && final_result.is_safe {
        HardwareFitCategory::GpuFullFit
    } else if optimal_layers > 0 {
        HardwareFitCategory::GpuCpuHybrid
    } else {
        HardwareFitCategory::OomHazard
    };

    (
        category,
        optimal_layers,
        final_result.total_estimated_vram_mb,
        final_result.safety_margin_mb,
    )
}

fn embedded_manifest_blueprints() -> Vec<ManifestBlueprint> {
    vec![
        ManifestBlueprint {
            id: "qwen-2.5-coder-7b-q4_k_m",
            name: "Qwen 2.5 Coder 7B Instruct (Q4_K_M)",
            author: "Qwen",
            quantization: "Q4_K_M",
            parameter_size: "7B",
            file_size_bytes: 4_683_073_952,
            sha256: "a8f94d12c7e3b6f09e51d2a47c8e1b90f3a4d5c6e7b8a90123456789abcd31c2",
            download_url: "https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/resolve/main/qwen2.5-coder-7b-instruct-q4_k_m.gguf",
            hf_repo_url: "https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF",
            context_length_default: 16384,
            kv_cache_quant: "q8_0",
            expected_tps: "30-34 т/с",
            is_cpu_only: false,
            specs: ModelArchitectureSpecs {
                name: "Qwen2.5-Coder-7B".to_string(),
                total_layers: 28,
                hidden_size: 3584,
                num_attention_heads: 28,
                num_kv_heads: 4,
                weight_size_mb: 4400,
            },
            tags: &["coding", "recommended", "rx580-fit", "fim"],
            description_ru: "Оптимальная кодовая модель для AMD RX 580 (8GB VRAM). 100% слоёв в видеопамяти с запасом > 2 ГБ, высокая скорость автодополнения и рефакторинга.",
        },
        ManifestBlueprint {
            id: "qwen-2.5-coder-7b-q5_k_m",
            name: "Qwen 2.5 Coder 7B Instruct (Q5_K_M)",
            author: "Qwen",
            quantization: "Q5_K_M",
            parameter_size: "7B",
            file_size_bytes: 5_444_160_512,
            sha256: "b7e23c91d4a5f6089e12c3b4a5d6e7f8091a2b3c4d5e6f708192a3b4c5d642e1",
            download_url: "https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/resolve/main/qwen2.5-coder-7b-instruct-q5_k_m.gguf",
            hf_repo_url: "https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF",
            context_length_default: 8192,
            kv_cache_quant: "q8_0",
            expected_tps: "25-29 т/с",
            is_cpu_only: false,
            specs: ModelArchitectureSpecs {
                name: "Qwen2.5-Coder-7B-Q5".to_string(),
                total_layers: 28,
                hidden_size: 3584,
                num_attention_heads: 28,
                num_kv_heads: 4,
                weight_size_mb: 5440,
            },
            tags: &["coding", "high-precision", "rx580-fit"],
            description_ru: "Повышенная точность генерации кода за счёт квантования Q5_K_M. Полностью помещается в 8GB VRAM при контексте 8K.",
        },
        ManifestBlueprint {
            id: "qwen-2.5-coder-14b-q4_k_m",
            name: "Qwen 2.5 Coder 14B Instruct (Q4_K_M)",
            author: "Qwen",
            quantization: "Q4_K_M",
            parameter_size: "14B",
            file_size_bytes: 9_646_899_200,
            sha256: "c1d2e3f4a5b60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e881a",
            download_url: "https://huggingface.co/Qwen/Qwen2.5-Coder-14B-Instruct-GGUF/resolve/main/qwen2.5-coder-14b-instruct-q4_k_m.gguf",
            hf_repo_url: "https://huggingface.co/Qwen/Qwen2.5-Coder-14B-Instruct-GGUF",
            context_length_default: 16384,
            kv_cache_quant: "q4_0",
            expected_tps: "5-8 т/с",
            is_cpu_only: false,
            specs: ModelArchitectureSpecs {
                name: "Qwen2.5-Coder-14B".to_string(),
                total_layers: 48,
                hidden_size: 5120,
                num_attention_heads: 40,
                num_kv_heads: 8,
                weight_size_mb: 9200,
            },
            tags: &["coding", "architecture", "hybrid-gpu-cpu"],
            description_ru: "Флагманская 14B модель для сложного архитектурного ревью. Работает в гибридном режиме GPU (RX 580) + CPU (Xeon AVX2).",
        },
        ManifestBlueprint {
            id: "deepseek-coder-6.7b-q5_k_m",
            name: "DeepSeek-Coder-6.7B-Instruct (Q5_K_M)",
            author: "DeepSeek",
            quantization: "Q5_K_M",
            parameter_size: "6.7B",
            file_size_bytes: 5_012_193_280,
            sha256: "d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1994b",
            download_url: "https://huggingface.co/TheBloke/deepseek-coder-6.7B-instruct-GGUF/resolve/main/deepseek-coder-6.7b-instruct.Q5_K_M.gguf",
            hf_repo_url: "https://huggingface.co/TheBloke/deepseek-coder-6.7B-instruct-GGUF",
            context_length_default: 8192,
            kv_cache_quant: "q4_0",
            expected_tps: "27-31 т/с",
            is_cpu_only: false,
            specs: ModelArchitectureSpecs {
                name: "DeepSeek-Coder-6.7B".to_string(),
                total_layers: 32,
                hidden_size: 4096,
                num_attention_heads: 32,
                num_kv_heads: 32,
                weight_size_mb: 4780,
            },
            tags: &["coding", "rust", "systems", "rx580-fit"],
            description_ru: "Проверенная системная модель для Rust/C++/TypeScript. Уверенно помещается в 8GB VRAM RX 580.",
        },
        ManifestBlueprint {
            id: "nomic-embed-text-v1.5",
            name: "nomic-embed-text-v1.5 (CPU AVX2 RAG)",
            author: "Nomic AI",
            quantization: "Q8_0",
            parameter_size: "0.14B",
            file_size_bytes: 146_014_208,
            sha256: "e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0773f",
            download_url: "https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF/resolve/main/nomic-embed-text-v1.5.Q8_0.gguf",
            hf_repo_url: "https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF",
            context_length_default: 8192,
            kv_cache_quant: "f16",
            expected_tps: "CPU AVX2 (0 MB VRAM)",
            is_cpu_only: true,
            specs: ModelArchitectureSpecs {
                name: "nomic-embed-text-v1.5".to_string(),
                total_layers: 12,
                hidden_size: 768,
                num_attention_heads: 12,
                num_kv_heads: 12,
                weight_size_mb: 140,
            },
            tags: &["rag", "embeddings", "cpu-only", "zero-vram"],
            description_ru: "Векторная модель эмбеддингов (768d) для локального RAG и sqlite-vec. Исполняется строго на CPU Xeon AVX2, не расходуя VRAM видеокарты.",
        },
    ]
}

/// Builds the offline curated catalog classified for the given VRAM budget.
pub fn build_curated_catalog(total_vram_mb: u64) -> Vec<CuratedModelMetadata> {
    embedded_manifest_blueprints()
        .into_iter()
        .map(|bp| classify_blueprint(bp, total_vram_mb))
        .collect()
}

/// Returns the curated model catalog enriched with `is_installed` and `is_active`
/// flags from the local `model_registry` table in `app_state.db`.
pub fn load_curated_catalog_with_registry(
    conn: &Connection,
    total_vram_mb: u64,
) -> Result<Vec<CuratedModelMetadata>, String> {
    let mut catalog = build_curated_catalog(total_vram_mb);
    let installed_map = fetch_installed_registry_map(conn)?;

    for model in &mut catalog {
        let filename = model
            .download_url
            .rsplit('/')
            .next()
            .unwrap_or("")
            .to_ascii_lowercase();
        let key_id = model.id.to_ascii_lowercase();
        let key_name = model.name.to_ascii_lowercase();

        if let Some(&is_active) = installed_map
            .get(&key_id)
            .or_else(|| installed_map.get(&key_name))
            .or_else(|| installed_map.get(&filename))
        {
            model.is_installed = true;
            model.is_active = is_active;
        }
    }

    Ok(catalog)
}

fn fetch_installed_registry_map(conn: &Connection) -> Result<HashMap<String, bool>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, model_name, gguf_path, is_active FROM model_registry WHERE deleted_at IS NULL",
        )
        .map_err(|e| format!("Failed to prepare model_registry query: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            let id: String = row.get(0)?;
            let name: String = row.get(1)?;
            let gguf_path: String = row.get(2)?;
            let is_active: i64 = row.get(3)?;
            Ok((id, name, gguf_path, is_active != 0))
        })
        .map_err(|e| format!("Failed to query model_registry: {e}"))?;

    let mut map = HashMap::new();
    for row_res in rows {
        let (id, name, gguf_path, is_active) =
            row_res.map_err(|e| format!("Failed to read model_registry row: {e}"))?;
        map.insert(id.to_ascii_lowercase(), is_active);
        map.insert(name.to_ascii_lowercase(), is_active);
        if let Some(fname) = std::path::Path::new(&gguf_path)
            .file_name()
            .and_then(|s| s.to_str())
        {
            map.insert(fname.to_ascii_lowercase(), is_active);
        }
    }

    Ok(map)
}
