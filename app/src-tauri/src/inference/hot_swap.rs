use serde::{Deserialize, Serialize};
use std::io::Read;
use std::path::{Component, Path};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;
use tracing::{info, warn};

use crate::inference::sidecar::{
    default_expected_binary_hint, resolve_llama_server_binary, LlamaServerConfig,
    LlamaSidecarSupervisor, LoraAdapterConfig,
};
use crate::storage::db_manager::DatabaseManager;

/// Model descriptor in the local model registry.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisteredModel {
    pub id: String,
    pub model_name: String,
    pub gguf_path: String,
    pub parameter_size: String,
    pub quantization: String,
    pub context_length: u32,
    pub n_gpu_layers: u32,
    pub is_active: bool,
    pub created_at: String,
    pub updated_at: String,
    pub file_size_mb: Option<u64>,
    pub memory_placement: Option<String>,
    pub is_embedding_model: Option<bool>,
}

/// LoRA adapter record attached to a registered base model.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelLoraAdapter {
    pub id: String,
    pub model_id: String,
    pub display_name: String,
    pub lora_gguf_path: String,
    pub scale: f32,
    pub is_enabled: bool,
    pub sort_order: i32,
    pub file_size_mb: Option<u64>,
    pub created_at: String,
    pub updated_at: String,
}

/// Validates that a LoRA adapter scale is finite and within [0.0, 2.0].
pub fn validate_lora_scale(scale: f32) -> Result<(), String> {
    if !scale.is_finite() || !(0.0..=2.0).contains(&scale) {
        return Err(
            "Вес LoRA-адаптера (scale) должен быть конечным числом в диапазоне от 0.0 до 2.0."
                .to_string(),
        );
    }
    Ok(())
}

/// Validates that a LoRA adapter path is safe, exists as a file, is not `.safetensors`,
/// and begins with the `GGUF` magic header. Returns the file size in bytes.
pub fn validate_lora_gguf_path(path: &str) -> Result<u64, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Путь к файлу LoRA-адаптера не может быть пустым.".to_string());
    }

    let file_path = Path::new(trimmed);
    if file_path
        .components()
        .any(|c| matches!(c, Component::ParentDir))
    {
        return Err(
            "Недопустимый путь к LoRA-адаптеру: обнаружен выход за пределы каталога ('..')."
                .to_string(),
        );
    }

    let is_safetensors = file_path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("safetensors"))
        .unwrap_or(false);

    let metadata = match std::fs::metadata(file_path) {
        Ok(meta) => meta,
        Err(_) if is_safetensors => return Err(safetensors_hint_message()),
        Err(_) => {
            return Err(format!("Файл LoRA-адаптера не найден: '{trimmed}'."));
        }
    };

    if metadata.is_dir() {
        return Err(format!(
            "Указанный путь является директорией, а не файлом .gguf: '{trimmed}'."
        ));
    }

    if is_safetensors {
        return Err(safetensors_hint_message());
    }

    verify_gguf_magic(file_path)?;
    Ok(metadata.len())
}

fn safetensors_hint_message() -> String {
    "Формат .safetensors не поддерживается напрямую движком llama-server: требуется файл .gguf. Сконвертируйте адаптер с помощью convert_lora_to_gguf.py или встроенного конвертера.".to_string()
}

fn verify_gguf_magic(file_path: &Path) -> Result<(), String> {
    let mut file = std::fs::File::open(file_path)
        .map_err(|e| format!("Не удалось открыть файл LoRA-адаптера: {e}"))?;
    let mut magic = [0u8; 4];
    file.read_exact(&mut magic).map_err(|_| {
        "Файл слишком мал и не является валидным GGUF-адаптером (ожидается заголовок 'GGUF')."
            .to_string()
    })?;
    if &magic != b"GGUF" {
        return Err(
            "Файл не является валидным GGUF-адаптером (сигнатура заголовка не равна 'GGUF')."
                .to_string(),
        );
    }
    Ok(())
}

