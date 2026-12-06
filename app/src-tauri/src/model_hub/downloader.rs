use futures_util::StreamExt;
use reqwest::header::{AUTHORIZATION, CONTENT_LENGTH, RANGE};
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::OpenOptions as StdOpenOptions;
use std::io::SeekFrom;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicU8, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::fs::OpenOptions as TokioOpenOptions;
use tokio::io::{AsyncSeekExt, AsyncWriteExt};
use tokio::sync::RwLock;
use uuid::Uuid;

use crate::commands::snapshot_rollback::atomic_move_file;
use crate::model_hub::catalog::{build_curated_catalog, DEFAULT_TARGET_VRAM_MB};
use crate::model_hub::downloader_repo::{
    insert_task_with_chunks, list_all_tasks, load_chunks_for_task, load_task_record,
    recover_interrupted_tasks, update_chunk_progress, update_task_status,
    upsert_verified_model_registry,
};
use crate::model_hub::dpapi::load_hf_token_internal;
use crate::model_hub::sha256_verifier::{
    compute_file_sha256_streaming, validate_path_no_traversal, verify_sha256_matches,
    HashProgressPayload,
};
use crate::model_hub::web_gateway::record_network_audit;
use crate::security::network_shield::{
    is_allowed_hf_domain, AirGappedNetworkShield, GatewayProfile,
};
use crate::storage::DatabaseManager;

/// Maximum permitted GGUF weight file size (32 GiB).
pub const MAX_MODEL_FILE_BYTES: u64 = 32 * 1024 * 1024 * 1024;
/// Default number of parallel HTTP-Range download chunks.
pub const DEFAULT_CHUNK_COUNT: u8 = 4;
pub const FLAG_RUNNING: u8 = 0;
pub const FLAG_PAUSED: u8 = 1;
pub const FLAG_CANCELLED: u8 = 2;
const PROGRESS_FLUSH_MS: u64 = 250;
const CONNECT_TIMEOUT_SECS: u64 = 15;

pub type ProgressCallback = Arc<dyn Fn(DownloadTaskState) + Send + Sync>;
pub type HashProgressCallback = Arc<dyn Fn(HashProgressPayload) + Send + Sync>;

/// Returns a no-op progress callback useful in tests and background operations.
pub fn noop_progress_callback() -> ProgressCallback {
    Arc::new(|_| {})
}

/// Returns a no-op hash progress callback useful in tests.
pub fn noop_hash_progress_callback() -> HashProgressCallback {
    Arc::new(|_| {})
}

/// Lifecycle state of a resumable model download task.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DownloadStatus {
    Pending,
    AllocatingDisk,
    Downloading,
    Paused,
    VerifyingHash,
    Completed,
    Failed,
    Cancelled,
}

impl DownloadStatus {
    pub fn as_db_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::AllocatingDisk => "allocating_disk",
            Self::Downloading => "downloading",
            Self::Paused => "paused",
            Self::VerifyingHash => "verifying_hash",
            Self::Completed => "completed",
            Self::Failed => "failed",
            Self::Cancelled => "cancelled",
        }
    }

    pub fn from_db_str(value: &str) -> Self {
        match value {
            "pending" => Self::Pending,
            "allocating_disk" => Self::AllocatingDisk,
            "downloading" | "processing" => Self::Downloading,
            "paused" => Self::Paused,
            "verifying_hash" => Self::VerifyingHash,
            "completed" | "done" => Self::Completed,
            "failed" => Self::Failed,
            "cancelled" => Self::Cancelled,
            _ => Self::Failed,
        }
    }
}

/// Byte-range progress state of a single parallel HTTP-Range worker chunk.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChunkState {
    pub chunk_index: u8,
    pub start_byte: u64,
    pub end_byte: u64,
    pub downloaded_bytes: u64,
    pub is_completed: bool,
}

/// Complete state of a model download task emitted via `download:progress`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadTaskState {
    pub task_id: String,
    pub model_id: String,
    pub file_name: String,
    pub target_path: String,
    pub total_bytes: u64,
    pub downloaded_bytes: u64,
    pub speed_bytes_per_sec: u64,
    pub eta_seconds: u64,
    pub status: DownloadStatus,
    pub expected_sha256: String,
    pub actual_sha256: Option<String>,
    pub error_message: Option<String>,
    pub chunks: Vec<ChunkState>,
}

/// Input payload for starting a new model download via IPC.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadStartRequest {
    pub model_id: String,
    pub download_url: String,
    pub expected_sha256: String,
    pub destination_folder: Option<String>,
    pub file_name: Option<String>,
}

