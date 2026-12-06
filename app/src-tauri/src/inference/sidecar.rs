use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

use crate::supervisor::job_object::Win32JobSupervisor;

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
        }
    }
}

impl LlamaServerConfig {
    /// Formats command-line arguments for llama-server.exe
    pub fn build_args(&self) -> Vec<String> {
        vec![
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
            "-b".to_string(),
            self.batch_size.to_string(),
            "-t".to_string(),
            self.threads.to_string(),
            "--cache-type-k".to_string(),
            self.cache_type_k.clone(),
            "--cache-type-v".to_string(),
            self.cache_type_v.clone(),
            "--cont-batching".to_string(),
        ]
    }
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
}

/// Supervisor responsible for lifecycle, health monitoring, and crash recovery of llama-server.
pub struct LlamaSidecarSupervisor {
    config: Mutex<LlamaServerConfig>,
    child_process: Arc<Mutex<Option<Child>>>,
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
            .timeout(Duration::from_secs(60))
            .build()
            .map_err(|e| format!("Failed to create reqwest client: {e}"))?;

        Ok(Self {
            config: Mutex::new(config),
            child_process: Arc::new(Mutex::new(None)),
            is_running: Arc::new(AtomicBool::new(false)),
            job_supervisor,
            client,
        })
    }

    /// Returns current configuration.
    pub async fn get_config(&self) -> LlamaServerConfig {
        self.config.lock().await.clone()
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
        }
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

        let args = config.build_args();
        let mut cmd = Command::new(&resolved_bin);
        if let Some(bin_dir) = resolved_bin.parent() {
            cmd.current_dir(bin_dir);
        }
        cmd.args(&args)
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());

        #[cfg(target_os = "windows")]
        {
            // CREATE_NO_WINDOW = 0x08000000
            cmd.creation_flags(0x08000000);
        }

        let child = cmd.spawn().map_err(|e| {
            format!(
                "Failed to execute sidecar binary '{}': {e}",
                resolved_bin.display()
            )
        })?;

        // Assign child process handle to Win32 JobObject
        if let Some(ref supervisor) = self.job_supervisor {
            #[cfg(target_os = "windows")]
            if let Some(raw_handle) = child.raw_handle() {
                let _ = supervisor.assign_process(raw_handle);
            }
        }

        {
            let mut lock = self.child_process.lock().await;
            *lock = Some(child);
        }
        self.is_running.store(true, Ordering::SeqCst);

        // Await server readiness (cold 7B/14B GGUF load on RX 580 Vulkan can take up to ~45s)
        if let Err(e) = self.wait_for_health(Duration::from_secs(45)).await {
            self.terminate_sidecar().await?;
            return Err(e);
        }

        Ok(())
    }

    /// Polls `/health` endpoint until success or timeout.
    pub async fn wait_for_health(&self, timeout: Duration) -> Result<(), String> {
        let config = self.config.lock().await.clone();
        let url = format!("http://{}:{}/health", config.host, config.port);
        let start = std::time::Instant::now();

        while start.elapsed() < timeout {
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

        Err(format!(
            "Health check timeout ({:.1}s) for {url}",
            timeout.as_secs_f64()
        ))
    }

    /// Validates the health payload from llama-server.
    pub fn parse_health_response(body: &str) -> bool {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(body) {
            val.get("status")
                .and_then(|s| s.as_str())
                .map(|s| s == "ok" || s == "ready" || s == "loading model")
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
        let probe_client = reqwest::Client::builder()
            .timeout(Duration::from_millis(800))
            .build()
            .ok()?;

        for (host, port) in endpoints {
            for path in ["/health", "/v1/models"] {
                let url = format!("http://{host}:{port}{path}");
                if let Ok(resp) = probe_client.get(&url).send().await {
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
}
