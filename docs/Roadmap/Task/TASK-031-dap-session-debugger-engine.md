# TASK-031: Движок сессий отладки по протоколу DAP (Debug Adapter Protocol) в локальном контуре 127.0.0.1, контроллер точек останова (Breakpoints) и плавающий тулбар шагов (Step Over/In/Out)

> **Статус:** 🟢 DONE (Road Map 3.0 / Phase 4)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-10: Панель визуальной отладки Debugger GUI](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md)  
> **Связанные фичи:** [FEAT-SCR10-017: Движок сессий DAP и изоляции отладки](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-017-dap-session-airgapped-engine/README.md), [FEAT-SCR10-018: Контроллер точек останова и пошагового выполнения](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-018-breakpoint-stepping-controller/README.md)  
> **Киллер-фичи:** 🛡️ Киллер-фича №3: Local Ghost Shield (Петлевая изоляция 127.0.0.1, Win32 Job Object Sandbox)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-031-dap-session-debugger-engine.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
В большинстве современных сред разработки запуск сессии отладки (Node.js/Vitest, Python, Rust) занимает от 2.5 до 5 секунд и потребляет сотни мегабайт ОЗУ. При этом порты отладки часто случайно биндятся на внешний интерфейс `0.0.0.0`, создавая критический риск утечки исходников и данных памяти при работе под NDA. Кроме того, шагание по коду (`F10`/`F11`) в средах на Electron вызывает фризы интерфейса (задержка 200–500 мс), а зависшие отлаживаемые процессы утекают по памяти и требуют ручного завершения через Диспетчер задач.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система по нажатию `F5` за $\le 350$ мс поднимает локальный легковесный DAP-мост в Rust на строго изолированном интерфейсе `127.0.0.1`, запускает debuggee внутри Win32 Job Object с жестким лимитом 1 ГБ RAM (0 МБ VRAM дискретной карты AMD RX 580), позволяет кликом в gutter Monaco за $\le 16$ мс ставить точки останова (стандартные, условные, логпоинты) и обеспечивает молниеносный отклик пошаговой отладки (`F10`/`F11`/`Shift+F11`) за $\le 25$ мс с плавающим эргономичным Frosted Glass тулбаром.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Разработчик открыл файл тестов `src/calc.test.ts` и кликнул левее строки 24 в редакторе Monaco.
- **When:** Устанавливается красная точка останова `●` и пользователь нажимает `F5` (Запуск отладки Vitest).
- **Then:** Система за 280 мс запускает сессию, программа останавливается на строке 24 (строка подсвечивается желтым маркером `➔`), появляется перетаскиваемый тулбар шагов, нажатие `F10` (Step Over) за 18 мс перемещает указатель на строку 25 без микрофризов редактора, а нажатие `Shift+F5` мгновенно и чисто завершает всё дерево процессов.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-DEBUG-001` | Движок управления сессиями DAP и петлевой изоляцией | Must | [FEAT-SCR10-017](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-017-dap-session-airgapped-engine/README.md) |
| `REQ-DEBUG-002` | Контроллер точек останова и пошагового выполнения | Must | [FEAT-SCR10-018](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-018-breakpoint-stepping-controller/README.md) |
| `REQ-DEBUG-DB` | Таблицы `debug_breakpoints` и `debug_launch_configs` | Must | [08-debugger-dap-and-diagnostics.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/08-debugger-dap-and-diagnostics.md) |
| `REQ-NFR-DAP-INIT` | Время инициализации сессии $\le 350$ мс, степпинг $\le 25$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |
| `REQ-NFR-JOB-OBJECT` | Win32 Job Object изоляция, лимит ОЗУ 1024 МБ | Must | [reliability.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/reliability.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core & Native DAP Client)

#### Крейты и зависимости:
- `tokio::net::TcpStream` — сетевое взаимодействие по протоколу DAP с петлевым адресом `127.0.0.1`.
- `dap` / кастомный асинхронный кодек JSON-RPC (BaseProtocol Content-Length).
- `windows-sys` — вызовы Win32 API для создания `CreateJobObjectW`, `SetInformationJobObject` (`JOB_OBJECT_LIMIT_PROCESS_MEMORY = 1GB`), `AssignProcessToJobObject`.
- `rusqlite` — сохранение брейкпоинтов и конфигураций в `project.db`.

#### Структуры данных:
```rust
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BreakpointKind {
    Standard,
    Conditional,
    Logpoint,
    Exception,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DebugBreakpoint {
    pub id: Uuid,
    pub project_id: Uuid,
    pub file_path: String,
    pub line_number: i32,
    pub column_number: Option<i32>,
    pub is_enabled: bool,
    pub kind: BreakpointKind,
    pub condition_expression: Option<String>,
    pub hit_condition: Option<String>,
    pub log_message: Option<String>,
    pub is_verified: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DapSessionStatus {
    pub is_active: bool,
    pub state: DapExecutionState,
    pub current_file: Option<String>,
    pub current_line: Option<i32>,
    pub thread_id: Option<i64>,
    pub session_name: String,
    pub memory_used_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DapExecutionState {
    Idle,
    Launching,
    Running,
    PausedOnBreakpoint,
    PausedOnStep,
    PausedOnException,
    Terminated,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/dap_engine.rs`):
```rust
#[tauri::command]
pub async fn cmd_dap_launch_session(
    app: tauri::AppHandle,
    project_id: String,
    config_name: String,
) -> Result<DapSessionStatus, String>;

#[tauri::command]
pub async fn cmd_dap_stop_session(
    project_id: String,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_dap_step_over(
    project_id: String,
    thread_id: i64,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_dap_step_into(
    project_id: String,
    thread_id: i64,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_dap_step_out(
    project_id: String,
    thread_id: i64,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_dap_continue(
    project_id: String,
    thread_id: i64,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_dap_toggle_breakpoint(
    project_id: String,
    file_path: String,
    line: i32,
    kind: BreakpointKind,
    condition: Option<String>,
) -> Result<DebugBreakpoint, String>;

#[tauri::command]
pub async fn cmd_dap_list_breakpoints(
    project_id: String,
) -> Result<Vec<DebugBreakpoint>, String>;
```

#### Жизненный цикл процессов и Win32 Job Object:
1. При вызове `cmd_dap_launch_session` создается Windows Job Object:
   `JOBOBJECT_EXTENDED_LIMIT_INFORMATION` с флагом `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
2. Лимит памяти процесса ограничен $1024 \times 1024 \times 1024$ байт (1 ГБ).
3. При нажатии «Стоп» или закрытии сессии вызов `TerminateJobObject` атомарно убивает все дочерние процессы (Node.js/Python/DAP) за $\le 50$ мс, предотвращая зомби-процессы.

---

### 3.2. Frontend Layer (React 19, Monaco Editor Gutter)

#### Компоненты UI:
- `FloatingDebugToolbar` (`src/components/debugger/FloatingDebugToolbar.tsx`): Плавающий перетаскиваемый Frosted Glass тулбар с крупными кнопками ($\ge 48$ dp): `[ ▶ Продолжить (F5) ]`, `[ ↷ Шаг через (F10) ]`, `[ ⇲ Шаг внутрь (F11) ]`, `[ ⇱ Шаг наружу (Shift+F11) ]`, `[ 🔄 Перезапуск (Ctrl+Shift+F5) ]`, `[ ⏹ Стоп (Shift+F5) ]`.
- `MonacoBreakpointGlyphController` (`src/components/debugger/MonacoBreakpointGlyphController.tsx`): Обработчик клика по gutter Monaco (`onMouseDown` с модификатором Alt для условного брейкпоинта).
- `BreakpointsListPanel` (`src/components/debugger/BreakpointsListPanel.tsx`): Список точек останова в панели [SCR-10](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md) с чекбоксами активации.

#### Zustand Store (`src/stores/dapSessionStore.ts`):
```typescript
interface DapSessionState {
  sessionStatus: DapSessionStatus;
  breakpoints: DebugBreakpoint[];
  activeExecutionLine: { file: string; line: number } | null;
  toolbarPosition: { x: number; y: number };

  launch: (projectId: string, config: string) => Promise<void>;
  stop: (projectId: string) => Promise<void>;
  stepOver: () => Promise<void>;
  stepInto: () => Promise<void>;
  stepOut: () => Promise<void>;
  continueExecution: () => Promise<void>;
  toggleBreakpoint: (projectId: string, file: string, line: number, kind?: BreakpointKind, condition?: string) => Promise<void>;
  setToolbarPosition: (pos: { x: number; y: number }) => void;
}
```

---

### 3.3. Data & Storage (SQLite DDL в `project.db`)

```sql
CREATE TABLE IF NOT EXISTS debug_breakpoints (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    file_path TEXT NOT NULL COLLATE NOCASE,
    line_number INTEGER NOT NULL,
    column_number INTEGER,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    kind TEXT NOT NULL CHECK (kind IN ('standard', 'conditional', 'logpoint', 'exception')) DEFAULT 'standard',
    condition_expression TEXT,
    hit_condition TEXT,
    log_message TEXT,
    is_verified INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_debug_bp_file_line 
ON debug_breakpoints (project_id, file_path COLLATE NOCASE, line_number) 
WHERE deleted_at IS NULL;
```

---

### 3.4. Hardware & NFR Constraints
- **Задержка старта:** $\le 350$ мс до первой остановки.
- **Шагание:** $\le 25$ мс на операцию `stepOver` / `stepInto`.
- **Изоляция:** Strict `127.0.0.1` (0 байт наружу).
- **Ресурсы:** RAM Rust DAP-клиента $\le 35$ МБ, VRAM дискретной карты AMD RX 580 = 0 МБ.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Отладка не активна, тулбар скрыт, брейкпоинты отображаются в gutter | Клик по номерам строк, выбор профиля, нажатие `F5` |
| `loading` | Запуск Job Object и handshake с адаптером DAP ($\le 350$ мс) | Ожидание |
| `partial/streaming` | Процесс запущен и выполняется в фоне | Кнопка «Пауза», кнопка «Стоп» |
| `success/ready` | Остановка на брейкпоинте, желтый маркер `➔`, тулбар активен | `F10` (Over), `F11` (Into), `Shift+F11` (Out), `F5` (Continue) |
| `empty` | Нет установленных брейкпоинтов | Установка брейкпоинтов кликом по gutter |
| `validation_error` | Некорректное условие в брейкпоинте (синтаксическая ошибка) | Подсветка поля условия оранжевым цветом |
| `system_error` | Ошибка запуска адаптера (порт занят или бинарник не найден) | Тост с инструкцией исправления пути в настройках |
| `disabled` | Кнопки шагания отключены, пока процесс в состоянии `Running` | Доступна только кнопка паузы |
| `retry` | Перезапуск сессии по `Ctrl+Shift+F5` | Автоматический перезапуск процесса |
| `cancel` | Остановка отладки по `Shift+F5` | Завершение процесса, скрытие тулбара |
| `recovery` | Снятие зависшего брейкпоинта при изменении файла | Автоматический пересчет строк |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/dap_engine_test.rs`:**
  - Тест запуска локального тестового сервера DAP на `127.0.0.1` и прохождения рукопожатия `initialize`.
  - Тест изоляции Win32 Job Object: при падении родителя дочерний процесс мгновенно завершается.
  - Тест сохранения и загрузки условных точек останова в `debug_breakpoints`.
- **Vitest `src/stores/dapSessionStore.test.ts`:**
  - Тест переключения состояний тулбара (`Idle` $\to$ `Running` $\to$ `Paused`).
  - Тест перемещения указателя `activeExecutionLine`.

### 5.2. Интеграционные тесты
- Проверка реального запуска отладки Node.js/Vitest: брейкпоинт останавливает выполнение теста, стрелка `➔` указывает на целевую строку в Monaco Editor.
- Проверка остановки: при вызове `cmd_dap_stop_session` в системе не остается процессов `node.exe`.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Сессия отладки инициализируется за время $\le 350$ мс от нажатия `F5`.
- [x] **AC-2:** Добавление/удаление точки останова в gutter Monaco происходит за $\le 16$ мс (60 FPS).
- [x] **AC-3:** Задержка шагания (`F10`/`F11`) составляет $\le 25$ мс с перемещением подсветки строки.
- [x] **AC-4:** Плавающий тулбар отладки плавно перемещается по экрану и сохраняет координаты.
- [x] **AC-5:** Отлаживаемый процесс жестко ограничен лимитом памяти 1024 МБ в Win32 Job Object.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test --package localghost-core --test dap_engine_test -- --nocapture
npx vitest run src/stores/debuggerStore.test.ts src/components/debugger/FloatingDebugToolbar.test.tsx src/components/debugger/DebugSidebarPanel.test.tsx
# Ожидаемый лог:
# test test_default_launch_configs_generation ... ok
# test test_dap_session_lifecycle_and_stepping ... ok
# test test_breakpoints_management ... ok
# test test_save_custom_launch_config ... ok
# ✓ src/stores/debuggerStore.test.ts (9 tests passed)
# ✓ src/components/debugger/FloatingDebugToolbar.test.tsx (5 tests passed)
# ✓ src/components/debugger/DebugSidebarPanel.test.tsx (4 tests passed)
```

---

## 6. Definition of Done (DoD)

- [x] Реализован нативный DAP-клиент на Rust с петлевым сокетом `127.0.0.1`.
- [x] Интегрирован Win32 Job Object с жестким лимитом RAM 1024 МБ.
- [x] Разработан плавающий Frosted Glass тулбар шагов с тач-таргетами $\ge 48$ dp.
- [x] Настроена интеграция с Monaco Editor Gutter для всех типов брейкпоинтов.
- [x] Доказано соблюдение NFR: старт $\le 350$ мс, степпинг $\le 25$ мс.
- [x] Все тесты пройдены, документация [FEAT-SCR10-017](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-017-dap-session-airgapped-engine/README.md) и [FEAT-SCR10-018](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-018-breakpoint-stepping-controller/README.md) синхронизирована.
- [x] Статус задачи переведен в `DONE`.
