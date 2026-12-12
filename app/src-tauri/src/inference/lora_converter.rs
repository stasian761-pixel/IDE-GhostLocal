use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tracing::{info, warn};

use crate::inference::hot_swap::ModelLoraAdapter;
use crate::supervisor::job_object::Win32JobSupervisor;

pub const CONVERT_SCRIPT_FILENAME: &str = "convert_lora_to_gguf.py";
pub const REQUIRED_BASE_CONFIG_FILE: &str = "config.json";
pub const OPTIONAL_BASE_CONFIG_FILES: &[&str] = &[
    "tokenizer_config.json",
    "tokenizer.json",
    "chat_template.jinja",
];

const HF_BASE_URL: &str = "https://huggingface.co";
const HF_DOWNLOAD_TIMEOUT_SECS: u64 = 30;
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Metadata extracted from a Hugging Face PEFT LoRA adapter directory.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PeftLoraMetadata {
    pub peft_dir: String,
    pub weights_file: String,
    pub weights_size_mb: u64,
    pub base_model_name_or_path: String,
    pub r: u32,
    pub lora_alpha: f32,
    pub peft_type: String,
    pub target_modules: Vec<String>,
    pub has_local_base_config: bool,
    pub local_base_config_dir: String,
}

/// Allowed output quantization/precision types for `convert_lora_to_gguf.py`.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum LoraOutType {
    #[serde(rename = "f16")]
    F16,
    #[serde(rename = "bf16")]
    Bf16,
    #[serde(rename = "q8_0")]
    Q8_0,
}

impl LoraOutType {
    /// Returns the CLI argument value expected by `convert_lora_to_gguf.py`.
    pub fn as_cli_str(self) -> &'static str {
        match self {
            Self::F16 => "f16",
            Self::Bf16 => "bf16",
            Self::Q8_0 => "q8_0",
        }
    }
}

/// IPC request DTO for converting a PEFT `.safetensors` LoRA adapter into `.gguf`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoraConvertRequest {
    pub peft_path: String,
    pub output_gguf_path: Option<String>,
    pub outtype: String,
    pub custom_base_config_dir: Option<String>,
    pub allow_hf_config_download: bool,
    pub attach_to_model_id: Option<String>,
    pub display_name: Option<String>,
    pub scale: Option<f32>,
}

/// Real-time progress event emitted during LoRA conversion.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LoraConvertProgressEvent {
    pub stage: String,
    pub percent: u8,
    pub line: String,
}

/// Result DTO returned by `cmd_convert_lora_safetensors_to_gguf`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LoraConvertResult {
    pub status: String,
    pub output_gguf_path: Option<String>,
    pub file_size_mb: Option<u64>,
    pub consent_repo_id: Option<String>,
    pub attached_adapter: Option<ModelLoraAdapter>,
}

/// Resolution outcome for base model configuration files (Air-Gapped Shield).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BaseConfigResolution {
    Ready(PathBuf),
    NeedsConsent { repo_id: String },
}

struct ParsedAdapterConfig {
    base_model_name_or_path: String,
    r: u32,
    lora_alpha: f32,
    peft_type: String,
    target_modules: Vec<String>,
}

/// Strict whitelist parser for LoRA output precision (`f16`, `bf16`, `q8_0`).
pub fn parse_outtype(s: &str) -> Result<LoraOutType, String> {
    match s.trim().to_ascii_lowercase().as_str() {
        "f16" => Ok(LoraOutType::F16),
        "bf16" => Ok(LoraOutType::Bf16),
        "q8_0" => Ok(LoraOutType::Q8_0),
        other => Err(format!(
            "Недопустимый формат точности '{other}'. Разрешены только: f16, bf16, q8_0."
        )),
    }
}

/// Rejects any path containing `..` parent directory traversal components.
pub fn validate_no_path_traversal(path: &Path) -> Result<(), String> {
    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err("Недопустимый путь: обнаружен выход за пределы каталога ('..').".to_string());
    }
    Ok(())
}

