# TASK-011: Экран приветствия (Welcome Screen): список недавних проектов из SQLite, fuzzy-поиск, pin, диалог выбора папки, запуск визарда и виджет Air-Gapped Shield

> **Статус:** 📋 SPECIFICATION_READY (Road Map 3.0 / Phase 2)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-01: Экран приветствия (Welcome Screen)](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-03: Мастер первоначальной настройки](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md), [SCR-13: Визард создания проекта](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md)  
> **Связанные фичи:**  
> - [FEAT-SCR01-001: Менеджер недавних проектов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-001-recent-projects/README.md)  
> - [FEAT-SCR01-002: Монитор аппаратного статуса](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-002-hardware-status-monitor/README.md)  
> - [FEAT-SCR01-003: Быстрый запуск и открытие директорий](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-003-quick-start-launcher/README.md)  
> - [FEAT-SCR01-004: Виджет сетевой изоляции Air-Gapped Shield](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-004-air-gapped-shield-widget/README.md)  
> **Киллер-фичи:** 🛡️ Киллер-фича №1: 100% Offline Air-Gapped Core  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-011-welcome-screen-launcher.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Традиционные IDE при старте долго инициализируют фоновые облачные сервисы, отправляют телеметрию и не дают разработчику быстрого понимания аппаратной готовности машины к локальному инференсу. При работе с конфиденциальным кодом (NDAs, закрытый enterprise, персональные данные) отсутствует визуальная гарантия того, что среда не имеет активных внешних сетевых соединений. Более того, при открытии проектов с внешних накопителей или перемещенных папок IDE часто зависают на поиске путей, вызывая раздражение.

