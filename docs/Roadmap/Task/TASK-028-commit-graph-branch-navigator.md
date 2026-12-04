# TASK-028: Интерактивный визуализатор графа коммитов и веток: 60 FPS HTML5 Canvas / SVG рендеринг истории, топологическая сортировка ревизий, ветвление, checkout

> **Статус:** ✅ DEV_VERIFIED (Road Map 3.0 / Phase 4 Gate Passed)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-09: Панель контроля версий Git GUI](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-04: Панель истории чекпоинтов](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md)  
> **Связанные фичи:** [FEAT-SCR09-019: Интерактивный визуализатор графа коммитов и веток](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-019-commit-graph-branch-navigator/README.md)  
> **Киллер-фичи:** Скорость и наглядность разработки Local-First  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-028-commit-graph-branch-navigator.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Чтение ветвящейся истории репозитория в терминале (`git log --graph`) требует умственного напряжения и скрывает детали измененных файлов. Сторонние графические клиенты (GitKraken, Sourcetree, SmartGit) потребляют от 800 МБ до 1.8 ГБ оперативной памяти и запускаются долго, отнимая драгоценные ресурсы у локальных нейросетей и IDE. При этом переключение веток в стороннем GUI часто приводит к конфликтам с файловым наблюдателем редактора кода.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система по нажатию `Ctrl+Alt+G` или переключению вкладки открывает встроенный трехпанельный визуализатор (<18 МБ RAM), который нативно через `libgit2::Revwalk` рассчитывает топологию веток и слияний за $\le 35$ мс (для первых 500 коммитов), рендерит цветные дорожки со стабильными 60 FPS на HTML5 Canvas / виртуализированном SVG, позволяет в 1 клик создавать ветки, переключаться (`checkout`), применять сташи (`stash pop`) и получать мгновенное локальное AI-объяснение коммита.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** В репозитории есть несколько веток (`main`, `feature/auth`, `hotfix/margin`).
- **When:** Пользователь открывает полноразмерный вид истории коммитов в [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md).
- **Then:** Система за 30 мс строит цветной интерактивный граф с узлами коммитов, клик на узел ревизии `a1b2c3d` открывает список файлов диффа в правой колонке, двойной клик на ветку `feature/auth` выполняет безопасный `checkout`, а кнопка `[ 🧠 AI Объяснение ]` за 1.1 с выводит резюме коммита на русском языке.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-GIT-003` | Интерактивный визуализатор графа коммитов и веток | Must | [FEAT-SCR09-019](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-019-commit-graph-branch-navigator/README.md) |
| `REQ-GIT-GRAPH-SPEC` | Спецификация топологического графа и трехпанельной схемы | Must | [detail-commit-graph-renderer-pipeline.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-019-commit-graph-branch-navigator/detail-commit-graph-renderer-pipeline.md) |
| `REQ-NFR-FPS` | 60 FPS скроллинг виртуализированного списка коммитов | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |
| `REQ-NFR-MEM-GRAPH` | Потребление RAM $\le 18$ МБ для 5 000 коммитов в кэше | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core & libgit2)

#### Крейты и зависимости:
- `git2` — топологический обход ревизий (`git2::Revwalk`, сортировка `Sort::TOPOLOGICAL | Sort::TIME`).
- `tokio` — асинхронное чтение страниц коммитов (пагинация по 100 элементов).
- `serde`, `serde_json` — сериализация графовых нод и дорожек (lanes).

#### Структуры данных:
```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommitGraphNode {
    pub sha: String,
    pub short_sha: String,
    pub parents: Vec<String>,
    pub author_name: String,
    pub author_email: String,
    pub author_timestamp: i64,
    pub summary: String,
    pub branch_labels: Vec<String>,
    pub tag_labels: Vec<String>,
    pub is_head: bool,
    pub lane_index: usize, // индекс цветной колонки для рендеринга сплайна
    pub passes_through: Vec<usize>, // транзитные линии слияний
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BranchItem {
    pub name: String,
    pub is_remote: bool,
    pub is_current_head: bool,
    pub tip_sha: String,
    pub ahead_count: usize,
    pub behind_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StashItem {
    pub index: usize,
    pub message: String,
    pub commit_sha: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommitDetails {
    pub sha: String,
    pub message: String,
    pub author: String,
    pub timestamp: i64,
    pub files: Vec<CommitFileDiff>,
    pub stats: (usize, usize), // (insertions, deletions)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommitFileDiff {
    pub path: String,
    pub status: String,
    pub additions: usize,
    pub deletions: usize,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/git_graph.rs`):
```rust
#[tauri::command]
pub async fn cmd_git_load_commit_graph(
    project_id: String,
    skip: usize,
    limit: usize,
) -> Result<Vec<CommitGraphNode>, String>;

#[tauri::command]
pub async fn cmd_git_list_branches(
    project_id: String,
) -> Result<Vec<BranchItem>, String>;

#[tauri::command]
pub async fn cmd_git_checkout_branch(
    project_id: String,
    branch_name: String,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_git_create_branch(
    project_id: String,
    branch_name: String,
    target_sha: String,
) -> Result<(), String>;

#[tauri::command]
pub async fn cmd_git_get_commit_details(
    project_id: String,
    sha: String,
) -> Result<CommitDetails, String>;

#[tauri::command]
pub async fn cmd_git_stash_save(
    project_id: String,
    message: Option<String>,
) -> Result<String, String>;

#[tauri::command]
pub async fn cmd_git_stash_pop(
    project_id: String,
    stash_index: usize,
) -> Result<(), String>;
```

#### Алгоритм трассировки линий графа (Lane Reservation):
1. Rust `Revwalk` обходит DAG репозитория, присваивая каждому родителю индекс дорожки (lane).
2. Если ветка сливается, сплайн соединяет `parent_lane` с целевым узлом с помощью кубической кривой Безье в Canvas:
   $$\mathbf{B}(t) = (1-t)^3 \mathbf{P}_0 + 3(1-t)^2 t \mathbf{P}_1 + 3(1-t) t^2 \mathbf{P}_2 + t^3 \mathbf{P}_3$$
3. Освобожденные дорожки переиспользуются для минимизации горизонтальной ширины графа ($\le 8$ колонок).

---

### 3.2. Frontend Layer (React 19, HTML5 Canvas & TanStack Virtual)

#### Компоненты UI:
- `CommitGraphWorkspace` (`src/components/git/CommitGraphWorkspace.tsx`): Трехпанельный макет:
  - Левая колонка: дерево веток, тегов и сташей;
  - Центральная колонка: Canvas-граф узлов + виртуализированные строки описания коммитов;
  - Правая колонка: инспектор коммита, дельта файлов, кнопка AI-объяснения.
- `CanvasCommitGraph` (`src/components/git/CanvasCommitGraph.tsx`): Высокопроизводительный HTML5 Canvas (или ускоренный SVG), рендерящий узлы коммитов, маркеры слияния и цветные ветки со сглаживанием в 60 FPS.
- `CommitDetailInspector` (`src/components/git/CommitDetailInspector.tsx`): Просмотр метаданных ревизии и запуск сравнения с родительским коммитом в Monaco Diff.

#### Zustand Store (`src/stores/gitGraphStore.ts`):
```typescript
interface GitGraphState {
  nodes: CommitGraphNode[];
  branches: BranchItem[];
  stashes: StashItem[];
  selectedSha: string | null;
  selectedCommitDetails: CommitDetails | null;
  isLoading: boolean;

  fetchGraph: (projectId: string, reset?: boolean) => Promise<void>;
  selectCommit: (projectId: string, sha: string) => Promise<void>;
  checkout: (projectId: string, branchName: string) => Promise<void>;
  createBranch: (projectId: string, name: string, sha: string) => Promise<void>;
  popStash: (projectId: string, index: number) => Promise<void>;
}
```

---

### 3.3. Data & Storage
- Все коммиты, ветки и ревизии извлекаются напрямую из `.git/` через нативный `libgit2` (нулевые сторонние БД).

---

### 3.4. Hardware & NFR Constraints
- **Рендеринг:** 60 FPS при вертикальном скроллинге списка из 10 000 коммитов через виртуализацию `@tanstack/react-virtual`.
- **Память:** Потребление RAM страницы графа $<18$ МБ.
- **CPU:** Топологическая сортировка 500 коммитов занимает $\le 35$ мс на Xeon E5-2630 v4.
- **GPU:** Canvas hardware acceleration задействует стандартный 2D-контекст WebView2 без расхода видеопамяти VRAM RX 580.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Граф отрендерен, активный коммит HEAD подсвечен | Скролл, выбор коммитов, переключение веток |
| `loading` | Чтение коммитов из Git-репозитория ($\le 35$ мс) | Скелетон трехпанельного интерфейса |
| `partial/streaming` | Подгрузка следующей порции коммитов при скролле вниз | Бесшовное продолжение прокрутки |
| `success/ready` | Коммит выбран, правая панель отображает затронутые файлы | Клик по файлу для открытия Monaco Diff, AI-объяснение |
| `empty` | В репозитории нет коммитов (пустой репозиторий) | Кнопка «Создать первый коммит» |
| `validation_error` | Недопустимое имя новой ветки (содержит пробелы/спецсимволы) | Подсветка поля ввода красным |
| `system_error` | Сбой чтения Git DAG (поврежденный репозиторий) | Сообщение: «Запустите git fsck» |
| `disabled` | Блокировка переключения ветки при незакоммиченных изменениях | Предложение создать Stash или сделать коммит |
| `retry` | Повторная попытка checkout после снятия лока | Кнопка «Повторить checkout» |
| `cancel` | Отмена диалога создания ветки | Возврат к просмотру истории |
| `recovery` | Автоматическое предложение создания ветки из Detached HEAD | Кнопка «Сохранить коммит в новую ветку» |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/git_graph_test.rs`:**
  - Топологический обход сложной истории слияний веток (merge commits).
  - Проверка назначения дорожек (lanes): исключение пересечений и коллизий индексов колонок.
  - Тест создания и применения сташа (`git_stash_save` $\to$ `git_stash_pop`).
- **Vitest `src/stores/gitGraphStore.test.ts`:**
  - Пагинация узлов коммитов при доскролле до конца списка.
  - Проверка выбора активного коммита и загрузки деталей.

### 5.2. Интеграционные тесты
- Проверка реального переключения ветки: вызов `cmd_git_checkout_branch` обновляет файлы рабочей копии и перемещает указатель `HEAD` в UI.
- Проверка вызова AI-объяснения коммита через локальный sidecar.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Построение и рендеринг первых 500 коммитов выполняется за $\le 35$ мс.
- [ ] **AC-2:** Скроллинг истории коммитов стабильно держит 60 FPS без фризов UI.
- [ ] **AC-3:** Поддерживается полный цикл ветвления: создание ветки из любого коммита, checkout, удаление.
- [ ] **AC-4:** Клик по файлу в панели деталей коммита открывает полноценный двухпанельный Monaco Diff с родительской ревизией.
- [ ] **AC-5:** Операции Stash (сохранить, применить, удалить) выполняются без терминала в 1 клик.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test --package localghost-core --test git_graph_test -- --nocapture
bun run test src/stores/gitGraphStore.test.ts
# Ожидаемый лог:
# test test_topological_lane_assignment ... ok (lanes count <= 6)
# test test_stash_lifecycle ... ok
# ✓ gitGraphStore.test.ts (5 tests passed)
```

---

## 6. Definition of Done (DoD)

- [ ] Реализован топологический обход истории репозитория в Rust на базе `git2::Revwalk`.
- [ ] Разработан высокопроизводительный Canvas/SVG визуализатор графа коммитов.
- [ ] Собрана трехпанельная компоновка с деревом веток, графом и инспектором изменений.
- [ ] Подтвержден NFR по плавности (60 FPS) и потреблению RAM ($<18$ МБ).
- [ ] Все тесты пройдены, документация [FEAT-SCR09-019](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-019-commit-graph-branch-navigator/README.md) синхронизирована.
- [ ] Статус задачи переведен в `DONE`.