/// Sanitizes a Hugging Face repo ID (`owner/repo`) into a safe directory slug (`owner__repo`).
pub fn sanitize_repo_slug(repo_id: &str) -> Result<String, String> {
    let trimmed = repo_id.trim();
    if trimmed.is_empty() || trimmed.contains("..") || trimmed.contains('\\') {
        return Err(format!(
            "Некорректный идентификатор базовой модели: '{repo_id}'."
        ));
    }

    if trimmed.starts_with('/') || trimmed.ends_with('/') {
        return Err(format!(
            "Идентификатор модели не должен начинаться или заканчиваться на '/': '{repo_id}'."
        ));
    }

    let valid_chars = trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '/'));
    if !valid_chars {
        return Err(format!(
            "Идентификатор модели содержит недопустимые символы: '{repo_id}'."
        ));
    }

    let segments: Vec<&str> = trimmed.split('/').collect();
    if segments
        .iter()
        .any(|seg| seg.is_empty() || *seg == "." || *seg == "..")
    {
        return Err(format!(
            "Некорректные сегменты в идентификаторе модели: '{repo_id}'."
        ));
    }

    Ok(segments.join("__"))
}

/// Resolves a user-supplied path (file or directory) to the PEFT adapter directory.
pub fn resolve_peft_dir(input_path: &str) -> Result<PathBuf, String> {
    let trimmed = input_path.trim();
    if trimmed.is_empty() {
        return Err("Путь к папке или файлу LoRA-адаптера не может быть пустым.".to_string());
    }

    let path = Path::new(trimmed);
    validate_no_path_traversal(path)?;

    let metadata = std::fs::metadata(path)
        .map_err(|_| format!("Указанный путь LoRA-адаптера не найден: '{trimmed}'."))?;

    if metadata.is_dir() {
        return Ok(path.to_path_buf());
    }

    path.parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .map(Path::to_path_buf)
        .ok_or_else(|| format!("Не удалось определить родительскую папку для файла '{trimmed}'."))
}

fn find_weights_file(peft_dir: &Path) -> Result<(String, u64), String> {
    for candidate in ["adapter_model.safetensors", "adapter_model.bin"] {
        let path = peft_dir.join(candidate);
        if let Ok(meta) = std::fs::metadata(&path) {
            if meta.is_file() {
                return Ok((candidate.to_string(), meta.len() / (1024 * 1024)));
            }
        }
    }

    Err(
        "В выбранной папке не найден файл весов адаптера (adapter_model.safetensors или adapter_model.bin)."
            .to_string(),
    )
}

fn extract_target_modules(val: &serde_json::Value) -> Vec<String> {
    match val.get("target_modules") {
        Some(serde_json::Value::Array(items)) => items
            .iter()
            .filter_map(|item| item.as_str().map(String::from))
            .collect(),
        Some(serde_json::Value::String(regex_str)) if !regex_str.trim().is_empty() => {
            vec![regex_str.trim().to_string()]
        }
        _ => Vec::new(),
    }
}

fn validate_peft_type(json: &serde_json::Value) -> Result<String, String> {
    let peft_type = json
        .get("peft_type")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    if !peft_type.eq_ignore_ascii_case("LORA") {
        let label = if peft_type.is_empty() {
            "не указан"
        } else {
            &peft_type
        };
        return Err(format!(
            "Неподдерживаемый тип PEFT-адаптера: '{label}'. Поддерживается только LORA."
        ));
    }

    Ok(peft_type)
}

fn parse_lora_rank_and_alpha(json: &serde_json::Value) -> Result<(u32, f32), String> {
    let r_u64 = json
        .get("r")
        .and_then(|v| v.as_u64())
        .filter(|&v| v > 0 && v <= u64::from(u32::MAX))
        .ok_or_else(|| {
            "В adapter_config.json отсутствует корректный ранг LoRA ('r').".to_string()
        })?;

    let lora_alpha = json
        .get("lora_alpha")
        .and_then(|v| v.as_f64())
        .map(|v| v as f32)
        .filter(|v| v.is_finite() && *v > 0.0)
        .ok_or_else(|| {
            "В adapter_config.json отсутствует корректный параметр 'lora_alpha'.".to_string()
        })?;

    Ok((r_u64 as u32, lora_alpha))
}

fn parse_adapter_config_json(content: &str) -> Result<ParsedAdapterConfig, String> {
    let json: serde_json::Value = serde_json::from_str(content)
        .map_err(|e| format!("Ошибка разбора adapter_config.json: {e}"))?;

    let peft_type = validate_peft_type(&json)?;
    let base_model = json
        .get("base_model_name_or_path")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            "В adapter_config.json отсутствует обязательное поле base_model_name_or_path."
                .to_string()
        })?
        .to_string();
    let (r, lora_alpha) = parse_lora_rank_and_alpha(&json)?;

    Ok(ParsedAdapterConfig {
        base_model_name_or_path: base_model,
        r,
        lora_alpha,
        peft_type,
        target_modules: extract_target_modules(&json),
    })
}

