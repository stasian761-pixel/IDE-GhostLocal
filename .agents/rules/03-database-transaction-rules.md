# Регламент 03: Архитектура данных и транзакционная безопасность (SQLite)

> **Статус:** ✅ Обязательный нормативный стандарт (Road Map 3.0 / Gate C1 / ADR-DB-001 v1.4)  
> **Проект:** LocalGhost IDE  
> **Смежные документы:**  
> - 📜 [Data Base README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Полная схема 36 таблиц  
> - 📜 [02-checkpoints-and-rollback.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/02-checkpoints-and-rollback.md)  
> - 📜 [04-memory-and-rag-knowledge.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/04-memory-and-rag-knowledge.md)

---

## 1. Двухуровневое физическое разделение баз данных (ADR-DB-002)

```
УРОВЕНЬ 1: ГЛОБАЛЬНАЯ БАЗА
  Путь: %APPDATA%\LocalGhost\app_state.db
  Таблицы (17): users, app_settings, custom_keybindings,
    project_templates, kickstart_presets, projects,
    hardware_profiles, model_registry, download_tasks,
    download_chunks, installed_extensions,
    extension_audit_logs, ai_skills, mcp_servers,
    mcp_tools, usage_events, usage_daily_aggregates

УРОВЕНЬ 2: ПРОЕКТНАЯ БАЗА
  Путь: <project_root>\.localghost\project.db
  Таблицы (19): workspace_settings, workspace_ui_sessions,
    git_project_configs, checkpoints, checkpoint_files,
    rollback_events, chat_sessions, agent_messages,
    subagent_runs, learned_rules, indexed_files,
    code_chunks, chunk_embeddings, rule_conflicts,
    episodic_memory_events, debug_breakpoints,
    debug_launch_configs, debug_watch_expressions,
    ai_crash_diagnostics
```

---

## 2. Нормативные правила схемы данных

### 2.1. Первичные ключи и идентификаторы
1. **UUID повсюду:** Все первичные ключи — строки UUID (`TEXT PRIMARY KEY`). Автоинкрементные `INTEGER PRIMARY KEY` допускаются только как суррогатный `rowid` для `sqlite-vec (vec0)` (таблица `code_chunks`).
2. **Запрет автоинкрементных PK в бизнес-сущностях:** Числовые ID запрещены как PK пользовательских сущностей.

### 2.2. Аудит времени (Обязательно для всех 36 таблиц)
Каждая таблица содержит:
```sql
created_at  DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
updated_at  DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
```
`updated_at` автоматически обновляется через `AFTER UPDATE` триггер.

### 2.3. Soft Delete (защита от потери данных)
1. Таблицы с риском потери данных содержат поле `deleted_at DATETIME`.
2. **Запрет прямого `DELETE`** без предварительного чекпоинта для: `projects`, `checkpoints`, `checkpoint_files`, `chat_sessions`, `agent_messages`, `learned_rules`, `indexed_files`, `code_chunks`.

### 2.4. Финансовая и счетная точность
- **Запрет Float/Real для денег:** Стоимость хранится в **микродолларах** (`cost_micros INTEGER NOT NULL DEFAULT 0`), где $1.00 = 1 000 000.
- Ошибки округления IEEE 754 при финансовых расчетах — **критический дефект**.

### 2.5. Windows-совместимость
- Поле `projects.path` и все пути к файлам: `COLLATE NOCASE`.
- Коллизии `C:\Project` vs `c:\project` недопустимы.

---

## 3. Обязательные PRAGMA при каждом открытии соединения

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;
PRAGMA cache_size = -32000;
PRAGMA busy_timeout = 5000;
PRAGMA temp_store = MEMORY;
```

---

## 4. Запрет Cross-Database Foreign Keys

**Физические `REFERENCES` между разными файлами SQLite не поддерживаются и запрещены в DDL.** Поля `user_id`, `project_id`, `active_model_id` — логические UUID-ссылки. Целостность контролируется **Rust DAL-слоем**.

---

## 5. Векторная база sqlite-vec

1. Таблица `chunk_embeddings` — виртуальная `vec0`, размерность **768 float32** (модель `nomic-embed-text-v1.5`).
2. Каскадная очистка через триггер `trg_code_chunks_vec_sync AFTER DELETE ON code_chunks`.
3. При открытии `project.db`:
```rust
conn.load_extension(Path::new("sqlite_vec"), None)?;
```

---

## 6. Версионированные инкрементальные миграции и шаблон DDL

### 6.1. Правило обратной совместимости миграций (`v1 -> v2+`)
1. **Запрет разрушительных пересозданий:** Существующие 36 базовых таблиц (`version = 1` в `app/src-tauri/src/storage/migrations.rs`) и работающие запросы Фаз 0–4 **запрещено ломать или молчаливо переименовывать**.
2. **Инкрементальное расширение (`version = 2` и выше):** Новые поля, расширенные `CHECK`-ограничения и дополнительные служебные таблицы (например, для Фазы 5: `network_audit_log`, `app_credentials`, расширение `download_tasks`, `model_registry`, `installed_extensions`, `ai_skills`) добавляются исключительно через версионированную транзакционную миграцию с записью версии в `schema_migrations`.
3. **Идемпотентность:** Повторный запуск миграций на уже обновлённой БД обязан завершаться успешно без ошибок и без потери пользовательских данных.

### 6.2. Шаблон DDL для новой таблицы

```sql
CREATE TABLE IF NOT EXISTS example_entity (
    id          TEXT    PRIMARY KEY,
    -- бизнес-поля...
    created_at  DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at  DATETIME           -- для защищенных сущностей
);
CREATE TRIGGER IF NOT EXISTS trg_example_updated_at
    AFTER UPDATE ON example_entity
    BEGIN
        UPDATE example_entity
        SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = OLD.id;
    END;
```

---

## 7. Критерии приемки

- [ ] 100% таблиц содержат `created_at` и `updated_at`.
- [ ] Соединения открываются с полным блоком PRAGMA.
- [ ] `cost_micros` хранится как `INTEGER`, не `REAL`.
- [ ] Прямой `DELETE` на защищенных сущностях вызывает ошибку DAL-слоя.
- [ ] `sqlite-vec` инициализируется и KNN-поиск работает до первого запроса чата.
