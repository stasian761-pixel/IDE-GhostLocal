use serde::{Deserialize, Serialize};

/// Metadata describing one of the 8 bundled offline project templates.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTemplateMetadata {
    pub id: String,
    pub name: String,
    pub display_name: String,
    pub description: String,
    /// Category: `"web" | "desktop" | "python" | "rust" | "blank"`.
    pub category: String,
    pub stack_tags: Vec<String>,
    pub icon: String,
    pub archive_path: String,
    pub default_entry_file: String,
    pub has_preconfigured_tests: bool,
}

/// Request payload for validating a prospective project name and parent directory.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ValidatePathRequest {
    pub parent_directory: String,
    pub project_name: String,
}

/// Validation result including Win32 safety checks and collision resolution suggestions.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ValidatePathResponse {
    pub is_valid: bool,
    pub full_path: String,
    /// Error code: `"RESERVED_WIN32_NAME"`, `"INVALID_CHARS"`, `"FORBIDDEN_SYSTEM_PATH"`,
    /// `"INVALID_PARENT_PATH"`, `"ALREADY_EXISTS_NOT_EMPTY"`, or `"ACCESS_DENIED"`.
    pub error_code: Option<String>,
    pub is_collision: bool,
    pub suggested_resolved_name: Option<String>,
    pub file_count_in_target: usize,
}

/// Road Map 3.0 initialization toggles applied during template unpacking.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInitFlags {
    pub init_git: bool,
    pub create_initial_checkpoint: bool,
    pub init_adaptive_memory: bool,
    pub configure_vitest: bool,
}

impl Default for ProjectInitFlags {
    fn default() -> Self {
        Self {
            init_git: true,
            create_initial_checkpoint: true,
            init_adaptive_memory: true,
            configure_vitest: true,
        }
    }
}

/// Summary returned after unpacking an offline `tar.zst` project template.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnpackTemplateResult {
    pub template_id: String,
    pub project_name: String,
    pub target_path: String,
    pub files_created: Vec<String>,
    pub elapsed_ms: u64,
    pub adaptive_memory_initialized: bool,
    pub default_entry_file: String,
}