/// Prepared download execution context ready to run worker tasks.
#[derive(Debug, Clone)]
pub struct PreparedDownload {
    pub task: DownloadTaskState,
    pub source_url: String,
    pub model_name: String,
    pub hf_token: Option<String>,
    pub enforce_hf_whitelist: bool,
    pub control_flag: Arc<AtomicU8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum WorkerOutcome {
    Completed,
    Paused,
    Cancelled,
}

/// Splits `[0, total_bytes - 1]` into up to `num_chunks` contiguous byte ranges.
/// For tiny files (`total_bytes < num_chunks`), creates a single chunk.
pub fn compute_chunk_ranges(total_bytes: u64, num_chunks: u8) -> Vec<ChunkState> {
    if total_bytes == 0 {
        return Vec::new();
    }
    let requested = num_chunks.max(1);
    let count = if total_bytes < u64::from(requested) {
        1
    } else {
        requested
    };
    let base_size = total_bytes / u64::from(count);
    let mut chunks = Vec::with_capacity(usize::from(count));

    for idx in 0..count {
        let start_byte = u64::from(idx) * base_size;
        let end_byte = if idx + 1 == count {
            total_bytes - 1
        } else {
            start_byte + base_size - 1
        };
        chunks.push(ChunkState {
            chunk_index: idx,
            start_byte,
            end_byte,
            downloaded_bytes: 0,
            is_completed: false,
        });
    }
    chunks
}

/// Preallocates a sparse `.part` file of `total_bytes` on disk after enforcing size & path guards.
pub fn preallocate_part_file(part_path: &Path, total_bytes: u64) -> Result<(), String> {
    validate_path_no_traversal(part_path)?;
    if total_bytes == 0 {
        return Err("Размер файла для предвыделения должен быть больше 0 байт".to_string());
    }
    if total_bytes > MAX_MODEL_FILE_BYTES {
        return Err(format!(
            "Превышен максимально допустимый размер модели (32 GiB): {total_bytes} байт"
        ));
    }
    if let Some(parent) = part_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Не удалось создать папку назначения: {e}"))?;
        }
    }
    let file = StdOpenOptions::new()
        .create(true)
        .write(true)
        .truncate(false)
        .open(part_path)
        .map_err(|e| format!("Не удалось создать файл '{}': {e}", part_path.display()))?;
    file.set_len(total_bytes)
        .map_err(|e| format!("Не удалось предвыделить размер файла .part: {e}"))?;
    Ok(())
}

/// Sanitizes a target filename, rejecting path separators, traversal segments, colons (Windows ADS/drive), and empty names.
pub fn sanitize_file_name(raw_name: &str) -> Result<String, String> {
    let trimmed = raw_name.trim();
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed == ".."
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains(':')
        || trimmed.contains('\0')
        || trimmed.contains("..")
    {
        return Err(format!("Недопустимое имя файла модели: '{raw_name}'"));
    }
    Ok(trimmed.to_string())
}

/// Returns `true` strictly for `https://huggingface.co` and `https://*.huggingface.co` URLs.
/// Explicitly excludes `*.r2.cloudflarestorage.com` and any other hosts to prevent HF token leakage.
pub(crate) fn should_attach_hf_token(target_url: &str) -> bool {
    let Ok(parsed) = url::Url::parse(target_url) else {
        return false;
    };
    if parsed.scheme() != "https" {
        return false;
    }
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let lower = host.to_ascii_lowercase();
    lower == "huggingface.co" || lower.ends_with(".huggingface.co")
}

/// Resolves and validates the destination directory (defaults to `<app_data_dir>/models`).
pub fn resolve_destination_folder(
    db: &DatabaseManager,
    destination_folder: Option<&str>,
) -> Result<PathBuf, String> {
    match destination_folder.map(str::trim).filter(|s| !s.is_empty()) {
        Some(custom) => {
            let path = PathBuf::from(custom);
            validate_path_no_traversal(&path)?;
            Ok(path)
        }
        None => Ok(db.app_data_dir().join("models")),
    }
}

fn derive_file_name(download_url: &str, explicit_name: Option<&str>) -> Result<String, String> {
    if let Some(name) = explicit_name.filter(|s| !s.trim().is_empty()) {
        return sanitize_file_name(name);
    }
    let parsed = url::Url::parse(download_url)
        .map_err(|_| "Некорректный URL загрузки для извлечения имени файла".to_string())?;
    let last_segment = parsed
        .path_segments()
        .and_then(|mut segs| segs.next_back())
        .filter(|s| !s.is_empty())
        .unwrap_or("model.gguf");
    sanitize_file_name(last_segment)
}

fn part_path_for(target_path: &Path) -> PathBuf {
    let mut os_str = target_path.as_os_str().to_os_string();
    os_str.push(".part");
    PathBuf::from(os_str)
}

fn build_http_client(enforce_hf_whitelist: bool) -> Result<Client, String> {
    let redirect_policy = reqwest::redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() >= 10 {
            return attempt.error("Превышен лимит перенаправлений (10)");
        }
        if enforce_hf_whitelist && !is_allowed_hf_domain(attempt.url().as_str()) {
            let blocked_host = attempt.url().host_str().unwrap_or("unknown").to_string();
            return attempt.error(format!(
                "BLOCKED_BY_AIR_GAPPED_SHIELD: редирект на неразрешённый домен '{blocked_host}' за пределами Hugging Face"
            ));
        }
        attempt.follow()
    });
    Client::builder()
        .connect_timeout(Duration::from_secs(CONNECT_TIMEOUT_SECS))
        .tcp_keepalive(Duration::from_secs(30))
        .no_gzip()
        .no_brotli()
        .no_deflate()
        .redirect(redirect_policy)
        .build()
        .map_err(|e| format!("Не удалось инициализировать HTTP-клиент: {e}"))
}

