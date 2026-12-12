# TASK-041: Движок автономной AI-генерации проектов «AI Project Kickstart», оркестратор развертывания проекта, создание корневого чекпоинта CP-000 и первичная семантическая RAG-индексация

> **Статус:** ✅ DEV_VERIFIED (Road Map 3.0 / Phase 5 — `TASK-041.1..2` REVIEW PASSED)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-13: Project Wizard](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md), [SCR-02: Main Workspace](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-04: Checkpoint History](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md), [SCR-06: Adaptive Memory](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md), [SCR-09: Git GUI Panel](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md)  
> **Связанные фичи:**  
> - [FEAT-SCR13-025: Движок автономной AI-генерации проекта «AI Project Kickstart»](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-025-ai-project-kickstart-engine/README.md)  
> - [FEAT-SCR13-026: Оркестратор развертывания проекта, атомарный чекпоинт CP-000 и семантическая RAG-инициализация](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-026-project-deployment-orchestrator-finalizer/README.md)  
> **Киллер-фичи:** 🚀 Киллер-фича №1 («Vulkan 1.3 GPU Compute RX 580»), 🧠 Киллер-фича №2 («Active Adaptive Memory RAG»), ⏱️ Киллер-фича №4 («Atomic Checkpoint CP-000»), 👥 Киллер-фича №5 («Subagent Pair Pipeline»)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/database-transaction-skill.md](file:///k:/New%20project%20IDE/Skills/database-transaction-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-041-ai-kickstart-deployment-orchestrator.md`

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
1. **Рутинный бойлерплейт первых часов проекта:** Разработчик тратит от 2 до 4 часов на проектирование стартовых доменных интерфейсов, базовых UI-компонентов и проверочных юнит-тестов. Облачные генераторы (Cursor Composer, v0, Bolt.new) требуют платных подписок ($20–$50/мес), отправляют закрытый код во внешние облака и полностью парализуются без интернета.
2. **Фрагментарный и хрупкий процесс инициализации:** Развертывание репозитория, настройка Git, первичный коммит, генерация конфигураций линтеров и векторная RAG-индексация базы знаний выполняются разрозненно. Сбой на любом этапе оставляет поврежденный «мусорный» проект на диске.

### Формула Идеального Конечного Результата (ИКР / IFR)
Пользователь вводит 1–2 предложения с описанием задачи, и локальная нейросеть `Qwen2.5-Coder-7B-Instruct` на GPU AMD Radeon RX 580 (Vulkan 1.3) со скоростью $\ge 28$ т/с за 10–14 секунд прямо на этапе создания проекта генерирует строгие TypeScript/Rust типы, рабочий UI-компонент и Vitest smoke-тест со 100% локальной изоляцией и $0 затрат. Транзакционный оркестратор за $\le 2$ секунды развертывает шаблон in-memory, создает `git init -b main` коммит, фиксирует несгораемый стартовый чекпоинт `CP-000` в SQLite WAL (SCR-04), индексирует файлы в `sqlite-vec` на CPU Xeon E5-2630 v4 (SCR-06) и бесшовно открывает проект в Monaco Editor (SCR-02) с гарантией полного автоматического отката (Clean Rollback) при любом сбое.

### Пользовательский Playback сценарий (Given / When / Then)
* **Сценарий 1 (Автономная AI-генерация кода через Vulkan RX 580):**
  - **Given:** Пользователь выбрал шаблон `React 19 + Vite` и перешел на Шаг 3 «AI Kickstart».
  - **When:** Пользователь кликает чип `[ Калькулятор себестоимости десертов ]` или вводит промпт и нажимает `[ 🪄 Создать проект! ]`.
  - **Then:** Локальный процесс `llama-server.exe` на видеокарте RX 580 через SSE-стриминг со скоростью 32 т/с генерирует 3 файла (`types/cost.ts`, `components/CostCalculator.tsx`, `__tests__/CostCalculator.test.ts`). Субагент «Ревьюер» проверяет синтаксис AST, запрещая тип `any`.
* **Сценарий 2 (Сквозная транзакция оркестратора развертывания):**
  - **When:** Запускается финальный пайплайн развертывания.
  - **Then:** Оркестратор транзакционно выполняет 5 стадий за 1.8 с:
    1. Потоковая in-memory распаковка `tar.zst` в `D:\Projects\BakeCost` (120 мс).
    2. Запись сгенерированных AI-файлов в дерево проекта (40 мс).
    3. Инициализация Git через `libgit2` и создание Initial Commit (55 мс).
    4. Создание снимка безопасности `CP-000` со сжатием zstd в `.localghost/project.db` (35 мс).
    5. Фоновая векторизация файлов проекта в `sqlite-vec` на 10 ядрах CPU Xeon AVX2 (850 мс).
* **Сценарий 3 (Финальный переход в Monaco Workspace):**
  - **Given:** Развертывание успешно завершено со статусом 100%.
  - **When:** Отображается зеленая карточка финала со сводкой и 2-секундным таймером автоперехода.
  - **Then:** Происходит бесшовное открытие окна SCR-02 Main Workspace, в Monaco Editor фокусируется сгенерированный файл `CostCalculator.tsx`, а в статус-баре загорается зеленый щит `🛡️ Air-Gapped Shield: 100% Local`.
* **Сценарий 4 (Аварийный чистый откат при сбое):**
  - **Given:** Во время распаковки пользователь нажал кнопку `[ ⏹️ Отменить ]` или произошла ошибка переполнения диска.
  - **When:** Пайплайн прерывается.
  - **Then:** Оркестратор выполняет операцию Clean Rollback: созданная директория полностью удаляется, дескрипторы закрываются, на диске не остается временных файлов.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Компонент | Приоритет | Ссылка на спецификацию |
| :--- | :--- | :---: | :--- |
| **REQ-WIZ-003** | Autonomous AI Project Kickstart Engine (Vulkan RX 580) | **Must** | [FEAT-SCR13-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-025-ai-project-kickstart-engine/README.md) |
| **REQ-WIZ-004** | Transactional Deployment Pipeline, CP-000 & RAG Finalizer | **Must** | [FEAT-SCR13-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-026-project-deployment-orchestrator-finalizer/README.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Ядро Tauri v2)

#### Крейты и зависимости:
- `git2` (нативная библиотека `libgit2` для мгновенной инициализации Git репозитория без вызова внешнего CLI).
- `tar`, `zstd` (потоковая in-memory декомпрессия шаблона без создания промежуточных `.tmp` файлов на диске).
- `reqwest` (SSE-клиент для стриминга токенов из локального `http://127.0.0.1:8080/completion`).
- `tree-sitter` (быстрый синтаксический аудит сгенерированного TypeScript/Rust кода субагентом «Ревьюер»).
- `rusqlite` (создание БД `<project_root>/.localghost/project.db`, запись чекпоинта `CP-000` и таблиц векторов `sqlite-vec`).

#### Структуры данных Rust:
```rust
// src-tauri/src/project_wizard/kickstart.rs
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiKickstartPromptRequest {
    pub prompt: String,
    pub stack_type: String,       // "react-vite" | "rust-cli" | "python-fastapi"
    pub template_id: String,
    pub max_tokens: u32,          // default 512
    pub temperature: f32,         // default 0.2
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeneratedFileArtifact {
    pub relative_path: String,
    pub content: String,
    pub file_type: String,        // "types" | "component" | "test"
    pub syntax_valid: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeploymentProgressPayload {
    pub current_step: u8,         // 1..5
    pub total_steps: u8,          // 5
    pub step_name: String,        // "Распаковка", "Git Init", "Чекпоинт CP-000", "RAG Индекс"
    pub percentage: u8,
    pub speed_info: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeploymentResultSummary {
    pub project_path: String,
    pub git_commit_hash: String,
    pub checkpoint_id: String,    // "CP-000"
    pub indexed_files_count: usize,
    pub generated_files: Vec<String>,
    pub elapsed_total_ms: u64,
}
```

#### Tauri Команды (`#[tauri::command]`):
```rust
// src-tauri/src/project_wizard/kickstart_commands.rs

#[tauri::command]
pub async fn start_ai_kickstart_generation(
    request: AiKickstartPromptRequest,
    state: tauri::State<'_, AppState>,
    app_handle: tauri::AppHandle,
) -> Result<Vec<GeneratedFileArtifact>, String>;

#[tauri::command]
pub async fn abort_ai_kickstart(
    state: tauri::State<'_, AppState>,
) -> Result<(), String>;

#[tauri::command]
pub async fn execute_project_deployment(
    template_id: String,
    target_path: String,
    project_name: String,
    generated_files: Option<Vec<GeneratedFileArtifact>>,
    init_git: bool,
    create_cp000: bool,
    init_rag: bool,
    state: tauri::State<'_, AppState>,
    app_handle: tauri::AppHandle,
) -> Result<DeploymentResultSummary, String>;

#[tauri::command]
pub async fn cancel_project_deployment(
    target_path: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String>;
```

#### Пайплайн транзакционного оркестратора:
```text
[ Старт развертывания ]
        │
        ▼ (Шаг 1: 0%..30%)
[ In-Memory декомпрессия tar.zst напрямую в target_path ] ──(Сбой)──┐
        │                                                          │
        ▼ (Шаг 2: 30%..50%)                                        │
[ Инъекция AI файлов (types, component, test) ] ──────────(Сбой)──┤
        │                                                          │
        ▼ (Шаг 3: 50%..70%)                                        │
[ libgit2 init + git add . + initial commit "feat: initial" ] ─────(Сбой)──┤
        │                                                          │
        ▼ (Шаг 4: 70%..85%)                                        │
[ SQLite WAL: Создание project.db + Чекпоинт CP-000 (zstd) ] ────(Сбой)──┤
        │                                                          │
        ▼ (Шаг 5: 85%..100%)                                       │
[ sqlite-vec RAG индексация на CPU Xeon AVX2 ] ───────────(Сбой)──┤
        │                                                          │
        ▼                                                          ▼
[ Финал: Готовность к открытию в SCR-02 ]               [ Clean Rollback: ]
                                                        [ Удаление папки ]
                                                        [ Освобождение FS ]
```

---

### 3.2. Frontend Layer (React 19, Zustand, Tailwind v4)

#### Zustand Store (`useDeploymentStore.ts`):
```typescript
interface DeploymentState {
  promptText: string;
  isGeneratingAi: boolean;
  generatedArtifacts: GeneratedFileArtifact[];
  deploymentProgress: DeploymentProgressPayload | null;
  deploymentSummary: DeploymentResultSummary | null;
  isDeploying: boolean;
  autoRedirectSeconds: number | null;
  
  setPromptText: (text: string) => void;
  runAiKickstart: () => Promise<void>;
  cancelAiGeneration: () => Promise<void>;
  runDeployment: () => Promise<void>;
  cancelDeployment: () => Promise<void>;
  stopAutoRedirect: () => void;
}
```

#### Компоненты UI:
- `AiKickstartStep.tsx`: Текстовое поле промпта, чипы быстрых задач («Калькулятор», «Канбан», «Финансы»), кнопка «Пропустить AI».
- `AiGenerationConsole.tsx`: Консольный терминал с живым стримингом кода токен за токеном, замером т/с и спидометром GPU RX 580.
- `DeploymentProgressModal.tsx`: Пошаговый индикатор этапов развертывания с кнопкой `[ ⏹️ Отменить ]`.
- `DeploymentSuccessCard.tsx`: Финальная карточка со сводкой (хэш коммита, CP-000, время развертывания), кнопкой перехода в проект и таймером 2с.

---

### 3.3. Data & Storage (SQLite WAL: `project.db`)

1. **Создание `.localghost/project.db`:**
   - Таблица `checkpoints` (id='CP-000', label='Project Initialized', delta_blob_zstd, created_at).
   - Таблица `learned_rules` (базовый набор правил проекта).
   - Таблица `code_embeddings` (`sqlite-vec` с виртуальной таблицей `vec0`).
2. **Инициализация Git (`libgit2`):**
   - Создание ветки `main`, генерация файла `.gitignore`.
   - Создание Initial Commit с автором `LocalGhost IDE <localghost@local>`.

---

### 3.4. Hardware & NFR Constraints
- **GPU инференс (RX 580 8GB Vulkan):**
  - Модель: `Qwen 2.5 Coder 7B Instruct (Q4_K_M)`.
  - Скорость генерации: $\ge 28$ токенов/с.
  - Потребление VRAM: $\le 4.4$ ГБ (свободный запас VRAM $\ge 2.5$ ГБ под систему).
- **CPU RAG индексация (Xeon E5-2630 v4 AVX2):**
  - Модель: `nomic-embed-text-v1.5` (274 МБ).
  - Скорость индексации файлов проекта: $\le 1200$ мс (0 МБ расхода VRAM).
- **Общее время развертывания проекта:** $\le 2000$ мс (без учета AI-генерации).

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние | Визуальное представление в SCR-13 | Доступность действий | Переход в состояние |
| :--- | :--- | :--- | :--- |
| **`idle`** | Поле ввода промпта активно, чипы задач кликабельны, активна кнопка «Пропустить AI» | Ввод текста, клик по чипам | Переход на шаг 3 |
| **`loading`** | Индикатор инициализации сессии генерации в `llama-server` (<100 мс) | Кнопка «Отмена» активна | Нажатие кнопки генерации |
| **`partial/streaming`** | Стриминг кода в консоли (32 т/с), пульсирующий спидометр GPU RX 580 | Кнопка `Esc` (прервать генерацию) | Прием токенов SSE |
| **`success/ready`** | Зеленая карточка финала со сводкой, таймер автоперехода 2с | Кнопка «Открыть проект», «Показать в проводнике» | 100% развертывание завершено |
| **`empty`** | Промпт пуст — кнопка генерации деактивирована, активна кнопка «Создать чистый» | Ввод текста или пропуск | Пустое поле промпта |
| **`validation_error`** | Алерт «Ошибка синтаксиса в сгенерированном коде. Автоматическое исправление...» | Запуск ревьюера | Синтаксическая ошибка Tree-sitter |
| **`system_error`** | Красный баннер: «Таймаут инференса GPU (>25с). Предлагается создать чистый проект» | Кнопки «Чистый старт» / «Повторить» | Зависание локального инференса |
| **`disabled`** | Поле ввода заблокировано во время активного развертывания | Доступна кнопка «Отмена» | Идет развертывание |
| **`retry`** | Кнопка «Повторить шаг» при временной занятости файла антивирусом | Кнопка повтора | Ошибка Win32 Sharing Violation |
| **`cancel`** | Анимация «Откат изменений...», папка удаляется, возврат к Шагу 2 мастера | Откат завершен | Клик по «Отменить» |
| **`recovery`** | Автоматический Clean Rollback при сбое одного из 5 шагов пайплайна | Возврат в безопасное состояние | Любая ошибка развертывания |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)

