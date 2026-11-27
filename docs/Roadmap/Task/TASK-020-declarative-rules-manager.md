# TASK-020: Декларативный менеджер правил: парсинг .cursorrules, управление правилами проекта и глобальными правилами, переключатели активности, валидация синтаксиса

> **Статус:** ✅ DEV_VERIFIED / REVIEW_PASSED (Road Map 3.0 / Phase 3)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-06: База знаний и адаптивная память](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md)  
> **Связанные фичи:** [FEAT-SCR06-011: Декларативный менеджер правил и привычек](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-011-declarative-rules-manager/README.md)  
> **Киллер-фичи:** 🧠 Киллер-фича №2: Active Adaptive Memory  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/database-transaction-skill.md](file:///k:/New%20project%20IDE/Skills/database-transaction-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-020-declarative-rules-manager.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Разработчики регулярно сталкиваются с когнитивной «амнезией» AI-ассистентов: при очистке контекста или перезапуске сессии модель забывает архитектурные ограничения проекта, соглашения по стилю кода и запреты (например, использование `any` в TypeScript или невалидные импорты). Повторный ввод инструкций отнимает от 15 до 20 минут ежедневно. При этом форматы правил разрознены: популярный файл `.cursorrules` представляет собой неструктурированный текст, плохо поддающийся точечному управлению, а переключение отдельных директив требует ручного комментирования строк.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система сама читает существующие конфигурации правил (`.cursorrules`, `.localghost/learned_rules.json`, глобальные правила `app_state.db.global_rules`), валидирует их синтаксис, раскладывает по строгим категориям и приоритетам (`STRICT`, `PREFERRED`, `ADVISORY`), предоставляя удобный UI с мгновенным ($\le 15$ мс) тумблерным переключением активности и автоматической Few-Shot инъекцией в контекст LLM без расходования лишних токенов.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** В корне проекта находится файл `.cursorrules` со списком архитектурных требований или проект инициализируется впервые.
- **When:** Пользователь открывает экран [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) (вкладка «📜 Правила и привычки») или нажимает `Ctrl+Shift+M`.
- **Then:** LocalGhost IDE автоматически парсит `.cursorrules`, валидирует секции, импортирует их в SQLite таблицу `learned_rules` (`project.db`) с сохранением в `.localghost/learned_rules.json`, отображает список с бейджами приоритетов, тумблерами активности и позволяет отредактировать Few-Shot примеры («Как нельзя» vs «Как надо») с откликом UI $<15$ мс.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-MEM-001` | Декларативный менеджер правил и привычек | Must | [FEAT-SCR06-011](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-011-declarative-rules-manager/README.md) |
| `REQ-MEM-001-FLOW` | Потоки импорта `.cursorrules` и Few-Shot инъекции | Must | [detail-declarative-rules-flow.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-011-declarative-rules-manager/detail-declarative-rules-flow.md) |
| `REQ-MEM-SCHEMA` | Схема реляционных таблиц `learned_rules` и индексов | Must | [04-memory-and-rag-knowledge.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/04-memory-and-rag-knowledge.md) |
| `REQ-MEM-002-LINKING` | Реляционная связка правил с навыками (`skill_id`), слэш-командами (`command_id`) и целевыми субагентами (`target_subagent_role`) | Must | [06-plugins-and-mcp-tools.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/06-plugins-and-mcp-tools.md) |
| `REQ-NFR-LATENCY` | Латентность UI $\le 15$ мс, поиск $\le 5$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `serde`, `serde_json` — сериализация/десериализация схем правил.
- `regex` — разбор секций `.cursorrules` (markdown-заголовки, списки, теги).
- `rusqlite` — выполнение транзакционных операций в `project.db` и `app_state.db`.
- `globset` — компиляция и проверка применимости `scope_glob` (`src/**/*.ts`).
- `uuid` — генерация v4 идентификаторов.
- `sha2` — подсчет `content_hash` (SHA-256) для синхронизации и разрешения коллизий.

#### Rust-структуры:
```rust
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RuleCategory {
    Architecture,
    CodeStyle,
    AntipatternRollback,
    TestingNfr,
    SecurityOffline,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum RulePriority {
    Strict,
    Preferred,
    Advisory,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RuleSourceType {
    Manual,
    ImportedCursorrules,
    ImportedClaude,
    AutoLearnedRollback,
    PluginSkill,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LearnedRule {
    pub id: Uuid,
    pub project_id: Uuid,
    pub user_id: Uuid,
    pub rule_code: String,
    pub title: String,
    pub category: RuleCategory,
    pub priority: RulePriority,
    pub instruction: String,
    pub scope_glob: String,
    pub scope_keywords_json: Vec<String>,
    pub examples_bad: Option<String>,
    pub examples_good: Option<String>,
    pub is_enabled: bool,
    pub is_private: bool,
    pub source_type: RuleSourceType,
    pub skill_id: Option<Uuid>,
    pub revision: i32,
    pub content_hash: Option<String>,
    pub git_commit_sha: Option<String>,
    pub applied_count: i32,
    pub rollback_count: i32,
    pub utility_score: f64,
    pub is_stale: bool,
    pub last_applied_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParseCursorrulesResult {
    pub total_parsed: usize,
    pub imported_rules: Vec<LearnedRule>,
    pub syntax_warnings: Vec<String>,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/rules.rs`):
```rust
#[tauri::command]
pub async fn cmd_rules_list(
    project_id: String,
    category_filter: Option<String>,
    search_query: Option<String>,
) -> Result<Vec<LearnedRule>, String>;

#[tauri::command]
pub async fn cmd_rules_create(
    project_id: String,
    rule: LearnedRule,
) -> Result<LearnedRule, String>;

#[tauri::command]
pub async fn cmd_rules_update(
    project_id: String,
    rule: LearnedRule,
) -> Result<LearnedRule, String>;

#[tauri::command]
pub async fn cmd_rules_toggle(
    project_id: String,
    rule_id: String,
    is_enabled: bool,
) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_rules_delete(
    project_id: String,
    rule_id: String,
    soft_delete: bool,
) -> Result<bool, String>;

#[tauri::command]
pub async fn cmd_rules_parse_cursorrules(
    project_id: String,
    file_path: Option<String>,
) -> Result<ParseCursorrulesResult, String>;

#[tauri::command]
pub async fn cmd_rules_export_json(
    project_id: String,
) -> Result<String, String>;
```

#### Архитектура синхронизации JSON и SQLite (Zero Data Loss):
1. SQLite `project.db.learned_rules` выступает единственным источником истины (SSOT).
2. При любых мутациях (`create`, `update`, `toggle`, `delete`) транзакция фиксируется в SQLite WAL.
3. Сразу после коммита в Rust вызывается асинхронный атомарный дамп:
   `learned_rules.json.tmp` $\to$ `rename` в `.localghost/learned_rules.json`.
4. При наличии флага `is_private: true` правило сохраняется только в SQLite и не попадает в `.localghost/learned_rules.json`, защищая приватные соглашения.

---

### 3.2. Frontend Layer (React 19 & Zustand)

#### Компоненты UI:
- `RulesManagerContainer` (`src/components/memory/RulesManagerContainer.tsx`): Главный двухпанельный контейнер экрана [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md).
- `RulesSidebarList` (`src/components/memory/RulesSidebarList.tsx`): Список категорий и правил с бейджами приоритетов, тумблерами и строкой поиска `Ctrl+F`.
- `RuleEditorCard` (`src/components/memory/RuleEditorCard.tsx`): Форма детального редактирования: заголовок, категория, приоритет, glob-паттерн, Few-Shot редакторы Monaco для `examples_bad` и `examples_good`.
- `CursorrulesImportModal` (`src/components/memory/CursorrulesImportModal.tsx`): Модальное окно предпросмотра и маппинга правил из файла `.cursorrules`.

#### Zustand Store (`src/stores/rulesStore.ts`):
```typescript
interface RulesState {
  rules: LearnedRule[];
  selectedRuleId: string | null;
  searchFilter: string;
  categoryFilter: RuleCategory | 'all';
  isLoading: boolean;
  isSaving: boolean;
  error: string | null;
  
  fetchRules: (projectId: string) => Promise<void>;
  selectRule: (id: string | null) => void;
  toggleRule: (projectId: string, id: string, enabled: boolean) => Promise<void>;
  saveRule: (projectId: string, rule: Partial<LearnedRule>) => Promise<void>;
  deleteRule: (projectId: string, id: string) => Promise<void>;
  importCursorrules: (projectId: string, path?: string) => Promise<ParseCursorrulesResult>;
}
```

---

### 3.3. Data & Storage (SQLite DDL & Migrations)

Таблица размещается в `<project_root>\.localghost\project.db`:
```sql
CREATE TABLE IF NOT EXISTS learned_rules (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    rule_code TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('architecture', 'code-style', 'antipattern-rollback', 'testing-nfr', 'security-offline')),
    priority TEXT NOT NULL CHECK (priority IN ('STRICT', 'PREFERRED', 'ADVISORY')) DEFAULT 'PREFERRED',
    instruction TEXT NOT NULL,
    scope_glob TEXT NOT NULL DEFAULT '**/*',
    scope_keywords_json TEXT NOT NULL DEFAULT '[]',
    examples_bad TEXT,
    examples_good TEXT,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    is_private INTEGER NOT NULL DEFAULT 0,
    source_type TEXT NOT NULL CHECK (source_type IN ('manual', 'imported_cursorrules', 'imported_claude', 'auto_learned_rollback', 'plugin_skill')) DEFAULT 'manual',
    skill_id TEXT,
    revision INTEGER NOT NULL DEFAULT 1,
    content_hash TEXT CHECK (content_hash IS NULL OR length(content_hash) = 64),
    git_commit_sha TEXT,
    applied_count INTEGER NOT NULL DEFAULT 0,
    rollback_count INTEGER NOT NULL DEFAULT 0,
    utility_score REAL NOT NULL DEFAULT 100.00,
    is_stale INTEGER NOT NULL DEFAULT 0,
    last_applied_at TEXT,
    model_version TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_learned_rules_project 
ON learned_rules (project_id, is_enabled, priority) 
WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_learned_rules_code 
ON learned_rules (project_id, rule_code) 
WHERE deleted_at IS NULL;
```

---

### 3.4. Hardware & NFR Constraints
- **Память и CPU:** Парсинг `.cursorrules` и фильтрация до 500 правил происходят на CPU в пуле Tokio worker threads. Потребление RAM backend $<15$ МБ.
- **VRAM GPU:** 0 МБ (Vulkan / RX 580 не задействуются для строкового менеджмента правил).
- **Латентность:** Запрос списка правил $\le 4$ мс (SQLite WAL индекс), переключение тумблера $\le 10$ мс (оптимистичный апдейт в UI).

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Список правил загружен, выбрано текущее правило, форма заполнена | Переключение тумблеров, редактирование, смена категории |
| `loading` | Скелетон списка правил и формы редактора ($\le 20$ мс) | Отмена / ожидание загрузки |
| `partial/streaming` | Происходит потоковый парсинг большого файла `.cursorrules` | Отображение прогресс-бара и превью найденных правил |
| `success/ready` | Правило сохранено на диске / импортировано; показан тост | Продолжение редактирования, переход к другим вкладкам |
| `empty` | В проекте нет правил (новый проект) | Кнопки: «+ Создать правило», «Импорт из .cursorrules», «Сгенерировать по проекту» |
| `validation_error` | Некорректный синтаксис glob-паттерна или пустой заголовок | Подсветка поля красным бордюром, русскоязычная подсказка |
| `system_error` | Ошибка ввода-вывода (IO error / lock SQLite) | Баннер с ошибкой и кнопка «Повторить попытку» |
| `disabled` | Правило отключено пользователем | Серая плашка, статус «Исключено из системного промпта» |
| `retry` | Повторная синхронизация JSON после коллизии записи | Автоматический перезапуск с экспоненциальным backoff |
| `cancel` | Отмена редактирования правила до сохранения | Возврат к исходным данным без фиксации в SQLite |
| `recovery` | Автоматическое восстановление JSON из SQLite SSOT при повреждении файла | Информационное уведомление в статусной строке |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/rules_parser_test.rs`:**
  - Тест разбора сложного `.cursorrules` с заголовками H1-H3, bullet points и code-блоками.
  - Тест генерации уникальных кодов правил `RUL-001`, `RUL-002` без коллизий.
  - Тест вычисления SHA-256 хеша содержимого правила.
- **Vitest `src/stores/rulesStore.test.ts`:**
  - Проверка реактивного обновления состояния `rulesStore` при переключении `toggleRule`.
  - Валидация Zod-схемы правила на клиенте (запрет пустых строк в `instruction`).

### 5.2. Интеграционные тесты
- Проверка сквозного цикла: вызов `cmd_rules_create` $\to$ запись в SQLite `learned_rules` $\to$ появление файла `.localghost/learned_rules.json` с валидным JSON.
- Тест изоляции приватных правил (`is_private = 1` не экспортируется в публичный Git-файл).

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Импорт существующего файла `.cursorrules` объемом до 50 КБ завершается $\le 100$ мс с созданием структурированных записей.
- [x] **AC-2:** Переключение тумблера ВКЛ/ВЫКЛ отрабатывает в UI за время $\le 15$ мс и персистится в SQLite.
- [x] **AC-3:** Изменение правила обновляет счетчик `revision` и перезаписывает `.localghost/learned_rules.json` атомарно.
- [x] **AC-4:** При намеренном повреждении `.localghost/learned_rules.json` IDE восстанавливает файл из `project.db` без потери данных.

### 5.4. Требования к Evidence Ledger
```bash
# Команды верификации
cargo test --package localghost-core --test rules_manager_test
bun run test src/stores/rulesStore.test.ts
# Фактический результат:
# test test_rules_crud_and_status_toggle ... ok
# test test_export_learned_rules_json ... ok
# test test_parse_cursorrules_markdown ... ok (passed 3 tests)
# ✓ src/stores/rulesStore.test.ts (4 tests passed)
```

---

## 6. Definition of Done (DoD)

- [x] Все структуры данных Rust и команды Tauri реализованы и строго типизированы без `unwrap()` в production-коде.
- [x] Реализованы React-компоненты с крупными элементами управления ($\ge 48$ dp) и стилизацией Tailwind v4.
- [x] Схема базы данных SQLite развернута с индексами `idx_learned_rules_project` и `idx_learned_rules_code`.
- [x] Все тесты (Rust unit + Vitest) зеленые, 100% покрытие ключевых сценариев парсинга.
- [x] Документация в [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) и [FEAT-SCR06-011](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-011-declarative-rules-manager/README.md) синхронизирована.
- [x] Статус задачи переведен в `DONE` в Traceability Matrix.
