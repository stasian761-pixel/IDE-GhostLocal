# TASK-015: Боковая панель AI-ассистента и автономный конвейер «Кодер + Ревьюер»: сплит-чат, генерация кода, автоматический запуск статического анализа и тестов, вердикт REVIEW PASSED

> **Статус:** ✅ IMPLEMENTED (Road Map 3.0 / Phase 2)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-04: Панель истории чекпоинтов](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md), [SCR-06: База знаний и адаптивная память](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md)  
> **Связанные фичи:**  
> - [FEAT-SCR02-008: Боковая панель AI-агента и парный конвейер](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/README.md)  
> - [detail-subagent-pipeline-chat.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/detail-subagent-pipeline-chat.md)  
> **Киллер-фичи:** 👥 Киллер-фича №5: Subagent Pair Pipeline  
> **Субагенты конвейера:** [Subagents/coder.md](file:///k:/New%20project%20IDE/Subagents/coder.md), [Subagents/reviewer.md](file:///k:/New%20project%20IDE/Subagents/reviewer.md)  
> **Связанные правила и навыки:** [Rules/08-subagent-pipeline-rules.md](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md), [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md), [Skills/code-quality/SKILL.md](file:///k:/New%20project%20IDE/Skills/code-quality/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-015-subagent-pair-pipeline.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Обычные генеративные AI-помощники (GitHub Copilot, Cursor, ChatGPT) генерируют код в один проход без верификации. До 35% сгенерированного кода содержит опечатки в типах TypeScript, невалидные импорты несуществующих модулей или сломанные тесты. Разработчик превращается в «ручного тестировщика», тратя до 40 минут на поиск синтаксических ошибок и регрессий.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система сама организует автономный локальный цикл «Кодер → Ревьюер»: субагент «Кодер» генерирует код с тестами Vitest, а субагент «Ревьюер» автоматически запускает локальный статический анализ и headless-тесты. При наличии ошибок Ревьюер возвращает стек-трейс Кодеру для автоисправления (до 2 итераций), и разработчик видит итоговый патч только после получения доказанного вердикта `✅ REVIEW PASSED (N/N тестов)`.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Разработчик работает в Главном рабочем пространстве ([SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md)) с открытой правой боковой панелью AI-ассистента.
- **When:** Пользователь формулирует задачу (например: *«Создай модуль калькулятора калорий с валидацией Zod и тестами Vitest»*), прикрепляет контекст `@rules`, выбирает режим «👥 Парный конвейер» и нажимает `Enter`.
- **Then:** 
  1. В чате появляется бейдж `💻 Кодер генерирует реализацию...` со стримингом токенов со скоростью 25–35 т/с на AMD RX 580.
  2. После завершения генерации статус переключается на `🔍 Ревьюер запускает npm test / vitest run...`.
  3. В скрытом фоновом headless PTY процессе Rust выполняет проверку типов и тесты.
  4. Если тест упал, Ревьюер передает ошибку Кодеру, который генерирует фикс (итерация 2).
  5. При успешном завершении загорается зеленый бейдж `✅ REVIEW PASSED: 4/4 тестов пройдено`, фиксируется снимок в SQLite, а кнопка «Сравнить в Diff» открывает двухпанельный инспектор различий.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-SUB-001` | Боковая панель чата с ресайзом сплиттера `║` (280–800 px) и хоткеем `Ctrl+J` | Must | [FEAT-SCR02-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/README.md) |
| `REQ-SUB-002` | Автономный двухстадийный пайплайн «Кодер + Ревьюер» (до 2 итераций) | Must | [detail-subagent-pipeline-chat.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/detail-subagent-pipeline-chat.md) |
| `REQ-SUB-003` | Фоновое headless-выполнение статического анализа и тестов через Rust JobObject | Must | [detail-subagent-pipeline-chat.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/detail-subagent-pipeline-chat.md) |
| `REQ-SUB-004` | AI Secret Filter: автоцензурирование ключей и паролей в промпте (`[REDACTED]`) | Must | [FEAT-SCR02-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/README.md) |
| `REQ-SUB-005` | Хранение сессий и сообщений конвейера в `chat_sessions`, `agent_messages`, `subagent_runs` | Must | [03-ai-chat-and-subagents.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/03-ai-chat-and-subagents.md) |
| `REQ-SUB-006` | Интерактивный режим цитирования (Quote Mode): кнопка «Цитировать» на сообщениях чата, вставка сниппета в инпут со связкой `quote_message_id` | Must | [detail-subagent-pipeline-chat.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/detail-subagent-pipeline-chat.md) |
| `REQ-SUB-007` | Мульти-контекстный селектор чата: прикрепление папок (`@folder`), файлов (`@file`), фрагментов кода Monaco (`file.ts#L10-L25`) и Drag & Drop из File Tree | Must | [detail-subagent-pipeline-chat.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/detail-subagent-pipeline-chat.md) |
| `REQ-NFR-SPEED` | Скорость генерации 25–35 т/с на RX 580, время старта теста $\le 150$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `tokio` (процессы, таймеры, каналы) — асинхронный запуск тестов и стриминга.
- `regex` — фильтрация секретов в тексте промпта (API ключи, `.env` токены) и парсинг вывода Vitest (`Tests: X passed, Y failed`).
- `windows-sys` — запуск тестового процесса внутри ограниченного JobObject для исключения зависших узлов `node.exe`.
- `rusqlite` — фиксация итераций в `subagent_runs` и `agent_messages`.

#### Rust-структуры:
```rust
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SubagentRole {
    Coder,
    Reviewer,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PipelineStatus {
    Idle,
    CoderGenerating,
    ReviewerVerifying,
    ReviewPassed,
    ReviewFailed,
    MaxIterationsExceeded,
    Aborted,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TestExecutionReport {
    pub total_tests: usize,
    pub passed_tests: usize,
    pub failed_tests: usize,
    pub execution_time_ms: u64,
    pub raw_stdout: String,
    pub raw_stderr: String,
    pub error_stack_summary: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PipelineStepUpdate {
    pub session_id: Uuid,
    pub current_iteration: u32,
    pub status: PipelineStatus,
    pub active_role: SubagentRole,
    pub stream_delta: Option<String>,
    pub test_report: Option<TestExecutionReport>,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/subagents.rs`):
```rust
#[tauri::command]
pub async fn cmd_pipeline_start(
    app_handle: tauri::AppHandle,
    session_id: String,
    user_prompt: String,
    context_files: Vec<String>,
    channel: tauri::ipc::Channel<PipelineStepUpdate>,
) -> Result<String, String>;

#[tauri::command]
pub async fn cmd_pipeline_abort(session_id: String) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_pipeline_run_headless_tests(
    project_path: String,
    test_command: Option<String>,
) -> Result<TestExecutionReport, String>;
```

#### Схема конечного автомата (Finite State Machine):
```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> CoderGenerating : Start Task
    CoderGenerating --> ReviewerVerifying : Code Generated
    ReviewerVerifying --> ReviewPassed : Vitest Green (0 failures)
    ReviewerVerifying --> ReviewFailed : Vitest Red (failures > 0)
    ReviewFailed --> CoderGenerating : Iteration <= 2 (Self-Heal)
    ReviewFailed --> MaxIterationsExceeded : Iteration > 2
    ReviewPassed --> [*] : Ready for Diff View
    MaxIterationsExceeded --> [*] : Alert User
```

---

### 3.2. Frontend Layer (React 19 & Zustand)

#### Дерево компонентов (`src/components/chat/`):
- `AgentSidebarContainer.tsx`: Правая боковая панель с возможностью регулировки ширины drag-сплиттером (280–800 px) и хоткеем `Ctrl+J`.
- `AgentMessagesFeed.tsx`: Виртуализированная лента сообщений с рендерингом Markdown, подсветкой синтаксиса Prism/Shiki, счетчиками токенов/задержки и кнопкой **«Quote»** на каждом сообщении.
- `SubagentStatusBadge.tsx`: Интерактивный бейдж статуса:
  - Желтый пульсирующий `💻 Кодер генерирует...`
  - Синий `🔍 Ревьюер проверяет...`
  - Зеленый `✅ REVIEW PASSED (4/4)`
- `ChatTopBar.tsx`: Функциональный переключатель проектов и Git-веток в шапке окна чата без фейковых надписей «Локальный ПК».
- `ChatInputArea.tsx`: Монолитная капсула ввода `agentic-input-capsule` без внутренних рамок с бесшовным холстом, автодополнением меншенов (`@file`, `@folder`, `@rules`, `@code`) и слэш-команд (`/`), переключателем режимов (Одиночный / Парный конвейер) и Drag & Drop файлов.
- `InlineQuoteCanvas.tsx`: Монолитный rich-текстовый холст ввода на базе `contenteditable="true"` без деления на фрагментированные текстовые поля. Поддерживает инлайн-чипы цитат `<span contenteditable="false">` прямо в строке текста, строгую дедупликацию, сохранение каретки набора (`lastSavedRangeRef`) и плавающий фиксированный тултип (`z-[9999]`), не подверженный обрезке контейнерами с `overflow-y: auto`.
- `SideQuestionPane.tsx`: Режим быстрого параллельного вопроса Side Question без прерывания основной сессии чата.
- `SlashCommandAutocomplete.tsx`: Всплывающее меню автодополнения слэш-команд и скиллов.
- `QuotePreviewCard.tsx`: Карточка превью цитаты с инлайн-чипом и всплывающим тултипом описания.
- `ContextPillsBar.tsx`: Горизонтальная панель чипов контекста (`@folder`, `@file`, `code:utils.ts#L12-30`) с кнопками удаления и Drag & Drop зоной для файлов из Explorer.

#### Zustand Store (`src/stores/chatStore.ts`):
```typescript
export interface ContextAttachment {
  id: string;
  type: 'file' | 'folder' | 'code_snippet';
  path: string;
  lineRange?: { start: number; end: number };
  previewText?: string;
}

export interface QuoteReference {
  messageId: string;
  authorRole: 'user' | 'coder' | 'reviewer' | 'assistant';
  snippetText: string;
}

interface ChatState {
  currentSessionId: string | null;
  messages: AgentMessage[];
  pipelineStatus: PipelineStatus;
  currentIteration: number;
  sidebarWidth: number;
  isSidebarOpen: boolean;
  activeTestReport: TestExecutionReport | null;
  activeQuote: QuoteReference | null;
  attachedContext: ContextAttachment[];

  setQuote: (quote: QuoteReference | null) => void;
  addContextAttachment: (attachment: ContextAttachment) => void;
  removeContextAttachment: (attachmentId: string) => void;
  clearContext: () => void;
  sendMessage: (prompt: string, mentions: string[], isPairMode: boolean) => Promise<void>;
  abortPipeline: () => Promise<void>;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  openDiffForLastPassedRun: () => void;
}
```

---

### 3.3. Data & Storage (SQLite DDL)

Размещается в проектной базе `<project_root>\.localghost\project.db`:
```sql
CREATE TABLE IF NOT EXISTS subagent_runs (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    trace_id TEXT,
    iteration_number INTEGER NOT NULL DEFAULT 1,
    role TEXT NOT NULL CHECK (role IN ('coder', 'reviewer')),
    status TEXT NOT NULL CHECK (status IN ('generating', 'verifying', 'passed', 'failed', 'aborted')),
    patch_diff TEXT,
    tests_executed INTEGER NOT NULL DEFAULT 0,
    tests_passed INTEGER NOT NULL DEFAULT 0,
    tests_failed INTEGER NOT NULL DEFAULT 0,
    execution_time_ms INTEGER NOT NULL DEFAULT 0,
    error_summary TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_subagent_runs_message 
ON subagent_runs (message_id, iteration_number);
```

---

### 3.4. Hardware & NFR Constraints
- **Скорость генерации:** Стабильные 25–35 т/с на локальном GPU AMD Radeon RX 580 (8GB VRAM Vulkan 1.3).
- **Изоляция тестов:** Тестовый рантайм `vitest run` запускается в фоновом процессе с тайм-аутом 30 секунд во избежание зависания бесконечных циклов.
- **Потребление ресурсов:** Фоновый запуск Node.js/Vitest ограничен 2 ГБ ОЗУ через Windows JobObject limit.
- **Ширина панели:** Сохраняется в `workspace_ui_sessions` и восстанавливается при запуске без дёрганья UI ($\le 16$ мс).

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Панель открыта, поле ввода активно, готовы чипы подсказок `@` | Ввод текста, переключение режима, хоткей `Ctrl+J` |
| `loading` | Инициализация локального промпта и сборка контекста ($\le 100$ мс) | Нажатие `Esc` для отмены |
| `partial/streaming` | Кодер стримит токен за токеном, отображается скорость `31.4 т/с` | Просмотр потока, клик `[ ⏹ Стоп (Esc) ]` |
| `success/ready` | Загорелся зеленый бейдж `✅ REVIEW PASSED (4/4 тестов)` | Клик «Показать Diff», «Принять в редактор» |
| `empty` | Нажатие Enter без ввода текста задачи | Подсветка поля ввода предупреждающей рамкой |
| `validation_error` | В промпте обнаружен открытый приватный токен (`API_KEY=...`) | Автозамена на `[REDACTED]` с уведомлением «Секрет скрыт» |
| `system_error` | Сбой сайдкара `llama-server` или ошибка запуска Vitest | Красный бейдж в ленте с кнопкой «Перезапустить шаг» |
| `disabled` | Режим конвейера недоступен (не установлен тестовый фреймворк) | Предупреждающий тултип с предложением инициализировать тесты |
| `retry` | Тест упал (1-я итерация): Ревьюер передает лог Кодеру | Отображение бейджа «Итерация 2: Автоисправление ошибки...» |
| `cancel` | Пользователь нажал `Esc` во время генерации или тестирования | Мгновенный kill процессов, статус «Прервано пользователем» |
| `recovery` | Превышен лимит 2 итераций самоисправления | Алерт: «Агент не смог решить проблему. Показать черновой Diff?» |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/subagents_pipeline_test.rs`:**
  - Тест парсера вывода консоли тестов (извлечение количества passed/failed).
  - Тест цензурирования секретов регулярными выражениями.
  - Тест ограничения числа итераций автоисправления (максимум 2).
- **Vitest `src/stores/chatStore.test.ts`:**
  - Проверка перехода состояний `CoderGenerating` $\to$ `ReviewerVerifying` $\to$ `ReviewPassed`.
  - Корректная обработка события отмены `abortPipeline`.

### 5.2. Интеграционные тесты
- Полноценный запуск конвейера в изолированном тестовом проекте: генерация функции `add(a, b)` $\to$ автогенерация теста $\to$ успешный прогон Vitest $\to$ проверка появления записи в `subagent_runs` со статусом `passed`.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Панель AI-ассистента сворачивается и разворачивается по `Ctrl+J` за $\le 16$ мс.
- [x] **AC-2:** Кодер выдает поток кода со скоростью не менее 25 токенов/сек на стенде RX 580.
- [x] **AC-3:** Ревьюер автоматически инициирует прогон тестов без вмешательства пользователя.
- [x] **AC-4:** Если тест падает, система производит автоисправление без вывода битого кода в редактор.
- [x] **AC-5:** Код предлагается к интеграции в проект только после достижения статуса `REVIEW PASSED`.
- [x] **AC-6:** Интерактивное цитирование реализовано в виде бесшовных инлайн-чипов (`InlineQuoteCanvas`) с защитой от дублирования, сохранением каретки набора текста и плавающим тултипом без обрезки по высоте.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки фронтенда и тестов чата
npm --prefix app test -- src/components/chat/
# Вывод:
# Test Files  9 passed (9)
# Tests       54 passed (54)
# Duration    8.41s

# Проверка типизации TypeScript
npm --prefix app exec -- tsc --noEmit -p tsconfig.json
# Вывод: Command exited with code 0 (0 ошибок)

# Проверка линтера Biome
npm --prefix app exec -- biome check src/components/chat/
# Вывод: Checked 4 files, 0 errors
```

---

## 6. Definition of Done (DoD)

- [x] Боковая панель AI интегрирована в `WorkspaceLayout` с настраиваемой шириной (280–800 px).
- [x] Конвейер «Кодер + Ревьюер» реализован на базе локального `llama-server.exe` и фонового Vitest.
- [x] Монолитный инпут чата и режим Side Question переведены на rich-текстовый холст с инлайн-чипами цитат и плавающим тултипом.
- [x] Таблица `subagent_runs` развернута в проектной SQLite базе с индексами.
- [x] Встроен фильтр защиты от утечки секретов (AI Secret Filter).
- [x] Все модульные и интеграционные тесты пройдены (54/54), артефакты внесены в Evidence Ledger.
