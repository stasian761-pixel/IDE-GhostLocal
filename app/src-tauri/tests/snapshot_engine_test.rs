use std::fs;
use tempfile::tempdir;

use localghost_core::commands::snapshot_rollback::{
    create_checkpoint_impl, get_checkpoint_details_impl, list_checkpoints_impl,
    CreateCheckpointPayload,
};
use localghost_core::storage::db_manager::DatabaseManager;
use localghost_core::storage::zstd_engine::ZstdCompressionEngine;

#[test]
fn test_zstd_level_3_roundtrip_compression() {
    let source_data = b"LocalGhost IDE Atomic Checkpoint Engine Zstandard Level 3 Compression SLA Test Data. ".repeat(100);
    let compressed = ZstdCompressionEngine::compress(&source_data)
        .expect("Zstd compression should succeed");
    assert!(!compressed.is_empty());
    assert!(compressed.len() < source_data.len());

    let decompressed = ZstdCompressionEngine::decompress(&compressed)
        .expect("Zstd decompression should succeed");
    assert_eq!(decompressed, source_data);
}

#[test]
fn test_create_checkpoint_and_sqlite_persistence() {
    let app_dir = tempdir().expect("Failed to create app temp dir");
    let proj_dir = tempdir().expect("Failed to create project temp dir");

    let db = DatabaseManager::init(app_dir.path().to_path_buf())
        .expect("DatabaseManager init failed");
    db.attach_project(proj_dir.path())
        .expect("attach_project failed");

    // Create test files in project
    let file1 = proj_dir.path().join("src").join("main.rs");
    let file2 = proj_dir.path().join("README.md");
    fs::create_dir_all(file1.parent().unwrap()).unwrap();
    fs::write(&file1, "fn main() { println!(\"Hello LocalGhost!\"); }").unwrap();
    fs::write(&file2, "# Test Project for Checkpoints").unwrap();

    let payload = CreateCheckpointPayload {
        message: "Начальный снимок проекта".to_string(),
        trigger_type: "manual".to_string(),
        files: vec![
            "src/main.rs".to_string(),
            "README.md".to_string(),
        ],
    };

    let checkpoint = create_checkpoint_impl(&db, payload)
        .expect("create_checkpoint_impl should succeed");

    assert_eq!(checkpoint.total_files, 2);
    assert!(checkpoint.compressed_size_bytes > 0);
    assert_eq!(checkpoint.trigger_type, "manual");
    assert_eq!(checkpoint.message, "Начальный снимок проекта");

    // Verify listing
    let list = list_checkpoints_impl(&db, Some(10)).expect("list_checkpoints_impl failed");
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].id, checkpoint.id);

    // Verify details
    let details = get_checkpoint_details_impl(&db, &checkpoint.id)
        .expect("get_checkpoint_details_impl failed");
    assert_eq!(details.id, checkpoint.id);
    assert_eq!(details.files.len(), 2);

    let paths: Vec<&str> = details.files.iter().map(|f| f.file_path.as_str()).collect();
    assert!(paths.contains(&"src/main.rs"));
    assert!(paths.contains(&"README.md"));
}

#[test]
fn test_large_file_filter_above_50mb() {
    let app_dir = tempdir().expect("Failed to create app temp dir");
    let proj_dir = tempdir().expect("Failed to create project temp dir");

    let db = DatabaseManager::init(app_dir.path().to_path_buf())
        .expect("DatabaseManager init failed");
    db.attach_project(proj_dir.path())
        .expect("attach_project failed");

    // Create a file marked > 50MB by setting sparse file or length
    let large_file_path = proj_dir.path().join("dataset.bin");
    let file = fs::File::create(&large_file_path).unwrap();
    // 51 MB
    file.set_len(51 * 1024 * 1024).unwrap();

    let payload = CreateCheckpointPayload {
        message: "Снимок с большим файлом".to_string(),
        trigger_type: "ai_step".to_string(),
        files: vec!["dataset.bin".to_string()],
    };

    let checkpoint = create_checkpoint_impl(&db, payload)
        .expect("Snapshot should succeed for large file");

    assert_eq!(checkpoint.total_files, 1);
    assert_eq!(checkpoint.compressed_size_bytes, 0);

    let details = get_checkpoint_details_impl(&db, &checkpoint.id).unwrap();
    assert_eq!(details.files.len(), 1);
    assert_eq!(details.files[0].compressed_size_bytes, 0);
    assert_eq!(details.files[0].original_size_bytes, 51 * 1024 * 1024);
    assert!(!details.files[0].file_hash_sha256.is_empty());
}
