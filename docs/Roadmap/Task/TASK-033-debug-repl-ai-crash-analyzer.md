# TASK-033: Интерактивная консоль отладки Debug REPL (DAP Evaluate) и автоматический анализатор сбоев (AI Crash Analyzer) с предложением авто-исправления и мостом отката

> **Статус:** 📋 SPECIFICATION_READY (Road Map 3.0 / Phase 4)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-10: Панель визуальной отладки Debugger GUI](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-04: Панель истории чекпоинтов](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md), [SCR-06: База знаний и адаптивная память](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md)  
> **Связанные фичи:** [FEAT-SCR10-021: Интерактивная консоль отладки Debug REPL](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-021-interactive-debug-repl-console/README.md), [FEAT-SCR10-022: Интеллектуальный анализатор сбоев ИИ и мост отката](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-022-ai-crash-analyzer-rollback-bridge/README.md)  
> **Киллер-фичи:** 🧠 Киллер-фича №2: Active Adaptive Memory, ⏳ Киллер-фича №1: Time Machine Checkpoints, 🤖 Киллер-фича №5: Pair Subagents Pipeline  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-033-debug-repl-ai-crash-analyzer.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
При аварийном завершении приложения с исключением (`TypeError: Cannot read properties of undefined`, деление на ноль, крах ассертов) разработчик вынужден вручную копировать простыню стек-трейса в браузерные чаты с облачными нейросетями, нарушая условия NDA и теряя точные рантайм-значения переменных на момент падения. Кроме того, проверка гипотез в консоли отладчика традиционных IDE часто лишена автодополнения (IntelliSense), а любая синтаксическая ошибка в REPL аварийно закрывает всю отладочную сессию, требуя повторного прогона программы.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система предоставляет полнофункциональную изолированную консоль Debug REPL: разработчик вводит выражения с автодополнением по живым объектам Scope (`Tab`) и за $\le 35$ мс получает результат без риска сбоя сессии. А при возникновении необработанного исключения ядро за $\le 50$ мс перехватывает сбой, собирает слепок (стек + переменные Scope + контекстный код), локальная модель Qwen 2.5 Coder 7B за 3.0–5.0 с объясняет корень проблемы (Root Cause) и формирует 3 готовых действия: «Применить AI-патч», «Откатить код к чекпоинту (Ctrl+Alt+Z)» за $\le 80$ мс и «Сохранить правило в @rules» без выхода во внешнюю сеть.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Во время отладки функции расчета цены в тесте падает исключение `TypeError: item.discount.rate is undefined`.
- **When:** Программа останавливается на исключении в редакторе Monaco.
- **Then:** Консоль REPL отображает форматированный стек, в боковом чате [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) всплывает карточка экспресс-анализа от Qwen 2.5: *«Причина: объект discount опционален. Предлагается безопасный доступ item.discount?.rate ?? 0»*. Клик по `[ ✨ Применить AI-патч ]` открывает Split Diff, а кнопка `[ 🧠 Сохранить в @rules ]` автоматически добавляет правило-антипаттерн в [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md).

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-DEBUG-005` | Интерактивная консоль отладки Debug REPL | Must | [FEAT-SCR10-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-021-interactive-debug-repl-console/README.md) |
| `REQ-DEBUG-006` | Интеллектуальный анализатор сбоев и мост отката | Must | [FEAT-SCR10-022](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-022-ai-crash-analyzer-rollback-bridge/README.md) |
| `REQ-DEBUG-DB-CRASH`| Таблица `ai_crash_diagnostics` в `project.db` | Must | [08-debugger-dap-and-diagnostics.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/08-debugger-dap-and-diagnostics.md) |
| `REQ-NFR-SPEED-REPL` | Время REPL evaluate $\le 35$ мс, сбор контекста краша $\le 50$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `tokio` — асинхронное выполнение команд `evaluate` и `completions` по DAP-протоколу.
- `reqwest` — обращение к локальному sidecar `llama-server` (порт 8080) для анализа исключения.
- `rusqlite` — сохранение лога аварийных сбоев в `project.db.ai_crash_diagnostics`.
- `serde`, `serde_json` — сериализация REPL-вывода и предложений автоисправления.

#### Структуры данных:
```rust
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReplEvaluateResult {
    pub expression: String,
    pub result: String,
    pub result_type: Option<String>,
    pub variables_reference: i64,
    pub is_error: bool,
    pub execution_time_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReplCompletionItem {
    pub label: String,
    pub kind: String, // "property", "method", "variable"
    pub text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrashDiagnosticSnapshot {
    pub id: Uuid,
    pub project_id: Uuid,
    pub session_id: String,
    pub exception_type: String, // e.g. "TypeError"
    pub exception_message: String,
    pub file_path: String,
    pub line_number: i32,
    pub stack_trace_raw: String,
    pub local_scope_snapshot: serde_json::Value,
    pub surrounding_code: String,
    pub root_cause_analysis: Option<String>,
    pub proposed_patch_diff: Option<String>,
    pub checkpoint_id: Option<Uuid>,
    pub created_at: String,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/dap_repl_crash.rs`):
```rust
#[tauri::command]
pub async fn cmd_dap_repl_evaluate(
    project_id: String,
    frame_id: Option<i64>,
    expression: String,
) -> Result<ReplEvaluateResult, String>;

#[tauri::command]
pub async fn cmd_dap_repl_get_completions(
    project_id: String,
    frame_id: Option<i64>,
    text: String,
    column: usize,
) -> Result<Vec<ReplCompletionItem>, String>;

#[tauri::command]
pub async fn cmd_crash_analyze_exception(
    project_id: String,
    snapshot: CrashDiagnosticSnapshot,
) -> Result<CrashDiagnosticSnapshot, String>;

#[tauri::command]
pub async fn cmd_crash_apply_fix(
    project_id: String,
    patch_diff: String,
) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_crash_instant_rollback(
    project_id: String,
    target_checkpoint_id: String,
) -> Result<bool, String>;
```

#### Системный промпт AI Crash Analyzer:
```text
Ты — Senior Debugging Specialist. Проанализируй необработанное исключение.
Данные сбоя:
[Исключение]: {exception_type}: {exception_message}
[Файл]: {file_path}:{line_number}
[Стек вызовов]: {stack_trace}
[Локальные переменные]: {local_scope_json}
[Код]: {surrounding_code}

Твоя задача:
1. Кратко объяснить причину ошибки простым языком (Root Cause).
2. Сформировать унифицированный Diff-патч для исправления без побочных эффектов.
3. Сформулировать правило-антипаттерн для базы знаний @rules.
Ответь в формате JSON:
{
  "root_cause": "...",
  "patch_diff": "diff --git ...",
  "suggested_rule": "..."
}
```

---

### 3.2. Frontend Layer (React 19 & xterm/Monaco)

#### Компоненты UI:
- `DebugReplTerminal` (`src/components/debugger/DebugReplTerminal.tsx`): Интерактивная консоль ввода `debug> ` с поддержкой истории команд (`↑`/`↓`), автодополнением по клавише `Tab` и цветовой раскраской типов (числа, строки, JSON).
- `CrashAnalyzerModalCard` (`src/components/debugger/CrashAnalyzerModalCard.tsx`): Карточка аварийного сбоя:
  - Алерт с текстом ошибки;
  - Сгенерированное AI-объяснение первопричины;
  - Кнопка `[ ✨ Применить AI-патч ]` (открытие Monaco Split Diff);
  - Кнопка `[ ⏪ Откатить к чекпоинту (Ctrl+Alt+Z) ]` (атомарный откат за $\le 80$ мс);
  - Кнопка `[ 🧠 Сохранить правило в @rules ]` (трансляция в [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md)).

#### Zustand Store (`src/stores/dapReplCrashStore.ts`):
```typescript
interface DapReplCrashState {
  history: string[];
  historyIndex: number;
  replLogs: ReplEvaluateResult[];
  activeCrash: CrashDiagnosticSnapshot | null;
  isAnalyzingCrash: boolean;

  evaluate: (projectId: string, expr: string, frameId?: number) => Promise<void>;
  getCompletions: (text: string, col: number) => Promise<ReplCompletionItem[]>;
  clearRepl: () => void;
  triggerCrashAnalysis: (projectId: string, crash: CrashDiagnosticSnapshot) => Promise<void>;
  applyFixPatch: (projectId: string, diff: string) => Promise<void>;
  rollbackFromCrash: (projectId: string, checkpointId: string) => Promise<void>;
}
```

---

### 3.3. Data & Storage (Таблица `ai_crash_diagnostics` в `project.db`)

```sql
CREATE TABLE IF NOT EXISTS ai_crash_diagnostics (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    exception_type TEXT NOT NULL,
    exception_message TEXT NOT NULL,
    file_path TEXT NOT NULL COLLATE NOCASE,
    line_number INTEGER NOT NULL,
    stack_trace_raw TEXT NOT NULL,
    local_scope_snapshot TEXT NOT NULL DEFAULT '{}',
    surrounding_code TEXT NOT NULL,
    root_cause_analysis TEXT,
    proposed_patch_diff TEXT,
    checkpoint_id TEXT REFERENCES checkpoints(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ai_crash_project 
ON ai_crash_diagnostics (project_id, created_at DESC);
```

---

### 3.4. Hardware & NFR Constraints
- **Задержка REPL:** Вычисление простого выражения $\le 35$ мс.
- **Инференс AI Crash Analyzer:** Выполняется локально на GPU AMD Radeon RX 580 (Vulkan). Время формирования Root Cause и Diff-патча: теплый TTFT 1.5–3.0 с, общее время ответа 3.0–5.0 с.
- **Откат к чекпоинту:** $\le 80$ мс через локальный Zstd-движок машины времени [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md).

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Строка ввода REPL свободна (`debug> `), ошибок нет | Ввод выражений, навигация по истории стрелками |
| `loading` | Вычисление сложного выражения через DAP `evaluate` ($\le 35$ мс) | Ожидание |
| `partial/streaming` | AI модель стримит объяснение краша в карточку анализатора | Просмотр формирующегося текста |
| `success/ready` | Ответ REPL выведен / Анализ сбоя завершен с готовым патчем | Кнопки «Применить патч», «Откатить чекпоинт», «В @rules» |
| `empty` | Консоль REPL пуста | Ввод выражения или команды очистки `Ctrl+L` |
| `validation_error` | Ошибка внутри REPL выражения (например `NaN`, `undefined`) | Безопасный вывод ошибки без падения основного процесса |
| `system_error` | Сбой соединения с DAP адаптером | Тост ошибки в строке статуса |
| `disabled` | Ввод REPL заблокирован во время активного шагания | Ожидание паузы программы |
| `retry` | Повторный вызов генерации анализа сбоя | Кнопка «Перегенерировать анализ» |
| `cancel` | Закрытие карточки аварийного сбоя | Возврат к ручной отладке |
| `recovery` | Мгновенный откат файлов к стабильному чекпоинту `#CHK` | Кнопка `[ ⏪ Откатить к чекпоинту ]` ($\le 80$ мс) |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/dap_repl_test.rs`:**
  - Тест вычисления арифметических выражений и доступа к полям через DAP `evaluate`.
  - Тест изоляции синтаксических ошибок в REPL (процесс рантайма сохраняет статус `Paused`).
  - Тест формирования снимка `CrashDiagnosticSnapshot` при событии исключения.
- **Vitest `src/stores/dapReplCrashStore.test.ts`:**
  - Тест навигации по истории команд (стек из 200 элементов).
  - Тест вызова `rollbackFromCrash` с обновлением файлов проекта.

### 5.2. Интеграционные тесты
- Проверка реального перехвата сбоя в Node.js тесте (намеренное исключение `throw new Error`).
- Проверка локального инференса Qwen 2.5 Coder 7B через loopback сокет `127.0.0.1:8080`.
- Проверка моста к машине времени: клик по кнопке отката возвращает рабочую копию к `#CHK-xxx` за $\le 80$ мс.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Команда DAP `evaluate` в активном фрейме возвращает результат за $\le 35$ мс.
- [ ] **AC-2:** Ошибки вычислений в Debug REPL безопасно изолируются и не завершают сессию отладки.
- [ ] **AC-3:** При падении программы система аппаратно за $\le 50$ мс собирает полный контекст сбоя.
- [ ] **AC-4:** Локальная модель Qwen 2.5 Coder 7B генерирует анализ первопричины и готовый Diff-патч за 3.0–5.0 с на GPU RX 580.
- [ ] **AC-5:** Кнопка безопасного отката возвращает проект к чекпоинту за $\le 80$ мс без потери данных.
- [ ] **AC-6:** Кнопка «Сохранить правило в @rules» создает запись в [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) в 1 клик.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test --package localghost-core --test dap_repl_test -- --nocapture
cargo test --package localghost-core --test ai_crash_analyzer_test
bun run test src/stores/dapReplCrashStore.test.ts
# Ожидаемый лог:
# test test_repl_safe_evaluation ... ok (bench: 22.8 ms)
# test test_crash_context_collection ... ok (bench: 36.1 ms)
# [AI BENCH] Crash analysis TTFT: 2.1s, complete response: 3.8s (Vulkan RX 580)
# ✓ dapReplCrashStore.test.ts (6 tests passed)
```

---

## 6. Definition of Done (DoD)

- [ ] Реализованы команды Debug REPL (`evaluate`, `completions`) в Rust backend.
- [ ] Создана интерактивная консоль REPL с историей команд и подсветкой типов.
- [ ] Реализован перехватчик аварийных сбоев и таблица `ai_crash_diagnostics`.
- [ ] Интегрирован локальный анализатор ошибок на базе модели Qwen 2.5 Coder 7B.
- [ ] Настроены мосты к Time Machine Checkpoints ([SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md)) и Adaptive Memory ([SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md)).
- [ ] Все тесты пройдены, документация [FEAT-SCR10-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-021-interactive-debug-repl-console/README.md) и [FEAT-SCR10-022](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-022-ai-crash-analyzer-rollback-bridge/README.md) синхронизирована.
- [ ] Статус задачи переведен в `DONE`.
