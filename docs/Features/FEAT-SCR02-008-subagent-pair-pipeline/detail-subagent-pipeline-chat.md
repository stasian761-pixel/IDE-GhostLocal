# [FEAT-SCR02-008-SUB] Конвейер Кодер + Ревьюер, сплиттер панели и контекстный инжектор

> Родительская фича: [← FEAT-SCR02-008: Боковая панель AI-агента и парный конвейер](./README.md)  
> Нормативные инструкции субагентов: [`Subagents/coder.md`](file:///k:/New%20project%20IDE/Subagents/coder.md) и [`Subagents/reviewer.md`](file:///k:/New%20project%20IDE/Subagents/reviewer.md)  
> Регламент взаимодействия: [Rules/08-subagent-pipeline-rules.md](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md)

---

## 1. Назначение (Purpose)
Детальная техническая спецификация взаимодействия субагентов «Кодер + Ревьюер» (Киллер-фича №5): двухэтапная машина состояний с изолированным прогоном тестов Vitest, механика мышиного перетаскивания вертикального сплиттера `║` (Drag Resize) с дебаунсом персистентности, контекстный резолвер `@`-тегов и управление скользящим контекстным окном в локальной SQLite базе.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `user_prompt`: задача разработчика (напр. *«добавь расчет маржи с учетом уварки»*).
  - `mode`: активный режим работы (`'chat' | 'coder' | 'reviewer' | 'pair_pipeline'`).
  - `quote_reference`: опциональная ссылка на цитируемое сообщение агента/пользователя (Quote Mode: `message_id`, сниппет текста).
  - `context_attachments`: массив прикреплений контекста (`@folder`, `@file`, диапазон строк `file.ts#L10-L30`, drag-n-drop из дерева).
  - `context_mentions`: массив упоминаний `[@costCalculator.ts, @rules, @terminal]`.
  - `drag_delta_x`: смещение мыши при изменении ширины панели.
- **Выходные данные (Outputs):**
  - `PipelineStepEvent`: поток событий жизненного цикла (`CODER_STREAMING`, `RUNNING_TESTS`, `REVIEW_VERDICT`).
  - `VerifiedDiffPayload`: проверенный дифференциальный патч с прикрепленным протоколом тестов.
  - Побочный эффект: сохранение сообщений в таблице `agent_messages` SQLite.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий конвейера «Кодер + Ревьюер»:
1. **Запуск задачи:** Пользователь отправляет запрос в режиме «👥 Парный конвейер».
2. **Шаг 1 (Субагент «Кодер»):**
   - Инжектор собирает контекст файлов и активные правила из `learned_rules.json`.
   - Модель `Qwen2.5-Coder-7B` генерирует реализацию кода и соответствующий файл юнит-тестов Vitest.
3. **Шаг 2 (Субагент «Ревьюер»):**
   - Бэкэнд Rust запускает изолированный проверочный процесс (`npm test -- --run`).
   - Анализируются коды возврата, ошибки типов TypeScript и покрытие логики тестами.
4. **Ветвление верификации:**
   - *Успех (Exit Code 0, тесты зеленые):* Выставляется статус `✅ REVIEW PASSED`. В чате появляется кнопка `[ ⚡ Показать Diff в редакторе ]` ([FEAT-SCR02-007](../FEAT-SCR02-007-split-diff-viewer/README.md)).
   - *Сбой (Ошибки тестов или типов):* Формируется отчет об ошибке; задача автоматически возвращается Кодеру на доработку (итерация 1 из 2).
5. **Превышение лимита итераций:** Если после 2 циклов тесты не сошлись, конвейер останавливается и выводит разработчику детальный отчет с предложением скорректировать промпт.

### ASCII-диаграмма машины состояний конвейера:
```text
┌──────────────────────────┐
│ Пользовательский промпт  │
│ Режим: Парный конвейер   │
└────────────┬─────────────┘
             │
             ▼
┌──────────────────────────┐
│ 🧠 Инъекция контекста    │
│ (@файл + @rules RAG)     │
└────────────┬─────────────┘
             │
             ▼
┌──────────────────────────┐
│ 💻 Шаг 1: Субагент Кодер │
│ Генерация кода и тестов  │
└────────────┬─────────────┘
             │
             ▼
┌──────────────────────────┐
│ 🔍 Шаг 2: Ревьюер        │
│ Запуск Vitest + TypeCheck│
└────────────┬─────────────┘
             │
             ▼
      < Тесты пройдены? >─────────[НЕТ]──────────┐
             │                                   │
           [ДА]                                  ▼
             │                          < Итераций < 2? >──[НЕТ]──→ ┌──────────────────────────┐
             │                                   │                  │ ⚠️ Останов конвейера     │
             │                                 [ДА]                 │ Вывод лога разработчику  │
             │                                   │                  └──────────────────────────┘
             ▼                                   ▼
┌──────────────────────────┐            ┌──────────────────┐
│ ✅ REVIEW PASSED         │            │ 🔄 Автоисправление│
│ Кнопка «Показать Diff»   │            │ Кодером по логам │
└────────────┬─────────────┘            └────────┬─────────┘
             │                                   │
             ▼                                   └──────────────────┘ (возврат к Шагу 2)
┌──────────────────────────┐
│ Переход в FEAT-007       │
│ (Monaco Diff Editor)     │
└──────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и алгоритмы (Detailed Rules)

### 4.1. Механика интерактивного сплиттера `║` (Draggable Resize Handle)
- Область захвата сплиттера: ширина 6 px с ховер-подсветкой акцентным цветом темы.
- Ограничение ширины панели чата: `min: 280px`, `max: 800px`.
- При отпускании кнопки мыши (`mouseup`) ширина сохраняется в таблице `workspace_settings` с дебаунсом 300 мс.
- Двойной клик по сплиттеру сбрасывает ширину к эталонному значению по умолчанию (380 px).

### 4.2. Изоляция проверочных тестов
Прогон тестов субагентом «Ревьюер» выполняется в изолированной временной директории с использованием виртуальной файловой системы, чтобы исключить загрязнение рабочего дерева до подтверждения пользователем.

### 4.3. Интерактивный режим цитирования (Quote Mode & InlineQuoteCanvas)
- **Монолитный rich-текстовый холст (`InlineQuoteCanvas`):** ввод промпта и цитирование объединены в единый бесшовный контейнер `contenteditable="true"` без внутренних рамок, дублирующих обводок и визуальных разрывов.
- **Инлайн-позиционирование цитат:** цитата вставляется чипом прямо в активную позицию курсора/каретки пользователя (с сохранением `lastSavedRangeRef`), позволяя писать текст до и после сниппета.
- **Строгая дедупликация:** исключено повторное встраивание одинаковых фрагментов цитат как на уровне стора `chatStore`, так и в самом холсте.
- **Плавающий тултип без обрезки:** подробный сниппет и роль автора цитаты отображаются в плавающем оверлее с `position: fixed` и `z-[9999]`, гарантируя отсутствие обрезки блоками с `overflow-y: auto`.
- **Режим параллельного вопроса (Side Question):** открытие изолированной вкладки `SideQuestionPane` для быстрых вопросов без сброса контекста и хода основного парного конвейера.

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### TypeScript DTO интерфейсы:
```typescript
export type AgentMode = 'chat' | 'coder' | 'reviewer' | 'pair_pipeline';

export interface ChatMessage {
  id: string;
  sender: 'user' | 'coder' | 'reviewer' | 'system';
  content: string;
  timestamp: number;
  tokensCount?: number;
  status?: 'thinking' | 'review_passed' | 'review_failed' | 'diff_ready';
  diffPatch?: string;
  testSummary?: {
    passed: number;
    failed: number;
    durationMs: number;
  };
}

export interface RunTestParams {
  testCode: string;
  sourceCode: string;
  targetModulePath: string;
}

/** Запись итерации прогона конвейера в таблице subagent_runs (DDL-03) */
export interface SubagentRunRecord {
  id: string;
  messageId: string;
  sessionId: string;
  userId: string;
  traceId?: string;
  parentRunId?: string;
  role: 'coder' | 'reviewer';
  iterationNumber: 1 | 2;
  status: 'pending' | 'processing' | 'done' | 'failed';
  testFramework: 'vitest';
  testsTotal: number;
  testsPassed: number;
  testsFailed: number;
  typeErrorsCount: number;
  lintErrorsCount: number;
  testOutputLog?: string;
  reviewFeedback?: string;
  filesAffectedJson: string[];
  diffPatch?: string;
  verdict?: 'REVIEW_PASSED' | 'REVIEW_FAILED' | 'BLOCKED';
  checkpointId?: string;
  modelVersion: string;
  tokensInput: number;
  tokensOutput: number;
  costMicros: number;
  processingMs: number;
}
```

### Персистентность прогонов конвейера в SQLite (DDL-03: `subagent_runs`):
Каждая итерация работы Кодера и Ревьюера (итерация 1 и повторная итерация 2 при наличии замечаний) атомарно фиксируется в таблице `subagent_runs`:
1. **Старт итерации:** создание записи со статусом `'processing'`, фиксацией входных токенов и времени запуска.
2. **Завершение этапа Кодера:** сохранение `diff_patch`, списка затронутых файлов `files_affected_json` и времени работы `processing_ms`.
3. **Завершение этапа Ревьюера:** запись метрик тестов (`tests_total`, `tests_passed`, `tests_failed`), ошибок типизации `type_errors_count`, вердикта (`'REVIEW_PASSED'` или `'REVIEW_FAILED'`), лога консоли `test_output_log` и `review_feedback`.
4. **Связка итераций:** при переходе ко второй итерации поле `parent_run_id` второй записи ссылается на `id` первой итерации, сохраняя аудит исправлений.

### Контракт команд Tauri Core (Rust):
```rust
#[tauri::command]
pub async fn execute_reviewer_tests(params: RunTestParams) -> Result<TestExecutionResult, String>;

#[tauri::command]
pub async fn record_subagent_run(run: SubagentRunRecord) -> Result<String, String>;

#[tauri::command]
pub async fn get_chat_history(session_id: String) -> Result<Vec<ChatMessage>, String>;

#[tauri::command]
pub async fn save_chat_message(message: ChatMessage) -> Result<(), String>;

#[tauri::command]
pub async fn update_panel_layout(panel_id: String, width_px: u32) -> Result<(), String>;
```

---

### 5.2. Протокол авторизации инференса (127.0.0.1:8080)
Все исходящие HTTP/SSE запросы к локальному сайдкару инференса `llama-server.exe` обязаны передавать заголовок динамической авторизации:
```http
POST /v1/chat/completions HTTP/1.1
Host: 127.0.0.1:8080
Content-Type: application/json
Authorization: Bearer <LOCAL_SECRET>
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код ошибки | Причина возникновения | Реакция интерфейса (UI) | Сценарий восстановления |
|---|---|---|---|
| `ERR_TEST_EXEC_TIMEOUT` | Тестовый скрипт завис в бесконечном цикле (>10 с) | Принудительный kill процесса PTY | Ревьюер помечает тест как `TIMEOUT` и требует оптимизации |
| `ERR_MODEL_DESYNC` | Разрыв локального сокета при стриминге ответа | Желтый бейдж в сообщении | Кнопка «Повторить запрос с того же места» |
| `ERR_CONTEXT_LIMIT` | История сообщений превышает лимит окна LLM | Алертирующий бейдж в шапке чата | Автоматическая фоновая суммаризация контекста |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Пользователь нажал «Стоп» во время работы Ревьюера):** Фоновый процесс `npm test` мгновенно получает сигнал `SIGTERM`, состояние сбрасывается в `Idle` без зависших зомби-процессов в Windows.
- **Кейс 2 (Изменение размера окна IDE меньше ширины панели):** Если ширина окна < 900 px, панель автоматически сжимается до 280 px, либо сворачивается в плавающий оверлей по требованию.
- **Кейс 3 (Файл тестов отсутствует у проекта):** Ревьюер самостоятельно генерирует тестовый суит `*.test.ts` по шаблонам Vitest и выполняет его в режиме in-memory.
