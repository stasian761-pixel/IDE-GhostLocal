use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::time::Duration;

use crate::model_hub::web_gateway::record_network_audit;
use crate::model_hub::DEFAULT_TARGET_VRAM_MB;
use crate::security::network_shield::{
    is_allowed_hf_domain, AirGappedNetworkShield, GatewayProfile,
};
use crate::storage::DatabaseManager;

const HF_TRENDING_API_URL: &str =
    "https://huggingface.co/api/models?search=coder+gguf&sort=trendingScore&direction=-1&limit=12";

/// Single hardware-matched model recommendation from curated benchmarks or live Hugging Face trends.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelRecommendationDto {
    pub id: String,
    pub model_name: String,
    pub hf_repo_id: String,
    pub file_name: String,
    pub download_url: String,
    pub quantization: String,
    pub estimated_vram_mb: u64,
    pub file_size_bytes: u64,
    pub benchmark_score: String,
    pub reason: String,
    pub source: String,
    pub is_installed: bool,
    pub sha256_checksum: Option<String>,
}

/// Response returned to Model Registry Manager with hardware-matched recommendations.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecommendationsResponseDto {
    pub source: String,
    pub checked_at: i64,
    pub hardware_summary: String,
    pub items: Vec<ModelRecommendationDto>,
    pub note: Option<String>,
}

#[derive(Debug, Deserialize)]
struct HfApiModelEntry {
    id: Option<String>,
    downloads: Option<u64>,
    likes: Option<u64>,
}

/// Loads installed model names and GGUF paths from `model_registry`.
fn load_installed_model_tokens(conn: &Connection) -> Vec<String> {
    let mut stmt = match conn.prepare("SELECT model_name, gguf_path FROM model_registry") {
        Ok(s) => s,
        Err(_) => return Vec::new(),
    };
    let rows = stmt.query_map([], |row| {
        let name: String = row.get(0)?;
        let path: String = row.get(1)?;
        Ok((name, path))
    });
    let mut tokens = Vec::new();
    if let Ok(iter) = rows {
        for item in iter.flatten() {
            tokens.push(item.0.to_ascii_lowercase());
            tokens.push(item.1.to_ascii_lowercase());
        }
    }
    tokens
}

fn is_model_already_installed(installed_tokens: &[String], file_name: &str, name: &str) -> bool {
    let f_low = file_name.to_ascii_lowercase();
    let n_low = name.to_ascii_lowercase();
    installed_tokens
        .iter()
        .any(|tok| tok.contains(&f_low) || tok.contains(&n_low))
}

