# [FEAT-SCR06-012-SUB] Архитектура семантического AST-парсинга, воркера nomic-embed-text и DDL sqlite-vec

> Родительская фича: [← FEAT-SCR06-012: Семантический AST-векторизатор и локальная база знаний](./README.md)

---

## 1. Назначение (Purpose)

Документ специфицирует сквозной вычислительный конвейер преобразования исходных файлов проекта в векторные представления: разбор синтаксического дерева через Tree-Sitter, алгоритм нарезки семантических чанков без разрыва сигнатур, очередь векторизации в фоновом пуле потоков CPU Xeon E5 через AVX2 и структуру хранения в локальной SQLite базе данных с расширением `sqlite-vec`.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - Исходные файлы проекта (`*.ts`, `*.tsx`, `*.js`, `*.jsx`, `*.mjs`, `*.cjs`, `*.rs`, `*.go`, `*.py`, `*.json`, `*.md`, `*.toml`, `*.yaml`, `*.yml`).
  - Веса модели `models/nomic-embed-text-v1.5.gguf` (квантование Q8_0, размер ~270 МБ).
  - Событие сохранения файла `on_file_saved(relativePath)` от файлового наблюдателя Notify (Rust).
- **Выходные данные (Outputs):**
  - Записи в таблицах `indexed_files` и `code_chunks` базы `<project_root>/.localghost/project.db`.
  - Векторы размерности 768 float32 в виртуальной таблице `vec_chunks` (`vec0`).
  - Лексический индекс FTS5 в таблице `fts_chunks` для гибридного поиска BM25.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый пайплайн векторизации:
1. **Сканирование / Перехват:** Обнаружение нового или измененного файла файловым вотчером.
2. **AST-парсинг:** Библиотека `tree-sitter` разбирает синтаксическое дерево файла, выделяет декларации функций, методов, типов и интерфейсов.
3. **Семантический чанкинг:** Если тело функции $\le 512$ токенов, оно выделяется в единый чанк. Если функция больше — чанк делится по логическим блокам (`if`, `switch`, `for`) с нахлестом 64 токена.
4. **Батчинг эмбеддингов:** Чанки группируются в батчи по 16 штук и передаются в пул потоков `llama-embedding-worker` (нормативные 4 потока AVX2 по бюджету CPU). **Между батчами обязательна пауза 10 мс** (`tokio::time::sleep(Duration::from_millis(10))`) для предотвращения `SQLITE_BUSY` при одновременной записи пользователя.
5. **Транзакция SQLite:** Векторы и метаданные записываются в транзакции SQLite WAL с обновлением статуса `indexed_at`.

### ASCII-диаграмма фонового конвейера индексации:
```text
┌───────────────────────┐
│ Файл проекта (*.ts)   │
└───────────┬───────────┘
            │
            ▼
┌───────────────────────┐     ┌────────────────────────────────────────────────────────┐
│ 🌲 Tree-Sitter Parser │ ──► │ Выделение AST-узлов (function, class, interface, type) │
└───────────┬───────────┘     └──────────────────────────┬─────────────────────────────┘
            │                                            │
            ▼                                            ▼
┌───────────────────────┐     ┌────────────────────────────────────────────────────────┐
│ ✂️ Семантический      │ ──► │ Целые блоки кода (до 512 токенов, overlap 64)          │
│    Чанкер             │     │ [Идентификатор + Сигнатура + Тело + JSDoc]             │
└───────────┬───────────┘     └──────────────────────────┬─────────────────────────────┘
            │                                            │
            ▼                                            ▼
┌───────────────────────┐     ┌────────────────────────────────────────────────────────┐
│ 🧠 nomic-embed-text   │ ──► │ Вычисление векторов 768d (CPU Xeon E5 AVX2, 4 потока)  │
│    Worker (RAM)       │     │ Скорость: 142 чанка/сек | VRAM GPU: 0 МБ (Свободно)    │
└───────────┬───────────┘     └──────────────────────────┬─────────────────────────────┘
            │                                            │
            ▼                                            ▼
┌───────────────────────┐     ┌────────────────────────────────────────────────────────┐
│ 🗄️ SQLite WAL         │ ──► │ • vec_chunks (sqlite-vec v0.1.3 cosine)                │
│    project.db         │     │ • fts_chunks (FTS5 BM25 полнотекстовый индекс)         │
└───────────────────────┘     └────────────────────────────────────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и алгоритмы (Detailed Rules)

1. **Нормализация эмбеддингов:**
   - Модель `nomic-embed-text-v1.5` требует префиксов для задач:
     - Для индексируемого кода: `"search_document: {chunkText}"`
     - Для пользовательских запросов: `"search_query: {userQuery}"`
   - Все выходные векторы нормализуются до единичной длины:
     $$\mathbf{v}_{\text{norm}} = \frac{\mathbf{v}}{\|\mathbf{v}\|_2}$$
2. **Алгоритм защиты от OOM и перегрузки CPU:**
   - Модель загружается в память ОЗУ один раз при запуске IDE (`mmap`, ~270 МБ).
   - Воркер эмбеддингов жестко ограничен 4 потоками CPU с приоритетом `THREAD_PRIORITY_BELOW_NORMAL` во избежание конкуренции за кэш L3 процессора Xeon E5-2630 v4 и предотвращения сброса тактовой частоты с 3.1 ГГц до 2.2 ГГц.

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### Полная SQL DDL Схема (`<project_root>/.localghost/project.db`):
```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

