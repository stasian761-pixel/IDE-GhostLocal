use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

use crate::supervisor::configure_hidden_tokio_command;
use crate::supervisor::job_object::Win32JobSupervisor;

/// Configuration for a single LoRA adapter attached to llama-server.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LoraAdapterConfig {
    pub path: String,
    pub scale: f32,
}

/// Returns the expected default folder path where the user can place `llama-server.exe`.
pub fn default_expected_binary_hint() -> String {
    let bin_name = if cfg!(target_os = "windows") {
        "llama-server.exe"
    } else {
        "llama-server"
    };
    if let Ok(appdata) = std::env::var("APPDATA") {
        if !appdata.trim().is_empty() {
            return PathBuf::from(appdata)
                .join("LocalGhost")
                .join("bin")
                .join(bin_name)
                .to_string_lossy()
                .to_string();
        }
    }
    format!("bin/{bin_name}")
}

/// Resolves the `llama-server` executable across configured, app-local, dev, and PATH locations.
pub fn resolve_llama_server_binary(configured_path: &str) -> Option<PathBuf> {
    let trimmed = configured_path.trim();
    if !trimmed.is_empty() {
        let direct = PathBuf::from(trimmed);
        if direct.is_file() {
            return Some(direct);
        }
    }

    let bin_name = if cfg!(target_os = "windows") {
        "llama-server.exe"
    } else {
        "llama-server"
    };

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        let mut cur = exe.parent();
        for _ in 0..5 {
            let Some(dir) = cur else {
                break;
            };
            candidates.push(dir.join("bin").join(bin_name));
            candidates.push(dir.join(bin_name));
            cur = dir.parent();
        }
    }

    for env_key in ["APPDATA", "LOCALAPPDATA"] {
        if let Ok(base) = std::env::var(env_key) {
            if !base.trim().is_empty() {
                candidates.push(
                    PathBuf::from(base)
                        .join("LocalGhost")
                        .join("bin")
                        .join(bin_name),
                );
            }
        }
    }

    candidates.push(PathBuf::from("bin").join(bin_name));
    candidates.push(PathBuf::from("src-tauri").join("bin").join(bin_name));

    if let Some(found) = candidates.into_iter().find(|p| p.is_file()) {
        return Some(found);
    }

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(bin_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    None
}

/// Configuration for the llama-server.exe Vulkan 1.3 sidecar on AMD Radeon RX 580 (8GB).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LlamaServerConfig {
    pub binary_path: String,
    pub model_path: String,
    pub host: String,
    pub port: u16,
    pub n_gpu_layers: u32,
    pub ctx_size: u32,
    pub batch_size: u32,
    pub threads: u32,
    pub cache_type_k: String,
    pub cache_type_v: String,
    #[serde(default)]
    pub lora_adapters: Vec<LoraAdapterConfig>,
    #[serde(default)]
    pub lora_path: Option<String>,
}

impl Default for LlamaServerConfig {
    fn default() -> Self {
        Self {
            binary_path: "bin/llama-server.exe".into(),
            model_path: "models/Qwen2.5-Coder-7B-Instruct-Q5_K_M.gguf".into(),
            host: "127.0.0.1".into(),
            port: 11434,
            n_gpu_layers: 28, // Complete offload of 28 layers for AMD RX 580 (8GB VRAM)
            ctx_size: 16384,  // 16k context window
            batch_size: 512,
            threads: 10, // 10 physical cores of Xeon E5-2630 v4 (avoids HT penalty)
            cache_type_k: "q8_0".into(),
            cache_type_v: "q8_0".into(),
            lora_adapters: Vec::new(),
            lora_path: None,
        }
    }
}

/// Runtime capabilities supported by the installed `llama-server` binary.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LlamaServerCapabilities {
    pub supports_jinja: bool,
    pub supports_cache_ram: bool,
    pub supports_reasoning_format: bool,
    pub supports_reasoning_budget: bool,
    pub supports_no_reasoning_preserve: bool,
    pub supports_spec_type: bool,
}

const REASONING_MODEL_MARKERS: &[&str] = &["qwen3", "qwythos", "deepseek-r1", "qwq", "r1-distill"];

