# TASK-029: Трехпанельный визуализатор и AI-резолвер конфликтов слияния (3-Way Merge): Ours vs Theirs vs Base с автоматическим синтезом корректного кода нейросетью и прогоном тестов

> **Статус:** 🟢 IMPLEMENTED (Road Map 3.0 / Phase 4 / Gate C2 Passed)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-09: Панель контроля версий Git GUI](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-04: Панель истории чекпоинтов](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md)  
> **Связанные фичи:** [FEAT-SCR09-020: Интеллектуальный трехпанельный резолвер конфликтов слияния](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-020-ai-merge-conflict-resolver/README.md)  
> **Киллер-фичи:** 🧠 Киллер-фича №2: Active Adaptive Memory, ⏳ Киллер-фича №1: Time Machine Checkpoints  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-029-ai-merge-conflict-resolver.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Разрешение конфликтов слияния (Git Merge Conflicts) вручную — один из самых трудоемких процессов: разработчики тратят от 30 до 60 минут на один инцидент, пытаясь распутать сырые маркеры `<<<<<<<`, `=======`, `>>>>>>>`. Базовый выбор «Принять текущие (Ours)» или «Принять входящие (Theirs)» в 34% случаев случайно затирает критические изменения другой ветки, ломая билд. Облачные инструменты не могут безопасно разрешать конфликты из-за запрета на передачу корпоративного кода в сеть.