fn resolve_local_base_config_dir(base_model: &str, base_configs_root: &Path) -> PathBuf {
    if let Ok(slug) = sanitize_repo_slug(base_model) {
        return base_configs_root.join(slug);
    }

    let as_local = Path::new(base_model);
    if validate_no_path_traversal(as_local).is_ok()
        && as_local.join(REQUIRED_BASE_CONFIG_FILE).is_file()
    {
        return as_local.to_path_buf();
    }

    base_configs_root.join("unknown")
}

/// Inspects a PEFT LoRA directory (or file inside it) and checks local base config cache.
pub fn inspect_peft_lora_dir(
    input_path: &str,
    base_configs_root: &Path,
) -> Result<PeftLoraMetadata, String> {
    let peft_dir = resolve_peft_dir(input_path)?;
    let config_path = peft_dir.join("adapter_config.json");
    if !config_path.is_file() {
        return Err(
            "В выбранной папке отсутствует обязательный файл adapter_config.json.".to_string(),
        );
    }

    let (weights_file, weights_size_mb) = find_weights_file(&peft_dir)?;
    let raw_json = std::fs::read_to_string(&config_path)
        .map_err(|e| format!("Не удалось прочитать adapter_config.json: {e}"))?;
    let parsed = parse_adapter_config_json(&raw_json)?;

    let local_dir =
        resolve_local_base_config_dir(&parsed.base_model_name_or_path, base_configs_root);
    let has_local_base_config = local_dir.join(REQUIRED_BASE_CONFIG_FILE).is_file();

    Ok(PeftLoraMetadata {
        peft_dir: peft_dir.to_string_lossy().to_string(),
        weights_file,
        weights_size_mb,
        base_model_name_or_path: parsed.base_model_name_or_path,
        r: parsed.r,
        lora_alpha: parsed.lora_alpha,
        peft_type: parsed.peft_type,
        target_modules: parsed.target_modules,
        has_local_base_config,
        local_base_config_dir: local_dir.to_string_lossy().to_string(),
    })
}

fn is_allowed_config_filename(filename: &str) -> bool {
    let lower = filename.to_ascii_lowercase();
    lower.ends_with(".json") || lower.ends_with(".jinja")
}

fn write_bytes_atomic(target: &Path, data: &[u8]) -> Result<(), String> {
    let parent = target.parent().ok_or_else(|| {
        format!(
            "Не удалось определить каталог для записи файла '{}'.",
            target.display()
        )
    })?;
    std::fs::create_dir_all(parent)
        .map_err(|e| format!("Не удалось создать каталог '{}': {e}", parent.display()))?;

    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("config");
    let temp_path = parent.join(format!(".{file_name}.{}.tmp", uuid::Uuid::new_v4()));

    std::fs::write(&temp_path, data).map_err(|e| {
        format!(
            "Ошибка записи временного файла '{}': {e}",
            temp_path.display()
        )
    })?;

    if let Err(err) = std::fs::rename(&temp_path, target) {
        let _ = std::fs::remove_file(&temp_path);
        return Err(format!(
            "Не удалось атомарно сохранить файл '{}': {err}",
            target.display()
        ));
    }

    Ok(())
}

async fn download_single_hf_config(
    client: &reqwest::Client,
    repo_id: &str,
    filename: &str,
    cache_dir: &Path,
) -> Result<(), String> {
    if !is_allowed_config_filename(filename) {
        return Err(format!(
            "Запрещено скачивание файла '{filename}': разрешены только конфиги .json и .jinja."
        ));
    }

    let url = format!("{HF_BASE_URL}/{repo_id}/resolve/main/{filename}");
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Ошибка сети при загрузке {filename} с Hugging Face: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Hugging Face вернул статус {} для файла {filename}.",
            resp.status()
        ));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Ошибка чтения ответа для {filename}: {e}"))?;

    if filename.ends_with(".json") {
        serde_json::from_slice::<serde_json::Value>(&bytes)
            .map_err(|e| format!("Полученный файл {filename} не является валидным JSON: {e}"))?;
    }

    write_bytes_atomic(&cache_dir.join(filename), &bytes)
}

