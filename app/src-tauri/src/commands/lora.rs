use std::path::{Path, PathBuf};
use std::sync::Arc;

use tauri::{AppHandle, Emitter, Manager, State};
use tracing::info;

use crate::inference::hot_swap::ModelHotSwapDispatcher;
use crate::inference::lora_converter::{
    ensure_base_model_config, inspect_peft_lora_dir, parse_outtype, resolve_converter_script_path,
    resolve_default_outfile, run_convert_lora_to_gguf, BaseConfigResolution,
    LoraConvertProgressEvent, LoraConvertRequest, LoraConvertResult, PeftLoraMetadata,
};
use crate::supervisor::job_object::Win32JobSupervisor;

const LORA_PROGRESS_EVENT: &str = "lora-convert-progress";

fn resolve_base_configs_root(app: &AppHandle) -> PathBuf {
    if let Ok(app_data) = app.path().app_data_dir() {
        return app_data.join("models").join("base_configs");
    }

    std::env::var("APPDATA")
        .map(|appdata| {
            PathBuf::from(appdata)
                .join("LocalGhost")
                .join("models")
                .join("base_configs")
        })
        .unwrap_or_else(|_| std::env::temp_dir().join("localghost").join("base_configs"))
}

fn emit_progress(app: &AppHandle, stage: &str, percent: u8, line: String) {
    let _ = app.emit(
        LORA_PROGRESS_EVENT,
        &LoraConvertProgressEvent {
            stage: stage.to_string(),
            percent,
            line,
        },
    );
}

/// Inspects a PEFT LoRA adapter directory (or weights file) and returns its metadata.
#[tauri::command]
pub async fn cmd_inspect_peft_lora(
    app: AppHandle,
    path: String,
) -> Result<PeftLoraMetadata, String> {
    info!("[IPC] cmd_inspect_peft_lora requested");
    let base_configs_root = resolve_base_configs_root(&app);
    inspect_peft_lora_dir(&path, &base_configs_root)
}

fn needs_consent_result(repo_id: String) -> LoraConvertResult {
    LoraConvertResult {
        status: "needs_consent".to_string(),
        output_gguf_path: None,
        file_size_mb: None,
        consent_repo_id: Some(repo_id),
        attached_adapter: None,
    }
}

fn maybe_attach_adapter(
    dispatcher: &ModelHotSwapDispatcher,
    request: &LoraConvertRequest,
    outfile_str: &str,
) -> Result<Option<crate::inference::hot_swap::ModelLoraAdapter>, String> {
    let model_id = match request
        .attach_to_model_id
        .as_deref()
        .map(str::trim)
        .filter(|id| !id.is_empty())
    {
        Some(id) => id,
        None => return Ok(None),
    };

    let adapter = dispatcher.attach_lora_adapter(
        model_id,
        request.display_name.clone(),
        outfile_str,
        request.scale.unwrap_or(1.0),
    )?;
    Ok(Some(adapter))
}

async fn execute_conversion_and_attach(
    app: &AppHandle,
    dispatcher: &ModelHotSwapDispatcher,
    request: &LoraConvertRequest,
    peft_dir: &Path,
    base_config_dir: &Path,
    outtype: crate::inference::lora_converter::LoraOutType,
) -> Result<LoraConvertResult, String> {
    let script_path = resolve_converter_script_path(
        app.path().resource_dir().ok().as_deref(),
        app.path().app_data_dir().ok().as_deref(),
    )?;
    let outfile = resolve_default_outfile(peft_dir, request.output_gguf_path.as_deref())?;
    let job_supervisor = app
        .try_state::<Arc<Win32JobSupervisor>>()
        .map(|s| s.inner().clone());
    let app_clone = app.clone();

    let file_size_mb = run_convert_lora_to_gguf(
        &script_path,
        peft_dir,
        base_config_dir,
        &outfile,
        outtype,
        job_supervisor,
        move |event| {
            let _ = app_clone.emit(LORA_PROGRESS_EVENT, &event);
        },
    )
    .await?;

    let outfile_str = outfile.to_string_lossy().to_string();
    let attached_adapter = maybe_attach_adapter(dispatcher, request, &outfile_str)?;

    Ok(LoraConvertResult {
        status: "completed".to_string(),
        output_gguf_path: Some(outfile_str),
        file_size_mb: Some(file_size_mb),
        consent_repo_id: None,
        attached_adapter,
    })
}

/// Converts a Hugging Face PEFT `.safetensors` LoRA adapter into `.gguf` and optionally attaches it.
#[tauri::command]
pub async fn cmd_convert_lora_safetensors_to_gguf(
    app: AppHandle,
    dispatcher: State<'_, Arc<ModelHotSwapDispatcher>>,
    request: LoraConvertRequest,
) -> Result<LoraConvertResult, String> {
    info!("[IPC] cmd_convert_lora_safetensors_to_gguf requested");

    let outtype = parse_outtype(&request.outtype)?;
    let base_configs_root = resolve_base_configs_root(&app);
    let meta = inspect_peft_lora_dir(&request.peft_path, &base_configs_root)?;
    emit_progress(
        &app,
        "preparing",
        10,
        format!(
            "Проверка конфигурации базовой модели: {}",
            meta.base_model_name_or_path
        ),
    );

    let base_config_dir = match ensure_base_model_config(
        &meta.base_model_name_or_path,
        &base_configs_root,
        request.custom_base_config_dir.as_deref(),
        request.allow_hf_config_download,
    )
    .await?
    {
        BaseConfigResolution::NeedsConsent { repo_id } => return Ok(needs_consent_result(repo_id)),
        BaseConfigResolution::Ready(dir) => dir,
    };

    execute_conversion_and_attach(
        &app,
        &dispatcher,
        &request,
        Path::new(&meta.peft_dir),
        &base_config_dir,
        outtype,
    )
    .await
}
