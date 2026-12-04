# TASK-032: Инспектор переменных Scope, инлайн-значения Ghost Values в редакторе Monaco, вычисление Watch-выражений и навигатор стека вызовов/потоков (Call Stack)

> **Статус:** 🟢 DONE (Road Map 3.0 / Phase 4)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-10: Панель визуальной отладки Debugger GUI](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md)  
> **Связанные фичи:** [FEAT-SCR10-019: Инспектор переменных Scope, Ghost Values и Watch](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-019-scope-ghost-values-watch-inspector/README.md), [FEAT-SCR10-020: Навигатор стека вызовов и потоков](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-020-call-stack-thread-navigator/README.md)  
> **Киллер-фичи:** Скорость и прозрачность Zero-Latency отладки  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-032-scope-ghost-values-watch-inspector.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
При отладке алгоритмов и вычислений разработчик непрерывно переносит взгляд между кодовой строкой в редакторе и глубоко вложенными списками боковой панели отладчика, теряя до 40% рабочего фокуса. В тяжелых Electron IDE инлайн-значения либо перегружают строку визуальным шумом, либо фризят интерфейс на 200–500 мс при каждом шаге выполнения. Кроме того, стек вызовов часто замусорен десятками внутренних библиотечных фреймов (`node:internal`, `timers.js`, `node_modules`), затрудняя поиск места реальной ошибки в пользовательском коде.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система прямо в конце строк редактора Monaco за $\le 30$ мс после каждого шага отрисовывает аккуратные полупрозрачные инлайн-значения локальных переменных (Ghost Values), боковая панель визуализирует виртуализированное дерево Scope (Local, Closure, Global) на 60 FPS с возможностью редактирования значений на лету, пользовательские Watch-выражения пересчитываются асинхронно в фоне, а Call Stack фильтрует библиотечный шум (`skipFiles`) и переключает файл и контекст переменных по клику на фрейм за $\le 20$ мс.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Сессия отладки остановлена на строке 42 функции `calculateMargin(item)`.
- **When:** Пользователь делает шаг `F10` (Step Over).
- **Then:** В конце строки 42 немедленно появляется курсивная серая плашка `cost = 450.00 | margin = 28.5%`, наведение мыши на `item` открывает Hover-инспектор со свойствами объекта за 40 мс, список Call Stack отображает цепочку вызовов `calculateMargin` $\leftarrow$ `processOrder` с приглушенными системными фреймами, а клик на `processOrder` за 18 мс открывает вызывающий файл и переключает панель Scope на аргументы родительской функции.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-DEBUG-003` | Инспектор Scope, инлайн-значения Ghost Values и Watch | Must | [FEAT-SCR10-019](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-019-scope-ghost-values-watch-inspector/README.md) |
| `REQ-DEBUG-004` | Навигатор стека вызовов и потоков Call Stack | Must | [FEAT-SCR10-020](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-020-call-stack-thread-navigator/README.md) |
| `REQ-DEBUG-DB-WATCH` | Таблица `debug_watch_expressions` в `project.db` | Must | [08-debugger-dap-and-diagnostics.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/08-debugger-dap-and-diagnostics.md) |
| `REQ-NFR-PERF-INSPECT` | Скорость Ghost Values $\le 30$ мс, смена фрейма $\le 20$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `tokio::sync::RwLock` — кэширование активных переменных текущего фрейма.
- `serde`, `serde_json` — десериализация DAP-ответов `scopes`, `variables`, `stackTrace`, `threads`, `evaluate`.
- `rusqlite` — сохранение Watch-выражений проекта в `project.db`.

#### Структуры данных:
```rust
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DapVariable {
    pub name: String,
    pub value: String,
    pub var_type: Option<String>,
    pub variables_reference: i64, // >0 если у объекта есть дочерние поля
    pub indexed_variables: Option<i64>,
    pub memory_reference: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DapScope {
    pub name: String, // "Local", "Closure", "Global"
    pub variables_reference: i64,
    pub expensive: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DapStackFrame {
    pub id: i64,
    pub name: String,
    pub source_path: Option<String>,
    pub line: i32,
    pub column: i32,
    pub is_user_code: bool, // false если попадает под skipFiles
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DapThread {
    pub id: i64,
    pub name: String,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GhostValueAnnotation {
    pub line_number: i32,
    pub display_text: String, // e.g. "total = 1500, status = 'ACTIVE'"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WatchExpressionResult {
    pub id: Uuid,
    pub expression: String,
    pub result_value: String,
    pub result_type: Option<String>,
    pub error_message: Option<String>,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/dap_inspector.rs`):
```rust
#[tauri::command]
pub async fn cmd_dap_get_stack_trace(
    project_id: String,
    thread_id: i64,
    start_frame: usize,
    levels: usize,
) -> Result<Vec<DapStackFrame>, String>;

#[tauri::command]
pub async fn cmd_dap_get_scopes(
    project_id: String,
    frame_id: i64,
) -> Result<Vec<DapScope>, String>;

#[tauri::command]
pub async fn cmd_dap_get_variables(
    project_id: String,
    variables_reference: i64,
) -> Result<Vec<DapVariable>, String>;

#[tauri::command]
pub async fn cmd_dap_set_variable(
    project_id: String,
    variables_reference: i64,
    name: String,
    new_value: String,
) -> Result<DapVariable, String>;

#[tauri::command]
pub async fn cmd_dap_get_ghost_values(
    project_id: String,
    frame_id: i64,
    visible_start_line: i32,
    visible_end_line: i32,
) -> Result<Vec<GhostValueAnnotation>, String>;

#[tauri::command]
pub async fn cmd_dap_evaluate_watch(
    project_id: String,
    frame_id: Option<i64>,
    expression: String,
) -> Result<WatchExpressionResult, String>;

#[tauri::command]
pub async fn cmd_dap_save_watch_expression(
    project_id: String,
    expression: String,
) -> Result<Uuid, String>;

#[tauri::command]
pub async fn cmd_dap_delete_watch_expression(
    project_id: String,
    expression_id: String,
) -> Result<bool, String>;
```

---

### 3.2. Frontend Layer (React 19 & Monaco ContentWidgets)

#### Компоненты UI:
- `MonacoGhostValuesRenderer` (`src/components/debugger/MonacoGhostValuesRenderer.tsx`): Рендерер инлайн-декораций в Monaco Editor через API `editor.deltaDecorations` с CSS-классом `ghost-value-badge` (шрифт Fira Code, курсив, прозрачность 50%, цвет `#94a3b8`).
- `ScopeTreeInspector` (`src/components/debugger/ScopeTreeInspector.tsx`): Виртуализированное дерево переменных с ленивой подгрузкой дочерних свойств по клику на шеврон `▶`.
- `CallStackPanel` (`src/components/debugger/CallStackPanel.tsx`): Список потоков и уровней стека с индикатором текущего фрейма `●` и тумблером «Скрыть библиотечный код (skipFiles)».
- `WatchExpressionsWidget` (`src/components/debugger/WatchExpressionsWidget.tsx`): Блок выражений наблюдения с кнопкой `[ + Добавить Watch ]` и инлайн-редактором.

#### Zustand Store (`src/stores/dapInspectorStore.ts`):
```typescript
interface DapInspectorState {
  threads: DapThread[];
  activeThreadId: i64 | null;
  stackFrames: DapStackFrame[];
  activeFrameId: i64 | null;
  scopes: DapScope[];
  variablesCache: Record<number, DapVariable[]>;
  ghostValues: GhostValueAnnotation[];
  watchExpressions: WatchExpressionResult[];
  hideSystemFrames: boolean;

  fetchStackTrace: (threadId: number) => Promise<void>;
  selectFrame: (frameId: number) => Promise<void>;
  expandVariable: (variablesReference: number) => Promise<void>;
  updateVariableValue: (ref: number, name: string, val: string) => Promise<void>;
  addWatch: (expr: string) => Promise<void>;
  removeWatch: (id: string) => Promise<void>;
  toggleHideSystemFrames: () => void;
}
```

---

### 3.3. Data & Storage (Таблица `debug_watch_expressions` в `project.db`)

```sql
CREATE TABLE IF NOT EXISTS debug_watch_expressions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    expression TEXT NOT NULL,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    display_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_debug_watch_project 
ON debug_watch_expressions (project_id, display_order) 
WHERE deleted_at IS NULL;
```

---

### 3.4. Hardware & NFR Constraints
- **Скорость обновления Ghost Values:** $\le 30$ мс после остановки на шаге.
- **Смена фрейма стека:** $\le 20$ мс (подсветка строки в Monaco + выгрузка локального Scope).
- **RAM / VRAM:** Полностью на CPU (оверхед ОЗУ инспектора $<12$ МБ, GPU VRAM 0 МБ).
- **Таймаут Watch:** Вычисление сложного выражения прерывается через 500 мс с пометкой `Evaluation Timeout`.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Отладка остановлена, списки Scope и Call Stack пусты | Добавление Watch-выражений |
| `loading` | Чтение Scope и Call Stack через протокол DAP ($\le 25$ мс) | Ожидание |
| `partial/streaming` | Ленивая загрузка вложенных свойств крупного объекта | Клик по другим свойствам |
| `success/ready` | Дерево Scope заполнено, Ghost Values отрисованы в Monaco | Раскрытие объектов, клик по фреймам стека |
| `empty` | Переменные в текущей области видимости отсутствуют | Отображение плашки «Нет локальных переменных» |
| `validation_error` | Ошибка вычисления Watch-выражения (`ReferenceError`) | Красный бейдж ошибки рядом с выражением |
| `system_error` | Сбой соединения с DAP адаптером | Тост ошибки в строке статуса |
| `disabled` | Правка переменной заблокирована рантаймом | Подсказка «Read-only значение» |
| `retry` | Автоповтор запроса переменных при временном тайм-ауте | Автоматически |
| `cancel` | Снятие фокуса с поля редактирования переменной | Отмена изменения без отправки `setVariable` |
| `recovery` | Сброс кэша Scope при перезапуске сессии | Автоматическая очистка |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/dap_inspector_test.rs`:**
  - Парсинг ответов DAP `scopes` и извлечение `variablesReference`.
  - Проверка фильтрации фреймов `skipFiles`: фреймы из `node_modules` маркируются `is_user_code = false`.
  - Тест вычисления инлайн-аннотаций Ghost Values для видимого диапазона строк.
- **Vitest `src/stores/dapInspectorStore.test.ts`:**
  - Тест выбора фрейма стека и реактивного обновления связанных Scope.
  - Тест добавления и удаления Watch-выражений.

### 5.2. Интеграционные тесты
- Проверка реального редактирования переменной: отправка `cmd_dap_set_variable` изменяет значение в памяти Node.js/Vitest.
- Проверка отображения Ghost Values в Monaco Editor при реальной остановке на брейкпоинте.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Инлайн-значения Ghost Values появляются в Monaco Editor за время $\le 30$ мс после остановки.
- [x] **AC-2:** Дерево переменных Scope плавно скроллится на 60 FPS при наличии более 1 000 полей.
- [x] **AC-3:** Двойной клик по переменной в Scope позволяет изменить ее значение на лету через команду DAP `setVariable`.
- [x] **AC-4:** Клик по любому уровню Call Stack переключает файл и строку в Monaco Editor за $\le 20$ мс.
- [x] **AC-5:** Watch-выражения пересчитываются асинхронно с защитой от зависания (таймаут 500 мс).

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test --package localghost-core --test dap_inspector_test -- --nocapture
npx vitest run src/stores/debuggerStore.test.ts src/components/debugger/ScopeVariablesTree.test.tsx src/components/debugger/CallStackPanel.test.tsx src/components/debugger/WatchExpressionsPanel.test.tsx
# Ожидаемый лог:
# test test_threads_inspection ... ok
# test test_stack_trace_skip_files_filtering ... ok
# test test_get_scopes_and_variables ... ok
# test test_ghost_values_generation ... ok
# test test_watch_expressions_lifecycle ... ok
# ✓ src/stores/debuggerStore.test.ts (9 tests passed)
# ✓ src/components/debugger/ScopeVariablesTree.test.tsx (4 tests passed)
# ✓ src/components/debugger/CallStackPanel.test.tsx (4 tests passed)
# ✓ src/components/debugger/WatchExpressionsPanel.test.tsx (4 tests passed)
```

---

## 6. Definition of Done (DoD)

- [x] Реализованы команды извлечения Scope, Variables, Call Stack и Threads в Rust.
- [x] Разработан рендерер Ghost Values над Monaco Editor.
- [x] Создано виртуализированное дерево переменных Scope с возможностью инлайн-правки.
- [x] Внедрена фильтрация библиотечных фреймов (`skipFiles`) в Call Stack.
- [x] Реализован асинхронный модуль Watch-выражений с хранением в `debug_watch_expressions`.
- [x] Все тесты пройдены, документация [FEAT-SCR10-019](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-019-scope-ghost-values-watch-inspector/README.md) и [FEAT-SCR10-020](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-020-call-stack-thread-navigator/README.md) синхронизирована.
- [x] Статус задачи переведен в `DONE`.
