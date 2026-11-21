use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

use crate::security::network_shield::{AirGappedNetworkShield, ShieldStatusDto};

#[tauri::command]
pub async fn cmd_get_shield_status(
    shield: State<'_, Arc<AirGappedNetworkShield>>,
) -> Result<ShieldStatusDto, String> {
    Ok(shield.get_status().await)
}

#[tauri::command]
pub async fn cmd_validate_network_request(
    app: AppHandle,
    shield: State<'_, Arc<AirGappedNetworkShield>>,
    target_url: String,
    source: String,
) -> Result<bool, String> {
    match shield.validate_outbound_request(&target_url, &source).await {
        Ok(()) => Ok(true),
        Err(attempt) => {
            let _ = app.emit("shield-blocked-event", &attempt);
            Ok(false)
        }
    }
}

#[tauri::command]
pub async fn cmd_request_network_consent(
    app: AppHandle,
    _shield: State<'_, Arc<AirGappedNetworkShield>>,
    target_domain: String,
    purpose: String,
) -> Result<bool, String> {
    app.emit(
        "shield-consent-required",
        serde_json::json!({
            "domain": target_domain,
            "purpose": purpose
        }),
    )
    .map_err(|e| format!("Failed to emit consent event: {e}"))?;

    Ok(false)
}