/// Builds verified offline recommendations matched to the user's VRAM budget (RX 580 8GB / Xeon AVX2).
pub fn build_curated_hardware_recommendations(
    installed_tokens: &[String],
    target_vram_mb: u64,
) -> Vec<ModelRecommendationDto> {
    let safe_vram_limit = target_vram_mb.min(7_500);
    let candidates = vec![
        ModelRecommendationDto {
            id: "rec-qwythos-9b-v2-q4km".to_string(),
            model_name: "Qwythos-9B-v2 (Qwen3.5 Hybrid Thinking + Code)".to_string(),
            hf_repo_id: "mradermacher/Qwythos-9B-v2-GGUF".to_string(),
            file_name: "Qwythos-9B-v2.Q4_K_M.gguf".to_string(),
            download_url: "https://huggingface.co/mradermacher/Qwythos-9B-v2-GGUF/resolve/main/Qwythos-9B-v2.Q4_K_M.gguf".to_string(),
            quantization: "Q4_K_M".to_string(),
            estimated_vram_mb: 5_500,
            file_size_bytes: 5_640_000_000,
            benchmark_score: "Qwen3.5 Gated-DeltaNet • Dual-Mode <think> + Instant Ctrl+K".to_string(),
            reason: "Флагман под AMD RX 580 (8 ГБ VRAM): гибридный KV-кэш, сильное рассуждение на русском и мгновенный inline-код без утечки VRAM.".to_string(),
            source: "curated_offline".to_string(),
            is_installed: false,
            sha256_checksum: None,
        },
        ModelRecommendationDto {
            id: "rec-qwen3-8b-q4km".to_string(),
            model_name: "Qwen3-8B (Thinking + Code)".to_string(),
            hf_repo_id: "Qwen/Qwen3-8B-GGUF".to_string(),
            file_name: "Qwen3-8B-Q4_K_M.gguf".to_string(),
            download_url: "https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/Qwen3-8B-Q4_K_M.gguf".to_string(),
            quantization: "Q4_K_M".to_string(),
            estimated_vram_mb: 5_600,
            file_size_bytes: 5_027_784_800,
            benchmark_score: "LiveCodeBench Top-1 (8B) • Встроенный <think>".to_string(),
            reason: "Новое поколение Qwen3 с нативным режимом размышлений и сильным русским языком. Полностью помещается в 8 ГБ VRAM RX 580.".to_string(),
            source: "curated_offline".to_string(),
            is_installed: false,
            sha256_checksum: None,
        },
        ModelRecommendationDto {
            id: "rec-deepseek-r1-qwen-7b-q4km".to_string(),
            model_name: "DeepSeek-R1-Distill-Qwen-7B".to_string(),
            hf_repo_id: "bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF".to_string(),
            file_name: "DeepSeek-R1-Distill-Qwen-7B-Q4_K_M.gguf".to_string(),
            download_url: "https://huggingface.co/bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-7B-Q4_K_M.gguf".to_string(),
            quantization: "Q4_K_M".to_string(),
            estimated_vram_mb: 5_100,
            file_size_bytes: 4_683_073_280,
            benchmark_score: "MATH-500 92.8% • Глубокое рассуждение".to_string(),
            reason: "Отлично подходит для архитектурного планирования, отладки и пошагового анализа задач в спойлере «Размышления агента».".to_string(),
            source: "curated_offline".to_string(),
            is_installed: false,
            sha256_checksum: None,
        },
        ModelRecommendationDto {
            id: "rec-qwen25-coder-7b-q4km".to_string(),
            model_name: "Qwen2.5-Coder-7B-Instruct".to_string(),
            hf_repo_id: "Qwen/Qwen2.5-Coder-7B-Instruct-GGUF".to_string(),
            file_name: "qwen2.5-coder-7b-instruct-q4_k_m.gguf".to_string(),
            download_url: "https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/resolve/main/qwen2.5-coder-7b-instruct-q4_k_m.gguf".to_string(),
            quantization: "Q4_K_M".to_string(),
            estimated_vram_mb: 4_900,
            file_size_bytes: 4_683_073_280,
            benchmark_score: "HumanEval 88.4% • 25–35 т/с на RX 580".to_string(),
            reason: "Оптимальный баланс скорости и качества генерации кода на TypeScript, Rust и Python под AMD RX 580 (8 ГБ VRAM).".to_string(),
            source: "curated_offline".to_string(),
            is_installed: false,
            sha256_checksum: None,
        },
        ModelRecommendationDto {
            id: "rec-qwen25-coder-3b-q6k".to_string(),
            model_name: "Qwen2.5-Coder-3B-Instruct (Fast)".to_string(),
            hf_repo_id: "Qwen/Qwen2.5-Coder-3B-Instruct-GGUF".to_string(),
            file_name: "qwen2.5-coder-3b-instruct-q6_k.gguf".to_string(),
            download_url: "https://huggingface.co/Qwen/Qwen2.5-Coder-3B-Instruct-GGUF/resolve/main/qwen2.5-coder-3b-instruct-q6_k.gguf".to_string(),
            quantization: "Q6_K".to_string(),
            estimated_vram_mb: 2_900,
            file_size_bytes: 2_540_000_000,
            benchmark_score: "HumanEval 84.1% • 45+ т/с ультрабыстрая".to_string(),
            reason: "Сверхбыстрая модель для мгновенного автодополнения и чата, оставляющая более 5 ГБ свободной VRAM.".to_string(),
            source: "curated_offline".to_string(),
            is_installed: false,
            sha256_checksum: None,
        },
    ];

    candidates
        .into_iter()
        .filter(|m| m.estimated_vram_mb <= safe_vram_limit)
        .map(|mut m| {
            m.is_installed =
                is_model_already_installed(installed_tokens, &m.file_name, &m.model_name);
            m
        })
        .collect()
}

