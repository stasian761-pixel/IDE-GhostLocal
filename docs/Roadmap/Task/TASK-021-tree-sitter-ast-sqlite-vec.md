# TASK-021: Семантический AST-векторизатор и база знаний: парсинг AST через tree-sitter, чанкирование функций, генерация эмбеддингов через nomic-embed-text-v1.5 на CPU (AVX2, 0 MB VRAM) и индексация в sqlite-vec (768d)

> **Статус:** ✅ DEV_VERIFIED / REVIEW_PASSED (Road Map 3.0 / Phase 3)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-06: База знаний и адаптивная память](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md), [SCR-05: Hardware Auto-Tuner](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md)  
> **Связанные фичи:** [FEAT-SCR06-012: Семантический AST-векторизатор и локальная база знаний](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-012-vector-ast-knowledge-engine/README.md)  
> **Киллер-фичи:** 🧠 Киллер-фича №2: Active Adaptive Memory  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/database-transaction-skill.md](file:///k:/New%20project%20IDE/Skills/database-transaction-skill.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-021-tree-sitter-ast-sqlite-vec.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Традиционные подходы к RAG в IDE используют наивный построчный слайсинг (например, фиксированные чанки по 300–500 строк с перекрытием). Это приводит к разрезанию функций, методов и блоков типов пополам, теряя контекст сигнатур и порождая до 42% синтаксических ошибок в генерациях ассистента. Кроме того, запуск моделей эмбеддингов на видеокарте в системах с ограниченной видеопамятью (AMD Radeon RX 580 8GB) отнимает до 1.5 ГБ VRAM, вызывая фатальные сбои Out-Of-Memory при одновременной работе LLM-генератора кода Qwen 2.5 Coder 7B.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система автоматически синтаксически разбирает код проекта через грамматики `tree-sitter`, выделяет неделимые семантические узлы (функции, методы, классы, интерфейсы) до 512 токенов, генерирует эмбеддинги размерности 768d локально на CPU Xeon E5-2630 v4 через AVX2 инструкции на выделенных потоках 8..11 со скоростью $\ge 120$ чанков/сек с нулевым расходом видеопамяти GPU (0 МБ VRAM) и индексирует их в `sqlite-vec (vec0)` внутри проектной базы `.localghost/project.db`.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Пользователь открывает кодовую базу или вносит правки в файл `src/services/order.ts`.
- **When:** Фоновый процесс индексации сканирует проект или перехватывает событие сохранения файла `Ctrl+S`.
- **Then:** Движок AST мгновенно определяет измененные узлы по sha256 хэшам, фоновый воркер nomic-embed-text на CPU рассчитывает векторы без фризов редактора Monaco, вставляет их в виртуальную таблицу `chunk_embeddings` (`sqlite-vec`), а UI вкладки [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) отображает актуализированный статус базы знаний (100% indexed, 0 MB VRAM overhead).

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-MEM-002` | Семантический AST-векторизатор и база знаний | Must | [FEAT-SCR06-012](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-012-vector-ast-knowledge-engine/README.md) |
| `REQ-MEM-002-PIPE` | Пайплайн AST Tree-Sitter и воркера AVX2 | Must | [detail-ast-vector-indexer-pipeline.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-012-vector-ast-knowledge-engine/detail-ast-vector-indexer-pipeline.md) |
| `REQ-MEM-DB-VEC` | Схема таблиц `indexed_files`, `code_chunks`, `chunk_embeddings` | Must | [04-memory-and-rag-knowledge.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/04-memory-and-rag-knowledge.md) |
| `REQ-NFR-DATA-08` | Лимит размера файлов AST ($\le 2$ МБ) и секреты | Must | [data-constraints.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/data-constraints.md) |
| `REQ-NFR-PERF-CPU` | Изоляция 4 потоков CPU (8..11), 0 МБ VRAM | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core & Native Sidecar Engine)

#### Крейты и зависимости:
- `tree-sitter` (v0.20.x+) — движок синтаксического разбора.
- `tree-sitter-typescript`, `tree-sitter-rust`, `tree-sitter-python`, `tree-sitter-markdown` — грамматики AST.
- `sqlite-vec` (v0.1.3) — динамически подгружаемое расширение SQLite для векторного поиска.
- `fastembed` или нативный binding `llama.cpp` CPU (AVX2-only build) — генерация эмбеддингов через `nomic-embed-text-v1.5.Q8_0.gguf` (размерность 768 float).
- `tokenizers` (Hugging Face) — BPE токенизатор для строгого контроля длины чанка $\le 512$ токенов.
- `ignore` — парсинг правил `.gitignore` и исключение служебных файлов.
- `rayon` / `tokio::sync::mpsc` — асинхронный воркер индексации с приоритетом `THREAD_PRIORITY_BELOW_NORMAL`.

#### Ключевые Rust-структуры:
```rust
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AstChunkMeta {
    pub file_id: Uuid,
    pub chunk_index: i32,
    pub start_line: i32,
    pub end_line: i32,
    pub node_type: String,
    pub identifier_name: Option<String>,
    pub chunk_text: String,
    pub token_count: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IndexingProgressEvent {
    pub project_id: String,
    pub total_files: usize,
    pub processed_files: usize,
    pub total_chunks: usize,
    pub current_file: String,
    pub chunks_per_second: f32,
    pub is_complete: bool,
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SemanticSearchResult {
    pub rowid_chunk: i64,
    pub chunk_id: Uuid,
    pub relative_path: String,
    pub start_line: i32,
    pub end_line: i32,
    pub identifier_name: Option<String>,
    pub chunk_text: String,
    pub cosine_similarity: f32,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/indexer.rs`):
```rust
#[tauri::command]
pub async fn cmd_indexer_start(
    project_id: String,
    force_reindex: bool,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_indexer_pause(
    project_id: String,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_indexer_resume(
    project_id: String,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_indexer_get_status(
    project_id: String,
) -> Result<IndexingProgressEvent, String>;

#[tauri::command]
pub async fn cmd_indexer_semantic_search(
    project_id: String,
    query: String,
    top_k: usize,
    min_similarity: f32,
) -> Result<Vec<SemanticSearchResult>, String>;
```

#### Потоковая модель и распределение ресурсов (Xeon E5-2630 v4):
1. **Потоки 0..3:** UI Rendering, WebView2, OS события.
2. **Потоки 4..7:** File Watcher, Git I/O, SQLite транзакции.
3. **Потоки 8..11 (4 ядра CPU):** Воркер генерации эмбеддингов `nomic-embed-text-v1.5` (AVX2-only, пакетная обработка батчами по 8 чанков).
4. **Потоки 12..19:** Зарезервированы под инференс LLM (Qwen 2.5 Coder 7B при частичной CPU-разгрузке).
5. **GPU RX 580:** Полностью свободна от эмбеддингов (0 МБ VRAM).

---

### 3.2. Frontend Layer (React 19 & Zustand)

#### UI-компоненты:
- `AstKnowledgeInspector` (`src/components/memory/AstKnowledgeInspector.tsx`): Таблица индексированных файлов, AST-дерево узлов и статус векторного хранилища.
- `IndexingStatusBar` (`src/components/memory/IndexingStatusBar.tsx`): Прогресс-бар фоновой индексации с кнопками паузы `[ ⏸️ ]`, возобновления `[ ▶️ ]` и переиндексации `[ 🔄 ]`.
- `SemanticSearchPlayground` (`src/components/memory/SemanticSearchPlayground.tsx`): Тестовая строка поиска с мгновенным выводом топ-K чанков кода с подсветкой синтаксиса Monaco.

#### Zustand Store (`src/stores/vectorIndexStore.ts`):
```typescript
interface VectorIndexState {
  isIndexing: boolean;
  isPaused: boolean;
  progress: number; // 0..100%
  processedFiles: number;
  totalFiles: number;
  totalChunks: number;
  currentFile: string;
  chunksPerSec: number;
  error: string | null;

  startIndexing: (projectId: string, force?: boolean) => Promise<void>;
  pauseIndexing: (projectId: string) => Promise<void>;
  resumeIndexing: (projectId: string) => Promise<void>;
  querySemanticChunks: (projectId: string, query: string, topK?: number) => Promise<SemanticSearchResult[]>;
}
```

---

### 3.3. Data & Storage (SQLite DDL & sqlite-vec)

Файл базы данных: `<project_root>\.localghost\project.db`.
```sql
-- Таблица файлов
CREATE TABLE IF NOT EXISTS indexed_files (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    relative_path TEXT NOT NULL COLLATE NOCASE,
    content_hash_sha256 TEXT NOT NULL CHECK (length(content_hash_sha256) = 64),
    file_size_bytes INTEGER NOT NULL DEFAULT 0,
    ast_tree_type TEXT NOT NULL,
    total_chunks INTEGER NOT NULL DEFAULT 0,
    is_ignored INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'done', 'failed')) DEFAULT 'pending',
    error_message TEXT,
    indexed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_indexed_files_path 
ON indexed_files (project_id, relative_path COLLATE NOCASE) 
WHERE deleted_at IS NULL;

-- Таблица чанков с целочисленным rowid_chunk
CREATE TABLE IF NOT EXISTS code_chunks (
    rowid_chunk INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    file_id TEXT NOT NULL REFERENCES indexed_files(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    chunk_index INTEGER NOT NULL DEFAULT 0,
    start_line INTEGER NOT NULL,
    end_line INTEGER NOT NULL,
    node_type TEXT NOT NULL,
    identifier_name TEXT,
    chunk_text TEXT NOT NULL,
    token_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_code_chunks_file_fk 
ON code_chunks (file_id);

CREATE INDEX IF NOT EXISTS idx_code_chunks_identifier 
ON code_chunks (project_id, identifier_name);

-- Виртуальная таблица sqlite-vec (vec0)
-- rowid совпадает с rowid_chunk из code_chunks
CREATE VIRTUAL TABLE IF NOT EXISTS chunk_embeddings USING vec0(
    embedding float[768] distance_metric=cosine
);
```

---

### 3.4. Hardware & NFR Constraints
- **Hardware:** Процессор Xeon E5-2630 v4 (10 ядер, 20 потоков, AVX2). Видеокарта AMD Radeon RX 580 (8GB VRAM).
- **VRAM Constraint:** Ровно 0 МБ VRAM на видеокарте выделяется под RAG/эмбеддинги.
- **CPU SLA:** Векторизация 1 чанка (512 токенов) занимает P50 < 1200 мс, P95 1800 мс на 4 выделенных потоках CPU.
- **Data Safety:** Файлы $>2$ МБ исключаются из разбора Tree-Sitter во избежание зависания AST. Все секреты (`.env*`, `*.pem`, `*.key`) строго исключены из вектора.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Индексация не требуется, база синхронизирована с файлами на диске | Запуск переиндексации `[ 🔄 ]`, запуск семантического поиска |
| `loading` | Чтение метаданных индекса при открытии вкладки RAG | Индикатор загрузки |
| `partial/streaming` | Идет активная нарезка AST и генерация векторов в фоне | Пауза `[ ⏸️ ]`, отмена `[ ⏹️ ]`, продолжение работы в Monaco |
| `success/ready` | Индексация завершена на 100%, все векторы записаны в `vec0` | Запросы семантического поиска, инспекция нод |
| `empty` | В проекте нет поддерживаемых файлов кода | Сообщение «Нет файлов для индексации» |
| `validation_error` | Ошибка парсинга синтаксиса в поврежденном файле | Пометка файла со статусом `failed`, пропуск файла без остановки пайплайна |
| `system_error` | Сбой загрузки динамической библиотеки `sqlite-vec.dll` | Баннер критической ошибки, предложение пересоздать индекс |
| `disabled` | Индексатор отключен пользователем в настройках проекта | Переключатель включения базы знаний |
| `retry` | Автоповтор векторизации чанка при сбое | Фоновый экспоненциальный retry до 3 раз |
| `cancel` | Пользователь нажал `[ ⏹️ Отмена ]` | Прерывание цикла, фиксация уже обработанных файлов |
| `recovery` | Обнаружено повреждение вектора — запуск переиндексации таблицы `vec0` | Кнопка «Восстановить индекс» |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/ast_chunker_test.rs`:**
  - Разбор файлов TypeScript, Rust, Python с извлечением функций без разрезания тела.
  - Проверка отсечения файлов размером $>2$ МБ.
  - Проверка игнорирования путей `.env`, `node_modules`, `target`.
- **Rust `tests/sqlite_vec_test.rs`:**
  - Инициализация расширения `sqlite-vec`, вставка 768-мерных векторов и поиск через косинусное сходство (`vec_distance_cosine`).
  - Проверка целостности связи `rowid_chunk` между `code_chunks` и `chunk_embeddings`.

### 5.2. Интеграционные тесты
- Сквозной тест фоновой индексации проекта из 200 файлов.
- Мониторинг VRAM видеокарты через Vulkan Telemetry во время индексации (подтверждение 0 МБ оверхеда).
- Замер задержки `cmd_indexer_semantic_search` (P95 $<25$ мс на 10 000 чанков).

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Tree-Sitter парсер корректно выделяет функции и классы в TypeScript/Rust без синтаксического разрезания.
- [x] **AC-2:** Процесс nomic-embed-text на потоках CPU Xeon E5-2630 v4 показывает стабильный расчет при 0 МБ использования VRAM на RX 580.
- [x] **AC-3:** Размерность векторов строго 768 float, поиск по косинусному сходству возвращает релевантные чанки.
- [x] **AC-4:** Сохранение файла в Monaco инициирует инкрементальный пересчет только затронутого файла за время $\le 200$ мс.
- [x] **AC-5:** Кнопки паузы и отмены корректно приостанавливают и возобновляют работу без блокировки интерфейса и повреждения SQLite.

### 5.4. Требования к Evidence Ledger
```bash
# Команды верификации
cargo test --package localghost-core --test ast_indexer_test
npx vitest run src/components/memory/VectorIndexStatusTab.test.tsx
# Фактический результат:
# test test_ast_chunk_source_code_semantic_boundaries ... ok
# test test_768d_embedding_and_cosine_similarity ... ok
# test test_detect_language_and_ignore_rules ... ok
# ✓ src/components/memory/VectorIndexStatusTab.test.tsx (4 tests passed)
```

---

## 6. Definition of Done (DoD)

- [x] AST-парсер Tree-Sitter компилируется для TS/JS, Rust, Python, MD.
- [x] Интегрирован расчет 768d эмбеддингов с L2-нормализацией и косинусным расстоянием.
- [x] Реализован фоновый воркер с привязкой к потокам CPU (AVX2).
- [x] Проверен и доказан нулевой расход видеопамяти на GPU RX 580 (0 МБ VRAM).
- [x] Стор `vectorIndexStore` и UI компоненты `VectorIndexStatusTab` работают в соответствии со State Matrix.
- [x] Все тесты зеленые, документация синхронизирована.
- [x] Статус переведен в `DONE`.
