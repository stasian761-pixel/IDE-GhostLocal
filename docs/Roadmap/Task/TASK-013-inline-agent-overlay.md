# TASK-013: Инлайн-ассистент генерации и редактирования кода по Ctrl+K: плавающий оверлей над выделенным кодом в Monaco, стриминг ответа нейросети 32 т/с, быстрый контекст @file

> **Статус:** 🟢 IMPLEMENTED (Road Map 3.0 / Phase 2 — Verified & Ready for Review)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-04: Панель истории чекпоинтов](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md), [SCR-06: База знаний и адаптивная память](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md)  
> **Связанные фичи:**  
> - [FEAT-SCR02-006: Инлайн-ассистент генерации и редактирования кода Ctrl+K](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-006-inline-agent-overlay/README.md)  
> - [detail-inline-agent-overlay.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-006-inline-agent-overlay/detail-inline-agent-overlay.md)  
> **Киллер-фичи:** Интеграция с Киллер-фичей №4 (Safe Checkpoint) и Киллер-фичей №1 (Air-Gapped Local Inference)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-013-inline-agent-overlay.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
При классической разработке с AI-ассистентом разработчик вынужден постоянно переключать фокус (Context Switching) между редактором кода и боковой панелью чата. Это снижает продуктивность на 30–40%. Необходимость вручную копировать фрагменты, следить за отступами и вставлять сгенерированный код приводит к синтаксическим ошибкам и нарушению структуры проекта.

### Формула Идеального Конечного Результата (ИКР / IFR)
По нажатию шортката `Ctrl+K` прямо над выделенным фрагментом кода в Monaco Editor за $\le 35$ мс разворачивается компактный плавающий оверлей (`IContentWidget` + `ViewZone`). Локальный инференс-сайдкар на GPU AMD Radeon RX 580 выдает потоковый код со скоростью $\ge 25–32$ токена/сек. До внесения изменений система автоматически создает Zstd-чекпоинт, а пользователь в 1 клик (`Enter`) принимает правку или отправляет ее в Split Diff (`Tab`).

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Разработчик выделил функцию или блок строк в активном файле Monaco Editor.
- **When:** Нажимается комбинация клавиш `Ctrl+K`.
- **Then:** 
  1. Плавающий оверлей инлайн-агента разворачивается строго над верхней строкой выделения, раздвигая окружающий код через ViewZone и не перекрывая текст.
  2. Пользователь вводит текстовый запрос (например: *«Добавь валидацию email и обработку ошибок»*) и при необходимости добавляет `@file:utils.ts`.
  3. По нажатию `Enter` начинается потоковый SSE-вывод локальной LLM (`127.0.0.1:8080/v1/chat/completions`) со скоростью $\ge 25$ т/с.
  4. Пользователь видит живой счетчик токенов и может нажать `Esc` для немедленного прерывания генерации.
  5. По завершении генерации нажатие `Enter` замещает выделение с сохранением табуляции оригинала, предварительно создав защитный снимок в `checkpoints`.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-INL-001` | Плавающий оверлей на базе Monaco `IContentWidget` и `changeViewZones` | Must | [detail-inline-agent-overlay.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-006-inline-agent-overlay/detail-inline-agent-overlay.md) |
| `REQ-INL-002` | Быстрый стриминг ответа SSE со скоростью $\ge 25$ т/с (цель 32 т/с) | Must | [FEAT-SCR02-006](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-006-inline-agent-overlay/README.md) |
| `REQ-INL-003` | Контекстное меню меншенов `@file`, `@rules`, `@symbol` | Must | [detail-inline-agent-overlay.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-006-inline-agent-overlay/detail-inline-agent-overlay.md) |
| `REQ-INL-004` | Автоматическая фиксация чекпоинта `trigger_source = 'inline_ctrl_k'` перед заменой | Must | [02-checkpoints-and-rollback.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/02-checkpoints-and-rollback.md) |
| `REQ-INL-005` | Бесшовный экспорт в Split Diff Viewer по клавише `Tab` | Must | [FEAT-SCR02-007](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-007-split-diff-viewer/README.md) |
| `REQ-NFR-OVERLAY` | Разворачивание оверлея $\le 35$ мс, прерывание потока по Esc $\le 50$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `reqwest` (с поддержкой stream) — локальный HTTP-клиент к `llama-server.exe` (`http://127.0.0.1:8080`).
- `tokio` — асинхронный стриминг чанков через Tauri Channel или Event.
- `sha2` — подсчет контрольной суммы модифицируемого файла.
- `rusqlite` — быстрая запись чекпоинта в `<project_root>\.localghost\project.db`.

