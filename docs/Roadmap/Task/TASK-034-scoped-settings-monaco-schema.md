# TASK-034: Двухуровневый менеджер настроек (Global User vs Project Workspace), каскадное переопределение, горячая перезагрузка темы оформления (Hot-Reload), поиск по настройкам, резолвер конфликтов хоткеев и синхронизированный редактор Monaco JSON со схемой JSON Schema

> **Статус:** ✅ DEV_VERIFIED (Road Map 3.0 / Phase 5 — `TASK-034.1..3` REVIEW PASSED)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-07: Settings Modal](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md), [SCR-01: Welcome Screen](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md), [SCR-02: Main Workspace](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md)  
> **Связанные фичи:**  
> - [FEAT-SCR07-011: Двухуровневый менеджер конфигурации и каскадного переопределения](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-011-scoped-settings-cascade-manager/README.md)  
> - [FEAT-SCR07-012: Реактивный Hot-Reload и движок внешнего вида](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-012-reactive-appearance-hot-reload/README.md)  
> - [FEAT-SCR07-013: Навигатор поиска по настройкам с нечетким сопоставлением](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-013-settings-fuzzy-search-navigator/README.md)  
> - [FEAT-SCR07-014: Резолвер конфликтов хоткеев и менеджер горячих клавиш](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-014-keybindings-conflict-resolver/README.md)  
> - [FEAT-SCR07-015: Двухоконный редактор Monaco JSON со схемой JSON Schema](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-015-dual-settings-monaco-json-editor/README.md)  
> - [FEAT-SCR07-016: Конфигуратор аппаратного профиля AI инференса](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-016-ai-inference-hardware-configurator/README.md)  
> **Киллер-фичи:** 🚀 Киллер-фича №1 («Hardware Auto-Tuner & Zero-Restart Configuration»)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/database-transaction-skill.md](file:///k:/New%20project%20IDE/Skills/database-transaction-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-034-scoped-settings-monaco-schema.md`

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Разработчики, работающие в современных IDE, сталкиваются с тремя критическими проблемами конфигурации:
1. **Загрязнение настроек и отсутствие изоляции скоупов:** Личные параметры внешнего вида (тема, масштаб шрифта, локальные пути к GGUF на SSD) либо перезаписывают командные настройки проекта, либо засоряют Git-репозиторий, если настройки хранятся в одном неделимом файле.
2. **Раздражающие перезагрузки (Zero-Restart Violation):** В большинстве IDE смена шрифта, высоты строки или темы требует перезапуска окна (`window.location.reload()`), что сбивает фокус курсора, перезагружает кэши компиляции и прерывает контекст работы с локальной нейросетью.
3. **Конфликты горячих клавиш и ошибки синтаксиса:** Ручная правка JSON-файлов часто приводит к синтаксическим ошибкам, ломающим парсер конфигурации при старте, а дублирование хоткеев приводит к «немым» несрабатываниям команд.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система самостоятельно и мгновенно (<2 мс) рассчитывает эффективный каскад параметров:
`EffectiveConfig = DefaultConfig ⊕ UserGlobalSettings ⊕ WorkspaceSettings`,
визуально маркирует переопределенные свойства плашкой `[📁 В проекте]`, реактивно без перезапуска окна (<15 мс) обновляет CSS-токены темы и Monaco Editor, предотвращает синтаксические ошибки через JSON Schema в Monaco Editor, подсвечивает конфликтующие хоткеи и атомарно сохраняет файлы через Windows `MoveFileExW` / `ReplaceFileW` с резервированием `*.corrupted.json`.

### Пользовательский Playback сценарий (Given / When / Then)
* **Сценарий 1 (Каскадное переопределение):**
  - **Given:** Пользователь открыл проект `k:\MyProject`. В глобальных настройках установлен размер шрифта `14px`, а в проекте требуется `16px` и табуляция 2 пробела.
  - **When:** Пользователь открывает модальное окно настроек (`Ctrl+,`), переключается на вкладку `[📁 Рабочая область]`, меняет `fontSize` на `16` и `tabSize` на `2`.
  - **Then:** Параметры немедленно записываются в `k:\MyProject\.localghost\settings.json`. В интерфейсе рядом с параметрами появляется бейдж `[📁 Переопределено в проекте]` и кнопка `[↺ Сбросить]`. Глобальный `%APPDATA%\LocalGhost\settings.json` остается нетронутым.
* **Сценарий 2 (Горячая смена темы, кастомных цветов и лигатур):**
  - **Given:** В Monaco Editor открыт файл `app.tsx`.
  - **When:** Пользователь переключает тему в каскаде (`dark-default` / `deep-graphite` / `light-paper` / `beige-gold-warm` / `custom` с выбором цвета текста, фона, кнопок и обоев) и включает шрифт `JetBrains Mono` с лигатурами.
  - **Then:** В течение 12 мс CSS-переменные корня и все опции Monaco инстансов обновляются без перезагрузки веб-вью (`window.location.reload()` не вызывается). Код отображает аккуратные лигатуры `===`, `=>`, `!=`.
* **Сценарий 3 (Monaco JSON Editor & Schema):**
  - **Given:** Пользователь переключился в режим прямого редактирования JSON (`[{} Открыть JSON]`).
  - **When:** Пользователь вводит ошибочное свойство `"editor.fontSize": -5`.
  - **Then:** Monaco мгновенно подсвечивает строку красной волнистой линией с сообщением схемы: `Значение должно быть >= 8 и <= 48`, кнопка сохранения блокируется, предотвращая повреждение конфига на диске.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Компонент | Приоритет | Ссылка на спецификацию |
| :--- | :--- | :---: | :--- |
| **REQ-CFG-001** | Scoped Settings Cascade & Atomic Persistence | **Must** | [FEAT-SCR07-011](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-011-scoped-settings-cascade-manager/README.md) |
| **REQ-UI-002** | Zero-Restart Appearance & Font Hot-Reload | **Must** | [FEAT-SCR07-012](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-012-reactive-appearance-hot-reload/README.md) |
| **REQ-CFG-003** | Settings Fuzzy Search & Breadcrumbs Navigator | **Must** | [FEAT-SCR07-013](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-013-settings-fuzzy-search-navigator/README.md) |
| **REQ-CFG-004** | Keybindings Conflict Resolver & Keystroke Capture | **Must** | [FEAT-SCR07-014](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-014-keybindings-conflict-resolver/README.md) |
| **REQ-CFG-005** | Dual-Pane Monaco JSON Editor & JSON Schema Validation | **Must** | [FEAT-SCR07-015](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-015-dual-settings-monaco-json-editor/README.md) |
| **REQ-HW-006** | AI Inference & GPU Hardware Profile Configurator | **Must** | [FEAT-SCR07-016](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-016-ai-inference-hardware-configurator/README.md) |
| **REQ-UI-007** | Multi-Theme Suite & Wallpaper Dimmer Engine (Светлая, Бежево-золотистая темы, шкала цветов шрифта и обои с затемнением) | **Must** | [FEAT-SCR07-012](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-012-reactive-appearance-hot-reload/README.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Ядро Tauri v2)

#### Крейты и зависимости:
- `serde`, `serde_json` (сериализация/десериализация конфигураций).
- `schemars` (генерация строгой JSON-схемы для Monaco Editor).
- `notify` (кросс-платформенный вотчер изменений файлов `settings.json` на диске).
- `windows-sys` (атомарные операции `MoveFileExW` с `MOVEFILE_REPLACE_EXISTING` и `MOVEFILE_WRITE_THROUGH`).
- `rusqlite` (персистентность в `app_state.db` и `.localghost/project.db`).

#### Структуры данных Rust:
```rust
// src-tauri/src/settings/models.rs
use serde::{Deserialize, Serialize};
use schemars::JsonSchema;

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EditorSettings {
    #[schemars(range(min = 8, max = 48))]
    pub font_size: u32,
    pub font_family: String,
    pub font_ligatures: bool,
    #[schemars(range(min = 1.0, max = 2.5))]
    pub line_height: f32,
    pub tab_size: u32,
    pub word_wrap: String, // "on" | "off" | "wordWrapColumn"
    pub minimap_enabled: bool,
    pub cursor_blinking: String, // "blink" | "smooth" | "phase" | "expand" | "solid"
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperSettings {
    pub enabled: bool,
    pub custom_image_path: Option<String>,
    #[schemars(range(min = 0.05, max = 0.50))]
    pub dimming_opacity: f32, // Затемнение подложки (дефолт 0.20, чтобы чат и код оставались контрастными)
    #[schemars(range(min = 0, max = 20))]
    pub blur_radius_px: u32,  // Размытие фона (дефолт 4 px)
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CustomThemeColors {
    pub background_hex: String,    // Цвет фона
    pub text_hex: String,          // Цвет текста
    pub primary_button_hex: String,// Цвет основных кнопок
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppearanceSettings {
    pub theme_id: String, // "dark-default" | "deep-graphite" | "light-paper" | "beige-gold-warm" | "custom"
    pub ui_scale: f32,    // 0.85 .. 1.5
    pub accent_color: String,
    pub custom_colors: Option<CustomThemeColors>, // Пользовательский/рандомизированный подбор цветов
    pub font_color_scale: Option<String>, // Кастомная цветовая шкала шрифтов
    pub compact_mode: bool,
    pub wallpaper: WallpaperSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AiInferenceSettings {
    pub default_model_path: Option<String>,
    pub gpu_ngl_layers: u32,       // 0..99 (дефолт 28 под RX 580)
    pub context_window_tokens: u32,// 2048..32768 (дефолт 16384)
    pub cpu_threads: u32,          // дефолт 10 под Xeon E5-2630 v4
    pub flash_attention: bool,
    pub temperature: f32,
    pub top_p: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppConfigSchema {
    pub editor: EditorSettings,
    pub appearance: AppearanceSettings,
    pub ai: AiInferenceSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EffectiveSettingsPayload {
    pub effective: AppConfigSchema,
    pub user_global: serde_json::Value,
    pub workspace: Option<serde_json::Value>,
    pub overridden_keys: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeybindingEntry {
    pub command_id: String,
    pub key: String,
    pub when: Option<String>,
    pub is_user_defined: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeybindingConflict {
    pub key: String,
    pub commands: Vec<String>,
    pub when_contexts: Vec<Option<String>>,
}
```

#### Tauri Команды (`#[tauri::command]`):
```rust
// src-tauri/src/settings/commands.rs

#[tauri::command]
pub async fn get_effective_settings(
    workspace_path: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<EffectiveSettingsPayload, String>;

#[tauri::command]
pub async fn save_scoped_settings(
    scope: String, // "user" | "workspace"
    settings_json: String,
    workspace_path: Option<String>,
    app_handle: tauri::AppHandle,
) -> Result<(), String>;

#[tauri::command]
pub async fn reset_scoped_setting_key(
    key_path: String, // e.g. "editor.fontSize"
    workspace_path: String,
    app_handle: tauri::AppHandle,
) -> Result<EffectiveSettingsPayload, String>;

#[tauri::command]
pub async fn get_settings_json_schema() -> Result<String, String>;

#[tauri::command]
pub async fn get_keybindings() -> Result<Vec<KeybindingEntry>, String>;

#[tauri::command]
pub async fn save_keybinding(
    entry: KeybindingEntry,
    app_handle: tauri::AppHandle,
) -> Result<(), String>;

#[tauri::command]
pub async fn check_keybinding_conflicts() -> Result<Vec<KeybindingConflict>, String>;

#[tauri::command]
pub async fn get_system_monospace_fonts() -> Result<Vec<String>, String>;
```

#### Атомарная запись на диск (Win32 IO):
Запись в `%APPDATA%\LocalGhost\settings.json` и `<workspace>\.localghost\settings.json` выполняется с записью во временный файл `.settings.json.tmp` с `flush()`, последующей проверкой синтаксиса и вызовом Win32 API `MoveFileExW(..., MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)`. При сбое парсинга исходный файл переименовывается в `settings.corrupted.<timestamp>.json`.

---

### 3.2. Frontend Layer (React 19, Zustand, Monaco, Tailwind v4)

#### Zustand Store (`useSettingsStore.ts`):
```typescript
interface SettingsState {
  scope: 'user' | 'workspace';
  effectiveSettings: AppConfigSchema | null;
  userSettingsJson: string;
  workspaceSettingsJson: string | null;
  overriddenKeys: Set<string>;
  searchQuery: string;
  activeCategory: string; // 'appearance' | 'editor' | 'ai' | 'keybindings' | 'advanced'
  conflicts: KeybindingConflict[];
  isLoading: boolean;
  isSaving: boolean;
  hasDirtyChanges: boolean;
  
  setScope: (scope: 'user' | 'workspace') => void;
  setSearchQuery: (query: string) => void;
  setActiveCategory: (category: string) => void;
  updateSettingValue: (path: string, value: unknown) => Promise<void>;
  resetSettingValue: (path: string) => Promise<void>;
  loadSettings: (workspacePath?: string) => Promise<void>;
  applyAppearanceHotReload: (settings: AppearanceSettings) => void;
}
```

#### Реактивный Hot-Reload без перезагрузки страницы:
1. При изменении `theme_id` хук `useThemeManager` накладывает CSS-переменные корня (`--bg-workspace`, `--text-primary`, `--accent-primary`) на элемент `<html>` с CSS-transition 150ms.
2. При изменении параметров редактора вызывается `monaco.editor.getEditors().forEach(ed => ed.updateOptions({...}))`.
3. При изменении шрифта инжектируется font-family. Если шрифт отсутствует, срабатывает fallback на `'Consolas', 'Courier New', monospace`.
4. Никакой `window.location.reload()` не вызывается!

#### Monaco Editor JSON Schema интеграция:
- Режим прямого редактирования JSON использует Monaco Editor Core.
- В `monaco.languages.json.jsonDefaults.setDiagnosticsOptions` регистрируется схема:
  ```typescript
  monaco.languages.json.jsonDefaults.setDiagnosticsOptions({
    validate: true,
    schemas: [{
      uri: "localghost://schemas/settings.json",
      fileMatch: ["*settings.json"],
      schema: JSON.parse(await invoke('get_settings_json_schema'))
    }]
  });
  ```

---

### 3.3. Data & Storage (SQLite WAL & File Systems)

1. **Глобальный уровень (`%APPDATA%\LocalGhost\app_state.db`, инкрементальная миграция v2 поверх существующей схемы [migrations.rs](file:///k:/New%20project%20IDE/app/src-tauri/src/storage/migrations.rs)):**
   - Таблица `app_settings` (уже существует в v1: `id, user_id, setting_key, setting_value, created_at, updated_at`).
   - Таблица `custom_keybindings` (уже существует в v1; расширяется в миграции v2 колонкой `when_clause TEXT` без переименования таблицы).
2. **Проектный уровень (`<workspace>\.localghost\project.db`):**
   - Таблица `workspace_settings` (уже существует в v1: `id, setting_key, setting_value, created_at, updated_at`).
3. **Файловая синхронизация:**
   - Чтение и запись зеркалируются в текстовые файлы JSON:
     - Global: `%APPDATA%\LocalGhost\settings.json`
     - Project: `<workspace>\.localghost\settings.json`
   - Изменение файла внешним редактором отслеживается через `notify` с задержкой 100 мс (debounce) и обновляет Zustand store.

---

### 3.4. Hardware & NFR Constraints
- **Задержка считывания и каскадного слияния:** $\le 3$ мс.
- **Задержка реактивного Hot-Reload тем и шрифтов:** $\le 15$ мс (1 кадр 60 FPS).
- **Потребление RAM менеджером настроек:** $\le 5$ МБ памяти.
- **Поддержка железа:** Прямая привязка флагов `FEAT-SCR07-016` к профилю AMD Radeon RX 580 (8GB VRAM) с автоматическим ограничением слайдера `gpu_ngl_layers` до 28 слоев (для 7B модели) и предупреждением при превышении 7300 МБ VRAM.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние | Визуальное представление в SCR-07 | Доступность действий | Переход в состояние |
| :--- | :--- | :--- | :--- |
| **`idle`** | Отображается таблица/форма настроек, выбран активный раздел, бейджи переопределений активны | Все поля ввода, кнопки сброса и поиск активны | Завершение загрузки или сохранения |
| **`loading`** | Полупрозрачный скелетон формы, индикатор загрузки параметров | Ввод заблокирован на время считывания | Открытие модалки `Ctrl+,` |
| **`partial/streaming`** | При быстром вводе в поиск `Nucleo` результаты фильтруются на лету с подсветкой совпадений | Поле поиска активно, клик по карточке прыгает к опции | Ввод символов в строке поиска |
| **`success/ready`** | Зеленый бейдж «Сохранено» в правом нижнем углу модалки на 1.5 секунды | Все действия активны | Атомарный коммит настроек на диск |
| **`empty`** | Сообщение «По запросу ничего не найдено» при поиске по несуществующему ключу | Кнопка «Очистить поиск» | Фильтрация с нулевым результатом |
| **`validation_error`** | Красная подсветка поля ввода, текст подсказки допустимого диапазона (например, «Размер шрифта: 8..48») | Кнопка сохранения заблокирована, поле ожидает исправления | Ввод недопустимого значения |
| **`system_error`** | Баннер ошибки доступа к файловой системе (например, `EACCES` при блокировке антивирусом) | Кнопки «Повторить» и «Экспорт в буфер» | Ошибка Win32 I/O |
| **`disabled`** | Поле недоступно (серый фон, tooltip «Параметр заблокирован на уровне рабочего пространства») | Только просмотр | Чтение read-only репозитория |
| **`retry`** | Повторная попытка чтения после временного lock файла `.localghost\settings.json` | Спиннер повтора | Временная блокировка другим процессом |
| **`cancel`** | Модалка закрывается по `Esc` без применения несохраненных изменений в редакторе JSON | Закрытие окна, возврат в SCR-02 | Нажатие `Esc` или клик по оверлею |
| **`recovery`** | Диалог «Обнаружен поврежденный файл настроек. Создана копия settings.corrupted.json. Восстановить дефолт?» | Кнопки «Восстановить» / «Открыть файл» | Синтаксическая ошибка в JSON на диске |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)

#### Rust Unit Tests (`src-tauri/src/settings/tests.rs`):
```rust
#[test]
fn test_cascade_merging_workspace_overrides_global() {
    let global_json = r#"{"editor":{"fontSize": 14, "tabSize": 4}}"#;
    let ws_json = r#"{"editor":{"fontSize": 18}}"#;
    let effective = merge_settings(global_json, Some(ws_json)).unwrap();
    assert_eq!(effective.editor.font_size, 18);
    assert_eq!(effective.editor.tab_size, 4); // унаследовано из глобального
}

#[test]
fn test_atomic_file_write_creates_valid_file_and_replaces() {
    let temp_dir = tempfile::tempdir().unwrap();
    let target_file = temp_dir.path().join("settings.json");
    atomic_write_json(&target_file, r#"{"appearance":{"themeId":"deep-graphite"}}"#).unwrap();
    assert!(target_file.exists());
    let content = std::fs::read_to_string(&target_file).unwrap();
    assert!(content.contains("deep-graphite"));
}

#[test]
fn test_keybinding_conflict_detection() {
    let bindings = vec![
        KeybindingEntry { command_id: "editor.undo".into(), key: "Ctrl+Z".into(), when: None, is_user_defined: false },
        KeybindingEntry { command_id: "agent.customUndo".into(), key: "Ctrl+Z".into(), when: None, is_user_defined: true },
    ];
    let conflicts = detect_conflicts(&bindings);
    assert_eq!(conflicts.len(), 1);
    assert_eq!(conflicts[0].key, "Ctrl+Z");
}
```

#### Vitest Frontend Tests (`src/features/settings/__tests__/SettingsCascade.test.ts`):
- `SettingsCascade.test.ts`: Тестирование вычисления бейджей `[📁 В проекте]`, вызова `resetSettingValue` и корректности применения CSS-переменных при Hot-Reload.
- `KeybindingCapture.test.ts`: Тестирование перехвата аккордовых комбинаций (`Ctrl+K Ctrl+S`) и предупреждения о системных комбинациях Windows (`Ctrl+Alt+Del`).

### 5.2. Интеграционные тесты Tauri IPC
- `test_get_effective_settings_returns_correct_payload()`: Вызов IPC с временным путем проекта.
- `test_corrupted_json_recovery()`: Запись поврежденной строки `{broken json` в файл проекта, вызов `get_effective_settings()`, проверка генерации файла `*.corrupted.json` и возврата дефолтов с флагом предупреждения.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Время вычисления эффективного каскада параметров $\le 3$ мс.
- [x] **AC-2:** Переключение темы и шрифта в SCR-07 не вызывает вызов `window.location.reload()`, все изменения применяются на лету $\le 15$ мс.
- [x] **AC-3:** Изменение проектных настроек не модифицирует глобальный файл в `%APPDATA%\LocalGhost\settings.json`.
- [x] **AC-4:** Monaco JSON редактор в реальном времени валидирует JSON Schema, подсвечивая недопустимые типы и значения вне диапазона.
- [x] **AC-5:** Обнаружение дублирующихся хоткеев выводит предупреждение и открывает модалку резолвера конфликтов с возможностью переназначения за 1 клик.
- [x] **AC-6:** При аварийном отключении питания в момент записи конфигурация не повреждается благодаря Win32 атомарной замене через временный файл.

### 5.4. Требования к Evidence Ledger
- **Команды запуска тестов:**
  ```powershell
  cargo test --package localghost-core --lib settings::tests
  pnpm vitest run src/features/settings
  ```
- **Ожидаемый вывод:** `test result: ok. 14 passed; 0 failed`. Время выполнения $\le 800$ мс.

---

## 6. Definition of Done (DoD)

- [x] Все 6 спецификаций фич ([FEAT-SCR07-011](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-011-scoped-settings-cascade-manager/README.md) .. [FEAT-SCR07-016](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-016-ai-inference-hardware-configurator/README.md)) полностью покрыты реализацией.
- [x] Реализованы Tauri команды, IPC-обработчики и Win32 атомарная запись файлов.
- [x] Реализован реактивный Theme Provider без перезагрузки интерфейса.
- [x] Monaco Editor Core синхронизирован со схемой JSON Schema (`schemars`).
- [x] Все модульные и интеграционные тесты завершаются со статусом PASSED.
- [x] Оформлены перекрестные ссылки на экраны `SCR-07`, `SCR-01`, `SCR-02`.
