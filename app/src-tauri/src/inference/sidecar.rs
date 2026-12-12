use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

use crate::supervisor::job_object::Win32JobSupervisor;

/// Configuration for a single LoRA adapter attached to llama-server.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LoraAdapterConfig {
    pub path: String,
    pub scale: f32,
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
        }
    }
}

impl LlamaServerConfig {
    /// Formats command-line arguments for llama-server.exe
    pub fn build_args(&self) -> Vec<String> {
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
            "-b".to_string(),
            self.batch_size.to_string(),
            "-t".to_string(),
            self.threads.to_string(),
            "--cache-type-k".to_string(),
            self.cache_type_k.clone(),
            "--cache-type-v".to_string(),
            self.cache_type_v.clone(),
            "--cont-batching".to_string(),
            "--no-mmap".to_string(),
        ];

        for adapter in &self.lora_adapters {
            args.push("--lora-scaled".to_string());
            args.push(format!("{}:{:.2}", adapter.path, adapter.scale));
        }

        args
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
    #[serde(default)]
    pub active_loras: Vec<LoraAdapterConfig>,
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

        let args = config.build_args();
        let mut cmd = Command::new(&config.binary_path);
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
                config.binary_path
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

        // Await server readiness
        if let Err(e) = self.wait_for_health(Duration::from_secs(15)).await {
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
        assert!(!args.contains(&"--lora-scaled".to_string()));
    }

    #[test]
    fn test_build_args_with_single_lora() {
        let mut cfg = LlamaServerConfig::default();
        cfg.lora_adapters.push(LoraAdapterConfig {
            path: "loras/dialogues.gguf".to_string(),
            scale: 0.75,
        });

        let args = cfg.build_args();
        let idx = args
            .iter()
            .position(|a| a == "--lora-scaled")
            .expect("Expected --lora-scaled argument");
        assert_eq!(args[idx + 1], "loras/dialogues.gguf:0.75");
    }

    #[test]
    fn test_build_args_with_multiple_loras() {
        let cfg = LlamaServerConfig {
            lora_adapters: vec![
                LoraAdapterConfig {
                    path: "loras/dialogues.gguf".to_string(),
                    scale: 0.6,
                },
                LoraAdapterConfig {
                    path: "loras/tools.gguf".to_string(),
                    scale: 0.4,
                },
            ],
            ..Default::default()
        };

        let args = cfg.build_args();
        let lora_pairs: Vec<(&str, &str)> = args
            .windows(2)
            .filter(|w| w[0] == "--lora-scaled")
            .map(|w| (w[0].as_str(), w[1].as_str()))
            .collect();

        assert_eq!(
            lora_pairs,
            vec![
                ("--lora-scaled", "loras/dialogues.gguf:0.60"),
                ("--lora-scaled", "loras/tools.gguf:0.40"),
            ]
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
}