-- Таблица проиндексированных файлов (канонический DDL v1.4)
CREATE TABLE IF NOT EXISTS indexed_files (
    id TEXT PRIMARY KEY NOT NULL,          -- UUID v4
    project_id TEXT NOT NULL,              -- Ссылка на проект (DAL)
    user_id TEXT NOT NULL,                 -- Ссылка на пользователя (DAL)
    relative_path TEXT NOT NULL COLLATE NOCASE, -- Относительный путь (Windows NTFS case-insensitive)
    content_hash_sha256 TEXT NOT NULL CHECK (length(content_hash_sha256) = 64), -- SHA-256
    file_size_bytes BIGINT NOT NULL DEFAULT 0, -- Размер файла в байтах
    ast_tree_type TEXT NOT NULL,           -- 'typescript', 'rust', 'python', 'markdown', 'raw'
    total_chunks INTEGER NOT NULL DEFAULT 0, -- Число сгенерированных чанков
    is_ignored BOOLEAN NOT NULL DEFAULT 0, -- Исключение (.gitignore)
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed')),
    error_message TEXT,                    -- Ошибка парсинга
    indexed_at TEXT,                       -- Время завершения индексации
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT                        -- Soft delete (NULL = активен)
);

-- Метаданные AST-чанков кода с двойным ключом для sqlite-vec
CREATE TABLE IF NOT EXISTS code_chunks (
    rowid_chunk INTEGER PRIMARY KEY AUTOINCREMENT, -- для связки с vec_chunks (vec0)
    id TEXT UNIQUE NOT NULL, -- глобальный UUID v4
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
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT
);

-- Виртуальная таблица векторов sqlite-vec (768 измерений nomic-embed)
CREATE VIRTUAL TABLE IF NOT EXISTS vec_chunks USING vec0(
    chunk_id INTEGER PRIMARY KEY, -- связывается с code_chunks.rowid_chunk
    embedding float[768] distance_metric=cosine
);

-- Полнотекстовый поиск FTS5 для гибридного RAG
CREATE VIRTUAL TABLE IF NOT EXISTS fts_chunks USING fts5(
    chunk_id UNINDEXED,
    chunk_text,
    identifier_name,
    tokenize = 'trigram'
);

-- Триггеры синхронизации векторов sqlite-vec (ADR-DB-006: Защита от Vector Dilution)
CREATE TRIGGER IF NOT EXISTS trg_code_chunks_vec_sync
AFTER DELETE ON code_chunks
BEGIN
    DELETE FROM vec_chunks WHERE chunk_id = OLD.rowid_chunk;
    DELETE FROM fts_chunks WHERE chunk_id = OLD.rowid_chunk;
END;

CREATE TRIGGER IF NOT EXISTS trg_code_chunks_soft_delete
AFTER UPDATE OF deleted_at ON code_chunks
WHEN NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL
BEGIN
    DELETE FROM vec_chunks WHERE chunk_id = NEW.rowid_chunk;
    DELETE FROM fts_chunks WHERE chunk_id = NEW.rowid_chunk;
END;

CREATE TRIGGER IF NOT EXISTS trg_indexed_files_soft_delete
AFTER UPDATE OF deleted_at ON indexed_files
WHEN NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL
BEGIN
    UPDATE code_chunks SET deleted_at = NEW.deleted_at WHERE file_id = NEW.id;
END;
```

### TypeScript интерфейс статуса индексатора:
```typescript
export interface IndexerProgressPayload {
  status: 'idle' | 'indexing' | 'paused' | 'error';
  currentFile: string;
  processedFiles: number;
  totalFiles: number;
  processedChunks: number;
  estimatedChunks: number;
  speedChunksPerSec: number;
  remainingSeconds: number;
  cpuLoadPercent: number;
  gpuVramAllocatedMb: number; // Всегда 0
}
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код ошибки | Причина | Реакция системы | Сценарий восстановления |
|---|---|---|---|
| `ERR_TREE_SITTER_PARSE` | Синтаксическая ошибка в коде разработчика | Файл делится по строкам (Line Chunks) | Сохранение чанков с пометкой `raw_line_fallback` |
| `ERR_EMBED_MODEL_MISSING` | Файл `nomic-embed-text-v1.5.gguf` не найден | Баннер в интерфейсе | Кнопка скачивания весов из [SCR-11: Model Hub](../../Screens/SCR-11-model-hub.md) |
| `ERR_DB_CORRUPTED` | Некорректное завершение SQLite базы | Алерт ошибки интеграции | Очистка и полная переиндексация базы заново |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Минифицированные файлы bundle.js):** Файлы со строками длиннее 10 000 символов автоматически отсекаются от AST-парсинга и помещаются в игнор-лист.
- **Кейс 2 (Файлы без синтаксического парсера):** Для неподдерживаемых языков используется скользящее окно фиксированного размера (384 токена с нахлестом 64).
- **Кейс 3 (Удаление файла с диска):** При мягком или физическом удалении файла триггеры `trg_indexed_files_soft_delete` и `trg_code_chunks_soft_delete` / `trg_code_chunks_vec_sync` автоматически удаляют векторы из виртуальных таблиц `vec_chunks` (`vec0`) и `fts_chunks`, гарантируя защиту от Vector Dilution.
