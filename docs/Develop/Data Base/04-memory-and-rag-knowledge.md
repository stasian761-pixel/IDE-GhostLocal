# Спецификация базы данных: Адаптивная память и база знаний RAG (Adaptive Memory & RAG)

> **Раздел документации:** `docs/Develop/Data Base/04-memory-and-rag-knowledge.md`  
> **Статус:** ✅ Актуализировано по нормативу `db-check` (Версия схемы 1.4 / Gate C1 Approved)  
> **Смежные документы:**  
> - 📜 [README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Главная спецификация и общая архитектура БД  
> - 🧠 [FEAT-SCR06-011: Декларативный менеджер правил и привычек](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-011-declarative-rules-manager/README.md)  
> - 🌲 [FEAT-SCR06-012: Семантический AST-векторизатор и база знаний](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-012-vector-ast-knowledge-engine/README.md)  
> - 📊 [FEAT-SCR06-013: Интерактивный RAG-инспектор и калькулятор контекста](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-013-rag-inspector-context-estimator/README.md)  
> - ⚔️ [FEAT-SCR06-014: Интеллектуальный резолвер конфликтов правил](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-014-rule-conflict-resolver/README.md)  
> - 🧬 [FEAT-SCR06-015: Журнал автообучения и эпизодическая хроника](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-015-episodic-memory-chronicle/README.md)  
> - 🖥️ [SCR-06: База знаний и адаптивная память](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md)  

---

## 1. Обзор домена

Домен **Adaptive Memory & RAG** реализует **Киллер-фичу №2** («Active Adaptive Memory»). Система устраняет проблему «амнезии» языковых моделей:
1. Синтаксический разбор файлов проекта через `Tree-Sitter` и нарезка семантических чанков кода.
2. Векторизация чанков моделью `nomic-embed-text-v1.5` (768 измерений) на 4 потоках CPU (потоки 8..11 по performance.md) процессора Xeon E5-2630 v4 через AVX2 (0 МБ VRAM карты RX 580).
3. Индексация в локальном модуле `sqlite-vec (vec0)` с целочисленным первичным ключом (`rowid_chunk INTEGER PRIMARY KEY`).
4. Ведение базы явных правил пользователя (`learned_rules`) с трекингом полезности (`utility_score`), детекцией устаревания и разделением на локальные приватные и общие Git-правила.
5. Отслеживание и разрешение конфликтов между правилами (`rule_conflicts`).

```text
Внутри проектной базы (<project_root>\.localghost\project.db):
┌─────────────────────┐       1 : N       ┌──────────────────────┐       1 : 1       ┌──────────────────────┐
│    indexed_files    │ ────────────────> │     code_chunks      │ ────────────────> │   chunk_embeddings   │
│                     │                   │ (rowid_chunk PK INT) │                   │ (sqlite-vec vec0)    │
└─────────────────────┘                   └──────────────────────┘                   └──────────────────────┘

┌─────────────────────┐       1 : N       ┌──────────────────────┐
│    learned_rules    │ ────────────────> │ episodic_mem_events  │
│ (is_private, rev)   │                   └──────────────────────┘
└──────────┬──────────┘
           │
           │ 1 : N (rule_a_id / rule_b_id)
           ▼
┌─────────────────────┐
│   rule_conflicts    │ (индексы на rule_a_id и rule_b_id)
└─────────────────────┘
```

---

## 2. Таблицы домена

### `learned_rules`
Декларативные правила, архитектурные соглашения и антипаттерны проекта, используемые для контекстной Few-Shot инъекции в системный промпт модели.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ правила |
| `project_id` | `uuid` | NO | — | Проект, к которому привязано правило |
| `user_id` | `uuid` | NO | — | Пользователь, утвердивший правило |
| `rule_code` | `text` | NO | — | Код правила (`'RUL-042'`) |
| `title` | `text` | NO | — | Краткое название правила (*«Запрет типа any»*) |
| `category` | `text` | NO | `'code-style'` | Категория (`CHECK (category IN ('architecture', 'code-style', 'antipattern-rollback', 'testing-nfr', 'security-offline'))`) |
| `priority` | `text` | NO | `'PREFERRED'` | Приоритет (`CHECK (priority IN ('STRICT', 'PREFERRED', 'ADVISORY'))`) |
| `instruction` | `text` | NO | — | Полный текст директивы для LLM |
| `scope_glob` | `text` | NO | `'**/*'` | Glob-паттерн применимости к файлам (`'src/**/*.ts'`) |
| `scope_keywords_json`| `jsonb` | NO | `'[]'` | Ключевые слова для триггера инъекции |
| `examples_bad` | `text` | YES | `NULL` | Пример антипаттерна (*«Как нельзя»*) |
| `examples_good` | `text` | YES | `NULL` | Пример эталона (*«Как надо»*) |
| `is_enabled` | `boolean` | NO | `true` | Включено ли правило в активную инъекцию |
| `is_private` | `boolean` | NO | `false` | Приватное локальное правило (`.gitignore`) vs командное в Git |
| `source_type` | `text` | NO | `'manual'` | Источник (`CHECK (source_type IN ('manual', 'imported_cursorrules', 'imported_claude', 'auto_learned_rollback', 'plugin_skill'))`) |
| `skill_id` | `uuid` | YES | `NULL` | Ссылка на родительский AI-навык из `ai_skills` (логический UUID в `project.db`, связь контролируется слоем DAL) |
| `revision` | `integer` | NO | `1` | Счетчик ревизий для обнаружения конфликтов Git merge |
| `content_hash` | `text` | YES | `NULL` | Хеш правила (`CHECK (content_hash IS NULL OR length(content_hash) = 64)`) |
| `git_commit_sha` | `text` | YES | `NULL` | Хеш коммита фиксации правила в репозитории |
| `applied_count` | `integer` | NO | `0` | Количество успешных применений правила в ответах |
| `rollback_count` | `integer` | NO | `0` | Количество откатов кода, где правило было задействовано |
| `utility_score` | `numeric(5, 2)` | NO | `100.00` | Вычисляемый процент полезности правила ($0.00 - 100.00$) |
| `is_stale` | `boolean` | NO | `false` | Помечено ли правило как устаревшее (>30 дней без срабатываний) |
| `last_applied_at` | `timestamptz` | YES | `NULL` | Время последнего срабатывания правила |
| `model_version` | `text` | YES | `NULL` | Версия модели, сформулировавшей правило (если автообучение) |
| `created_at` | `timestamptz` | NO | `now()` | Время добавления правила |
| `updated_at` | `timestamptz` | NO | `now()` | Время изменения формулировки/метрик |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления |

**Индексы:**
- `idx_learned_rules_project` — `(project_id, is_enabled, priority)` WHERE deleted_at IS NULL.
- `idx_learned_rules_code` — `(project_id, rule_code)` UNIQUE WHERE deleted_at IS NULL.
- `idx_learned_rules_stale` — `(project_id, is_stale, last_applied_at)`.
- `idx_learned_rules_user` — `(user_id)`.
- `idx_learned_rules_skill` — `(skill_id)`.

**Связи:**
- `skill_id` → `ai_skills.id` (логический UUID в `project.db`; в PostgreSQL: ON DELETE CASCADE, в локальном SQLite: каскадная очистка выполняется слоем DAL Tauri во избежание межфайлового FK)

---

### `indexed_files`
Реестр исходных файлов проекта, обработанных AST-парсером Tree-Sitter и отслеживаемых файловым вотчером.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ файла |
| `project_id` | `uuid` | NO | — | Ссылка на проект |
| `user_id` | `uuid` | NO | — | Ссылка на пользователя |
| `relative_path` | `text` | NO | — | Относительный путь от корня проекта (`COLLATE NOCASE` в SQLite DDL для Windows NTFS) |
| `content_hash_sha256`| `text` | NO | — | Хеш содержимого (`CHECK (length(content_hash_sha256) = 64)`) |
| `file_size_bytes`| `bigint` | NO | `0` | Физический размер файла в байтах |
| `ast_tree_type` | `text` | NO | — | Тип грамматики (`'typescript'`, `'rust'`, `'python'`, `'markdown'`, `'raw'`) |
| `total_chunks` | `integer` | NO | `0` | Количество сгенерированных семантических чанков |
| `is_ignored` | `boolean` | NO | `false` | Попадает ли в `.gitignore` или исключения |
| `status` | `text` | NO | `'pending'` | Статус (`CHECK (status IN ('pending', 'processing', 'done', 'failed'))`) |
| `error_message` | `text` | YES | `NULL` | Ошибка парсера при повреждении файла |
| `indexed_at` | `timestamptz` | YES | `NULL` | Время завершения последней индексации |
| `created_at` | `timestamptz` | NO | `now()` | Время первого обнаружения файла |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления записи |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка удаления файла с диска |

**Индексы:**
- `idx_indexed_files_path` — `(project_id, relative_path COLLATE NOCASE)` UNIQUE WHERE deleted_at IS NULL.
- `idx_indexed_files_status` — `(project_id, status)`.
- `idx_indexed_files_user` — `(user_id)`.

**Связи:**
- `project_id` → `projects.id` — логическая связь (в локальном SQLite хранится в `project.db`, целостность управляется DAL Tauri).
- `user_id` → `users.id` — логическая связь с пользователем (управляется DAL).

---

### `code_chunks`
Синтаксические фрагменты кода (функции, классы, интерфейсы, блоки типов), выделенные парсером Tree-Sitter с двойным ключом для совместимости с `sqlite-vec`.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `rowid_chunk` | `integer` | NO | `AUTOINCREMENT` | **Целочисленный 64-bit PK для модуля sqlite-vec (vec0)** |
| `id` | `uuid` | NO | `gen_random_uuid()` | Глобальный UUID чанка (для внешних связей и экспорта) |
| `file_id` | `uuid` | NO | — | Ссылка на индексируемый файл |
| `project_id` | `uuid` | NO | — | Ссылка на проект (денормализация для фильтрации) |
| `user_id` | `uuid` | NO | — | Пользователь |
| `chunk_index` | `integer` | NO | `0` | Порядковый номер чанка в рамках файла |
| `start_line` | `integer` | NO | — | Начальная строка в исходном файле (1-based) |
| `end_line` | `integer` | NO | — | Конечная строка в исходном файле |
| `node_type` | `text` | NO | — | Тип узла AST (`'function_declaration'`, `'class_declaration'`, `'interface'`, `'type_alias'`) |
| `identifier_name` | `text` | YES | `NULL` | Имя функции/класса/типа (`'calculateMargin'`) |
| `chunk_text` | `text` | NO | — | Исходный фрагмент с сигнатурой и телом |
| `token_count` | `integer` | NO | `0` | Количество токенов BPE токенизатора Qwen |
| `created_at` | `timestamptz` | NO | `now()` | Время создания чанка |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления чанка |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления (Soft delete) |

**Индексы:**
- `idx_code_chunks_uuid` — `(id)` UNIQUE.
- `idx_code_chunks_file_idx` — `(file_id, chunk_index)` UNIQUE WHERE deleted_at IS NULL.
- `idx_code_chunks_file_fk` — `(file_id)` (безусловный индекс для ускорения каскадного `ON DELETE CASCADE` в SQLite).
- `idx_code_chunks_identifier` — `(project_id, identifier_name)`.
- `idx_code_chunks_user` — `(user_id)`.

**Связи:**
- `file_id` → `indexed_files.id` (ON DELETE CASCADE)
- `project_id` → `projects.id` — логическая связь с проектом (управляется DAL).
- `user_id` → `users.id` — логическая связь с пользователем (управляется DAL).

---

### `chunk_embeddings`
Векторные представления семантических чанков кода для векторного поиска (KNN Cosine Similarity) через расширение `pgvector` (PostgreSQL) или `sqlite-vec` (локальная база).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ векторной записи |
| `chunk_id` | `uuid` | NO | — | Ссылка на глобальный UUID чанка |
| `chunk_rowid` | `integer` | NO | — | Ссылка на целочисленный `code_chunks.rowid_chunk` |
| `project_id` | `uuid` | NO | — | Ссылка на проект |
| `user_id` | `uuid` | NO | — | Ссылка на пользователя |
| `embedding` | `vector(768)`| NO | — | Вектор эмбеддинга (768 измерений модели `nomic-embed-text-v1.5`) |
| `model_version` | `text` | NO | `'nomic-embed-text-v1.5_q8_0'` | Название и версия модели эмбеддингов |
| `created_at` | `timestamptz` | NO | `now()` | Время вычисления эмбеддинга |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления вектора |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления |

**Индексы:**
- `idx_chunk_embeddings_hnsw` — `USING hnsw (embedding vector_cosine_ops)` (в PostgreSQL).
- `idx_chunk_embeddings_chunk` — `(chunk_id)` UNIQUE.
- `idx_chunk_embeddings_rowid` — `(chunk_rowid)` UNIQUE.
- `idx_chunk_embeddings_project` — `(project_id)` для фильтрации скоупа проекта.
- `idx_chunk_embeddings_user` — `(user_id)`.

**Спецификация виртуальной таблицы в SQLite (`sqlite-vec`):**
```sql
CREATE VIRTUAL TABLE vec_chunks USING vec0(
    chunk_id INTEGER PRIMARY KEY, -- связывается с code_chunks.rowid_chunk
    embedding float[768] distance_metric=cosine
);

-- 1. Триггер синхронизации векторов при физическом удалении чанка кода
CREATE TRIGGER IF NOT EXISTS trg_code_chunks_vec_sync AFTER DELETE ON code_chunks
BEGIN
    DELETE FROM vec_chunks WHERE chunk_id = old.rowid_chunk;
END;

-- 2. Триггер немедленной очистки вектора из vec0 при мягком удалении чанка (ADR-DB-006: защита от Vector Dilution)
CREATE TRIGGER IF NOT EXISTS trg_code_chunks_soft_delete
AFTER UPDATE OF deleted_at ON code_chunks
WHEN NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL
BEGIN
    DELETE FROM vec_chunks WHERE chunk_id = NEW.rowid_chunk;
END;

-- 3. Триггер каскадного мягкого удаления чанков при мягком удалении индексированного файла
CREATE TRIGGER IF NOT EXISTS trg_indexed_files_soft_delete
AFTER UPDATE OF deleted_at ON indexed_files
WHEN NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL
BEGIN
    UPDATE code_chunks SET deleted_at = NEW.deleted_at WHERE file_id = NEW.id;
END;
```

> **Политика защиты от Vector Dilution (ADR-DB-006):** В расширении `sqlite-vec` виртуальная таблица `vec0` выбирает фиксированное число $K$ ближайших векторов. Если бы удаленные чанки оставались в `vec0`, Top-K заполнился бы «мертвыми» векторами, а последующий SQL-фильтр отбросил бы их, возвращая пустой контекст (0 результатов). Благодаря триггерам `trg_code_chunks_soft_delete` и `trg_indexed_files_soft_delete` векторы удаленных файлов мгновенно вычищаются из `vec0`, гарантируя 100% свежесть и точность RAG-выдачи.

> **Политика батчинга векторизации и защиты от блокировок SQLite WAL (ADR-DB-008):** В фоновом воркере векторизации `llama-embedding-worker` нарезка и инсерт эмбеддингов выполняются порциями до $\le 16$ чанков в транзакции. Между батчами строго выдерживается нормативная пауза 10 мс (`tokio::time::sleep(Duration::from_millis(10))`), освобождающая блокировку записи и предотвращающая ошибку `SQLITE_BUSY` при одновременных операциях со стороны редактора Monaco или агента.

**Связи:**
- `chunk_id` → `code_chunks.id` (ON DELETE CASCADE)
- `chunk_rowid` → `code_chunks.rowid_chunk` (ON DELETE CASCADE)
- `project_id` → `projects.id` — логическая связь с проектом (управляется DAL).
- `user_id` → `users.id` — логическая связь с пользователем (управляется DAL).

---

### `rule_conflicts`
Журнал обнаруженных семантических коллизий и противоречий между правилами [FEAT-SCR06-014](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-014-rule-conflict-resolver/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ записи конфликта |
| `project_id` | `uuid` | NO | — | Ссылка на проект |
| `user_id` | `uuid` | NO | — | Пользователь / владелец правил |
| `rule_a_id` | `uuid` | NO | — | Ссылка на первое конфликтующее правило |
| `rule_b_id` | `uuid` | NO | — | Ссылка на второе конфликтующее правило |
| `conflict_type` | `text` | NO | `'direct_opposite'` | Тип (`CHECK (conflict_type IN ('direct_opposite', 'scope_overlap', 'priority_clash'))`) |
| `description` | `text` | NO | — | Детальное описание противоречия от ИИ |
| `suggested_resolution`| `text`| YES | `NULL` | Компромиссное решение по модели ТРИЗ |
| `resolution_status` | `text` | NO | `'pending'` | Статус (`CHECK (resolution_status IN ('pending', 'resolved', 'ignored'))`) |
| `resolved_by` | `uuid` | YES | `NULL` | Пользователь, подтвердивший решение |
| `resolved_at` | `timestamptz` | YES | `NULL` | Время разрешения коллизии |
| `created_at` | `timestamptz` | NO | `now()` | Время обнаружения конфликта |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления записи |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления |

**Индексы:**
- `idx_rule_conflicts_status` — `(project_id, resolution_status)`.
- `idx_rule_conflicts_pair` — `(rule_a_id, rule_b_id)` UNIQUE.
- `idx_rule_conflicts_rule_b` — `(rule_b_id)` (критично: устраняет Full Table Scan при поиске по второму правилу).
- `idx_rule_conflicts_resolved_by` — `(resolved_by)`.
- `idx_rule_conflicts_user` — `(user_id)`.

**Связи:**
- `rule_a_id` → `learned_rules.id` (ON DELETE CASCADE)
- `rule_b_id` → `learned_rules.id` (ON DELETE CASCADE)
- `resolved_by` → `users.id` (логический UUID в `project.db`; в PostgreSQL: ON DELETE SET NULL, в локальном SQLite: физический REFERENCES отсутствует, целостность управляется слоем DAL ядра).

---

### `episodic_memory_events`
Хроника эволюции базы знаний и регистрации событий обучения ассистента [FEAT-SCR06-015](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-015-episodic-memory-chronicle/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ события хроники |
| `project_id` | `uuid` | NO | — | Ссылка на проект |
| `user_id` | `uuid` | NO | — | Пользователь |
| `rule_id` | `uuid` | YES | `NULL` | Ссылка на затронутое правило |
| `session_id` | `uuid` | YES | `NULL` | Ссылка на диалог |
| `event_type` | `text` | NO | — | Тип (`CHECK (event_type IN ('rule_created', 'rule_applied', 'rule_rolled_back', 'rule_demoted', 'stale_detected'))`) |
| `details_json` | `jsonb` | NO | `'{}'` | Дополнительный контекст события |
| `created_at` | `timestamptz` | NO | `now()` | Время фиксации события |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления |

**Индексы:**
- `idx_episodic_events_timeline` — `(project_id, created_at DESC)`.
- `idx_episodic_events_rule` — `(rule_id, event_type)`.
- `idx_episodic_events_session` — `(session_id)`.
- `idx_episodic_events_user` — `(user_id)`.

**Связи:**
- `rule_id` → `learned_rules.id` (ON DELETE SET NULL)
- `session_id` → `chat_sessions.id` (ON DELETE SET NULL)
- `project_id` → `projects.id` — логическая связь с проектом (управляется DAL).
- `user_id` → `users.id` — логическая связь с пользователем (управляется DAL).
