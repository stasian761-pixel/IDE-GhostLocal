use futures_util::StreamExt;
use serde::{Deserialize, Serialize};

/// Request payload for local inference.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InferenceRequest {
    pub prompt: String,
    pub max_tokens: u32,
    pub temperature: f32,
}

impl Default for InferenceRequest {
    fn default() -> Self {
        Self {
            prompt: "Напиши быструю функцию бинарного поиска на Rust".into(),
            max_tokens: 512,
            temperature: 0.2,
        }
    }
}

/// Token payload emitted to the frontend during streaming.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamTokenChunk {
    pub token: String,
    pub is_finished: bool,
    pub tokens_per_second: f64,
}

/// Streams token chunks from llama-server's OpenAI-compatible SSE endpoint.
pub async fn stream_chat_completion<F>(
    client: &reqwest::Client,
    host: &str,
    port: u16,
    req: &InferenceRequest,
    mut on_chunk: F,
) -> Result<(), String>
where
    F: FnMut(StreamTokenChunk) -> Result<(), String>,
{
    let url = format!("http://{}:{}/v1/chat/completions", host, port);
    let payload = serde_json::json!({
        "messages": [
            {"role": "user", "content": req.prompt}
        ],
        "max_tokens": req.max_tokens,
        "temperature": req.temperature,
        "stream": true
    });

    let res = client
        .post(&url)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Failed to send inference request to {url}: {e}"))?;

    if !res.status().is_success() {
        let err_text = res.text().await.unwrap_or_default();
        return Err(format!("Inference server responded with error: {err_text}"));
    }

    let mut stream = res.bytes_stream();
    let mut token_count: usize = 0;
    let start_time = std::time::Instant::now();

    while let Some(chunk_res) = stream.next().await {
        let bytes = chunk_res.map_err(|e| format!("Error reading SSE chunk: {e}"))?;
        let text = String::from_utf8_lossy(&bytes);

        for line in text.lines() {
            let line = line.trim();
            if line.is_empty() {
                continue;
            }

            if let Some(data) = line.strip_prefix("data: ") {
                let data = data.trim();
                if data == "[DONE]" {
                    let elapsed = start_time.elapsed().as_secs_f64().max(0.001);
                    on_chunk(StreamTokenChunk {
                        token: String::new(),
                        is_finished: true,
                        tokens_per_second: (token_count as f64) / elapsed,
                    })?;
                    return Ok(());
                }

                if let Ok(json) = serde_json::from_str::<serde_json::Value>(data) {
                    if let Some(delta_content) = json
                        .get("choices")
                        .and_then(|c| c.get(0))
                        .and_then(|c0| c0.get("delta"))
                        .and_then(|d| d.get("content"))
                        .and_then(|cnt| cnt.as_str())
                    {
                        token_count += 1;
                        let elapsed = start_time.elapsed().as_secs_f64().max(0.001);
                        on_chunk(StreamTokenChunk {
                            token: delta_content.to_string(),
                            is_finished: false,
                            tokens_per_second: (token_count as f64) / elapsed,
                        })?;
                    }
                }
            }
        }
    }

    // Emit final chunk if stream ended without explicit [DONE]
    let elapsed = start_time.elapsed().as_secs_f64().max(0.001);
    on_chunk(StreamTokenChunk {
        token: String::new(),
        is_finished: true,
        tokens_per_second: (token_count as f64) / elapsed,
    })?;

    Ok(())
}
