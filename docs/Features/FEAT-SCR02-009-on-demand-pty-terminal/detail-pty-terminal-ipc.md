# [FEAT-SCR02-009-SUB] Архитектура ConPTY, события xterm и жизненный цикл терминала

> Родительская фича: [← FEAT-SCR02-009: Встроенный терминал по требованию](./README.md)

---

## 1. Назначение (Purpose)
Детальная техническая спецификация терминального контура IDE: реализация псевдотерминала ConPTY через Rust-библиотеку `portable-pty`, двунаправленная передача потоков ввода-вывода через систему событий Tauri (`terminal:write` / `terminal:data`), алгоритм автоматического всплытия панели при сбоях тестов/сборки и предотвращение утечек дочерних процессов Windows.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `keystrokes`: байты пользовательского ввода с клавиатуры из компонента `@xterm/xterm`.
  - `command_to_run`: строка команды при автозапуске (напр. `npm test`).
  - `resize_event`: параметры `{ cols: number, rows: number }` при ресайзе окна.
- **Выходные данные (Outputs):**
  - `terminal_stdout`: непрерывный ANSI-поток символов с escape-последовательностями цветов.
  - `process_exit_event`: код завершения процесса (`exit_code: number`).
  - Побочный эффект: запуск и graceful shutdown процессов `powershell.exe` в Windows.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий вызова и работы терминала:
1. **Триггер активации:** Пользователь нажимает `Ctrl+\`` или запускается фоновая задача верификации субагента.
2. **Проверка состояния панели:**
   - *Панель скрыта (высота 0 px):* CSS Grid / Flex контейнер анимирует высоту до 220 px (<16 мс).
   - Вызывается `@xterm/addon-fit` для пересчета геометрии.
3. **Инициализация ConPTY:** При первом вызове Rust-ядро создает системный PTY через `portable_pty::native_pty_system()`.
4. **Двусторонний обмен данными:**
   - Пользователь вводит символ → событие `terminal:write` летит в Rust PTY stdin.
   - PTY stdout считывается в отдельном Rust-потоке (`std::thread::spawn`) и пушится во фронтенд через `app.emit("terminal:data")`.
5. **Скрытие или завершение:**
   - Нажатие `Ctrl+\`` или клик по крестику скрывает панель (высота 0 px), но PTY процесс остается живым в фоне.
   - Закрытие проекта или вкладки терминала принудительно завершает дерево процессов.