### Формула Идеального Конечного Результата (ИКР / IFR)
При обнаружении конфликта система за $\le 20$ мс открывает удобный трехпанельный редактор с разделением на *Текущая ветка (Ours)*, *Входящая ветка (Theirs)* и *Общий предок (Base)* с результирующим окном Monaco, предоставляет мгновенные кнопки выбора, а по кнопке `[ ✨ AI Резолв ]` локальная модель Qwen 2.5 Coder 7B за $\le 1.8$ с анализирует намерения обеих сторон, генерирует бесконфликтный синтезированный код с объяснением решения и в фоне запускает прогон тестов Vitest, подтверждая корректность до коммита.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** При выполнении `git merge feature/auth` в ветку `main` файл `src/services/user.ts` перешел в состояние `CONFLICT`.
- **When:** Пользователь кликает на конфликтный файл в панели [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md).
- **Then:** Система открывает 3-Way Merge интерфейс, подсвечивает 2 конфликтных блока, разработчик жмет `[ ✨ Разрешить блок 1 через AI ]`, модель объединяет валидацию и сохранение в SQLite, система запускает тесты `bun test src/services/user.test.ts`, выводит зеленый бейдж `Tests Passed (3/3)`, удаляет маркеры конфликта и позволяет одной кнопкой застейджить файл (`git add`).

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-GIT-004` | Интеллектуальный 3-Way Merge и AI Conflict Resolver | Must | [FEAT-SCR09-020](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-020-ai-merge-conflict-resolver/README.md) |
| `REQ-GIT-MERGE-FLOW` | Спецификация 3-панельного пайплайна и прогона тестов | Must | [detail-merge-conflict-resolution-flow.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-020-ai-merge-conflict-resolver/detail-merge-conflict-resolution-flow.md) |
| `REQ-NFR-SPEED-MERGE` | Открытие редактора $\le 20$ мс, AI-синтез блока $\le 1.8$ с | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core & libgit2)

#### Крейты и зависимости:
- `git2` — извлечение трех версий файла из индекса Git (`Stage 1 = Ancestor/Base`, `Stage 2 = Ours`, `Stage 3 = Theirs`).
- `similar` — вычисление диффов и границ конфликтных чанков.
- `reqwest` — отправка промпта слияния на локальный `llama-server` (`127.0.0.1:8080`).
- `tokio::process::Command` — запуск фонового тестового раннера (Vitest / cargo test) без блокировки UI.

#### Структуры данных:
```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConflictHunk {
    pub hunk_id: usize,
    pub base_text: String,
    pub ours_text: String,
    pub theirs_text: String,
    pub start_line_ours: usize,
    pub start_line_theirs: usize,
    pub resolved_text: Option<String>,
    pub is_resolved: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileConflictData {
    pub file_path: String,
    pub base_content: String,
    pub ours_content: String,
    pub theirs_content: String,
    pub hunks: Vec<ConflictHunk>,
    pub total_conflicts: usize,
    pub remaining_conflicts: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiMergeResolutionResult {
    pub hunk_id: usize,
    pub synthesized_code: String,
    pub explanation: String,
    pub confidence_score: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MergeTestVerification {
    pub passed: bool,
    pub total_tests: usize,
    pub passed_tests: usize,
    pub failed_tests: usize,
    pub output_log: String,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/git_merge.rs`):
```rust
#[tauri::command]
pub async fn cmd_git_get_conflict_data(
    project_id: String,
    file_path: String,
) -> Result<FileConflictData, String>;

#[tauri::command]
pub async fn cmd_git_ai_resolve_hunk(
    project_id: String,
    file_path: String,
    hunk: ConflictHunk,
) -> Result<AiMergeResolutionResult, String>;

#[tauri::command]
pub async fn cmd_git_save_resolved_file(
    project_id: String,
    file_path: String,
    resolved_full_content: String,
    mark_as_resolved_git_add: bool,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_git_verify_resolved_tests(
    project_id: String,
    test_command: Option<String>,
) -> Result<MergeTestVerification, String>;

#[tauri::command]
pub async fn cmd_git_merge_abort(
    project_id: String,
) -> Result<(), String>;
```

#### Системный промпт AI 3-Way Merge:
```text
Ты — Senior Software Engineer. Разреши конфликт слияния кода.
Даны три версии фрагмента:
[BASE (Общий предок)]: ...
[OURS (Текущая ветка)]: ...
[THEIRS (Входящая ветка)]: ...

Правила:
1. Синтезируй объединенный код, который сохраняет функциональность и типизацию обеих веток.
2. Не включай маркеры конфликтов <<<<<<<, =======, >>>>>>>.
3. Верни JSON формат:
{
  "synthesized_code": "строка с кодом",
  "explanation": "краткое объяснение на русском языке (1-2 предложения)"
}
```

---

### 3.2. Frontend Layer (React 19 & Monaco 3-Way Merge)

#### Компоненты UI:
- `ThreeWayMergeModal` (`src/components/git/ThreeWayMergeModal.tsx`): Главное окно с тремя колонками сверху (*OURS*, *BASE*, *THEIRS*) и редактируемой результирующей панелью снизу (*RESULT*).
- `ConflictHunkToolbar` (`src/components/git/ConflictHunkToolbar.tsx`): Плавающий тулбар над конфликтным блоком: кнопки `[ 👈 Принять OURS ]`, `[ 👉 Принять THEIRS ]`, `[ 🤲 Принять оба ]`, `[ ✨ AI Резолв ]`.
- `AiExplanationCard` (`src/components/git/AiExplanationCard.tsx`): Всплывающая карточка с объяснением синтеза от модели Qwen.
- `MergeTestRunnerBadge` (`src/components/git/MergeTestRunnerBadge.tsx`): Индикатор верификации тестами с кнопкой «🧪 Запустить тесты».

#### Zustand Store (`src/stores/gitMergeStore.ts`):
```typescript
interface GitMergeState {
  conflictData: FileConflictData | null;
  activeHunkIndex: number;
  isAiResolving: boolean;
  isTesting: boolean;
  testResult: MergeTestVerification | null;

  loadConflict: (projectId: string, path: string) => Promise<void>;
  applyChoice: (hunkId: number, choice: 'ours' | 'theirs' | 'both' | 'ai') => void;
  resolveHunkViaAi: (projectId: string, hunkId: number) => Promise<void>;
  runTests: (projectId: string) => Promise<void>;
  finalizeResolution: (projectId: string) => Promise<void>;
  abortMerge: (projectId: string) => Promise<void>;
}
```

---

### 3.3. Data & Storage
- Временные файлы стадий слияния формируются через git index stages (`0 = normal`, `1 = ancestor`, `2 = ours`, `3 = theirs`).
- Перед началом слияния автоматически фиксируется защитный чекпоинт в `project.db`.

---

### 3.4. Hardware & NFR Constraints
- **Скорость загрузки:** $\le 20$ мс для открытия редактора конфликта.
- **Инференс AI:** $\le 1.8$ с на GPU AMD Radeon RX 580 (Vulkan) при локальном сокете `127.0.0.1`.
- **Изоляция:** 0 байт исходящего трафика в сеть.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Конфликт не выбран, панель ожидает клика | Выбор файла со статусом `CONFLICT` |
| `loading` | Чтение трех стадий из Git индекса ($\le 20$ мс) | Ожидание |
| `partial/streaming` | AI модель стримит синтезированный фрагмент в панель RESULT | Нажатие `Esc` для отмены синтеза |
| `success/ready` | Все блоки урегулированы, маркеры удалены, горит `Готово` | Запуск тестов, кнопка `Пометить как разрешенный` |
| `empty` | В файле нет неразрешенных маркеров конфликта | Закрытие окна с подтверждением стейджинга |
| `validation_error` | В результирующем коде остались маркеры `<<<<<<<` | Блокировка сохранения, подсветка неразрешенных строк |
| `system_error` | Сбой вызова Vitest или парсера git index | Тост с ошибкой, кнопка повтора |
| `disabled` | Кнопка «Сохранить» отключена, пока есть активные конфликты | Навигация по неразрешенным блокам |
| `retry` | Повторная генерация AI-резолва с альтернативным промптом | Кнопка «Попробовать снова» |
| `cancel` | Пользователь нажал `[ ❌ Прервать слияние (git merge --abort) ]` | Безопасный возврат рабочей копии к состоянию до слияния |
| `recovery` | Восстановление файла из safety-чекпоинта при ошибке редактора | Кнопка «Восстановить снимок» |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/git_merge_test.rs`:**
  - Парсинг конфликтных стадий Git Index (Stage 1, 2, 3) из временного репозитория.
  - Детекция отсутствия маркеров `<<<<<<<` в финальном тексте.
  - Тест вызова `git merge --abort` с проверкой возврата рабочей копии.
- **Vitest `src/stores/gitMergeStore.test.ts`:**
  - Проверка применения выбора `'ours'`, `'theirs'`, `'both'` к тексту результирующего документа.

### 5.2. Интеграционные тесты
- Проверка реального вызова AI-резолвера через локальный sidecar.
- Проверка исполнения `cmd_git_verify_resolved_tests` с валидным парсингом stdout Vitest.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Трехпанельный редактор конфликтов открывается за $\le 20$ мс при клике на файл с коллизией.
- [ ] **AC-2:** Доступны стандартные кнопки применения `Ours`, `Theirs`, `Both` в 1 клик.
- [ ] **AC-3:** Кнопка `AI Резолв` объединяет логику двух веток за время $\le 1.8$ с на RX 580 без сетевого оверхеда.
- [ ] **AC-4:** Кнопка верификации тестами запускает Vitest/cargo test и отображает отчет о проверке до фиксации.
- [ ] **AC-5:** Кнопка «Прервать слияние» возвращает репозиторий в чистое состояние без потери данных.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test --package localghost-core --test git_merge_test -- --nocapture
bun run test src/stores/gitMergeStore.test.ts
# Ожидаемый лог:
# test test_git_3way_stages_extraction ... ok
# test test_merge_abort_clean_state ... ok
# ✓ gitMergeStore.test.ts (4 tests passed)
```

---

## 6. Definition of Done (DoD)

- [ ] Реализовано чтение стадий Git-индекса (Ancestor, Ours, Theirs) в Rust.
- [ ] Создан трехпанельный UI модального окна разрешения конфликтов с Monaco Editor.
- [ ] Реализован локальный AI-резолвер с выдачей структурированного JSON.
- [ ] Внедрен механизм верификации тестами (Vitest/cargo test) перед `git add`.
- [ ] Все тесты пройдены, документация [FEAT-SCR09-020](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-020-ai-merge-conflict-resolver/README.md) синхронизирована.
- [ ] Статус задачи переведен в `DONE`.
