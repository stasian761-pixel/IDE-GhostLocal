use rusqlite::Connection;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use crate::model_hub::downloader::{
    compute_chunk_ranges, noop_hash_progress_callback, noop_progress_callback,
    preallocate_part_file, sanitize_file_name, should_attach_hf_token, DownloadManager,
    DownloadStartRequest, DownloadStatus, MAX_MODEL_FILE_BYTES,
};
use crate::model_hub::sha256_verifier::{
    compute_file_sha256_streaming, verify_sha256_matches, HashProgressPayload,
};
use crate::security::AirGappedNetworkShield;
use crate::storage::migrations::apply_global_migrations;
use crate::storage::DatabaseManager;

async fn spawn_range_test_server(
    payload: Arc<Vec<u8>>,
    throttle_ms: u64,
) -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind local test HTTP server");
    let addr = listener.local_addr().expect("read local_addr");
    let recorded_ranges = Arc::new(Mutex::new(Vec::<String>::new()));
    let ranges_clone = recorded_ranges.clone();

    tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            let data = payload.clone();
            let ranges = ranges_clone.clone();
            tokio::spawn(async move {
                let mut req_buf = vec![0u8; 4096];
                let Ok(n) = socket.read(&mut req_buf).await else {
                    return;
                };
                if n == 0 {
                    return;
                }
                let req_text = String::from_utf8_lossy(&req_buf[..n]);
                let first_line = req_text.lines().next().unwrap_or("");

                if first_line.starts_with("HEAD ") {
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n",
                        data.len()
                    );
                    let _ = socket.write_all(resp.as_bytes()).await;
                    return;
                }

                let range_line = req_text
                    .lines()
                    .find(|l| l.to_ascii_lowercase().starts_with("range:"))
                    .unwrap_or("");
                if let Some(spec) = range_line.split_once("bytes=").map(|(_, v)| v.trim()) {
                    ranges.lock().expect("lock ranges").push(spec.to_string());
                    let mut parts = spec.split('-');
                    let start: usize = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
                    let end: usize = parts
                        .next()
                        .and_then(|s| s.parse().ok())
                        .unwrap_or(data.len().saturating_sub(1))
                        .min(data.len().saturating_sub(1));
                    let slice = &data[start..=end];
                    let header = format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {start}-{end}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        data.len(),
                        slice.len()
                    );
                    if socket.write_all(header.as_bytes()).await.is_err() {
                        return;
                    }
                    let piece_size = 8192;
                    for piece in slice.chunks(piece_size) {
                        if socket.write_all(piece).await.is_err() {
                            return;
                        }
                        if throttle_ms > 0 {
                            tokio::time::sleep(Duration::from_millis(throttle_ms)).await;
                        }
                    }
                }
            });
        }
    });

    (format!("http://{addr}/test-model.gguf"), recorded_ranges)
}

