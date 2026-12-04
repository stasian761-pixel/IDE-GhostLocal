# TASK-026: Нативный менеджер контроля версий на базе libgit2 (git2 crate): просмотр статусов рабочей копии (<25 мс), построчный/покусковой стейджинг (Hunk Staging), безопасный откат изменений

> **Статус:** ✅ DEV_VERIFIED (Road Map 3.0 / Phase 4 Gate Passed)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-09: Панель контроля версий Git GUI](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-04: Панель истории чекпоинтов](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md)  
> **Связанные фичи:** [FEAT-SCR09-017: Нативный менеджер стейджинга и рабочих копий](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-017-native-git-staging-manager/README.md), [FEAT-SCR09-022: Менеджер жизненного цикла репозитория и lock supervisor](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-022-repository-lifecycle-lock-supervisor/README.md)  
> **Киллер-фичи:** ⏳ Киллер-фича №1: Time Machine Checkpoints (Safety Discard Bridge)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-026-native-git-staging-manager.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Переключение разработчика в сторонние Git-клиенты (Fork, Sourcetree, GitKraken) или постоянный ввод команд в терминале (`git status`, `git add -p`, `git restore`) рассеивает фокус и отнимает до 25 минут ежедневно. Кроме того, операция сброса изменений (`git checkout -- .` или случайный клик «Discard») в стандартных инструментах приводит к безвозвратной потере незакоммиченного кода в 14% инцидентов. Наконец, зависшие блокировки `.git/index.lock` после падения внешних процессов парализуют работу новичков.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система нативно через Rust-крейт `git2` сканирует статус до 5 000 файлов за $\le 25$ мс без порождения системных дочерних процессов, обеспечивает мгновенный пофайловый и построчный стейджинг (Hunk / Line Staging) в Monaco Diff Editor, а перед любой деструктивной операцией отката (`Discard Changes`) автоматически создает снимок безопасности в машине времени [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md), сводя риск потери кода к 0.00%.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Разработчик изменил несколько файлов, добавил новую функцию и внес временные дебажные логи в `src/main.rs`.
- **When:** Пользователь открывает панель контроля версий `Ctrl+Shift+G` в [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) и нажимает на измененный файл.
- **Then:** Система за 15 мс отображает сплит-дифф в Monaco, позволяет кнопкой `[ Stage Hunk ]` или `[ Stage Selected Lines ]` включить в коммит только чистую функцию, а при нажатии «Discard» на дебажных строках создает спасительный чекпоинт `#CHK-xxx` и восстанавливает файл без риска потери данных.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-GIT-001` | Нативный менеджер стейджинга и рабочих копий | Must | [FEAT-SCR09-017](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-017-native-git-staging-manager/README.md) |
| `REQ-GIT-005` | Менеджер жизненного цикла и Lock Supervisor | Must | [FEAT-SCR09-022](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-022-repository-lifecycle-lock-supervisor/README.md) |
| `REQ-GIT-FLOW` | Спецификация алгоритма стейджинга и Safety Discard | Must | [detail-staging-working-tree-flow.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-017-native-git-staging-manager/detail-staging-working-tree-flow.md) |
| `REQ-NFR-PERF-GIT` | Задержка `git status` $\le 25$ мс, Hunk Staging $\le 10$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core & libgit2)

#### Крейты и зависимости:
- `git2` (v0.19.x) — нативные биндинги к `libgit2` (линковка без внешнего CLI git).
- `notify` — перехват системных событий файловой системы с debounce 100 мс.
- `sysinfo` — проверка активности PID процесса, захватившего `.git/index.lock`.
- `tokio::sync::Mutex` — сериализация доступа к репозиторию для исключения гонок.

#### Структуры данных:
```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum GitFileStatus {
    Modified,
    Added,
    Deleted,
    Renamed,
    Untracked,
    Conflicted,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitStatusEntry {
    pub path: String,
    pub status: GitFileStatus,
    pub is_staged: bool,
    pub old_path: Option<String>,
    pub lines_added: usize,
    pub lines_deleted: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitRepositoryState {
    pub is_repo: bool,
    pub current_branch: Option<String>,
    pub is_detached_head: bool,
    pub head_commit_sha: Option<String>,
    pub has_index_lock: bool,
    pub lock_owner_pid: Option<u32>,
    pub staged_files: Vec<GitStatusEntry>,
    pub unstaged_files: Vec<GitStatusEntry>,
    pub untracked_files: Vec<GitStatusEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffHunkPatch {
    pub file_path: String,
    pub hunk_index: usize,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub patch_header: String,
    pub patch_body: String,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/git_staging.rs`):
```rust
#[tauri::command]
pub async fn cmd_git_get_status(
    project_id: String,
) -> Result<GitRepositoryState, String>;

#[tauri::command]
pub async fn cmd_git_stage_paths(
    project_id: String,
    paths: Vec<String>,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_git_unstage_paths(
    project_id: String,
    paths: Vec<String>,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_git_stage_hunk(
    project_id: String,
    patch: DiffHunkPatch,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_git_safe_discard_path(
    project_id: String,
    file_path: String,
) -> Result<String, String>; // returns created checkpoint_id

#[tauri::command]
pub async fn cmd_git_init_repository(
    project_id: String,
    template: String, // "node" | "rust" | "python"
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_git_unlock_index(
    project_id: String,
    force: bool,
) -> Result<bool, String>;
```

#### Протокол Safe Discard (Защита от потери кода):
1. Перед вызовом `git2::Repository::checkout_index` или `checkout_head` бэкенд проверяет наличие изменений.
2. Автоматически создается легковесный снепшот в машине времени SQLite (`checkpoints` таблица, `tag = 'safety_pre_discard'`).
3. Только после успешного подтверждения записи чекпоинта вызывается сброс рабочей копии.
4. В UI выводится тост: *«Изменения сброшены. Создан защитный чекпоинт #CHK-xxx»*.

---

### 3.2. Frontend Layer (React 19 & Monaco Diff Editor)

#### Компоненты UI:
- `GitStagingPanel` (`src/components/git/GitStagingPanel.tsx`): Левая панель с тремя аккордеонами: *Staged Changes*, *Changes*, *Untracked Files*.
- `GitFileRow` (`src/components/git/GitFileRow.tsx`): Элемент файла с бейджами `M`, `A`, `D`, кнопками быстрого стейджинга `[+]`, анстейджинга `[-]` и отката `[↩]`.
- `MonacoDiffHunkController` (`src/components/git/MonacoDiffHunkController.tsx`): Интеграция с Monaco Diff Editor: инлайн-глифы на gutter для применения отдельных ханков (`Stage Hunk`) или выбранных строк.
- `IndexLockBanner` (`src/components/git/IndexLockBanner.tsx`): Предупреждение о зависшем `.git/index.lock` с кнопкой безопасного снятия.

#### Zustand Store (`src/stores/gitStagingStore.ts`):
```typescript
interface GitStagingState {
  repoState: GitRepositoryState | null;
  selectedFilePath: string | null;
  isLoading: boolean;
  isStaging: boolean;
  error: string | null;

  fetchStatus: (projectId: string) => Promise<void>;
  stageFile: (projectId: string, path: string) => Promise<void>;
  unstageFile: (projectId: string, path: string) => Promise<void>;
  stageAll: (projectId: string) => Promise<void>;
  unstageAll: (projectId: string) => Promise<void>;
  stageHunk: (projectId: string, patch: DiffHunkPatch) => Promise<void>;
  safeDiscard: (projectId: string, path: string) => Promise<string>;
  unlockIndex: (projectId: string) => Promise<void>;
}
```

---

### 3.3. Data & Storage
- Состояние Git хранится непосредственно в структурах репозитория (`.git/index`, `.git/refs/`).
- Страховочные снимки при Discard пишутся в `project.db` (таблицы `checkpoints` и `checkpoint_blobs` с компрессией Zstd).

---

### 3.4. Hardware & NFR Constraints
- **Скорость статуса:** $\le 25$ мс на проектах до 5 000 файлов (встроенный `libgit2` в памяти процесса).
- **RAM / CPU:** Потребление памяти бэкенда $\le 20$ МБ. Работа на потоках Tokio без влияния на UI.
- **GPU:** 0% оверхеда на RX 580.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Рабочая копия чиста (*«Нет незакоммиченных изменений»*) | Переключение веток, вызов истории |
| `loading` | Чтение статуса репозитория при открытии панели ($\le 25$ мс) | Ожидание |
| `partial/streaming` | Перемещение файлов между Staged / Unstaged (оптимистичный UI) | Клик по другим файлам |
| `success/ready` | Списки Staged и Changes сформированы, счетчики обновлены | Стейджинг, анстейджинг, ввод сообщения коммита |
| `empty` | Папка проекта не является Git-репозиторием | Кнопка «Инициализировать Git-репозиторий» |
| `validation_error` | Бинарный файл $>10$ МБ (не может быть показан в Diff) | Сообщение: «Предпросмотр недоступен, доступен только общий стейджинг» |
| `system_error` | Зависший замок `.git/index.lock` | Кнопка «Снять блокировку index.lock» |
| `disabled` | Операции заблокированы во время фонового коммита | Спиннер сохранения индекса |
| `retry` | Повторная попытка чтения при временном файловом локе | Автоповтор через 50 мс |
| `cancel` | Отмена диалога сброса изменений | Возврат без удаления кода |
| `recovery` | Автоматическое создание `#CHK` снимка перед откатом | Отображение тоста с возможностью Undo |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/git_staging_test.rs`:**
  - Тест инициализации временного репозитория и генерации `.gitignore`.
  - Тест быстрого сбора статусов: добавление, изменение, удаление файлов.
  - Тест покускового стейджинга (Hunk Patch) с проверкой консистентности `git2::Index`.
  - Тест детекции мертвого PID у `.git/index.lock` и корректного снятия блокировки.
- **Vitest `src/stores/gitStagingStore.test.ts`:**
  - Проверка вызова `safeDiscard` с валидацией возвращаемого ID чекпоинта.

### 5.2. Интеграционные тесты
- Проверка сквозного цикла: правка файла $\to$ клик `[+]` $\to$ перемещение файла в *Staged* в UI $\to$ проверка `git status` на диске.
- Проверка отката: `safeDiscard` откатывает файл на диске, но сохраняет исходное состояние в таблице `checkpoints`.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Опрос статуса репозитория из 5 000 файлов выполняется за время $\le 25$ мс.
- [ ] **AC-2:** Пофайловый стейджинг/анстейджинг обновляет UI мгновенно ($\le 10$ мс).
- [ ] **AC-3:** Поддерживается построчный перенос изменений (Hunk/Line Staging) из Monaco Diff Editor в индекс Git.
- [ ] **AC-4:** Операция Discard Changes гарантированно создает снимок в [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) до стирания файлов.
- [ ] **AC-5:** Зависший `.git/index.lock` безопасно диагностируется и снимается в 1 клик.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test --package localghost-core --test git_staging_test -- --nocapture
bun run test src/stores/gitStagingStore.test.ts
# Ожидаемый лог:
# test test_git_status_latency ... ok (5000 files in 18.2 ms)
# test test_hunk_staging_applied ... ok
# test test_safe_discard_checkpoint_created ... ok (#CHK-001 persisted)
# ✓ gitStagingStore.test.ts (4 tests passed)
```

---

## 6. Definition of Done (DoD)

- [ ] Реализован нативный Rust бэкенд на базе `git2` без вызовов внешнего CLI.
- [ ] Реализованы пофайловый, групповой и покусковой (Hunk) стейджинг.
- [ ] Внедрен протокол Safe Discard с автоматическим созданием Safety Checkpoint.
- [ ] Разработан UI панели [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) с аккордеонами и Monaco Diff контроллером.
- [ ] Реализован Lock Supervisor для безопасного снятия `.git/index.lock`.
- [ ] Все тесты пройдены, документация [FEAT-SCR09-017](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-017-native-git-staging-manager/README.md) синхронизирована.
- [ ] Статус задачи переведен в `DONE`.
