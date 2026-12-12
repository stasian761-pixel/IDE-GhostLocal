# TASK-040: Каталог автономных оффлайн-шаблонов проектов (tar.zst), конфигуратор параметров проекта, валидатор файловой системы и резолвер коллизий путей Win32

> **Статус:** ✅ DEV_VERIFIED (Road Map 3.0 / Phase 5 — `TASK-040.1..2` REVIEW PASSED)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-13: Project Wizard](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md), [SCR-01: Welcome Screen](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md), [SCR-02: Main Workspace](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-04: Checkpoint History](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md)  
> **Связанные фичи:**  
> - [FEAT-SCR13-023: Каталог автономных оффлайн-шаблонов и селектор стеков](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-023-offline-project-templates-engine/README.md)  
> - [FEAT-SCR13-024: Конфигуратор параметров проекта, валидатор файловой системы и резолвер коллизий](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-024-project-configurator-path-collision-resolver/README.md)  
> **Киллер-фичи:** 🛡️ Киллер-фича №3 («Local Ghost Shield: 100% Offline-First Project Initialization»)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-040-offline-templates-project-configurator.md`

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
1. **Зависимость от глобальной сети при создании проектов:** Стандартные инструменты (`npm create vite@latest`, `cargo new`, `npx create-next-app`) требуют стабильного интернет-соединения. В закрытых контурах (Air-Gapped), самолетах или при отключениях связи инициализация проекта полностью блокируется.
2. **Случайное повреждение файлов и конфликты путей Windows:** До 12% инцидентов при создании проектов заканчиваются затиранием существующих файлов при указании непустой папки, ошибками из-за пробелов, кириллицы или зарезервированных имен Win32 (`CON`, `PRN`, `AUX`, `NUL`), приводя к потере пользовательских данных.

### Формула Идеального Конечного Результата (ИКР / IFR)
Среда поставляет 8 встроенных автономных эталонных оффлайн-шаблонов прямо в сжатом дистрибутиве (`tar.zst`), мгновенно ($\le 50$ мс) отрисовывает интерактивный каталог и распаковывает стек за $\le 200$ мс с 0 байт внешнего трафика. Конфигуратор реактивно ($\le 15$ мс) валидирует пути на совместимость с Win32, проверяет занятость каталога и при коллизии предлагает авто-суффикс `-2` в 1 клик, автоматически настраивая интеграции Road Map 3.0 (Git, стартовый чекпоинт `CP-000`, адаптивную память и тесты Vitest).

### Пользовательский Playback сценарий (Given / When / Then)
* **Сценарий 1 (Выбор оффлайн-шаблона):**
  - **Given:** Разработчик нажал `Ctrl+Shift+N` («Новый проект») на экране приветствия SCR-01 без подключения к интернету.
  - **When:** Открывается Шаг 1 мастера SCR-13.
  - **Then:** За 30 мс отрисовывается сетка 8 автономных шаблонов (React 19 Vite, Tauri v2 Desktop, Rust CLI, Python FastAPI, Python AI, Node.js TS, Vue 3, Blank). Пользователь стрелками выбирает `React 19 + Vite + Tailwind v4` и нажимает `Enter`.
* **Сценарий 2 (Реактивная валидация имени и путей Win32):**
  - **Given:** Пользователь перешел на Шаг 2 конфигурации.
  - **When:** Пользователь вводит имя `my-app` и путь `D:\Projects`.
  - **Then:** Система за 10 мс проверяет файловую систему. Загорается зеленый индикатор: `🟢 Папка свободна: D:\Projects\my-app`, кнопка «Далее» активируется.
* **Сценарий 3 (Обнаружение коллизии и авто-суффикс):**
  - **Given:** Папка `D:\Projects\my-app` уже существует и содержит 5 файлов.
  - **When:** Валидатор фиксирует непустую директорию.
  - **Then:** Появляется оранжевая плашка с 4 опциями. Пользователь нажимает кнопку `[ Создать как my-app-2 ]`, имя проекта инкрементируется, и коллизия разрешается за 1 клик.
* **Сценарий 4 (Защита от зарезервированных имен Win32):**
  - **Given:** Пользователь вводит системное имя Windows `aux` или `con.app`.
  - **When:** Срабатывает валидатор имен.
  - **Then:** Поле подсвечивается красным с подсказкой: *«Имя содержит зарезервированное системное слово Windows (AUX). Выберите другое имя»*, предотвращая сбои файловой системы.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Компонент | Приоритет | Ссылка на спецификацию |
| :--- | :--- | :---: | :--- |
| **REQ-WIZ-001** | Curated Offline Templates Engine (tar.zst) | **Must** | [FEAT-SCR13-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-023-offline-project-templates-engine/README.md) |
| **REQ-WIZ-002** | Project Configurator & Win32 Path Collision Resolver | **Must** | [FEAT-SCR13-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-024-project-configurator-path-collision-resolver/README.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Ядро Tauri v2)

#### Крейты и зависимости:
- `tar` и `zstd` (потоковая распаковка архивов шаблонов `tar.zst` прямо из ресурсов дистрибутива).
- `regex` (проверка имени проекта по спецификации Win32: `^[a-zA-Z0-9_\-\.]+$`).
- `windows-sys` (проверка зарезервированных имен Windows и прав доступа к директории).
- `serde`, `serde_json` (десериализация манифестов шаблонов `template.json`).

#### Структуры данных Rust:
```rust
// src-tauri/src/project_wizard/models.rs
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectTemplateMetadata {
    pub id: String,
    pub name: String,
    pub display_name: String,
    pub description: String,
    pub category: String,       // "web" | "desktop" | "python" | "rust" | "blank"
    pub stack_tags: Vec<String>,// ["React 19", "Vite", "Tailwind v4", "Vitest"]
    pub icon: String,
    pub archive_path: String,   // относительный путь к bundle_templates/*.tar.zst
    pub default_entry_file: String,
    pub has_preconfigured_tests: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ValidatePathRequest {
    pub parent_directory: String,
    pub project_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ValidatePathResponse {
    pub is_valid: bool,
    pub full_path: String,
    pub error_code: Option<String>, // "RESERVED_WIN32_NAME", "INVALID_CHARS", "ALREADY_EXISTS_NOT_EMPTY", "ACCESS_DENIED"
    pub is_collision: bool,
    pub suggested_resolved_name: Option<String>,
    pub file_count_in_target: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectInitFlags {
    pub init_git: bool,
    pub create_initial_checkpoint: bool,
    pub init_adaptive_memory: bool,
    pub configure_vitest: bool,
}
```

#### Tauri Команды (`#[tauri::command]`):
```rust
// src-tauri/src/project_wizard/commands.rs

#[tauri::command]
pub async fn get_available_project_templates(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<ProjectTemplateMetadata>, String>;

#[tauri::command]
pub async fn validate_project_path(
    request: ValidatePathRequest,
    state: tauri::State<'_, AppState>,
) -> Result<ValidatePathResponse, String>;

#[tauri::command]
pub async fn unpack_project_template(
    template_id: String,
    target_path: String,
    project_name: String,
    flags: ProjectInitFlags,
    state: tauri::State<'_, AppState>,
    app_handle: tauri::AppHandle,
) -> Result<String, String>;
```

#### Логика валидатора Win32 и распаковки:
1. **Черный список Win32 зарезервированных имен:**
   `CON, PRN, AUX, NUL, COM1..9, LPT1..9`. Проверяется базовое имя до первой точки (`aux.json` $\rightarrow$ `aux` $\rightarrow$ REJECT).
2. **Проверка системных путей:** Запрещено создание в `C:\Windows`, `C:\Program Files`, корнях дисков (`C:\`, `D:\`).
3. **Обнаружение коллизии:** Если `std::fs::metadata(&target_dir)` успешен, директория проверяется через `std::fs::read_dir`. Если внутри есть файлы (кроме `.git` или `.DS_Store`), флаг `is_collision` становится `true`.
4. **Алгоритм инкремента имени:** Цикл `for i in 2..100`: проверяется путь `<name>-<i>`. Первое свободное имя возвращается в `suggested_resolved_name`.
5. **Безопасная распаковка `tar.zst`:**
   - Чтение из ресурсов Tauri без сети.
   - Защита от Zip-бомб: лимит несжатого размера $\le 100$ МБ.
   - Защита от Path Traversal: проверка, что ни один файл не выходит за пределы `target_path`.
   - Замена плейсхолдеров `{{PROJECT_NAME}}` в `package.json` и `README.md`.

---

### 3.2. Frontend Layer (React 19, Zustand, Tailwind v4)

#### Zustand Store (`useProjectWizardStore.ts`):
```typescript
interface ProjectWizardState {
  step: 1 | 2 | 3 | 4;
  templates: ProjectTemplateMetadata[];
  selectedTemplate: ProjectTemplateMetadata | null;
  activeCategory: string;
  projectName: string;
  parentPath: string;
  validation: ValidatePathResponse | null;
  flags: ProjectInitFlags;
  isValidating: boolean;
  isDeploying: boolean;
  
  setStep: (step: 1 | 2 | 3 | 4) => void;
  selectTemplate: (template: ProjectTemplateMetadata) => void;
  setProjectName: (name: string) => void;
  setParentPath: (path: string) => void;
  triggerValidation: () => Promise<void>;
  applySuggestedName: () => void;
  toggleFlag: (key: keyof ProjectInitFlags) => void;
}
```

#### Компоненты UI:
- `TemplateCatalogGrid.tsx`: Сетка карточек шаблонов с чипсами категорий, бейджами стека и превью.
- `ProjectConfiguratorStep.tsx`: Форма ввода имени, пути, переключатели стратегий коллизий и чекбоксы Road Map 3.0 интеграций.
- `PathCollisionAlert.tsx`: Предупреждающая оранжевая плашка с кнопкой «Создать как <name>-2» и выбором другого пути.

---

### 3.3. Data & Storage (SQLite & Windows FS)

- Шаблоны поставляются в `resources/templates/*.tar.zst` дистрибутива приложения.
- Состояние последнего выбранного родительского каталога сохраняется в таблице `app_settings` (ключ `default_project_directory`).
- В распакованном проекте сразу создается скрытая папка `.localghost/` с базой `project.db` (WAL mode).

---

### 3.4. Hardware & NFR Constraints
- **Скорость рендеринга каталога шаблонов:** $\le 50$ мс.
- **Скорость проверки пути и коллизий:** $\le 15$ мс.
- **Скорость распаковки архива `tar.zst` на SSD:** $\le 200$ мс.
- **Сетевой оверхед:** 0 байт (100% Offline-First / Air-Gapped).

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние | Визуальное представление в SCR-13 | Доступность действий | Переход в состояние |
| :--- | :--- | :--- | :--- |
| **`idle`** | Карточки шаблонов активны, выбран шаблон по умолчанию, кнопка «Далее» доступна | Полная навигация | Открытие экрана SCR-13 |
| **`loading`** | Скелетоны карточек шаблонов при первичном чтении манифестов (<30 мс) | Выбор временно заблокирован | Запуск мастера |
| **`partial/streaming`** | Индикатор валидации директории при вводе символов в поле пути (<15 мс) | Поле ввода активно | Ввод имени проекта |
| **`success/ready`** | Зеленая точка `🟢 Папка свободна`, кнопка `[ Далее: Развертывание ▶ ]` активна | Переход к шагу 3 | Успешная валидация пути |
| **`empty`** | Сообщение «Нет шаблонов в выбранной категории» | Переключение фильтра | Фильтрация с нулевым итогом |
| **`validation_error`** | Красная рамка поля, текст: «Недопустимое имя файла Windows (запрещенные символы)» | Кнопка «Далее» заблокирована | Ввод запрещенных символов |
| **`system_error`** | Алерт «Ошибка доступа: недостаточно прав для записи в каталог D:\Protected» | Кнопка «Выбрать другую папку» | Ошибка EACCES / Win32 Access |
| **`disabled`** | Кнопка «Далее» неактивна при обнаружении коллизии | Доступны кнопки выбора стратегии | Папка уже существует и не пуста |
| **`retry`** | Автоматическая перепроверка пути после выбора каталога через диалог `Ctrl+O` | Индикатор повторной проверки | Возврат из системного диалога |
| **`cancel`** | Закрытие визарда по `Esc` с возвратом на экран приветствия SCR-01 | Возврат на экран приветствия | Нажатие `Esc` |
| **`recovery`** | Оранжевая карточка разрешения коллизии с кнопкой «Создать с суффиксом -2» | Авто-разрешение в 1 клик | Обнаружение занятой папки |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)

#### Rust Unit Tests (`src-tauri/src/project_wizard/tests.rs`):
```rust
#[test]
fn test_win32_reserved_names_rejected() {
    assert!(!is_valid_project_name("CON"));
    assert!(!is_valid_project_name("con.tar"));
    assert!(!is_valid_project_name("aux"));
    assert!(!is_valid_project_name("NUL"));
    assert!(!is_valid_project_name("COM1"));
    assert!(is_valid_project_name("my-cool-app"));
}

#[test]
fn test_collision_auto_suffix_generation() {
    let temp_dir = tempfile::tempdir().unwrap();
    let base_path = temp_dir.path();
    std::fs::create_dir(base_path.join("project")).unwrap();
    std::fs::write(base_path.join("project/file.txt"), "hello").unwrap();
    
    let suggested = resolve_collision_name(base_path, "project");
    assert_eq!(suggested, "project-2");
}

#[test]
fn test_offline_template_unpacking_speed() {
    let temp_dir = tempfile::tempdir().unwrap();
    let start = std::time::Instant::now();
    unpack_embedded_tar_zst("react-vite", temp_dir.path()).unwrap();
    let elapsed_ms = start.elapsed().as_millis();
    assert!(elapsed_ms <= 200, "Unpacking took {} ms", elapsed_ms);
    assert!(temp_dir.path().join("package.json").exists());
}
```

#### Vitest Frontend Tests (`src/features/projectWizard/__tests__/ProjectConfigurator.test.tsx`):
- `ProjectConfigurator.test.tsx`: Проверка блокировки перехода при невалидном имени и проверка применения суффикса `-2` по клику на кнопку предложения.
- `TemplateSelector.test.tsx`: Проверка клавиатурной навигации по сетке шаблонов стрелками и выбора по `Enter`.

### 5.2. Интеграционные тесты Tauri IPC
- `test_validate_project_path_ipc()`: Вызов IPC с существующим путем, проверка ответа с `is_collision: true` и корректным суффиксом.
- `test_full_template_deployment_offline()`: Проверка распаковки шаблона без доступа к внешним серверам и создание стартовых файлов.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Отрисовка каталога 8 автономных шаблонов занимает $\le 50$ мс.
- [x] **AC-2:** Распаковка выбранного шаблона на SSD занимает $\le 200$ мс без сетевых запросов (100% Offline-First).
- [x] **AC-3:** Зарезервированные имена Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1..9`) строго блокируются валидатором.
- [x] **AC-4:** Обнаружение существующей непустой папки активирует предупреждение коллизии и предлагает автоматический суффикс `-2`.
- [x] **AC-5:** Каждый шаблон содержит преднастроенные тесты (Vitest / pytest / cargo test) и smoke-тест по принципу Zero Untested Code.
- [x] **AC-6:** В распакованном проекте автоматически создаются флаги интеграций Road Map 3.0 (Git, адаптивная память, чекпоинт).

### 5.4. Требования к Evidence Ledger
- **Команды запуска тестов:**
  ```powershell
  cargo test --package localghost-core --lib project_wizard::tests
  pnpm vitest run src/features/projectWizard
  ```
- **Ожидаемый вывод:** `test result: ok. 10 passed; 0 failed`. Время выполнения $\le 500$ мс.

---

## 6. Definition of Done (DoD)

- [x] Фичи [FEAT-SCR13-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-023-offline-project-templates-engine/README.md) и [FEAT-SCR13-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-024-project-configurator-path-collision-resolver/README.md) полностью закрыты.
- [x] В дистрибутив интегрированы 8 оффлайн-шаблонов `tar.zst` с настроенными средами тестирования.
- [x] Реализован нативный Win32 валидатор путей с детектором коллизий и авто-суффиксом.
- [x] Реализован потоковый распаковщик с защитой от Zip-бомб и Path Traversal.
- [x] Все модульные и интеграционные тесты пройдены успешно.
