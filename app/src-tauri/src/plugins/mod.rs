pub mod installer;
pub mod mcp_supervisor;
pub mod models;
pub mod sentinel;
pub mod vsix_auditor;

#[cfg(test)]
mod supervisor_tests;
#[cfg(test)]
mod tests;

pub use installer::{
    audit_vsix_package, install_vsix_package, list_installed_extensions, toggle_extension_enabled,
    uninstall_extension,
};
pub use mcp_supervisor::{
    create_mcp_call_request, delete_ai_skill, execute_stdio_rpc_call_with_timeout, list_ai_skills,
    parse_mcp_json_rpc_response, toggle_ai_skill, upsert_ai_skill, validate_mcp_command,
    validate_mcp_transport, AiSkillRecord, McpServerRecord, McpToolDefinition,
    RegisterMcpServerRequest, SpawnSupervisedProcessRequest, StdioRpcCallParams,
    SupervisedProcessInfo, UpsertAiSkillRequest, WorkerProcessSupervisor,
};
pub use models::{
    ExtensionAuditResult, ExtensionCheckpointDto, ExtensionPackageMetadata, ExtensionStatus,
    InstallVsixResult, RollbackExtensionResult, ShieldAuditVerdict,
};
pub use sentinel::{
    create_extension_checkpoint, list_extension_checkpoints, rollback_extension_checkpoint,
};
pub use vsix_auditor::{audit_vsix_file, scan_code_for_network_calls, MAX_VSIX_UNCOMPRESSED_BYTES};