#### Rust Unit Tests (`src-tauri/src/project_wizard/deployment_tests.rs`):
```rust
#[tokio::test]
async fn test_full_transactional_deployment_success() {
    let temp_dir = tempfile::tempdir().unwrap();
    let project_path = temp_dir.path().join("test_app");
    
    let summary = execute_deployment_pipeline(
        "react-vite",
        project_path.to_str().unwrap(),
        "test_app",
        None, // чистый шаблон
        true, // git
        true, // cp-000
        false // без RAG в юнит-тесте
    ).await.unwrap();
    
    assert!(project_path.join("package.json").exists());
    assert!(project_path.join(".git").exists());
    assert!(project_path.join(".localghost/project.db").exists());
    assert_eq!(summary.checkpoint_id, "CP-000");
}

#[tokio::test]
async fn test_deployment_abort_cleans_up_directory() {
    let temp_dir = tempfile::tempdir().unwrap();
    let project_path = temp_dir.path().join("aborted_app");
    std::fs::create_dir(&project_path).unwrap();
    std::fs::write(project_path.join("partial.txt"), "corrupted").unwrap();
    
    // Вызов отката
    rollback_failed_deployment(project_path.to_str().unwrap()).await.unwrap();
    
    // Папка должна быть полностью удалена
    assert!(!project_path.exists());
}
```