async fn fetch_remote_content_length(
    client: &Client,
    url: &str,
    hf_token: Option<&str>,
) -> Result<u64, String> {
    let mut req = client.head(url);
    if let Some(token) = hf_token.filter(|_| should_attach_hf_token(url)) {
        req = req.header(AUTHORIZATION, format!("Bearer {token}"));
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Ошибка HTTP HEAD запроса: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP HEAD вернул статус {}", resp.status()));
    }
    let len_str = resp
        .headers()
        .get(CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Сервер не вернул заголовок Content-Length".to_string())?;
    let total_bytes = len_str
        .parse::<u64>()
        .map_err(|_| format!("Некорректный Content-Length: '{len_str}'"))?;
    if total_bytes == 0 || total_bytes > MAX_MODEL_FILE_BYTES {
        return Err(format!(
            "Недопустимый размер удалённого файла: {total_bytes} байт (лимит 32 GiB)"
        ));
    }
    Ok(total_bytes)
}

fn resolve_display_model_name(model_id: &str, file_name: &str) -> String {
    let catalog = build_curated_catalog(DEFAULT_TARGET_VRAM_MB);
    catalog
        .into_iter()
        .find(|m| m.id.eq_ignore_ascii_case(model_id))
        .map(|m| m.name)
        .unwrap_or_else(|| {
            if model_id.is_empty() {
                file_name.to_string()
            } else {
                model_id.to_string()
            }
        })
}

fn compute_speed_and_eta(
    session_bytes: u64,
    total_downloaded: u64,
    total_bytes: u64,
    elapsed_secs: f64,
) -> (u64, u64) {
    if elapsed_secs <= 0.01 {
        return (0, 0);
    }
    let speed = (session_bytes as f64 / elapsed_secs) as u64;
    let remaining = total_bytes.saturating_sub(total_downloaded);
    let eta = remaining.checked_div(speed).unwrap_or(0);
    (speed, eta)
}

struct ChunkWorkerCtx {
    client: Client,
    db: Arc<DatabaseManager>,
    task_id: String,
    source_url: String,
    hf_token: Option<String>,
    part_path: PathBuf,
    total_bytes: u64,
    total_chunks: usize,
    flag: Arc<AtomicU8>,
    total_downloaded: Arc<AtomicU64>,
    session_downloaded: Arc<AtomicU64>,
    last_emit_ms: Arc<AtomicU64>,
    started_at: Instant,
    on_progress: ProgressCallback,
}

const MAX_CHUNK_STREAM_RETRIES: u32 = 5;

async fn run_chunk_worker(
    ctx: Arc<ChunkWorkerCtx>,
    mut chunk: ChunkState,
) -> Result<WorkerOutcome, String> {
    let chunk_len = chunk.end_byte.saturating_sub(chunk.start_byte) + 1;
    if chunk.is_completed || chunk.downloaded_bytes >= chunk_len {
        return Ok(WorkerOutcome::Completed);
    }

    let mut attempt: u32 = 0;
    loop {
        if ctx.flag.load(Ordering::SeqCst) == FLAG_CANCELLED {
            return Ok(WorkerOutcome::Cancelled);
        }
        if ctx.flag.load(Ordering::SeqCst) == FLAG_PAUSED {
            return Ok(WorkerOutcome::Paused);
        }

        let resume_offset = chunk.start_byte + chunk.downloaded_bytes;
        let range_header = format!("bytes={resume_offset}-{}", chunk.end_byte);
        let mut req = ctx.client.get(&ctx.source_url).header(RANGE, range_header);
        if let Some(token) = ctx
            .hf_token
            .as_deref()
            .filter(|_| should_attach_hf_token(&ctx.source_url))
        {
            req = req.header(AUTHORIZATION, format!("Bearer {token}"));
        }

        let resp = match req.send().await {
            Ok(r) => r,
            Err(e) => {
                if attempt < MAX_CHUNK_STREAM_RETRIES
                    && ctx.flag.load(Ordering::SeqCst) == FLAG_RUNNING
                {
                    attempt += 1;
                    tokio::time::sleep(Duration::from_secs(u64::from(attempt.min(4)) * 2)).await;
                    continue;
                }
                return Err(format!("Ошибка загрузки чанка {}: {e}", chunk.chunk_index));
            }
        };

        let status = resp.status();
        let allow_ok = status == StatusCode::OK && resume_offset == 0 && ctx.total_chunks == 1;
        if status != StatusCode::PARTIAL_CONTENT && !allow_ok {
            return Err(format!(
                "Чанк {} получил неожиданный HTTP статус {status}",
                chunk.chunk_index
            ));
        }

        match stream_chunk_to_file(&ctx, &mut chunk, resume_offset, chunk_len, resp).await {
            Ok(outcome) => return Ok(outcome),
            Err(err) => {
                let _ =
                    persist_chunk_snapshot(&ctx, chunk.chunk_index, chunk.downloaded_bytes, false);
                if attempt < MAX_CHUNK_STREAM_RETRIES
                    && ctx.flag.load(Ordering::SeqCst) == FLAG_RUNNING
                {
                    attempt += 1;
                    tokio::time::sleep(Duration::from_secs(u64::from(attempt.min(4)) * 2)).await;
                    continue;
                }
                return Err(err);
            }
        }
    }
}

async fn stream_chunk_to_file(
    ctx: &ChunkWorkerCtx,
    chunk: &mut ChunkState,
    resume_offset: u64,
    chunk_len: u64,
    resp: reqwest::Response,
) -> Result<WorkerOutcome, String> {
    let mut file = TokioOpenOptions::new()
        .write(true)
        .open(&ctx.part_path)
        .await
        .map_err(|e| format!("Не удалось открыть .part для записи чанка: {e}"))?;
    file.seek(SeekFrom::Start(resume_offset))
        .await
        .map_err(|e| format!("Ошибка seek в .part для чанка {}: {e}", chunk.chunk_index))?;

    let mut stream = resp.bytes_stream();
    let mut last_chunk_flush = Instant::now();

    while let Some(item) = stream.next().await {
        if let Some(early) =
            check_control_flag(ctx, &mut file, chunk.chunk_index, chunk.downloaded_bytes).await?
        {
            return Ok(early);
        }
        let bytes = item.map_err(|e| format!("Обрыв потока чанка {}: {e}", chunk.chunk_index))?;
        let to_write = bytes
            .len()
            .min(chunk_len.saturating_sub(chunk.downloaded_bytes) as usize);
        if to_write == 0 {
            break;
        }
        file.write_all(&bytes[..to_write])
            .await
            .map_err(|e| format!("Ошибка записи чанка {} на диск: {e}", chunk.chunk_index))?;
        chunk.downloaded_bytes += to_write as u64;
        ctx.total_downloaded
            .fetch_add(to_write as u64, Ordering::SeqCst);
        ctx.session_downloaded
            .fetch_add(to_write as u64, Ordering::SeqCst);

        if last_chunk_flush.elapsed().as_millis() >= u128::from(PROGRESS_FLUSH_MS) {
            persist_chunk_snapshot(ctx, chunk.chunk_index, chunk.downloaded_bytes, false)?;
            maybe_emit_progress(ctx);
            last_chunk_flush = Instant::now();
        }
    }

    finalize_chunk_stream(
        ctx,
        &mut file,
        chunk.chunk_index,
        chunk.downloaded_bytes,
        chunk_len,
    )
    .await
}

async fn check_control_flag(
    ctx: &ChunkWorkerCtx,
    file: &mut tokio::fs::File,
    chunk_index: u8,
    downloaded_in_chunk: u64,
) -> Result<Option<WorkerOutcome>, String> {
    match ctx.flag.load(Ordering::SeqCst) {
        FLAG_PAUSED => {
            let _ = file.flush().await;
            persist_chunk_snapshot(ctx, chunk_index, downloaded_in_chunk, false)?;
            Ok(Some(WorkerOutcome::Paused))
        }
        FLAG_CANCELLED => Ok(Some(WorkerOutcome::Cancelled)),
        _ => Ok(None),
    }
}

async fn finalize_chunk_stream(
    ctx: &ChunkWorkerCtx,
    file: &mut tokio::fs::File,
    chunk_index: u8,
    downloaded_in_chunk: u64,
    chunk_len: u64,
) -> Result<WorkerOutcome, String> {
    file.flush()
        .await
        .map_err(|e| format!("Ошибка flush файла .part: {e}"))?;
    if downloaded_in_chunk < chunk_len {
        persist_chunk_snapshot(ctx, chunk_index, downloaded_in_chunk, false)?;
        return Err(format!(
            "Поток чанка {chunk_index} завершился преждевременно ({downloaded_in_chunk}/{chunk_len} байт)"
        ));
    }
    persist_chunk_snapshot(ctx, chunk_index, downloaded_in_chunk, true)?;
    maybe_emit_progress(ctx);
    Ok(WorkerOutcome::Completed)
}

fn persist_chunk_snapshot(
    ctx: &ChunkWorkerCtx,
    chunk_index: u8,
    downloaded_in_chunk: u64,
    is_completed: bool,
) -> Result<(), String> {
    let conn = ctx.db.get_global_conn()?;
    update_chunk_progress(
        &conn,
        &ctx.task_id,
        chunk_index,
        downloaded_in_chunk,
        is_completed,
    )?;
    let aggregate = ctx
        .total_downloaded
        .load(Ordering::SeqCst)
        .min(ctx.total_bytes);
    update_task_status(
        &conn,
        &ctx.task_id,
        DownloadStatus::Downloading,
        Some(aggregate),
        None,
        None,
    )
}

fn maybe_emit_progress(ctx: &ChunkWorkerCtx) {
    let elapsed_ms = ctx.started_at.elapsed().as_millis() as u64;
    let prev = ctx.last_emit_ms.load(Ordering::SeqCst);
    if elapsed_ms.saturating_sub(prev) < PROGRESS_FLUSH_MS {
        return;
    }
    if ctx
        .last_emit_ms
        .compare_exchange(prev, elapsed_ms, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }
    if let Ok(conn) = ctx.db.get_global_conn() {
        if let Ok(Some(mut record)) = load_task_record(&conn, &ctx.task_id) {
            let total_dl = ctx
                .total_downloaded
                .load(Ordering::SeqCst)
                .min(ctx.total_bytes);
            let session_dl = ctx.session_downloaded.load(Ordering::SeqCst);
            let (speed, eta) = compute_speed_and_eta(
                session_dl,
                total_dl,
                ctx.total_bytes,
                ctx.started_at.elapsed().as_secs_f64(),
            );
            record.task.downloaded_bytes = total_dl;
            record.task.speed_bytes_per_sec = speed;
            record.task.eta_seconds = eta;
            (ctx.on_progress)(record.task);
        }
    }
}

async fn remove_part_file_with_retry(part_path: &Path) -> Result<(), String> {
    for attempt in 0..10 {
        match std::fs::remove_file(part_path) {
            Ok(()) => return Ok(()),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(err) if attempt < 9 => {
                let _ = err;
                tokio::time::sleep(Duration::from_millis(30)).await;
            }
            Err(err) => {
                return Err(format!(
                    "Не удалось удалить временный файл '{}': {err}",
                    part_path.display()
                ));
            }
        }
    }
    Ok(())
}

async fn await_chunk_workers(
    handles: Vec<tokio::task::JoinHandle<Result<WorkerOutcome, String>>>,
    flag: &Arc<AtomicU8>,
) -> Result<(bool, bool), String> {
    let mut paused = false;
    let mut cancelled = false;
    let mut first_err: Option<String> = None;
    let mut iter = handles.into_iter();

    for handle in iter.by_ref() {
        match handle.await {
            Ok(Ok(WorkerOutcome::Completed)) => {}
            Ok(Ok(WorkerOutcome::Paused)) => paused = true,
            Ok(Ok(WorkerOutcome::Cancelled)) => cancelled = true,
            Ok(Err(err)) => {
                flag.store(FLAG_PAUSED, Ordering::SeqCst);
                first_err = Some(err);
                break;
            }
            Err(join_err) => {
                flag.store(FLAG_PAUSED, Ordering::SeqCst);
                first_err = Some(format!("Паника воркера загрузки: {join_err}"));
                break;
            }
        }
    }

    if let Some(err) = first_err {
        for remaining in iter {
            remaining.abort();
            let _ = remaining.await;
        }
        return Err(err);
    }
    Ok((paused, cancelled))
}

/// Manages active 4-chunk resumable model downloads and their pause/cancel flags.
pub struct DownloadManager {
    active_flags: Arc<RwLock<HashMap<String, Arc<AtomicU8>>>>,
}

impl Default for DownloadManager {
    fn default() -> Self {
        Self::new()
    }
}

impl DownloadManager {
    pub fn new() -> Self {
        Self {
            active_flags: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    async fn validate_hf_access(
        &self,
        db: &DatabaseManager,
        shield: &AirGappedNetworkShield,
        download_url: &str,
    ) -> Result<Option<String>, String> {
        if !is_allowed_hf_domain(download_url) {
            if let Ok(conn) = db.get_global_conn() {
                let _ = record_network_audit(
                    &conn,
                    download_url,
                    GatewayProfile::ModelHubHf,
                    "download_blocked",
                    false,
                    Some("DOMAIN_NOT_IN_HF_WHITELIST"),
                );
            }
            return Err(format!(
                "BLOCKED_BY_AIR_GAPPED_SHIELD: домен '{download_url}' не входит в белый список Hugging Face"
            ));
        }
        let host = url::Url::parse(download_url)
            .ok()
            .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
            .ok_or_else(|| "Некорректный URL загрузки".to_string())?;

        if !shield
            .consume_or_check_profile_consent(GatewayProfile::ModelHubHf, &host)
            .await
        {
            if let Ok(conn) = db.get_global_conn() {
                let _ = record_network_audit(
                    &conn,
                    &host,
                    GatewayProfile::ModelHubHf,
                    "download_blocked",
                    false,
                    Some("MISSING_USER_CONSENT"),
                );
            }
            return Err(format!(
                "BLOCKED_BY_AIR_GAPPED_SHIELD: отсутствует явное согласие пользователя для '{host}'"
            ));
        }

        let conn = db.get_global_conn()?;
        let _ = record_network_audit(
            &conn,
            &host,
            GatewayProfile::ModelHubHf,
            "download_started",
            true,
            Some("CONSENT_VERIFIED"),
        );
        load_hf_token_internal(&conn)
    }

    /// Production entry point: validates HF whitelist & Shield consent, preallocates `.part`,
    /// persists the task and 4 chunks in SQLite, and returns a `PreparedDownload`.
    pub async fn prepare_download(
        &self,
        db: &DatabaseManager,
        shield: &AirGappedNetworkShield,
        req: DownloadStartRequest,
    ) -> Result<PreparedDownload, String> {
        let hf_token = self
            .validate_hf_access(db, shield, &req.download_url)
            .await?;
        self.prepare_download_for_url(db, req, hf_token, true).await
    }

    /// Internal helper used by production code (after HF validation) and local HTTP tests.
    pub async fn prepare_download_for_url(
        &self,
        db: &DatabaseManager,
        req: DownloadStartRequest,
        hf_token: Option<String>,
        enforce_hf_whitelist: bool,
    ) -> Result<PreparedDownload, String> {
        let dest_dir = resolve_destination_folder(db, req.destination_folder.as_deref())?;
        let file_name = derive_file_name(&req.download_url, req.file_name.as_deref())?;
        let target_path = dest_dir.join(&file_name);
        validate_path_no_traversal(&target_path)?;
        let part_path = part_path_for(&target_path);

        let client = build_http_client(enforce_hf_whitelist)?;
        let total_bytes =
            fetch_remote_content_length(&client, &req.download_url, hf_token.as_deref()).await?;

        let part_clone = part_path.clone();
        tokio::task::spawn_blocking(move || preallocate_part_file(&part_clone, total_bytes))
            .await
            .map_err(|e| format!("Ошибка потока предвыделения .part: {e}"))??;

        let task_id = Uuid::new_v4().to_string();
        let chunks = compute_chunk_ranges(total_bytes, DEFAULT_CHUNK_COUNT);
        let model_name = resolve_display_model_name(&req.model_id, &file_name);
        let task = DownloadTaskState {
            task_id: task_id.clone(),
            model_id: req.model_id,
            file_name,
            target_path: target_path.to_string_lossy().to_string(),
            total_bytes,
            downloaded_bytes: 0,
            speed_bytes_per_sec: 0,
            eta_seconds: 0,
            status: DownloadStatus::Downloading,
            expected_sha256: req.expected_sha256.trim().to_ascii_lowercase(),
            actual_sha256: None,
            error_message: None,
            chunks,
        };

        let conn = db.get_global_conn()?;
        insert_task_with_chunks(&conn, &task, &req.download_url, &model_name)?;

        let control_flag = Arc::new(AtomicU8::new(FLAG_RUNNING));
        self.active_flags
            .write()
            .await
            .insert(task_id, control_flag.clone());

        Ok(PreparedDownload {
            task,
            source_url: req.download_url,
            model_name,
            hf_token,
            enforce_hf_whitelist,
            control_flag,
        })
    }

    /// Executes 4 parallel HTTP-Range workers, streams SHA-256 verification in `spawn_blocking`,
    /// and atomically renames `.part` -> `.gguf` strictly upon 100% checksum match.
    pub async fn run_prepared_task(
        &self,
        db: Arc<DatabaseManager>,
        prepared: PreparedDownload,
        on_progress: ProgressCallback,
        on_hash_progress: HashProgressCallback,
    ) -> Result<DownloadTaskState, String> {
        let task_id = prepared.task.task_id.clone();
        let control_flag = prepared.control_flag.clone();
        let result = self
            .run_workers_and_finalize(db.clone(), prepared, on_progress.clone(), on_hash_progress)
            .await;
        {
            let mut flags = self.active_flags.write().await;
            if flags
                .get(&task_id)
                .is_some_and(|existing| Arc::ptr_eq(existing, &control_flag))
            {
                flags.remove(&task_id);
            }
        }

        match result {
            Ok(final_state) => Ok(final_state),
            Err(err_msg) => {
                if let Ok(conn) = db.get_global_conn() {
                    let _ = update_task_status(
                        &conn,
                        &task_id,
                        DownloadStatus::Failed,
                        None,
                        None,
                        Some(&err_msg),
                    );
                    if let Ok(Some(record)) = load_task_record(&conn, &task_id) {
                        (on_progress)(record.task);
                    }
                }
                Err(err_msg)
            }
        }
    }

    async fn run_workers_and_finalize(
        &self,
        db: Arc<DatabaseManager>,
        prepared: PreparedDownload,
        on_progress: ProgressCallback,
        on_hash_progress: HashProgressCallback,
    ) -> Result<DownloadTaskState, String> {
        let client = build_http_client(prepared.enforce_hf_whitelist)?;
        let initial_downloaded: u64 = prepared
            .task
            .chunks
            .iter()
            .map(|c| c.downloaded_bytes)
            .sum();
        let ctx = Arc::new(ChunkWorkerCtx {
            client,
            db: db.clone(),
            task_id: prepared.task.task_id.clone(),
            source_url: prepared.source_url.clone(),
            hf_token: prepared.hf_token.clone(),
            part_path: part_path_for(Path::new(&prepared.task.target_path)),
            total_bytes: prepared.task.total_bytes,
            total_chunks: prepared.task.chunks.len(),
            flag: prepared.control_flag.clone(),
            total_downloaded: Arc::new(AtomicU64::new(initial_downloaded)),
            session_downloaded: Arc::new(AtomicU64::new(0)),
            last_emit_ms: Arc::new(AtomicU64::new(0)),
            started_at: Instant::now(),
            on_progress: on_progress.clone(),
        });

        let mut handles = Vec::with_capacity(prepared.task.chunks.len());
        for chunk in prepared.task.chunks.clone() {
            let worker_ctx = ctx.clone();
            handles.push(tokio::spawn(async move {
                run_chunk_worker(worker_ctx, chunk).await
            }));
        }

        let (paused, cancelled) = await_chunk_workers(handles, &ctx.flag).await?;

        if cancelled {
            return self.finalize_non_completed(
                &db,
                &prepared.task.task_id,
                DownloadStatus::Cancelled,
                &on_progress,
            );
        }
        if paused {
            return self.finalize_non_completed(
                &db,
                &prepared.task.task_id,
                DownloadStatus::Paused,
                &on_progress,
            );
        }

        self.verify_and_commit_download(&db, &prepared, &on_progress, on_hash_progress)
            .await
    }

    fn finalize_non_completed(
        &self,
        db: &DatabaseManager,
        task_id: &str,
        status: DownloadStatus,
        on_progress: &ProgressCallback,
    ) -> Result<DownloadTaskState, String> {
        let conn = db.get_global_conn()?;
        let chunks = load_chunks_for_task(&conn, task_id)?;
        let downloaded: u64 = chunks.iter().map(|c| c.downloaded_bytes).sum();
        update_task_status(&conn, task_id, status, Some(downloaded), None, None)?;
        let record = load_task_record(&conn, task_id)?
            .ok_or_else(|| format!("Задача загрузки '{task_id}' не найдена"))?;
        (on_progress)(record.task.clone());
        Ok(record.task)
    }

    async fn verify_and_commit_download(
        &self,
        db: &DatabaseManager,
        prepared: &PreparedDownload,
        on_progress: &ProgressCallback,
        on_hash_progress: HashProgressCallback,
    ) -> Result<DownloadTaskState, String> {
        let task_id = &prepared.task.task_id;
        {
            let conn = db.get_global_conn()?;
            update_task_status(
                &conn,
                task_id,
                DownloadStatus::VerifyingHash,
                Some(prepared.task.total_bytes),
                None,
                None,
            )?;
            if let Ok(Some(rec)) = load_task_record(&conn, task_id) {
                (on_progress)(rec.task);
            }
        }

        let target_path = PathBuf::from(&prepared.task.target_path);
        let part_path = part_path_for(&target_path);
        let part_for_hash = part_path.clone();
        let tid_for_hash = task_id.clone();

        let actual_sha256 = tokio::task::spawn_blocking(move || {
            compute_file_sha256_streaming(&part_for_hash, &tid_for_hash, move |p| {
                (on_hash_progress)(p);
            })
        })
        .await
        .map_err(|e| format!("Ошибка потока SHA-256 верификации: {e}"))??;

        if !verify_sha256_matches(&prepared.task.expected_sha256, &actual_sha256) {
            return self.mark_checksum_mismatch(db, prepared, &actual_sha256, on_progress);
        }
        self.commit_verified_download(
            db,
            prepared,
            &part_path,
            &target_path,
            &actual_sha256,
            on_progress,
        )
        .await
    }

    fn mark_checksum_mismatch(
        &self,
        db: &DatabaseManager,
        prepared: &PreparedDownload,
        actual_sha256: &str,
        on_progress: &ProgressCallback,
    ) -> Result<DownloadTaskState, String> {
        let task_id = &prepared.task.task_id;
        let err_msg = format!(
            "CHECKSUM_MISMATCH: ожидался SHA-256 '{}', вычислен '{}'",
            prepared.task.expected_sha256, actual_sha256
        );
        let conn = db.get_global_conn()?;
        update_task_status(
            &conn,
            task_id,
            DownloadStatus::Failed,
            Some(prepared.task.total_bytes),
            Some(actual_sha256),
            Some(&err_msg),
        )?;
        let record = load_task_record(&conn, task_id)?
            .ok_or_else(|| format!("Задача загрузки '{task_id}' не найдена"))?;
        (on_progress)(record.task.clone());
        Ok(record.task)
    }

    async fn commit_verified_download(
        &self,
        db: &DatabaseManager,
        prepared: &PreparedDownload,
        part_path: &Path,
        target_path: &Path,
        actual_sha256: &str,
        on_progress: &ProgressCallback,
    ) -> Result<DownloadTaskState, String> {
        let task_id = &prepared.task.task_id;
        let part_for_move = part_path.to_path_buf();
        let target_for_move = target_path.to_path_buf();
        tokio::task::spawn_blocking(move || atomic_move_file(&part_for_move, &target_for_move))
            .await
            .map_err(|e| format!("Ошибка потока атомарного переименования: {e}"))??;

        let conn = db.get_global_conn()?;
        upsert_verified_model_registry(
            &conn,
            &prepared.task.model_id,
            &prepared.model_name,
            &prepared.task.target_path,
            prepared.task.total_bytes,
            actual_sha256,
        )?;
        update_task_status(
            &conn,
            task_id,
            DownloadStatus::Completed,
            Some(prepared.task.total_bytes),
            Some(actual_sha256),
            None,
        )?;
        let record = load_task_record(&conn, task_id)?
            .ok_or_else(|| format!("Задача загрузки '{task_id}' не найдена"))?;
        (on_progress)(record.task.clone());
        Ok(record.task)
    }

    /// Convenience helper for end-to-end execution of a validated URL (used in integration tests).
    pub async fn execute_download_for_url(
        &self,
        db: Arc<DatabaseManager>,
        req: DownloadStartRequest,
        hf_token: Option<String>,
        enforce_hf_whitelist: bool,
        on_progress: ProgressCallback,
        on_hash_progress: HashProgressCallback,
    ) -> Result<DownloadTaskState, String> {
        let prepared = self
            .prepare_download_for_url(&db, req, hf_token, enforce_hf_whitelist)
            .await?;
        self.run_prepared_task(db, prepared, on_progress, on_hash_progress)
            .await
    }

    /// Pauses an active download task and persists `Paused` status to SQLite.
    pub async fn pause_download(
        &self,
        db: &DatabaseManager,
        task_id: &str,
    ) -> Result<DownloadTaskState, String> {
        if let Some(flag) = self.active_flags.read().await.get(task_id) {
            flag.store(FLAG_PAUSED, Ordering::SeqCst);
        }
        let conn = db.get_global_conn()?;
        update_task_status(&conn, task_id, DownloadStatus::Paused, None, None, None)?;
        load_task_record(&conn, task_id)?
            .map(|r| r.task)
            .ok_or_else(|| format!("Задача загрузки '{task_id}' не найдена"))
    }

    /// Production resume entry point: re-checks `ModelHubHf` consent and prepares unfinished chunks.
    pub async fn prepare_resume(
        &self,
        db: &DatabaseManager,
        shield: &AirGappedNetworkShield,
        task_id: &str,
    ) -> Result<PreparedDownload, String> {
        let source_url = {
            let conn = db.get_global_conn()?;
            load_task_record(&conn, task_id)?
                .map(|r| r.source_url)
                .ok_or_else(|| format!("Задача загрузки '{task_id}' не найдена"))?
        };
        let hf_token = self.validate_hf_access(db, shield, &source_url).await?;
        self.prepare_resume_for_url(db, task_id, hf_token, true)
            .await
    }

    /// Internal resume helper used by production code and local HTTP integration tests.
    pub async fn prepare_resume_for_url(
        &self,
        db: &DatabaseManager,
        task_id: &str,
        hf_token: Option<String>,
        enforce_hf_whitelist: bool,
    ) -> Result<PreparedDownload, String> {
        let mut record = {
            let conn = db.get_global_conn()?;
            load_task_record(&conn, task_id)?
                .ok_or_else(|| format!("Задача загрузки '{task_id}' не найдена"))?
        };
        let part_path = part_path_for(Path::new(&record.task.target_path));
        if !part_path.is_file() {
            return Err(format!(
                "Временный файл '{}' отсутствует — возобновление невозможно",
                part_path.display()
            ));
        }

        let control_flag = {
            let mut flags = self.active_flags.write().await;
            if flags.contains_key(task_id) {
                return Err(
                    "Задача загрузки уже выполняется — дождитесь завершения текущей операции"
                        .to_string(),
                );
            }
            let flag = Arc::new(AtomicU8::new(FLAG_RUNNING));
            flags.insert(task_id.to_string(), flag.clone());
            flag
        };

        record.task.status = DownloadStatus::Downloading;
        let downloaded: u64 = record.task.chunks.iter().map(|c| c.downloaded_bytes).sum();
        record.task.downloaded_bytes = downloaded;
        let db_update = (|| {
            let conn = db.get_global_conn()?;
            update_task_status(
                &conn,
                task_id,
                DownloadStatus::Downloading,
                Some(downloaded),
                None,
                None,
            )
        })();
        if let Err(err) = db_update {
            let mut flags = self.active_flags.write().await;
            if flags
                .get(task_id)
                .is_some_and(|existing| Arc::ptr_eq(existing, &control_flag))
            {
                flags.remove(task_id);
            }
            return Err(err);
        }

        Ok(PreparedDownload {
            task: record.task,
            source_url: record.source_url,
            model_name: record.model_name,
            hf_token,
            enforce_hf_whitelist,
            control_flag,
        })
    }

    /// Cancels a download task, updates SQLite to `Cancelled`, and optionally deletes `.part`.
    pub async fn cancel_download(
        &self,
        db: &DatabaseManager,
        task_id: &str,
        delete_part_file: bool,
    ) -> Result<(), String> {
        if let Some(flag) = self.active_flags.read().await.get(task_id) {
            flag.store(FLAG_CANCELLED, Ordering::SeqCst);
        }
        let target_path = {
            let conn = db.get_global_conn()?;
            let record = load_task_record(&conn, task_id)?
                .ok_or_else(|| format!("Задача загрузки '{task_id}' не найдена"))?;
            update_task_status(&conn, task_id, DownloadStatus::Cancelled, None, None, None)?;
            record.task.target_path
        };

        if delete_part_file {
            let part_path = part_path_for(Path::new(&target_path));
            remove_part_file_with_retry(&part_path).await?;
        }
        Ok(())
    }

    /// Lists all tasks from SQLite, automatically transitioning interrupted tasks to `Paused`.
    pub async fn list_tasks(&self, db: &DatabaseManager) -> Result<Vec<DownloadTaskState>, String> {
        let active_ids: HashSet<String> = self.active_flags.read().await.keys().cloned().collect();
        let conn = db.get_global_conn()?;
        recover_interrupted_tasks(&conn, &active_ids)?;
        list_all_tasks(&conn)
    }
}
