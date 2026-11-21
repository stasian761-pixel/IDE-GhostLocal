use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use serde::{Deserialize, Serialize};
use tokio::sync::RwLock;
use uuid::Uuid;

/// Modes of network operation supported by the Air-Gapped Network Shield.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ShieldMode {
    /// 100% offline isolation. Only 127.0.0.1 / ::1 / localhost is permitted.
    StrictAirGapped,
    /// Pending explicit user consent for an outbound request.
    ConsentGatePending,
    /// Temporarily authorized session for authenticated download or git sync.
    AuthorizedSession,
}

/// Audit log record for each intercepted or permitted outbound network request.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkAccessAttempt {
    pub id: Uuid,
    pub timestamp: String,
    pub target_url: String,
    pub target_ip: Option<String>,
    pub source_component: String,
    pub is_allowed: bool,
    pub block_reason: Option<String>,
}

/// DTO representing the live status of the security shield.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShieldStatusDto {
    pub mode: ShieldMode,
    pub is_loopback_only: bool,
    pub total_blocked_requests: u64,
}

/// Native socket firewall and outbound connection interceptor enforcing Air-Gapped isolation.
pub struct AirGappedNetworkShield {
    mode: Arc<RwLock<ShieldMode>>,
    allowed_hosts: Arc<RwLock<Vec<String>>>,
    blocked_counter: Arc<AtomicU64>,
    is_telemetry_blocked: Arc<AtomicBool>,
}

impl Default for AirGappedNetworkShield {
    fn default() -> Self {
        Self::new()
    }
}

impl AirGappedNetworkShield {
    /// Initializes the network shield in StrictAirGapped mode by default.
    pub fn new() -> Self {
        Self {
            mode: Arc::new(RwLock::new(ShieldMode::StrictAirGapped)),
            allowed_hosts: Arc::new(RwLock::new(vec![
                "127.0.0.1".into(),
                "localhost".into(),
                "::1".into(),
            ])),
            blocked_counter: Arc::new(AtomicU64::new(0)),
            is_telemetry_blocked: Arc::new(AtomicBool::new(true)),
        }
    }

    /// Sets the active security shield mode.
    pub async fn set_mode(&self, mode: ShieldMode) {
        let mut lock = self.mode.write().await;
        *lock = mode;
    }

    /// Authorizes a specific host for the duration of the authorized session.
    pub async fn authorize_host(&self, host: String) {
        let mut allowed = self.allowed_hosts.write().await;
        if !allowed.contains(&host) {
            allowed.push(host);
        }
    }

    /// Returns whether all outgoing telemetry is blocked.
    pub fn is_telemetry_blocked(&self) -> bool {
        self.is_telemetry_blocked.load(Ordering::SeqCst)
    }

    /// Returns the live status of the shield.
    pub async fn get_status(&self) -> ShieldStatusDto {
        let mode = *self.mode.read().await;
        ShieldStatusDto {
            mode,
            is_loopback_only: mode == ShieldMode::StrictAirGapped,
            total_blocked_requests: self.blocked_counter.load(Ordering::SeqCst),
        }
    }

    /// Intercepts and validates an outbound network request according to Regulation 01.
    pub async fn validate_outbound_request(
        &self,
        target_url: &str,
        source: &str,
    ) -> Result<(), NetworkAccessAttempt> {
        let parsed = match url::Url::parse(target_url) {
            Ok(u) => u,
            Err(_) => {
                let attempt = self.create_attempt(
                    target_url,
                    source,
                    false,
                    Some("Malformed URL format"),
                );
                self.blocked_counter.fetch_add(1, Ordering::SeqCst);
                return Err(attempt);
            }
        };

        let host = parsed.host_str().unwrap_or("");
        let clean_host = host.trim_matches(|c| c == '[' || c == ']');
        let mode = *self.mode.read().await;

        // Loopback is always permitted for local inter-process communication
        if clean_host == "127.0.0.1" || clean_host == "localhost" || clean_host == "::1" {
            return Ok(());
        }

        // In StrictAirGapped mode, any non-loopback connection is immediately rejected
        if mode == ShieldMode::StrictAirGapped {
            let attempt = self.create_attempt(
                target_url,
                source,
                false,
                Some("Air-Gapped Isolation: External network disabled"),
            );
            self.blocked_counter.fetch_add(1, Ordering::SeqCst);
            return Err(attempt);
        }

        // In AuthorizedSession mode, check against explicitly whitelisted host
        if mode == ShieldMode::AuthorizedSession {
            let allowed = self.allowed_hosts.read().await;
            if allowed.iter().any(|h| h.eq_ignore_ascii_case(host)) {
                return Ok(());
            }
        }

        // Otherwise block and record violation
        let attempt = self.create_attempt(
            target_url,
            source,
            false,
            Some("Destination not permitted in current security profile"),
        );
        self.blocked_counter.fetch_add(1, Ordering::SeqCst);
        Err(attempt)
    }

    fn create_attempt(
        &self,
        url: &str,
        source: &str,
        is_allowed: bool,
        reason: Option<&str>,
    ) -> NetworkAccessAttempt {
        NetworkAccessAttempt {
            id: Uuid::new_v4(),
            timestamp: chrono::Utc::now().to_rfc3339(),
            target_url: url.to_string(),
            target_ip: None,
            source_component: source.to_string(),
            is_allowed,
            block_reason: reason.map(ToString::to_string),
        }
    }
}
