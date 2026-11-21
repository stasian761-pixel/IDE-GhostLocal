# TASK-014: Двухпанельный инспектор различий (Split Diff Viewer): сравнение «Было / Стало» на крейте similar, подсветка изменений intra-line, выборочный прием строк / файлов

> **Статус:** 📋 SPECIFICATION_READY (Road Map 3.0 / Phase 2)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-04: Панель истории чекпоинтов](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md), [SCR-09: Панель контроля версий Git](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md)  
> **Связанные фичи:**  
> - [FEAT-SCR02-007: Двухпанельный верификатор и инспектор диффов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-007-split-diff-viewer/README.md)  
> - [detail-split-diff-flow.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-007-split-diff-viewer/detail-split-diff-flow.md)  
> **Киллер-фичи:** Связующее звено между Киллер-фичей №4 (Safe Checkpoints) и Киллер-фичей №5 (Subagents)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-014-split-diff-viewer.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Слепое автоматическое принятие кода, сгенерированного большими языковыми моделями, приводит к тихим регрессиям (Silent Regressions) в 28% случаев: ИИ может случайно удалить граничные условия (`if null`, проверки прав, валидацию типов) или изменить логику смежных функций. Однопанельные диффы скрывают контекст удаления строк, а ручное сравнение через сторонние утилиты ломает поток работы и занимает до нескольких минут на каждую итерацию.

