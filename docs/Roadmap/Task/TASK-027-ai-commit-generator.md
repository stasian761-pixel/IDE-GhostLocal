# TASK-027: Интеллектуальный генератор сообщений коммитов по стандарту Conventional Commits: анализ staged diff через локальную модель Qwen 2.5 Coder 7B с учетом контекста задачи

> **Статус:** ✅ DEV_VERIFIED (Road Map 3.0 / Phase 4 Gate Passed)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-09: Панель контроля версий Git GUI](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md), [SCR-06: База знаний и адаптивная память](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md), [SCR-05: Hardware Auto-Tuner](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md)  
> **Связанные фичи:** [FEAT-SCR09-018: Интеллектуальный генератор коммитов Conventional Commits](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-018-ai-commit-generator/README.md)  
> **Киллер-фичи:** 🛡️ Киллер-фича №3: Local Ghost Shield (Zero Leaks under NDA), 🧠 Киллер-фича №2: Active Adaptive Memory  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-027-ai-commit-generator.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Ручное составление информативных коммитов по стандарту Conventional Commits (`feat(auth): ...`, `fix(ui): ...`) приводит к когнитивной усталости разработчика (Commit Fatigue) и занимает от 2 до 5 минут на каждый коммит. Часто история превращается в хаос из неинформативных сообщений (*"wip"*, *"fixes"*, *"done"*). Облачные AI-плагины для генерации коммитов отправляют диффы закрытого исходного кода на внешние серверы, что категорически нарушает условия корпоративного NDA и безопасность.

### Формула Идеального Конечного Результата (ИКР / IFR)
По нажатию кнопки `[ ✨ AI Commit ]` (`Ctrl+Alt+C`) локальная модель Qwen 2.5 Coder 7B (Sidecar `llama-server` на GPU AMD Radeon RX 580 Vulkan) за $\le 1.3$ секунды анализирует staged diff, учитывает архитектурные правила именования из `learned_rules.json` ([SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md)), потоково стримит готовое валидное Conventional Commit сообщение (заголовок $\le 72$ символов + маркированное тело) в поле ввода со скоростью $\ge 30$ токенов/сек при 100% изоляции сетевого трафика (0 байт наружу).

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** В панели [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) застейджены файлы `src/auth/jwt.rs` и `src/auth/types.rs`.
- **When:** Пользователь нажимает шорткат `Ctrl+Alt+C` или кликает по кнопке `[ ✨ AI Commit ]`.
- **Then:** Система извлекает краткий staged diff, локальная модель генерирует текст:
  `feat(auth): implement jwt token verification and refresh handler`
  `- Add TokenPayload struct with claims validation`
  `- Integrate refresh cycle with 15-minute expiration`
  заголовок укладывается в 64 символа (счетчик горит зеленым), разработчик при необходимости правит текст и жмет `Ctrl+Enter` для фиксации коммита.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-GIT-002` | Интеллектуальный генератор коммитов Conventional Commits | Must | [FEAT-SCR09-018](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-018-ai-commit-generator/README.md) |
| `REQ-GIT-FLOW` | Пайплайн суммаризации Staged Diff и инференса Vulkan | Must | [detail-ai-commit-generation-pipeline.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-018-ai-commit-generator/detail-ai-commit-generation-pipeline.md) |
| `REQ-NFR-SPEED` | Время синтеза $\le 1.3$ с, генерация $\ge 30$ токенов/сек | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |
| `REQ-NFR-AIRGAP` | 100% Offline-First, только сокет `127.0.0.1` | Must | [security.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `git2` — извлечение текстового патча между `HEAD` и индексом (`git2::Repository::diff_tree_to_index`).
- `reqwest` (локальный loopback клиент) — отправка SSE-запроса на `http://127.0.0.1:8080/completion` к sidecar `llama-server`.
- `tokio` — асинхронный стриминг токенов через Tauri Event Channel `app.emit("ai_commit_token", chunk)`.
- `serde`, `serde_json` — структурирование промптов и Conventional Commit парсинг.

#### Структуры данных:
```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenerateCommitRequest {
    pub project_id: String,
    pub user_context_hint: Option<String>, // дополнительная подсказка от разработчика
    pub max_tokens: usize,                 // по умолчанию 120
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParsedConventionalCommit {
    pub commit_type: String, // "feat", "fix", "refactor", "docs", "test", "chore"
    pub scope: Option<String>,
    pub subject: String,
    pub body: Option<String>,
    pub raw_message: String,
    pub header_length: usize,
    pub is_header_valid_length: bool, // <= 72 chars
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffSummary {
    pub files_changed: usize,
    pub insertions: usize,
    pub deletions: usize,
    pub truncated_diff: String,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/ai_commit.rs`):
```rust
#[tauri::command]
pub async fn cmd_git_generate_commit_message(
    app: tauri::AppHandle,
    project_id: String,
    hint: Option<String>,
) -> Result<ParsedConventionalCommit, String>;

#[tauri::command]
pub async fn cmd_git_cancel_commit_generation(
    project_id: String,
) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_git_commit(
    project_id: String,
    message: String,
) -> Result<String, String>; // returns commit SHA
```

#### Системный промпт суммаризации диффа:
```text
Ты — Senior Software Engineer. Твоя задача: сформировать сообщение коммита строго по стандарту Conventional Commits на основе предоставленного staged diff.
Формат:
<type>(<scope>): <subject>

- <bullet point 1>
- <bullet point 2>

Правила:
1. Заголовок не более 72 символов, только нижний регистр, повелительное наклонение, без точки на конце.
2. Типы: feat, fix, refactor, docs, test, chore, perf.
3. Не придумывай лишнего, описывай только фактические изменения из diff.
4. Отвечай только текстом сообщения коммита.
```

