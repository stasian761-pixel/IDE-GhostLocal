use localghost_core::storage::{DatabaseManager, ZstdCompressionEngine};
use std::fs;
use std::path::PathBuf;

fn create_temp_test_dir(prefix: &str) -> PathBuf {
    let mut dir = std::env::temp_dir();
    dir.push(format!(
        "localghost_test_{}_{}",
        prefix,
        uuid::Uuid::new_v4()
    ));
    fs::create_dir_all(&dir).expect("Failed to create temp test directory");
    dir
}

#[test]
fn test_global_database_initialization_and_pragma_wal() {
    let temp_dir = create_temp_test_dir("global_db");
    let manager =
        DatabaseManager::init(temp_dir.clone()).expect("DatabaseManager global init failed");

    let conn = manager
        .get_global_conn()
        .expect("Failed to get global connection");

    // 1. Verify PRAGMA settings
    let journal_mode: String = conn
        .query_row("PRAGMA journal_mode;", [], |r| r.get(0))
        .expect("Failed to read journal_mode");
    assert_eq!(
        journal_mode.to_lowercase(),
        "wal",
        "Must operate in WAL mode"
    );

    let foreign_keys: i32 = conn
        .query_row("PRAGMA foreign_keys;", [], |r| r.get(0))
        .expect("Failed to read foreign_keys");
    assert_eq!(foreign_keys, 1, "Foreign keys must be ON");

    let busy_timeout: i32 = conn
        .query_row("PRAGMA busy_timeout;", [], |r| r.get(0))
        .expect("Failed to read busy_timeout");
    assert_eq!(busy_timeout, 5000, "Busy timeout must be 5000ms");

    // 2. Verify all 18 Global Tables exist
    let expected_global_tables = [
        "users",
        "app_settings",
        "custom_keybindings",
        "project_templates",
        "kickstart_presets",
        "projects",
        "hardware_profiles",
        "model_registry",
        "model_lora_adapters",
        "download_tasks",
        "download_chunks",
        "installed_extensions",
        "extension_audit_logs",
        "ai_skills",
        "mcp_servers",
        "mcp_tools",
        "usage_events",
        "usage_daily_aggregates",
        "schema_migrations",
    ];

    for table in &expected_global_tables {
        let count: i32 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                [table],
                |r| r.get(0),
            )
            .unwrap_or(0);
        assert_eq!(
            count, 1,
            "Global table '{}' must exist in app_state.db",
            table
        );
    }

    let _ = fs::remove_dir_all(&temp_dir);
}

#[test]
fn test_project_database_attachment_and_cascade_foreign_keys() {
    let global_temp_dir = create_temp_test_dir("project_db_global");
    let project_temp_dir = create_temp_test_dir("project_dir");

    let manager =
        DatabaseManager::init(global_temp_dir.clone()).expect("DatabaseManager init failed");

    assert!(
        !manager.is_project_attached(),
        "Initially no project attached"
    );

    manager
        .attach_project(&project_temp_dir)
        .expect("Attaching project failed");

    assert!(
        manager.is_project_attached(),
        "Project must be marked attached"
    );

    let conn = manager
        .get_project_conn()
        .expect("Failed to get project connection");

    // 1. Verify all 19 Project Tables exist
    let expected_project_tables = [
        "workspace_settings",
        "workspace_ui_sessions",
        "git_project_configs",
        "checkpoints",
        "checkpoint_files",
        "rollback_events",
        "chat_sessions",
        "agent_messages",
        "subagent_runs",
        "learned_rules",
        "indexed_files",
        "code_chunks",
        "chunk_embeddings",
        "rule_conflicts",
        "episodic_memory_events",
        "debug_breakpoints",
        "debug_launch_configs",
        "debug_watch_expressions",
        "ai_crash_diagnostics",
        "schema_migrations",
    ];

    for table in &expected_project_tables {
        let count: i32 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                [table],
                |r| r.get(0),
            )
            .unwrap_or(0);
        assert_eq!(
            count, 1,
            "Project table '{}' must exist in project.db",
            table
        );
    }

    // 2. Test Cascade Deletion: Checkpoints -> Checkpoint Files
    let cp_id = uuid::Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO checkpoints (id, message, trigger_type, total_files) VALUES (?1, 'Test Checkpoint', 'manual', 1)",
        [&cp_id],
    ).expect("Failed to insert checkpoint");

    let file_id = uuid::Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO checkpoint_files (id, checkpoint_id, file_path, file_hash_sha256, compressed_blob, original_size_bytes)
         VALUES (?1, ?2, 'src/main.rs', 'hash123', X'0001', 100)",
        [&file_id, &cp_id],
    ).expect("Failed to insert checkpoint_file");

    // Delete checkpoint
    conn.execute("DELETE FROM checkpoints WHERE id = ?1", [&cp_id])
        .expect("Failed to delete checkpoint");

    // Checkpoint file should have been cascaded
    let file_count: i32 = conn
        .query_row(
            "SELECT count(*) FROM checkpoint_files WHERE id = ?1",
            [&file_id],
            |r| r.get(0),
        )
        .expect("Failed to query checkpoint_files count");
    assert_eq!(file_count, 0, "Checkpoint file must be cascade-deleted");

    let _ = fs::remove_dir_all(&global_temp_dir);
    let _ = fs::remove_dir_all(&project_temp_dir);
}

#[test]
fn test_zstd_compression_and_decompression_roundtrip() {
    let source_data = b"LocalGhost IDE 100% Offline-First AI Environment. ".repeat(100);

    let compressed = ZstdCompressionEngine::compress(&source_data).expect("Compression failed");

    assert!(
        compressed.len() < source_data.len(),
        "Compressed size ({}) must be smaller than original ({})",
        compressed.len(),
        source_data.len()
    );

    let decompressed =
        ZstdCompressionEngine::decompress(&compressed).expect("Decompression failed");

    assert_eq!(
        decompressed, source_data,
        "Decompressed bytes must match original"
    );
}

#[test]
fn test_acid_transaction_rollback_guarantee() {
    let temp_dir = create_temp_test_dir("acid_test");
    let manager = DatabaseManager::init(temp_dir.clone()).expect("Init failed");
    let mut conn = manager.get_global_conn().expect("Conn failed");

    let user_id = uuid::Uuid::new_v4().to_string();

    let _ = conn.execute(
        "INSERT INTO users (id, username) VALUES (?1, 'Alice')",
        [&user_id],
    );

    // Rollback test
    let res: Result<(), rusqlite::Error> = (|| {
        let tx = conn.transaction()?;
        tx.execute(
            "INSERT INTO app_settings (id, user_id, setting_key, setting_value) VALUES (?1, ?2, 'theme', 'dark')",
            [uuid::Uuid::new_v4().to_string().as_str(), user_id.as_str()],
        )?;
        // Trigger simulated error to cause rollback
        tx.execute("INSERT INTO non_existent_table VALUES (1)", [])?;
        tx.commit()?;
        Ok(())
    })();

    assert!(res.is_err(), "Transaction must fail and rollback");

    let count: i32 = conn
        .query_row(
            "SELECT count(*) FROM app_settings WHERE user_id = ?1",
            [&user_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    assert_eq!(
        count, 0,
        "Settings inserted inside rolled back transaction must not persist"
    );

    let _ = fs::remove_dir_all(&temp_dir);
}
