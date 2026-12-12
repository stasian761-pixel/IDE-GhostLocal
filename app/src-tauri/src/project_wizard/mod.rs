pub mod kickstart;
pub mod models;
pub mod path_validator;
pub mod templates;

#[cfg(test)]
mod deployment_tests;
#[cfg(test)]
mod tests;

pub use kickstart::{
    clean_rollback_directory, execute_deployment_pipeline, generate_kickstart_artifacts,
    validate_generated_artifact, AiKickstartPromptRequest, DeploymentAbortRegistry,
    DeploymentProgressPayload, DeploymentResultSummary, ExecuteDeploymentRequest,
    GeneratedFileArtifact,
};

pub use models::{
    ProjectInitFlags, ProjectTemplateMetadata, UnpackTemplateResult, ValidatePathRequest,
    ValidatePathResponse,
};
pub use path_validator::{
    is_forbidden_system_path, is_valid_project_name, is_win32_reserved_name,
    resolve_collision_name, validate_project_path,
};
pub use templates::{
    build_template_tar_zst, get_available_templates, unpack_project_template,
    unpack_tar_zst_safely, MAX_TEMPLATE_UNCOMPRESSED_BYTES,
};