#### Vitest Frontend Tests (`src/features/projectWizard/__tests__/AiKickstart.test.tsx`):
- `AiKickstart.test.tsx`: Проверка клика по чипам задач, заполнения промпта и вызова команды `start_ai_kickstart_generation`.
- `DeploymentPipeline.test.tsx`: Проверка отображения пошагового прогресса и остановки таймера автоперехода при клике.

### 5.2. Интеграционные тесты Tauri IPC & Vulkan
- `test_ai_kickstart_vulkan_smoke()`: Запуск генерации через реальный локальный `llama-server.exe` на видеокарте AMD RX 580, проверка замера скорости $\ge 28$ т/с.
- `test_cp000_sqlite_wal_integrity()`: Проверка валидности стартового чекпоинта `CP-000` в `.localghost/project.db` и возможность отката через `Ctrl+Alt+Z`.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Скорость локальной AI-генерации кода на AMD Radeon RX 580 (Vulkan 1.3) составляет $\ge 28$ токенов/с.
- [x] **AC-2:** Модель генерирует строго типизированный код без типа `any` с готовым Vitest smoke-тестом (Zero Untested Code).
- [x] **AC-3:** Развертывание каркаса, инициализация Git и запись чекпоинта `CP-000` занимают суммарно $\le 2$ секунд на SSD.
- [x] **AC-4:** Семантическая векторизация файлов проекта выполняется на CPU Xeon E5-2630 v4 через AVX2 без расхода видеопамяти карты RX 580.
- [x] **AC-5:** При нажатии «Отмена» или возникновении сбоя оркестратор полностью удаляет созданную папку без остаточного мусора на диске.
- [x] **AC-6:** По завершении проекта среда автоматически переходит в SCR-02 Monaco Workspace со сфокусированным сгенерированным компонентом.

### 5.4. Требования к Evidence Ledger
- **Команды запуска тестов:**
  ```powershell
  cargo test --package localghost-core --lib project_wizard::deployment_tests
  pnpm vitest run src/features/projectWizard/__tests__/DeploymentPipeline.test.tsx
  ```
- **Ожидаемый вывод:** `test result: ok. 7 passed; 0 failed`. Замеренная скорость инференса $\ge 28$ т/с.

---

## 6. Definition of Done (DoD)

- [x] Спецификации [FEAT-SCR13-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-025-ai-project-kickstart-engine/README.md) и [FEAT-SCR13-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-026-project-deployment-orchestrator-finalizer/README.md) полностью закрыты.
- [x] Реализован движок AI Kickstart со стримингом токенов и AST-валидацией ревьюера.
- [x] Реализован транзакционный оркестратор развертывания с чистым откатом Clean Rollback.
- [x] Интегрирована инициализация Git через `libgit2` и запись стартового снимка `CP-000`.
- [x] Интегрирована первичная семантическая индексация в `sqlite-vec` на CPU AVX2.
- [x] Все модульные и интеграционные тесты пройдены.
