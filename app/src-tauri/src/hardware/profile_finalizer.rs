use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HardwareSpecsRecord {
    pub gpu_name: String,
    pub vram_total_mb: u64,
    pub vulkan_driver_version: String,
    pub cpu_brand: String,
    pub cpu_cores_physical: usize,
    pub cpu_has_avx2: bool,
    pub total_ram_mb: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FinalInferenceConfig {
    pub active_model_code: String,
    pub model_file_path: String,
    pub offload_layers: u32,
    pub context_size: u32,
    pub kv_cache_quant: String,
    pub threads: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FinalBenchmarkMetrics {
    pub eval_tokens_per_sec: f64,
    pub ttft_ms: u64,
    pub peak_vram_mb: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FinalHardwareProfile {
    pub profile_id: String,
    pub created_at: String,
    pub hardware: HardwareSpecsRecord,
    pub inference_config: FinalInferenceConfig,
    pub benchmark_metrics: FinalBenchmarkMetrics,
    pub is_air_gapped_enforced: bool,
}

pub struct HardwareProfileFinalizer;

impl HardwareProfileFinalizer {
    pub const PROFILE_FILENAME: &'static str = "hardware_profile.json";

    /// Atomically writes the final hardware profile to `hardware_profile.json` in `app_data_dir`.
    /// Uses a temporary file write + flush + atomic rename to prevent corruption.
    pub fn finalize(
        app_data_dir: &Path,
        profile: &FinalHardwareProfile,
    ) -> Result<PathBuf, String> {
        std::fs::create_dir_all(app_data_dir)
            .map_err(|e| format!("Не удалось создать каталог конфигурации: {e}"))?;

        let target_file = app_data_dir.join(Self::PROFILE_FILENAME);
        let temp_file = app_data_dir.join(format!(
            "{}.tmp.{}",
            Self::PROFILE_FILENAME,
            uuid::Uuid::new_v4()
        ));

        let json_data = serde_json::to_string_pretty(profile)
            .map_err(|e| format!("Ошибка сериализации профиля оборудования: {e}"))?;

        let mut file = File::create(&temp_file)
            .map_err(|e| format!("Не удалось создать временный файл профиля: {e}"))?;

        file.write_all(json_data.as_bytes())
            .map_err(|e| format!("Не удалось записать данные профиля во временный файл: {e}"))?;

        file.sync_all()
            .map_err(|e| format!("Ошибка сброса буфера диска для профиля: {e}"))?;

        drop(file);

        std::fs::rename(&temp_file, &target_file)
            .map_err(|e| format!("Ошибка атомарного сохранения профиля: {e}"))?;

        Ok(target_file)
    }

    /// Loads the persisted hardware profile from disk if it exists.
    pub fn load_profile(app_data_dir: &Path) -> Result<Option<FinalHardwareProfile>, String> {
        let file_path = app_data_dir.join(Self::PROFILE_FILENAME);
        if !file_path.exists() {
            return Ok(None);
        }

        let content = std::fs::read_to_string(&file_path)
            .map_err(|e| format!("Не удалось прочитать файл профиля: {e}"))?;

        let profile: FinalHardwareProfile = serde_json::from_str(&content)
            .map_err(|e| format!("Ошибка десериализации профиля оборудования: {e}"))?;

        Ok(Some(profile))
    }
}