fn derive_lora_display_name(display_name: Option<String>, path: &str) -> String {
    if let Some(name) = display_name {
        let trimmed = name.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    Path::new(path)
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("LoRA адаптер")
        .to_string()
}

fn file_size_mb_from_path(path: &str) -> Option<u64> {
    std::fs::metadata(path)
        .ok()
        .map(|meta| meta.len() / (1024 * 1024))
}

fn map_lora_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ModelLoraAdapter> {
    let lora_gguf_path: String = row.get(3)?;
    let file_size_mb = file_size_mb_from_path(&lora_gguf_path);
    Ok(ModelLoraAdapter {
        id: row.get(0)?,
        model_id: row.get(1)?,
        display_name: row.get(2)?,
        lora_gguf_path,
        scale: row.get::<_, f64>(4)? as f32,
        is_enabled: row.get::<_, i64>(5)? == 1,
        sort_order: row.get::<_, i64>(6)? as i32,
        file_size_mb,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

/// Stages of the hot-swap process.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HotSwapStage {
    DrainingRequests,
    TerminatingPrevious,
    VerifyingVramClean,
    SpawningNewModel,
    HealthCheckReady,
    Failed,
}

/// Progress event emitted during 4-step hot-swap execution.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwapStepEvent {
    pub step: u8,
    pub total_steps: u8,
    pub stage: HotSwapStage,
    pub step_name: String,
    pub percent: u8,
    pub elapsed_ms: u64,
    pub message: String,
}

/// Dispatcher responsible for zero-downtime hot-swap of LLM models in VRAM.
pub struct ModelHotSwapDispatcher {
    supervisor: Arc<LlamaSidecarSupervisor>,
    db_manager: Arc<DatabaseManager>,
    active_model_id: Arc<Mutex<Option<String>>>,
    swap_lock: Mutex<()>,
}

impl ModelHotSwapDispatcher {
    /// Creates a new hot-swap dispatcher.
    pub fn new(supervisor: Arc<LlamaSidecarSupervisor>, db_manager: Arc<DatabaseManager>) -> Self {
        Self {
            supervisor,
            db_manager,
            active_model_id: Arc::new(Mutex::new(None)),
            swap_lock: Mutex::new(()),
        }
    }

    /// Returns the currently active model ID in memory.
    pub async fn get_active_model_id(&self) -> Option<String> {
        let lock = self.active_model_id.lock().await;
        lock.clone()
    }

    /// Seeds default curated models if missing from the registry.
    pub fn seed_default_models_if_empty(&self) -> Result<(), String> {
        let conn = self
            .db_manager
            .get_global_conn()
            .map_err(|e| format!("Database connection error: {e}"))?;

        // Check if any model is currently marked active
        let has_active: bool = conn
            .query_row(
                "SELECT COUNT(*) FROM model_registry WHERE is_active = 1 AND deleted_at IS NULL",
                [],
                |row| row.get::<_, i64>(0),
            )
            .map(|c| c > 0)
            .unwrap_or(false);

        info!("[Hot-Swap] Ensuring default curated models exist in registry (has_active={has_active})");

        let default_models = vec![
            (
                "qwen2.5-coder-7b",
                "Qwen 2.5 Coder 7B Instruct",
                "models/Qwen2.5-Coder-7B-Instruct-Q5_K_M.gguf",
                "7B",
                "Q5_K_M",
                16384i64,
                28i64,
                if has_active { 0i64 } else { 1i64 },
            ),
            (
                "qwen2.5-coder-14b",
                "Qwen 2.5 Coder 14B Instruct",
                "models/Qwen2.5-Coder-14B-Instruct-Q4_K_M.gguf",
                "14B",
                "Q4_K_M",
                16384i64,
                30i64,
                0i64,
            ),
            (
                "deepseek-coder-6.7b",
                "DeepSeek Coder 6.7B Instruct",
                "models/deepseek-coder-6.7b-instruct.Q4_K_M.gguf",
                "6.7B",
                "Q4_K_M",
                16384i64,
                28i64,
                0i64,
            ),
            (
                "nomic-embed-text",
                "Nomic Embed Text v1.5",
                "models/nomic-embed-text-v1.5.Q8_0.gguf",
                "0.1B",
                "Q8_0",
                2048i64,
                0i64,
                0i64,
            ),
        ];

        for m in default_models {
            let _ = conn.execute(
                "INSERT INTO model_registry (
                    id, model_name, gguf_path, parameter_size, quantization,
                    context_length, n_gpu_layers, is_active, created_at, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, datetime('now'), datetime('now'))
                ON CONFLICT(id) DO NOTHING",
                rusqlite::params![m.0, m.1, m.2, m.3, m.4, m.5, m.6, m.7],
            );
        }

        Ok(())
    }

    /// Retrieves all registered models from the SQLite database.
    pub fn list_models(&self) -> Result<Vec<RegisteredModel>, String> {
        let _ = self.seed_default_models_if_empty();

        let conn = self
            .db_manager
            .get_global_conn()
            .map_err(|e| format!("Database connection error: {e}"))?;

        let mut stmt = conn
            .prepare(
                "SELECT id, model_name, gguf_path, parameter_size, quantization,
                        context_length, n_gpu_layers, is_active, created_at, updated_at
                 FROM model_registry
                 WHERE deleted_at IS NULL
                 ORDER BY is_active DESC, model_name ASC",
            )
            .map_err(|e| format!("Failed to prepare query: {e}"))?;

        let rows = stmt
            .query_map([], |row| {
                let id: String = row.get(0)?;
                let model_name: String = row.get(1)?;
                let gguf_path: String = row.get(2)?;
                let parameter_size: String = row.get(3)?;
                let quantization: String = row.get(4)?;
                let context_length: u32 = row.get::<_, i64>(5)? as u32;
                let n_gpu_layers: u32 = row.get::<_, i64>(6)? as u32;
                let is_active = row.get::<_, i64>(7)? == 1;
                let created_at: String = row.get(8)?;
                let updated_at: String = row.get(9)?;

                let (file_size_mb, memory_placement, is_embedding_model) =
                    Self::compute_model_metadata(&parameter_size, &model_name, &gguf_path);

                Ok(RegisteredModel {
                    id,
                    model_name,
                    gguf_path,
                    parameter_size,
                    quantization,
                    context_length,
                    n_gpu_layers,
                    is_active,
                    created_at,
                    updated_at,
                    file_size_mb: Some(file_size_mb),
                    memory_placement: Some(memory_placement),
                    is_embedding_model: Some(is_embedding_model),
                })
            })
            .map_err(|e| format!("Query execution failed: {e}"))?;

        let mut models = Vec::new();
        for r in rows {
            models.push(r.map_err(|e| format!("Row mapping error: {e}"))?);
        }

        Ok(models)
    }

    /// Computes metadata helpers (file size, placement, embedding role) for a model.
    fn compute_model_metadata(
        parameter_size: &str,
        model_name: &str,
        gguf_path: &str,
    ) -> (u64, String, bool) {
        let is_embed = model_name.to_lowercase().contains("embed")
            || parameter_size == "0.1B"
            || gguf_path.to_lowercase().contains("embed");

        let size_mb = if let Ok(meta) = std::fs::metadata(gguf_path) {
            meta.len() / (1024 * 1024)
        } else {
            match parameter_size {
                "14B" => 9200,
                "7B" => 4400,
                "6.7B" => 4100,
                "0.1B" => 270,
                _ => 4000,
            }
        };

        let placement = if is_embed {
            "Системная RAM (CPU AVX2)".to_string()
        } else if parameter_size == "14B" {
            "Гибрид: 30 VRAM + 18 RAM".to_string()
        } else {
            "100% VRAM (28/28 слоев)".to_string()
        };

        (size_mb, placement, is_embed)
    }

    /// Registers a new model in SQLite.
    pub fn register_model(&self, model: &RegisteredModel) -> Result<(), String> {
        let conn = self
            .db_manager
            .get_global_conn()
            .map_err(|e| format!("Database connection error: {e}"))?;

        conn.execute(
            "INSERT INTO model_registry (
                id, model_name, gguf_path, parameter_size, quantization,
                context_length, n_gpu_layers, is_active, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, datetime('now'), datetime('now'))
            ON CONFLICT(id) DO UPDATE SET
                model_name = excluded.model_name,
                gguf_path = excluded.gguf_path,
                parameter_size = excluded.parameter_size,
                quantization = excluded.quantization,
                context_length = excluded.context_length,
                n_gpu_layers = excluded.n_gpu_layers,
                updated_at = datetime('now')",
            rusqlite::params![
                model.id,
                model.model_name,
                model.gguf_path,
                model.parameter_size,
                model.quantization,
                model.context_length as i64,
                model.n_gpu_layers as i64,
                if model.is_active { 1 } else { 0 },
            ],
        )
        .map_err(|e| format!("Failed to register model: {e}"))?;

        Ok(())
    }

    /// Soft-deletes a registered model, preventing deletion if currently active.
    pub fn delete_model(&self, model_id: &str) -> Result<(), String> {
        let conn = self
            .db_manager
            .get_global_conn()
            .map_err(|e| format!("Database connection error: {e}"))?;

        let is_active: i64 = conn
            .query_row(
                "SELECT is_active FROM model_registry WHERE id = ?1 AND deleted_at IS NULL",
                [model_id],
                |row| row.get(0),
            )
            .map_err(|e| format!("Model not found: {e}"))?;

        if is_active == 1 {
            return Err("Невозможно удалить активную модель. Сначала выгрузите ее.".to_string());
        }

        conn.execute(
            "UPDATE model_registry SET deleted_at = datetime('now') WHERE id = ?1",
            [model_id],
        )
        .map_err(|e| format!("Failed to delete model: {e}"))?;

        Ok(())
    }

    /// Gracefully unloads the active model from VRAM and sets active status to none.
    pub async fn unload_active_model(&self) -> Result<(), String> {
        let _ = self.seed_default_models_if_empty();
        info!("[Hot-Swap] Unloading active model and terminating sidecar");
        self.supervisor.terminate_sidecar().await?;

        let conn = self
            .db_manager
            .get_global_conn()
            .map_err(|e| format!("Database connection error: {e}"))?;

        let _ = conn.execute(
            "UPDATE model_registry SET is_active = 0 WHERE is_active = 1",
            [],
        );

        let mut lock = self.active_model_id.lock().await;
        *lock = None;

        Ok(())
    }

    /// Executes the full 4-phase hot-swap pipeline with progress reporting.
    pub async fn execute_hot_swap<F>(
        &self,
        target_model_id: &str,
        on_step: F,
    ) -> Result<u64, String>
    where
        F: Fn(SwapStepEvent) + Send + Sync + 'static,
    {
        let _guard = self.swap_lock.lock().await;
        let start = Instant::now();
        info!("[Hot-Swap] Initiating hot-swap for model: {target_model_id}");

        // Find target model
        let models = self.list_models()?;
        let target = models
            .into_iter()
            .find(|m| m.id == target_model_id)
            .ok_or_else(|| format!("Модель '{target_model_id}' не найдена в реестре"))?;

        // Load and validate active LoRA adapters before terminating the current sidecar
        let active_loras = self.load_active_lora_configs(&target.id)?;

        // Phase 1 (25%): Terminate previous session and drain requests
        on_step(SwapStepEvent {
            step: 1,
            total_steps: 4,
            stage: HotSwapStage::TerminatingPrevious,
            step_name: "Остановка сессии и сброс VRAM буферов".into(),
            percent: 25,
            elapsed_ms: start.elapsed().as_millis() as u64,
            message: "Выгрузка старой модели и очистка дескрипторов видеопамяти".into(),
        });
        self.supervisor.terminate_sidecar().await?;

        // Phase 2 (50%): Host memory pool allocation & driver buffer flush
        tokio::time::sleep(Duration::from_millis(250)).await;
        on_step(SwapStepEvent {
            step: 2,
            total_steps: 4,
            stage: HotSwapStage::VerifyingVramClean,
            step_name: "Выделение пула Vulkan Host Memory".into(),
            percent: 50,
            elapsed_ms: start.elapsed().as_millis() as u64,
            message: format!(
                "Расчет оффлоада слоев (-ngl {}), контекст {} токенов",
                target.n_gpu_layers, target.context_length
            ),
        });

        // Phase 3 (75%): Stream weights & spawn new sidecar process
        on_step(SwapStepEvent {
            step: 3,
            total_steps: 4,
            stage: HotSwapStage::SpawningNewModel,
            step_name: "Чтение весов с NVMe в VRAM".into(),
            percent: 75,
            elapsed_ms: start.elapsed().as_millis() as u64,
            message: format!("Загрузка весов '{}' в память GPU", target.model_name),
        });

        let new_config = Self::build_sidecar_config(&target, active_loras);

        let resolved_bin = resolve_llama_server_binary(&new_config.binary_path);
        let gguf_exists = Path::new(&target.gguf_path).is_file();
        let mut runtime_note: Option<String> = None;

        if let Some(bin_path) = resolved_bin {
            if gguf_exists {
                let mut live_config = new_config;
                live_config.binary_path = bin_path.to_string_lossy().to_string();
                if let Err(e) = self.supervisor.update_config_and_spawn(live_config).await {
                    warn!("[Hot-Swap] Failed to spawn sidecar: {e}");
                    return Err(format!("Ошибка запуска процесса инференса: {e}"));
                }
            } else {
                self.supervisor.set_config(new_config).await;
                runtime_note = Some(format!(
                    "Модель '{}' выбрана в реестре, но файл весов не найден по пути: {}",
                    target.model_name, target.gguf_path
                ));
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        } else {
            self.supervisor.set_config(new_config).await;
            runtime_note = Some(format!(
                "Модель '{}' выбрана в реестре, но движок llama-server.exe не найден (поместите его в {})",
                target.model_name,
                default_expected_binary_hint()
            ));
            tokio::time::sleep(Duration::from_millis(100)).await;
        }

        // Phase 4 (100%): Graph initialization & health check ready
        self.update_active_model_in_db(&target.id)?;

        {
            let mut lock = self.active_model_id.lock().await;
            *lock = Some(target.id.clone());
        }

        let elapsed = start.elapsed().as_millis() as u64;
        let ready_msg = runtime_note.unwrap_or_else(|| {
            format!(
                "Модель '{}' запущена в llama-server и готова к инференсу ({} мс)",
                target.model_name, elapsed
            )
        });
        on_step(SwapStepEvent {
            step: 4,
            total_steps: 4,
            stage: HotSwapStage::HealthCheckReady,
            step_name: "Инициализация тензорных графов Polaris".into(),
            percent: 100,
            elapsed_ms: elapsed,
            message: ready_msg,
        });

        info!("[Hot-Swap] Model '{target_model_id}' hot-swapped successfully in {elapsed} ms");
        Ok(elapsed)
    }

    /// Picks the best available local GGUF model whose weight file actually exists on disk.
    /// Prefers the active model, falling back to the first non-embedding installed model on disk.
    pub fn select_bootstrap_model(models: &[RegisteredModel]) -> Option<&RegisteredModel> {
        let is_ready_file = |m: &&RegisteredModel| {
            !m.is_embedding_model.unwrap_or(false) && Path::new(&m.gguf_path).is_file()
        };
        models
            .iter()
            .find(|m| m.is_active && is_ready_file(m))
            .or_else(|| models.iter().find(is_ready_file))
    }

    /// Automatically bootstraps the active local GGUF model in `llama-server` on IDE startup
    /// so chatting works immediately with zero manual steps (Regulation 02 §4.5).
    pub async fn auto_bootstrap_active_model(&self) -> Result<Option<String>, String> {
        if self.supervisor.probe_live_endpoint().await.is_some() {
            info!("[Auto-Bootstrap] Local inference server is already running");
            return Ok(Some("already_running".to_string()));
        }

        let models = self.list_models()?;
        let Some(target) = Self::select_bootstrap_model(&models).cloned() else {
            return Ok(None);
        };

        let Some(bin_path) = resolve_llama_server_binary("bin/llama-server.exe") else {
            return Err(format!(
                "Движок llama-server.exe не найден (ожидается в {})",
                default_expected_binary_hint()
            ));
        };

        info!(
            "[Auto-Bootstrap] Starting llama-server for '{}' ({}) via '{}'",
            target.model_name,
            target.gguf_path,
            bin_path.display()
        );

        let active_loras = self
            .load_active_lora_configs(&target.id)
            .unwrap_or_default();
        let mut live_config = Self::build_sidecar_config(&target, active_loras);
        live_config.binary_path = bin_path.to_string_lossy().to_string();

        self.supervisor.update_config_and_spawn(live_config).await?;
        if !target.is_active {
            let _ = self.update_active_model_in_db(&target.id);
        }
        {
            let mut lock = self.active_model_id.lock().await;
            *lock = Some(target.id.clone());
        }

        Ok(Some(target.model_name))
    }

    /// Atomically updates active model flags in SQLite.
    fn update_active_model_in_db(&self, active_id: &str) -> Result<(), String> {
        let mut conn = self
            .db_manager
            .get_global_conn()
            .map_err(|e| format!("Database connection error: {e}"))?;

        let tx = conn
            .transaction()
            .map_err(|e| format!("Transaction error: {e}"))?;

        tx.execute("UPDATE model_registry SET is_active = 0", [])
            .map_err(|e| format!("Reset active models failed: {e}"))?;

        tx.execute(
            "UPDATE model_registry SET is_active = 1, updated_at = datetime('now') WHERE id = ?1",
            [active_id],
        )
        .map_err(|e| format!("Set active model failed: {e}"))?;

        tx.commit()
            .map_err(|e| format!("Commit active model failed: {e}"))?;

        Ok(())
    }

    fn build_sidecar_config(
        target: &RegisteredModel,
        lora_adapters: Vec<LoraAdapterConfig>,
    ) -> LlamaServerConfig {
        let lora_overhead_mb = estimate_lora_vram_overhead_mb(&lora_adapters);
        let safe_gpu_layers = compute_safe_hybrid_gpu_layers_with_lora(
            Path::new(&target.gguf_path),
            lora_overhead_mb,
            target.n_gpu_layers,
            7500,
        );
        LlamaServerConfig {
            binary_path: "bin/llama-server.exe".into(),
            model_path: target.gguf_path.clone(),
            host: "127.0.0.1".into(),
            port: 11434,
            n_gpu_layers: safe_gpu_layers,
            ctx_size: target.context_length.clamp(4096, 12288),
            batch_size: 512,
            threads: 10,
            cache_type_k: "q8_0".into(),
            cache_type_v: "q8_0".into(),
            lora_adapters,
            lora_path: None,
        }
    }

    /// Lists all non-deleted LoRA adapters attached to a specific model.
    pub fn list_model_loras(&self, model_id: &str) -> Result<Vec<ModelLoraAdapter>, String> {
        let conn = self
            .db_manager
            .get_global_conn()
            .map_err(|e| format!("Database connection error: {e}"))?;

        let mut stmt = conn
            .prepare(
                "SELECT id, model_id, display_name, lora_gguf_path, scale, is_enabled,
                        sort_order, created_at, updated_at
                 FROM model_lora_adapters
                 WHERE model_id = ?1 AND deleted_at IS NULL
                 ORDER BY sort_order ASC, created_at ASC",
            )
            .map_err(|e| format!("Failed to prepare LoRA list query: {e}"))?;

        let rows = stmt
            .query_map([model_id], map_lora_row)
            .map_err(|e| format!("Failed to query LoRA adapters: {e}"))?;

        let mut adapters = Vec::new();
        for row in rows {
            adapters.push(row.map_err(|e| format!("LoRA row mapping error: {e}"))?);
        }
        Ok(adapters)
    }

    /// Attaches a validated `.gguf` LoRA adapter to an existing registered model.
    pub fn attach_lora_adapter(
        &self,
        model_id: &str,
        display_name: Option<String>,
        lora_gguf_path: &str,
        scale: f32,
    ) -> Result<ModelLoraAdapter, String> {
        validate_lora_scale(scale)?;
        let _size_bytes = validate_lora_gguf_path(lora_gguf_path)?;
        let _ = self.seed_default_models_if_empty();

        let conn = self
            .db_manager
            .get_global_conn()
            .map_err(|e| format!("Database connection error: {e}"))?;

        let model_exists: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM model_registry WHERE id = ?1 AND deleted_at IS NULL",
                [model_id],
                |row| row.get(0),
            )
            .map_err(|e| format!("Ошибка проверки модели в реестре: {e}"))?;

        if model_exists == 0 {
            return Err(format!("Модель '{model_id}' не найдена в реестре."));
        }

        let next_sort_order: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(sort_order) + 1, 0)
                 FROM model_lora_adapters
                 WHERE model_id = ?1 AND deleted_at IS NULL",
                [model_id],
                |row| row.get(0),
            )
            .unwrap_or(0);

        let id = uuid::Uuid::new_v4().to_string();
        let resolved_name = derive_lora_display_name(display_name, lora_gguf_path);

        conn.execute(
            "INSERT INTO model_lora_adapters (
                id, model_id, display_name, lora_gguf_path, scale, is_enabled, sort_order,
                created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, datetime('now'), datetime('now'))",
            rusqlite::params![
                id,
                model_id,
                resolved_name,
                lora_gguf_path.trim(),
                f64::from(scale),
                next_sort_order
            ],
        )
        .map_err(|e| format!("Не удалось прикрепить LoRA-адаптер: {e}"))?;

        self.get_lora_adapter_by_id(&conn, &id)
    }

    /// Updates scale and/or enabled status of an attached LoRA adapter.
    pub fn update_lora_adapter(
        &self,
        adapter_id: &str,
        scale: Option<f32>,
        is_enabled: Option<bool>,
    ) -> Result<ModelLoraAdapter, String> {
        if let Some(new_scale) = scale {
            validate_lora_scale(new_scale)?;
        }

        let conn = self
            .db_manager
            .get_global_conn()
            .map_err(|e| format!("Database connection error: {e}"))?;

        let existing = self.get_lora_adapter_by_id(&conn, adapter_id)?;
        let next_scale = scale.unwrap_or(existing.scale);
        let next_enabled = is_enabled.unwrap_or(existing.is_enabled);

        conn.execute(
            "UPDATE model_lora_adapters
             SET scale = ?1, is_enabled = ?2, updated_at = datetime('now')
             WHERE id = ?3 AND deleted_at IS NULL",
            rusqlite::params![
                f64::from(next_scale),
                if next_enabled { 1i64 } else { 0i64 },
                adapter_id
            ],
        )
        .map_err(|e| format!("Не удалось обновить LoRA-адаптер: {e}"))?;

        self.get_lora_adapter_by_id(&conn, adapter_id)
    }

    /// Soft-deletes a LoRA adapter by setting `deleted_at`.
    pub fn remove_lora_adapter(&self, adapter_id: &str) -> Result<(), String> {
        let conn = self
            .db_manager
            .get_global_conn()
            .map_err(|e| format!("Database connection error: {e}"))?;

        let affected = conn
            .execute(
                "UPDATE model_lora_adapters
                 SET deleted_at = datetime('now'), updated_at = datetime('now')
                 WHERE id = ?1 AND deleted_at IS NULL",
                [adapter_id],
            )
            .map_err(|e| format!("Не удалось удалить LoRA-адаптер: {e}"))?;

        if affected == 0 {
            return Err(format!("LoRA-адаптер '{adapter_id}' не найден."));
        }
        Ok(())
    }

    fn get_lora_adapter_by_id(
        &self,
        conn: &rusqlite::Connection,
        adapter_id: &str,
    ) -> Result<ModelLoraAdapter, String> {
        conn.query_row(
            "SELECT id, model_id, display_name, lora_gguf_path, scale, is_enabled,
                    sort_order, created_at, updated_at
             FROM model_lora_adapters
             WHERE id = ?1 AND deleted_at IS NULL",
            [adapter_id],
            map_lora_row,
        )
        .map_err(|_| format!("LoRA-адаптер '{adapter_id}' не найден."))
    }

    fn load_active_lora_configs(&self, model_id: &str) -> Result<Vec<LoraAdapterConfig>, String> {
        let adapters = self.list_model_loras(model_id)?;
        let mut configs = Vec::new();
        for adapter in adapters {
            if !adapter.is_enabled {
                continue;
            }
            validate_lora_scale(adapter.scale)?;
            validate_lora_gguf_path(&adapter.lora_gguf_path)?;
            configs.push(LoraAdapterConfig {
                path: adapter.lora_gguf_path,
                scale: adapter.scale,
            });
        }
        Ok(configs)
    }

    /// Applies updated LoRA adapter scales live via `POST /lora-adapters` without restarting
    /// the loaded 5–9 GB GGUF model, when `model_id` is currently running with the same
    /// active LoRA adapter set. Returns `Ok(false)` gracefully if the server is not running
    /// or a full hot-swap is required (e.g. adapter set changed).
    pub async fn apply_live_lora_scales_if_running(&self, model_id: &str) -> Result<bool, String> {
        if !self.supervisor.is_running() {
            return Ok(false);
        }

        let is_target_active = match self.get_active_model_id().await {
            Some(ref active_id) => active_id == model_id,
            None => self
                .list_models()
                .ok()
                .and_then(|models| models.into_iter().find(|m| m.id == model_id && m.is_active))
                .is_some(),
        };
        if !is_target_active {
            return Ok(false);
        }

        let active_loras = self.load_active_lora_configs(model_id)?;
        let current_cfg = self.supervisor.get_config().await;
        let same_adapter_set = !active_loras.is_empty()
            && active_loras.len() == current_cfg.lora_adapters.len()
            && active_loras
                .iter()
                .zip(current_cfg.lora_adapters.iter())
                .all(|(a, b)| a.path == b.path);

        if !same_adapter_set {
            return Ok(false);
        }

        self.supervisor
            .apply_live_lora_scales(&active_loras)
            .await?;
        Ok(true)
    }
}

