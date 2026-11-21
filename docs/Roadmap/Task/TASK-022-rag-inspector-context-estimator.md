# TASK-022: Интерактивный RAG-инспектор и калькулятор контекста: визуализация релевантности найденных чанков (Cosine Similarity), точный подсчет токенов Hugging Face BPE, детектор конфликтов правил

> **Статус:** 📋 SPECIFICATION_READY (Road Map 3.0 / Phase 3)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-06: База знаний и адаптивная память](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md)  
> **Связанные фичи:** [FEAT-SCR06-013: Интерактивный RAG-инспектор и калькулятор контекста](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-013-rag-inspector-context-estimator/README.md), [FEAT-SCR06-014: Интеллектуальный резолвер конфликтов правил](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-014-rule-conflict-resolver/README.md)  
> **Киллер-фичи:** 🧠 Киллер-фича №2: Active Adaptive Memory  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-022-rag-inspector-context-estimator.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
В большинстве современных AI IDE механизм RAG является закрытым «черным ящиком»: инженер не понимает, какие конкретно функции попали в контекст, почему модель галлюцинирует или почему ключевой модуль был отброшен. Более того, при накоплении правил возникают скрытые логические коллизии (например, старое правило требует хуки React, а новое — стор Zustand), из-за чего модель одновременно получает взаимоисключающие директивы и генерирует неработоспособный гибридный код. Также отсутствие точного расчета токенов приводит к неожиданному переполнению контекстного окна (16k токенов) и обрезанию истории диалога.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система предоставляет разработчику прозрачный интерактивный инспектор: введя запрос, пользователь за $\le 25$ мс видит точные совпавшие AST-чанки с косинусным сходством (Cosine Similarity), точный расход токенов по локальному BPE-токенизатору Qwen/HuggingFace с визуализацией бюджета контекста, а при сохранении правил фоновый детектор за $\le 30$ мс выявляет противоречия и предлагает 3 варианта устранения конфликта в 1 клик.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** В базе знаний проиндексирован проект, и пользователь вводит тестовый запрос в RAG-инспекторе или сохраняет новое правило `RUL-045`.
- **When:** Пользователь нажимает `Enter` в поисковой строке инспектора или нажимает «Сохранить правило».
- **Then:** Движок выполняет гибридный поиск (RRF: `sqlite-vec` + FTS5 BM25) за $\le 25$ мс, выводит карточки чанков с цветовой градацией сходства (`🟢 0.94`, `🟡 0.81`), инспектор токенов показывает `Занято: 1 420 / 16 384 токенов (8.6%)`, а при наличии пересечений по glob и антиномичности правил всплывает диалог «⚠️ AI Rule Conflict Resolver» с предложением деактивировать старое правило или сузить скоупы.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-MEM-003` | Интерактивный RAG-инспектор и калькулятор контекста | Must | [FEAT-SCR06-013](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-013-rag-inspector-context-estimator/README.md) |
| `REQ-MEM-004` | Интеллектуальный резолвер конфликтов правил | Must | [FEAT-SCR06-014](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-014-rule-conflict-resolver/README.md) |
| `REQ-MEM-RRF` | Алгоритм гибридного ранжирования Reciprocal Rank Fusion | Must | [detail-rag-inspector-ranking-bench.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-013-rag-inspector-context-estimator/detail-rag-inspector-ranking-bench.md) |
| `REQ-NFR-PERF-LAT` | Скорость гибридного поиска $\le 25$ мс, токенизация $\le 5$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `tokenizers` (Hugging Face) — быстрая оффлайн-токенизация BPE (`qwen2.5_coder.json`), точный подсчет токенов без сетевых запросов.
- `sqlite-vec` и `rusqlite` — выполнение векторных запросов по косинусному расстоянию и текстового поиска BM25 (`fts5`).
- `globset` — вычисление пересечения файловых областей (`scope_glob`) конфликтующих правил.
- `fastembed` / `nomic-embed-text` — локальная векторизация запроса на CPU (AVX2).

#### Структуры данных:
```rust
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RagChunkInspection {
    pub rowid_chunk: i64,
    pub chunk_id: Uuid,
    pub relative_path: String,
    pub start_line: i32,
    pub end_line: i32,
    pub node_type: String,
    pub identifier_name: Option<String>,
    pub chunk_text: String,
    pub vector_similarity: f32, // 0.0 .. 1.0
    pub fts_rank: f32,
    pub rrf_score: f32,
    pub token_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContextBudgetEstimate {
    pub system_rules_tokens: usize,
    pub retrieved_chunks_tokens: usize,
    pub max_context_limit: usize, // e.g. 16384
    pub total_prompt_tokens: usize,
    pub usage_percentage: f32,
    pub is_safe: bool, // true if < 80% of window
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuleConflictDetection {
    pub has_conflict: bool,
    pub existing_rule_id: Option<Uuid>,
    pub existing_rule_code: Option<String>,
    pub existing_rule_title: Option<String>,
    pub conflict_reason: Option<String>,
    pub glob_overlap: bool,
    pub semantic_similarity: f32,
    pub recommended_action: Option<ConflictResolutionStrategy>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ConflictResolutionStrategy {
    ReplaceOldWithNew,
    NarrowGlobs,
    DemoteOldToAdvisory,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/rag_inspector.rs`):
```rust
#[tauri::command]
pub async fn cmd_rag_inspect_query(
    project_id: String,
    query_text: String,
    top_k: usize,
    threshold: f32,
) -> Result<Vec<RagChunkInspection>, String>;

#[tauri::command]
pub async fn cmd_estimate_tokens(
    text: String,
) -> Result<usize, String>;

#[tauri::command]
pub async fn cmd_calculate_context_budget(
    project_id: String,
    selected_chunk_ids: Vec<i64>,
    active_rule_ids: Vec<String>,
) -> Result<ContextBudgetEstimate, String>;

#[tauri::command]
pub async fn cmd_detect_rule_conflicts(
    project_id: String,
    target_rule: LearnedRule,
) -> Result<RuleConflictDetection, String>;

#[tauri::command]
pub async fn cmd_apply_conflict_resolution(
    project_id: String,
    strategy: ConflictResolutionStrategy,
    new_rule: LearnedRule,
    existing_rule_id: String,
) -> Result<bool, String>;
```

#### Формула Reciprocal Rank Fusion (RRF):
$$\text{Score}_{\text{RRF}}(d) = \frac{0.7}{60 + \text{Rank}_{\text{vec}}(d)} + \frac{0.3}{60 + \text{Rank}_{\text{fts}}(d)}$$
где константа сглаживания равна 60, а веса распределены как 70% семантика и 30% точное лексическое совпадение идентификаторов.

---

### 3.2. Frontend Layer (React 19 & Zustand)

#### Компоненты UI:
- `RagInspectorView` (`src/components/memory/RagInspectorView.tsx`): Главный экран песочницы RAG: поисковая строка, слайдеры Threshold (0.50–0.95) и Top-K (1–10).
- `ChunkRelevanceCard` (`src/components/memory/ChunkRelevanceCard.tsx`): Карточка фрагмента кода с бейджем сходства, подсветкой синтаксиса Monaco и кнопкой «Отправить в чат».
- `ContextGaugeBar` (`src/components/memory/ContextGaugeBar.tsx`): Индикатор бюджета контекстного окна с градацией зеленый ($<50\%$), желтый ($50-80\%$) и красный ($>80\%$).
- `RuleConflictModal` (`src/components/memory/RuleConflictModal.tsx`): Диалоговое окно разрешения коллизий правил с тремя радиокнопками стратегий.

#### Zustand Store (`src/stores/ragInspectorStore.ts`):
```typescript
interface RagInspectorState {
  searchQuery: string;
  threshold: number;
  topK: number;
  isSearching: boolean;
  inspectedChunks: RagChunkInspection[];
  budget: ContextBudgetEstimate | null;
  activeConflict: RuleConflictDetection | null;

  setQuery: (q: string) => void;
  setThreshold: (t: number) => void;
  setTopK: (k: number) => void;
  executeSearch: (projectId: string) => Promise<void>;
  checkRuleConflict: (projectId: string, rule: Partial<LearnedRule>) => Promise<RuleConflictDetection>;
  resolveConflict: (projectId: string, strategy: ConflictResolutionStrategy, rule: Partial<LearnedRule>, oldId: string) => Promise<void>;
}
```

---

### 3.3. Data & Storage (Таблица `rule_conflicts` в `project.db`)

```sql
CREATE TABLE IF NOT EXISTS rule_conflicts (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    rule_a_id TEXT NOT NULL REFERENCES learned_rules(id) ON DELETE CASCADE,
    rule_b_id TEXT NOT NULL REFERENCES learned_rules(id) ON DELETE CASCADE,
    conflict_type TEXT NOT NULL CHECK (conflict_type IN ('semantic_contradiction', 'scope_overlap_priority', 'duplicate_rule')),
    similarity_score REAL NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('detected', 'resolved_replaced', 'resolved_narrowed', 'ignored')) DEFAULT 'detected',
    resolution_strategy TEXT,
    resolved_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_rule_conflicts_pair 
ON rule_conflicts (project_id, rule_a_id, rule_b_id);
```

---

### 3.4. Hardware & NFR Constraints
- **Задержка отклика:** Поиск RRF $\le 25$ мс. Токенизация BPE через Rust `tokenizers` $\le 5$ мс на 1 000 слов.
- **CPU:** Векторизация единичного поискового запроса на CPU Xeon E5 занимает $<40$ мс.
- **VRAM GPU RX 580:** 0 МБ (инспектор и токенизатор работают нативно на CPU).

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Поле поиска готово, параметры по умолчанию выставлены | Ввод поискового запроса, настройка слайдеров |
| `loading` | Вычисление эмбеддинга запроса и RRF-ранжирование ($\le 25$ мс) | Отображение пульсирующего скелетона карточек |
| `partial/streaming` | Подгрузка сниппетов длинных чанков из Monaco Editor | Скролл списка, просмотр первых результатов |
| `success/ready` | Список релевантных чанков отображен, шкала токенов заполнена | Кнопки «Копировать чанк», «Отправить в чат», разворот кода |
| `empty` | Ни один чанк не превысил порог сходства (threshold) | Сообщение с подсказкой «Снизьте порог сходства до 0.60» |
| `validation_error` | Запрос содержит недопустимые символы или пуст | Предупреждение валидации |
| `system_error` | Ошибка BPE-токенизатора или сбой базы данных SQLite | Кнопка «Повторить поиск» |
| `disabled` | Индекс базы знаний пуст или выключен | Переход во вкладку индексатора для запуска |
| `retry` | Автоматический повтор запроса при временной блокировке WAL | Автоматическое ожидание |
| `cancel` | Пользователь очистил поисковую строку | Возврат в начальное состояние `idle` |
| `recovery` | Сброс кеша токенизатора при повреждении словаря | Перезагрузка локального BPE файла |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/rag_rrf_test.rs`:**
  - Тест объединения рангов RRF (проверка корректности ранжирования при противоречивых данных вектора и FTS).
  - Тест BPE токенизатора: точное совпадение числа токенов для кодовых конструкций Rust/TypeScript.
  - Тест детектора конфликтов: правила с пересекающимся glob `src/**/*.ts` и противоположными инструкциями помечаются как `has_conflict: true`.
- **Vitest `src/stores/ragInspectorStore.test.ts`:**
  - Проверка изменения фильтров `threshold` и `topK`.
  - Проверка расчета индикатора `ContextGaugeBar` при превышении лимита 16k токенов.

### 5.2. Интеграционные тесты
- Проверка отправки найденного фрагмента по IPC в активную сессию чата [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md).
- Проверка применения стратегии `ReplaceOldWithNew`: старое правило получает `is_enabled: false`, новое становится активным.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** RAG-инспектор выполняет гибридный поиск по базе из 5 000 чанков за время $\le 25$ мс.
- [ ] **AC-2:** Калькулятор токенов BPE точно рассчитывает количество токенов без погрешностей (расхождение с моделью 0 токенов).
- [ ] **AC-3:** Индикатор контекста наглядно визуализирует долю системных правил и RAG-фрагментов с цветовой градацией.
- [ ] **AC-4:** Попытка создания конфликтующего правила вызывает окно резолвера за время $\le 30$ мс с тремя рабочими опциями.

### 5.4. Требования к Evidence Ledger
```bash
# Команды запуска тестов
cargo test --package localghost-core --test rag_rrf_test
cargo test --package localghost-core --test token_estimator_test
# Ожидаемый лог:
# test test_rrf_hybrid_ranking ... ok
# test test_qwen_bpe_token_count ... ok (matched 512 tokens exactly)
# test test_conflict_detector_overlap ... ok
```

---

## 6. Definition of Done (DoD)

- [ ] Реализованы Tauri-команды `cmd_rag_inspect_query`, `cmd_estimate_tokens`, `cmd_detect_rule_conflicts`.
- [ ] Подключен нативный локальный токенизатор Hugging Face BPE.
- [ ] Создана таблица `rule_conflicts` в `project.db` с индексами.
- [ ] Реализован React-компонент `RagInspectorView` со слайдерами и `RuleConflictModal`.
- [ ] Все тесты успешно пройдены, проверена работа 100% Offline-First.
- [ ] Документация синхронизирована с [FEAT-SCR06-013](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-013-rag-inspector-context-estimator/README.md) и [FEAT-SCR06-014](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-014-rule-conflict-resolver/README.md).
- [ ] Статус переведен в `DONE`.
