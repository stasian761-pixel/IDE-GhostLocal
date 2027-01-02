use rusqlite::{Connection, Result};

/// Applies baseline schema migrations for the global database (app_state.db).
/// Total: 18 domain tables + schema_migrations.
pub fn apply_global_migrations(conn: &mut Connection) -> Result<(), String> {
    let tx = conn
        .transaction()
        .map_err(|e| format!("Failed to start global migration transaction: {e}"))?;

    tx.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 1. users
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            username TEXT NOT NULL,
            email TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 2. app_settings
        CREATE TABLE IF NOT EXISTS app_settings (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            setting_key TEXT NOT NULL,
            setting_value TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 3. custom_keybindings
        CREATE TABLE IF NOT EXISTS custom_keybindings (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            command_id TEXT NOT NULL,
            key_sequence TEXT NOT NULL,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 4. project_templates
        CREATE TABLE IF NOT EXISTS project_templates (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT,
            template_archive_path TEXT NOT NULL,
            tech_stack TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 5. kickstart_presets
        CREATE TABLE IF NOT EXISTS kickstart_presets (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            prompt_template TEXT NOT NULL,
            target_language TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 6. projects
        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            path TEXT NOT NULL COLLATE NOCASE,
            default_branch TEXT NOT NULL DEFAULT 'main',
            is_pinned INTEGER NOT NULL DEFAULT 0,
            last_opened_at TEXT NOT NULL DEFAULT (datetime('now')),
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_projects_welcome 
        ON projects (is_pinned DESC, last_opened_at DESC) 
        WHERE deleted_at IS NULL;

        CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_folder_path 
        ON projects (path COLLATE NOCASE) 
        WHERE deleted_at IS NULL;

        -- 7. hardware_profiles
        CREATE TABLE IF NOT EXISTS hardware_profiles (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            profile_name TEXT NOT NULL,
            gpu_name TEXT NOT NULL,
            gpu_vram_total_mb INTEGER NOT NULL,
            gpu_backend TEXT NOT NULL CHECK (gpu_backend IN ('vulkan', 'cpu_avx2')),
            cpu_threads_recommended INTEGER NOT NULL,
            optimal_layers_offload INTEGER NOT NULL,
            tokens_per_second_smoke REAL NOT NULL DEFAULT 0.0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 8. model_registry
        CREATE TABLE IF NOT EXISTS model_registry (
            id TEXT PRIMARY KEY,
            model_name TEXT NOT NULL,
            gguf_path TEXT NOT NULL,
            parameter_size TEXT NOT NULL,
            quantization TEXT NOT NULL,
            context_length INTEGER NOT NULL,
            n_gpu_layers INTEGER NOT NULL,
            is_active INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 9. download_tasks
        CREATE TABLE IF NOT EXISTS download_tasks (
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

        -- 10. download_chunks
        CREATE TABLE IF NOT EXISTS download_chunks (
            id TEXT PRIMARY KEY,
            task_id TEXT NOT NULL,
            chunk_index INTEGER NOT NULL,
            start_byte INTEGER NOT NULL,
            end_byte INTEGER NOT NULL,
            is_completed INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 11. installed_extensions
        CREATE TABLE IF NOT EXISTS installed_extensions (
            id TEXT PRIMARY KEY,
            extension_id TEXT NOT NULL,
            name TEXT NOT NULL,
            version TEXT NOT NULL,
            install_path TEXT NOT NULL,
            is_enabled INTEGER NOT NULL DEFAULT 1,
            network_shield_approved INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 12. extension_audit_logs
        CREATE TABLE IF NOT EXISTS extension_audit_logs (
            id TEXT PRIMARY KEY,
            extension_id TEXT NOT NULL,
            action_type TEXT NOT NULL,
            target_resource TEXT,
            was_blocked INTEGER NOT NULL DEFAULT 0,
            details TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 13. ai_skills
        CREATE TABLE IF NOT EXISTS ai_skills (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            slug TEXT NOT NULL,
            system_prompt TEXT NOT NULL,
            is_enabled INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 14. mcp_servers
        CREATE TABLE IF NOT EXISTS mcp_servers (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            command TEXT NOT NULL,
            args_json TEXT NOT NULL DEFAULT '[]',
            env_json TEXT NOT NULL DEFAULT '{}',
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 15. mcp_tools
        CREATE TABLE IF NOT EXISTS mcp_tools (
            id TEXT PRIMARY KEY,
            server_id TEXT NOT NULL,
            tool_name TEXT NOT NULL,
            description TEXT,
            input_schema_json TEXT NOT NULL,
            is_enabled INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 16. usage_events
        CREATE TABLE IF NOT EXISTS usage_events (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            project_id TEXT,
            event_type TEXT NOT NULL,
            model_version TEXT,
            tokens_input INTEGER NOT NULL DEFAULT 0,
            tokens_output INTEGER NOT NULL DEFAULT 0,
            processing_ms INTEGER NOT NULL DEFAULT 0,
            cost_micros INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 17. usage_daily_aggregates
        CREATE TABLE IF NOT EXISTS usage_daily_aggregates (
            id TEXT PRIMARY KEY,
            stat_date TEXT NOT NULL,
            total_tokens INTEGER NOT NULL DEFAULT 0,
            total_cost_micros INTEGER NOT NULL DEFAULT 0,
            session_count INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 18. model_lora_adapters
        CREATE TABLE IF NOT EXISTS model_lora_adapters (
            id TEXT PRIMARY KEY,
            model_id TEXT NOT NULL,
            display_name TEXT NOT NULL,
            lora_gguf_path TEXT NOT NULL,
            scale REAL NOT NULL DEFAULT 1.0,
            is_enabled INTEGER NOT NULL DEFAULT 1,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT DEFAULT NULL,
            FOREIGN KEY (model_id) REFERENCES model_registry(id)
        );

        CREATE INDEX IF NOT EXISTS idx_lora_model_id
        ON model_lora_adapters (model_id, deleted_at);

        INSERT OR IGNORE INTO schema_migrations (version) VALUES (1);
        ",
    )
    .map_err(|e| format!("Error applying global migrations: {e}"))?;

    apply_global_v2_migration(&tx)?;
    apply_global_v3_migration(&tx)?;
    apply_global_v4_migration(&tx)?;
    apply_global_v5_migration(&tx)?;
    apply_global_v6_migration(&tx)?;

    tx.commit()
        .map_err(|e| format!("Failed to commit global migration transaction: {e}"))?;
    Ok(())
}

/// Safely executes an ALTER TABLE ADD COLUMN statement, ignoring only duplicate column errors.
fn add_column_if_missing(tx: &rusqlite::Transaction<'_>, sql: &str) -> Result<(), String> {
    match tx.execute(sql, []) {
        Ok(_) => Ok(()),
        Err(err) => {
            let msg = err.to_string().to_lowercase();
            if msg.contains("duplicate column name") {
                Ok(())
            } else {
                Err(format!("Failed executing migration SQL '{sql}': {err}"))
            }
        }
    }
}

/// Applies incremental v2 schema migration for the global database (app_state.db).
/// Idempotent: safe to re-run on already migrated databases.
fn apply_global_v2_migration(tx: &rusqlite::Transaction<'_>) -> Result<(), String> {
    let alter_statements = [
        "ALTER TABLE custom_keybindings ADD COLUMN when_clause TEXT",
        "ALTER TABLE model_registry ADD COLUMN file_size_bytes INTEGER",
        "ALTER TABLE model_registry ADD COLUMN architecture TEXT",
        "ALTER TABLE model_registry ADD COLUMN block_count INTEGER",
        "ALTER TABLE model_registry ADD COLUMN sha256 TEXT",
        "ALTER TABLE model_registry ADD COLUMN vram_usage_mb INTEGER",
    ];

    for sql in alter_statements {
        add_column_if_missing(tx, sql)?;
    }

    tx.execute_batch(
        "
        -- 18. network_audit_log (v2)
        CREATE TABLE IF NOT EXISTS network_audit_log (
            id TEXT PRIMARY KEY,
            domain TEXT NOT NULL,
            profile TEXT NOT NULL,
            action TEXT NOT NULL,
            allowed INTEGER NOT NULL DEFAULT 0,
            reason TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 19. app_credentials (v2)
        CREATE TABLE IF NOT EXISTS app_credentials (
            id TEXT PRIMARY KEY,
            service_name TEXT NOT NULL,
            account_key TEXT NOT NULL,
            encrypted_blob BLOB NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        INSERT OR IGNORE INTO schema_migrations (version) VALUES (2);
        ",
    )
    .map_err(|e| format!("Error applying global v2 migration: {e}"))?;

    Ok(())
}

/// Applies incremental v3 schema migration for the global database (app_state.db).
/// Safely rebuilds `download_tasks` with extended status CHECK constraint and metadata columns,
/// adds `downloaded_bytes` to `download_chunks`, and creates the task lookup index.
fn apply_global_v3_migration(tx: &rusqlite::Transaction<'_>) -> Result<(), String> {
    let already_applied: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = 3)",
            [],
            |row| row.get(0),
        )
        .map_err(|e| format!("Failed to check schema_migrations v3: {e}"))?;

    if already_applied {
        return Ok(());
    }

    tx.execute_batch(
        "
        CREATE TABLE download_tasks_v3 (
            id TEXT PRIMARY KEY,
            model_name TEXT NOT NULL,
            source_url TEXT NOT NULL,
            destination_path TEXT NOT NULL,
            total_bytes INTEGER NOT NULL,
            downloaded_bytes INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL CHECK (status IN (
                'pending', 'processing', 'allocating_disk', 'downloading',
                'paused', 'verifying_hash', 'done', 'completed', 'failed', 'cancelled'
            )),
            sha256_expected TEXT,
            sha256_actual TEXT,
            model_id TEXT NOT NULL DEFAULT '',
            file_name TEXT NOT NULL DEFAULT '',
            error_message TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        INSERT INTO download_tasks_v3 (
            id, model_name, source_url, destination_path, total_bytes, downloaded_bytes,
            status, sha256_expected, sha256_actual, created_at, updated_at
        )
        SELECT
            id, model_name, source_url, destination_path, total_bytes, downloaded_bytes,
            status, sha256_expected, sha256_actual, created_at, updated_at
        FROM download_tasks;

        DROP TABLE download_tasks;
        ALTER TABLE download_tasks_v3 RENAME TO download_tasks;
        ",
    )
    .map_err(|e| format!("Error rebuilding download_tasks in v3 migration: {e}"))?;

    add_column_if_missing(
        tx,
        "ALTER TABLE download_chunks ADD COLUMN downloaded_bytes INTEGER NOT NULL DEFAULT 0",
    )?;

    tx.execute_batch(
        "
        CREATE INDEX IF NOT EXISTS idx_download_chunks_task ON download_chunks(task_id);
        INSERT OR IGNORE INTO schema_migrations (version) VALUES (3);
        ",
    )
    .map_err(|e| format!("Error finalizing global v3 migration: {e}"))?;

    Ok(())
}

/// Applies incremental v4 schema migration for the global database (app_state.db).
/// Extends `installed_extensions` and `extension_audit_logs` for TASK-038 VSIX Shield Audit & Sentinel.
/// Idempotent: safe to re-run on already migrated databases without breaking v1/v2/v3 columns.
fn apply_global_v4_migration(tx: &rusqlite::Transaction<'_>) -> Result<(), String> {
    let alter_statements = [
        "ALTER TABLE installed_extensions ADD COLUMN display_name TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE installed_extensions ADD COLUMN description TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE installed_extensions ADD COLUMN author TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE installed_extensions ADD COLUMN category TEXT NOT NULL DEFAULT 'tools'",
        "ALTER TABLE installed_extensions ADD COLUMN status TEXT NOT NULL DEFAULT 'installed'",
        "ALTER TABLE installed_extensions ADD COLUMN package_sha256 TEXT",
        "ALTER TABLE installed_extensions ADD COLUMN pre_install_checkpoint_id TEXT",
        "ALTER TABLE installed_extensions ADD COLUMN manifest_json TEXT NOT NULL DEFAULT '{}'",
        "ALTER TABLE installed_extensions ADD COLUMN file_size_bytes INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE extension_audit_logs ADD COLUMN verdict TEXT NOT NULL DEFAULT 'clean'",
        "ALTER TABLE extension_audit_logs ADD COLUMN findings_json TEXT NOT NULL DEFAULT '[]'",
        "ALTER TABLE extension_audit_logs ADD COLUMN sha256_checksum TEXT NOT NULL DEFAULT ''",
    ];

    for sql in alter_statements {
        add_column_if_missing(tx, sql)?;
    }

    tx.execute_batch("INSERT OR IGNORE INTO schema_migrations (version) VALUES (4);")
        .map_err(|e| format!("Error recording global v4 migration: {e}"))?;

    Ok(())
}

/// Applies incremental v5 schema migration for the global database (app_state.db).
/// Extends `ai_skills` and `mcp_servers` for TASK-039 AI Skills Registry, Stdio MCP & Process Supervisor.
/// Idempotent: safe to re-run on already migrated databases without breaking v1..v4 columns.
fn apply_global_v5_migration(tx: &rusqlite::Transaction<'_>) -> Result<(), String> {
    let alter_statements = [
        "ALTER TABLE ai_skills ADD COLUMN target_agent TEXT NOT NULL DEFAULT 'both'",
        "ALTER TABLE ai_skills ADD COLUMN max_tokens_budget INTEGER NOT NULL DEFAULT 2000",
        "ALTER TABLE ai_skills ADD COLUMN rules_json TEXT NOT NULL DEFAULT '[]'",
        "ALTER TABLE mcp_servers ADD COLUMN transport_type TEXT NOT NULL DEFAULT 'stdio'",
        "ALTER TABLE mcp_servers ADD COLUMN pid INTEGER",
    ];

    for sql in alter_statements {
        add_column_if_missing(tx, sql)?;
    }

    tx.execute_batch("INSERT OR IGNORE INTO schema_migrations (version) VALUES (5);")
        .map_err(|e| format!("Error recording global v5 migration: {e}"))?;

    Ok(())
}

/// Applies incremental v6 schema migration for the global database (app_state.db).
/// Creates `user_behavioral_memories` for cross-chat behavioral rules and positive experiences.
/// Idempotent: safe to re-run on already migrated databases.
fn apply_global_v6_migration(tx: &rusqlite::Transaction<'_>) -> Result<(), String> {
    tx.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS user_behavioral_memories (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL DEFAULT 'action_rule',
            trigger_context TEXT NOT NULL DEFAULT '',
            behavior_rule TEXT NOT NULL,
            example_response TEXT,
            keywords_json TEXT NOT NULL DEFAULT '[]',
            confidence_score REAL NOT NULL DEFAULT 1.0,
            used_count INTEGER NOT NULL DEFAULT 0,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_user_behavioral_memories_active
            ON user_behavioral_memories(is_active, deleted_at, updated_at DESC);

        INSERT OR IGNORE INTO schema_migrations (version) VALUES (6);
        ",
    )
    .map_err(|e| format!("Error applying global v6 migration: {e}"))?;

    Ok(())
}

/// Applies baseline schema migrations for the project database (<project>/.localghost/project.db).
/// Total: 19 domain tables + schema_migrations.
pub fn apply_project_migrations(conn: &mut Connection) -> Result<(), String> {
    let tx = conn
        .transaction()
        .map_err(|e| format!("Failed to start project migration transaction: {e}"))?;

    tx.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 1. workspace_settings
        CREATE TABLE IF NOT EXISTS workspace_settings (
            id TEXT PRIMARY KEY,
            setting_key TEXT NOT NULL,
            setting_value TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 2. workspace_ui_sessions
        CREATE TABLE IF NOT EXISTS workspace_ui_sessions (
            id TEXT PRIMARY KEY,
            active_file_path TEXT,
            cursor_line INTEGER NOT NULL DEFAULT 1,
            cursor_column INTEGER NOT NULL DEFAULT 1,
            open_tabs_json TEXT NOT NULL DEFAULT '[]',
            terminal_state_json TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 3. git_project_configs
        CREATE TABLE IF NOT EXISTS git_project_configs (
            id TEXT PRIMARY KEY,
            user_name TEXT,
            user_email TEXT,
            default_remote TEXT NOT NULL DEFAULT 'origin',
            precommit_shield_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 4. checkpoints
        CREATE TABLE IF NOT EXISTS checkpoints (
            id TEXT PRIMARY KEY,
            message TEXT NOT NULL,
            trigger_type TEXT NOT NULL CHECK (trigger_type IN ('ai_step', 'manual', 'git_commit', 'pre_build', 'rollback_safety')),
            total_files INTEGER NOT NULL DEFAULT 0,
            compressed_size_bytes INTEGER NOT NULL DEFAULT 0,
            git_commit_hash TEXT,
            is_pinned INTEGER NOT NULL DEFAULT 0,
            tags_json TEXT NOT NULL DEFAULT '[]',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 5. checkpoint_files
        CREATE TABLE IF NOT EXISTS checkpoint_files (
            id TEXT PRIMARY KEY,
            checkpoint_id TEXT NOT NULL REFERENCES checkpoints(id) ON DELETE CASCADE,
            file_path TEXT NOT NULL COLLATE NOCASE,
            file_hash_sha256 TEXT NOT NULL,
            compressed_blob BLOB NOT NULL,
            original_size_bytes INTEGER NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 6. rollback_events
        CREATE TABLE IF NOT EXISTS rollback_events (
            id TEXT PRIMARY KEY,
            checkpoint_id TEXT NOT NULL REFERENCES checkpoints(id) ON DELETE SET NULL,
            files_restored INTEGER NOT NULL,
            elapsed_ms INTEGER NOT NULL,
            trigger_shortcut TEXT NOT NULL DEFAULT 'Ctrl+Alt+Z',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 7. chat_sessions
        CREATE TABLE IF NOT EXISTS chat_sessions (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL DEFAULT 'Диалог с AI-ассистентом',
            model_id TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 8. agent_messages
        CREATE TABLE IF NOT EXISTS agent_messages (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
            role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system', 'subagent')),
            content TEXT NOT NULL,
            tokens_count INTEGER NOT NULL DEFAULT 0,
            model_version TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 9. subagent_runs
        CREATE TABLE IF NOT EXISTS subagent_runs (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
            subagent_role TEXT NOT NULL CHECK (subagent_role IN ('coder', 'reviewer', 'orchestrator')),
            status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'done', 'failed')),
            verdict TEXT CHECK (verdict IN ('REVIEW_PASSED', 'REVIEW_FAILED', NULL)),
            test_results_json TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 10. learned_rules
        CREATE TABLE IF NOT EXISTS learned_rules (
            id TEXT PRIMARY KEY,
            rule_category TEXT NOT NULL,
            rule_text TEXT NOT NULL,
            trigger_pattern TEXT NOT NULL,
            confidence_score REAL NOT NULL DEFAULT 1.0,
            is_active INTEGER NOT NULL DEFAULT 1,
            upvotes INTEGER NOT NULL DEFAULT 0,
            downvotes INTEGER NOT NULL DEFAULT 0,
            title TEXT NOT NULL DEFAULT '',
            instruction TEXT NOT NULL DEFAULT '',
            priority TEXT NOT NULL DEFAULT 'PREFERRED',
            is_enabled INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 11. indexed_files
        CREATE TABLE IF NOT EXISTS indexed_files (
            id TEXT PRIMARY KEY,
            file_path TEXT NOT NULL COLLATE NOCASE,
            file_hash TEXT NOT NULL,
            last_indexed_at TEXT NOT NULL,
            language TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 12. code_chunks
        CREATE TABLE IF NOT EXISTS code_chunks (
            id TEXT PRIMARY KEY,
            file_id TEXT NOT NULL REFERENCES indexed_files(id) ON DELETE CASCADE,
            chunk_index INTEGER NOT NULL,
            symbol_name TEXT,
            chunk_type TEXT NOT NULL,
            content TEXT NOT NULL,
            start_line INTEGER NOT NULL,
            end_line INTEGER NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 13. chunk_embeddings
        CREATE TABLE IF NOT EXISTS chunk_embeddings (
            id TEXT PRIMARY KEY,
            chunk_id TEXT NOT NULL REFERENCES code_chunks(id) ON DELETE CASCADE,
            model_name TEXT NOT NULL DEFAULT 'nomic-embed-text-v1.5',
            dimensions INTEGER NOT NULL DEFAULT 768,
            embedding_blob BLOB,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 14. rule_conflicts
        CREATE TABLE IF NOT EXISTS rule_conflicts (
            id TEXT PRIMARY KEY,
            rule_a_id TEXT NOT NULL REFERENCES learned_rules(id) ON DELETE CASCADE,
            rule_b_id TEXT NOT NULL REFERENCES learned_rules(id) ON DELETE CASCADE,
            conflict_description TEXT NOT NULL,
            resolved INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 15. episodic_memory_events
        CREATE TABLE IF NOT EXISTS episodic_memory_events (
            id TEXT PRIMARY KEY,
            event_type TEXT NOT NULL,
            context_snapshot_json TEXT NOT NULL,
            correction_text TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- 16. debug_breakpoints
        CREATE TABLE IF NOT EXISTS debug_breakpoints (
            id TEXT PRIMARY KEY,
            file_path TEXT NOT NULL COLLATE NOCASE,
            line_number INTEGER NOT NULL,
            condition TEXT,
            is_enabled INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 17. debug_launch_configs
        CREATE TABLE IF NOT EXISTS debug_launch_configs (
            id TEXT PRIMARY KEY,
            config_name TEXT NOT NULL,
            adapter_type TEXT NOT NULL,
            program_path TEXT NOT NULL,
            args_json TEXT NOT NULL DEFAULT '[]',
            env_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 18. debug_watch_expressions
        CREATE TABLE IF NOT EXISTS debug_watch_expressions (
            id TEXT PRIMARY KEY,
            expression TEXT NOT NULL,
            last_evaluated_value TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );

        -- 19. ai_crash_diagnostics
        CREATE TABLE IF NOT EXISTS ai_crash_diagnostics (
            id TEXT PRIMARY KEY,
            crash_signal TEXT NOT NULL,
            call_stack TEXT NOT NULL,
            suggested_fix TEXT,
            was_applied INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        INSERT OR IGNORE INTO schema_migrations (version) VALUES (1);
        ",
    )
    .map_err(|e| format!("Error applying project migrations: {e}"))?;

    // Safe ALTER TABLE for columns added in newer versions
    let _ = tx.execute(
        "ALTER TABLE checkpoints ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0",
        [],
    );
    let _ = tx.execute(
        "ALTER TABLE checkpoints ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'",
        [],
    );

    tx.execute_batch(
        "
        CREATE INDEX IF NOT EXISTS idx_checkpoints_timeline_paged 
        ON checkpoints (created_at DESC) 
        WHERE deleted_at IS NULL;

        CREATE INDEX IF NOT EXISTS idx_checkpoints_retention_prune 
        ON checkpoints (is_pinned, created_at ASC) 
        WHERE deleted_at IS NULL;
        ",
    )
    .map_err(|e| format!("Failed to create checkpoints timeline indexes: {e}"))?;

    apply_project_v2_migration(&tx)?;

    tx.commit()
        .map_err(|e| format!("Failed to commit project migration transaction: {e}"))?;
    Ok(())
}

/// Applies incremental v2 schema migration for the project database (project.db).
/// Ensures `learned_rules` always includes `title`, `instruction`, `priority`, and `is_enabled`
/// with defaults compatible with `commands/rules.rs` and `commands/agent_cognition.rs`.
fn apply_project_v2_migration(tx: &rusqlite::Transaction<'_>) -> Result<(), String> {
    let alter_statements = [
        "ALTER TABLE learned_rules ADD COLUMN title TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE learned_rules ADD COLUMN instruction TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE learned_rules ADD COLUMN priority TEXT NOT NULL DEFAULT 'PREFERRED'",
        "ALTER TABLE learned_rules ADD COLUMN is_enabled INTEGER NOT NULL DEFAULT 1",
    ];

    for sql in alter_statements {
        add_column_if_missing(tx, sql)?;
    }

    tx.execute_batch("INSERT OR IGNORE INTO schema_migrations (version) VALUES (2);")
        .map_err(|e| format!("Error recording project v2 migration: {e}"))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn global_v6_migration_creates_user_behavioral_memories_idempotently() {
        let mut conn = Connection::open_in_memory().expect("open in-memory sqlite");

        apply_global_migrations(&mut conn).expect("first global migration pass");
        // Second call must be completely idempotent
        apply_global_migrations(&mut conn).expect("second global migration pass");

        let table_exists: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'user_behavioral_memories'",
                [],
                |row| row.get(0),
            )
            .expect("query sqlite_master");
        assert_eq!(table_exists, 1);

        let index_exists: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_user_behavioral_memories_active'",
                [],
                |row| row.get(0),
            )
            .expect("query index");
        assert_eq!(index_exists, 1);

        let version_recorded: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM schema_migrations WHERE version = 6",
                [],
                |row| row.get(0),
            )
            .expect("query schema_migrations v6");
        assert_eq!(version_recorded, 1);
    }

    #[test]
    fn project_v2_migration_ensures_learned_rules_columns_on_fresh_and_legacy_db() {
        // 1. Fresh project DB must immediately contain title, instruction, priority, is_enabled
        let mut fresh_conn = Connection::open_in_memory().expect("open fresh project sqlite");
        apply_project_migrations(&mut fresh_conn).expect("first project migration pass");
        apply_project_migrations(&mut fresh_conn).expect("second project migration pass");

        fresh_conn
            .execute(
                "INSERT INTO learned_rules (id, rule_category, rule_text, trigger_pattern) \
                 VALUES ('r1', 'code_style', 'Не используй any', 'ts_any')",
                [],
            )
            .expect("insert rule relying on defaults");

        let (title, instruction, priority, is_enabled): (String, String, String, i64) = fresh_conn
            .query_row(
                "SELECT title, instruction, priority, is_enabled FROM learned_rules WHERE id = 'r1'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .expect("select new columns with defaults");
        assert_eq!(title, "");
        assert_eq!(instruction, "");
        assert_eq!(priority, "PREFERRED");
        assert_eq!(is_enabled, 1);

        // 2. Legacy project DB without those 4 columns must upgrade idempotently
        let mut legacy_conn = Connection::open_in_memory().expect("open legacy project sqlite");
        legacy_conn
            .execute_batch(
                "CREATE TABLE learned_rules (
                    id TEXT PRIMARY KEY,
                    rule_category TEXT NOT NULL,
                    rule_text TEXT NOT NULL,
                    trigger_pattern TEXT NOT NULL,
                    confidence_score REAL NOT NULL DEFAULT 1.0,
                    is_active INTEGER NOT NULL DEFAULT 1,
                    upvotes INTEGER NOT NULL DEFAULT 0,
                    downvotes INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL DEFAULT (datetime('now')),
                    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
                    deleted_at TEXT
                );
                INSERT INTO learned_rules (id, rule_category, rule_text, trigger_pattern)
                VALUES ('legacy-1', 'architecture', 'Всегда проверяй ошибки', 'rust_err');",
            )
            .expect("seed legacy learned_rules");

        apply_project_migrations(&mut legacy_conn).expect("upgrade legacy project db");
        apply_project_migrations(&mut legacy_conn).expect("idempotent re-run on upgraded db");

        let (legacy_prio, legacy_enabled): (String, i64) = legacy_conn
            .query_row(
                "SELECT priority, is_enabled FROM learned_rules WHERE id = 'legacy-1'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("select upgraded columns on legacy row");
        assert_eq!(legacy_prio, "PREFERRED");
        assert_eq!(legacy_enabled, 1);
    }
}