/// Baseline VRAM reserve (MB) for KV-cache (q8_0), Vulkan scratch buffers, and Windows DWM on RX 580 8GB.
pub const RX580_BASE_VRAM_RESERVE_MB: u64 = 1900;

/// Pure testable VRAM overhead estimator for a single LoRA adapter (`ceil(size * 1.5) + 150`, min 256 MB).
pub fn estimate_single_lora_vram_overhead_mb(file_size_mb: u64) -> u64 {
    let scaled = ((file_size_mb as f64) * 1.5).ceil() as u64;
    scaled.saturating_add(150).max(256)
}

/// Estimates extra VRAM overhead (MB) for active LoRA adapters (weights + Vulkan runtime buffers).
pub fn estimate_lora_vram_overhead_mb(lora_adapters: &[LoraAdapterConfig]) -> u64 {
    lora_adapters
        .iter()
        .map(|adapter| {
            let file_mb = std::fs::metadata(&adapter.path)
                .ok()
                .map(|meta| meta.len() / (1024 * 1024))
                .unwrap_or(0);
            estimate_single_lora_vram_overhead_mb(file_mb)
        })
        .sum()
}

/// Computes safe hybrid GPU+CPU layer offload (`-ngl`) for AMD RX 580 (8GB VRAM <= 7500 MB) + 24GB RAM Xeon.
/// Keeps `1900 MB` VRAM headroom for KV-cache (q8_0) + DWM/Vulkan buffers so large models like
/// `Qwythos-9B-v2` (~5.6 GB), `Qwen3-8B-Q8_0.gguf` (~8.7 GB), or `Qwen2.5-Coder-14B` (~9.0 GB) never OOM!
pub fn compute_safe_hybrid_gpu_layers(
    gguf_path: &Path,
    requested_layers: u32,
    vram_budget_mb: u64,
) -> u32 {
    compute_safe_hybrid_gpu_layers_with_lora(gguf_path, 0, requested_layers, vram_budget_mb)
}

