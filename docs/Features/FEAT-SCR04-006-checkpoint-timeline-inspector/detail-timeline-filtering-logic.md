# [FEAT-SCR04-006-SUB] Логика фильтрации, виртуализации и инспектора файлов

> Родительская фича: [← FEAT-SCR04-006: Хронологический таймлайн и инспектор чекпоинтов](./README.md)

---

## 1. Назначение (Purpose)
Техническая спецификация подсистемы отображения и фильтрации таймлайна контрольных точек: архитектура Zustand-стора `useCheckpointTimeline`, логика полнотекстового поиска FTS5 и многофакторной фильтрации, виртуализация элементов списка для обеспечения 60 FPS, а также селектор файлов для поддержки точечного (частичного) отката.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `search_query`: текстовая строка из поля поиска (`Ctrl+F`).
  - `type_filter`: перечисление `All | AiAgent | Reviewer | User | Rollback | Pinned`.
  - `page_cursor`: курсор пагинации для бесконечной ленты.
  - `selected_file_paths`: массив строк путей файлов, выбранных чекбоксами пользователем.
- **Выходные данные (Outputs):**
  - `TimelineViewState`: отфильтрованный массив карточек чекпоинтов.
  - `ActiveCheckpointDetails`: детальная структура активного снимка с перечнем затронутых файлов и статистикой дельт.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий выбора и инспекции чекпоинта:
1. **Открытие панели:** При нажатии `Ctrl+Alt+Z` панель загружает первые 50 снимков и ставит активным верхний чекпоинт.
2. **Ввод поискового запроса:** Пользователь вводит текст в поле `Ctrl+F`. Запускается debounce таймер на 30 мс.
3. **Выполнение FTS-запроса:** Если строка поиска не пуста, вызывается Rust-команда `search_checkpoints(query, type_filter)`.
4. **Выбор карточки:** Пользователь кликает по строке снимка `#CHK-041`.
5. **Загрузка списка файлов:** Запрашивается список файлов для данного чекпоинта.
6. **Выбор файла для предпросмотра:** По умолчанию выбирается первый модифицированный файл, его путь и хеш передаются в компонент Monaco Diff Viewer.

### ASCII-диаграмма взаимодействия компонентов таймлайна:
```text
┌──────────────────────────────┐
│  Ввод в поле поиска (Ctrl+F) │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ Debounce (30 мс)             │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ ⚙ Rust FTS5 & Type Filter    │
│ SELECT FROM checkpoints...   │
└──────────────┬───────────────┘
               │
               ▼
       < Найдены снимки? >──────────[НЕТ]──────────→ ┌──────────────────────────┐
               │                                     │ Показать Empty-плашку:   │
             [ДА]                                    │ «Ничего не найдено»      │
               │                                     └──────────────────────────┘
               ▼
┌──────────────────────────────┐
│ Рендеринг React Virtualized  │
│ Карточки #CHK-XXX (60 FPS)   │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ Клик по снимку ──→ Загрузка  │
│ списка затронутых файлов     │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ 🔎 Передача файла в          │
│ FEAT-007 (Diff Viewer)       │
└──────────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и стейт-менеджмент

### 4.1. TypeScript Zustand-стор (`useCheckpointTimeline`):
```typescript
export interface CheckpointItem {
  id: string;
  projectId: string;
  checkpointCode: string;
  createdAt: number;
  authorType: 'AI_AGENT' | 'REVIEWER' | 'USER' | 'ROLLBACK_SAFETY' | 'EXTENSION_SNAPSHOT';
  promptSummary: string;
  gitBranch: string | null;
  totalFilesChanged: number;
  linesAdded: number;
  linesDeleted: number;
  isPinned: boolean;
  reviewPassed?: boolean;
}

export interface CheckpointTimelineStore {
  items: CheckpointItem[];
  activeCheckpointId: string | null;
  selectedFilesForRollback: Set<string>;
  searchQuery: string;
  activeFilter: 'ALL' | 'AI_AGENT' | 'REVIEWER' | 'USER' | 'ROLLBACK' | 'PINNED';
  isLoading: boolean;
  
  // Actions
  setSearchQuery: (query: string) => void;
  setActiveFilter: (filter: CheckpointTimelineStore['activeFilter']) => void;
  selectCheckpoint: (id: string) => void;
  toggleFileSelection: (filePath: string) => void;
  selectAllFiles: (selectAll: boolean) => void;
  fetchNextPage: () => Promise<void>;
}
```

### 4.2. SQL-запрос выборки и фильтрации чекпоинтов (по индексам DDL-02):
```sql
SELECT c.* FROM checkpoints c
WHERE c.project_id = :project_id
  AND c.deleted_at IS NULL
  AND (:type_filter IS NULL OR c.author_type = :type_filter)
  AND (:query IS NULL OR c.checkpoint_code LIKE :query_like OR c.prompt_summary LIKE :query_like)
ORDER BY c.created_at DESC
LIMIT 50 OFFSET :offset;
```

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### Rust Tauri Commands:
```rust
#[tauri::command]
pub async fn get_checkpoints_page(
    project_id: String,
    filter_type: Option<String>,
    limit: u32,
    offset: u32,
) -> Result<Vec<CheckpointItem>, String>;

#[tauri::command]
pub async fn search_checkpoints(
    project_id: String,
    query: String,
    filter_type: Option<String>,
) -> Result<Vec<CheckpointItem>, String>;

#[tauri::command]
pub async fn toggle_checkpoint_pin(
    checkpoint_id: String,
    pinned: bool,
) -> Result<(), String>;
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код ошибки | Причина возникновения | Реакция интерфейса (UI) | Сценарий восстановления |
|---|---|---|---|
| `ERR_FTS_SYNTAX` | Пользователь ввел спецсимволы FTS (`*`, `"`, `OR`) | Автоматическая экранизация строки запроса | Повторный вызов поиска с безопасной строкой |
| `ERR_CHECKPOINT_MISSING` | Снимок был удален политикой очистки в фоне | Предупреждение и обновление списка | Автоматический переход к ближайшему снимку |
| `ERR_RENDER_OVERLOAD` | Более 1000 затронутых файлов в одном снимке | Включение пагинации списка файлов (по 100) | Предотвращение зависания DOM дерева |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Снимок без изменений):** Если действие агента не привело к изменению файлов (`total_files_changed = 0`), снимок отбрасывается на этапе сохранения и не засоряет таймлайн.
- **Кейс 2 (Клавиатурная навигация при активном поиске):** Нажатие клавиши `Вниз` из поля ввода `Ctrl+F` сразу переводит активный фокус на первую карточку в результатах поиска без потери текста запроса.
- **Кейс 3 (Изменение размера окна):** При ресайзе боковой панели виртуализированный компонент `AutoSizer` динамически пересчитывает ширину и высоту карточек без артефактов верстки.