#[test]
fn test_migration_v3_preserves_rows_and_is_idempotent() {
    let mut conn = Connection::open_in_memory().expect("open in-memory db");
    conn.execute_batch(
        "
        CREATE TABLE schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE download_tasks (
            id TEXT PRIMARY KEY,
            model_name TEXT NOT NULL,
            source_url TEXT NOT NULL,
            destination_path TEXT NOT NULL,
            total_bytes INTEGER NOT NULL,
            downloaded_bytes INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'done', 'failed')),
            sha256_expected TEXT,
            sha256_actual TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE download_chunks (
            id TEXT PRIMARY KEY,
            task_id TEXT NOT NULL,
            chunk_index INTEGER NOT NULL,
            start_byte INTEGER NOT NULL,
            end_byte INTEGER NOT NULL,
            is_completed INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO schema_migrations (version) VALUES (1);
        INSERT INTO download_tasks (id, model_name, source_url, destination_path, total_bytes, downloaded_bytes, status)
        VALUES ('legacy-task-1', 'Qwen Legacy', 'https://huggingface.co/test.gguf', 'C:/models/test.gguf', 1024, 1024, 'done');
        ",
    )
    .expect("seed v1 schema");

    apply_global_migrations(&mut conn).expect("first migration to v3");
    apply_global_migrations(&mut conn).expect("idempotent re-run of migration v3");

    let legacy_status: String = conn
        .query_row(
            "SELECT status FROM download_tasks WHERE id = 'legacy-task-1'",
            [],
            |r| r.get(0),
        )
        .expect("legacy row preserved");
    assert_eq!(legacy_status, "done");

    conn.execute(
        "INSERT INTO download_tasks (
            id, model_name, source_url, destination_path, total_bytes, downloaded_bytes,
            status, model_id, file_name, error_message
        ) VALUES ('v3-task', 'Qwen 2.5', 'https://huggingface.co/qwen.gguf', 'C:/models/qwen.gguf', 2048, 512, 'verifying_hash', 'qwen-7b', 'qwen.gguf', NULL)",
        [],
    )
    .expect("v3 extended status and columns must work");

    conn.execute(
        "INSERT INTO download_chunks (id, task_id, chunk_index, start_byte, end_byte, downloaded_bytes, is_completed)
         VALUES ('chunk-1', 'v3-task', 0, 0, 511, 256, 0)",
        [],
    )
    .expect("download_chunks.downloaded_bytes must exist");

    let has_v3: i64 = conn
        .query_row(
            "SELECT COUNT(1) FROM schema_migrations WHERE version = 3",
            [],
            |r| r.get(0),
        )
        .expect("query schema_migrations v3");
    assert_eq!(has_v3, 1);
}

#[test]
fn test_sparse_part_file_preallocation_and_size_limit() {
    let temp = tempfile::tempdir().expect("tempdir");
    let part_path = temp.path().join("nested").join("weights.gguf.part");
    let size = 8 * 1024 * 1024_u64;

    let started = Instant::now();
    preallocate_part_file(&part_path, size).expect("preallocate 8 MiB part file");
    let elapsed_ms = started.elapsed().as_millis();

    let meta = std::fs::metadata(&part_path).expect("read part metadata");
    assert_eq!(meta.len(), size);
    assert!(
        elapsed_ms < 2000,
        "Preallocation took unexpectedly long: {elapsed_ms}ms"
    );

    assert!(preallocate_part_file(&part_path, 0).is_err());
    assert!(preallocate_part_file(&part_path, MAX_MODEL_FILE_BYTES + 1).is_err());
    assert!(preallocate_part_file(&PathBuf::from("../escape.gguf.part"), 1024).is_err());
}

#[test]
fn test_compute_chunk_ranges_four_chunks_and_small_file() {
    let chunks = compute_chunk_ranges(1001, 4);
    assert_eq!(chunks.len(), 4);
    assert_eq!(chunks[0].start_byte, 0);
    assert_eq!(chunks[0].end_byte, 249);
    assert_eq!(chunks[1].start_byte, 250);
    assert_eq!(chunks[1].end_byte, 499);
    assert_eq!(chunks[2].start_byte, 500);
    assert_eq!(chunks[2].end_byte, 749);
    assert_eq!(chunks[3].start_byte, 750);
    assert_eq!(chunks[3].end_byte, 1000);

    let tiny = compute_chunk_ranges(3, 4);
    assert_eq!(tiny.len(), 1);
    assert_eq!(tiny[0].start_byte, 0);
    assert_eq!(tiny[0].end_byte, 2);

    assert!(compute_chunk_ranges(0, 4).is_empty());
}