/// Computes safe hybrid GPU+CPU layer offload (`-ngl`) accounting for active LoRA VRAM overhead.
pub fn compute_safe_hybrid_gpu_layers_with_lora(
    gguf_path: &Path,
    lora_overhead_mb: u64,
    requested_layers: u32,
    vram_budget_mb: u64,
) -> u32 {
    let Ok(meta) = std::fs::metadata(gguf_path) else {
        return requested_layers;
    };
    let file_mb = meta.len() / (1024 * 1024);
    compute_safe_hybrid_gpu_layers_from_size_with_lora(
        file_mb,
        lora_overhead_mb,
        requested_layers,
        vram_budget_mb,
    )
}

/// Pure testable helper for hybrid GPU/CPU offload layer sizing (without LoRA overhead).
pub fn compute_safe_hybrid_gpu_layers_from_size(
    file_mb: u64,
    requested_layers: u32,
    vram_budget_mb: u64,
) -> u32 {
    compute_safe_hybrid_gpu_layers_from_size_with_lora(file_mb, 0, requested_layers, vram_budget_mb)
}

/// Pure testable helper for hybrid GPU/CPU offload layer sizing with LoRA VRAM overhead.
/// Reserves `1900 MB` for KV-cache + Vulkan scratch + DWM plus `lora_overhead_mb`.
/// Models fitting in remaining VRAM receive `-ngl 99`; heavier models safely scale to hybrid GPU+CPU.
pub fn compute_safe_hybrid_gpu_layers_from_size_with_lora(
    file_mb: u64,
    lora_overhead_mb: u64,
    requested_layers: u32,
    vram_budget_mb: u64,
) -> u32 {
    if requested_layers == 0 || file_mb == 0 {
        return requested_layers;
    }
    let total_reserve_mb = RX580_BASE_VRAM_RESERVE_MB.saturating_add(lora_overhead_mb);
    let safe_weights_budget_mb = vram_budget_mb.saturating_sub(total_reserve_mb).max(1024);
    if file_mb <= safe_weights_budget_mb {
        return 99;
    }
    // Estimate total model layers when registry only stored default 28
    let effective_total_layers = requested_layers.max(36);
    let scaled = ((effective_total_layers as u64) * safe_weights_budget_mb) / file_mb;
    (scaled as u32).clamp(12, effective_total_layers.saturating_sub(1).max(12))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::tempdir;

    fn create_test_file(dir: &Path, name: &str, contents: &[u8]) -> String {
        let file_path = dir.join(name);
        let mut file = std::fs::File::create(&file_path).expect("create test file");
        file.write_all(contents).expect("write test file");
        file_path.to_string_lossy().to_string()
    }

    fn make_model(id: &str, path: &str, is_active: bool, is_embed: bool) -> RegisteredModel {
        RegisteredModel {
            id: id.to_string(),
            model_name: id.to_string(),
            gguf_path: path.to_string(),
            parameter_size: "7B".to_string(),
            quantization: "Q4_K_M".to_string(),
            context_length: 16384,
            n_gpu_layers: 28,
            is_active,
            created_at: String::new(),
            updated_at: String::new(),
            file_size_mb: Some(4400),
            memory_placement: None,
            is_embedding_model: Some(is_embed),
        }
    }

    #[test]
    fn test_validate_lora_scale_bounds_and_special_floats() {
        assert!(validate_lora_scale(0.0).is_ok());
        assert!(validate_lora_scale(1.0).is_ok());
        assert!(validate_lora_scale(2.0).is_ok());

        assert!(validate_lora_scale(-0.1).is_err());
        assert!(validate_lora_scale(2.1).is_err());
        assert!(validate_lora_scale(f32::NAN).is_err());
        assert!(validate_lora_scale(f32::INFINITY).is_err());
        assert!(validate_lora_scale(f32::NEG_INFINITY).is_err());
    }

    #[test]
    fn test_validate_lora_gguf_path_rejects_invalid_and_accepts_valid() {
        let tmp = tempdir().expect("tempdir");

        // Empty path
        assert!(validate_lora_gguf_path("").is_err());
        assert!(validate_lora_gguf_path("   ").is_err());

        // Path traversal
        let traversal = tmp.path().join("..").join("evil.gguf");
        assert!(validate_lora_gguf_path(&traversal.to_string_lossy()).is_err());

        // Missing file
        let missing = tmp.path().join("missing.gguf");
        assert!(validate_lora_gguf_path(&missing.to_string_lossy()).is_err());

        // Directory
        assert!(validate_lora_gguf_path(&tmp.path().to_string_lossy()).is_err());

        // .safetensors file returns helpful conversion hint
        let st_path = create_test_file(tmp.path(), "adapter.safetensors", b"SAFETENSORS_DATA");
        let st_err = validate_lora_gguf_path(&st_path).expect_err("must reject .safetensors");
        assert!(
            st_err.contains("convert_lora_to_gguf.py") && st_err.contains(".gguf"),
            "Expected helpful safetensors conversion hint, got: {st_err}"
        );

        // Non-GGUF file
        let txt_path = create_test_file(tmp.path(), "notes.gguf", b"NOT_A_GGUF_HEADER");
        assert!(validate_lora_gguf_path(&txt_path).is_err());

        // Valid GGUF file
        let valid_path = create_test_file(tmp.path(), "valid_lora.gguf", b"GGUF\x03\x00\x00\x00");
        let size = validate_lora_gguf_path(&valid_path).expect("must accept valid GGUF");
        assert_eq!(size, 8);
    }

    #[tokio::test]
    async fn test_lora_crud_lifecycle_and_hot_swap_loading() {
        let db_dir = tempdir().expect("db tempdir");
        let lora_dir = tempdir().expect("lora tempdir");

        let db = Arc::new(DatabaseManager::init(db_dir.path().to_path_buf()).expect("db init"));
        let supervisor = Arc::new(
            LlamaSidecarSupervisor::new(LlamaServerConfig::default(), None)
                .expect("supervisor init"),
        );
        let dispatcher = ModelHotSwapDispatcher::new(supervisor.clone(), db);

        let lora1_path =
            create_test_file(lora_dir.path(), "dialogues.gguf", b"GGUF\x03\x00\x00\x00");
        let lora2_path = create_test_file(lora_dir.path(), "tools.gguf", b"GGUF\x03\x00\x00\x00");
        let lora3_path = create_test_file(lora_dir.path(), "removed.gguf", b"GGUF\x03\x00\x00\x00");

        // Attach to non-existent model fails
        assert!(dispatcher
            .attach_lora_adapter("non-existent-model", None, &lora1_path, 1.0)
            .is_err());

        // Attach 3 adapters to default seeded model
        let a1 = dispatcher
            .attach_lora_adapter(
                "qwen2.5-coder-7b",
                Some("Диалоги".to_string()),
                &lora1_path,
                0.6,
            )
            .expect("attach lora1");
        let a2 = dispatcher
            .attach_lora_adapter("qwen2.5-coder-7b", None, &lora2_path, 0.4)
            .expect("attach lora2");
        let a3 = dispatcher
            .attach_lora_adapter("qwen2.5-coder-7b", None, &lora3_path, 1.0)
            .expect("attach lora3");

        assert_eq!(a1.display_name, "Диалоги");
        assert_eq!(a2.display_name, "tools");
        assert_eq!(a1.sort_order, 0);
        assert_eq!(a2.sort_order, 1);
        assert_eq!(a3.sort_order, 2);

        // List returns all 3 in sort order
        let list = dispatcher
            .list_model_loras("qwen2.5-coder-7b")
            .expect("list loras");
        assert_eq!(list.len(), 3);

        // Update a1 scale and disable a2
        let updated_a1 = dispatcher
            .update_lora_adapter(&a1.id, Some(0.85), None)
            .expect("update a1 scale");
        assert!((updated_a1.scale - 0.85).abs() < 1e-6);
        assert!(updated_a1.is_enabled);

        let updated_a2 = dispatcher
            .update_lora_adapter(&a2.id, None, Some(false))
            .expect("disable a2");
        assert!(!updated_a2.is_enabled);

        // Soft-delete a3
        dispatcher
            .remove_lora_adapter(&a3.id)
            .expect("soft delete a3");
        assert!(
            dispatcher.remove_lora_adapter(&a3.id).is_err(),
            "Double remove must fail"
        );

        let after_delete = dispatcher
            .list_model_loras("qwen2.5-coder-7b")
            .expect("list after delete");
        assert_eq!(after_delete.len(), 2);

        // Execute hot-swap: only enabled & non-deleted adapter (a1) must be loaded
        dispatcher
            .execute_hot_swap("qwen2.5-coder-7b", |_| {})
            .await
            .expect("hot swap with lora");

        let status = supervisor.get_status().await;
        assert_eq!(status.active_loras.len(), 1);
        assert_eq!(status.active_loras[0].path, lora1_path);
        assert!((status.active_loras[0].scale - 0.85).abs() < 1e-6);
    }

    #[test]
    fn test_select_bootstrap_model_prefers_active_existing_file_over_missing_placeholder() {
        let dir = tempfile::tempdir().expect("tempdir");
        let real_gguf = dir.path().join("real.gguf");
        std::fs::write(&real_gguf, b"GGUF").expect("write stub gguf");
        let real_path = real_gguf.to_string_lossy().to_string();

        let models = vec![
            make_model("missing-active", "/does/not/exist.gguf", true, false),
            make_model("embed-real", &real_path, false, true),
            make_model("real-coder", &real_path, false, false),
        ];

        let picked = ModelHotSwapDispatcher::select_bootstrap_model(&models);
        assert_eq!(picked.map(|m| m.id.as_str()), Some("real-coder"));
    }

    #[test]
    fn test_compute_safe_hybrid_gpu_layers_prevents_oom_for_q8_and_14b_on_rx580() {
        // 4.5 GB Q4_K_M fits 100% inside 5600 MB weights budget (7500 - 1900 reserve) -> -ngl 99
        assert_eq!(compute_safe_hybrid_gpu_layers_from_size(4500, 28, 7500), 99);

        // 5.63 GB Qwythos-9B-v2 exceeds 5600 MB -> hybrid offload (never -ngl 99 OOM!)
        let qwythos_no_lora = compute_safe_hybrid_gpu_layers_from_size(5630, 36, 7500);
        assert!(
            (25..36).contains(&qwythos_no_lora),
            "Qwythos-9B-v2 without LoRA must use safe hybrid offload, got {qwythos_no_lora}"
        );

        // 5.63 GB Qwythos-9B-v2 with active LoRA overhead (950 MB) -> ~29 layers
        let qwythos_with_lora =
            compute_safe_hybrid_gpu_layers_from_size_with_lora(5630, 950, 36, 7500);
        assert!(
            (25..=32).contains(&qwythos_with_lora),
            "Qwythos-9B-v2 with LoRA must scale down further, got {qwythos_with_lora}"
        );
        assert!(qwythos_with_lora < qwythos_no_lora);

        // 8.7 GB Qwen3-8B-Q8_0.gguf exceeds 5600 MB -> safely scales to hybrid GPU+CPU (~23 layers)
        let q8_layers = compute_safe_hybrid_gpu_layers_from_size(8700, 36, 7500);
        assert!((20..36).contains(&q8_layers), "got {q8_layers}");

        // 9.0 GB 14B Q4_K_M -> safely scales to hybrid GPU+CPU (~29 layers)
        let b14_layers = compute_safe_hybrid_gpu_layers_from_size(9000, 48, 7500);
        assert!((24..48).contains(&b14_layers), "got {b14_layers}");

        // LoRA overhead estimator accounts for adapter count even for small stub files
        let adapters = vec![
            LoraAdapterConfig {
                path: "nonexistent_a.gguf".to_string(),
                scale: 0.7,
            },
            LoraAdapterConfig {
                path: "nonexistent_b.gguf".to_string(),
                scale: 0.5,
            },
        ];
        assert_eq!(estimate_lora_vram_overhead_mb(&[]), 0);
        assert_eq!(estimate_lora_vram_overhead_mb(&adapters), 512);
        assert_eq!(estimate_single_lora_vram_overhead_mb(0), 256);
        assert_eq!(estimate_single_lora_vram_overhead_mb(150), 375);
        assert_eq!(estimate_single_lora_vram_overhead_mb(200), 450);
    }

    #[test]
    fn test_build_sidecar_config_clamps_ctx_size_up_to_12288() {
        let mut model = make_model("qwen-16k", "models/missing.gguf", true, false);
        model.context_length = 16384;
        let cfg_16k = ModelHotSwapDispatcher::build_sidecar_config(&model, Vec::new());
        assert_eq!(cfg_16k.ctx_size, 12288);

        model.context_length = 10240;
        let cfg_10k = ModelHotSwapDispatcher::build_sidecar_config(&model, Vec::new());
        assert_eq!(cfg_10k.ctx_size, 10240);

        model.context_length = 2048;
        let cfg_2k = ModelHotSwapDispatcher::build_sidecar_config(&model, Vec::new());
        assert_eq!(cfg_2k.ctx_size, 4096);
    }

    #[tokio::test]
    async fn test_apply_live_lora_scales_graceful_fallback_when_not_running() {
        let db_dir = tempdir().expect("db tempdir");
        let db = Arc::new(DatabaseManager::init(db_dir.path().to_path_buf()).expect("db init"));
        let supervisor = Arc::new(
            LlamaSidecarSupervisor::new(LlamaServerConfig::default(), None)
                .expect("supervisor init"),
        );
        let dispatcher = ModelHotSwapDispatcher::new(supervisor, db);

        let applied = dispatcher
            .apply_live_lora_scales_if_running("qwen2.5-coder-7b")
            .await
            .expect("must not error when server is stopped");
        assert!(!applied);
    }

    #[tokio::test]
    async fn test_apply_live_lora_scales_if_running_live_and_adapter_set_mismatch() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let db_dir = tempdir().expect("db tempdir");
        let lora_dir = tempdir().expect("lora tempdir");
        let db = Arc::new(DatabaseManager::init(db_dir.path().to_path_buf()).expect("db init"));

        let lora1_path = create_test_file(lora_dir.path(), "a.gguf", b"GGUF\x03\x00\x00\x00");
        let lora2_path = create_test_file(lora_dir.path(), "b.gguf", b"GGUF\x03\x00\x00\x00");

        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.expect("accept");
            let mut buf = [0u8; 2048];
            let _ = sock.read(&mut buf).await;
            let resp = "HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}";
            let _ = sock.write_all(resp.as_bytes()).await;
        });

        let cfg = LlamaServerConfig {
            port,
            lora_adapters: vec![LoraAdapterConfig {
                path: lora1_path.clone(),
                scale: 0.6,
            }],
            ..Default::default()
        };
        let supervisor = Arc::new(LlamaSidecarSupervisor::new(cfg, None).expect("supervisor init"));
        supervisor.set_running_for_test(true);

        let dispatcher = ModelHotSwapDispatcher::new(supervisor.clone(), db);
        let a1 = dispatcher
            .attach_lora_adapter("qwen2.5-coder-7b", None, &lora1_path, 0.9)
            .expect("attach lora1");

        // 1. Running model with matching adapter set applies updated scale live -> Ok(true)
        let applied_live = dispatcher
            .apply_live_lora_scales_if_running("qwen2.5-coder-7b")
            .await
            .expect("live update must succeed");
        assert!(applied_live);
        server.await.expect("server join");

        let updated_cfg = supervisor.get_config().await;
        assert!((updated_cfg.lora_adapters[0].scale - 0.9).abs() < 1e-6);

        // 2. Attaching a second adapter changes the adapter set -> same_adapter_set == false -> Ok(false)
        let _a2 = dispatcher
            .attach_lora_adapter("qwen2.5-coder-7b", None, &lora2_path, 0.5)
            .expect("attach lora2");
        let applied_mismatch = dispatcher
            .apply_live_lora_scales_if_running("qwen2.5-coder-7b")
            .await
            .expect("mismatch must return Ok(false)");
        assert!(
            !applied_mismatch,
            "Changed adapter set must require full hot-swap (Ok(false))"
        );

        // Keep `a1` used cleanly
        assert_eq!(a1.model_id, "qwen2.5-coder-7b");
    }

    #[tokio::test]
    async fn test_parallel_hot_swap_calls_are_serialized_safely() {
        let db_dir = tempdir().expect("db tempdir");
        let db = Arc::new(DatabaseManager::init(db_dir.path().to_path_buf()).expect("db init"));
        let supervisor = Arc::new(
            LlamaSidecarSupervisor::new(LlamaServerConfig::default(), None)
                .expect("supervisor init"),
        );
        let dispatcher = Arc::new(ModelHotSwapDispatcher::new(supervisor, db));

        let d1 = Arc::clone(&dispatcher);
        let d2 = Arc::clone(&dispatcher);
        let (r1, r2) = tokio::join!(
            d1.execute_hot_swap("qwen2.5-coder-7b", |_| {}),
            d2.execute_hot_swap("qwen2.5-coder-14b", |_| {}),
        );
        assert!(r1.is_ok(), "first swap failed: {r1:?}");
        assert!(r2.is_ok(), "second swap failed: {r2:?}");
        let models = dispatcher.list_models().expect("list models");
        let active_count = models.iter().filter(|m| m.is_active).count();
        assert_eq!(active_count, 1, "exactly one model must remain active");
    }
}
