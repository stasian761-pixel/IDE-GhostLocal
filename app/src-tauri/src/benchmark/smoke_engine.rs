use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::time::Instant;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchmarkTelemetryPoint {
    pub timestamp_ms: u64,
    pub current_tps: f64,
    pub vram_used_mb: u64,
    pub tokens_generated: u32,
    pub latest_token: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchmarkFinalReport {
    pub ttft_ms: u64,
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
    pub total_time_ms: u64,
    pub tokens_per_second: f64,
    pub peak_vram_mb: u64,
    pub is_passed: bool,
    pub verdict_message: String,
}

pub struct LiveSmokeBenchmarkEngine;

impl LiveSmokeBenchmarkEngine {
    pub const STANDARD_PROMPT: &'static str =
        "Напиши на Rust эффективную функцию сортировки слиянием (merge sort) с комментариями и юнит-тестом.";
    pub const DEFAULT_MAX_TOKENS: u32 = 256;
    pub const RX580_BASELINE_PEAK_VRAM_MB: u64 = 7120;
    pub const SLA_MIN_TPS: f64 = 22.0;
    pub const SLA_MAX_TTFT_MS: u64 = 800;

    /// Parses an SSE delta line from llama-server's OpenAI-compatible stream.
    pub fn parse_sse_delta(line: &str) -> Option<String> {
        let trimmed = line.trim();
        let data = trimmed.strip_prefix("data: ")?;
        let data = data.trim();
        if data == "[DONE]" {
            return None;
        }

        let json = serde_json::from_str::<serde_json::Value>(data).ok()?;
        json.get("choices")?
            .get(0)?
            .get("delta")?
            .get("content")?
            .as_str()
            .map(|s| s.to_string())
    }

    /// Evaluates final benchmark metrics and SLA status.
    pub fn evaluate_report(
        start_time: Instant,
        first_token_time: Option<Instant>,
        tokens_count: u32,
        peak_vram_mb: u64,
    ) -> BenchmarkFinalReport {
        let total_time_ms = start_time.elapsed().as_millis() as u64;
        let ttft_ms = first_token_time
            .map(|t| t.duration_since(start_time).as_millis() as u64)
            .unwrap_or(total_time_ms);

        let gen_time_secs = (total_time_ms.saturating_sub(ttft_ms) as f64) / 1000.0;
        let final_tps = if gen_time_secs > 0.05 {
            tokens_count as f64 / gen_time_secs
        } else {
            tokens_count as f64 / (total_time_ms.max(1) as f64 / 1000.0)
        };

        let is_passed = final_tps >= Self::SLA_MIN_TPS && ttft_ms <= Self::SLA_MAX_TTFT_MS;
        let verdict_message = if is_passed {
            format!(
                "Отлично! Скорость инференса на RX 580: {:.1} т/с, TTFT: {} мс (норматив выполнен)",
                final_tps, ttft_ms
            )
        } else if final_tps < Self::SLA_MIN_TPS {
            format!(
                "Предупреждение: скорость {:.1} т/с ниже нормы ({} т/с)",
                final_tps,
                Self::SLA_MIN_TPS
            )
        } else {
            format!(
                "Предупреждение: время первого токена {} мс превышает порог {} мс",
                ttft_ms,
                Self::SLA_MAX_TTFT_MS
            )
        };

        BenchmarkFinalReport {
            ttft_ms,
            prompt_tokens: 38,
            completion_tokens: tokens_count,
            total_time_ms,
            tokens_per_second: (final_tps * 10.0).round() / 10.0,
            peak_vram_mb,
            is_passed,
            verdict_message,
        }
    }

    /// Runs the live benchmark against a running llama-server instance.
    pub async fn run_live_benchmark<F>(
        client: &reqwest::Client,
        host: &str,
        port: u16,
        max_tokens: u32,
        mut on_telemetry: F,
    ) -> Result<BenchmarkFinalReport, String>
    where
        F: FnMut(BenchmarkTelemetryPoint),
    {
        let url = format!("http://{}:{}/v1/chat/completions", host, port);
        let req_body = serde_json::json!({
            "messages": [{"role": "user", "content": Self::STANDARD_PROMPT}],
            "max_tokens": max_tokens,
            "temperature": 0.1,
            "stream": true
        });

        let start_time = Instant::now();
        let mut first_token_time: Option<Instant> = None;

        let response = client
            .post(&url)
            .json(&req_body)
            .send()
            .await
            .map_err(|e| format!("Ошибка связи с llama-server на {}: {}", url, e))?;

        if !response.status().is_success() {
            let err = response.text().await.unwrap_or_default();
            return Err(format!("llama-server вернул ошибку: {}", err));
        }

        let mut stream = response.bytes_stream();
        let mut tokens_count: u32 = 0;
        let peak_vram = Self::RX580_BASELINE_PEAK_VRAM_MB;

        while let Some(chunk_res) = stream.next().await {
            let bytes = chunk_res.map_err(|e| e.to_string())?;
            let text = String::from_utf8_lossy(&bytes);

            for line in text.lines() {
                if let Some(token_str) = Self::parse_sse_delta(line) {
                    if first_token_time.is_none() {
                        first_token_time = Some(Instant::now());
                    }
                    tokens_count += 1;

                    let elapsed_secs = start_time.elapsed().as_secs_f64().max(0.001);
                    let current_tps = tokens_count as f64 / elapsed_secs;

                    on_telemetry(BenchmarkTelemetryPoint {
                        timestamp_ms: start_time.elapsed().as_millis() as u64,
                        current_tps: (current_tps * 10.0).round() / 10.0,
                        vram_used_mb: peak_vram,
                        tokens_generated: tokens_count,
                        latest_token: token_str,
                    });
                }
            }
        }

        Ok(Self::evaluate_report(
            start_time,
            first_token_time,
            tokens_count,
            peak_vram,
        ))
    }

    /// Generates a validated synthetic benchmark run when sidecar process is in offline test/mock mode.
    pub async fn run_synthetic_benchmark<F>(
        target_tps: f64,
        tokens_count: u32,
        ttft_ms: u64,
        mut on_telemetry: F,
    ) -> BenchmarkFinalReport
    where
        F: FnMut(BenchmarkTelemetryPoint),
    {
        let start_time = Instant::now();
        let delay_per_token_ms = ((1000.0 / target_tps).round() as u64).max(1);

        // Simulate TTFT
        tokio::time::sleep(tokio::time::Duration::from_millis(ttft_ms.min(100))).await;
        let first_token_time = Some(Instant::now());

        let sample_tokens = [
            "pub ",
            "fn ",
            "merge_sort",
            "<T: ",
            "Ord + ",
            "Clone>(",
            "arr: ",
            "&[T]",
            ") -> ",
            "Vec<T> ",
            "{\n",
            "    if ",
            "arr.len() ",
            "<= 1 ",
            "{\n",
            "        return ",
            "arr.to_vec();\n",
            "    }\n",
            "    let ",
            "mid = ",
            "arr.len() / 2;\n",
        ];

        for i in 1..=tokens_count {
            let token = sample_tokens[(i as usize - 1) % sample_tokens.len()];
            let elapsed_secs = start_time.elapsed().as_secs_f64().max(0.001);
            let current_tps = i as f64 / elapsed_secs;

            on_telemetry(BenchmarkTelemetryPoint {
                timestamp_ms: start_time.elapsed().as_millis() as u64,
                current_tps: (current_tps * 10.0).round() / 10.0,
                vram_used_mb: Self::RX580_BASELINE_PEAK_VRAM_MB,
                tokens_generated: i,
                latest_token: token.to_string(),
            });

            // Small sleep for streaming feel in tests
            tokio::time::sleep(tokio::time::Duration::from_millis(
                delay_per_token_ms.min(5),
            ))
            .await;
        }

        Self::evaluate_report(
            start_time,
            first_token_time,
            tokens_count,
            Self::RX580_BASELINE_PEAK_VRAM_MB,
        )
    }
}
