# [FEAT-SCR04-005-SUB] Схема данных и движок хранения атомарных снимков

> Родительская фича: [← FEAT-SCR04-005: Движок создания атомарных снимков](./README.md)

---

## 1. Назначение (Purpose)
Детальная техническая спецификация подсистемы создания и компрессии снимков: структура реляционной базы SQLite `<project_root>/.localghost/project.db`, бинарный пайплайн сжатия Zstandard, алгоритм дифференциального сканирования рабочего каталога и Rust-интерфейсы Tauri Core для атомарного захвата состояния проекта.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `project_root`: абсолютный путь к открытому проекту (напр. `K:\Projects\BakeCost-Pro`).
  - `trigger_type`: `'AI_AGENT' | 'REVIEWER' | 'USER' | 'ROLLBACK_SAFETY'`.
  - `prompt_summary`: краткое описание (пользовательский текст или суммаризированный промпт нейросети).
  - `target_files`: список путей файлов, которые планируется изменить (для targeted snapshot) или `None` (для полного сканирования измененных файлов).
- **Выходные данные (Outputs):**
  - `CheckpointHeader`: метаданные созданного снимка (`id`, `created_at`, `total_files_changed`, `lines_added`, `lines_deleted`).
  - Физическая запись в `<project_root>/.localghost/project.db` (сжатые BLOB-блоки zstd в WAL-журнале).

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый алгоритм перехвата и создания снимка:
1. **Перехват вызова:** Приложение получает команду на изменение кода (через инлайн-промпт `Ctrl+K`, действие субагента или шорткат `Ctrl+Alt+S`).
2. **Проверка фильтров:** Сканируются целевые файлы. Исключаются пути, попадающие под правила `.gitignore` и захардкоженные каталоги исключений (`node_modules/`, `.git/`, `.localghost/`).
3. **Чтение и хеширование:** Считывается текущее содержимое файлов на диске, вычисляются контрольные суммы SHA-256.
4. **Zstandard-компрессия:** Тело каждого изменяемого файла сжимается потоковым кодеком `zstd::encode_all(reader, 3)`.
5. **Транзакция SQLite:** В единой ACID-транзакции вставляется заголовок чекпоинта и набор сжатых BLOB-версий файлов.
6. **Разрешение модификации:** Только после подтверждения коммита транзакции SQLite AI-агент получает разрешение применить правки к файловой системе.

### ASCII-диаграмма конвейера фиксации снимка:
```text
┌────────────────────────────────┐
│ Триггер: AI Prompt / Ctrl+Alt+S │
└───────────────┬────────────────┘
                │
                ▼
┌────────────────────────────────┐
│ Фильтрация путей (.gitignore,  │
│ исключение node_modules, .git) │
└───────────────┬────────────────┘
                │
                ▼
┌────────────────────────────────┐
│ Вычисление SHA-256 хешей и     │
│ подсчет дельты строк (+ / -)   │
└───────────────┬────────────────┘
                │
                ▼
┌────────────────────────────────┐
│ Zstandard сжатие (Level 3)     │
│ байтового содержимого файлов   │
└───────────────┬────────────────┘
                │
                ▼
┌────────────────────────────────┐
│ ⚙ Транзакция SQLite WAL:       │
│ INSERT INTO checkpoints & files│
└───────────────┬────────────────┘
                │
                ▼
       < Успешная запись? >──────────[НЕТ]──────────→ ┌──────────────────────────┐
                │                                     │ 🛑 Прерывание операции!  │
              [ДА]                                    │ Блокировка правок агента │
                │                                     └──────────────────────────┘
                ▼
┌────────────────────────────────┐
│ 🚀 Разрешение файловых правок  │
│ и отправка события в SCR-04    │
└────────────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и структуры данных

### 4.1. Схема базы данных SQLite (`<project_root>/.localghost/project.db`)
База открывается исключительно в режиме `PRAGMA journal_mode = WAL;` и `PRAGMA synchronous = NORMAL;`:

```sql
-- Таблица заголовков снимков (согласно DDL 02)
CREATE TABLE IF NOT EXISTS checkpoints (
    id TEXT PRIMARY KEY NOT NULL,          -- UUID v4
    project_id TEXT NOT NULL,              -- Хеш нормализованного пути проекта
    user_id TEXT NOT NULL,                 -- Владелец / пользователь
    parent_checkpoint_id TEXT,             -- Ссылка на родительский снимок (DAG-ветвление)
    checkpoint_code TEXT NOT NULL,         -- 'CHK-20261115-001'
    author_type TEXT NOT NULL CHECK(author_type IN ('AI_AGENT', 'REVIEWER', 'USER', 'ROLLBACK_SAFETY', 'EXTENSION_SNAPSHOT')),
    trigger_source TEXT NOT NULL DEFAULT 'ai_pair_pipeline',
    prompt_summary TEXT NOT NULL,          -- Краткое описание или промпт
    git_branch TEXT,                       -- Текущая Git-ветка на момент снимка
    git_commit_sha TEXT,                   -- Ближайший коммит Git HEAD
    total_files_changed INTEGER NOT NULL DEFAULT 1,  -- Количество затронутых файлов
    lines_added INTEGER NOT NULL DEFAULT 0,
    lines_deleted INTEGER NOT NULL DEFAULT 0,
    is_pinned INTEGER NOT NULL DEFAULT 0 CHECK(is_pinned IN (0, 1)),
    tags_json TEXT NOT NULL DEFAULT '[]',
    metadata_json TEXT DEFAULT '{}',       -- Доп. метрики (статус линтера, тестов)
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT                        -- Метка мягкого удаления
);