#[test]
fn test_streaming_sha256_verification_match_and_mismatch() {
    let temp = tempfile::tempdir().expect("tempdir");
    let file_path = temp.path().join("sample.gguf.part");
    let data: Vec<u8> = (0..(2 * 1024 * 1024 + 12345))
        .map(|i| (i % 251) as u8)
        .collect();
    std::fs::write(&file_path, &data).expect("write test sample");

    let expected = hex::encode(Sha256::digest(&data));
    let mut progress_events: Vec<HashProgressPayload> = Vec::new();
    let actual = compute_file_sha256_streaming(&file_path, "task-hash-1", |p| {
        progress_events.push(p);
    })
    .expect("streaming sha256");

    assert_eq!(actual.len(), 64);
    assert!(verify_sha256_matches(&expected, &actual));
    assert!(verify_sha256_matches(
        &format!("  {}  ", expected.to_ascii_uppercase()),
        &actual
    ));
    assert!(!verify_sha256_matches(&"0".repeat(64), &actual));
    assert!(!verify_sha256_matches("short-hash", &actual));
    assert!(!progress_events.is_empty());
    let last = progress_events.last().expect("final progress event");
    assert_eq!(last.bytes_hashed, data.len() as u64);
    assert!((last.percent - 100.0).abs() < 0.01);

    assert!(
        compute_file_sha256_streaming(&PathBuf::from("../traversal.gguf"), "bad", |_| {}).is_err()
    );
}

#[tokio::test]
async fn test_http_range_4chunk_download_pause_resume_and_sha256_rename() {
    let temp = tempfile::tempdir().expect("tempdir");
    let db = Arc::new(DatabaseManager::init(temp.path().to_path_buf()).expect("init db"));
    let payload: Arc<Vec<u8>> = Arc::new((0..256 * 1024).map(|i| (i % 253) as u8).collect());
    let expected_sha256 = hex::encode(Sha256::digest(&*payload));

    let (url, recorded_ranges) = spawn_range_test_server(payload.clone(), 5).await;
    let manager = Arc::new(DownloadManager::new());

    let req = DownloadStartRequest {
        model_id: "qwen-2.5-coder-7b-q4_k_m".to_string(),
        download_url: url,
        expected_sha256: expected_sha256.clone(),
        destination_folder: Some(temp.path().join("models").to_string_lossy().to_string()),
        file_name: Some("qwen-test.gguf".to_string()),
    };

    let prepared = manager
        .prepare_download_for_url(&db, req, None, false)
        .await
        .expect("prepare download");
    let task_id = prepared.task.task_id.clone();
    let target_path = PathBuf::from(&prepared.task.target_path);
    let part_path = PathBuf::from(format!("{}.part", prepared.task.target_path));

    let mgr_for_pause = manager.clone();
    let db_for_pause = db.clone();
    let tid_for_pause = task_id.clone();
    let pause_handle = tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(20)).await;
        let _ = mgr_for_pause
            .pause_download(&db_for_pause, &tid_for_pause)
            .await;
    });

    let paused_state = manager
        .run_prepared_task(
            db.clone(),
            prepared,
            noop_progress_callback(),
            noop_hash_progress_callback(),
        )
        .await
        .expect("run until pause");
    let _ = pause_handle.await;

    assert_eq!(paused_state.status, DownloadStatus::Paused);
    assert!(
        part_path.is_file(),
        ".part file must remain on disk after pause"
    );
    assert!(
        !target_path.exists(),
        ".gguf must NOT exist before completion"
    );

    let resumed_prepared = manager
        .prepare_resume_for_url(&db, &task_id, None, false)
        .await
        .expect("prepare resume");
    let hash_called = Arc::new(AtomicBool::new(false));
    let hash_flag = hash_called.clone();
    let final_state = manager
        .run_prepared_task(
            db.clone(),
            resumed_prepared,
            noop_progress_callback(),
            Arc::new(move |_| {
                hash_flag.store(true, Ordering::SeqCst);
            }),
        )
        .await
        .expect("complete resumed download");

    assert_eq!(final_state.status, DownloadStatus::Completed);
    assert_eq!(
        final_state.actual_sha256.as_deref(),
        Some(expected_sha256.as_str())
    );
    assert!(hash_called.load(Ordering::SeqCst));
    assert!(
        target_path.is_file(),
        ".gguf must exist after SHA-256 verification"
    );
    assert!(
        !part_path.exists(),
        ".part must be atomically renamed to .gguf"
    );

    let final_bytes = std::fs::read(&target_path).expect("read final gguf");
    assert_eq!(final_bytes, *payload);

    let ranges = recorded_ranges.lock().expect("lock ranges");
    assert!(
        ranges.len() >= 4,
        "Expected at least 4 HTTP-Range requests, got {}",
        ranges.len()
    );

    let conn = db.get_global_conn().expect("global conn");
    let registered_sha: String = conn
        .query_row(
            "SELECT sha256 FROM model_registry WHERE id = 'qwen-2.5-coder-7b-q4_k_m'",
            [],
            |r| r.get(0),
        )
        .expect("model registered in model_registry");
    assert_eq!(registered_sha, expected_sha256);
}

