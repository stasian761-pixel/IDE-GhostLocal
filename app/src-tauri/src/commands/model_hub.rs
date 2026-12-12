use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

use crate::model_hub::{
    fetch_url_readonly, get_audit_log, get_hardware_model_recommendations, has_hf_token,
    has_tavily_api_key, load_curated_catalog_with_registry, record_network_audit, save_hf_token,
    save_tavily_api_key, search_web_readonly, CuratedModelMetadata, NetworkAuditEntry,
    NetworkConsentRequest, NetworkConsentResponse, RecommendationsResponseDto, WebPageReadResult,
    WebSearchResultItem, DEFAULT_TARGET_VRAM_MB,
};
use crate::security::network_shield::{
    is_allowed_hf_domain, is_allowed_web_reader_url, AirGappedNetworkShield, GatewayProfile,
    PendingConsentRecord,
};
use crate::storage::DatabaseManager;

/// Input payload for requesting explicit Air-Gapped Shield user consent.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestConsentPayload {
    pub gateway_profile: GatewayProfile,
    pub target_url: String,
    pub purpose: String,
    pub file_name: Option<String>,
    pub file_size_bytes: Option<u64>,
    pub sha256_checksum: Option<String>,
}

/// Validates target URL against the selected gateway profile and returns the normalized host.
pub fn validate_target_for_profile(
    profile: GatewayProfile,
    target_url: &str,
) -> Result<String, String> {
    match profile {
        GatewayProfile::ModelHubHf => {
            if !is_allowed_hf_domain(target_url) {
                return Err(format!(
                    "BLOCKED_BY_AIR_GAPPED_SHIELD: домен '{target_url}' не входит в белый список Hugging Face"
                ));
            }
            let parsed =
                url::Url::parse(target_url).map_err(|_| "Некорректный формат URL".to_string())?;
            parsed
                .host_str()
                .map(|h| h.to_ascii_lowercase())
                .ok_or_else(|| "URL не содержит имя хоста".to_string())
        }
        GatewayProfile::WebSearchReader => is_allowed_web_reader_url(target_url),
        GatewayProfile::GitRemote => {
            let parsed = url::Url::parse(target_url)
                .map_err(|_| "Некорректный формат Git Remote URL".to_string())?;
            parsed
                .host_str()
                .map(|h| h.to_ascii_lowercase())
                .ok_or_else(|| "Git Remote URL не содержит имя хоста".to_string())
        }
    }
}

/// Registers a pending consent request in `AirGappedNetworkShield` and builds the UI DTO.
pub async fn prepare_consent_request(
    shield: &AirGappedNetworkShield,
    payload: &RequestConsentPayload,
) -> Result<NetworkConsentRequest, String> {
    let target_host = validate_target_for_profile(payload.gateway_profile, &payload.target_url)?;
    let request_id = Uuid::new_v4().to_string();
    let timestamp = chrono::Utc::now().timestamp();

    shield
        .register_pending_consent(PendingConsentRecord {
            request_id: request_id.clone(),
            profile: payload.gateway_profile,
            target_host: target_host.clone(),
            target_url: payload.target_url.clone(),
            purpose: payload.purpose.clone(),
            created_at: timestamp,
        })
        .await;

    Ok(NetworkConsentRequest {
        request_id,
        gateway_profile: payload.gateway_profile,
        target_host,
        target_url: payload.target_url.clone(),
        resolved_ip: None,
        file_name: payload.file_name.clone(),
        file_size_bytes: payload.file_size_bytes.unwrap_or(0),
        sha256_checksum: payload.sha256_checksum.clone(),
        purpose: payload.purpose.clone(),
        timestamp,
    })
}

/// Resolves the user's consent decision in `AirGappedNetworkShield` without holding DB connections across `.await`.
pub async fn resolve_consent_in_shield(
    shield: &AirGappedNetworkShield,
    response: &NetworkConsentResponse,
) -> Result<(PendingConsentRecord, bool, &'static str, &'static str), String> {
    let pending = shield
        .take_pending_consent(&response.request_id)
        .await
        .ok_or_else(|| {
            format!(
                "Запрос согласия '{}' не найден или уже обработан",
                response.request_id
            )
        })?;

    if response.granted {
        shield
            .grant_profile_consent(
                pending.profile,
                pending.target_host.clone(),
                response.remember_for_session,
            )
            .await;
        let reason = if response.remember_for_session {
            "CONSENT_GRANTED_SESSION"
        } else {
            "CONSENT_GRANTED_ONESHOT"
        };
        Ok((pending, true, "consent_granted", reason))
    } else {
        shield.reset_if_no_active_consents().await;
        Ok((pending, false, "consent_rejected", "AUDIT_REJECTED"))
    }
}

