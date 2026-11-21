# TASK-004: Архитектура консолидированных баз данных: глобальная app_state.db и локальная <project>/.localghost/project.db (36 таблиц, rusqlite WAL mode, sqlite-vec, zstd)

> **Статус:** ✅ DEV_VERIFIED / REVIEW_PASSED (Road Map 3.0 / Phase 0 — Storage Foundation)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** Поддержка данных для всех экранов [SCR-01 .. SCR-13](file:///k:/New%20project%20IDE/docs/Screens/README.md)  
> **Связанные фичи:** Все фичи [FEAT-001 .. FEAT-028](file:///k:/New%20project%20IDE/docs/Features/README.md), [FEAT-SCR04-005: Atomic Snapshot Engine](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-005-atomic-snapshot-engine/README.md), [FEAT-SCR06-012: Vector AST Knowledge Engine](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-012-vector-ast-knowledge-engine/README.md)  
> **Киллер-фичи:** 🧠 Киллер-фича №2: Active Adaptive Memory (`sqlite-vec`), ⏱️ Киллер-фича №4: Atomic Checkpoint & Instant Rollback (`zstd`)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/database-transaction-skill.md](file:///k:/New%20project%20IDE/Skills/database-transaction-skill.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-004-consolidated-storage-sqlite.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
При разработке сложных оффлайн-приложений разработчики часто сталкиваются с двумя крайностями организации данных: либо хранением всех проектов в единой централизованной базе данных (что делает невозможным перенос проекта на другой ПК или его версионирование через Git), либо разделением данных на десятки разрозненных JSON-файлов (что приводит к потере транзакционности ACID, повреждению данных при сбоях питания и медленному поиску). Кроме того, попытка использовать единую SQLite-базу с внешними ключами между проектными и глобальными данными натыкается на фундаментальное ограничение SQLite: отсутствие нативной поддержки cross-database foreign keys.

### Формула Идеального Конечного Результата (ИКР / IFR)
Разделение данных на два изолированных уровня: глобальный `%APPDATA%\LocalGhost\app_state.db` (17 таблиц) и проектный `<project>\.localghost\project.db` (19 таблиц), работающих в высокопроизводительном режиме **SQLite WAL** с мгновенным откликом ($\le 2$ мс), встроенным векторным поиском **sqlite-vec** (768d float32) и потоковым сжатием BLOB-слепков через **Zstd Level 3**, с гарантией 100% целостности ACID и нулевой вероятности повреждения данных при аварийном завершении ОС.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Пользователь открывает рабочий проект в LocalGhost IDE впервые или переключается между проектами.
- **When:** Система инициализирует подключение к хранилищам данных.
- **Then:** Ядро Rust автоматически проверяет схему, накатывает недостающие миграции из таблицы `schema_migrations`, подключает динамическое расширение `sqlite-vec` на процессоре Xeon (AVX2), включает режим `PRAGMA journal_mode = WAL` и `PRAGMA busy_timeout = 5000`, предоставляя приложению возможность выполнять параллельное чтение и запись без блокировок интерфейса.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-DATA-001` | Двухуровневая консолидированная архитектура баз данных | Must | [Data Base README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) |
| `REQ-DATA-002` | Настройка режима SQLite WAL, Synchronous Normal, Busy Timeout | Must | [data-constraints.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/data-constraints.md) |
| `REQ-DATA-003` | Интеграция расширения sqlite-vec для векторного поиска | Must | [04-memory-and-rag-knowledge.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/04-memory-and-rag-knowledge.md) |
| `REQ-DATA-004` | Сжатие бинарных слепков файлов через Zstd (Level 3) | Must | [02-checkpoints-and-rollback.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/02-checkpoints-and-rollback.md) |
| `REQ-DATA-005` | Сквозная система миграций версий схемы (`schema_migrations`) | Must | [reliability.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/reliability.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Storage Engine & rusqlite Pool)

#### Крейты и зависимости:
```toml
[dependencies]
rusqlite = { version = "0.32", features = ["bundled", "blob", "uuid", "chrono", "functions"] }
r2d2 = "0.8"
r2d2_sqlite = "0.25"
zstd = "0.13"
uuid = { version = "1.10", features = ["v4"] }
chrono = { version = "0.4", features = ["serde"] }
parking_lot = "0.12"
thiserror = "1.0"
tracing = "0.1"
```

#### Менеджер подключений баз данных (`src-tauri/src/storage/db_manager.rs`):
```rust
use std::path::{Path, PathBuf};
use std::sync::Arc;
use r2d2::Pool;
use r2d2_sqlite::SqliteConnectionManager;
use rusqlite::{Connection, OpenFlags};
use parking_lot::RwLock;

pub struct DatabaseManager {
    global_pool: Pool<SqliteConnectionManager>,
    active_project_pool: Arc<RwLock<Option<Pool<SqliteConnectionManager>>>>,
    app_data_dir: PathBuf,
}

impl DatabaseManager {
    pub fn init(app_data_dir: PathBuf) -> Result<Self, String> {
        std::fs::create_dir_all(&app_data_dir).map_err(|e| e.to_string())?;
        let global_db_path = app_data_dir.join("app_state.db");

        let manager = SqliteConnectionManager::file(&global_db_path)
            .with_flags(OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE)
            .with_init(|c| {
                c.execute_batch("
                    PRAGMA journal_mode = WAL;
                    PRAGMA synchronous = NORMAL;
                    PRAGMA foreign_keys = ON;
                    PRAGMA busy_timeout = 5000;
                    PRAGMA temp_store = MEMORY;
                    PRAGMA cache_size = -64000; -- 64 МБ кэша
                ")
            });

        let pool = Pool::builder()
            .max_size(8)
            .build(manager)
            .map_err(|e| format!("Не удалось инициализировать пул app_state.db: {}", e))?;

        // Запуск миграций глобальной базы
        let mut conn = pool.get().map_err(|e| e.to_string())?;
        crate::storage::migrations::apply_global_migrations(&mut conn)?;

        Ok(Self {
            global_pool: pool,
            active_project_pool: Arc::new(RwLock::new(None)),
            app_data_dir,
        })
    }

    pub fn attach_project(&self, project_dir: &Path) -> Result<(), String> {
        let localghost_dir = project_dir.join(".localghost");
        std::fs::create_dir_all(&localghost_dir).map_err(|e| e.to_string())?;
        let project_db_path = localghost_dir.join("project.db");

        let manager = SqliteConnectionManager::file(&project_db_path)
            .with_flags(OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE)
            .with_init(|c| {
                // Загрузка расширения sqlite-vec для векторного RAG
                unsafe {
                    c.load_extension_enable()?;
                    // Загрузка sqlite_vec
                    c.load_extension("sqlite_vec", None)?;
                    c.load_extension_disable()?;
                }
                c.execute_batch("
                    PRAGMA journal_mode = WAL;
                    PRAGMA synchronous = NORMAL;
                    PRAGMA foreign_keys = ON;
                    PRAGMA busy_timeout = 5000;
                    PRAGMA temp_store = MEMORY;
                    PRAGMA cache_size = -128000; -- 128 МБ кэша для эмбеддингов
                ")
            });

        let pool = Pool::builder()
            .max_size(12)
            .build(manager)
            .map_err(|e| format!("Не удалось инициализировать пул project.db: {}", e))?;

        let mut conn = pool.get().map_err(|e| e.to_string())?;
        crate::storage::migrations::apply_project_migrations(&mut conn)?;

        let mut lock = self.active_project_pool.write();
        *lock = Some(pool);

        Ok(())
    }

    pub fn get_global_conn(&self) -> Result<r2d2::PooledConnection<SqliteConnectionManager>, String> {
        self.global_pool.get().map_err(|e| format!("Ошибка получения global_conn: {}", e))
    }

    pub fn get_project_conn(&self) -> Result<r2d2::PooledConnection<SqliteConnectionManager>, String> {
        let lock = self.active_project_pool.read();
        match &*lock {
            Some(pool) => pool.get().map_err(|e| format!("Ошибка получения project_conn: {}", e)),
            None => Err("Проект не открыт, project.db недоступна".to_string()),
        }
    }
}
```

#### Модуль сжатия Zstandard (`src-tauri/src/storage/zstd_engine.rs`):
```rust
use std::io::{Read, Write};

pub struct ZstdCompressionEngine;

impl ZstdCompressionEngine {
    /// Сжатие данных с уровнем компрессии 3 (оптимальный баланс скорость/размер)
    pub fn compress(data: &[u8]) -> Result<Vec<u8>, String> {
        zstd::encode_all(data, 3).map_err(|e| format!("Ошибка Zstd сжатия: {}", e))
    }

    /// Распаковка сжатого BLOB-слепка
    pub fn decompress(compressed_data: &[u8]) -> Result<Vec<u8>, String> {
        zstd::decode_all(compressed_data).map_err(|e| format!("Ошибка Zstd распаковки: {}", e))
    }
}
```

---

### 3.2. Data & Storage (Сводная структура 36 таблиц)

```
┌────────────────────────────────────────────────────────────────────────┐
│                   ГЛОБАЛЬНАЯ БАЗА (app_state.db)                       │
│  1. users                    10. download_chunks                       │
│  2. app_settings             11. installed_extensions                  │
│  3. custom_keybindings       12. extension_audit_logs                  │
│  4. project_templates        13. ai_skills                             │
│  5. kickstart_presets        14. mcp_servers                           │
│  6. projects                 15. mcp_tools                             │
│  7. hardware_profiles        16. usage_events                          │
│  8. model_registry           17. usage_daily_aggregates                │
│  9. download_tasks                                                     │
├────────────────────────────────────────────────────────────────────────┤
│                   ПРОЕКТНАЯ БАЗА (project.db)                          │
│  18. workspace_settings      28. code_chunks                           │
│  19. workspace_ui_sessions   29. chunk_embeddings (sqlite-vec vec0)   │
│  20. git_project_configs     30. rule_conflicts                        │
│  21. checkpoints             31. episodic_memory_events                │
│  22. checkpoint_files        32. debug_breakpoints                     │
│  23. rollback_events         33. debug_launch_configs                  │
│  24. chat_sessions           34. debug_watch_expressions               │
│  25. agent_messages          35. ai_crash_diagnostics                  │
│  26. subagent_runs           36. schema_migrations                     │
│  27. learned_rules                                                     │
└────────────────────────────────────────────────────────────────────────┘
```

#### Векторная таблица эмбеддингов (`sqlite-vec`):
```sql
CREATE VIRTUAL TABLE IF NOT EXISTS vec_code_chunks USING vec0(
    chunk_rowid INTEGER PRIMARY KEY,
    embedding float[768]
);

-- Триггер автоматической каскадной очистки векторов при удалении чанка кода
CREATE TRIGGER IF NOT EXISTS trg_code_chunks_vec_sync
AFTER UPDATE OF deleted_at ON code_chunks
WHEN NEW.deleted_at IS NOT NULL
BEGIN
    DELETE FROM vec_code_chunks WHERE chunk_rowid = NEW.rowid_chunk;
END;
```

---

### 3.3. Hardware & NFR Constraints
- **Задержки:** Запросы по индексу SQLite WAL $\le 2$ мс. Пакетная запись (batch insert) до 10 000 строк $\le 120$ мс в рамках одной транзакции.
- **Векторный поиск:** Извлечение Top-5 релевантных векторов из базы 50 000 чанков на процессоре Xeon AVX2 занимает $\le 6$ мс.
- **Сжатие Zstd:** Скорость сжатия слепков файлов $\ge 250$ МБ/с на ядро, распаковка $\ge 800$ МБ/с. Коэффициент сжатия для исходного кода: $3.5\times$ – $4.8\times$.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Базы подключены, пулы готовы, операции завершены | Любые операции с данными в IDE |
| `loading` | Накатывание миграций схемы при открытии проекта | Индикатор загрузки «Обновление схемы данных...» |
| `partial/streaming` | Фоновое индексирование и сохранение векторных чанков | Продолжение редактирования кода |
| `success/ready` | Данные успешно зафиксированы в SQLite WAL | Отображение актуальных данных |
| `empty` | База только что создана, таблицы пусты | Автоматическая вставка профилей по умолчанию |
| `validation_error` | Нарушение CHECK-констрейнта или ограничений схемы | Откат транзакции, уведомление с описанием ошибки |
| `system_error` | Ошибка блокировки `SQLITE_BUSY` (таймаут $>5000$ мс) | Показ модалки с кнопкой «Сбросить блокировку» |
| `disabled` | Доступ к `project.db` невозможен без открытого проекта | Состояние ожидания открытия папки |
| `retry` | Автоповтор транзакции при коллизии параллельной записи | Незаметный для пользователя повтор в фоне |
| `cancel` | Пользователь прервал операцию длительного экспорта | Откат транзакции `ROLLBACK` |
| `recovery` | Автоматическое восстановление WAL-журнала после сбоя питания | Самовосстановление SQLite при открытии коннекта |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты
- **Rust `tests/database_migration_test.rs`:**
  - Создание чистой базы в памяти (`:memory:`) и накат всех 36 таблиц.
  - Проверка целостности всех внешних ключей `FOREIGN KEY` и CHECK-констрейнтов.
  - Тест сжатия и распаковки Zstd: сравнение исходного байтового массива с распакованным (`assert_eq!`).
- **Rust `tests/sqlite_vec_extension_test.rs`:**
  - Вставка 100 синтетических векторов 768d в `vec_code_chunks`.
  - Поиск KNN с расстоянием `L2` и верификация точности сортировки.

### 5.2. Интеграционные тесты
- Проверка конкурентной записи из 8 потоков: выполнение 1000 транзакций без ошибок `SQLITE_BUSY`.
- Тест устойчивости к сбоям: принудительное прерывание процесса посреди транзакции записи чекпоинта и верификация консистентности после повторного открытия.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Глобальная база `app_state.db` и проектная `project.db` успешно инициализируются с параметром `journal_mode = WAL`.
- [ ] **AC-2:** Все 36 таблиц создаются со строгой схемой, первичными ключами UUID и полями `created_at`/`updated_at`.
- [ ] **AC-3:** Расширение `sqlite-vec` успешно загружается и выполняет KNN-поиск на процессоре Xeon (AVX2).
- [ ] **AC-4:** Модуль Zstd сжимает текстовые файлы со скоростью $\ge 200$ МБ/с и степенью сжатия не менее $3\times$.

### 5.4. Требования к Evidence Ledger
```powershell
# Команды проверки
cargo test --package localghost-core --test database_migration_test
cargo test --package localghost-core --test sqlite_vec_extension_test
# Ожидаемый вывод:
# test database_migration_test ... ok (applied 36 tables in 28ms)
# test sqlite_vec_extension_test ... ok (KNN search 100 vectors in 1.4ms)
```

---

## 6. Definition of Done (DoD)

- [ ] Модуль `DatabaseManager` реализован с использованием пула `r2d2` и параметров оптимизации WAL.
- [ ] Скрипты DDL всех 36 таблиц внедрены и проверены на отсутствие синтаксических ошибок.
- [ ] Бинарник `sqlite-vec` скомпилирован и включен в дистрибутив десктопного ядра.
- [ ] Все модульные и нагрузочные тесты БД завершились успешно.
- [ ] Документация в [Data Base README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) полностью синхронизирована с кодом.