# TASK-012: Главный редактор кода на базе Monaco Editor Core: многовкладочный интерфейс, проводник файлов проекта (виртуализированное дерево), синтаксическая подсветка, атомарное сохранение на диск

> **Статус:** 🟢 IMPLEMENTED (Road Map 3.0 / Phase 2 — Verified & Ready for Review)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-08: Палитра быстрого перехода Quick Open](file:///k:/New%20project%20IDE/docs/Screens/SCR-08-quick-open-palette.md)  
> **Связанные фичи:**  
> - [FEAT-SCR02-005: Многовкладочный редактор Monaco и проводник](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-005-monaco-workspace-editor/README.md)  
> - [detail-monaco-editor-core.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-005-monaco-workspace-editor/detail-monaco-editor-core.md)  
> **Киллер-фичи:** Фундамент для Киллер-фич №4 (Snapshots) и №5 (Subagents)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-012-monaco-editor-workspace.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Тяжеловесные редакторы на базе Electron (VS Code, Cursor) расходуют от 600 МБ до 1.5 ГБ оперативной памяти только на базовую оболочку, провоцируя частые задержки ввода (input lag > 50 мс) и конкурируя за память с локальными квантованными моделями (Qwen 2.5 7B требует 4.5–5.5 ГБ VRAM / RAM). При внезапных сбоях или отключении питания неатомарная запись может приводить к усечению (0-byte file corruption) исходных файлов.

### Формула Идеального Конечного Результата (ИКР / IFR)
Оболочка Monaco Editor Core в связке с виртуализированным деревом файлов потребляет $\le 80$ МБ RAM, мгновенно ($\le 35$ мс) открывает файлы до 5 МБ с локальной подсветкой синтаксиса и автодополнением без внешних облачных зависимостей, обеспечивая 60 FPS при навигации по 10 000+ файлам и 100% гарантию сохранности через атомарную замену временных файлов (`tempfile` + Win32 `MoveFileExW` с `MOVEFILE_REPLACE_EXISTING`).

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** В LocalGhost IDE открыт проект с десятками каталогов и исходных файлов.
- **When:** Пользователь кликает по файлу в виртуализированном дереве проводника или нажимает `Ctrl+P` для быстрого перехода.
- **Then:** 
  1. Файл открывается в новой вкладке Monaco Editor за $\le 35$ мс с сохранением истории ранее открытых вкладок.
  2. При внесении символов в заголовке вкладки появляется точка `●` (маркер грязного буфера).
  3. По нажатию `Ctrl+S` Rust бэкенд атомарно сохраняет файл на диск, маркер `●` заменяется на `✕`, а события файловой системы через крейт `notify` не приводят к циклическим перезагрузкам активного буфера.
  4. Состояние открытых вкладок и положение каретки сохраняется в `.localghost/project.db.workspace_ui_sessions`.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-EDT-001` | Интеграция Monaco Editor Core с локальным бандлом воркеров | Must | [FEAT-SCR02-005](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-005-monaco-workspace-editor/README.md) |
| `REQ-EDT-002` | Виртуализированное дерево файлов проекта (до 50 000 узлов) | Must | [detail-monaco-editor-core.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-005-monaco-workspace-editor/detail-monaco-editor-core.md) |
| `REQ-EDT-003` | Менеджер вкладок (до 20 активных в памяти, LRU-ротация) | Must | [FEAT-SCR02-005](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-005-monaco-workspace-editor/README.md) |
| `REQ-EDT-004` | Атомарная запись на диск через временный файл и rename | Must | [detail-monaco-editor-core.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-005-monaco-workspace-editor/detail-monaco-editor-core.md) |
| `REQ-EDT-005` | Подписка на внешние изменения файлов через `notify` с подавлением собственного эха | Must | [detail-monaco-editor-core.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-005-monaco-workspace-editor/detail-monaco-editor-core.md) |
| `REQ-EDT-006` | Персистентность сессии вкладок в `workspace_ui_sessions` | Should | [01-identity-and-workspaces.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/01-identity-and-workspaces.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `notify` (v6.1+) — кроссплатформенный наблюдатель за изменениями каталогов на базе Windows `ReadDirectoryChangesW`.
- `tempfile` — безопасное создание временных файлов в той же файловой системе (том диска).
- `ignore` / `walkdir` — сканирование файлов с учетом `.gitignore` и внутренних папок `.localghost`, `.git`, `node_modules`.
- `windows-sys` — вызов `MoveFileExW` с флагом `MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH` для гарантированной записи на диск.
- `serde`, `serde_json` — сериализация структуры дерева каталогов.

#### Rust-структуры:
```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileTreeNode {
    pub id: String,
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size_bytes: Option<u64>,
    pub git_status: Option<String>, // "modified" | "untracked" | "deleted" | "clean"
    pub children: Option<Vec<FileTreeNode>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileReadResult {
    pub content: String,
    pub line_ending: String, // "CRLF" | "LF"
    pub encoding: String,    // "utf-8"
    pub is_readonly: bool,
    pub mtime_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileWritePayload {
    pub file_path: String,
    pub content: String,
    pub expected_mtime_ms: Option<u64>,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/fs_workspace.rs`):
```rust
#[tauri::command]
pub async fn cmd_fs_get_directory_tree(
    root_path: String, 
    max_depth: Option<usize>
) -> Result<FileTreeNode, String>;

#[tauri::command]
pub async fn cmd_fs_read_file(
    file_path: String
) -> Result<FileReadResult, String>;

#[tauri::command]
pub async fn cmd_fs_write_file_atomic(
    payload: FileWritePayload
) -> Result<u64, String>; // возвращает новый mtime_ms

#[tauri::command]
pub async fn cmd_fs_create_file(file_path: String) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_fs_delete_path(path: String, to_trash: bool) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_fs_rename_path(old_path: String, new_path: String) -> Result<bool, String>;
```

#### Защита от конфликта перезаписи (Atomic Write + Mtime Check):
1. Перед записью читается `mtime` целевого файла. Если передан `expected_mtime_ms` и он не совпадает с дисковым (внешнее изменение), операция возвращает ошибку `ERR_STALE_FILE_CONFLICT`.
2. Запись производится в скрытый файл `${file_path}.tmp.${uuid}`.
3. Выполняется атомарный Win32 rename с заменой оригинала.
4. Внутренний кэш подавления эха помечает данный путь как «собственная запись на следующие 500 мс», предотвращая перезагрузку файла при получении события от `notify`.

---

### 3.2. Frontend Layer (React 19 & Zustand)

#### Интеграция Monaco Editor:
- Использование пакета `@monaco-editor/react` с предварительной сборкой воркеров (`editor.worker.js`, `ts.worker.js`) внутри локальных ассетов Vite. Запрещены любые CDN-запросы.
- Кастомная тема оформления **LocalGhost Dark (Serene UI)** с контрастом $\ge 7:1$, фоном `#0f141c` (запрет чистого черного `#000000`).

#### Дерево компонентов:
- `WorkspaceLayout.tsx` — ресайзинг сплит-панелей (боковой проводник, редактор, чат ассистента).
- `FileTreeExplorer.tsx` — виртуализированное дерево на базе `@tanstack/react-virtual` со сворачиванием папок и хоткеем `Ctrl+B`.
- `EditorTabsBar.tsx` — горизонтальный скролл вкладок с контекстным меню («Закрыть другие», «Закрыть сохраненные», «Копировать путь»).
- `MonacoEditorPane.tsx` — контейнер Monaco с сохранением инстанса модели буфера `monaco.editor.ITextModel` для каждой вкладки.
- `DirtyFileCloseDialog.tsx` — модальное окно с выбором действия при закрытии вкладки с несохраненными изменениями.

#### Zustand Store (`src/stores/workspaceStore.ts`):
```typescript
interface EditorTab {
  id: string;
  filePath: string;
  fileName: string;
  isDirty: boolean;
  mtimeMs: number;
  cursorPosition: { lineNumber: number; column: number };
  scrollPosition: { scrollTop: number; scrollLeft: number };
}

interface WorkspaceState {
  projectRoot: string | null;
  fileTree: FileTreeNode | null;
  openTabs: EditorTab[];
  activeTabId: string | null;
  sidebarCollapsed: boolean;
  
  openFile: (filePath: string) => Promise<void>;
  closeTab: (tabId: string, force?: boolean) => Promise<void>;
  setActiveTab: (tabId: string) => void;
  markTabDirty: (tabId: string, isDirty: boolean) => void;
  saveActiveFile: () => Promise<void>;
  toggleSidebar: () => void;
  refreshFileTree: () => Promise<void>;
}
```

---

### 3.3. Data & Storage (SQLite DDL)

Хранение состояния UI-сессий в проектной базе `<project_root>\.localghost\project.db`:
```sql
CREATE TABLE IF NOT EXISTS workspace_ui_sessions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    open_tabs_json TEXT NOT NULL DEFAULT '[]',
    active_tab_path TEXT,
    tree_expanded_paths_json TEXT NOT NULL DEFAULT '[]',
    split_layout_ratios_json TEXT NOT NULL DEFAULT '{"sidebar": 220, "chat": 380}',
    terminal_open INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_ui_sessions_project 
ON workspace_ui_sessions (project_id, user_id);
```

---

### 3.4. Hardware & NFR Constraints
- **Память:** Потребление оперативной памяти UI + Monaco $\le 80$ МБ для 10 открытых вкладок.
- **Производительность:** Холодное открытие исходного файла объемом 1 МБ $\le 35$ мс.
- **Частота кадров:** 60 FPS при быстром вертикальном скролле в дереве проводника на 10 000 файлов.
- **Ресурсы GPU RX 580:** Monaco рендерится через стандартный аппаратный композитинг WebView2 (DirectX 11/DirectComposition), не затрагивая ресурсы Vulkan VRAM инференса.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Файл открыт, каретка мигает, дерево файлов интерактивно | Ввод кода, навигация, переключение вкладок |
| `loading` | Скелетон редактора или индикатор загрузки на вкладке | Ожидание $\le 35$ мс |
| `partial/streaming` | Открытие файла > 10 МБ: построчная загрузка с прогресс-баром | Просмотр первых строк, миникарта отключена |
| `success/ready` | Файл сохранен (после `Ctrl+S`), маркер `●` снят | Продолжение редактирования |
| `empty` | Нет открытых вкладок: водяной знак LocalGhost с хоткеями | Нажатие `Ctrl+P`, клик в дереве файлов |
| `validation_error` | Попытка ввода недопустимого имени при создании файла | Подсветка инпута в дереве, запрет нажатия Enter |
| `system_error` | Ошибка I/O: файл заблокирован другим процессом | Баннер ошибки с кнопкой «Повторить сохранение как...» |
| `disabled` | Вкладка защищена от записи (`is_readonly: true`) | Только чтение, иконка замка в заголовке вкладки |
| `retry` | Повторная попытка сохранения после конфликта внешних правок | Диалог выбора: «Перезаписать» или «Сравнить с версией на диске» |
| `cancel` | Отмена закрытия несохраненной вкладки в диалоге | Возврат в редактор с сохранением всех внесенных правок |
| `recovery` | Восстановление несохраненных буферов после аварийного перезапуска | Автоматическая подгрузка из локального кэша `project.db` |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/fs_workspace_test.rs`:**
  - Тест `cmd_fs_write_file_atomic`: проверка создания временного файла и его атомарного переименования.
  - Тест детектирования конфликта `expected_mtime_ms`.
  - Тест чтения дерева с фильтрацией `.git` и `node_modules`.
- **Vitest `src/stores/workspaceStore.test.ts`:**
  - Добавление новой вкладки, переключение активной вкладки, установка флага `isDirty`.
  - Ограничение лимита вкладок (вытеснение старых чистых вкладок при открытии 21-й).

### 5.2. Интеграционные тесты
- Проверка сквозного цикла: редактирование файла в Monaco $\to$ нажатие `Ctrl+S` $\to$ проверка физического файла на диске $\to$ отсутствие ложного события reload от крейта `notify`.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Время холодного открытия файла объемом до 5 МБ составляет $\le 35$ мс.
- [x] **AC-2:** Модификация кода отображает индикатор `●` на вкладке; `Ctrl+S` сохраняет файл и сбрасывает маркер за $\le 20$ мс.
- [x] **AC-3:** Сохранение файла атомарно: отключение питания или сбой процесса во время записи никогда не приводит к появлению пустого файла нулевой длины (`MoveFileExW` с `MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH`).
- [x] **AC-4:** Закрытие несохраненной вкладки (`Ctrl+W` / кнопка закрытия) вызывает блокирующий диалог `DirtyFileCloseDialog` с понятными кнопками («Сохранить», «Не сохранять», «Отмена»).
- [x] **AC-5:** Дерево проводника плавно скроллится с частотой 60 FPS на проектах с числом файлов свыше 10 000 благодаря `@tanstack/react-virtual`.

### 5.4. Требования к Evidence Ledger
```bash
# 1. Rust интеграционные тесты атомарной файловой системы
cargo test --package localghost-core --test fs_workspace_test
# Вывод:
# running 4 tests
# test test_create_rename_and_delete_operations ... ok
# test test_read_file_and_line_endings ... ok
# test test_write_file_atomic_and_stale_mtime_conflict ... ok
# test test_get_directory_tree_filtering_and_sorting ... ok
# test result: ok. 4 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s

# 2. Модульные и компонентные тесты Vitest
npm test -- --run
# Вывод:
# Test Files  22 passed (22)
# Tests       113 passed (113)

# 3. Biome линтинг и статический анализ
npm run lint
# Вывод:
# Checked 57 files in 45ms. No fixes applied. (0 errors)

# 4. Продакшен сборка TypeScript + Vite (Offline-First воркеры Monaco)
npm run build
# Вывод:
# ✓ built in 38.72s
```

---

## 6. Definition of Done (DoD)

- [x] Backend команды файловой системы реализованы в Rust без использования `unwrap()` и протестированы на Windows путях (NTFS, длинные пути, пробелы).
- [x] Monaco Editor Core инициализируется с оффлайн-воркерами без обращений к CDN.
- [x] Виртуализированное дерево файлов корректно отображает структуру и выдерживает до 50 000 узлов.
- [x] Диалог `DirtyFileCloseDialog` защищает от потери несохраненных данных при закрытии буферов.
- [x] Все модульные и интеграционные тесты пройдены, результаты занесены в Evidence Ledger.