async fn download_hf_base_configs(repo_id: &str, cache_dir: &Path) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(HF_DOWNLOAD_TIMEOUT_SECS))
        .user_agent("LocalGhost-IDE/1.1 (Offline-First LoRA Converter)")
        .build()
        .map_err(|e| format!("Не удалось инициализировать HTTP-клиент: {e}"))?;

    info!("[LoRA Converter] Consent granted: downloading lightweight configs for {repo_id}");
    download_single_hf_config(&client, repo_id, REQUIRED_BASE_CONFIG_FILE, cache_dir).await?;

    for opt_file in OPTIONAL_BASE_CONFIG_FILES {
        if let Err(err) = download_single_hf_config(&client, repo_id, opt_file, cache_dir).await {
            warn!("[LoRA Converter] Optional config {opt_file} skipped for {repo_id}: {err}");
        }
    }

    Ok(())
}

/// Resolves or fetches lightweight base model configuration files with strict Air-Gapped Shield.
pub async fn ensure_base_model_config(
    repo_id: &str,
    base_configs_root: &Path,
    custom_base_dir: Option<&str>,
    allow_hf_download: bool,
) -> Result<BaseConfigResolution, String> {
    if let Some(custom_dir) = custom_base_dir.map(str::trim).filter(|s| !s.is_empty()) {
        let custom_path = Path::new(custom_dir);
        validate_no_path_traversal(custom_path)?;
        if !custom_path.join(REQUIRED_BASE_CONFIG_FILE).is_file() {
            return Err(format!(
                "В указанной папке базовой модели не найден config.json: '{custom_dir}'."
            ));
        }
        return Ok(BaseConfigResolution::Ready(custom_path.to_path_buf()));
    }

    let trimmed_repo = repo_id.trim();
    let local_path = Path::new(trimmed_repo);
    if validate_no_path_traversal(local_path).is_ok()
        && local_path.join(REQUIRED_BASE_CONFIG_FILE).is_file()
    {
        return Ok(BaseConfigResolution::Ready(local_path.to_path_buf()));
    }

    let slug = sanitize_repo_slug(trimmed_repo)?;
    let cache_dir = base_configs_root.join(&slug);
    if cache_dir.join(REQUIRED_BASE_CONFIG_FILE).is_file() {
        return Ok(BaseConfigResolution::Ready(cache_dir));
    }

    if !allow_hf_download {
        return Ok(BaseConfigResolution::NeedsConsent {
            repo_id: trimmed_repo.to_string(),
        });
    }

    download_hf_base_configs(trimmed_repo, &cache_dir).await?;
    Ok(BaseConfigResolution::Ready(cache_dir))
}

/// Builds deterministic CLI arguments for `convert_lora_to_gguf.py`.
pub fn build_converter_args(
    script_path: &Path,
    peft_dir: &Path,
    base_config_dir: &Path,
    outfile: &Path,
    outtype: LoraOutType,
) -> Vec<String> {
    vec![
        script_path.to_string_lossy().to_string(),
        "--base".to_string(),
        base_config_dir.to_string_lossy().to_string(),
        "--outfile".to_string(),
        outfile.to_string_lossy().to_string(),
        "--outtype".to_string(),
        outtype.as_cli_str().to_string(),
        peft_dir.to_string_lossy().to_string(),
    ]
}

/// Verifies that the generated `.gguf` file exists, is non-empty, and starts with `b"GGUF"`.
pub fn verify_gguf_output(outfile: &Path) -> Result<u64, String> {
    let meta = std::fs::metadata(outfile).map_err(|_| {
        format!(
            "Выходной GGUF-файл не найден после конвертации: '{}'.",
            outfile.display()
        )
    })?;

    if !meta.is_file() || meta.len() <= 4 {
        return Err("Выходной файл слишком мал и не является валидным GGUF-адаптером.".to_string());
    }

    let mut file = std::fs::File::open(outfile)
        .map_err(|e| format!("Не удалось открыть выходной GGUF-файл для проверки: {e}"))?;
    let mut magic = [0u8; 4];
    file.read_exact(&mut magic)
        .map_err(|e| format!("Не удалось прочитать заголовок GGUF-файла: {e}"))?;

    if &magic != b"GGUF" {
        return Err(
            "Выходной файл не прошёл проверку заголовка: ожидается сигнатура 'GGUF'.".to_string(),
        );
    }

    Ok(meta.len() / (1024 * 1024))
}