#[tokio::test]
async fn test_corrupted_download_blocks_rename_to_gguf() {
    let temp = tempfile::tempdir().expect("tempdir");
    let db = Arc::new(DatabaseManager::init(temp.path().to_path_buf()).expect("init db"));
    let payload = Arc::new(vec![0xABu8; 64 * 1024]);
    let (url, _) = spawn_range_test_server(payload, 0).await;

    let manager = DownloadManager::new();
    let req = DownloadStartRequest {
        model_id: "corrupt-model".to_string(),
        download_url: url,
        expected_sha256: "f".repeat(64),
        destination_folder: Some(temp.path().join("models").to_string_lossy().to_string()),
        file_name: Some("corrupt.gguf".to_string()),
    };

    let state = manager
        .execute_download_for_url(
            db,
            req,
            None,
            false,
            noop_progress_callback(),
            noop_hash_progress_callback(),
        )
        .await
        .expect("execute returns failed state on checksum mismatch");

    assert_eq!(state.status, DownloadStatus::Failed);
    assert!(state
        .error_message
        .as_deref()
        .unwrap_or("")
        .contains("CHECKSUM_MISMATCH"));
    assert!(
        !PathBuf::from(&state.target_path).exists(),
        "Corrupted file must NEVER be renamed to .gguf"
    );
    assert!(
        PathBuf::from(format!("{}.part", state.target_path)).is_file(),
        "Corrupted .part stays isolated"
    );
}

#[tokio::test]
async fn test_cancel_download_deletes_part_file() {
    let temp = tempfile::tempdir().expect("tempdir");
    let db = Arc::new(DatabaseManager::init(temp.path().to_path_buf()).expect("init db"));
    let payload = Arc::new(vec![0x42u8; 32 * 1024]);
    let (url, _) = spawn_range_test_server(payload, 0).await;

    let manager = DownloadManager::new();
    let req = DownloadStartRequest {
        model_id: "cancel-model".to_string(),
        download_url: url,
        expected_sha256: "0".repeat(64),
        destination_folder: Some(temp.path().join("models").to_string_lossy().to_string()),
        file_name: Some("cancel.gguf".to_string()),
    };

    let prepared = manager
        .prepare_download_for_url(&db, req, None, false)
        .await
        .expect("prepare download");
    let part_path = PathBuf::from(format!("{}.part", prepared.task.target_path));
    assert!(part_path.is_file());

    manager
        .cancel_download(&db, &prepared.task.task_id, true)
        .await
        .expect("cancel download");

    assert!(!part_path.exists(), ".part file must be deleted on cancel");
    let tasks = manager.list_tasks(&db).await.expect("list tasks");
    let cancelled = tasks
        .iter()
        .find(|t| t.task_id == prepared.task.task_id)
        .expect("task present in list");
    assert_eq!(cancelled.status, DownloadStatus::Cancelled);
}

