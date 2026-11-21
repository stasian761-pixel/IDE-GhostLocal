# TASK-018: Встроенный выпадающий терминал по требованию (Ctrl+`): PowerShell 7 / CMD через portable-pty, xterm.js рендерер, ресайз окна, сохранение состояния сессий

> **Статус:** 📋 SPECIFICATION_READY (Road Map 3.0 / Phase 2)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-07: Модальное окно настроек IDE](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md), [SCR-10: Визуальный отладчик кода](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md)  
> **Связанные фичи:**  
> - [FEAT-SCR02-009: Встроенный терминал по требованию](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-009-on-demand-pty-terminal/README.md)  
> - [detail-pty-terminal-ipc.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-009-on-demand-pty-terminal/detail-pty-terminal-ipc.md)  
> **Киллер-фичи:** Инфраструктура для Киллер-фичи №5 (Subagents Test Runner) и локального рабочего цикла  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-018-on-demand-pty-terminal.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Постоянно открытая панель терминала в классических IDE отнимает от 30% до 40% полезной вертикали экрана, что критично при разработке на ноутбуках и стандартных мониторах 1080p. Разработчик вынужден непрерывно скроллить код или переключаться в сторонние окна консоли Windows (Windows Terminal, cmd), теряя контекст выполнения задач. При этом псевдоконсоли без поддержки нативного ConPTY некорректно отображают ANSI-цвета, прогресс-бары пакетных менеджеров (`npm`, `cargo`) и ломают интерактивные CLI-утилиты.