/// Returns `true` when the GGUF filename belongs to a reasoning/thinking model family.
pub fn is_reasoning_model_filename(path: &std::path::Path) -> bool {
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .or_else(|| path.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    REASONING_MODEL_MARKERS
        .iter()
        .any(|marker| name.contains(marker))
}

/// Parses `llama-server --help` output to determine supported optimization flags.
pub fn parse_capabilities_from_help(help_text: &str) -> LlamaServerCapabilities {
    LlamaServerCapabilities {
        supports_jinja: help_text.contains("--jinja"),
        supports_cache_ram: help_text.contains("--cache-ram"),
        supports_reasoning_format: help_text.contains("--reasoning-format"),
        supports_reasoning_budget: help_text.contains("--reasoning-budget"),
        supports_no_reasoning_preserve: help_text.contains("--no-reasoning-preserve"),
        supports_spec_type: help_text.contains("--spec-type"),
    }
}

/// Probes `llama-server --help` to safely detect supported flags without crashing older builds.
pub async fn detect_binary_capabilities(bin_path: &std::path::Path) -> LlamaServerCapabilities {
    let mut cmd = Command::new(bin_path);
    cmd.arg("--help")
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    configure_hidden_tokio_command(&mut cmd);

    match tokio::time::timeout(Duration::from_secs(3), cmd.output()).await {
        Ok(Ok(output)) => {
            let mut combined = String::from_utf8_lossy(&output.stdout).to_string();
            combined.push('\n');
            combined.push_str(&String::from_utf8_lossy(&output.stderr));
            parse_capabilities_from_help(&combined)
        }
        _ => LlamaServerCapabilities::default(),
    }
}

impl LlamaServerConfig {
    /// Formats base command-line arguments for llama-server.exe (safe defaults).
    pub fn build_args(&self) -> Vec<String> {
        self.build_args_with_capabilities(&LlamaServerCapabilities::default())
    }

    /// Collects deduplicated, non-empty LoRA adapters in deterministic load order.
    fn effective_lora_adapters(&self) -> Vec<LoraAdapterConfig> {
        let mut adapters: Vec<LoraAdapterConfig> = Vec::new();
        for adapter in &self.lora_adapters {
            let trimmed = adapter.path.trim();
            if !trimmed.is_empty() && !adapters.iter().any(|a| a.path == trimmed) {
                adapters.push(LoraAdapterConfig {
                    path: trimmed.to_string(),
                    scale: adapter.scale,
                });
            }
        }
        if let Some(ref lora) = self.lora_path {
            let trimmed = lora.trim();
            if !trimmed.is_empty() && !adapters.iter().any(|a| a.path == trimmed) {
                adapters.push(LoraAdapterConfig {
                    path: trimmed.to_string(),
                    scale: 1.0,
                });
            }
        }
        adapters
    }

    /// Formats command-line arguments for llama-server.exe with detected binary capabilities.
    /// Keeps RX 580 8GB safe invariants (`-fa auto`, `-np 1`, `-ub 256`, `q8_0` KV-cache).
    pub fn build_args_with_capabilities(&self, caps: &LlamaServerCapabilities) -> Vec<String> {
        let mut args = vec![
            "-m".to_string(),
            self.model_path.clone(),
            "--host".to_string(),
            self.host.clone(),
            "--port".to_string(),
            self.port.to_string(),
            "-ngl".to_string(),
            self.n_gpu_layers.to_string(),
            "-c".to_string(),
            self.ctx_size.to_string(),
            "-np".to_string(),
            "1".to_string(),
            "-b".to_string(),
            self.batch_size.to_string(),
            "-ub".to_string(),
            "256".to_string(),
            "-fa".to_string(),
            "auto".to_string(),
            "-t".to_string(),
            self.threads.to_string(),
            "--cache-type-k".to_string(),
            self.cache_type_k.clone(),
            "--cache-type-v".to_string(),
            self.cache_type_v.clone(),
            "--cont-batching".to_string(),
        ];

        self.append_capability_args(&mut args, caps);

        // Always use `--lora path1,path2` instead of `--lora-scaled FNAME:SCALE` because
        // llama-server splits `--lora-scaled` on `:`, which breaks Windows drive-letter paths (e.g. `G:\...`).
        // Custom scales (`!= 1.0`) are applied dynamically via `POST /lora-adapters` after startup.
        let lora_paths: Vec<String> = self
            .effective_lora_adapters()
            .into_iter()
            .map(|a| a.path)
            .collect();
        if !lora_paths.is_empty() {
            args.push("--lora".to_string());
            args.push(lora_paths.join(","));
        }

        args
    }

    /// Appends capability-gated and model-aware optimization flags.
    fn append_capability_args(&self, args: &mut Vec<String>, caps: &LlamaServerCapabilities) {
        if caps.supports_jinja {
            args.push("--jinja".to_string());
        }
        if caps.supports_cache_ram {
            args.push("--cache-ram".to_string());
            args.push("4096".to_string());
        }
        let is_reasoning = is_reasoning_model_filename(std::path::Path::new(&self.model_path));
        if is_reasoning && caps.supports_reasoning_format {
            args.push("--reasoning-format".to_string());
            args.push("deepseek".to_string());
        }
        if is_reasoning && caps.supports_reasoning_budget {
            args.push("--reasoning-budget".to_string());
            args.push("1024".to_string());
        }
        if is_reasoning && caps.supports_no_reasoning_preserve {
            args.push("--no-reasoning-preserve".to_string());
        }
        if caps.supports_spec_type {
            args.push("--spec-type".to_string());
            args.push("ngram-simple".to_string());
        }
    }
}

/// Builds the JSON payload for `POST /lora-adapters` unconditionally for any non-empty adapter list.
/// Used for live scale updates where an adapter's scale may be reset back to `1.0`.
pub fn build_lora_scale_payload_always(
    adapters: &[LoraAdapterConfig],
) -> Option<serde_json::Value> {
    if adapters.is_empty() {
        return None;
    }

    let entries: Vec<serde_json::Value> = adapters
        .iter()
        .enumerate()
        .map(|(id, adapter)| {
            let scale = (f64::from(adapter.scale) * 1000.0).round() / 1000.0;
            serde_json::json!({
                "id": id,
                "scale": scale,
            })
        })
        .collect();

    Some(serde_json::Value::Array(entries))
}

/// Builds the JSON payload for `POST /lora-adapters` when any adapter uses a custom scale (`!= 1.0`).
/// Returns `None` when no adapters are configured or all scales are within `0.005` of `1.0`.
pub fn build_lora_scale_payload(adapters: &[LoraAdapterConfig]) -> Option<serde_json::Value> {
    if adapters.is_empty() || adapters.iter().all(|a| (a.scale - 1.0).abs() < 0.005) {
        return None;
    }
    build_lora_scale_payload_always(adapters)
}

fn is_loopback_host(host: &str) -> bool {
    matches!(host, "127.0.0.1" | "localhost" | "::1")
}

fn is_retryable_lora_status(status: reqwest::StatusCode, body: &str) -> bool {
    status == reqwest::StatusCode::SERVICE_UNAVAILABLE
        || body.to_ascii_lowercase().contains("loading")
}

/// Status snapshot of the sidecar process.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LlamaSidecarStatus {
    pub is_running: bool,
    pub host: String,
    pub port: u16,
    pub model_path: String,
    pub n_gpu_layers: u32,
    pub ctx_size: u32,
    #[serde(default)]
    pub active_loras: Vec<LoraAdapterConfig>,
}

