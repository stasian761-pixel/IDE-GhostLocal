use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

use crate::model_hub::downloader::{
    DownloadManager, DownloadStartRequest, DownloadTaskState, HashProgressCallback,
    ProgressCallback,
};
use crate::model_hub::downloader_repo::load_task_record;
use crate::model_hub::sha256_verifier::{
    compute_file_sha256_streaming, verify_sha256_matches, Sha256VerifyResult,
};
use crate::security::AirGappedNetworkShield;
use crate::storage::DatabaseManager;

fn make_event_callbacks(app: AppHandle) -> (ProgressCallback, HashProgressCallback) {
    let app_progress = app.clone();
    let on_progress: ProgressCallback = Arc::new(move |task_state| {
        let _ = app_progress.emit("download:progress", &task_state);
    });
    let on_hash_progress: HashProgressCallback = Arc::new(move |hash_payload| {
        let _ = app.emit("download:hash-progress", &hash_payload);
    });
    (on_progress, on_hash_progress)
}

#[tauri::command]
pub async fn cmd_download_get_tasks(
    db: State<'_, Arc<DatabaseManager>>,
    download_manager: State<'_, Arc<DownloadManager>>,
) -> Result<Vec<DownloadTaskState>, String> {
    download_manager.list_tasks(&db).await
}

#[tauri::command]
pub async fn cmd_download_start(
    app: AppHandle,
    db: State<'_, Arc<DatabaseManager>>,
    shield: State<'_, Arc<AirGappedNetworkShield>>,
    download_manager: State<'_, Arc<DownloadManager>>,
    request: DownloadStartRequest,
) -> Result<DownloadTaskState, String> {
    let prepared = download_manager
        .prepare_download(&db, &shield, request)
        .await?;
    let initial_state = prepared.task.clone();
    let _ = app.emit("download:progress", &initial_state);

    let (on_progress, on_hash_progress) = make_event_callbacks(app);
    let mgr = download_manager.inner().clone();
    let db_arc = db.inner().clone();
    tokio::spawn(async move {
        let _ = mgr
            .run_prepared_task(db_arc, prepared, on_progress, on_hash_progress)
            .await;
    });

    Ok(initial_state)
}

#[tauri::command]
pub async fn cmd_download_pause(
    app: AppHandle,
    db: State<'_, Arc<DatabaseManager>>,
    download_manager: State<'_, Arc<DownloadManager>>,
    task_id: String,
) -> Result<DownloadTaskState, String> {
    let state = download_manager.pause_download(&db, &task_id).await?;
    let _ = app.emit("download:progress", &state);
    Ok(state)
}

#[tauri::command]
pub async fn cmd_download_resume(
    app: AppHandle,
    db: State<'_, Arc<DatabaseManager>>,
    shield: State<'_, Arc<AirGappedNetworkShield>>,
    download_manager: State<'_, Arc<DownloadManager>>,
    task_id: String,
) -> Result<DownloadTaskState, String> {
    let prepared = download_manager
        .prepare_resume(&db, &shield, &task_id)
        .await?;
    let resumed_state = prepared.task.clone();
    let _ = app.emit("download:progress", &resumed_state);

    let (on_progress, on_hash_progress) = make_event_callbacks(app);
    let mgr = download_manager.inner().clone();
    let db_arc = db.inner().clone();
    tokio::spawn(async move {
        let _ = mgr
            .run_prepared_task(db_arc, prepared, on_progress, on_hash_progress)
            .await;
    });

    Ok(resumed_state)
}

#[tauri::command]
pub async fn cmd_download_cancel(
    app: AppHandle,
    db: State<'_, Arc<DatabaseManager>>,
    download_manager: State<'_, Arc<DownloadManager>>,
    task_id: String,
    delete_part_file: bool,
) -> Result<(), String> {
    download_manager
        .cancel_download(&db, &task_id, delete_part_file)
        .await?;
    if let Ok(conn) = db.get_global_conn() {
        if let Ok(Some(record)) = load_task_record(&conn, &task_id) {
            let _ = app.emit("download:progress", &record.task);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn cmd_download_verify_sha256(
    app: AppHandle,
    file_path: String,
    expected_sha256: String,
    task_id: Option<String>,
) -> Result<Sha256VerifyResult, String> {
    let path = PathBuf::from(file_path);
    let effective_task_id = task_id.unwrap_or_else(|| "standalone-verify".to_string());
    let actual_sha256 = tokio::task::spawn_blocking(move || {
        compute_file_sha256_streaming(&path, &effective_task_id, move |payload| {
            let _ = app.emit("download:hash-progress", &payload);
        })
    })
    .await
    .map_err(|e| format!("Ошибка потока SHA-256 верификации: {e}"))??;

    let normalized_expected = expected_sha256.trim().to_ascii_lowercase();
    let matched = verify_sha256_matches(&normalized_expected, &actual_sha256);
    Ok(Sha256VerifyResult {
        matched,
        actual_sha256,
        expected_sha256: normalized_expected,
    })
}

#[tauri::command]
pub async fn cmd_download_clear_history(
    db: State<'_, Arc<DatabaseManager>>,
) -> Result<u64, String> {
    let mut conn = db.get_global_conn()?;
    let tx = conn
        .transaction()
        .map_err(|e| format!("Ошибка транзакции очистки очереди загрузок: {e}"))?;
    tx.execute(
        "DELETE FROM download_chunks WHERE task_id IN (
            SELECT id FROM download_tasks WHERE status IN ('completed', 'done', 'cancelled', 'failed')
        )",
        [],
    )
    .map_err(|e| format!("Не удалось очистить чанки завершённых загрузок: {e}"))?;
    let deleted = tx
        .execute(
            "DELETE FROM download_tasks WHERE status IN ('completed', 'done', 'cancelled', 'failed')",
            [],
        )
        .map_err(|e| format!("Не удалось очистить очередь загрузок: {e}"))?;
    tx.commit()
        .map_err(|e| format!("Ошибка коммита очистки очереди загрузок: {e}"))?;
    Ok(deleted as u64)
}