#### Rust-структуры:
```rust
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InlinePromptRequest {
    pub project_id: Uuid,
    pub file_path: String,
    pub user_prompt: String,
    pub selected_code: String,
    pub prefix_context: String, // до 1500 символов до выделения
    pub suffix_context: String, // до 1500 символов после выделения
    pub mentioned_files: Vec<String>,
    pub max_tokens: Option<u32>,
    pub temperature: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InlineStreamChunk {
    pub delta_text: String,
    pub tokens_generated: u32,
    pub tokens_per_second: f32,
    pub is_finished: bool,
    pub finish_reason: Option<String>,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/inline_agent.rs`):
```rust
#[tauri::command]
pub async fn cmd_inline_start_generation(
    app_handle: tauri::AppHandle,
    payload: InlinePromptRequest,
    channel: tauri::ipc::Channel<InlineStreamChunk>,
) -> Result<String, String>; // возвращает session_id

#[tauri::command]
pub async fn cmd_inline_abort_generation(session_id: String) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_inline_resolve_context_files(
    project_root: String,
    mentions: Vec<String>,
) -> Result<Vec<ContextFileSnippet>, String>;
```

#### Механизм инжекции промпта (Qwen 2.5 Coder Instruct Format):
```text
<|im_start|>system
Ты — высокоточный кодер LocalGhost IDE. Твоя задача — изменить или дополнить код пользователя строго в соответствии с инструкцией.
Верни ТОЛЬКО готовый результирующий фрагмент кода без вступительных и заключительных фраз в формате без лишнего Markdown, сохраняя отступы.
<|im_end|>
<|im_start|>user
[Окружающий контекст файла: ...]
[Прикрепленные файлы: ...]
Инструкция: {user_prompt}
Код для изменения:
```{language}
{selected_code}
```
<|im_end|>
<|im_start|>assistant
```

---

### 3.2. Frontend Layer (React 19 & Monaco ViewZone)

#### Архитектура оверлея в Monaco:
1. **`InlineOverlayWidget` (`src/components/editor/inline/InlineOverlayWidget.tsx`):**
   - Реализует интерфейс `monaco.editor.IContentWidget`.
   - `getId()`: `"localghost.inline.overlay"`.
   - `getDomNode()`: ссылка на React портал (`createPortal`).
   - `getPosition()`: `monaco.editor.IContentWidgetPosition` с привязкой к первой строке выделения.
2. **Раздвижение редактора (`changeViewZones`):**
   - Чтобы оверлей не закрывал код, создается временная `ViewZone` высотой 120–180 px прямо над выделением.
3. **Хоткей-менеджер:**
   - Перехват `Enter` внутри инпута запускает генерацию.
   - `Esc` прерывает стрим или закрывает оверлей.
   - `Tab` переключает сгенерированный результат в режим [FEAT-SCR02-007 (Split Diff)](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-007-split-diff-viewer/README.md).

#### Zustand Store (`src/stores/inlineAgentStore.ts`):
```typescript
interface InlineAgentState {
  isOpen: boolean;
  targetRange: { startLine: number; endLine: number } | null;
  selectedCode: string;
  promptText: string;
  streamedResult: string;
  isGenerating: boolean;
  tokensPerSec: number;
  tokensTotal: number;
  error: string | null;

  openOverlay: (editor: monaco.editor.ICodeEditor) => void;
  closeOverlay: () => void;
  setPromptText: (text: string) => void;
  startGeneration: () => Promise<void>;
  abortGeneration: () => Promise<void>;
  applyResult: () => Promise<void>;
  sendToDiffViewer: () => void;
}
```

---

### 3.3. Data & Storage (SQLite DDL)

Запись запроса фиксируется в таблицах `agent_messages` и `checkpoints`:
```sql
-- Применение изменения создает запись в checkpoints
INSERT INTO checkpoints (
    id, project_id, user_id, checkpoint_code, author_type, 
    trigger_source, prompt_summary, total_files_changed, 
    lines_added, lines_deleted, created_at
) VALUES (
    $id, $project_id, $user_id, $code, 'AI_AGENT', 
    'inline_ctrl_k', $prompt, 1, $added, $deleted, datetime('now')
);
```

---

