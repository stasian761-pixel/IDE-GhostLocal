# SKILL: database-transaction
TRIGGER: >-

## INSTRUCTIONS
# Навык: Архитектура данных и транзакционная безопасность (SQLite)

> **Правило-источник:** [03-database-transaction-rules.md](file:///k:/New%20project%20IDE/Rules/03-database-transaction-rules.md)
> **Команда вызова:** `/db`, `/database`
> **Проект:** LocalGhost IDE — SQLite WAL + rusqlite + sqlite-vec

## Когда активировать

- Написание или изменение DDL (CREATE TABLE, ALTER TABLE, миграции)
- Написание DAL-функций в Rust (rusqlite, обертки транзакций)
- Работа с чекпоинтами, откатами, историей диалога, RAG-памятью
- Добавление новых полей в существующие таблицы
- Работа со схемой `sqlite-vec` (векторный KNN-поиск)
- Финансовые или счетные поля (`cost_micros`, `tokens_input`)
- Пути к файлам и проектам в SQLite

## Пошаговый протокол для агента

### Шаг 1. Определение уровня базы данных

```
Глобальная (app_state.db — %APPDATA%\LocalGhost\):
  users, app_settings, custom_keybindings, project_templates,
  kickstart_presets, projects, hardware_profiles, model_registry,
  download_tasks, download_chunks, installed_extensions,
  extension_audit_logs, ai_skills, mcp_servers, mcp_tools,
  usage_events, usage_daily_aggregates

Проектная (project.db — <project_root>\.localghost\):
  workspace_settings, workspace_ui_sessions, git_project_configs,
  checkpoints, checkpoint_files, rollback_events,
  chat_sessions, agent_messages, subagent_runs,
  learned_rules, indexed_files, code_chunks, chunk_embeddings,
  rule_conflicts, episodic_memory_events,
  debug_breakpoints, debug_launch_configs,
  debug_watch_expressions, ai_crash_diagnostics
```

### Шаг 2. Обязательный шаблон DDL

```sql
CREATE TABLE IF NOT EXISTS example_entity (
    id          TEXT    PRIMARY KEY,  -- UUID (Uuid::new_v4().to_string())
    -- бизнес-поля...
    cost_micros INTEGER NOT NULL DEFAULT 0,  -- деньги в микродолларах!
    path        TEXT    COLLATE NOCASE,      -- Windows пути
    created_at  DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at  DATETIME           -- только для защищенных сущностей
);
CREATE TRIGGER IF NOT EXISTS trg_example_updated_at
    AFTER UPDATE ON example_entity
    BEGIN
        UPDATE example_entity
        SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = OLD.id;
    END;
```

### Шаг 3. Блок обязательных PRAGMA (в open_connection)

```rust
pub fn open_connection(path: &Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    conn.execute_batch("
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        PRAGMA synchronous = NORMAL;
        PRAGMA cache_size = -32000;
        PRAGMA busy_timeout = 5000;
        PRAGMA temp_store = MEMORY;
    ")?;
    Ok(conn)
}
```

### Шаг 4. Финансовые поля — проверка типа

```sql
-- ПРАВИЛЬНО: микродоллары как INTEGER

[TRUNCATED_FOR_QWEN_BUDGET: Read references/ on demand via read_file.]