/// Parses live Hugging Face API JSON response into hardware-appropriate GGUF recommendations.
pub fn parse_hf_trending_models(
    json_body: &str,
    installed_tokens: &[String],
    existing_repos: &[String],
) -> Vec<ModelRecommendationDto> {
    let entries: Vec<HfApiModelEntry> = match serde_json::from_str(json_body) {
        Ok(list) => list,
        Err(_) => return Vec::new(),
    };

    let mut recs = Vec::new();
    for entry in entries {
        let Some(repo_id) = entry.id else {
            continue;
        };
        let lower = repo_id.to_ascii_lowercase();
        let is_gguf_repo =
            lower.ends_with("-gguf") || lower.ends_with("_gguf") || lower.contains(".gguf");
        if !is_gguf_repo {
            continue;
        }
        // Only recommend 3B/4B/7B/8B/9B models (token-bounded so 14B/27B/70B never match!)
        let fits_8gb = [
            "-3b", "_3b", "-4b", "_4b", "-7b", "_7b", "-8b", "_8b", "-9b", "_9b",
        ]
        .iter()
        .any(|tag| lower.contains(tag));
        if !fits_8gb {
            continue;
        }
        if existing_repos
            .iter()
            .any(|r| r.eq_ignore_ascii_case(&repo_id))
        {
            continue;
        }

        let short_name = repo_id
            .split('/')
            .nth(1)
            .unwrap_or(&repo_id)
            .replace("-GGUF", "")
            .replace("-gguf", "");
        let file_name = format!("{}-Q4_K_M.gguf", short_name);
        let download_url = format!("https://huggingface.co/{repo_id}/resolve/main/{file_name}");
        if !is_allowed_hf_domain(&download_url) {
            continue;
        }

        let likes = entry.likes.unwrap_or(0);
        let downloads = entry.downloads.unwrap_or(0);
        let estimated_vram_mb = if lower.contains("3b") || lower.contains("4b") {
            3_100
        } else {
            5_400
        };

        recs.push(ModelRecommendationDto {
            id: format!("hf-{}", repo_id.replace('/', "-").to_ascii_lowercase()),
            model_name: short_name.clone(),
            hf_repo_id: repo_id.clone(),
            file_name: file_name.clone(),
            download_url,
            quantization: "Q4_K_M".to_string(),
            estimated_vram_mb,
            file_size_bytes: estimated_vram_mb * 900_000,
            benchmark_score: format!("HF Trending • ♥ {likes} • ⬇ {downloads}"),
            reason: "Свежая популярная GGUF-модель с Hugging Face, совместимая с вашим лимитом VRAM (≤ 7.5 ГБ).".to_string(),
            source: "huggingface_live".to_string(),
            is_installed: is_model_already_installed(installed_tokens, &file_name, &short_name),
            sha256_checksum: None,
        });

        if recs.len() >= 3 {
            break;
        }
    }

    recs
}