CREATE INDEX IF NOT EXISTS idx_checkpoints_created 
ON checkpoints (project_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_checkpoints_code
ON checkpoints (project_id, checkpoint_code) WHERE deleted_at IS NULL;

-- Таблица версий файлов со сжатыми данными (канонический DDL-02 v1.4)
CREATE TABLE IF NOT EXISTS checkpoint_files (
    id TEXT PRIMARY KEY NOT NULL,
    checkpoint_id TEXT NOT NULL REFERENCES checkpoints(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    file_path TEXT COLLATE NOCASE NOT NULL,
    change_type TEXT NOT NULL CHECK (change_type IN ('MODIFIED', 'CREATED', 'DELETED')),
    file_hash_sha256 TEXT CHECK (file_hash_sha256 IS NULL OR length(file_hash_sha256) = 64),
    content_blob BYTEA, -- сжатое Zstd L3 содержимое; NULL для CREATED-файлов или после zero-out ротации
    compressed_size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (compressed_size_bytes <= 52428800),
    uncompressed_size_bytes BIGINT NOT NULL DEFAULT 0,
    lines_added INTEGER NOT NULL DEFAULT 0,
    lines_deleted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (STRFTIME('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (STRFTIME('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_checkpoint_files_lookup 
ON checkpoint_files (checkpoint_id, file_path COLLATE NOCASE) WHERE deleted_at IS NULL;
```

### 4.2. Формат идентификатора чекпоинта:
`chk_{YYYYMMDD}_{HHMMSS}_{4_hex_symbols}`  
*Пример:* `chk_20261114_142810_a7f9` — обеспечивает естественную сортировку по времени и уникальность при параллельных вызовах.

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### Rust DTO структуры Tauri Core:
```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum AuthorType {
    AiAgent,
    Reviewer,
    User,
    RollbackSafety,
    ExtensionSnapshot,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CheckpointHeader {
    pub id: String,
    pub project_id: String,
    pub user_id: String,
    pub checkpoint_code: String,
    pub trigger_source: String,
    pub created_at: i64,
    pub author_type: AuthorType,
    pub prompt_summary: String,
    pub git_branch: Option<String>,
    pub git_commit_sha: Option<String>,
    pub total_files_changed: u32,
    pub lines_added: u32,
    pub lines_deleted: u32,
    pub is_pinned: bool,
    pub metadata_json: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileDelta {
    pub file_path: String,
    pub change_type: String, // MODIFIED, CREATED, DELETED
    pub file_hash_sha256: Option<String>,
    pub lines_added: u32,
    pub lines_deleted: u32,
}
```

### Tauri IPC Commands:
```rust
#[tauri::command]
pub async fn create_checkpoint(
    project_path: String,
    author_type: AuthorType,
    prompt_summary: String,
    target_files: Option<Vec<String>>,
) -> Result<CheckpointHeader, String>;

#[tauri::command]
pub async fn get_checkpoint_files(
    checkpoint_id: String,
) -> Result<Vec<FileDelta>, String>;
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код ошибки | Причина возникновения | Реакция интерфейса (UI) | Сценарий восстановления |
|---|---|---|---|
| `ERR_DISK_FULL` | Недостаточно свободного места на диске (<100 МБ) | Критическое модальное окно ошибки | Запуск очистки старых снимков ([FEAT-SCR04-010](../FEAT-SCR04-010-checkpoint-storage-retention/README.md)) |
| `ERR_FILE_LOCKED` | Файл удерживается внешним процессом Windows (Exclusive Lock) | Предупреждающий тост с именем файла | Ожидание 100 мс с повторной попыткой чтения |
| `ERR_DB_CORRUPTED` | Некорректное завершение работы ОС повредило WAL | Предложение пересоздать индекс базы | Экспорт целых снимков и `VACUUM INTO` новой базы |
| `ERR_FILE_TOO_LARGE` | Попытка сохранить бинарный файл >50 МБ | Предупреждение в логе снимка | Сохранение только метаданных файла без BLOB |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Удаленный файл):** Если действие агента удаляет файл, в `checkpoint_files` сохраняется его полное zstd-содержимое с типом `DELETED`. При будущем откате файл будет физически воссоздан на диске.
- **Кейс 2 (Новый файл):** Если агент создает совершенно новый файл, исходный BLOB пуст, а тип фиксируется как `CREATED`. При откате данный файл будет удален с диска.
- **Кейс 3 (Параллельные снимки):** Если две асинхронные задачи пытаются вызвать `create_checkpoint` одновременно, Rust Mutex сериализует транзакции SQLite, исключая состояние гонки (`SQLITE_BUSY`).
