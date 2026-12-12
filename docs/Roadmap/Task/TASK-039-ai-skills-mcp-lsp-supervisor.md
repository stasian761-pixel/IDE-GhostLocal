# TASK-039: Реестр AI-навыков, системных промптов и локальных MCP-сайдкаров (Stdio JSON-RPC), супервизор процессов LSP/DAP и контроль ресурсов

> **Статус:** ✅ DEV_VERIFIED (Road Map 3.0 / Phase 5 — `TASK-039.1..2` REVIEW PASSED; `REQ-EXT-006` вынесен в Post-Phase 5 / v1.1)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-12: Plugin Manager](file:///k:/New%20project%20IDE/docs/Screens/SCR-12-plugin-manager.md), [SCR-02: Main Workspace](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-06: Adaptive Memory](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md), [SCR-05: Hardware Auto-Tuner](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md), [SCR-10: Debugger GUI](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md)  
> **Связанные фичи:**  
> - [FEAT-SCR12-025: Реестр AI-навыков, системных промптов и локальных MCP-сайдкаров](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-025-ai-skills-mcp-manager/README.md)  
> - [FEAT-SCR12-026: Супервизор процессов LSP/DAP и телеметрия ресурсов рантайма](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-026-lsp-dap-process-supervisor/README.md)  
> **Киллер-фичи:** 🧠 Киллер-фича №2 («Active Adaptive Memory») и 👥 Киллер-фича №5 («Subagent Pair Pipeline»)  
> **Связанные навыки:** [Skills/README.md](file:///k:/New%20project%20IDE/Skills/README.md), [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/generate-feature/SKILL.md](file:///k:/New%20project%20IDE/Skills/generate-feature/SKILL.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-039-ai-skills-mcp-lsp-supervisor.md`

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
1. **Жесткая фиксация системных инструкций и сложность MCP:** В обычных редакторах системные промпты нейросетей жестко зашиты в код или требуют небезопасного запуска Node.js серверов с открытием локальных сетевых портов, что создает угрозу утечки закрытого кода при наличии NDA.
2. **Утечки памяти в LSP/DAP и краш локальной нейросети:** Языковые серверы (`rust-analyzer`, `tsserver`, `pyright`) страдают утечками памяти и могут неконтролируемо захватывать до 4–6 ГБ оперативной памяти. На рабочей станции с фиксированным бюджетом это приводит к аварийному вытеснению локальной модели (`llama-server.exe`) и OOM крашам инференса.

### Формула Идеального Конечного Результата (ИКР / IFR)
Единый графический центр управления позволяет подключать специализированные AI-навыки (`@triz`, `@test`, `@security`, `@sql`) и локальные MCP-инструменты в 1 клик. Правила навыков за $\le 200$ мс векторизуются в `sqlite-vec` на процессоре Xeon через AVX2 (0 МБ расхода VRAM видеокарты RX 580). Все дочерние процессы языковых серверов LSP, адаптеров отладки DAP и MCP изолируются в Win32 `JobObject` (`Job_Workers_LSP` с лимитом памяти 2048 МБ и `Job_Workers_Aux` с лимитом 1024 МБ). Взаимодействие осуществляется строго через бессетевой канал `stdin`/`stdout` JSON-RPC с мгновенным автоматическим перезапуском упавших серверов за $\le 150$ мс без перезапуска окна IDE.

### Пользовательский Playback сценарий (Given / When / Then)
* **Сценарий 1 (Регистрация AI-навыка и автодополнение триггера):**
  - **Given:** Пользователь открыл экран `SCR-12: Таб «AI-Навыки»`.
  - **When:** Пользователь включает тумблер плагина `Skill-TRIZ-Engineer`.
  - **Then:** Система за 12 мс регистрирует триггер `@triz`, сохраняет 15 декларативных правил в `learned_rules.json` и векторизует их через `sqlite-vec`. В чате субагентов при вводе `@` мгновенно появляется подсказка `@triz (Архитектурные противоречия и ИКР)`.
* **Сценарий 2 (Изолированный запуск MCP-инструмента через Stdio):**
  - **Given:** Субагенту «Кодер» требуется выполнить инспекцию SQLite схемы через локальный MCP-инструмент.
  - **When:** Агент формирует вызов инструмента `mcp_sqlite_inspector`.
  - **Then:** Ядро Rust посылает JSON-RPC команду в дочерний процесс через `stdin` (сетевые сокеты 0.0.0.0 закрыты), процесс выполняет чтение и возвращает ответ в `stdout` за $\le 30$ мс.
* **Сценарий 3 (Автоматический респавн упавшего LSP-сервера):**
  - **Given:** `rust-analyzer` аварийно завершился из-за внутренней ошибки с кодом 139 (SIGSEGV).
  - **When:** Супервизор процессов фиксирует завершение процесса.
  - **Then:** В течение 120 мс супервизор перезапускает `rust-analyzer` внутри `JobObject`, переподключает Monaco Language Client и выводит ненавязчивый тост: *«Языковой сервер Rust перезапущен автоматически (120 мс)»*. Работа в редакторе не прерывается.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Компонент | Приоритет | Ссылка на спецификацию |
| :--- | :--- | :---: | :--- |
| **REQ-EXT-004** | AI Skills Registry & Local Stdio MCP Manager | **Must** | [FEAT-SCR12-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-025-ai-skills-mcp-manager/README.md) |
| **REQ-EXT-005** | LSP/DAP Process Lifecycle Supervisor & Resource Guard | **Must** | [FEAT-SCR12-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-026-lsp-dap-process-supervisor/README.md) |
| **REQ-EXT-006** | Мультимодальные сайдкары: аудио STT (`whisper.cpp` на 10 ядрах CPU Xeon AVX2, 0 MB VRAM) и легковесный Vision-инспектор картинок | **Deferred (Post-Phase 5 / v1.1)** | [FEAT-SCR12-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-025-ai-skills-mcp-manager/README.md) *(вынесено по решению пользователя в отдельную задачу после базовой Фазы 5, чтобы не раздувать TASK-039)* |
| **REQ-EXT-007** | Студия оркестрации субагентов и навыков: сохранение связок «Слэш-команда → Скилл → Субагент → Набор правил» | **Must** | [FEAT-SCR12-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-025-ai-skills-mcp-manager/README.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Ядро Tauri v2)

#### Крейты и зависимости:
- `tokio::process` (асинхронный запуск дочерних процессов со стандартными потоками `stdin`, `stdout`, `stderr`).
- `windows-sys` (Win32 API: `CreateJobObjectW`, `SetInformationJobObject`, `AssignProcessToJobObject`, флаги `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` и `JOB_OBJECT_LIMIT_PROCESS_MEMORY`).
- `sysinfo` (мониторинг использования процессора и оперативной памяти дочерними процессами с дискретностью 1 Гц).
- `serde_json` (сериализация JSON-RPC 2.0 протоколов LSP и MCP).
- `rusqlite` (персистентность таблиц `ai_skills`, `mcp_servers`, `mcp_tools` в `app_state.db`).

#### Структуры данных Rust:
```rust
// src-tauri/src/plugins/mcp_supervisor.rs
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiSkillRecord {
    pub id: String,
    pub name: String,
    pub trigger_symbol: String, // e.g. "@triz", "@test"
    pub target_agent: String,   // "coder" | "reviewer" | "both"
    pub system_prompt_rules: Vec<String>,
    pub max_tokens_budget: u32,
    pub is_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpToolDefinition {
    pub tool_name: String,
    pub server_id: String,
    pub description: String,
    pub parameters_schema: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupervisedProcessInfo {
    pub pid: u32,
    pub name: String,
    pub process_type: String, // "lsp" | "dap" | "mcp"
    pub memory_rss_mb: f32,
    pub memory_limit_mb: u32, // 2048 для LSP, 1024 для MCP/DAP
    pub cpu_percent: f32,
    pub uptime_seconds: u64,
    pub restart_count: u32,
    pub status: String,       // "running" | "crashed" | "restarting"
}
```

#### Tauri Команды (`#[tauri::command]`):
```rust
// src-tauri/src/plugins/supervisor_commands.rs

#[tauri::command]
pub async fn get_ai_skills(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<AiSkillRecord>, String>;

#[tauri::command]
pub async fn toggle_ai_skill(
    skill_id: String,
    enabled: bool,
    state: tauri::State<'_, AppState>,
) -> Result<(), String>;

#[tauri::command]
pub async fn register_stdio_mcp_server(
    server_id: String,
    command: String,
    args: Vec<String>,
    env: std::collections::HashMap<String, String>,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<McpToolDefinition>, String>;

#[tauri::command]
pub async fn invoke_stdio_mcp_tool(
    tool_name: String,
    arguments_json: String,
    state: tauri::State<'_, AppState>,
) -> Result<String, String>;

#[tauri::command]
pub async fn get_supervised_processes(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<SupervisedProcessInfo>, String>;

#[tauri::command]
pub async fn restart_supervised_process(
    pid: u32,
    state: tauri::State<'_, AppState>,
) -> Result<(), String>;
```

#### Архитектура изоляции Win32 Job Objects (Трехпуловая модель по Регламенту 02):
1. Существующий `Win32JobSupervisor` ([job_object.rs](file:///k:/New%20project%20IDE/app/src-tauri/src/supervisor/job_object.rs)) сохраняется как пул **`Job_Core_Inference`** для `llama-server.exe` и ConPTY-терминала **без** `JOB_OBJECT_LIMIT_PROCESS_MEMORY` (только `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`), чтобы не выгружать локальную LLM.
2. Для воркеров создаются **два отдельных** пула заданий Windows:
   - `Job_Workers_LSP`: лимит памяти 2048 МБ (`JOB_OBJECT_LIMIT_PROCESS_MEMORY`), флаг `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
   - `Job_Workers_Aux` (MCP серверы, DAP отладчики): лимит памяти 1024 МБ, флаг `KILL_ON_JOB_CLOSE`.
3. Дочерний процесс привязывается к соответствующему объекту задания до исполнения первой инструкции.
4. При попытке утечки памяти свыше лимита ядро Windows пресекает аллокацию и завершает процесс, предотвращая вытеснение `llama-server.exe` из ОЗУ.
5. Супервизор ловит код завершения и реализует политику рестарта с экспоненциальным backoff (при более 3 падений за 60 секунд авторестарт блокируется с выводом журнала ошибок).

---

### 3.2. Frontend Layer (React 19, Zustand, Tailwind v4)

#### Zustand Store (`useMcpSupervisorStore.ts`):
```typescript
interface McpSupervisorState {
  skills: AiSkillRecord[];
  supervisedProcesses: SupervisedProcessInfo[];
  mcpTools: McpToolDefinition[];
  isRefreshing: boolean;
  
  loadSkillsAndProcesses: () => Promise<void>;
  toggleSkill: (skillId: string, enabled: boolean) => Promise<void>;
  restartProcess: (pid: number) => Promise<void>;
  killProcess: (pid: number) => Promise<void>;
}
```

#### Компоненты UI:
- `AiSkillsManagerTab.tsx`: Сетка подключенных навыков со списком правил, шорт-триггерами и тумблерами активности.
- `ProcessSupervisorCard.tsx`: Таблица активных LSP/DAP/MCP процессов с графиком использования памяти, текущим PID и кнопкой перезапуска.
- `McpToolsInspector.tsx`: Список доступных языковой модели инструментов со схемой аргументов JSON Schema.

---

### 3.3. Data & Storage & DRY Reuse (SQLite: `app_state.db`, инкрементальная миграция v2)

> **Важно (Регламент 03 и DRY Правило 07):**
> 1. Таблицы `ai_skills`, `mcp_servers`, `mcp_tools` уже существуют в `version = 1` ([migrations.rs](file:///k:/New%20project%20IDE/app/src-tauri/src/storage/migrations.rs)) — недостающие колонки добавляются через **инкрементальную миграцию `version = 2`** без разрушения v1.
> 2. НЕ дублировать работающий файловый `Customizations Hub` ([customizations.rs](file:///k:/New%20project%20IDE/app/src-tauri/src/commands/customizations.rs), префикс `/skill`): синхронизировать файловые скиллы с `ai_skills` и перед любым изменением существующей логики согласовывать с пользователем.

Таблицы в `app_state.db`:
```sql
CREATE TABLE IF NOT EXISTS ai_skills (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    trigger_symbol TEXT UNIQUE NOT NULL,
    target_agent TEXT NOT NULL CHECK (target_agent IN ('coder', 'reviewer', 'both')),
    rules_json TEXT NOT NULL,
    max_tokens_budget INTEGER NOT NULL DEFAULT 2000,
    is_enabled BOOLEAN NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS mcp_servers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    transport_type TEXT NOT NULL CHECK (transport_type = 'stdio'),
    binary_path TEXT NOT NULL,
    args_json TEXT NOT NULL,
    is_running BOOLEAN NOT NULL DEFAULT 0,
    pid INTEGER,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS mcp_tools (
    id TEXT PRIMARY KEY,
    server_id TEXT NOT NULL REFERENCES mcp_servers(id) ON DELETE CASCADE,
    tool_name TEXT NOT NULL,
    description TEXT NOT NULL,
    schema_json TEXT NOT NULL
);
```

---

### 3.4. Hardware & NFR Constraints
- **Контроль ОЗУ:** Жесткие аппаратные лимиты: LSP $\le 2048$ МБ, MCP/DAP $\le 1024$ МБ. Защита от OOM предотвращает вытеснение локальной LLM из системной ОЗУ (24 ГБ DDR4).
- **CPU Offload:** Модель `nomic-embed-text` для векторизации правил AI-навыков исполняется исключительно на CPU Xeon E5-2630 v4 через AVX2 (0 МБ расхода VRAM видеокарты AMD RX 580).
- **Скорость рестарта:** Респавн упавшего процесса языкового сервера $\le 150$ мс.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние | Визуальное представление в SCR-12 | Доступность действий | Переход в состояние |
| :--- | :--- | :--- | :--- |
| **`idle`** | Реестр навыков и таблица процессов отображают актуальный статус `🟢 Running` | Все тумблеры, вызовы инструментов и кнопки рестарта активны | Завершение опроса супервизора |
| **`loading`** | Скелетон списка процессов и карточек AI-навыков | Блокировка действий | Первичное открытие таба |
| **`partial/streaming`** | Пульсирующий индикатор векторизации правил навыка в `sqlite-vec` (<200 мс) | Интерфейс отзывчив | Включение нового AI-навыка |
| **`success/ready`** | Зеленый бейдж `🟢 Навык активен (@trigger зарегистрирован)` | Доступно автодополнение в чате | Завершение регистрации правил |
| **`empty`** | Карточка «Нет зарегистрированных локальных MCP инструментов» | Кнопка «Добавить Stdio MCP» | Отсутствие внешних инструментов |
| **`validation_error`** | Алерт: «Превышен лимит размера системного промпта навыка (>2000 токенов)» | Навык не активируется | Валидация манифеста навыка |
| **`system_error`** | Красный баннер: «Процесс LSP упал с ошибкой SIGSEGV (достигнут лимит 2048 МБ)» | Кнопка «Посмотреть лог / Рестарт» | Превышение лимита JobObject |
| **`disabled`** | Карточка навыка затенена, тумблер выключен, триггеры скрыты из чата | Включение по клику | Отключение навыка пользователем |
| **`retry`** | Желтый статус «Автоматический перезапуск процесса (попытка 2 из 3)...» | Ожидание респавна | Запуск политики авторестарта |
| **`cancel`** | Отмена запуска MCP инструмента по таймауту 10 сек | Возврат в нормальное состояние | Таймаут Stdio JSON-RPC |
| **`recovery`** | Алерт: «Частые падения процесса. Авторестарт приостановлен. Открыть дамп?» | Кнопка «Сбросить счетчик и запустить» | 3 падения подряд за 60 секунд |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)

#### Rust Unit Tests (`src-tauri/src/plugins/supervisor_tests.rs`):
```rust
#[test]
fn test_stdio_mcp_json_rpc_message_formatting() {
    let request = create_mcp_call_request(1, "query_schema", serde_json::json!({"table": "users"}));
    let serialized = serde_json::to_string(&request).unwrap();
    assert!(serialized.contains(r#""jsonrpc":"2.0""#));
    assert!(serialized.contains(r#""method":"tools/call""#));
}

#[tokio::test]
async fn test_job_object_kills_child_on_close() {
    let job = create_win32_job_object_with_limits(1024).unwrap();
    let mut cmd = std::process::Command::new("cmd.exe");
    cmd.arg("/c").arg("ping 127.0.0.1 -n 10 > nul");
    let child = spawn_in_job_object(cmd, &job).unwrap();
    let pid = child.id();
    
    // Закрываем дескриптор задания
    drop(job);
    tokio::time::sleep(tokio::time::Duration::from_millis(100)).await;
    
    // Проверяем, что процесс гарантированно уничтожен (ноль зомби)
    assert!(!is_process_alive(pid));
}
```

#### Vitest Frontend Tests (`src/features/plugins/__tests__/AiSkillsManager.test.tsx`):
- `AiSkillsManager.test.tsx`: Проверка переключения тумблера навыка и обновления набора триггеров.
- `ProcessSupervisor.test.tsx`: Проверка отображения потребления памяти и вызова IPC `restart_supervised_process`.

### 5.2. Интеграционные тесты Tauri IPC
- `test_skill_vectorization_pipeline()`: Регистрация навыка с 10 правилами $\rightarrow$ вызов векторизации $\rightarrow$ проверка появления эмбеддингов в `sqlite-vec` с 0 МБ аллокации в VRAM.
- `test_lsp_crash_and_hot_restart_under_150ms()`: Запуск тестового LSP-сервера $\rightarrow$ посылка сигнала аварийного завершения $\rightarrow$ замер времени до повторного появления активного статуса: строго $\le 150$ мс.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Регистрация шорт-триггеров `/skill` в реестре AI-навыков занимает $\le 15$ мс.
- [x] **AC-2:** Векторизация правил навыка моделью `nomic-embed-text` выполняется исключительно на CPU Xeon через AVX2 (0 МБ расхода VRAM видеокарты RX 580) за $\le 200$ мс.
- [x] **AC-3:** Все взаимодействия с локальными MCP-серверами ведутся строго через Stdio JSON-RPC без открытия сетевых портов.
- [x] **AC-4:** Все дочерние процессы изолируются в Win32 Job Objects с лимитами: LSP $\le 2048$ МБ, MCP/DAP $\le 1024$ МБ (`Job_Core_Inference` для `llama-server` без лимита ОЗУ).
- [x] **AC-5:** Перезапуск упавшего процесса языкового сервера выполняется за $\le 150$ мс без перезапуска интерфейса IDE (с circuit breaker при $\ge 3$ падений за 60 с).
- [x] **AC-6:** При закрытии IDE все дочерние процессы уничтожаются ядром ОС Windows благодаря флагу `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (ноль зомби-процессов).

### 5.4. Требования к Evidence Ledger
- **Команды запуска тестов:**
  ```powershell
  cargo test --package localghost-core --lib plugins::supervisor_tests
  pnpm vitest run src/features/plugins/__tests__/ProcessSupervisor.test.tsx
  ```
- **Ожидаемый вывод:** `test result: ok. 8 passed; 0 failed`. Время выполнения $\le 450$ мс.

---

## 6. Definition of Done (DoD)

- [x] Фичи [FEAT-SCR12-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-025-ai-skills-mcp-manager/README.md) и [FEAT-SCR12-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-026-lsp-dap-process-supervisor/README.md) закрыты.
- [x] Реализован реестр AI-навыков с интеграцией в `sqlite-vec` на CPU.
- [x] Реализован Stdio JSON-RPC транспорт для локальных MCP-серверов.
- [x] Реализован супервизор Win32 Job Objects с мониторингом RSS/CPU и автореспавном $\le 150$ мс.
- [x] Таблицы `ai_skills`, `mcp_servers`, `mcp_tools` зарегистрированы в `app_state.db` (миграция `version = 5`).
- [x] Все тесты успешно пройдены.