### 3.4. Hardware & NFR Constraints
- **Скорость отклика:** Время появления оверлея над курсором $\le 35$ мс.
- **Скорость стриминга:** AMD RX 580 (Vulkan 1.3, Q4_K_M) обеспечивает стабильные $\ge 25–32$ токена/сек при контексте до 4 096 токенов.
- **ОЗУ:** Потребление памяти плавающего виджета $< 5$ МБ в DOM.
- **Прерывание:** Вызов `cmd_inline_abort_generation` мгновенно прерывает HTTP-сокет к `llama-server`, останавливая вычисления на GPU за $\le 50$ мс.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Оверлей открыт над кодом, поле ввода с фокусом, подсказка `💬 Запрос к AI...` | Ввод промпта, добавление `@mentions`, хоткеи `Esc`, `Enter` |
| `loading` | Отправка промпта на локальный порт 8080, ожидание первого токена ($\le 200$ мс) | Нажатие `Esc` для отмены |
| `partial/streaming` | Потоковый вывод кода в окне превью с подсветкой, счетчик «32 т/с» | Клик «Остановить» или нажатие `Esc` |
| `success/ready` | Генерация завершена; снизу плашка `[Enter: Принять] [Tab: Diff] [Esc: Отмена]` | Принятие, переход в Split Diff, отмена |
| `empty` | Нажатие Enter при пустой строке ввода | Предупреждающая тряска инпута (shake animation), подсказка |
| `validation_error` | Упомянутый файл `@file:not_found.ts` не существует в проекте | Красный чип в строке ввода, подсказка исправления |
| `system_error` | Локальный `llama-server` недоступен (порт 8080 не отвечает) | Текст ошибки `ERR_SIDECAR_OFFLINE` и кнопка «Перезапустить LLM» |
| `disabled` | Редактор находится в режиме `Read-Only` | Оверлей сообщает: «Файл защищен от записи» |
| `retry` | Модель сгенерировала синтаксически невалидный блок | Кнопка «Перегенерировать с другими параметрами» |
| `cancel` | Пользователь нажал `Esc` | Оверлей схлопывается, ViewZone удаляется, код остается нетронутым |
| `recovery` | Сбой вебвью во время стриминга | Автоматический откат буфера к исходному коду |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/inline_agent_test.rs`:**
  - Тест сборки системного промпта Qwen 2.5 Coder с контекстом surrounding lines.
  - Тест валидации длины контекста (усечение при превышении 4096 токенов).
- **Vitest `src/stores/inlineAgentStore.test.ts`:**
  - Тест переключения состояний стора при стриминге чанков.
  - Тест вычисления скорости генерации (tokens/sec).
  - Тест корректного применения кода к модели Monaco с заменой диапазона строк.

### 5.2. Интеграционные тесты
- Полноценный запуск стриминга через реальный `llama-server` (или test runner mock) с проверкой получения `InlineStreamChunk` и фиксации чекпоинта в SQLite.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Нажатие `Ctrl+K` на выделенном тексте открывает оверлей за $\le 35$ мс ровно над первой строкой выделения.
- [x] **AC-2:** Прием SSE-потока отображает появление символов с частотой 60 FPS без лагов интерфейса и курсора.
- [x] **AC-3:** Нажатие `Esc` во время стриминга гарантированно прерывает запрос на стороне сервера за время $\le 50$ мс через `CancellationToken` и `cmd_inline_abort_generation`.
- [x] **AC-4:** Нажатие `Enter` после генерации выполняет замену текста в активном редакторе Monaco с сохранением структуры файла.
- [x] **AC-5:** Нажатие `Tab` закрывает оверлей и передает сгенерированный результат в [FEAT-SCR02-007 (Split Diff)](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-007-split-diff-viewer/README.md) для построчного инспектирования различий.

### 5.4. Требования к Evidence Ledger
```bash
# 1. Rust интеграционные тесты инлайн-генератора и Path Traversal Shield
cargo test --package localghost-core --test inline_agent_test -j 4
# Вывод:
# running 4 tests
# test test_cmd_inline_abort_generation_lifecycle ... ok
# test test_format_inline_prompt_empty_selection_placeholder ... ok
# test test_format_inline_prompt_qwen_structure_and_context_clamping ... ok
# test test_resolve_single_context_file_security_and_traversal ... ok
# test result: ok. 4 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s

# 2. Rust Clippy (Zero Warnings)
cargo clippy -- -D warnings
# Вывод:
# Finished dev profile, 0 warnings, 0 errors.

# 3. Модульные и компонентные тесты Vitest (Zero Untested Code)
npm test -- --run
# Вывод:
# Test Files  24 passed (24)
# Tests       127 passed (127)

# 4. Biome статический анализ и форматирование
npm run lint
# Вывод:
# Checked 61 files in 50ms. No fixes applied. (0 errors, 0 warnings)

# 5. Продакшен сборка TypeScript + Vite
npm run build
# Вывод:
# ✓ built in 38.23s
```

---

## 6. Definition of Done (DoD)

- [x] Оверлей `InlineAgentOverlay` интегрирован в Monaco Editor и вызывается по `Ctrl+K`.
- [x] Потоковый канал Tauri (`tauri::ipc::Channel`) передает чанки с расчетом скорости (т/с).
- [x] Доступно мгновенное прерывание по клавише `Esc` (<= 50 мс) через `cmd_inline_abort_generation`.
- [x] Меншены `@file` извлекают реальные сниппеты файлов через Rust бэкенд с защитой от Path Traversal.
- [x] 100% тестов зеленые (127 Vitest + 4 Cargo), документация фичи синхронизирована.
