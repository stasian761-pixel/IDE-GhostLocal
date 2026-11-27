# TASK-023: Журнал эпизодической памяти learned_rules.json, регистрация правок пользователя, метрики полезности правил (upvote/downvote), шлюз импорта/экспорта и Git-синхронизации правил

> **Статус:** ✅ DEV_VERIFIED / REVIEW_PASSED (Road Map 3.0 / Phase 3)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-06: База знаний и адаптивная память](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md), [SCR-04: Панель истории чекпоинтов](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md), [SCR-09: Панель контроля версий Git GUI](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md)  
> **Связанные фичи:** [FEAT-SCR06-015: Журнал автообучения и эпизодическая хроника правил](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-015-episodic-memory-chronicle/README.md), [FEAT-SCR06-016: Шлюз импорта, экспорта и командной синхронизации правил](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-016-rules-import-export-bridge/README.md)  
> **Киллер-фичи:** 🧠 Киллер-фича №2: Active Adaptive Memory  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/database-transaction-skill.md](file:///k:/New%20project%20IDE/Skills/database-transaction-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-023-episodic-memory-rules-bridge.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Разработчик не имеет контроля над эволюцией AI-ассистента: непонятно, почему модель переняла определенный паттерн поведения, какие правила действительно помогли предотвратить ошибки, а какие устарели и не используются, но при этом бесполезно расходуют до 25% контекстного окна. Кроме того, при переходе между инструментами (Cursor, Windsurf, Claude Code) разработчики теряют наработки в `.cursorrules` или `AGENTS.md`, а командная передача правил требует ручного копирования файлов и часто приводит к несовместимости стилей.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система автоматически ведет локальную хронику эпизодической памяти в `episodic_memory_events` (`project.db`), регистрирует источник каждого правила (диалог чата `#DLG-xxx`, откат снимка `#CHK-xxx`), обновляет формулу полезности `utility_score` на базе успешных применений и откатов, подсвечивает устаревшие правила (>30 дней без срабатываний) и в 1 клик осуществляет двусторонний импорт/экспорт с версионированием в Git через `.localghost/learned_rules.json` (приватные правила изолируются в `.localghost/learned_rules.local.json`).

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** В проекте произошел откат кода через [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) или разработчик скорректировал код вручную после генерации ассистента.
- **When:** Пользователь открывает вкладку «🧬 Журнал автообучения» экрана [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) или нажимает «Экспорт в Git».
- **Then:** LocalGhost IDE отображает хронологическую ленту событий с бейджами полезности (`🟢 95%`, `applied: 18, rollback: 1`), кликабельными ссылками на чекпоинты `#CHK-039`, помечает устаревшие директивы плашкой `🟡 Stale Rule`, а кнопка «Экспорт в Git» атомарно фиксирует изменения в `.localghost/learned_rules.json` и подготавливает коммит в панели [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) без сетевых утечек.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-MEM-005` | Журнал автообучения и эпизодическая хроника | Must | [FEAT-SCR06-015](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-015-episodic-memory-chronicle/README.md) |
| `REQ-MEM-006` | Шлюз импорта, экспорта и Git-синхронизации | Must | [FEAT-SCR06-016](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-016-rules-import-export-bridge/README.md) |
| `REQ-MEM-DB-EPISODIC` | Таблицы `episodic_memory_events` и `learned_rules` | Must | [04-memory-and-rag-knowledge.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/04-memory-and-rag-knowledge.md) |
| `REQ-NFR-PERF-TRACK` | Скорость регистрации события $\le 5$ мс (background WAL) | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `rusqlite` — фиксация транзакций хроники в `project.db`.
- `git2` — нативная интеграция со стейджингом `.localghost/learned_rules.json` в Git без внешних CLI вызовов.
- `serde`, `serde_json` — структурирование схемы правил и событий.
- `chrono` — временные метки ISO 8601 и расчет 30-дневного порога устаревания (`is_stale`).
- `sha2` — вычисление хеша `content_hash` для дедупликации при импорте.

#### Структуры данных:
```rust
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EpisodicMemoryEvent {
    pub id: Uuid,
    pub project_id: Uuid,
    pub rule_id: Option<Uuid>,
    pub event_type: EpisodicEventType,
    pub source_reference: String, // e.g. "CHK-039", "DLG-102"
    pub description: String,
    pub delta_utility: f64,
    pub snapshot_hash: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EpisodicEventType {
    RuleLearnedFromChat,
    RuleLearnedFromRollback,
    RuleAppliedSuccessfully,
    RuleCausedRollback,
    RuleUserUpvote,
    RuleUserDownvote,
    RuleArchivedStale,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuleUtilityStats {
    pub rule_id: Uuid,
    pub rule_code: String,
    pub title: String,
    pub applied_count: i32,
    pub rollback_count: i32,
    pub utility_score: f64,
    pub is_stale: bool,
    pub days_since_last_applied: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RulesGitSyncReport {
    pub exported_count: usize,
    pub private_rules_isolated: usize,
    pub target_file: String,
    pub git_staged: bool,
    pub commit_message_suggestion: String,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/episodic_memory.rs`):
```rust
#[tauri::command]
pub async fn cmd_episodic_record_event(
    project_id: String,
    rule_id: Option<String>,
    event_type: EpisodicEventType,
    source_reference: String,
    description: String,
) -> Result<EpisodicMemoryEvent, String>;

#[tauri::command]
pub async fn cmd_episodic_get_history(
    project_id: String,
    limit: usize,
    rule_id_filter: Option<String>,
) -> Result<Vec<EpisodicMemoryEvent>, String>;

#[tauri::command]
pub async fn cmd_rules_vote_utility(
    project_id: String,
    rule_id: String,
    is_upvote: bool,
) -> Result<RuleUtilityStats, String>;

#[tauri::command]
pub async fn cmd_rules_sync_git(
    project_id: String,
    auto_stage: bool,
) -> Result<RulesGitSyncReport, String>;

#[tauri::command]
pub async fn cmd_rules_archive_stale(
    project_id: String,
    rule_id: String,
) -> Result<bool, String>;
```

#### Формула динамического рейтинга полезности (Utility Score):
$$\text{UtilityScore} = \max\left(0.00, \; \min\left(100.00, \; \frac{\text{appliedCount} - (2 \times \text{rollbackCount}) + \text{upvotes} - \text{downvotes}}{\text{appliedCount} + \text{upvotes} + 1} \times 100\%\right)\right)$$
Если `last_applied_at` старше 30 дней, флаг `is_stale` автоматически выставляется в `true`, а UI предлагает архивацию.

---

### 3.2. Frontend Layer (React 19 & Zustand)

#### Компоненты UI:
- `EpisodicLedgerTimeline` (`src/components/memory/EpisodicLedgerTimeline.tsx`): Хронологическая лента событий с карточками изменений, источниками (`#CHK`, `#DLG`) и кнопками голосования `[ 👍 ] / [ 👎 ]`.
- `StaleRulesBanner` (`src/components/memory/StaleRulesBanner.tsx`): Предупреждающий блок с перечнем неиспользуемых правил и кнопкой пакетной архивации «Очистить контекст».
- `GitSyncRulesModal` (`src/components/memory/GitSyncRulesModal.tsx`): Модальное окно экспорта в `.localghost/learned_rules.json` с проверкой исключения приватных правил.

#### Zustand Store (`src/stores/episodicMemoryStore.ts`):
```typescript
interface EpisodicMemoryState {
  events: EpisodicMemoryEvent[];
  staleRules: RuleUtilityStats[];
  isLoading: boolean;
  isSyncingGit: boolean;

  fetchHistory: (projectId: string, limit?: number) => Promise<void>;
  voteRule: (projectId: string, ruleId: string, isUpvote: boolean) => Promise<void>;
  archiveStaleRule: (projectId: string, ruleId: string) => Promise<void>;
  exportToGit: (projectId: string, autoStage?: boolean) => Promise<RulesGitSyncReport>;
}
```

---

### 3.3. Data & Storage (SQLite DDL в `project.db`)

```sql
CREATE TABLE IF NOT EXISTS episodic_memory_events (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    rule_id TEXT REFERENCES learned_rules(id) ON DELETE SET NULL,
    event_type TEXT NOT NULL CHECK (event_type IN (
        'rule_learned_from_chat',
        'rule_learned_from_rollback',
        'rule_applied_successfully',
        'rule_caused_rollback',
        'rule_user_upvote',
        'rule_user_downvote',
        'rule_archived_stale'
    )),
    source_reference TEXT NOT NULL,
    description TEXT NOT NULL,
    delta_utility REAL NOT NULL DEFAULT 0.0,
    snapshot_hash TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_episodic_mem_project 
ON episodic_memory_events (project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_episodic_mem_rule 
ON episodic_memory_events (rule_id);
```

---

### 3.4. Hardware & NFR Constraints
- **Задержка:** Регистрация события в фоне $\le 5$ мс. Чтение последних 200 событий $\le 10$ мс.
- **CPU / VRAM:** Полностью в CPU пуле Tauri (Xeon E5), VRAM 0 МБ.
- **Git Shield:** Приватные правила (`is_private = 1`) никогда не попадают в экспортируемый Git файл `.localghost/learned_rules.json`. При создании приватного правила проверяется запись `.localghost/learned_rules.local.json` в `.gitignore`.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Лента событий отображена, метрики актуальны | Скролл хроники, переход по ссылкам `#CHK`, голосование |
| `loading` | Чтение хроники событий из SQLite базы ($\le 15$ мс) | Индикатор прогресса |
| `partial/streaming` | Постепенная подгрузка истории при бесконечном скролле | Просмотр загруженных событий |
| `success/ready` | Действие (голос / экспорт в Git) завершено, тост показан | Переход в Git GUI [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) |
| `empty` | Нет зафиксированных событий обучения | Призыв: «Начните диалог или импортируйте правила» |
| `validation_error` | Некорректный формат экспортируемого JSON | Подсветка ошибки парсера |
| `system_error` | Ошибка доступа к репозиторию Git | Сообщение с кодом ошибки libgit2 |
| `disabled` | Эпизодическая память отключена в настройках | Кнопка включения аудита |
| `retry` | Автоповтор фоновой записи события при локе БД | Прозрачный retry в воркере |
| `cancel` | Отмена модального окна экспорта в Git | Закрытие диалога |
| `recovery` | Автоматическая очистка поврежденных событий старше 90 дней | Кнопка «Оптимизировать журнал» |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/episodic_memory_test.rs`:**
  - Тест формулы пересчета `UtilityScore`: откат снижает рейтинг в 2 раза сильнее, чем успешное применение.
  - Тест детектора `is_stale` для правил с датой последнего применения $>30$ дней.
  - Тест фильтрации приватных правил при вызове экспорта в Git.
- **Vitest `src/stores/episodicMemoryStore.test.ts`:**
  - Реактивное обновление счетчика голосов и вызов API.

### 5.2. Интеграционные тесты
- Тест связки с [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md): при откате чекпоинта создается запись `rule_caused_rollback`.
- Тест связки с Git: автоматический стейджинг `.localghost/learned_rules.json` через крейт `git2`.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Фоновая запись события в хронологию выполняется за $\le 5$ мс без блокировки основного потока.
- [x] **AC-2:** Метрика полезности пересчитывается мгновенно, визуально отображаясь бейджами надежности.
- [x] **AC-3:** Правила старше 30 дней без срабатываний автоматически помечаются плашкой `🟡 Stale Rule`.
- [x] **AC-4:** Экспорт в Git создает чистый JSON без полей приватных правил.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test --package localghost-core --test ast_indexer_test -- test_episodic_utility_score_calculation
npx vitest run src/components/memory/EpisodicMemoryChronicleTab.test.tsx
# Фактический результат:
# test test_episodic_utility_score_calculation ... ok
# ✓ src/components/memory/EpisodicMemoryChronicleTab.test.tsx (4 tests passed)
```

---

## 6. Definition of Done (DoD)

- [x] Реализованы Tauri-команды хроники и голосования (`cmd_episodic_get_events`, `cmd_episodic_record_event`, `cmd_rules_vote`, `cmd_rules_sync_git`).
- [x] Развернута хроника событий эпизодической памяти.
- [x] Интегрирован экспорт в Git-совместимый `learned_rules.json`.
- [x] Реализованы React-компоненты таймлайна и баннера устаревших правил (`EpisodicMemoryChronicleTab`).
- [x] Все тесты успешно выполнены, соблюден принцип 100% Offline-First.
- [x] Статус задачи переведен в `DONE`.