#[tokio::test]
async fn test_start_download_blocked_without_hf_consent_or_non_hf_domain() {
    let temp = tempfile::tempdir().expect("tempdir");
    let db = Arc::new(DatabaseManager::init(temp.path().to_path_buf()).expect("init db"));
    let shield = Arc::new(AirGappedNetworkShield::new());
    let manager = DownloadManager::new();

    // 1. Non-HF domain must be blocked
    let non_hf_req = DownloadStartRequest {
        model_id: "evil-model".to_string(),
        download_url: "https://evil.example.com/weights.gguf".to_string(),
        expected_sha256: "a".repeat(64),
        destination_folder: None,
        file_name: None,
    };
    let err1 = manager
        .prepare_download(&db, &shield, non_hf_req)
        .await
        .expect_err("non-HF domain must be rejected");
    assert!(err1.contains("BLOCKED_BY_AIR_GAPPED_SHIELD"));

    // 2. HF domain without explicit ModelHubHf consent must be blocked
    let hf_req = DownloadStartRequest {
        model_id: "qwen-2.5-coder-7b-q4_k_m".to_string(),
        download_url: "https://huggingface.co/Qwen/test/resolve/main/model.gguf".to_string(),
        expected_sha256: "b".repeat(64),
        destination_folder: None,
        file_name: None,
    };
    let err2 = manager
        .prepare_download(&db, &shield, hf_req)
        .await
        .expect_err("HF download without consent must be rejected");
    assert!(err2.contains("BLOCKED_BY_AIR_GAPPED_SHIELD"));

    // 3. Interrupted downloading task in SQLite must recover to Paused on list_tasks
    {
        let conn = db.get_global_conn().expect("conn");
        conn.execute(
            "INSERT INTO download_tasks (id, model_name, source_url, destination_path, total_bytes, downloaded_bytes, status, model_id, file_name)
             VALUES ('crashed-task', 'Crashed', 'https://huggingface.co/m.gguf', 'C:/models/m.gguf', 4096, 1024, 'downloading', 'm1', 'm.gguf')",
            [],
        )
        .expect("insert interrupted task");
    }
    let tasks = manager.list_tasks(&db).await.expect("list tasks");
    let recovered = tasks
        .iter()
        .find(|t| t.task_id == "crashed-task")
        .expect("recovered task found");
    assert_eq!(recovered.status, DownloadStatus::Paused);
}

#[test]
fn test_should_attach_hf_token_blocks_r2_and_non_hf_hosts() {
    assert!(should_attach_hf_token(
        "https://huggingface.co/Qwen/model/resolve/main/model.gguf"
    ));
    assert!(should_attach_hf_token(
        "https://cdn-lfs.huggingface.co/repos/abc/model.gguf"
    ));
    assert!(!should_attach_hf_token(
        "https://bucket.r2.cloudflarestorage.com/presigned/model.gguf"
    ));
    assert!(!should_attach_hf_token(
        "http://huggingface.co/insecure/model.gguf"
    ));
    assert!(!should_attach_hf_token(
        "https://evil-huggingface.co/model.gguf"
    ));
    assert!(!should_attach_hf_token("http://127.0.0.1:8080/model.gguf"));
}

#[test]
fn test_sanitize_file_name_rejects_colon_and_ads() {
    assert!(sanitize_file_name("qwen-2.5-coder.gguf").is_ok());
    assert!(sanitize_file_name("C:evil.gguf").is_err());
    assert!(sanitize_file_name("model.gguf:Zone.Identifier").is_err());
    assert!(sanitize_file_name("a:b").is_err());
    assert!(sanitize_file_name("../escape.gguf").is_err());
    assert!(sanitize_file_name("dir/model.gguf").is_err());
}

#[tokio::test]
async fn test_concurrent_resume_rejected_while_task_active() {
    let temp = tempfile::tempdir().expect("tempdir");
    let db = Arc::new(DatabaseManager::init(temp.path().to_path_buf()).expect("init db"));
    let payload = Arc::new(vec![0x33u8; 32 * 1024]);
    let (url, _) = spawn_range_test_server(payload, 0).await;

    let manager = DownloadManager::new();
    let req = DownloadStartRequest {
        model_id: "active-guard-model".to_string(),
        download_url: url,
        expected_sha256: "0".repeat(64),
        destination_folder: Some(temp.path().join("models").to_string_lossy().to_string()),
        file_name: Some("active.gguf".to_string()),
    };

    let prepared = manager
        .prepare_download_for_url(&db, req, None, false)
        .await
        .expect("prepare download");
    let err = manager
        .prepare_resume_for_url(&db, &prepared.task.task_id, None, false)
        .await
        .expect_err("concurrent resume on active task must be rejected");
    assert!(err.contains("уже выполняется"));
}

