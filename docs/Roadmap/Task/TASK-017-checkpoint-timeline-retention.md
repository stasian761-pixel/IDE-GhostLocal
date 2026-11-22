# TASK-017: Хронологический таймлайн чекпоинтов с виртуализацией 60 FPS, тегированием (AI Step, Manual, Git), поиском и автоочисткой хранилища (квота 1024 МБ, авто-вакуум)

> **Статус:** ✅ IMPLEMENTED (Road Map 3.0 / Phase 2)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-04: Панель истории чекпоинтов и отката](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-07: Модальное окно настроек IDE](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md)  
> **Связанные фичи:**  
> - [FEAT-SCR04-006: Хронологический таймлайн чекпоинтов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-006-checkpoint-timeline-inspector/README.md)  
> - [FEAT-SCR04-010: Управление хранилищем и автоочистка чекпоинтов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-010-checkpoint-storage-retention/README.md)  
> **Киллер-фичи:** Поддержка Киллер-фичи №4 (Atomic Checkpoint & Instant Rollback)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/database-transaction-skill.md](file:///k:/New%20project%20IDE/Skills/database-transaction-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-017-checkpoint-timeline-retention.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
При непрерывной совместной работе с AI-ассистентами за рабочий день накапливаются сотни мелких итераций кода. Без удобного хронологического таймлайна разработчик не может найти стабильную рабочую точку проекта, превращая откат в рискованную лотерею. Кроме того, сохранение всех версий файлов способно раздуть базу данных SQLite до десятков гигабайт, переполняя SSD и замедляя работу дисковой подсистемы. При этом обычный `DELETE` в SQLite не уменьшает физический размер файла на диске.

### Формула Идеального Конечного Результата (ИКР / IFR)
Интерфейс таймлайна ([SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md)) рендерит 500+ снимков с частотой 60 FPS через виртуализацию списков, обеспечивает мгновенную ($\le 15$ мс) фильтрацию по промптам и тегам, а фоновый Retention Manager автоматически удерживает размер базы в пределах 1024 МБ (или 100 снимков), защищая закрепленные (`📌 Pin`) чекпоинты и физически освобождая страницы на диске через `PRAGMA incremental_vacuum`.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** В проекте накоплено более 100 контрольных точек от инлайн-агента, субагентов и ручных правок.
- **When:** Пользователь открывает экран SCR-04 (`Ctrl+Alt+H` или клик по статус-бару) и вводит ключевое слово в строку поиска `Ctrl+F`.
- **Then:** 
  1. Список мгновенно фильтруется за $\le 15$ мс с отображением карточек снимков (время, автор `[🤖 AI / 👤 User]`, число измененных файлов `+N/-M`, теги).
  2. Пользователь может закрепить ключевой снимок («Золотое состояние перед релизом») иконкой `📌`, гарантируя его сохранность.
  3. В нижнем статус-баре отображается размер хранилища (например: *«Занято: 342 МБ / Лимит: 1024 МБ (🟢 Норма)»*).
  4. При превышении квоты фоновый процесс производит ротацию устаревших незакрепленных снимков с занулением BLOB и выполняет `PRAGMA incremental_vacuum(100)`, освобождая память без задержек редактора.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-TML-001` | Виртуализированный таймлайн чекпоинтов с плавной прокруткой 60 FPS | Must | [FEAT-SCR04-006](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-006-checkpoint-timeline-inspector/README.md) |
| `REQ-TML-002` | Быстрый поиск и фильтрация по тексту промпта, тегам и типам авторов | Must | [FEAT-SCR04-006](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-006-checkpoint-timeline-inspector/README.md) |
| `REQ-TML-003` | Закрепление снимков (Pin Shield) с абсолютным иммунитетом от удаления | Must | [FEAT-SCR04-010](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-010-checkpoint-storage-retention/README.md) |
| `REQ-TML-004` | Политика ротации: хранение 30 дней, квота 1024 МБ или 100 снимков | Must | [FEAT-SCR04-010](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-010-checkpoint-storage-retention/README.md) |
| `REQ-TML-005` | Безопасная очистка с занулением BLOB (`content_blob = NULL`) и `incremental_vacuum` | Must | [detail-storage-retention-vacuum.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-010-checkpoint-storage-retention/detail-storage-retention-vacuum.md) |
| `REQ-NFR-TIMELINE`| Фильтрация $\le 15$ мс, запрос размера хранилища $\le 10$ мс, вакуумирование в фоне | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `rusqlite` — пагинация, FTS5 полнотекстовый поиск и запуск прагм вакуума.
- `chrono` — расчет интервалов ротации (возраст снимков > 30 дней).
- `serde`, `serde_json` — сериализация DTO.

#### Rust-структуры:
```rust
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CheckpointListItemDto {
    pub id: Uuid,
    pub checkpoint_code: String,
    pub author_type: String,
    pub trigger_source: String,
    pub prompt_summary: String,
    pub git_branch: Option<String>,
    pub git_commit_sha: Option<String>,
    pub total_files_changed: i32,
    pub lines_added: i32,
    pub lines_deleted: i32,
    pub is_pinned: bool,
    pub tags: Vec<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CheckpointStorageStatsDto {
    pub total_checkpoints_count: u64,
    pub total_pinned_count: u64,
    pub database_file_size_bytes: u64,
    pub checkpoints_blob_size_bytes: u64,
    pub quota_limit_bytes: u64,
    pub storage_health: String, // "normal" | "warning" | "critical"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RetentionPolicyConfig {
    pub max_age_days: u32,
    pub max_checkpoints_count: u32,
    pub quota_limit_mb: u64,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/checkpoint_timeline.rs`):
```rust
#[tauri::command]
pub async fn cmd_checkpoints_get_page(
    project_id: String,
    page: usize,
    page_size: usize,
    filter_author: Option<String>,
    search_query: Option<String>,
) -> Result<Vec<CheckpointListItemDto>, String>;

#[tauri::command]
pub async fn cmd_checkpoints_toggle_pin(
    project_id: String,
    checkpoint_id: String,
    is_pinned: bool,
) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_checkpoints_get_storage_stats(
    project_id: String,
) -> Result<CheckpointStorageStatsDto, String>;

#[tauri::command]
pub async fn cmd_checkpoints_run_retention_prune(
    project_id: String,
    policy: Option<RetentionPolicyConfig>,
) -> Result<u64, String>; // возвращает освобожденные байты

#[tauri::command]
pub async fn cmd_checkpoints_delete_single(
    project_id: String,
    checkpoint_id: String,
) -> Result<bool, String>;
```

#### Алгоритм ротации и инкрементального вакуумирования:
1. Выборка кандидатов на удаление:
   `WHERE is_pinned = 0 AND project_id = ? AND created_at < datetime('now', '-30 days')`
   Сортировка по `created_at ASC`. Самый последний снимок исключается из выборки безусловно.
2. Проверка внешних ключей: если на снимок есть ссылка из `rollback_events.checkpoint_id`, выполняется безопасное зануление блоба:
   `UPDATE checkpoint_files SET content_blob = NULL, compressed_size_bytes = 0 WHERE checkpoint_id = ?`
   (сохраняется факт отката без расхода диска).
3. Для остальных снимков выполняется каскадное удаление записи.
4. Вызов `PRAGMA incremental_vacuum(100)` освобождает свободные страницы файла `project.db`.

---

### 3.2. Frontend Layer (React 19 & Zustand)

#### Дерево компонентов (`src/components/checkpoints/`):
- `CheckpointHistoryModal.tsx`: Главное модальное окно экрана [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md).
- `TimelineVirtualList.tsx`: Виртуализированный скроллер на базе `@tanstack/react-virtual` с фиксированной высотой карточки (68 px).
- `CheckpointCard.tsx`: Карточка контрольной точки с цветовой кодировкой авторов, чипами тегов, кнопкой Pin `📌` и чекбоксом отката.
- `TimelineSearchToolbar.tsx`: Строка поиска `Ctrl+F`, фильтры по авторам (`Все`, `AI`, `Человек`, `Закрепленные`).
- `StorageRetentionBar.tsx`: Прогресс-бар заполнения дисковой квоты (зеленый/янтарный/красный) с кнопкой «Очистить сейчас».

#### Zustand Store (`src/stores/timelineStore.ts`):
```typescript
interface TimelineState {
  checkpoints: CheckpointListItemDto[];
  selectedCheckpointId: string | null;
  searchFilter: string;
  authorFilter: string | 'all';
  storageStats: CheckpointStorageStatsDto | null;
  isLoading: boolean;

  fetchPage: (reset?: boolean) => Promise<void>;
  setSearchFilter: (query: string) => void;
  setAuthorFilter: (author: string) => void;
  togglePin: (id: string, pinned: boolean) => Promise<void>;
  selectCheckpoint: (id: string) => void;
  runManualPrune: () => Promise<void>;
  deleteCheckpoint: (id: string) => Promise<void>;
}
```

---

### 3.3. Data & Storage (SQLite Индексы и FTS)

В проектной базе `<project_root>\.localghost\project.db`:
```sql
PRAGMA auto_vacuum = INCREMENTAL;

-- Индекс для высокоскоростной пагинации
CREATE INDEX IF NOT EXISTS idx_checkpoints_timeline_paged 
ON checkpoints (project_id, created_at DESC) 
WHERE deleted_at IS NULL;

-- Индекс для фоновой ротации хранилища
CREATE INDEX IF NOT EXISTS idx_checkpoints_retention_prune 
ON checkpoints (project_id, is_pinned, created_at ASC) 
WHERE deleted_at IS NULL;

-- Виртуальная таблица полнотекстового поиска
CREATE VIRTUAL TABLE IF NOT EXISTS checkpoints_fts USING fts5(
    checkpoint_id UNINDEXED,
    prompt_summary,
    tags_text,
    tokenize = 'unicode61 remove_diacritics 2'
);
```

---

### 3.4. Hardware & NFR Constraints
- **Производительность UI:** 60 FPS при быстром непрерывном скроллинге списка из 1 000 элементов.
- **Латентность выборки:** Запрос страницы из 50 элементов $\le 8$ мс.
- **Фоновый вакуум:** `PRAGMA incremental_vacuum(100)` потребляет $< 5\%$ CPU Xeon E5-2630 v4 и выполняется в пуле фоновых задач Tokio без микрофризов редактора Monaco.
- **Дисковая квота:** По умолчанию 1024 МБ на проект, настраивается в [SCR-07](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md).

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Список чекпоинтов загружен, активная точка подсвечена, индикатор хранилища зеленый | Прокрутка, поиск, пин, выбор для отката |
| `loading` | Скелетон списка карточек при первичной инициализации экрана ($\le 40$ мс) | Ожидание загрузки |
| `partial/streaming` | Подгрузка следующей страницы (Infinite Scroll) при приближении к низу | Бесшовное продолжение скроллинга |
| `success/ready` | Снимок закреплен / удален; размер хранилища пересчитан | Продолжение работы |
| `empty` | В базе нет чекпоинтов, соответствующих фильтру поиска | Карточка «Снимков не найдено. Сбросить фильтр?» |
| `validation_error` | Попытка ручного удаления снимка, являющегося последним рабочим | Предупреждение: «Нельзя удалить актуальное состояние проекта» |
| `system_error` | Ошибка базы данных (диск заблокирован или переполнен) | Баннер с ошибкой и кнопка «Диагностика базы данных» |
| `disabled` | Кнопка «Очистить сейчас» неактивна, если база меньше 10 МБ | Наведение показывает: «Очистка не требуется» |
| `retry` | Повторная попытка вакуумирования при занятости базы внешней транзакцией | Автоматический повтор через 500 мс |
| `cancel` | Закрытие экрана SCR-04 по клавише `Esc` | Возврат в редактор кода Monaco |
| `recovery` | Автоматическая очистка запускается при превышении жесткого лимита 1024 МБ | Информационный тост: «Освобождено 215 МБ дискового пространства» |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/checkpoint_retention_test.rs`:**
  - Тест выборки снимков с учетом флага `is_pinned` (закрепленные никогда не удаляются).
  - Тест сохранения записей аудита: проверка зануления `content_blob = NULL` при наличии FK в `rollback_events`.
  - Тест вызова `PRAGMA incremental_vacuum`.
- **Vitest `src/stores/timelineStore.test.ts`:**
  - Тест виртуализированной пагинации (добавление новых порций данных).
  - Тест мгновенного локального переключения `togglePin`.

### 5.2. Интеграционные тесты
- Заполнение тестовой базы 120 фиктивными чекпоинтами объемом 50 МБ $\to$ запуск `cmd_checkpoints_run_retention_prune` $\to$ проверка уменьшения количества снимков до 100 и физического сокращения файла базы данных.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Таймлайн плавно скроллится с частотой 60 FPS при базе свыше 500 записей (виртуализация TanStack Virtual).
- [x] **AC-2:** Поиск по тексту задачи через `Ctrl+F` находит совпадения за время $\le 15$ мс.
- [x] **AC-3:** Закрепленные снимки (`is_pinned = 1`) получают бейдж `📌` и сохраняются при любых автоматических чистках.
- [x] **AC-4:** База данных `project.db` не превышает установленный лимит 1024 МБ благодаря фоновому авто-вакууму (`PRAGMA incremental_vacuum`).
- [x] **AC-5:** Зануление блобов освобождает дисковое пространство без нарушения реляционной целостности журнала `rollback_events`.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test -j 2 --test checkpoint_retention_test
npm test -- --run
# Результаты:
# checkpoint_retention_test: 4 passed in 1.70s
# timelineStore.test.ts: 11 passed
# TimelineVirtualList.test.tsx: 2 passed
# CheckpointHistoryModal.test.tsx: 4 passed
```

---

## 6. Definition of Done (DoD)

- [x] Модуль пагинации и поиска реализован в `src-tauri/src/commands/checkpoint_timeline.rs`.
- [x] Инкрементальный вакуум (`incremental_vacuum`) и политика ротации интегрированы в Rust core.
- [x] Виртуализированный UI-список на React 19 протестирован при 60 FPS на 1 000 элементах.
- [x] Поддержка закрепления (`is_pinned`) и статусный индикатор хранилища отображаются в SCR-04.
- [x] 100% тестов пройдены, артефакты внесены в Evidence Ledger.
