use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tokio::sync::RwLock;
use uuid::Uuid;

/// Isolated outbound gateway profiles enforced by Air-Gapped Shield (Regulation 01).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GatewayProfile {
    #[serde(alias = "model_hub_hf")]
    ModelHubHf,
    #[serde(alias = "git_remote")]
    GitRemote,
    #[serde(alias = "web_search_reader")]
    WebSearchReader,
}

impl GatewayProfile {
    /// Canonical lowercase identifier stored in `network_audit_log.profile`.
    pub fn as_db_str(self) -> &'static str {
        match self {
            Self::ModelHubHf => "model_hub_hf",
            Self::GitRemote => "git_remote",
            Self::WebSearchReader => "web_search_reader",
        }
    }
}

/// Pending user consent request tracked until explicit approval or rejection.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingConsentRecord {
    pub request_id: String,
    pub profile: GatewayProfile,
    pub target_host: String,
    pub target_url: String,
    pub purpose: String,
    pub created_at: i64,
}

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
    pub active_gateway: Option<GatewayProfile>,
}

/// Validates whether a target URL belongs to the strict Hugging Face Model Hub whitelist.
/// Only `https://` URLs for `huggingface.co`, `*.huggingface.co`, `cdn-lfs.huggingface.co`,
/// `hf.co`, `*.hf.co` (official XetHub/LFS CDN), and `*.r2.cloudflarestorage.com` are permitted.
pub fn is_allowed_hf_domain(target_url: &str) -> bool {
    let Ok(parsed) = url::Url::parse(target_url) else {
        return false;
    };
    if parsed.scheme() != "https" {
        return false;
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return false;
    }
    let Some(raw_host) = parsed.host_str() else {
        return false;
    };
    let host = raw_host.to_ascii_lowercase();
    if host == "huggingface.co" || host == "cdn-lfs.huggingface.co" || host == "hf.co" {
        return true;
    }
    if let Some(prefix) = host.strip_suffix(".huggingface.co") {
        return is_valid_subdomain_prefix(prefix);
    }
    if let Some(prefix) = host.strip_suffix(".hf.co") {
        return is_valid_subdomain_prefix(prefix);
    }
    if let Some(prefix) = host.strip_suffix(".r2.cloudflarestorage.com") {
        return is_valid_single_label(prefix);
    }
    false
}

fn is_valid_single_label(label: &str) -> bool {
    !label.is_empty()
        && !label.starts_with('-')
        && !label.ends_with('-')
        && label
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn is_valid_subdomain_prefix(prefix: &str) -> bool {
    !prefix.is_empty() && prefix.split('.').all(is_valid_single_label)
}

/// Validates a target URL for the `WebSearchReader` read-only gateway (REQ-SEC-003).
/// Enforces `https://` and blocks localhost, private, loopback, and link-local addresses (SSRF guard).
pub fn is_allowed_web_reader_url(target_url: &str) -> Result<String, String> {
    let parsed = url::Url::parse(target_url).map_err(|_| "Некорректный формат URL".to_string())?;
    if parsed.scheme() != "https" {
        return Err("В профиле WebSearchReader разрешён только протокол HTTPS".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URL с учётными данными запрещён политикой безопасности".to_string());
    }
    let raw_host = parsed
        .host_str()
        .ok_or_else(|| "URL не содержит имя хоста".to_string())?;
    let host = raw_host
        .trim_matches(|c| c == '[' || c == ']')
        .trim_end_matches('.')
        .to_ascii_lowercase();

    if is_forbidden_local_hostname(&host) {
        return Err(format!(
            "BLOCKED_BY_AIR_GAPPED_SHIELD: локальный хост '{host}' запрещён в WebSearchReader"
        ));
    }
    if let Ok(ip) = host.parse::<IpAddr>() {
        if is_non_public_ip(ip) {
            return Err(format!(
                "BLOCKED_BY_AIR_GAPPED_SHIELD: приватный/локальный IP '{host}' запрещён (SSRF guard)"
            ));
        }
        return Ok(host);
    }
    if !host.contains('.') {
        return Err(format!(
            "BLOCKED_BY_AIR_GAPPED_SHIELD: внутренний хост '{host}' без TLD запрещён"
        ));
    }
    Ok(host)
}

fn is_forbidden_local_hostname(host: &str) -> bool {
    host.is_empty()
        || host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
}

/// Returns `true` if the IP address is non-public (private, loopback, link-local,
/// unspecified, CGNAT, reserved `0.0.0.0/8` or `240.0.0.0/4`, etc.).
pub fn is_non_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_non_public_ipv4(v4),
        IpAddr::V6(v6) => is_non_public_ipv6(v6),
    }
}

fn is_non_public_ipv4(v4: Ipv4Addr) -> bool {
    let octets = v4.octets();
    let is_cgnat = octets[0] == 100 && (64..=127).contains(&octets[1]);
    let is_reserved_range = octets[0] == 0 || octets[0] >= 240;
    v4.is_private()
        || v4.is_loopback()
        || v4.is_link_local()
        || v4.is_broadcast()
        || v4.is_documentation()
        || v4.is_unspecified()
        || v4.is_multicast()
        || is_cgnat
        || is_reserved_range
}

fn is_non_public_ipv6(v6: Ipv6Addr) -> bool {
    if let Some(v4) = v6.to_ipv4_mapped() {
        return is_non_public_ipv4(v4);
    }
    let seg0 = v6.segments()[0];
    let is_unique_local = (seg0 & 0xfe00) == 0xfc00;
    let is_link_local = (seg0 & 0xffc0) == 0xfe80;
    v6.is_loopback() || v6.is_unspecified() || v6.is_multicast() || is_unique_local || is_link_local
}

