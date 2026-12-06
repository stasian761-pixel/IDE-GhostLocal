use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::Read;
use std::path::{Component, Path};
use std::time::Instant;

/// Streaming read buffer size (1 MiB) to keep RAM usage minimal while maximizing throughput.
pub const HASH_BUFFER_SIZE: usize = 1024 * 1024;
const PROGRESS_EMIT_INTERVAL_MS: u128 = 100;

/// Live progress event payload emitted while hashing a downloaded GGUF file.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HashProgressPayload {
    pub task_id: String,
    pub bytes_hashed: u64,
    pub total_bytes: u64,
    pub speed_mb_s: f32,
    pub percent: f32,
}

/// Result DTO returned by standalone SHA-256 verification IPC command.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sha256VerifyResult {
    pub matched: bool,
    pub actual_sha256: String,
    pub expected_sha256: String,
}

/// Path Traversal Guard: rejects empty paths and any `..` parent directory segments.
pub fn validate_path_no_traversal(path: &Path) -> Result<(), String> {
    if path.as_os_str().is_empty() {
        return Err("Путь к файлу не может быть пустым".to_string());
    }
    for component in path.components() {
        if matches!(component, Component::ParentDir) {
            return Err(format!(
                "PATH_TRAVERSAL_BLOCKED: путь '{}' содержит запрещённый сегмент '..'",
                path.display()
            ));
        }
    }
    Ok(())
}

/// Normalizes and compares two SHA-256 hex strings (must be valid 64-char hex).
pub fn verify_sha256_matches(expected: &str, actual: &str) -> bool {
    let exp = expected.trim().to_ascii_lowercase();
    let act = actual.trim().to_ascii_lowercase();
    if exp.len() != 64 || act.len() != 64 {
        return false;
    }
    if !exp.bytes().all(|b| b.is_ascii_hexdigit()) || !act.bytes().all(|b| b.is_ascii_hexdigit()) {
        return false;
    }
    exp == act
}

fn build_hash_progress(
    task_id: &str,
    bytes_hashed: u64,
    total_bytes: u64,
    elapsed_secs: f64,
) -> HashProgressPayload {
    let speed_mb_s = if elapsed_secs > 0.000_1 {
        ((bytes_hashed as f64) / (1024.0 * 1024.0) / elapsed_secs) as f32
    } else {
        0.0
    };
    let percent = if total_bytes == 0 {
        100.0
    } else {
        ((bytes_hashed as f64 / total_bytes as f64) * 100.0).min(100.0) as f32
    };
    HashProgressPayload {
        task_id: task_id.to_string(),
        bytes_hashed,
        total_bytes,
        speed_mb_s,
        percent,
    }
}

/// Streams a file from disk in 1 MiB chunks and computes its lowercase SHA-256 hex digest
/// without loading the file into RAM.
pub fn compute_file_sha256_streaming<F>(
    file_path: &Path,
    task_id: &str,
    mut on_progress: F,
) -> Result<String, String>
where
    F: FnMut(HashProgressPayload),
{
    validate_path_no_traversal(file_path)?;
    if !file_path.is_file() {
        return Err(format!(
            "Файл для проверки SHA-256 не найден: '{}'",
            file_path.display()
        ));
    }

    let mut file = File::open(file_path)
        .map_err(|e| format!("Не удалось открыть файл '{}': {e}", file_path.display()))?;
    let total_bytes = file
        .metadata()
        .map_err(|e| format!("Не удалось прочитать метаданные файла: {e}"))?
        .len();

    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; HASH_BUFFER_SIZE];
    let mut bytes_hashed: u64 = 0;
    let started_at = Instant::now();
    let mut last_emit = Instant::now();

    loop {
        let read_count = file
            .read(&mut buffer)
            .map_err(|e| format!("Ошибка чтения файла при расчёте SHA-256: {e}"))?;
        if read_count == 0 {
            break;
        }
        hasher.update(&buffer[..read_count]);
        bytes_hashed = bytes_hashed.saturating_add(read_count as u64);

        if last_emit.elapsed().as_millis() >= PROGRESS_EMIT_INTERVAL_MS {
            let payload = build_hash_progress(
                task_id,
                bytes_hashed,
                total_bytes,
                started_at.elapsed().as_secs_f64(),
            );
            on_progress(payload);
            last_emit = Instant::now();
        }
    }

    on_progress(build_hash_progress(
        task_id,
        bytes_hashed,
        total_bytes,
        started_at.elapsed().as_secs_f64(),
    ));

    Ok(hex::encode(hasher.finalize()))
}
