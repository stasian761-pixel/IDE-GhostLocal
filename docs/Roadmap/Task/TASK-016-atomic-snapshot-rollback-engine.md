# TASK-016: Движок атомарных снимков (Atomic Snapshot Engine) и механизм мгновенного отката (Safe Undo): сжатие Zstd lvl 3 в SQLite, быстрый откат через Win32 MoveFileExW (<80 мс), хоткей Ctrl+Alt+Z

> **Статус:** 📋 SPECIFICATION_READY (Road Map 3.0 / Phase 2)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-04: Панель истории чекпоинтов и отката](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-06: База знаний и адаптивная память](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md)  
> **Связанные фичи:**  
> - [FEAT-SCR04-005: Движок создания атомарных снимков](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-005-atomic-snapshot-engine/README.md)  
> - [FEAT-SCR04-007: Встроенный инспектор различий Snapshot Diff](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-007-snapshot-diff-viewer/README.md)  
> - [FEAT-SCR04-008: Механизм мгновенного атомарного отката](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-008-atomic-rollback-safe-undo/README.md)  
> **Киллер-фичи:** ⏱️ Киллер-фича №4: Atomic Checkpoint & Instant Rollback  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/database-transaction-skill.md](file:///k:/New%20project%20IDE/Skills/database-transaction-skill.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-016-atomic-snapshot-rollback-engine.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Разработчики опасаются делегировать нейросетевым ассистентам масштабный рефакторинг и исправление архитектурных модулей. Если модель ошибается или ломает проект, ручное вычищение «галлюцинаций» из десятков файлов занимает от 30 минут до 2 часов. Стандартный инструментарий Git (`git stash`, `git reset --hard`, `git checkout .`) стирает незакоммиченные локальные правки, требует ручного набора команд в терминале и создает риск безвозвратной потери ценного кода.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система сама незаметно ($\le 20$ мс) сохраняет сжатые Zstandard (Level 3) дельты файлов в единую локальную базу `<project_root>\.localghost\project.db` перед КАЖДОЙ модификацией кода нейросетью. По нажатию хоткея `Ctrl+Alt+Z` или клику «Откатить» система за $<80$ мс восстанавливает проект через атомарный системный вызов Windows `MoveFileExW`, предварительно создавая защитный снимок `ROLLBACK_SAFETY`, что гарантирует 100% обратимость даже самой операции отката (Safe Undo).

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** AI-агент или инлайн-ассистент `Ctrl+K` завершил модификацию 5 файлов проекта, но код содержит логическую ошибку или ломает тесты.
- **When:** Пользователь нажимает шорткат `Ctrl+Alt+Z` в любом месте рабочего пространства или открывает экран SCR-04 и нажимает «Откатить к предыдущему состоянию».
- **Then:** 
  1. Движок мгновенно создает защитный чекпоинт `ROLLBACK_SAFETY` для фиксации текущего состояния перед откатом.
  2. Файловый наблюдатель временно глушится на 100 мс для предотвращения ложного перезапуска локальных dev-серверов.
  3. Из SQLite BLOB извлекаются исходные байты, распаковываются Zstd и через системный вызов Win32 `MoveFileExW` с флагом `MOVEFILE_REPLACE_EXISTING` атомарно замещают файлы на диске за $\le 65$ мс.
  4. Буферы открытых файлов в Monaco Editor реактивно обновляются без потери фокуса курсора.
  5. Появляется всплывающее окно синергии: *«Проект откатан за 65 мс. Обучить интеллект на этой ошибке?»*.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-SNP-001` | Автоматический захват снимка перед любым действием AI-агента | Must | [FEAT-SCR04-005](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-005-atomic-snapshot-engine/README.md) |
| `REQ-SNP-002` | Сжатие файлов Zstandard Level 3 в SQLite BLOB ($\le 50$ МБ на файл) | Must | [02-checkpoints-and-rollback.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/02-checkpoints-and-rollback.md) |
| `REQ-SNP-003` | Мгновенный атомарный откат через Win32 `MoveFileExW` за $\le 80$ мс | Must | [FEAT-SCR04-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-008-atomic-rollback-safe-undo/README.md) |
| `REQ-SNP-004` | 100% Safe Undo: обязательное создание снимка `ROLLBACK_SAFETY` перед откатом | Must | [FEAT-SCR04-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-008-atomic-rollback-safe-undo/README.md) |
| `REQ-SNP-005` | Глобальный шорткат `Ctrl+Alt+Z` и диалог разрешения несохраненных правок | Must | [FEAT-SCR04-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-008-atomic-rollback-safe-undo/README.md) |
| `REQ-NFR-SPEED` | Создание снимка $\le 20$ мс, полный откат до 20 файлов $\le 80$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `zstd` (v0.13+) — сверхбыстрое сжатие/распаковка блоков в памяти (Level 3).
- `windows-sys` — прямой вызов Win32 API:
  - `MoveFileExW` с `MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH`.
- `sha2` — вычисление SHA-256 хеша содержимого файлов до и после модификации.
- `rusqlite` — выполнение 2PC (двухфазных) транзакций в `project.db` (WAL-режим).

#### Rust-структуры:
```rust
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AuthorType {
    AiAgent,
    Reviewer,
    User,
    RollbackSafety,
    ExtensionSnapshot,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TriggerSource {
    AiPairPipeline,
    InlineCtrlK,
    GitMerge,
    VsixInstall,
    ManualUser,
    RollbackSafety,
    TemplateDeploy,
    AiCrashRecovery,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateCheckpointPayload {
    pub project_id: Uuid,
    pub author_type: AuthorType,
    pub trigger_source: TriggerSource,
    pub prompt_summary: String,
    pub modified_file_paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RollbackResult {
    pub success: bool,
    pub restored_files_count: usize,
    pub elapsed_ms: u64,
    pub safety_checkpoint_id: Uuid,
    pub rolled_back_to_checkpoint_id: Uuid,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/snapshot_rollback.rs`):
```rust
#[tauri::command]
pub async fn cmd_checkpoint_create(
    payload: CreateCheckpointPayload
) -> Result<Uuid, String>;

#[tauri::command]
pub async fn cmd_checkpoint_rollback_instant(
    project_id: String,
    target_checkpoint_id: String,
    reason: String,
) -> Result<RollbackResult, String>;

#[tauri::command]
pub async fn cmd_checkpoint_rollback_single_file(
    project_id: String,
    target_checkpoint_id: String,
    relative_file_path: String,
) -> Result<bool, String>;
```

#### Двухфазный протокол отката (2PC Rollback Sequence):
1. **Фаза валидации:** Проверка блокировок файлов в Windows OS (попытка открыть каждый файл с правами `GENERIC_WRITE` и `FILE_SHARE_READ`). Если файл занят — возвращается ошибка `ERR_FILE_LOCKED`.
2. **Фаза Safe Undo:** Фиксация снимка текущего рабочего дерева с меткой `ROLLBACK_SAFETY`.
3. **Фаза распаковки во временные файлы:** Для каждого целевого файла создается `${file_path}.rollback.tmp`, куда сбрасываются распакованные из Zstd байты.
4. **Фаза атомарной замены:** Вызов `MoveFileExW` для каждого файла. Если на каком-то файле происходит сбой — автоматический откат к созданному `ROLLBACK_SAFETY`.
5. **Фаза оповещения:** Эмит события `app.emit("project-rolled-back", RollbackResult)` для моментального обновления вкладок Monaco Editor.

---

### 3.2. Frontend Layer (React 19 & Zustand)

#### Дерево компонентов:
- `RollbackOverlayModal.tsx` (`src/components/checkpoints/RollbackOverlayModal.tsx`): Всплывающий экран подтверждения отката с кнопкой мгновенного действия `Ctrl+Alt+Z`.
- `UnsavedChangesConflictDialog.tsx`: Предупреждение при наличии несохраненных буферов Monaco:
  - «Сохранить и откатить»
  - «Сбросить несохраненное и откатить»
  - «Отмена»
- `PostRollbackSynergyBanner.tsx`: Баннер снизу редактора с кнопкой *«Обучить интеллект: зафиксировать правило о недопущении этой ошибки»* ([SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md)).

#### Zustand Store (`src/stores/checkpointStore.ts`):
```typescript
interface CheckpointState {
  isRollingBack: boolean;
  lastRollbackResult: RollbackResult | null;
  conflictDialogOpen: boolean;
  targetRollbackId: string | null;

  createSnapshot: (summary: string, files: string[], trigger: TriggerSource) => Promise<string>;
  triggerInstantRollback: (checkpointId?: string) => Promise<void>;
  rollbackSingleFile: (checkpointId: string, filePath: string) => Promise<void>;
  confirmRollbackWithUnsavedDiscard: () => Promise<void>;
}
```

---

### 3.3. Data & Storage (SQLite DDL)

Реализация в `<project_root>\.localghost\project.db`:
```sql
CREATE TABLE IF NOT EXISTS checkpoints (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    parent_checkpoint_id TEXT,
    checkpoint_code TEXT NOT NULL,
    author_type TEXT NOT NULL CHECK (author_type IN ('AI_AGENT', 'REVIEWER', 'USER', 'ROLLBACK_SAFETY', 'EXTENSION_SNAPSHOT')),
    trigger_source TEXT NOT NULL CHECK (trigger_source IN ('ai_pair_pipeline', 'inline_ctrl_k', 'git_merge', 'vsix_install', 'manual_user', 'rollback_safety', 'template_deploy', 'ai_crash_recovery')),
    prompt_summary TEXT NOT NULL,
    git_branch TEXT,
    git_commit_sha TEXT,
    total_files_changed INTEGER NOT NULL DEFAULT 1,
    lines_added INTEGER NOT NULL DEFAULT 0,
    lines_deleted INTEGER NOT NULL DEFAULT 0,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    tags_json TEXT NOT NULL DEFAULT '[]',
    metadata_json TEXT DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS checkpoint_files (
    id TEXT PRIMARY KEY,
    checkpoint_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    file_path TEXT NOT NULL COLLATE NOCASE,
    change_type TEXT NOT NULL CHECK (change_type IN ('MODIFIED', 'CREATED', 'DELETED')),
    file_hash_sha256 TEXT,
    content_blob BLOB,
    lines_added INTEGER NOT NULL DEFAULT 0,
    lines_deleted INTEGER NOT NULL DEFAULT 0,
    uncompressed_size_bytes INTEGER NOT NULL DEFAULT 0,
    compressed_size_bytes INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS rollback_events (
    id TEXT PRIMARY KEY,
    checkpoint_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    trace_id TEXT,
    safety_checkpoint_id TEXT,
    reason TEXT NOT NULL CHECK (reason IN ('test_failure', 'ai_hallucination', 'syntax_error', 'manual_undo', 'plugin_rollback', 'ai_crash_recovery', 'startup_reconciliation')),
    files_affected_count INTEGER NOT NULL DEFAULT 1,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('pending', 'done', 'failed')),
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

---

### 3.4. Hardware & NFR Constraints
- **Скорость создания снимка:** $\le 20$ мс для 100 измененных файлов на Intel Xeon E5-2630 v4.
- **Скорость отката:** $\le 80$ мс (полный цикл Win32 MoveFileExW + распаковка Zstd).
- **Сжатие:** Zstd Level 3 уменьшает объем исходного текста в 3.8–4.5 раза, средний размер снимка на 1 файл $< 2$ КБ.
- **Ограничение на размер:** Файлы $> 50$ МБ не помещаются в `content_blob` (хранится только SHA-256).

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Кнопка «Откатить» в статус-баре активна, хоткей `Ctrl+Alt+Z` слушается | Нажатие шортката, вызов истории чекпоинтов |
| `loading` | Сжатие файлов Zstd и фиксация в SQLite ($\le 20$ мс) | Незаметно для пользователя (фоновая операция) |
| `partial/streaming` | Происходит распаковка блобов при массовом откате (> 50 файлов) | Модальный спиннер с прогресс-баром |
| `success/ready` | Откат выполнен за 54 мс; тост «Проект возвращен к #CHK-038» | Клик «Обучить на ошибке» или продолжение работы |
| `empty` | В проекте нет контрольных точек (только что открыт) | Кнопка «Создать первый снимок вручную» |
| `validation_error` | В Monaco есть несохраненные правки, конфликтующие с откатом | Модальное окно разрешения конфликта с 3 опциями |
| `system_error` | Один из файлов заблокирован внешней программой (`ERR_FILE_LOCKED`) | Диалог с указанием заблокированного пути и кнопка «Повторить» |
| `disabled` | Выполняется операция отката (кнопка `Ctrl+Alt+Z` заблокирована на 80 мс) | Ожидание завершения транзакции |
| `retry` | Повторная попытка захвата файлового дескриптора при временном локе | Автоматический retry через 50 мс |
| `cancel` | Пользователь отменил откат в диалоге несохраненных изменений | Возврат в редактор без каких-либо изменений на диске |
| `recovery` | Сбой питания или аварийное завершение процесса в момент отката | Автоматическое завершение транзакции по журналу `rollback_events` |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/snapshot_engine_test.rs`:**
  - Тест сжатия и распаковки Zstd Level 3 с верификацией по SHA-256.
  - Тест создания записи в `checkpoints` и `checkpoint_files`.
  - Тест фильтрации файлов $>50$ МБ.
- **Rust `tests/atomic_rollback_test.rs`:**
  - Тест отката через `MoveFileExW` на временных файлах NTFS.
  - Тест создания `ROLLBACK_SAFETY` чекпоинта перед модификацией.
  - Тест восстановления удаленных файлов (`change_type = 'DELETED'`).
- **Vitest `src/stores/checkpointStore.test.ts`:**
  - Проверка реактивного обновления состояния редактора при получении эвента отката.

### 5.2. Интеграционные тесты
- Сквозной сценарий: модификация 10 файлов $\to$ вызов `cmd_checkpoint_create` $\to$ повреждение файлов фиктивным текстом $\to$ вызов `cmd_checkpoint_rollback_instant` $\to$ замер времени ($\le 80$ мс) $\to$ проверка идентичности содержимого всех 10 файлов оригинальным байтам.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Создание снимка для 20 измененных файлов занимает не более 20 мс.
- [ ] **AC-2:** Полный откат проекта к предыдущему состоянию отрабатывает за $\le 80$ мс на физическом стенде.
- [ ] **AC-3:** Перед каждым откатом гарантированно создается защитная контрольная точка `ROLLBACK_SAFETY`.
- [ ] **AC-4:** Нажатие шортката `Ctrl+Alt+Z` мгновенно инициирует процедуру безопасного отката.
- [ ] **AC-5:** Откат не повреждает файлы при внезапном сбое благодаря атомарной замене через Win32 `MoveFileExW`.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test --package localghost-core --test snapshot_engine_test
cargo test --package localghost-core --test atomic_rollback_test
bun run test src/stores/checkpointStore.test.ts
# Ожидаемый вывод:
# test snapshot_engine_test ... ok (passed 5 tests in 14ms)
# test atomic_rollback_test ... ok (passed 6 tests in 38ms)
# ✓ src/stores/checkpointStore.test.ts (6 tests passed)
```

---

## 6. Definition of Done (DoD)

- [ ] Модуль Zstandard сжатия и записи в SQLite развернут в `src-tauri/src/commands/snapshot_rollback.rs`.
- [ ] Системный вызов `MoveFileExW` реализован с флагом `MOVEFILE_REPLACE_EXISTING`.
- [ ] Интегрирован механизм обязательного создания точки `ROLLBACK_SAFETY`.
- [ ] Глобальный шорткат `Ctrl+Alt+Z` перехватывается и обрабатывается в UI.
- [ ] Все модульные и сквозные тесты успешно пройдены, результаты занесены в Evidence Ledger.