/// Applies the user's consent decision to `AirGappedNetworkShield` and persists an audit record.
pub async fn apply_consent_decision(
    shield: &AirGappedNetworkShield,
    conn: &Connection,
    response: &NetworkConsentResponse,
) -> Result<bool, String> {
    let (pending, allowed, action, reason) = resolve_consent_in_shield(shield, response).await?;
    record_network_audit(
        conn,
        &pending.target_host,
        pending.profile,
        action,
        allowed,
        Some(reason),
    )?;
    Ok(allowed)
}

#[tauri::command]
pub async fn cmd_model_hub_get_catalog(
    db: State<'_, Arc<DatabaseManager>>,
    total_vram_mb: Option<u64>,
) -> Result<Vec<CuratedModelMetadata>, String> {
    let conn = db.get_global_conn()?;
    load_curated_catalog_with_registry(&conn, total_vram_mb.unwrap_or(DEFAULT_TARGET_VRAM_MB))
}

#[tauri::command]
pub async fn cmd_model_hub_request_consent(
    app: AppHandle,
    shield: State<'_, Arc<AirGappedNetworkShield>>,
    payload: RequestConsentPayload,
) -> Result<NetworkConsentRequest, String> {
    let request = prepare_consent_request(&shield, &payload).await?;
    app.emit("shield://show-consent-modal", &request)
        .map_err(|e| format!("Failed to emit shield://show-consent-modal: {e}"))?;
    Ok(request)
}

#[tauri::command]
pub async fn cmd_model_hub_submit_consent(
    shield: State<'_, Arc<AirGappedNetworkShield>>,
    db: State<'_, Arc<DatabaseManager>>,
    response: NetworkConsentResponse,
) -> Result<bool, String> {
    let (pending, allowed, action, reason) = resolve_consent_in_shield(&shield, &response).await?;
    let conn = db.get_global_conn()?;
    record_network_audit(
        &conn,
        &pending.target_host,
        pending.profile,
        action,
        allowed,
        Some(reason),
    )?;
    Ok(allowed)
}

#[tauri::command]
pub async fn cmd_model_hub_set_hf_token(
    db: State<'_, Arc<DatabaseManager>>,
    token: String,
) -> Result<(), String> {
    let conn = db.get_global_conn()?;
    save_hf_token(&conn, &token)
}

#[tauri::command]
pub async fn cmd_model_hub_has_hf_token(
    db: State<'_, Arc<DatabaseManager>>,
) -> Result<bool, String> {
    let conn = db.get_global_conn()?;
    has_hf_token(&conn)
}

#[tauri::command]
pub async fn cmd_model_hub_get_audit_log(
    db: State<'_, Arc<DatabaseManager>>,
    limit: Option<u32>,
) -> Result<Vec<NetworkAuditEntry>, String> {
    let conn = db.get_global_conn()?;
    get_audit_log(&conn, limit.unwrap_or(50))
}

#[tauri::command]
pub async fn cmd_model_hub_clear_audit_log(
    db: State<'_, Arc<DatabaseManager>>,
) -> Result<u64, String> {
    let conn = db.get_global_conn()?;
    let deleted = conn
        .execute("DELETE FROM network_audit_log", [])
        .map_err(|e| format!("Не удалось очистить журнал аудита Shield: {e}"))?;
    Ok(deleted as u64)
}

#[tauri::command]
pub async fn cmd_web_gateway_fetch_url(
    shield: State<'_, Arc<AirGappedNetworkShield>>,
    db: State<'_, Arc<DatabaseManager>>,
    target_url: String,
) -> Result<WebPageReadResult, String> {
    fetch_url_readonly(&shield, &db, &target_url).await
}

#[tauri::command]
pub async fn cmd_model_hub_get_recommendations(
    shield: State<'_, Arc<AirGappedNetworkShield>>,
    db: State<'_, Arc<DatabaseManager>>,
    total_vram_mb: Option<u64>,
    allow_online: Option<bool>,
) -> Result<RecommendationsResponseDto, String> {
    get_hardware_model_recommendations(&shield, &db, total_vram_mb, allow_online.unwrap_or(false))
        .await
}

#[tauri::command]
pub async fn cmd_web_gateway_search(
    shield: State<'_, Arc<AirGappedNetworkShield>>,
    db: State<'_, Arc<DatabaseManager>>,
    query: String,
    max_results: Option<usize>,
) -> Result<Vec<WebSearchResultItem>, String> {
    search_web_readonly(&shield, &db, &query, max_results.unwrap_or(5)).await
}

#[tauri::command]
pub async fn cmd_web_gateway_set_tavily_key(
    db: State<'_, Arc<DatabaseManager>>,
    api_key: String,
) -> Result<bool, String> {
    let conn = db.get_global_conn()?;
    save_tavily_api_key(&conn, &api_key)?;
    has_tavily_api_key(&conn)
}

#[tauri::command]
pub async fn cmd_web_gateway_has_tavily_key(
    db: State<'_, Arc<DatabaseManager>>,
) -> Result<bool, String> {
    let conn = db.get_global_conn()?;
    has_tavily_api_key(&conn)
}
