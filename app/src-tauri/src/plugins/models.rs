use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ExtensionStatus {
    Pending,
    Auditing,
    AwaitingApproval,
    Installing,
    Installed,
    Disabled,
    Failed,
    BlockedByShield,
}

impl ExtensionStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Auditing => "auditing",
            Self::AwaitingApproval => "awaiting_approval",
            Self::Installing => "installing",
            Self::Installed => "installed",
            Self::Disabled => "disabled",
            Self::Failed => "failed",
            Self::BlockedByShield => "blocked_by_shield",
        }
    }

    pub fn from_db_str(value: &str) -> Self {
        match value {
            "pending" => Self::Pending,
            "auditing" => Self::Auditing,
            "awaiting_approval" => Self::AwaitingApproval,
            "installing" => Self::Installing,
            "installed" => Self::Installed,
            "disabled" => Self::Disabled,
            "failed" => Self::Failed,
            "blocked_by_shield" => Self::BlockedByShield,
            _ => Self::Installed,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionPackageMetadata {
    pub id: String,
    pub identifier: String,
    pub name: String,
    pub display_name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    pub category: String,
    pub entry_point: Option<String>,
    pub install_path: String,
    pub status: ExtensionStatus,
    pub is_enabled: bool,
    pub is_shield_verified: bool,
    pub package_sha256: String,
    pub pre_install_checkpoint_id: Option<String>,
    pub manifest_json: String,
    pub file_size_bytes: u64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShieldAuditVerdict {
    pub is_clean: bool,
    pub has_network_sockets: bool,
    pub detected_socket_patterns: Vec<String>,
    pub requests_filesystem_outside_sandbox: bool,
    pub contains_native_binaries: bool,
    pub detected_binaries: Vec<String>,
    pub verdict_code: String,
    pub scanned_files_count: usize,
    pub audit_elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionAuditResult {
    pub metadata: ExtensionPackageMetadata,
    pub verdict: ShieldAuditVerdict,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallVsixResult {
    pub extension_id: String,
    pub identifier: String,
    pub pre_install_checkpoint_id: Option<String>,
    pub install_directory: String,
    pub is_enabled: bool,
    pub verdict: ShieldAuditVerdict,
    pub capture_elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionCheckpointDto {
    pub checkpoint_id: String,
    pub reason: String,
    pub created_at: String,
    pub extension_count: usize,
    pub compressed_size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RollbackExtensionResult {
    pub checkpoint_id: String,
    pub restored_extensions_count: usize,
    pub removed_directories: Vec<String>,
    pub elapsed_ms: u64,
}