/// Resolves the output `.gguf` path, validating against Path Traversal.
pub fn resolve_default_outfile(
    peft_dir: &Path,
    requested: Option<&str>,
) -> Result<PathBuf, String> {
    if let Some(custom) = requested.map(str::trim).filter(|s| !s.is_empty()) {
        let path = Path::new(custom);
        validate_no_path_traversal(path)?;
        return Ok(path.to_path_buf());
    }

    let stem = peft_dir
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.trim().is_empty())
        .unwrap_or("lora_adapter");
    let parent = peft_dir.parent().unwrap_or(peft_dir);
    Ok(parent.join(format!("{stem}.gguf")))
}

/// Resolves `convert_lora_to_gguf.py` without using `std::env::current_dir()` (Rule 12).
pub fn resolve_converter_script_path(
    resource_dir: Option<&Path>,
    app_data_dir: Option<&Path>,
) -> Result<PathBuf, String> {
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Some(res) = resource_dir {
        roots.push(res.to_path_buf());
    }
    if let Some(app_data) = app_data_dir {
        roots.push(app_data.to_path_buf());
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            roots.push(parent.to_path_buf());
            if let Some(grandparent) = parent.parent() {
                roots.push(grandparent.to_path_buf());
            }
        }
    }

    let subpaths = [
        Path::new("scripts").join(CONVERT_SCRIPT_FILENAME),
        Path::new("bin").join(CONVERT_SCRIPT_FILENAME),
        Path::new("resources")
            .join("scripts")
            .join(CONVERT_SCRIPT_FILENAME),
        PathBuf::from(CONVERT_SCRIPT_FILENAME),
    ];

    for root in &roots {
        for sub in &subpaths {
            let candidate = root.join(sub);
            if candidate.is_file() {
                return Ok(candidate);
            }
        }
    }

    Err(format!(
        "Скрипт конвертера '{CONVERT_SCRIPT_FILENAME}' не найден в ресурсах приложения (scripts/ или bin/)."
    ))
}

fn spawn_converter_process(
    args: &[String],
    job_supervisor: Option<&Arc<Win32JobSupervisor>>,
) -> Result<tokio::process::Child, String> {
    let mut cmd = Command::new("python");
    cmd.args(args).stdout(Stdio::piped()).stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let child = cmd.spawn().map_err(|e| {
        format!(
            "Не удалось запустить Python-конвертер LoRA (проверьте наличие python с пакетами gguf, safetensors, numpy): {e}"
        )
    })?;

    #[cfg(target_os = "windows")]
    if let Some(supervisor) = job_supervisor {
        if let Some(raw_handle) = child.raw_handle() {
            let _ = supervisor.assign_process(raw_handle);
        }
    }

    Ok(child)
}

fn spawn_stdout_reader<F>(
    stdout: tokio::process::ChildStdout,
    on_progress: Arc<F>,
) -> tokio::task::JoinHandle<()>
where
    F: Fn(LoraConvertProgressEvent) + Send + Sync + 'static,
{
    tokio::spawn(async move {
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            on_progress(LoraConvertProgressEvent {
                stage: "converting".to_string(),
                percent: 50,
                line,
            });
        }
    })
}

fn spawn_stderr_reader<F>(
    stderr: tokio::process::ChildStderr,
    on_progress: Arc<F>,
) -> tokio::task::JoinHandle<Vec<String>>
where
    F: Fn(LoraConvertProgressEvent) + Send + Sync + 'static,
{
    tokio::spawn(async move {
        let mut lines = BufReader::new(stderr).lines();
        let mut tail: Vec<String> = Vec::new();
        while let Ok(Some(line)) = lines.next_line().await {
            if tail.len() >= 10 {
                tail.remove(0);
            }
            tail.push(line.clone());
            on_progress(LoraConvertProgressEvent {
                stage: "converting".to_string(),
                percent: 65,
                line,
            });
        }
        tail
    })
}

async fn wait_for_converter(
    mut child: tokio::process::Child,
    stdout_task: Option<tokio::task::JoinHandle<()>>,
    stderr_task: Option<tokio::task::JoinHandle<Vec<String>>>,
) -> Result<(), String> {
    let status = child
        .wait()
        .await
        .map_err(|e| format!("Ошибка ожидания завершения процесса конвертации LoRA: {e}"))?;

    if let Some(task) = stdout_task {
        let _ = task.await;
    }
    let stderr_tail = match stderr_task {
        Some(task) => task.await.unwrap_or_default(),
        None => Vec::new(),
    };

    if !status.success() {
        let code = status.code().unwrap_or(-1);
        let details = stderr_tail.join(" | ");
        return Err(format!(
            "Конвертер LoRA завершился с ошибкой (код {code}): {details}"
        ));
    }

    Ok(())
}