### Формула Идеального Конечного Результата (ИКР / IFR)
Терминал полностью скрыт по умолчанию (высота 0 px), отдавая 100% пространства коду. По нажатию хоткея `Ctrl+\`` за $\le 16$ мс (60 FPS) разворачивается полноценный ConPTY-терминал (PowerShell 7 / CMD / Bash) на базе Rust-крейта `portable-pty` и аппаратного WebGL-рендерера `xterm.js`. При сбое тестов или сборки панель автоматически всплывает с красным бейджем ошибки. Все процессы изолированы в Windows `JobObject`, исключая появление «зомби-процессов» при закрытии IDE.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Разработчик работает с кодом в центральном редакторе Monaco Editor.
- **When:** Пользователь нажимает комбинацию клавиш `Ctrl+\`` (или нажимает иконку терминала в статус-баре).
- **Then:** 
  1. Нижняя панель плавно выдвигается снизу (высота по умолчанию 260 px) за $\le 16$ мс.
  2. Инициализируется нативная PTY-сессия с рабочей директорией `cwd`, равной корню проекта.
  3. Рендерер xterm.js с WebGL-аддоном мгновенно подхватывает фокус клавиатуры с латентностью ввода $\le 4$ мс.
  4. При изменении размера панели мышью за верхний сплиттер `═` Rust-бэкенд синхронно пересчитывает размеры `cols` и `rows` в ConPTY.
  5. Повторное нажатие `Ctrl+\`` скрывает терминал, сохраняя запущенные процессы и буфер вывода до 50 000 строк.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-TRM-001` | Нативный Windows ConPTY через крейт `portable-pty` | Must | [FEAT-SCR02-009](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-009-on-demand-pty-terminal/README.md) |
| `REQ-TRM-002` | Быстрое переключение видимости по `Ctrl+\`` ($\le 16$ мс, 60 FPS) | Must | [FEAT-SCR02-009](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-009-on-demand-pty-terminal/README.md) |
| `REQ-TRM-003` | Интеграция `@xterm/xterm` с WebGL-акселерацией и `@xterm/addon-fit` | Must | [detail-pty-terminal-ipc.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-009-on-demand-pty-terminal/detail-pty-terminal-ipc.md) |
| `REQ-TRM-004` | Изоляция процессов через Windows JobObject (`Job_Terminal`, `KILL_ON_JOB_CLOSE`) | Must | [detail-pty-terminal-ipc.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-009-on-demand-pty-terminal/detail-pty-terminal-ipc.md) |
| `REQ-TRM-005` | Поддержка вкладок: «Терминал», «Debug Console», «Проблемы», «Логи Sidecar» | Should | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) |
| `REQ-NFR-LATENCY` | Латентность ввода P50 < 4 мс, P95 <= 8 мс; буфер 50 000 строк | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `portable-pty` (v0.8+) — создание псевдотерминала через нативный Windows ConPTY API.
- `windows-sys` — привязка процессов терминала к Win32 `JobObject` с флагом `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
- `tokio` — асинхронное чтение байтов из stdout/stderr PTY-мастера и пересылка в Tauri Channel/Event.
- `parking_lot` — потокобезопасный реестр активных PTY-сессий `Arc<Mutex<HashMap<String, PtySession>>>`.

#### Rust-структуры:
```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PtySpawnConfig {
    pub session_id: String,
    pub shell_path: Option<String>, // "pwsh.exe", "powershell.exe", "cmd.exe"
    pub cwd: String,
    pub cols: u16,
    pub rows: u16,
    pub env_vars: std::collections::HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PtyResizePayload {
    pub session_id: String,
    pub cols: u16,
    pub rows: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PtyOutputChunk {
    pub session_id: String,
    pub data: String, // Base64 или UTF-8 строка с ANSI escape-кодами
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PtyExitPayload {
    pub session_id: String,
    pub exit_code: Option<u32>,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/pty_terminal.rs`):
```rust
#[tauri::command]
pub async fn cmd_pty_spawn(
    app_handle: tauri::AppHandle,
    config: PtySpawnConfig,
) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_pty_write(
    session_id: String,
    input_data: String,
) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_pty_resize(
    payload: PtyResizePayload
) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_pty_kill(
    session_id: String
) -> Result<bool, String>;
```

#### Двунаправленный обмен данными:
- **Ввод (Frontend $\to$ Rust):** `cmd_pty_write(session_id, data)` записывает байты в PTY-пайп `writer.write_all(data.as_bytes())`.
- **Вывод (Rust $\to$ Frontend):** Фоновый Tokio поток считывает байты из `reader.read(&mut buf)` и эмитит событие `app.emit("pty-output", PtyOutputChunk)`.
- **Завершение процесса:** При закрытии процесса дочерний поток эмитит `pty-exit` с кодом возврата.

---

### 3.2. Frontend Layer (React 19 & xterm.js)

#### Дерево компонентов (`src/components/terminal/`):
- `BottomPanelContainer.tsx`: Выдвижная нижняя панель с анимацией высоты и перетаскиваемым сплиттером `═`.
- `TerminalTabsHeader.tsx`: Горизонтальные вкладки с индикатором статуса, кнопкой добавления терминала `+`, разворачивания `[⤢]` и закрытия `[✕]`.
- `XtermInstance.tsx`: Обертка над `@xterm/xterm` с подключением:
  - `@xterm/addon-fit` — автоматическая подгонка `cols` и `rows` под ширину контейнера при ресайзе окна.
  - `@xterm/addon-webgl` — аппаратное ускорение рендеринга глифов через WebGL.
  - Кастомная цветовая палитра темы Serene Dark (фон `#0f141c`, текст `#d1d5db`, курсор `#60a5fa`).
- `SidecarLogsView.tsx`: Отдельная вкладка живых системных логов `llama-server.exe` и `sqlite-vec`.

#### Zustand Store (`src/stores/terminalStore.ts`):
```typescript
interface TerminalSession {
  id: string;
  title: string;
  type: 'terminal' | 'debug_console' | 'sidecar_logs';
  exitCode: number | null;
  isRunning: boolean;
}

interface TerminalState {
  isOpen: boolean;
  panelHeight: number;
  sessions: TerminalSession[];
  activeSessionId: string | null;

  toggleTerminal: () => void;
  openTerminal: () => void;
  closeTerminal: () => void;
  setPanelHeight: (height: number) => void;
  createSession: (shell?: string) => Promise<void>;
  closeSession: (id: string) => Promise<void>;
  setActiveSession: (id: string) => void;
  writeToActiveSession: (data: string) => Promise<void>;
}
```

---

### 3.3. Data & Storage (SQLite DDL)

Состояние терминала сохраняется в `workspace_ui_sessions`:
```sql
-- Обновление признака видимости и высоты терминала
UPDATE workspace_ui_sessions 
SET terminal_open = $is_open,
    split_layout_ratios_json = json_set(split_layout_ratios_json, '$.terminalHeight', $panel_height),
    updated_at = datetime('now')
WHERE project_id = $project_id;
```

---

### 3.4. Hardware & NFR Constraints
- **Латентность ввода:** P50 < 4 мс, P95 <= 8 мс (быстрый отклик на нажатие клавиш в ConPTY).
- **Буфер прокрутки:** 50 000 строк в памяти xterm без утечек памяти RAM ($< 45$ МБ на вкладку).
- **CPU / Память:** Rust ConPTY reader поток спит при отсутствии вывода, потребление CPU в простое — 0.00%.
- **Безопасность процессов:** Все дочерние процессы (включая запущенные пользователем скрипты `npm run dev`, `cargo watch`) гарантированно завершаются операционной системой при закрытии окна благодаря Win32 `JobObject`.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Терминал развернут, каретка xterm мигает, готов к приему ввода | Ввод команд, скролл истории, хоткей `Ctrl+\`` |
| `loading` | Инициализация ConPTY процесса и спавн оболочки ($\le 60$ мс) | Ожидание появления командного промпта |
| `partial/streaming` | Идет активный вывод логов компиляции или тестов на высокой скорости | Прокрутка, прерывание `Ctrl+C`, копирование текста |
| `success/ready` | Команда успешно выполнена, код завершения 0, промпт вернулся | Ввод следующей команды |
| `empty` | Скрытое состояние терминала (высота 0 px) | Нажатие `Ctrl+\`` для открытия |
| `validation_error` | Запрошенный шелл (`pwsh.exe`) не найден в системе Windows | Автоматический fallback на `cmd.exe` с уведомлением |
| `system_error` | Сбой ConPTY API (недостаточно ресурсов ОС) | Красный баннер: «Не удалось создать PTY сессию. Повторить?» |
| `disabled` | Терминал заблокирован системным процессом автотестов конвейера | Индикатор: «Сессия занята процессом верификации» |
| `retry` | Перезапуск упавшей сессии терминала | Клик «Перезапустить оболочку» во вкладке |
| `cancel` | Нажатие `Ctrl+C` прерывает текущую запущенную CLI команду | Стандартная обработка сигнала SIGINT оболочкой |
| `recovery` | Автоматическое всплытие панели при ошибке фоновой сборки | Изучение стектрейса ошибки в логе |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/pty_terminal_test.rs`:**
  - Тест спавна процесса `cmd.exe` через `portable-pty`.
  - Тест записи команды `echo hello` и чтения ответа из PTY reader.
  - Тест ресайза псевдотерминала (`resize_pty`).
  - Тест привязки к `JobObject` (гарантированное завершение дочернего процесса при дропе).
- **Vitest `src/stores/terminalStore.test.ts`:**
  - Тест переключения видимости терминала (`toggleTerminal`).
  - Тест добавления и закрытия сессий.

### 5.2. Интеграционные тесты
- Полноценный запуск xterm в вебвью $\to$ вызов `cmd_pty_spawn` $\to$ отправка `dir` $\to$ проверка корректного рендеринга вывода с русскими символами и ANSI-цветами.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Терминал открывается и скрывается по `Ctrl+\`` со стабильной частотой 60 FPS ($\le 16$ мс).
- [ ] **AC-2:** Задержка отображения нажатого символа составляет не более 8 мс.
- [ ] **AC-3:** Поддерживаются интерактивные команды (`git commit`, `vim`, меню выбора стрелками).
- [ ] **AC-4:** Закрытие окна приложения LocalGhost IDE гарантированно убивает все процессы дерева терминала без висящих процессов в диспетчере задач Windows.
- [ ] **AC-5:** При ошибке выполнения фоновой сборки (Exit Code != 0) панель терминала автоматически разворачивается с подсветкой вкладки.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test --package localghost-core --test pty_terminal_test
bun run test src/stores/terminalStore.test.ts
# Ожидаемый вывод:
# test pty_terminal_test ... ok (passed 4 tests in 32ms)
# ✓ src/stores/terminalStore.test.ts (5 tests passed)
```

---

## 6. Definition of Done (DoD)

- [ ] Модуль `portable-pty` интегрирован в `src-tauri/src/commands/pty_terminal.rs` с привязкой к `JobObject`.
- [ ] `@xterm/xterm` с WebGL-акселерацией и `FitAddon` развернут во фронтенде.
- [ ] Горячая клавиша `Ctrl+\`` переключает видимость панели глобально в редакторе.
- [ ] Поддерживается перетаскивание высоты сплиттера и запоминание геометрии в `workspace_ui_sessions`.
- [ ] Все тесты успешно пройдены, артефакты верификации занесены в Evidence Ledger.
