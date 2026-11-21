# Спецификация базы данных: Контрольные точки и мгновенный откат (Checkpoints & Instant Rollback)

> **Раздел документации:** `docs/Develop/Data Base/02-checkpoints-and-rollback.md`  
> **Статус:** ✅ Актуализировано по нормативу `db-check` (Версия схемы 1.4 / Gate C1 Approved)  
> **Смежные документы:**  
> - 📜 [README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Главная спецификация и общая архитектура БД  
> - ⏱️ [FEAT-SCR04-005: Движок создания атомарных снимков](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-005-atomic-snapshot-engine/README.md)  
> - 🔍 [FEAT-SCR04-006: Хронологический таймлайн чекпоинтов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-006-checkpoint-timeline-inspector/README.md)  
> - 🪟 [FEAT-SCR04-007: Встроенный инспектор различий Snapshot Diff](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-007-snapshot-diff-viewer/README.md)  
> - ⏪ [FEAT-SCR04-008: Механизм мгновенного атомарного отката](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-008-atomic-rollback-safe-undo/README.md)  
> - 🧹 [FEAT-SCR04-010: Управление хранилищем и автоочистка чекпоинтов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-010-checkpoint-storage-retention/README.md)  
> - 🖥️ [SCR-04: Панель истории чекпоинтов и отката](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md)  

---

## 1. Обзор домена

Домен **Checkpoints & Instant Rollback** реализует **Киллер-фичу №4** («Машина времени для ИИ»). Система гарантирует, что перед внесением любых модификаций исходного кода (инлайн-промпт `Ctrl+K`, генерация субагентов, слияние конфликтов, установка VSIX, автовосстановление после сбоев) состояние файлов атомарно фиксируется в сжатых Zstandard-блоках. В случае сбоя или некорректного кода разработчик откатывает проект за $<80$ мс без потери несохраненных данных.

```text
Внутри единой проектной базы (<project_root>\.localghost\project.db):
┌─────────────────────────────────────────────────────────────┐
│                         checkpoints                         │
│  (id, project_id, parent_checkpoint_id, checkpoint_code)    │
└──────────────┬───────────────────────────────┬──────────────┘
               │                               │
               │ 1 : N                         │ 1 : N
               ▼                               ▼
┌──────────────────────────────┐┌──────────────────────────────┐
│       checkpoint_files       ││       rollback_events        │
│  (Zstd-блоки до изменения,   ││  (2PC-транзакции отката,     │
│   COLLATE NOCASE для путей)  ││   status pending -> done)    │
└──────────────────────────────┘└──────────────────────────────┘
```

---

## 2. Таблицы домена

### `checkpoints`
Заголовки и метаданные атомарных контрольных точек состояния рабочей области с поддержкой направленного ациклического графа (DAG) ветвления.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ чекпоинта |
| `project_id` | `uuid` | NO | — | Ссылка на проект (в `project.db` — текущий проект) |
| `user_id` | `uuid` | NO | — | Пользователь, инициировавший операцию |
| `parent_checkpoint_id` | `uuid` | YES | `NULL` | Ссылка на родительский снимок (поддержка DAG-ветвления истории) |
| `checkpoint_code` | `text` | NO | — | Человекочитаемый код снимка (`'CHK-20261115-001'`) |
| `author_type` | `text` | NO | — | Автор (`CHECK (author_type IN ('AI_AGENT', 'REVIEWER', 'USER', 'ROLLBACK_SAFETY', 'EXTENSION_SNAPSHOT'))`) |
| `trigger_source` | `text` | NO | `'ai_pair_pipeline'` | Триггер (`CHECK (trigger_source IN ('ai_pair_pipeline', 'inline_ctrl_k', 'git_merge', 'vsix_install', 'manual_user', 'rollback_safety', 'template_deploy', 'ai_crash_recovery'))`) |
| `prompt_summary` | `text` | NO | — | Пользовательская задача или краткое описание модификаций |
| `git_branch` | `text` | YES | `NULL` | Название активной Git-ветки на момент снимка |
| `git_commit_sha` | `text` | YES | `NULL` | Хеш ближайшего родительского коммита Git HEAD (40 hex) |
| `total_files_changed`| `integer` | NO | `1` | Число затронутых модификацией файлов |
| `lines_added` | `integer` | NO | `0` | Суммарное количество добавленных строк кода |
| `lines_deleted` | `integer` | NO | `0` | Суммарное количество удаленных строк кода |
| `is_pinned` | `boolean` | NO | `false` | Защита от автоочистки по политике ротации (Retention Shield) |
| `tags_json` | `jsonb` | NO | `'[]'` | Пользовательские теги (`'["golden-state", "v1-demo"]'`) |
| `metadata_json` | `jsonb` | YES | `'{}'` | Дополнительные метрики (статус тестов, вердикт линтера) |
| `created_at` | `timestamptz` | NO | `now()` | Время фиксации контрольной точки |
| `updated_at` | `timestamptz` | NO | `now()` | Время модификации метаданных (напр. пин/описание) |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления при ручной очистке |

**Индексы:**
- `idx_checkpoints_timeline` — `(project_id, created_at DESC)` для высокоскоростного рендеринга таймлайна SCR-04 с виртуализацией 60 FPS.
- `idx_checkpoints_code` — `(project_id, checkpoint_code)` UNIQUE WHERE deleted_at IS NULL.
- `idx_checkpoints_retention` — `(project_id, is_pinned, created_at ASC)` для политики ротации и автоочистки устаревших снимков [FEAT-SCR04-010](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-010-checkpoint-storage-retention/README.md).
- `idx_checkpoints_git_commit` — `(project_id, git_commit_sha)` для сопоставления снимков с графом коммитов Git GUI [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md).
- `idx_checkpoints_parent` — `(parent_checkpoint_id)` для построения дерева ветвления.
- `idx_checkpoints_user_id` — `(user_id)` для каскадного аудита.

**Связи:**
- `parent_checkpoint_id` → `checkpoints.id` (ON DELETE SET NULL)
- В едином локальном файле `<project_root>\.localghost\project.db`.

---

### `checkpoint_files`
Пофайловые слепки измененных файлов с бинарным сжатием Zstandard (Level 3), содержащие исходное состояние до правки.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ версии файла |
| `checkpoint_id` | `uuid` | NO | — | Ссылка на родительский чекпоинт |
| `user_id` | `uuid` | NO | — | Пользователь / владелец изменения |
| `file_path` | `text` | NO | — | Относительный путь к файлу (`COLLATE NOCASE` в SQLite DDL для Windows NTFS) |
| `change_type` | `text` | NO | — | Тип (`CHECK (change_type IN ('MODIFIED', 'CREATED', 'DELETED'))`) |
| `file_hash_sha256` | `text` | YES | `NULL` | Хеш содержимого файла до изменения (`CHECK (file_hash_sha256 IS NULL OR length(file_hash_sha256) = 64)`; `NULL` для типа `'CREATED'`) |
| `content_blob` | `bytea` | YES | `NULL` | Сжатое Zstandard Level 3 содержимое файла (максимальный размер сжатого BLOB $\le 50$ МБ / `52 428 800` байт по `data-constraints.md`; NULL для типа `'CREATED'` или занулено при ротации) |
| `lines_added` | `integer` | NO | `0` | Добавлено строк в данном конкретном файле |
| `lines_deleted` | `integer` | NO | `0` | Удалено строк в данном конкретном файле |
| `uncompressed_size_bytes` | `bigint` | NO | `0` | Исходный размер файла до сжатия |
| `compressed_size_bytes` | `bigint` | NO | `0` | Размер сжатого BLOB-блока в байтах (`CHECK (compressed_size_bytes <= 52428800)`) |
| `created_at` | `timestamptz` | NO | `now()` | Время записи слепка файла |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления записи |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления |

**Индексы:**
- `idx_checkpoint_files_lookup` — `(checkpoint_id, file_path COLLATE NOCASE)` UNIQUE (безусловный индекс, обеспечивающий ускорение `ON DELETE CASCADE` в SQLite).
- `idx_checkpoint_files_path` — `(file_path COLLATE NOCASE)` для поиска истории изменений файла по цепочке.
- `idx_checkpoint_files_user` — `(user_id)` для RLS и аудита.

**Связи:**
- `checkpoint_id` → `checkpoints.id` (ON DELETE CASCADE)

---

### `rollback_events`
Журнал выполненных операций отката, двухфазных транзакций согласования (2PC), метрик скорости восстановления и аудита причин.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ события отката |
| `checkpoint_id` | `uuid` | NO | — | Ссылка на целевой чекпоинт отката |
| `project_id` | `uuid` | NO | — | Идентификатор проекта |
| `user_id` | `uuid` | NO | — | Пользователь, подтвердивший откат |
| `trace_id` | `text` | YES | `NULL` | Сквозной Correlation ID операции отката |
| `safety_checkpoint_id` | `uuid` | YES | `NULL` | Ссылка на защитный чекпоинт, созданный перед откатом |
| `reason` | `text` | NO | `'manual_undo'` | Причина (`CHECK (reason IN ('test_failure', 'ai_hallucination', 'syntax_error', 'manual_undo', 'plugin_rollback', 'ai_crash_recovery', 'startup_reconciliation'))`) |
| `target_files_json` | `jsonb` | NO | `'[]'` | Структурированный массив дескрипторов заменяемых файлов (см. JSON контракт ниже) |
| `files_restored_count` | `integer` | NO | `1` | Фактическое количество восстановленных файлов |
| `recovery_duration_ms` | `integer` | NO | `0` | Время выполнения файловой операции отката в миллисекундах |
| `status` | `text` | NO | `'pending'` | Двухфазный статус транзакции (`CHECK (status IN ('pending', 'processing', 'done', 'failed'))`) |
| `error_message` | `text` | YES | `NULL` | Текст ошибки блокировки файла ОС Win32 при сбое |
| `created_at` | `timestamptz` | NO | `now()` | Время инициации отката |
| `updated_at` | `timestamptz` | NO | `now()` | Время завершения транзакции отката |

**Контракт поля `target_files_json`:**
```json
[
  {
    "file_path": "src/services/calculator.ts",
    "target_sha256": "4a5b6c7d8e9f...",
    "tmp_path": "src/services/calculator.ts.localghost.tmp",
    "status": "pending"
  }
]
```

**Индексы:**
- `idx_rollback_events_project` — `(project_id, created_at DESC)` для отображения истории откатов в SCR-04.
- `idx_rollback_events_status` — `(status)` для быстрого сканирования незавершенных транзакций (`pending`) при старте IDE.
- `idx_rollback_events_checkpoint` — `(checkpoint_id)`.
- `idx_rollback_events_safety_checkpoint` — `(safety_checkpoint_id)`.
- `idx_rollback_events_trace` — `(trace_id)`.
- `idx_rollback_events_user` — `(user_id)`.

**Связи:**
- `checkpoint_id` → `checkpoints.id` (ON DELETE RESTRICT)
- `safety_checkpoint_id` → `checkpoints.id` (ON DELETE SET NULL)

---

## 3. Политика ротации хранилища и инкрементальный вакуум (ADR-DB-003)

1. **Квота диска:** Норматив — **не более 100 последних снимков** и $\sum \text{compressed\_size\_bytes} \le 1024$ МБ.
   Замер ведется строго запросом по сумме Zstd BLOB-блоков:
   ```sql
   SELECT COALESCE(SUM(compressed_size_bytes), 0) FROM checkpoint_files WHERE deleted_at IS NULL;
   ```
2. **Разрешение конфликта `ON DELETE RESTRICT`:**
   - Если старый незакрепленный (`is_pinned = 0`) чекпоинт **не участвовал в откатах**, он физически удаляется:
     `DELETE FROM checkpoints WHERE id = ?;` с каскадным удалением записей в `checkpoint_files`.
   - Если снимок **участвовал в откате** и заблокирован связью `rollback_events.checkpoint_id (ON DELETE RESTRICT)`, его физическое удаление невозможно без разрушения аудита. Для освобождения диска DAL выполняет зануление BLOB:
     ```sql
     UPDATE checkpoint_files 
     SET content_blob = NULL, compressed_size_bytes = 0, deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') 
     WHERE checkpoint_id = ?;
     ```
3. **Инкрементальный вакуум:** После каждого физического удаления вызывается `PRAGMA incremental_vacuum(100)`, мгновенно возвращающий свободные страницы файловой системе без блокировки пользовательского интерфейса.