### Формула Идеального Конечного Результата (ИКР / IFR)
Экран приветствия мгновенно ($\le 120$ мс) открывается из глобальной SQLite базы (`app_state.db`), отображает список проектов с мгновенным Nucleo-подобным fuzzy-поиском и закреплением (Pin), в реальном времени транслирует аппаратный статус готовности AMD RX 580 (Vulkan 1.3) и системной памяти, а виджет **Air-Gapped Shield** гарантирует 0 внешних байт через статус `STRICT_OFFLINE (0 B/s out)`.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Приложение LocalGhost IDE запущено без переданного аргумента рабочей папки или пользователь закрыл активное рабочее пространство.
- **When:** Открывается Welcome Screen (SCR-01), пользователь вводит фрагмент имени проекта в строку поиска или нажимает «Открыть папку» (`Ctrl+O`).
- **Then:** 
  1. Список фильтруется за $\le 5$ мс с сохранением закрепленных проектов во главе списка.
  2. Виджет Air-Gapped Shield подтверждает статус «Защита активна: 0 соединений».
  3. Монитор аппаратного статуса показывает зеленую индикацию Vulkan 1.3 / RX 580 и доступной памяти.
  4. При клике на проект или выборе каталога через нативный диалог система валидирует наличие директории и бесшовно переключается в Главное рабочее пространство ([SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md)) за время $\le 300$ мс.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-SCR01-001` | Недавние проекты: чтение `projects`, сортировка `is_pinned`, `last_opened_at` | Must | [FEAT-SCR01-001](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-001-recent-projects/README.md) |
| `REQ-SCR01-002` | Быстрый fuzzy-поиск проектов по имени и пути | Must | [FEAT-SCR01-001](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-001-recent-projects/README.md) |
| `REQ-SCR01-003` | Монитор аппаратного статуса (RX 580 VRAM, RAM, Vulkan driver) | Must | [FEAT-SCR01-002](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-002-hardware-status-monitor/README.md) |
| `REQ-SCR01-004` | Быстрый запуск: Открыть папку (Win32 Dialog), Создать проект (SCR-13), Setup Wizard (SCR-03) | Must | [FEAT-SCR01-003](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-003-quick-start-launcher/README.md) |
| `REQ-SCR01-005` | Виджет Air-Gapped Shield: мониторинг сетевого трафика (0 байт), бейдж изоляции | Must | [FEAT-SCR01-004](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-004-air-gapped-shield-widget/README.md) |
| `REQ-NFR-START` | Холодный рендеринг экрана $\le 120$ мс, фильтрация списка $\le 5$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `tauri` v2 — настольный рантайм и IPC.
- `rfd` (Rust File Dialog) — быстрый асинхронный нативный диалог проводника Windows (`IFileDialog`).
- `rusqlite` — запросы к `%APPDATA%\LocalGhost\app_state.db` (WAL-режим).
- `sysinfo` — опрос системной памяти Xeon E5-2630 v4 и фоновых процессов.
- `vulkano` / `ash` — прямой опрос девайса Vulkan 1.3 (AMD Radeon RX 580: VRAM budget, memory heap).
- `serde`, `serde_json` — сериализация DTO.

#### Rust-структуры данных:
```rust
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecentProjectDto {
    pub id: Uuid,
    pub name: String,
    pub folder_path: String,
    pub git_branch: Option<String>,
    pub is_pinned: bool,
    pub last_opened_at: String,
    pub exists_on_disk: bool,
    pub file_count: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HardwareStatusDto {
    pub gpu_name: String,
    pub gpu_vram_free_mb: u64,
    pub gpu_vram_total_mb: u64,
    pub system_ram_free_mb: u64,
    pub system_ram_total_mb: u64,
    pub vulkan_ready: bool,
    pub sidecar_status: String, // "ready" | "download_needed" | "not_initialized"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AirGappedStatusDto {
    pub is_air_gapped: bool,
    pub outbound_bytes_total: u64,
    pub active_external_sockets: u32,
    pub policy: String, // "STRICT_OFFLINE" | "ALLOWLIST"
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/welcome.rs`):
```rust
#[tauri::command]
pub async fn cmd_welcome_get_recent_projects() -> Result<Vec<RecentProjectDto>, String>;

#[tauri::command]
pub async fn cmd_welcome_toggle_pin(project_id: String, is_pinned: bool) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_welcome_remove_recent(project_id: String) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_welcome_open_folder_dialog(app_handle: tauri::AppHandle) -> Result<Option<String>, String>;

#[tauri::command]
pub async fn cmd_welcome_select_project(project_path: String) -> Result<RecentProjectDto, String>;

#[tauri::command]
pub async fn cmd_welcome_get_hardware_status() -> Result<HardwareStatusDto, String>;

#[tauri::command]
pub async fn cmd_welcome_get_air_gapped_status() -> Result<AirGappedStatusDto, String>;
```

#### Tauri Background Events:
- `app.emit("hardware-telemetry-tick", HardwareStatusDto)` — эмит раз в 2000 мс.
- `app.emit("shield-status-changed", AirGappedStatusDto)` — мгновенный эмит при попытке внешней сетевой активности.

---

### 3.2. Frontend Layer (React 19 & Zustand)

#### Дерево компонентов (`src/components/welcome/`):
- `WelcomeScreenContainer.tsx` — базовый грид-лейаут (две колонки: 65% недавние проекты, 35% лаунчер, аппаратный статус и Shield).
- `RecentProjectsList.tsx` — виртуализированный список проектов (`@tanstack/react-virtual`), строка поиска `SearchInput`, группировка «Закрепленные» / «Недавние».
- `ProjectCard.tsx` — интерактивная карточка проекта ($\ge 56$ dp таргет) с контекстным бейджем Git-ветки, кнопкой Pin и меню «Удалить из списка».
- `QuickActionsPanel.tsx` — крупные кнопки быстрых действий: «Открыть папку», «Создать новый проект», «Мастер настройки LLM».
- `HardwareStatusWidget.tsx` — карточка телеметрии железа (RX 580 VRAM прогресс-бар, RAM, готовность Vulkan).
- `AirGappedShieldWidget.tsx` — бейдж зеленого щита, индикатор 0 B/s и всплывающая подсказка об оффлайн-изоляции.

#### Zustand Store (`src/stores/welcomeStore.ts`):
```typescript
interface WelcomeState {
  recentProjects: RecentProjectDto[];
  searchQuery: string;
  hardwareStatus: HardwareStatusDto | null;
  airGappedStatus: AirGappedStatusDto | null;
  isLoading: boolean;
  error: string | null;

  loadInitialData: () => Promise<void>;
  setSearchQuery: (query: string) => void;
  togglePin: (id: string, pinned: boolean) => Promise<void>;
  removeRecent: (id: string) => Promise<void>;
  openFolderDialogAndLaunch: () => Promise<void>;
  selectProject: (path: string) => Promise<void>;
}
```

---

### 3.3. Data & Storage (SQLite DDL)

Размещается в глобальной базе `%APPDATA%\LocalGhost\app_state.db`:
```sql
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    folder_path TEXT NOT NULL COLLATE NOCASE,
    git_branch TEXT,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    last_opened_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_projects_welcome 
ON projects (is_pinned DESC, last_opened_at DESC) 
WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_folder_path 
ON projects (folder_path COLLATE NOCASE) 
WHERE deleted_at IS NULL;
```

---

### 3.4. Hardware & NFR Constraints
- **Задержка старта:** Первый рендеринг интерфейса $\le 120$ мс.
- **Поиск проектов:** Fuzzy-фильтрация 100 записей на клиенте $\le 5$ мс.
- **Опрос железа:** Rust sysinfo + Vulkano выполняется в фоновом пуле Tokio, не блокируя UI-поток. Потребление RAM backend $< 25$ МБ.
- **Диалог открытия папки:** Win32 `IFileDialog` вызывается асинхронно, предотвращая зависание вебвью.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Список недавних проектов отображен, монитор железа активен | Клик по проекту, поиск, пин, открытие диалога |
| `loading` | Скелетон карточек проектов и бейджей телеметрии ($\le 50$ мс) | Ожидание загрузки, отмена |
| `partial/streaming` | Фоновое обновление статуса доступности путей на диске | Интерактивность сохранена, серые иконки для недоступных папок |
| `success/ready` | Проект успешно выбран, происходит инициализация воркспейса | Переход на экран SCR-02 |
| `empty` | База `projects` пуста (первый запуск после установки) | Выделенные кнопки: «Открыть существующую папку» или «Запустить мастер создания» |
| `validation_error` | Выбранный каталог не существует или недоступен для чтения | Красный баннер: «Каталог перемещен или удален. Удалить из списка?» |
| `system_error` | Сбой чтения SQLite `app_state.db` | Модальное окно восстановления с кнопкой «Пересоздать локальную базу» |
| `disabled` | Кнопка «Мастер настройки» неактивна при уже запущенном процессе | Отображение спиннера внутри кнопки |
| `retry` | Повторная попытка чтения аппаратного профиля Vulkan | Кнопка «Повторить аудит видеокарты» |
| `cancel` | Пользователь закрыл нативный диалог выбора папки без выбора | Возврат в исходное состояние `idle` без изменений |
| `recovery` | Автоматическая очистка записей об удаленных папках по подтверждению | Клик «Очистить отсутствующие проекты» |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/welcome_projects_test.rs`:**
  - Тест выборки `cmd_welcome_get_recent_projects` с правильной сортировкой: сначала `is_pinned = 1` по `last_opened_at DESC`, затем остальные.
  - Тест переключения `is_pinned` с проверкой изменения в SQLite.
  - Тест фильтрации несуществующих путей (`exists_on_disk: false`).
- **Vitest `src/stores/welcomeStore.test.ts`:**
  - Проверка fuzzy-поиска по вхождению подстроки в имя и путь проекта.
  - Корректная обработка состояния `empty` при пустом массиве проектов.

### 5.2. Интеграционные тесты
- Вызов нативного диалога `cmd_welcome_open_folder_dialog` (в mock/test-режиме возвращает фиктивный путь), проверка добавления записи в `projects` и эмит события перехода в Workspace.
- Проверка опроса аппаратного профиля Vulkan на реальном драйвере RX 580 (Vulkan 1.3).

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Холодный запуск экрана SCR-01 до интерактивного состояния занимает не более 120 мс.
- [ ] **AC-2:** Закрепленные проекты (`is_pinned = true`) всегда находятся вверху списка и сохраняют позицию после перезапуска IDE.
- [ ] **AC-3:** Если папка проекта была удалена на диске, карточка помечается предупреждающим бейджем «Путь недоступен» без зависания интерфейса.
- [ ] **AC-4:** Виджет Air-Gapped Shield отображает статус `STRICT_OFFLINE` и 0 B/s исходящего сетевого трафика.
- [ ] **AC-5:** Выбор существующего проекта переводит пользователя в [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) со всеми сохраненными сессиями вкладок.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test --package localghost-core --test welcome_projects_test
bun run test src/stores/welcomeStore.test.ts
# Ожидаемый вывод:
# test welcome_projects_test ... ok (passed 5 tests in 18ms)
# ✓ src/stores/welcomeStore.test.ts (6 tests passed)
```

---

## 6. Definition of Done (DoD)

- [ ] Backend-команды Tauri реализованы в `src-tauri/src/commands/welcome.rs` с обработкой ошибок через `Result<T, AppError>`.
- [ ] Таблица `projects` создана в `%APPDATA%\LocalGhost\app_state.db` с индексами `idx_projects_welcome` и `idx_projects_folder_path`.
- [ ] UI компоненты экрана [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) реализованы с соблюдением дизайн-системы Serene UI и эргономики $\ge 48$ dp.
- [ ] Полнота трассировки: требования `REQ-SCR01-001` .. `REQ-SCR01-005` удовлетворены.
- [ ] Все тесты успешно пройдены, артефакты выполнения зафиксированы в Evidence Ledger.