### Формула Идеального Конечного Результата (ИКР / IFR)
Мгновенное ($\le 16$ мс, 60 FPS) развертывание двухпанельного инспектора различий прямо в центральной области Monaco Diff Editor («Было / Стало») с внутристрочной подсветкой (intra-line highlighting на крейте `similar`), жесткой аппаратной синхронизацией скролла (0 px drift) и возможностью построчного принятия правок либо подтверждения всего патча по `Ctrl+Enter` с автоматической записью чекпоинта.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Инлайн-агент `Ctrl+K` или конвейер субагентов сгенерировал патч изменений для открытого файла или группы файлов.
- **When:** Пользователь нажимает `Tab` в оверлее или кликает «Инспектировать Diff» в боковой панели.
- **Then:** 
  1. Monaco переключается в режим `DiffEditor`: слева — исходный файл (`readOnly: true`), справа — предложенный код (интерактивный для ручной доводки).
  2. Удаленные и добавленные строки подсвечиваются мягкими цветами Serene UI (красный `#4a1d24` и изумрудный `#123b2e`), а измененные слова внутри строк выделяются более ярким тоном.
  3. На полях отображаются кнопки переноса чанков `➔` и отклонения `✕`.
  4. По нажатию `Ctrl+Enter` обновленный файл атомарно сохраняется на диске, в SQLite фиксируется контрольная точка, и редактор плавно возвращается в стандартный одиночный режим.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-DIF-001` | Двухпанельный Monaco DiffEditor с синхронизацией скроллинга | Must | [FEAT-SCR02-007](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-007-split-diff-viewer/README.md) |
| `REQ-DIF-002` | Локальный расчет диффов на крейте `similar` с intra-line гранулярностью | Must | [detail-split-diff-flow.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-007-split-diff-viewer/detail-split-diff-flow.md) |
| `REQ-DIF-003` | Построчный / почаночный перенос изменений (Selective Cherry-Pick) | Must | [detail-split-diff-flow.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-007-split-diff-viewer/detail-split-diff-flow.md) |
| `REQ-DIF-004` | Атомарное применение патча по `Ctrl+Enter` и сброс по `Esc` | Must | [FEAT-SCR02-007](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-007-split-diff-viewer/README.md) |
| `REQ-DIF-005` | Многофайловый селектор измененных файлов в заголовке сплит-инспектора | Should | [detail-split-diff-flow.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-007-split-diff-viewer/detail-split-diff-flow.md) |
| `REQ-NFR-PERF` | Переключение в режим Diff $\le 16$ мс, расчет диффа 10 000 строк $\le 20$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `similar` (v2.4+) — высокопроизводительный алгоритм расчета различий Майерса (Myers diff) с внутристрочным сравнением символов/слов.
- `serde`, `serde_json` — сериализация чанков и метаданных диффа.
- `tempfile` — атомарная запись результата при подтверждении.

#### Rust-структуры:
```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DiffChangeTag {
    Equal,
    Delete,
    Insert,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffSubChunk {
    pub tag: DiffChangeTag,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffLine {
    pub tag: DiffChangeTag,
    pub old_line_num: Option<usize>,
    pub new_line_num: Option<usize>,
    pub content: String,
    pub sub_chunks: Vec<DiffSubChunk>, // внутристрочные различия
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffHunk {
    pub id: String,
    pub old_start: usize,
    pub old_lines_count: usize,
    pub new_start: usize,
    pub new_lines_count: usize,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileDiffCalculationResult {
    pub file_path: String,
    pub total_additions: usize,
    pub total_deletions: usize,
    pub hunks: Vec<DiffHunk>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplyPatchPayload {
    pub project_id: String,
    pub file_path: String,
    pub patched_content: String,
    pub trigger_source: String, // "inline_ctrl_k" | "subagent_pipeline"
    pub prompt_summary: String,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/diff_viewer.rs`):
```rust
#[tauri::command]
pub async fn cmd_diff_compute_hunks(
    old_content: String,
    new_content: String,
    file_path: String,
) -> Result<FileDiffCalculationResult, String>;

#[tauri::command]
pub async fn cmd_diff_apply_full(
    payload: ApplyPatchPayload
) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_diff_apply_selected_hunks(
    file_path: String,
    original_content: String,
    accepted_hunk_ids: Vec<String>,
) -> Result<String, String>; // возвращает объединенный контент
```

---

### 3.2. Frontend Layer (React 19 & Monaco Diff Editor)

#### Компоненты UI:
- `SplitDiffContainer.tsx` (`src/components/editor/diff/SplitDiffContainer.tsx`): Общий контейнер, переключающий режим Monaco с одиночного редактора на `monaco.editor.createDiffEditor`.
- `DiffHeaderToolbar.tsx`: Верхняя панель управления:
  - Селектор файлов (если затронуто несколько файлов `[1/3] src/auth.ts`).
  - Статистика строк: зеленый бейдж `+24`, красный `-8`.
  - Кнопки: «Принять все (`Ctrl+Enter`)», «Отклонить (`Esc`)», тумблер Side-by-Side vs Inline.
- `DiffGutterActions.tsx`: Рендеринг кнопок `➔` в марджине Monaco для выборочного переноса чанка.

#### Интеграция с Monaco DiffEditor:
```typescript
const diffEditor = monaco.editor.createDiffEditor(containerRef.current, {
  originalEditable: false,
  readOnly: false, // правая панель доступна для ручной правки
  renderSideBySide: true,
  enableSplitViewResizing: true,
  renderIndicators: true,
  smoothScrolling: true,
  theme: 'localghost-dark',
});
```

#### Zustand Store (`src/stores/diffStore.ts`):
```typescript
interface DiffFileItem {
  filePath: string;
  originalText: string;
  proposedText: string;
  calculation: FileDiffCalculationResult | null;
}

interface DiffState {
  isActive: boolean;
  files: DiffFileItem[];
  activeFileIndex: number;
  acceptedHunkIds: Set<string>;
  
  openDiffSession: (files: Array<{ path: string; oldText: string; newText: string }>) => Promise<void>;
  closeDiffSession: () => void;
  acceptCurrentFile: () => Promise<void>;
  acceptAllFiles: () => Promise<void>;
  toggleHunkAccept: (hunkId: string) => void;
  nextFile: () => void;
  prevFile: () => void;
}
```

---

### 3.3. Data & Storage (SQLite DDL)

При подтверждении диффа атомарно создается снимок состояния:
```sql
-- Таблица checkpoints фиксирует изменения
INSERT INTO checkpoint_files (
    id, checkpoint_id, user_id, file_path, change_type, 
    content_blob, lines_added, lines_deleted, 
    uncompressed_size_bytes, compressed_size_bytes
) VALUES (
    $id, $checkpoint_id, $user_id, $file_path, 'MODIFIED', 
    $zstd_blob, $lines_added, $lines_deleted, 
    $orig_size, $compressed_size
);
```

---

### 3.4. Hardware & NFR Constraints
- **Производительность:** Расчет диффа для файла размером 10 000 строк занимает $\le 20$ мс на CPU Intel Xeon E5-2630 v4.
- **Отрисовка UI:** Время перехода от обычного редактора к DiffEditor $\le 16$ мс (стабильные 60 FPS).
- **Синхронный скролл:** Отклонение строк между левой и правой панелями составляет 0 пикселей.
- **Ресурсы:** Память под диффы освобождается сразу после выхода из режима (`diffEditor.dispose()`).

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Обычный одиночный режим Monaco Editor | Активация диффа по запросу от AI или Git |
| `loading` | Расчет различий и создание буферов модели ($\le 20$ мс) | Ожидание открытия диффа |
| `partial/streaming` | Многофайловый дифф: расчет для первого файла готов, остальные в фоне | Просмотр первого файла, индикатор расчета на вкладках |
| `success/ready` | Двухпанельный сплит открыт, синхронный скролл, кнопки активны | Скролл, правка правого буфера, `Ctrl+Enter`, `Esc`, клик по `➔` |
| `empty` | Предложенный код полностью идентичен оригинальному | Сообщение: «Различий не обнаружено», автовозврат через 1 сек |
| `validation_error` | Синтаксическая ошибка в сгенерированном блоке (подсветка линтера) | Предупреждающий бейдж в тулбаре: «В коде есть ошибки парсинга» |
| `system_error` | Файл на диске был изменен сторонним процессом до нажатия «Принять» | Диалог: «Конфликт перезаписи. Пересчитать дифф?» |
| `disabled` | Кнопка «Принять» блокируется в процессе атомарной записи на диск | Отображение спиннера сохранения ($\le 15$ мс) |
| `retry` | Повторный пересчет диффа после ручного редактирования правого буфера | Автоматический пересчет `similar` с дебаунсом 150 мс |
| `cancel` | Пользователь нажал `Esc` или кликнул «Отклонить» | Возврат в редактор без сохранения предложенных правок |
| `recovery` | Сбой процесса в режиме диффа | Сохранение черновика правого буфера в локальный SQLite кэш |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/diff_similar_test.rs`:**
  - Тест расчета диффа с простыми вставками/удалениями.
  - Тест intra-line поиска измененных слов внутри строки.
  - Тест применения выборочных чанков (`cmd_diff_apply_selected_hunks`).
- **Vitest `src/stores/diffStore.test.ts`:**
  - Тест инициализации сессии с несколькими файлами.
  - Проверка переключения активного файла и корректного подсчета строк `+` и `-`.

### 5.2. Интеграционные тесты
- Сквозной тест: передача сгенерированного кода $\to$ открытие Split Diff $\to$ редактирование строки в правой панели $\to$ нажатие `Ctrl+Enter` $\to$ проверка физического сохранения на диске и записи контрольной точки в `project.db`.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Переключение в двухпанельный режим занимает не более 16 мс.
- [ ] **AC-2:** Внутристрочные изменения четко подсвечиваются контрастным градиентом внутри измененных строк.
- [ ] **AC-3:** Стрелки переноса чанков `➔` позволяют избирательно переносить отдельные блоки кода из правого окна в левое.
- [ ] **AC-4:** Нажатие `Ctrl+Enter` сохраняет подтвержденный код на диск с обновлением чекпоинта в SQLite и возвращает обычный редактор.
- [ ] **AC-5:** Нажатие `Esc` закрывает режим без модификации оригинального файла на диске.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test --package localghost-core --test diff_similar_test
bun run test src/stores/diffStore.test.ts
# Ожидаемый вывод:
# test diff_similar_test ... ok (passed 5 tests in 16ms)
# ✓ src/stores/diffStore.test.ts (5 tests passed)
```

---

## 6. Definition of Done (DoD)

- [ ] Интеграция `monaco.editor.createDiffEditor` реализована с поддержкой Serene UI.
- [ ] Расчет внутристрочных диффов на крейте `similar` работает с задержкой $\le 20$ мс.
- [ ] Реализованы хоткеи `Ctrl+Enter` (принять) и `Esc` (отклонить).
- [ ] Интегрировано создание защитного снапшота в проектную базу данных.
- [ ] Тесты покрывают 100% логики переноса чанков и разрешения конфликтов.