#[tokio::test]
async fn test_worker_error_aborts_siblings_and_marks_task_failed() {
    let temp = tempfile::tempdir().expect("tempdir");
    let db = Arc::new(DatabaseManager::init(temp.path().to_path_buf()).expect("init db"));
    let total_size = 64 * 1024_usize;

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind fault test server");
    let addr = listener.local_addr().expect("local_addr");
    tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            tokio::spawn(async move {
                let mut req_buf = vec![0u8; 4096];
                let Ok(n) = socket.read(&mut req_buf).await else {
                    return;
                };
                if n == 0 {
                    return;
                }
                let req_text = String::from_utf8_lossy(&req_buf[..n]);
                let first_line = req_text.lines().next().unwrap_or("");
                if first_line.starts_with("HEAD ") {
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {total_size}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n"
                    );
                    let _ = socket.write_all(resp.as_bytes()).await;
                    return;
                }
                let range_line = req_text
                    .lines()
                    .find(|l| l.to_ascii_lowercase().starts_with("range:"))
                    .unwrap_or("");
                let spec = range_line
                    .split_once("bytes=")
                    .map(|(_, v)| v.trim())
                    .unwrap_or("0-0");
                let start: usize = spec
                    .split('-')
                    .next()
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(0);
                // Chunk 0 fails immediately with 500; sibling chunks stream slowly
                if start == 0 {
                    let _ = socket
                        .write_all(
                            b"HTTP/1.1 500 Internal Server Error\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        )
                        .await;
                    return;
                }
                let end: usize = spec
                    .split('-')
                    .nth(1)
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(total_size - 1);
                let len = end.saturating_sub(start) + 1;
                let header = format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {start}-{end}/{total_size}\r\nContent-Length: {len}\r\nConnection: close\r\n\r\n"
                );
                if socket.write_all(header.as_bytes()).await.is_err() {
                    return;
                }
                let chunk_buf = vec![0x77u8; 1024];
                let mut sent = 0;
                while sent < len {
                    let n = (len - sent).min(chunk_buf.len());
                    if socket.write_all(&chunk_buf[..n]).await.is_err() {
                        return;
                    }
                    sent += n;
                    tokio::time::sleep(Duration::from_millis(50)).await;
                }
            });
        }
    });

    let manager = DownloadManager::new();
    let req = DownloadStartRequest {
        model_id: "fault-model".to_string(),
        download_url: format!("http://{addr}/fault.gguf"),
        expected_sha256: "a".repeat(64),
        destination_folder: Some(temp.path().join("models").to_string_lossy().to_string()),
        file_name: Some("fault.gguf".to_string()),
    };

    let started = Instant::now();
    let res = manager
        .execute_download_for_url(
            db.clone(),
            req,
            None,
            false,
            noop_progress_callback(),
            noop_hash_progress_callback(),
        )
        .await;
    assert!(res.is_err(), "worker HTTP 500 must fail the download");
    assert!(
        started.elapsed() < Duration::from_secs(3),
        "sibling workers must be aborted promptly without zombie hang"
    );

    let tasks = manager.list_tasks(&db).await.expect("list tasks");
    let failed = tasks
        .iter()
        .find(|t| t.model_id == "fault-model")
        .expect("failed task persisted");
    assert_eq!(failed.status, DownloadStatus::Failed);
    assert!(failed
        .error_message
        .as_deref()
        .unwrap_or("")
        .contains("500"));
}

#[test]
fn test_hf_token_not_attached_to_hf_co_cdn_redirects() {
    assert!(should_attach_hf_token(
        "https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/resolve/main/model.gguf"
    ));
    assert!(should_attach_hf_token(
        "https://cdn-lfs.huggingface.co/repos/123/weights.gguf"
    ));
    assert!(!should_attach_hf_token(
        "https://cas-bridge.xethub.hf.co/xet-bridge-us/blob"
    ));
    assert!(!should_attach_hf_token(
        "https://cdn-lfs-us-1.hf.co/repos/123/weights.gguf"
    ));
    assert!(!should_attach_hf_token(
        "https://pub-abc123.r2.cloudflarestorage.com/hf-lfs/blob"
    ));
}