/// Native socket firewall and outbound connection interceptor enforcing Air-Gapped isolation.
pub struct AirGappedNetworkShield {
    mode: Arc<RwLock<ShieldMode>>,
    allowed_hosts: Arc<RwLock<Vec<String>>>,
    blocked_counter: Arc<AtomicU64>,
    is_telemetry_blocked: Arc<AtomicBool>,
    active_gateway: Arc<RwLock<Option<GatewayProfile>>>,
    pending_consents: Arc<RwLock<HashMap<String, PendingConsentRecord>>>,
    profile_consents: Arc<RwLock<HashMap<(GatewayProfile, String), bool>>>,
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
            active_gateway: Arc::new(RwLock::new(None)),
            pending_consents: Arc::new(RwLock::new(HashMap::new())),
            profile_consents: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    /// Sets the active security shield mode.
    pub async fn set_mode(&self, mode: ShieldMode) {
        let mut lock = self.mode.write().await;
        *lock = mode;
        if mode == ShieldMode::StrictAirGapped {
            *self.active_gateway.write().await = None;
        }
    }

    /// Authorizes a specific host for the duration of the authorized session.
    pub async fn authorize_host(&self, host: String) {
        let mut allowed = self.allowed_hosts.write().await;
        if !allowed.contains(&host) {
            allowed.push(host);
        }
    }

    /// Registers a pending consent request awaiting explicit user decision.
    pub async fn register_pending_consent(&self, record: PendingConsentRecord) {
        self.pending_consents
            .write()
            .await
            .insert(record.request_id.clone(), record);
        let mut mode = self.mode.write().await;
        if *mode == ShieldMode::StrictAirGapped {
            *mode = ShieldMode::ConsentGatePending;
        }
    }

    /// Takes and removes a pending consent request by `request_id`.
    pub async fn take_pending_consent(&self, request_id: &str) -> Option<PendingConsentRecord> {
        self.pending_consents.write().await.remove(request_id)
    }

    /// Grants either a one-shot or session-scoped consent for `(profile, host)`.
    pub async fn grant_profile_consent(
        &self,
        profile: GatewayProfile,
        host: String,
        remember_for_session: bool,
    ) {
        let key = (profile, host.to_ascii_lowercase());
        self.profile_consents
            .write()
            .await
            .insert(key, remember_for_session);
        *self.active_gateway.write().await = Some(profile);
        *self.mode.write().await = ShieldMode::AuthorizedSession;
    }

    /// Checks whether `(profile, host)` has user consent.
    /// If the grant was one-shot (`remember_for_session == false`), it is consumed immediately
    /// and the shield returns to `StrictAirGapped` when no other profile consents remain.
    pub async fn consume_or_check_profile_consent(
        &self,
        profile: GatewayProfile,
        host: &str,
    ) -> bool {
        let key = (profile, host.to_ascii_lowercase());
        let mut consents = self.profile_consents.write().await;
        let Some(&remember_for_session) = consents.get(&key) else {
            self.blocked_counter.fetch_add(1, Ordering::SeqCst);
            return false;
        };
        if !remember_for_session {
            consents.remove(&key);
            if consents.is_empty() {
                drop(consents);
                *self.active_gateway.write().await = None;
                *self.mode.write().await = ShieldMode::StrictAirGapped;
            }
        }
        true
    }

    /// Revokes session consents for a specific profile or all profiles (`None`).
    pub async fn revoke_session_consents(&self, profile: Option<GatewayProfile>) {
        let mut consents = self.profile_consents.write().await;
        match profile {
            Some(target) => consents.retain(|(p, _), _| *p != target),
            None => consents.clear(),
        }
        if consents.is_empty() {
            drop(consents);
            *self.active_gateway.write().await = None;
            *self.mode.write().await = ShieldMode::StrictAirGapped;
        }
    }

    /// Resets the shield back to `StrictAirGapped` if no active profile consents remain.
    pub async fn reset_if_no_active_consents(&self) {
        if self.profile_consents.read().await.is_empty() {
            *self.active_gateway.write().await = None;
            *self.mode.write().await = ShieldMode::StrictAirGapped;
        }
    }

    /// Returns the currently active gateway profile, if any.
    pub async fn get_active_gateway_profile(&self) -> Option<GatewayProfile> {
        *self.active_gateway.read().await
    }

    /// Returns whether all outgoing telemetry is blocked.
    pub fn is_telemetry_blocked(&self) -> bool {
        self.is_telemetry_blocked.load(Ordering::SeqCst)
    }

    /// Returns the live status of the shield.
    pub async fn get_status(&self) -> ShieldStatusDto {
        let mode = *self.mode.read().await;
        let active_gateway = *self.active_gateway.read().await;
        ShieldStatusDto {
            mode,
            is_loopback_only: mode == ShieldMode::StrictAirGapped,
            total_blocked_requests: self.blocked_counter.load(Ordering::SeqCst),
            active_gateway,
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
                let attempt =
                    self.create_attempt(target_url, source, false, Some("Malformed URL format"));
                self.blocked_counter.fetch_add(1, Ordering::SeqCst);
                return Err(attempt);
            }
        };

        let host = parsed.host_str().unwrap_or("");
        let clean_host = host.trim_matches(|c| c == '[' || c == ']');
        let mode = *self.mode.read().await;

        if clean_host == "127.0.0.1" || clean_host == "localhost" || clean_host == "::1" {
            return Ok(());
        }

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

        if mode == ShieldMode::AuthorizedSession {
            let allowed = self.allowed_hosts.read().await;
            if allowed.iter().any(|h| h.eq_ignore_ascii_case(host)) {
                return Ok(());
            }
        }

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