---

### 3.2. Frontend Layer (React 19 & Zustand)

#### Компоненты UI:
- `CommitMessageInputArea` (`src/components/git/CommitMessageInputArea.tsx`): Текстовое поле ввода с разделителем заголовка и тела, кнопкой `[ ✨ AI Commit ]` и счетчиком символов (`48 / 72`).
- `AiCommitStreamingIndicator` (`src/components/git/AiCommitStreamingIndicator.tsx`): Анимированный бейдж стриминга с кнопкой `[ ✕ Прервать (Esc) ]`.
- `ConventionalCommitValidator` (`src/components/git/ConventionalCommitValidator.tsx`): Инспектор синтаксиса (подсветка `feat`, `scope`, предупреждение о превышении 72 символов).

#### Zustand Store (`src/stores/aiCommitStore.ts`):
```typescript
interface AiCommitState {
  commitMessage: string;
  isGenerating: boolean;
  charCount: number;
  validationError: string | null;

  setMessage: (msg: string) => void;
  generateMessage: (projectId: string, hint?: string) => Promise<void>;
  cancelGeneration: () => void;
  commitStaged: (projectId: string) => Promise<string>;
}
```

---

### 3.3. Data & Storage
- Черновик сообщения коммита сохраняется в `localStorage` сессии для предотвращения случайной потери при переключении экранов.
- Готовый коммит фиксируется через `git2::Repository::commit` в объектах репозитория Git.

---

### 3.4. Hardware & NFR Constraints
- **GPU Inference:** Модель Qwen 2.5 Coder 7B выполняется через Vulkan бэкенд `llama-server` на AMD Radeon RX 580 (8GB VRAM). Потребление памяти GPU $\approx 5.8$ ГБ.
- **Скорость генерации:** $\ge 30$ токенов в секунду. Полный цикл формирования коммита $\le 1.3$ с.
- **Ограничение диффа:** Если diff превышает 6 000 символов, он сжимается удалением контекстных пустых строк во избежание выхода за пределы промпта.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Поле ввода доступно для ручного набора, кнопка `[ ✨ AI Commit ]` активна | Набор текста, нажатие `Ctrl+Alt+C` |
| `loading` | Извлечение staged diff и подготовка промпта ($\le 50$ мс) | Ожидание |
| `partial/streaming` | Токены посимвольно впечатываются в текстовое поле в реальном времени | Нажатие `Esc` для отмены |
| `success/ready` | Генерация завершена, сообщение структурировано, счетчик зеленый | Ручная правка, нажатие `Ctrl+Enter` (коммит) |
| `empty` | Нет файлов в Staged (индекс пуст) | Подсказка: «Сначала проиндексируйте файлы [+]» |
| `validation_error` | Длина заголовка $>72$ символов | Желтый индикатор, подсказка сократить заголовок |
| `system_error` | Sidecar `llama-server` не запущен или недоступен | Сообщение об ошибке, переход в [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) |
| `disabled` | Блокировка кнопки во время фиксации коммита в Git | Ожидание завершения записи ревизии |
| `retry` | Повторная генерация с уточненным промптом | Кнопка «Перегенерировать» |
| `cancel` | Пользователь прервал генерацию клавишей `Esc` | Остановка стриминга с сохранением частичного текста |
| `recovery` | Восстановление черновика после перезапуска вкладки | Автоматическая подгрузка из кэша сессии |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/ai_commit_test.rs`:**
  - Тест валидации регулярного выражения Conventional Commits: `^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-zA-Z0-9_-]+\))?: .{1,72}$`.
  - Тест усечения слишком большого diff (сохранение первых 100 строк измененных сигнатур).
- **Vitest `src/stores/aiCommitStore.test.ts`:**
  - Тест посимвольного добавления токенов при получении события `ai_commit_token`.
  - Тест валидатора счетчика символов ($>72$ выставляет ошибку).

### 5.2. Интеграционные тесты
- Проверка реального вызова локального `llama-server` через loopback `127.0.0.1:8080`.
- Проверка фиксации коммита через `git2`: создание объекта коммита в репозитории с полученным текстом.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** По нажатию `Ctrl+Alt+C` генерация запускается и завершается за время $\le 1.3$ с при наличии staged изменений.
- [ ] **AC-2:** Текст ответа строго соответствует стандарту Conventional Commits (заголовок $\le 72$ символов).
- [ ] **AC-3:** Инференс выполняется со скоростью $\ge 30$ т/с на GPU RX 580 без сетевых запросов в интернет.
- [ ] **AC-4:** Нажатие `Esc` мгновенно прерывает генерацию.
- [ ] **AC-5:** Коммит успешно записывается в дерево репозитория по `Ctrl+Enter`.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test --package localghost-core --test ai_commit_test -- --nocapture
bun run test src/stores/aiCommitStore.test.ts
# Ожидаемый лог:
# test test_conventional_commit_regex ... ok
# test test_diff_truncation_safety ... ok
# [GPU BENCH] Qwen 2.5 Coder 7B Vulkan speed: 32.4 tokens/sec
```

---

## 6. Definition of Done (DoD)

- [ ] Реализованы Tauri-команды `cmd_git_generate_commit_message` и `cmd_git_commit`.
- [ ] Настроен локальный SSE-стриминг из `llama-server` (Vulkan).
- [ ] Разработан UI блок ввода сообщения коммита со счетчиком длины и Conventional Commits парсером.
- [ ] Протестирована работа при отсутствии интернета (100% Offline Air-Gapped).
- [ ] Все тесты пройдены, документация [FEAT-SCR09-018](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-018-ai-commit-generator/README.md) синхронизирована.
- [ ] Статус задачи переведен в `DONE`.