/// Runs `convert_lora_to_gguf.py` under `Win32JobSupervisor`, streams logs, and validates `GGUF`.
pub async fn run_convert_lora_to_gguf<F>(
    script_path: &Path,
    peft_dir: &Path,
    base_config_dir: &Path,
    outfile: &Path,
    outtype: LoraOutType,
    job_supervisor: Option<Arc<Win32JobSupervisor>>,
    on_progress: F,
) -> Result<u64, String>
where
    F: Fn(LoraConvertProgressEvent) + Send + Sync + 'static,
{
    if let Some(parent) = outfile.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Не удалось создать папку для выходного файла: {e}"))?;
    }

    let args = build_converter_args(script_path, peft_dir, base_config_dir, outfile, outtype);
    let mut child = spawn_converter_process(&args, job_supervisor.as_ref())?;
    let on_progress = Arc::new(on_progress);

    let stdout_task = child
        .stdout
        .take()
        .map(|s| spawn_stdout_reader(s, Arc::clone(&on_progress)));
    let stderr_task = child
        .stderr
        .take()
        .map(|s| spawn_stderr_reader(s, Arc::clone(&on_progress)));

    wait_for_converter(child, stdout_task, stderr_task).await?;

    let size_mb = verify_gguf_output(outfile)?;
    on_progress(LoraConvertProgressEvent {
        stage: "completed".to_string(),
        percent: 100,
        line: format!("Готово: {} ({size_mb} МБ)", outfile.display()),
    });

    Ok(size_mb)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn write_valid_peft_dir(dir: &Path, target_modules_json: &str) {
        let config = format!(
            r#"{{
                "base_model_name_or_path": "empero-ai/Qwythos-9B-v2",
                "peft_type": "LORA",
                "r": 16,
                "lora_alpha": 32,
                "target_modules": {target_modules_json}
            }}"#
        );
        std::fs::write(dir.join("adapter_config.json"), config).expect("write config");
        std::fs::write(
            dir.join("adapter_model.safetensors"),
            vec![0u8; 2 * 1024 * 1024],
        )
        .expect("write weights");
    }

    #[test]
    fn test_inspect_valid_peft_dir_with_array_target_modules() {
        let tmp = tempdir().expect("tempdir");
        let peft_dir = tmp.path().join("qwythos_v2_lora");
        let configs_root = tmp.path().join("base_configs");
        std::fs::create_dir_all(&peft_dir).expect("mkdir");
        write_valid_peft_dir(&peft_dir, r#"["q_proj", "v_proj", "k_proj"]"#);

        let meta = inspect_peft_lora_dir(peft_dir.to_str().expect("utf8 path"), &configs_root)
            .expect("should inspect");

        assert_eq!(meta.base_model_name_or_path, "empero-ai/Qwythos-9B-v2");
        assert_eq!(meta.r, 16);
        assert!((meta.lora_alpha - 32.0).abs() < f32::EPSILON);
        assert_eq!(meta.peft_type, "LORA");
        assert_eq!(meta.weights_file, "adapter_model.safetensors");
        assert_eq!(meta.weights_size_mb, 2);
        assert_eq!(meta.target_modules, vec!["q_proj", "v_proj", "k_proj"]);
        assert!(!meta.has_local_base_config);
    }

    #[test]
    fn test_inspect_peft_by_safetensors_file_and_unsloth_regex_target_modules() {
        let tmp = tempdir().expect("tempdir");
        let peft_dir = tmp.path().join("unsloth_qwen35_lora");
        let configs_root = tmp.path().join("base_configs");
        std::fs::create_dir_all(&peft_dir).expect("mkdir");
        write_valid_peft_dir(&peft_dir, r#""(?:.*(?:q_proj|k_proj|v_proj))""#);

        // Pre-populate local cache to verify has_local_base_config == true
        let cached = configs_root.join("empero-ai__Qwythos-9B-v2");
        std::fs::create_dir_all(&cached).expect("mkdir cache");
        std::fs::write(cached.join("config.json"), r#"{"model_type": "qwen3"}"#)
            .expect("write base config");

        let weights_path = peft_dir.join("adapter_model.safetensors");
        let meta = inspect_peft_lora_dir(weights_path.to_str().expect("utf8 path"), &configs_root)
            .expect("should inspect via file path");

        assert_eq!(meta.peft_dir, peft_dir.to_string_lossy());
        assert_eq!(
            meta.target_modules,
            vec!["(?:.*(?:q_proj|k_proj|v_proj))".to_string()]
        );
        assert!(meta.has_local_base_config);
    }

    #[test]
    fn test_inspect_rejects_invalid_json_non_lora_missing_weights_and_traversal() {
        let tmp = tempdir().expect("tempdir");
        let configs_root = tmp.path().join("base_configs");

        // 1. Path traversal
        let traversal = inspect_peft_lora_dir("../outside/lora", &configs_root);
        assert!(traversal.is_err());

        // 2. Invalid JSON
        let bad_json_dir = tmp.path().join("bad_json");
        std::fs::create_dir_all(&bad_json_dir).expect("mkdir");
        std::fs::write(bad_json_dir.join("adapter_config.json"), "{ invalid json").expect("write");
        std::fs::write(bad_json_dir.join("adapter_model.safetensors"), b"1234").expect("write");
        assert!(inspect_peft_lora_dir(bad_json_dir.to_str().expect("str"), &configs_root).is_err());

        // 3. Non-LORA peft_type (PREFIX_TUNING)
        let prefix_dir = tmp.path().join("prefix_tuning");
        std::fs::create_dir_all(&prefix_dir).expect("mkdir");
        std::fs::write(
            prefix_dir.join("adapter_config.json"),
            r#"{"peft_type":"PREFIX_TUNING","base_model_name_or_path":"a/b","r":8,"lora_alpha":16}"#,
        )
        .expect("write");
        std::fs::write(prefix_dir.join("adapter_model.safetensors"), b"1234").expect("write");
        assert!(inspect_peft_lora_dir(prefix_dir.to_str().expect("str"), &configs_root).is_err());

        // 4. Missing weights file
        let no_weights_dir = tmp.path().join("no_weights");
        std::fs::create_dir_all(&no_weights_dir).expect("mkdir");
        std::fs::write(
            no_weights_dir.join("adapter_config.json"),
            r#"{"peft_type":"LORA","base_model_name_or_path":"a/b","r":8,"lora_alpha":16}"#,
        )
        .expect("write");
        assert!(
            inspect_peft_lora_dir(no_weights_dir.to_str().expect("str"), &configs_root).is_err()
        );
    }

    #[test]
    fn test_parse_outtype_whitelist() {
        assert_eq!(parse_outtype("f16").expect("f16"), LoraOutType::F16);
        assert_eq!(parse_outtype("F16").expect("F16"), LoraOutType::F16);
        assert_eq!(parse_outtype(" bf16 ").expect("bf16"), LoraOutType::Bf16);
        assert_eq!(parse_outtype("Q8_0").expect("q8_0"), LoraOutType::Q8_0);

        assert!(parse_outtype("fp32").is_err());
        assert!(parse_outtype("evil;rm -rf /").is_err());
        assert!(parse_outtype("").is_err());
    }

    #[test]
    fn test_sanitize_repo_slug() {
        assert_eq!(
            sanitize_repo_slug("empero-ai/Qwythos-9B-v2").expect("slug"),
            "empero-ai__Qwythos-9B-v2"
        );
        assert!(sanitize_repo_slug("").is_err());
        assert!(sanitize_repo_slug("../etc/passwd").is_err());
        assert!(sanitize_repo_slug("owner/repo?evil=1").is_err());
        assert!(sanitize_repo_slug("/leading/slash").is_err());
        assert!(sanitize_repo_slug("owner//repo").is_err());
    }

    #[tokio::test]
    async fn test_ensure_base_model_config_air_gapped_shield() {
        let tmp = tempdir().expect("tempdir");
        let configs_root = tmp.path().join("base_configs");

        // 1. Missing local cache + allow_hf_download = false -> NeedsConsent (0 network calls)
        let res = ensure_base_model_config("empero-ai/Qwythos-9B-v2", &configs_root, None, false)
            .await
            .expect("should return NeedsConsent");
        assert_eq!(
            res,
            BaseConfigResolution::NeedsConsent {
                repo_id: "empero-ai/Qwythos-9B-v2".to_string()
            }
        );

        // 2. Custom local base dir with config.json -> Ready offline
        let custom_dir = tmp.path().join("local_base");
        std::fs::create_dir_all(&custom_dir).expect("mkdir");
        std::fs::write(
            custom_dir.join("config.json"),
            r#"{"architectures":["Qwen3"]}"#,
        )
        .expect("write");

        let custom_res = ensure_base_model_config(
            "empero-ai/Qwythos-9B-v2",
            &configs_root,
            Some(custom_dir.to_str().expect("str")),
            false,
        )
        .await
        .expect("should resolve custom dir");
        assert_eq!(custom_res, BaseConfigResolution::Ready(custom_dir));

        // 3. Cached config in base_configs_root -> Ready offline
        let cached_dir = configs_root.join("empero-ai__Qwythos-9B-v2");
        std::fs::create_dir_all(&cached_dir).expect("mkdir");
        std::fs::write(cached_dir.join("config.json"), r#"{"model_type":"qwen3"}"#).expect("write");

        let cached_res =
            ensure_base_model_config("empero-ai/Qwythos-9B-v2", &configs_root, None, false)
                .await
                .expect("should resolve cached dir");
        assert_eq!(cached_res, BaseConfigResolution::Ready(cached_dir));
    }

    #[test]
    fn test_build_converter_args() {
        let args = build_converter_args(
            Path::new("C:/app/scripts/convert_lora_to_gguf.py"),
            Path::new("C:/loras/qwythos_v2"),
            Path::new("C:/cache/empero-ai__Qwythos-9B-v2"),
            Path::new("C:/loras/qwythos_v2.gguf"),
            LoraOutType::F16,
        );

        assert_eq!(
            args,
            vec![
                "C:/app/scripts/convert_lora_to_gguf.py",
                "--base",
                "C:/cache/empero-ai__Qwythos-9B-v2",
                "--outfile",
                "C:/loras/qwythos_v2.gguf",
                "--outtype",
                "f16",
                "C:/loras/qwythos_v2",
            ]
        );
    }

    #[test]
    fn test_verify_gguf_output() {
        let tmp = tempdir().expect("tempdir");

        // Missing file
        assert!(verify_gguf_output(&tmp.path().join("missing.gguf")).is_err());

        // Corrupt / wrong magic
        let bad_file = tmp.path().join("bad.gguf");
        std::fs::write(&bad_file, b"NOT_GGUF_CONTENT").expect("write");
        assert!(verify_gguf_output(&bad_file).is_err());

        // Too small (4 bytes only)
        let tiny_file = tmp.path().join("tiny.gguf");
        std::fs::write(&tiny_file, b"GGUF").expect("write");
        assert!(verify_gguf_output(&tiny_file).is_err());

        // Valid GGUF header
        let valid_file = tmp.path().join("valid.gguf");
        let mut payload = b"GGUF".to_vec();
        payload.extend(vec![0u8; 2 * 1024 * 1024]);
        std::fs::write(&valid_file, payload).expect("write");
        let size_mb = verify_gguf_output(&valid_file).expect("valid gguf");
        assert_eq!(size_mb, 2);
    }

    #[tokio::test]
    async fn test_ensure_base_model_config_local_base_path_and_traversal() {
        let tmp = tempdir().expect("tempdir");
        let configs_root = tmp.path().join("base_configs");

        // Local directory path in base_model_name_or_path with config.json -> Ready offline
        let local_base = tmp.path().join("local_qwythos_base");
        std::fs::create_dir_all(&local_base).expect("mkdir");
        std::fs::write(local_base.join("config.json"), r#"{"model_type":"qwen3"}"#).expect("write");

        let local_res = ensure_base_model_config(
            local_base.to_str().expect("utf8 path"),
            &configs_root,
            None,
            false,
        )
        .await
        .expect("should resolve local base_model_name_or_path");
        assert_eq!(local_res, BaseConfigResolution::Ready(local_base));

        // Path traversal in custom_base_dir must be rejected
        let traversal_res = ensure_base_model_config(
            "empero-ai/Qwythos-9B-v2",
            &configs_root,
            Some("../escape/base_model"),
            false,
        )
        .await;
        assert!(traversal_res.is_err());
    }

    #[test]
    fn test_resolve_default_outfile_and_traversal_rejection() {
        let peft_dir = Path::new("C:/loras/qwythos_v2_lora");

        let default_out = resolve_default_outfile(peft_dir, None).expect("default outfile");
        assert_eq!(default_out, PathBuf::from("C:/loras/qwythos_v2_lora.gguf"));

        let custom_out =
            resolve_default_outfile(peft_dir, Some("C:/out/custom.gguf")).expect("custom outfile");
        assert_eq!(custom_out, PathBuf::from("C:/out/custom.gguf"));

        assert!(resolve_default_outfile(peft_dir, Some("../evil/out.gguf")).is_err());
    }
}