/// Fetches hardware-matched model recommendations; queries live Hugging Face API only if
/// `allow_online` is true AND Air-Gapped Shield has explicit user consent for `huggingface.co`.
pub async fn get_hardware_model_recommendations(
    shield: &AirGappedNetworkShield,
    db: &DatabaseManager,
    total_vram_mb: Option<u64>,
    allow_online: bool,
) -> Result<RecommendationsResponseDto, String> {
    let vram_mb = total_vram_mb.unwrap_or(DEFAULT_TARGET_VRAM_MB);
    let installed_tokens = {
        let conn = db.get_global_conn()?;
        load_installed_model_tokens(&conn)
    };

    let mut items = build_curated_hardware_recommendations(&installed_tokens, vram_mb);
    let checked_at = chrono::Utc::now().timestamp();
    let hardware_summary = format!(
        "AMD Radeon RX 580 ({:.1} ГБ VRAM, бюджет ≤ 7.5 ГБ) • CPU AVX2",
        vram_mb as f64 / 1024.0
    );

    if !allow_online {
        return Ok(RecommendationsResponseDto {
            source: "curated_offline".to_string(),
            checked_at,
            hardware_summary,
            items,
            note: Some(
                "Показаны проверенные рекомендации под ваше железо. Нажмите «Проверить Hugging Face», чтобы запросить свежие тренды через Air-Gapped Shield."
                    .to_string(),
            ),
        });
    }

    let allowed = shield
        .consume_or_check_profile_consent(GatewayProfile::ModelHubHf, "huggingface.co")
        .await;
    if !allowed {
        return Ok(RecommendationsResponseDto {
            source: "curated_offline".to_string(),
            checked_at,
            hardware_summary,
            items,
            note: Some(
                "Доступ к huggingface.co не подтверждён в Air-Gapped Shield — показаны офлайн-рекомендации."
                    .to_string(),
            ),
        });
    }

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(10))
        .user_agent("LocalGhostIDE/1.0")
        .build()
        .map_err(|e| format!("Ошибка инициализации HTTP-клиента HF: {e}"))?;

    let fetch_res = client.get(HF_TRENDING_API_URL).send().await;
    let conn = db.get_global_conn()?;
    match fetch_res {
        Ok(resp) if resp.status().is_success() => {
            let _ = record_network_audit(
                &conn,
                "huggingface.co",
                GatewayProfile::ModelHubHf,
                "HF_RECOMMENDATIONS_FETCH",
                true,
                Some("FETCH_OK"),
            );
            let body = resp.text().await.unwrap_or_default();
            let existing_repos: Vec<String> = items.iter().map(|i| i.hf_repo_id.clone()).collect();
            let live_items = parse_hf_trending_models(&body, &installed_tokens, &existing_repos);
            items.extend(live_items);
            Ok(RecommendationsResponseDto {
                source: "huggingface_live".to_string(),
                checked_at,
                hardware_summary,
                items,
                note: Some("Рекомендации обновлены по свежим трендам Hugging Face.".to_string()),
            })
        }
        Ok(resp) => {
            let _ = record_network_audit(
                &conn,
                "huggingface.co",
                GatewayProfile::ModelHubHf,
                "HF_RECOMMENDATIONS_FETCH",
                false,
                Some("HTTP_ERROR"),
            );
            Ok(RecommendationsResponseDto {
                source: "curated_offline".to_string(),
                checked_at,
                hardware_summary,
                items,
                note: Some(format!(
                    "Hugging Face вернул HTTP {} — показаны локальные рекомендации.",
                    resp.status().as_u16()
                )),
            })
        }
        Err(_) => {
            let _ = record_network_audit(
                &conn,
                "huggingface.co",
                GatewayProfile::ModelHubHf,
                "HF_RECOMMENDATIONS_FETCH",
                false,
                Some("NETWORK_UNREACHABLE"),
            );
            Ok(RecommendationsResponseDto {
                source: "curated_offline".to_string(),
                checked_at,
                hardware_summary,
                items,
                note: Some(
                    "Нет связи с Hugging Face (офлайн-режим) — показаны встроенные рекомендации под ваше железо."
                        .to_string(),
                ),
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn curated_recommendations_fit_rx580_vram_and_mark_installed() {
        let installed = vec!["qwen2.5-coder-7b-instruct-q4_k_m.gguf".to_string()];
        let recs = build_curated_hardware_recommendations(&installed, 8_192);
        assert!(recs.len() >= 3);
        assert!(recs.iter().all(|m| m.estimated_vram_mb <= 7_500));
        let qwen25 = recs
            .iter()
            .find(|m| m.id == "rec-qwen25-coder-7b-q4km")
            .expect("Qwen2.5 recommendation must exist");
        assert!(qwen25.is_installed);
    }

    #[test]
    fn parse_hf_trending_filters_8gb_gguf_and_deduplicates() {
        let sample = r#"[
            {"id": "org/Huge-70B-GGUF", "downloads": 50000, "likes": 300},
            {"id": "Qwen/Qwen3-8B-GGUF", "downloads": 90000, "likes": 500},
            {"id": "bartowski/CodeGemma-7B-IT-GGUF", "downloads": 12000, "likes": 85},
            {"id": "org/NotGGUF-7B", "downloads": 99999, "likes": 999}
        ]"#;
        let existing = vec!["Qwen/Qwen3-8B-GGUF".to_string()];
        let parsed = parse_hf_trending_models(sample, &[], &existing);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].hf_repo_id, "bartowski/CodeGemma-7B-IT-GGUF");
        assert_eq!(parsed[0].source, "huggingface_live");
        assert!(parsed[0].estimated_vram_mb <= 7_500);
    }
}