### ASCII-диаграмма терминального IPC-канала:
```text
┌──────────────────────────┐
│ Пользователь / Клавиатура│
└────────────┬─────────────┘
             │
             ▼
┌──────────────────────────┐
│ UI: @xterm/xterm Canvas  │
└────────────┬─────────────┘
             │
             │ Event: "terminal:write"
             ▼
┌──────────────────────────┐
│ ⚙ Rust: portable-pty     │
│ Win32 ConPTY Subsystem   │
└────────────┬─────────────┘
             │
             │ Двунаправленный Pipe
             ▼
┌──────────────────────────┐
│ PowerShell 7 / cmd.exe   │
│ (Дочерний процесс)       │
└────────────┬─────────────┘
             │
             │ Поток stdout/stderr
             ▼
┌──────────────────────────┐
│ ⚙ Rust Reader Thread     │
└────────────┬─────────────┘
             │
             │ Event: "terminal:data" (ANSI)
             ▼
┌──────────────────────────┐
│ UI: xterm.write()        │
│ Рендеринг в интерфейсе   │
└──────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и алгоритмы (Detailed Rules)

### 4.1. Автоматическое всплытие при падении тестов
Если команда тестирования или сборки, инициированная агентом или хоткеем `F5`, возвращает `Exit Code != 0`:
1. UI немедленно разворачивает панель терминала на высоту 240 px, если она была скрыта.
2. Фокус автоматически переключается на вкладку *«📟 Терминал»* или *«📋 Проблемы»*.
3. Последние строки ошибки центрируются в поле видимости xterm.

### 4.2. Корректная обработка `Ctrl+C` (SIGINT)
При получении комбинации клавиш `Ctrl+C` xterm отправляет байт `\x03`. Rust PTY бэкенд транслирует этот сигнал через `GenerateConsoleCtrlEvent(CTRL_C_EVENT, pgid)`, гарантируя чистое прерывание консольного скрипта без падения самого терминала.

### 4.3. Подавление внешней CLI-телеметрии и изоляция Win32 Job Object
При запуске дочерней ConPTY-сессии Rust Core обязательно инжектирует переменные подавления телеметрии сторонних CLI:
```rust
cmd.env("POWERSHELL_TELEMETRY_OPTOUT", "1");
cmd.env("DOTNET_CLI_TELEMETRY_OPTOUT", "1");
cmd.env("NEXT_TELEMETRY_DISABLED", "1");
cmd.env("NPM_CONFIG_UPDATE_NOTIFIER", "false");
cmd.env("DO_NOT_TRACK", "1");
cmd.env("GOTELEMETRY", "off");
cmd.env("AZURE_CORE_COLLECT_TELEMETRY", "0");
```
Процесс создается с флагом `CREATE_SUSPENDED` и немедленно привязывается к дескриптору `Job_Terminal` (`JobObject`) с флагом `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` без `JOB_OBJECT_LIMIT_PROCESS_MEMORY`, чтобы исключить падение тяжелых компиляторов пользователя (cargo, rustc, webpack, go) до возобновления потока.

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### TypeScript DTO интерфейсы:
```typescript
export interface TerminalTabConfig {
  id: string;
  title: string;
  type: 'pty' | 'debug_repl' | 'problems' | 'sidecar_logs';
  isRunning: boolean;
  exitCode?: number;
}

export interface TerminalDimensions {
  cols: number;
  rows: number;
}
```

### Контракт команд Tauri Core (Rust):
```rust
#[tauri::command]
pub async fn open_terminal_session(cwd: String, shell_type: Option<String>) -> Result<String, String>;

#[tauri::command]
pub async fn send_terminal_input(session_id: String, input: String) -> Result<(), String>;

#[tauri::command]
pub async fn resize_terminal_geometry(session_id: String, cols: u16, rows: u16) -> Result<(), String>;

#[tauri::command]
pub async fn terminate_terminal_session(session_id: String) -> Result<(), String>;
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код ошибки | Причина возникновения | Реакция интерфейса (UI) | Сценарий восстановления |
|---|---|---|---|
| `ERR_CONPTY_UNSUPPORTED` | Старая сборка Windows без поддержки ConPTY | Вывод предупреждения в интерфейс | Фоллбэк на эмуляцию через стандартные анонимные пайпы |
| `ERR_SHELL_NOT_FOUND` | PowerShell 7 не установлен в системе | Авто-детекция доступных шеллов | Автоматический выбор `powershell.exe` или `cmd.exe` |
| `ERR_PROCESS_TERMINATED` | Пользователь выполнил команду `exit` | Вкладка помечается статусом `[Завершен]` | Кнопка «Перезапустить сеанс» на месте терминала |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Шквал вывода — бесконечный вывод в цикле):** Команда генерирует 10 000 строк в секунду. xterm настраивается с нормативным буфером прокрутки `scrollback: 50000` (в соответствии с data-constraints.md) и дебаунсом отрисовки кадров 16 мс (requestAnimationFrame), исключая зависание UI.
- **Кейс 2 (Закрытие окна IDE с активным фоновым сервером):** При запуске ConPTY процесс привязан к Win32 `JobObject` (`Job_Terminal`) с флагом `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`. При выходе или аварийном падении IDE ядро Windows автоматически и гарантированно уничтожает все дерево дочерних процессов (`powershell.exe`, `node.exe`, `cargo.exe`), полностью исключая зомби-процессы в памяти без вызова ненадежных внешних утилит (`taskkill`).
- **Кейс 3 (Кириллические символы в выводе):** Буферы чтения ConPTY работают строго в режиме `UTF-8` (кодовая страница `chcp 65001`), исключая искажение русских символов («кракозябры»).
