---
name: database-transaction
description: >-
  Активирует Регламент-03: Архитектура данных и транзакционная безопасность (SQLite) для LocalGhost IDE.
  Используй ВСЕГДА, когда работа касается SQL-запросов, rusqlite, схемы таблиц, миграций,
  PRAGMA настроек, векторного поиска sqlite-vec, чекпоинтов, soft-delete или финансовых полей.
  Команда вызова: /db или /database.
---

# Навык: Архитектура данных и транзакционная безопасность (SQLite)

> **Правило-источник:** [03-database-transaction-rules.md](file:///k:/New%20project%20IDE/Rules/03-database-transaction-rules.md)  
> **Команда вызова:** `/db`, `/database`  
> **Проект:** LocalGhost IDE — SQLite WAL + rusqlite + sqlite-vec

---

## Когда активировать

- Написание или изменение DDL (CREATE TABLE, ALTER TABLE, миграции)
- Написание DAL-функций в Rust (rusqlite, обертки транзакций)
- Работа с чекпоинтами, откатами, историей диалога, RAG-памятью
- Добавление новых полей в существующие таблицы
- Работа со схемой `sqlite-vec` (векторный KNN-поиск)
- Финансовые или счетные поля (`cost_micros`, `tokens_input`)
- Пути к файлам и проектам в SQLite

---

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
cost_micros     INTEGER NOT NULL DEFAULT 0,  -- $1.00 = 1_000_000

-- ЗАПРЕЩЕНО: float для денег -> BLOCKER (ошибки IEEE 754)
cost            REAL,
```

### Шаг 5. Soft-delete паттерн

```rust
// ПРАВИЛЬНО: soft-delete
pub async fn delete_checkpoint(conn: &Connection, id: &str) -> Result<()> {
    conn.execute(
        "UPDATE checkpoints
         SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1 AND deleted_at IS NULL",
        rusqlite::params![id],
    )?;
    Ok(())
}

// ЗАПРЕЩЕНО: прямое удаление защищенных сущностей
conn.execute("DELETE FROM checkpoints WHERE id = ?1", rusqlite::params![id])?;
```

### Шаг 6. sqlite-vec инициализация

```rust
// При открытии project.db
rusqlite::ffi::init_loadable_extensions();
conn.load_extension(Path::new("sqlite_vec"), None)?;

// Верификация
let version: String = conn.query_row(
    "SELECT vec_version()", [], |r| r.get(0)
)?;
tracing::info!("sqlite-vec loaded: {version}");
```

### Шаг 7. Запрет Cross-DB Foreign Keys

```sql
-- ПРАВИЛЬНО: логическая ссылка через UUID-строку (без REFERENCES)
CREATE TABLE agent_messages (
    id         TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,  -- логический UUID, БЕЗ REFERENCES projects(id)
    ...
);

-- ЗАПРЕЩЕНО: физический FK между разными файлами БД
-- project_id TEXT REFERENCES projects(id) ON DELETE CASCADE  <-- BLOCKER
```

### Шаг 8. Checklist перед DONE

- [ ] Новая таблица содержит `id (UUID TEXT PK)`, `created_at`, `updated_at`
- [ ] Финансовые поля — `INTEGER` (микродоллары), не `REAL`
- [ ] Пути к файлам — `COLLATE NOCASE`
- [ ] Соединение открывается с полным блоком PRAGMA
- [ ] Физические `REFERENCES` между двумя файлами БД отсутствуют
- [ ] Soft-delete добавлен для защищенных сущностей
- [ ] sqlite-vec инициализируется при открытии `project.db`