/// Supervisor responsible for lifecycle, health monitoring, and crash recovery of llama-server.
pub struct LlamaSidecarSupervisor {
    config: Mutex<LlamaServerConfig>,
    child_process: Arc<Mutex<Option<Child>>>,
    last_stderr: Arc<Mutex<VecDeque<String>>>,
    is_running: Arc<AtomicBool>,
    job_supervisor: Option<Arc<Win32JobSupervisor>>,
    client: reqwest::Client,
}

impl LlamaSidecarSupervisor {
    /// Creates a new LlamaSidecarSupervisor instance.
    pub fn new(
        config: LlamaServerConfig,
        job_supervisor: Option<Arc<Win32JobSupervisor>>,
    ) -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(2))
            .build()
            .map_err(|e| format!("Failed to create reqwest client: {e}"))?;

        Ok(Self {
            config: Mutex::new(config),
            child_process: Arc::new(Mutex::new(None)),
            last_stderr: Arc::new(Mutex::new(VecDeque::with_capacity(25))),
            is_running: Arc::new(AtomicBool::new(false)),
            job_supervisor,
            client,
        })
    }

    /// Returns current configuration.
    pub async fn get_config(&self) -> LlamaServerConfig {
        self.config.lock().await.clone()
    }

    /// Returns the OpenAI-compatible chat completions URL for the active sidecar configuration.
    pub async fn endpoint_url(&self) -> String {
        let cfg = self.config.lock().await;
        format!("http://{}:{}/v1/chat/completions", cfg.host, cfg.port)
    }

    /// Resolves the live `(host, port)` pair (using active sidecar or probing loopback fallback).
    pub async fn resolve_live_host_port(&self) -> (String, u16) {
        let cfg = self.config.lock().await.clone();
        if self.is_running() {
            return (cfg.host, cfg.port);
        }
        self.probe_live_endpoint()
            .await
            .unwrap_or((cfg.host, cfg.port))
    }

    /// Returns current status snapshot.
    pub async fn get_status(&self) -> LlamaSidecarStatus {
        let cfg = self.config.lock().await;
        LlamaSidecarStatus {
            is_running: self.is_running.load(Ordering::SeqCst),
            host: cfg.host.clone(),
            port: cfg.port,
            model_path: cfg.model_path.clone(),
            n_gpu_layers: cfg.n_gpu_layers,
            ctx_size: cfg.ctx_size,
            active_loras: cfg.lora_adapters.clone(),
        }
    }

    /// Replaces the stored configuration without spawning the binary (used in simulated/dev mode).
    pub async fn set_config(&self, new_config: LlamaServerConfig) {
        let mut cfg_lock = self.config.lock().await;
        *cfg_lock = new_config;
    }

    /// Spawns the llama-server.exe process and attaches it to the Win32 JobObject.
    pub async fn spawn_sidecar(&self) -> Result<(), String> {
        let config = self.config.lock().await.clone();

        // Terminate any existing instance first
        self.terminate_sidecar().await?;

        let resolved_bin = resolve_llama_server_binary(&config.binary_path).ok_or_else(|| {
            format!(
                "Бинарник llama-server не найден ('{}'). Поместите его в {}",
                config.binary_path,
                default_expected_binary_hint()
            )
        })?;

        let caps = detect_binary_capabilities(&resolved_bin).await;
        let args = config.build_args_with_capabilities(&caps);
        let mut cmd = Command::new(&resolved_bin);
        if let Some(bin_dir) = resolved_bin.parent() {
            cmd.current_dir(bin_dir);
        }
        cmd.args(&args)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::piped());

        configure_hidden_tokio_command(&mut cmd);

        let mut child = cmd.spawn().map_err(|e| {
            format!(
                "Failed to execute sidecar binary '{}': {e}",
                resolved_bin.display()
            )
        })?;

        // Drain stderr in background to prevent Windows 4KB pipe buffer deadlock
        // and retain the tail for instant crash diagnostics.
        {
            let mut log_buf = self.last_stderr.lock().await;
            log_buf.clear();
        }
        if let Some(stderr) = child.stderr.take() {
            let log_buf = Arc::clone(&self.last_stderr);
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let trimmed = line.trim().to_string();
                    if trimmed.is_empty() {
                        continue;
                    }
                    let mut guard = log_buf.lock().await;
                    if guard.len() >= 25 {
                        guard.pop_front();
                    }
                    guard.push_back(trimmed);
                }
            });
        }

        // Assign child process handle to Win32 JobObject
        if let Some(ref supervisor) = self.job_supervisor {
            #[cfg(target_os = "windows")]
            if let Some(raw_handle) = child.raw_handle() {
                if let Err(err) = supervisor.assign_process(raw_handle) {
                    tracing::warn!(
                        target: "localghost::inference::sidecar",
                        error = %err,
                        "Не удалось привязать процесс llama-server к Win32 JobObject"
                    );
                }
            }
        }

        {
            let mut lock = self.child_process.lock().await;
            *lock = Some(child);
        }
        self.is_running.store(true, Ordering::SeqCst);

        // Await server readiness (cold 8GB+ GGUF read from HDD/SSD can take up to 90s;
        // premature process exits fail immediately via try_wait() inside wait_for_health).
        if let Err(e) = self.wait_for_health(Duration::from_secs(90)).await {
            self.terminate_sidecar().await?;
            return Err(e);
        }

        if let Err(e) = self.apply_lora_scales(&config).await {
            let _ = self.terminate_sidecar().await;
            return Err(e);
        }

        Ok(())
    }

    /// Applies custom per-adapter LoRA scales (`!= 1.0`) via loopback `POST /lora-adapters`.
    pub async fn apply_lora_scales(&self, config: &LlamaServerConfig) -> Result<(), String> {
        let adapters = config.effective_lora_adapters();
        let Some(payload) = build_lora_scale_payload(&adapters) else {
            return Ok(());
        };
        self.post_lora_scales_with_retry(&config.host, config.port, &payload, adapters.len())
            .await
    }

    /// Applies updated LoRA adapter scales dynamically to a live running `llama-server`
    /// without restarting the GGUF model, updating stored `config.lora_adapters` scales on success.
    pub async fn apply_live_lora_scales(
        &self,
        adapters: &[LoraAdapterConfig],
    ) -> Result<(), String> {
        let Some(payload) = build_lora_scale_payload_always(adapters) else {
            return Ok(());
        };
        let (host, port) = {
            let cfg = self.config.lock().await;
            (cfg.host.clone(), cfg.port)
        };
        self.post_lora_scales_with_retry(&host, port, &payload, adapters.len())
            .await?;
        let mut cfg = self.config.lock().await;
        cfg.lora_adapters = adapters.to_vec();
        Ok(())
    }

    async fn send_lora_scales_once(
        &self,
        url: &str,
        payload: &serde_json::Value,
    ) -> Result<(), (String, bool)> {
        let resp = self
            .client
            .post(url)
            .json(payload)
            .send()
            .await
            .map_err(|err| (format!("Ошибка запроса к {url}: {err}"), true))?;

        if resp.status().is_success() {
            return Ok(());
        }
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        let msg = format!(
            "llama-server /lora-adapters вернул HTTP {status}: {}",
            body.trim()
        );
        Err((msg, is_retryable_lora_status(status, &body)))
    }

    async fn post_lora_scales_with_retry(
        &self,
        host: &str,
        port: u16,
        payload: &serde_json::Value,
        adapter_count: usize,
    ) -> Result<(), String> {
        if !is_loopback_host(host) {
            tracing::warn!(
                target: "localghost::inference::sidecar",
                host = %host,
                "Blocked non-loopback /lora-adapters request (Air-Gapped Shield)"
            );
            return Err(format!(
                "Запрос /lora-adapters заблокирован Air-Gapped Shield для не-loopback хоста '{host}'"
            ));
        }

        const MAX_ATTEMPTS: usize = 3;
        const RETRY_DELAY: Duration = Duration::from_millis(400);
        let url = format!("http://{host}:{port}/lora-adapters");
        let mut last_error = String::new();

        for attempt in 1..=MAX_ATTEMPTS {
            match self.send_lora_scales_once(&url, payload).await {
                Ok(()) => {
                    tracing::info!(
                        target: "localghost::inference::sidecar",
                        url = %url,
                        adapter_count,
                        attempt,
                        "Applied LoRA adapter scales via /lora-adapters"
                    );
                    return Ok(());
                }
                Err((err_msg, retryable)) => {
                    last_error = err_msg;
                    if !retryable || attempt == MAX_ATTEMPTS {
                        break;
                    }
                    tokio::time::sleep(RETRY_DELAY).await;
                }
            }
        }

        tracing::warn!(
            target: "localghost::inference::sidecar",
            url = %url,
            error = %last_error,
            "Не удалось применить веса LoRA-адаптеров через /lora-adapters после {MAX_ATTEMPTS} попыток"
        );
        Err(last_error)
    }

    /// Formats the recent stderr tail for concise error reporting.
    async fn format_stderr_tail(&self, max_lines: usize) -> String {
        let guard = self.last_stderr.lock().await;
        let skip = guard.len().saturating_sub(max_lines);
        guard
            .iter()
            .skip(skip)
            .cloned()
            .collect::<Vec<_>>()
            .join(" | ")
    }

    /// Polls `/health` endpoint until success, premature process exit, or timeout.
    pub async fn wait_for_health(&self, timeout: Duration) -> Result<(), String> {
        let config = self.config.lock().await.clone();
        let url = format!("http://{}:{}/health", config.host, config.port);
        let start = std::time::Instant::now();

        while start.elapsed() < timeout {
            // Fail fast if llama-server exited prematurely (e.g. Vulkan OOM or invalid flag)
            let exited_status = {
                let mut lock = self.child_process.lock().await;
                if let Some(child) = lock.as_mut() {
                    child.try_wait().ok().flatten()
                } else {
                    None
                }
            };
            if let Some(status) = exited_status {
                // Give stderr drainer a moment to flush final error lines
                tokio::time::sleep(Duration::from_millis(100)).await;
                let tail = self.format_stderr_tail(5).await;
                let detail = if tail.is_empty() {
                    String::new()
                } else {
                    format!(" — {tail}")
                };
                return Err(format!(
                    "Процесс llama-server завершился аварийно (код: {status}){detail}"
                ));
            }

            if let Ok(res) = self.client.get(&url).send().await {
                if res.status().is_success() {
                    if let Ok(body) = res.text().await {
                        if Self::parse_health_response(&body) {
                            return Ok(());
                        }
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }

        let tail = self.format_stderr_tail(3).await;
        let detail = if tail.is_empty() {
            String::new()
        } else {
            format!(" (последний лог: {tail})")
        };
        Err(format!(
            "Health check timeout ({:.1}s) for {url}{detail}",
            timeout.as_secs_f64()
        ))
    }

    /// Validates the health payload from llama-server.
    /// Returns `true` only when the model is actually loaded (`"ok"` or `"ready"`),
    /// rejecting `"loading model"` so LoRA scale calls never hit an unready server.
    pub fn parse_health_response(body: &str) -> bool {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(body) {
            val.get("status")
                .and_then(|s| s.as_str())
                .map(|s| s == "ok" || s == "ready")
                .unwrap_or(false)
        } else {
            body.trim() == "ok" || body.trim() == "OK"
        }
    }

    /// Restarts the sidecar within SLA (<3.5s recovery).
    pub async fn restart_sidecar(&self) -> Result<(), String> {
        self.terminate_sidecar().await?;
        tokio::time::sleep(Duration::from_millis(300)).await;
        self.spawn_sidecar().await
    }

    /// Checks whether sidecar process is currently running.
    pub fn is_running(&self) -> bool {
        self.is_running.load(Ordering::SeqCst)
    }

    #[cfg(test)]
    pub(crate) fn set_running_for_test(&self, running: bool) {
        self.is_running.store(running, Ordering::SeqCst);
    }

    /// Updates configuration and spawns new sidecar instance.
    pub async fn update_config_and_spawn(
        &self,
        new_config: LlamaServerConfig,
    ) -> Result<(), String> {
        self.terminate_sidecar().await?;
        {
            let mut cfg_lock = self.config.lock().await;
            *cfg_lock = new_config;
        }
        self.spawn_sidecar().await
    }

    /// Probes whether an OpenAI-compatible local inference server is responding on the configured
    /// port (default 11434) or standard `llama-server` fallback port (8080).
    pub async fn probe_live_endpoint(&self) -> Option<(String, u16)> {
        let cfg = self.config.lock().await.clone();
        let mut endpoints = vec![(cfg.host.clone(), cfg.port)];
        if cfg.port != 8080 {
            endpoints.push(("127.0.0.1".to_string(), 8080));
        }
        for (host, port) in endpoints {
            for path in ["/health", "/v1/models"] {
                let url = format!("http://{host}:{port}{path}");
                if let Ok(resp) = self
                    .client
                    .get(&url)
                    .timeout(Duration::from_millis(800))
                    .send()
                    .await
                {
                    if resp.status().is_success() {
                        return Some((host, port));
                    }
                }
            }
        }
        None
    }

    /// Safely terminates the running sidecar process.
    pub async fn terminate_sidecar(&self) -> Result<(), String> {
        let mut lock = self.child_process.lock().await;
        if let Some(mut child) = lock.take() {
            let _ = child.kill().await;
        }
        self.is_running.store(false, Ordering::SeqCst);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_args_with_zero_loras() {
        let cfg = LlamaServerConfig::default();
        let args = cfg.build_args();
        assert!(!args.contains(&"--lora".to_string()));
        assert!(!args.contains(&"--lora-scaled".to_string()));
    }

    #[test]
    fn test_build_args_with_single_windows_lora() {
        let win_path = r"G:\Модели для своей IDE\qwythos_v2_combined_lora_f16.gguf";
        let mut cfg = LlamaServerConfig::default();
        cfg.lora_adapters.push(LoraAdapterConfig {
            path: win_path.to_string(),
            scale: 1.0,
        });

        let args = cfg.build_args();
        assert!(!args.contains(&"--lora-scaled".to_string()));
        let idx = args
            .iter()
            .position(|a| a == "--lora")
            .expect("Expected --lora argument");
        assert_eq!(args[idx + 1], win_path);
    }

    #[test]
    fn test_build_args_with_multiple_loras() {
        let cfg = LlamaServerConfig {
            lora_adapters: vec![
                LoraAdapterConfig {
                    path: r"G:\loras\dialogues.gguf".to_string(),
                    scale: 0.6,
                },
                LoraAdapterConfig {
                    path: r"G:\loras\tools.gguf".to_string(),
                    scale: 0.4,
                },
            ],
            ..Default::default()
        };

        let args = cfg.build_args();
        assert!(!args.contains(&"--lora-scaled".to_string()));
        let idx = args
            .iter()
            .position(|a| a == "--lora")
            .expect("Expected --lora argument");
        assert_eq!(
            args[idx + 1],
            r"G:\loras\dialogues.gguf,G:\loras\tools.gguf"
        );
    }

    #[test]
    fn test_build_lora_scale_payload_none_for_empty_or_default_scales() {
        assert_eq!(build_lora_scale_payload(&[]), None);

        let default_adapters = vec![
            LoraAdapterConfig {
                path: r"G:\loras\one.gguf".to_string(),
                scale: 1.0,
            },
            LoraAdapterConfig {
                path: r"G:\loras\two.gguf".to_string(),
                scale: 1.002,
            },
        ];
        assert_eq!(build_lora_scale_payload(&default_adapters), None);
    }

    #[test]
    fn test_build_lora_scale_payload_returns_indexed_scales() {
        let adapters = vec![
            LoraAdapterConfig {
                path: r"G:\loras\dialogues.gguf".to_string(),
                scale: 0.6,
            },
            LoraAdapterConfig {
                path: r"G:\loras\tools.gguf".to_string(),
                scale: 0.4,
            },
        ];

        let payload = build_lora_scale_payload(&adapters);
        assert_eq!(
            payload,
            Some(serde_json::json!([
                {"id": 0, "scale": 0.6},
                {"id": 1, "scale": 0.4},
            ]))
        );
    }

    #[tokio::test]
    async fn test_get_status_returns_active_loras() {
        let cfg = LlamaServerConfig {
            lora_adapters: vec![LoraAdapterConfig {
                path: "loras/custom.gguf".to_string(),
                scale: 1.2,
            }],
            ..Default::default()
        };

        let supervisor = LlamaSidecarSupervisor::new(cfg, None).expect("Supervisor creation");
        let status = supervisor.get_status().await;

        assert_eq!(status.active_loras.len(), 1);
        assert_eq!(status.active_loras[0].path, "loras/custom.gguf");
        assert!((status.active_loras[0].scale - 1.2).abs() < f32::EPSILON);
    }

    #[test]
    fn test_resolve_llama_server_binary_finds_existing_file() {
        let dir = tempfile::tempdir().expect("tempdir");
        let fake_bin = dir.path().join("llama-server.exe");
        std::fs::write(&fake_bin, b"stub").expect("write stub bin");

        let resolved = resolve_llama_server_binary(&fake_bin.to_string_lossy());
        assert_eq!(resolved, Some(fake_bin));
    }

    #[test]
    fn test_default_expected_binary_hint_is_non_empty() {
        let hint = default_expected_binary_hint();
        assert!(hint.contains("llama-server"));
    }

    #[test]
    fn test_build_args_includes_single_slot_and_flash_attention() {
        let cfg = LlamaServerConfig::default();
        let args = cfg.build_args();
        assert!(args.windows(2).any(|w| w == ["-np", "1"]));
        assert!(args.windows(2).any(|w| w == ["-ub", "256"]));
        assert!(args.windows(2).any(|w| w == ["-fa", "auto"]));
        assert!(!args.iter().any(|a| a == "--cache-ram"));
        assert!(!args.iter().any(|a| a == "--spec-type"));
    }

    #[test]
    fn test_parse_capabilities_from_help_detects_all_flags() {
        let help = "  --jinja\n  --cache-ram N\n  --reasoning-format FORMAT\n  --reasoning-budget N\n  --no-reasoning-preserve\n  --spec-type TYPE\n";
        let caps = parse_capabilities_from_help(help);
        assert!(caps.supports_jinja);
        assert!(caps.supports_cache_ram);
        assert!(caps.supports_reasoning_format);
        assert!(caps.supports_reasoning_budget);
        assert!(caps.supports_no_reasoning_preserve);
        assert!(caps.supports_spec_type);

        let old_help = "  --host HOST\n  --port PORT\n";
        let old_caps = parse_capabilities_from_help(old_help);
        assert!(!old_caps.supports_jinja);
        assert!(!old_caps.supports_cache_ram);
        assert!(!old_caps.supports_reasoning_format);
        assert!(!old_caps.supports_reasoning_budget);
        assert!(!old_caps.supports_no_reasoning_preserve);
        assert!(!old_caps.supports_spec_type);
    }

    #[test]
    fn test_is_reasoning_model_filename_classifies_models_accurately() {
        assert!(is_reasoning_model_filename(std::path::Path::new(
            r"G:\models\Qwen3-8B-Q8_0.gguf"
        )));
        assert!(is_reasoning_model_filename(std::path::Path::new(
            "models/Qwythos-9B-v2-Q4_K_M.gguf"
        )));
        assert!(is_reasoning_model_filename(std::path::Path::new(
            "models/DeepSeek-R1-Distill-Qwen-7B.gguf"
        )));
        assert!(is_reasoning_model_filename(std::path::Path::new(
            "models/QwQ-32B-Q4_K_M.gguf"
        )));
        assert!(is_reasoning_model_filename(std::path::Path::new(
            "models/custom-r1-distill-14b.gguf"
        )));

        assert!(!is_reasoning_model_filename(std::path::Path::new(
            "models/Qwen2.5-Coder-7B-Instruct-Q5_K_M.gguf"
        )));
        assert!(!is_reasoning_model_filename(std::path::Path::new(
            "models/deepseek-coder-6.7b-instruct.Q4_K_M.gguf"
        )));
    }

    #[test]
    fn test_build_args_with_capabilities_model_aware_reasoning_and_jinja() {
        let caps = LlamaServerCapabilities {
            supports_jinja: true,
            supports_cache_ram: true,
            supports_reasoning_format: true,
            supports_reasoning_budget: true,
            supports_no_reasoning_preserve: true,
            supports_spec_type: true,
        };

        // Non-reasoning model (Qwen2.5-Coder): receives --jinja, --cache-ram, --spec-type,
        // but MUST NOT receive --reasoning-format / --reasoning-budget / --no-reasoning-preserve
        let coder_cfg = LlamaServerConfig::default();
        let coder_args = coder_cfg.build_args_with_capabilities(&caps);
        assert!(coder_args.iter().any(|a| a == "--jinja"));
        assert!(coder_args.windows(2).any(|w| w == ["--cache-ram", "4096"]));
        assert!(coder_args
            .windows(2)
            .any(|w| w == ["--spec-type", "ngram-simple"]));
        assert!(!coder_args.iter().any(|a| a == "--reasoning-format"));
        assert!(!coder_args.iter().any(|a| a == "--reasoning-budget"));
        assert!(!coder_args.iter().any(|a| a == "--no-reasoning-preserve"));

        // Reasoning model (Qwen3 / Qwythos): receives reasoning flags with budget 1024
        let reasoning_cfg = LlamaServerConfig {
            model_path: "models/Qwythos-9B-v2.gguf".to_string(),
            ..Default::default()
        };
        let reasoning_args = reasoning_cfg.build_args_with_capabilities(&caps);
        assert!(reasoning_args.iter().any(|a| a == "--jinja"));
        assert!(reasoning_args
            .windows(2)
            .any(|w| w == ["--reasoning-format", "deepseek"]));
        assert!(reasoning_args
            .windows(2)
            .any(|w| w == ["--reasoning-budget", "1024"]));
        assert!(reasoning_args
            .iter()
            .any(|a| a == "--no-reasoning-preserve"));
        assert!(reasoning_args.windows(2).any(|w| w == ["-fa", "auto"]));
        assert!(reasoning_args.windows(2).any(|w| w == ["-np", "1"]));

        let default_args = reasoning_cfg.build_args();
        assert!(!default_args.iter().any(|a| a == "--jinja"));
        assert!(!default_args.iter().any(|a| a == "--no-reasoning-preserve"));

        let cfg_lora = LlamaServerConfig {
            lora_path: Some("models/qwythos-antigravity-lora.gguf".to_string()),
            ..Default::default()
        };
        let args_lora = cfg_lora.build_args_with_capabilities(&caps);
        assert!(args_lora
            .windows(2)
            .any(|w| w == ["--lora", "models/qwythos-antigravity-lora.gguf"]));
    }

    #[test]
    fn test_parse_health_response_rejects_loading_model() {
        assert!(LlamaSidecarSupervisor::parse_health_response(
            r#"{"status":"ok"}"#
        ));
        assert!(LlamaSidecarSupervisor::parse_health_response(
            r#"{"status":"ready"}"#
        ));
        assert!(!LlamaSidecarSupervisor::parse_health_response(
            r#"{"status":"loading model"}"#
        ));
        assert!(!LlamaSidecarSupervisor::parse_health_response(
            r#"{"status":"error"}"#
        ));
    }

    #[tokio::test]
    async fn test_apply_lora_scales_retries_on_503_and_propagates_final_error() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        // 1. Mock server returns 503 loading on attempt 1, then 200 OK on attempt 2
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let server_ok = tokio::spawn(async move {
            for attempt in 0..2 {
                let (mut sock, _) = listener.accept().await.expect("accept");
                let mut buf = [0u8; 1024];
                let _ = sock.read(&mut buf).await;
                let resp = if attempt == 0 {
                    "HTTP/1.1 503 Service Unavailable\r\nContent-Length: 26\r\n\r\n{\"error\":\"loading model\"}"
                } else {
                    "HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}"
                };
                let _ = sock.write_all(resp.as_bytes()).await;
            }
        });

        let cfg = LlamaServerConfig {
            port,
            lora_adapters: vec![LoraAdapterConfig {
                path: "loras/a.gguf".to_string(),
                scale: 0.7,
            }],
            ..Default::default()
        };
        let supervisor = LlamaSidecarSupervisor::new(cfg.clone(), None).expect("supervisor");
        supervisor
            .apply_lora_scales(&cfg)
            .await
            .expect("retry after 503 must succeed");
        server_ok.await.expect("server join");

        // 2. Persistent 500 error propagates Err instead of silent ()
        let listener_err = TcpListener::bind("127.0.0.1:0").await.expect("bind err");
        let err_port = listener_err.local_addr().expect("addr err").port();
        let server_err = tokio::spawn(async move {
            let (mut sock, _) = listener_err.accept().await.expect("accept err");
            let mut buf = [0u8; 1024];
            let _ = sock.read(&mut buf).await;
            let resp = "HTTP/1.1 500 Internal Server Error\r\nContent-Length: 10\r\n\r\nbad scales";
            let _ = sock.write_all(resp.as_bytes()).await;
        });

        let err_cfg = LlamaServerConfig {
            port: err_port,
            lora_adapters: vec![LoraAdapterConfig {
                path: "loras/a.gguf".to_string(),
                scale: 0.5,
            }],
            ..Default::default()
        };
        let err_sup = LlamaSidecarSupervisor::new(err_cfg.clone(), None).expect("supervisor err");
        let res = err_sup.apply_lora_scales(&err_cfg).await;
        assert!(res.is_err(), "HTTP 500 must return Err");
        server_err.await.expect("server err join");
    }

    #[tokio::test]
    async fn test_apply_live_lora_scales_resets_scale_to_one_and_updates_config() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let captured = Arc::new(Mutex::new(String::new()));
        let captured_clone = Arc::clone(&captured);

        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.expect("accept");
            let mut buf = [0u8; 2048];
            let n = sock.read(&mut buf).await.unwrap_or(0);
            *captured_clone.lock().await = String::from_utf8_lossy(&buf[..n]).to_string();
            let resp = "HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}";
            let _ = sock.write_all(resp.as_bytes()).await;
        });

        let initial_cfg = LlamaServerConfig {
            port,
            lora_adapters: vec![LoraAdapterConfig {
                path: "loras/style.gguf".to_string(),
                scale: 0.5,
            }],
            ..Default::default()
        };
        let supervisor = LlamaSidecarSupervisor::new(initial_cfg, None).expect("supervisor");

        // Reset scale back to 1.0 — must still POST [{"id":0,"scale":1.0}] via build_lora_scale_payload_always
        let updated_adapters = vec![LoraAdapterConfig {
            path: "loras/style.gguf".to_string(),
            scale: 1.0,
        }];
        supervisor
            .apply_live_lora_scales(&updated_adapters)
            .await
            .expect("live scale reset to 1.0 must succeed");
        server.await.expect("server join");

        let raw_req = captured.lock().await.clone();
        assert!(
            raw_req.starts_with("POST /lora-adapters "),
            "got: {raw_req}"
        );
        assert!(
            raw_req.contains(r#"[{"id":0,"scale":1.0}]"#),
            "must send explicit scale 1.0 payload, got: {raw_req}"
        );

        let cfg_after = supervisor.get_config().await;
        assert_eq!(cfg_after.lora_adapters, updated_adapters);
    }
}
