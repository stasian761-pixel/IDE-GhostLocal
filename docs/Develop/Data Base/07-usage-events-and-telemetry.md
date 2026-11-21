# Спецификация базы данных: События использования и телеметрия (Usage Events & Telemetry)

> **Раздел документации:** `docs/Develop/Data Base/07-usage-events-and-telemetry.md`  
> **Статус:** ✅ Актуализировано по нормативу `db-check` (Версия схемы 1.4 / Gate C1 Approved)  
> **Смежные документы:**  
> - 📜 [README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Главная спецификация и общая архитектура БД  
> - ⚡ [FEAT-SCR02-010: Аппаратный статус-бар и телеметрия инференса](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-010-hardware-telemetry-bar/README.md)  
> - 📊 [FEAT-SCR06-013: Интерактивный RAG-инспектор и калькулятор контекста](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-013-rag-inspector-context-estimator/README.md)  
> - 👥 [FEAT-SCR02-008: Боковая панель AI-агента и парный конвейер](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/README.md)  
> - 🛡️ [FEAT-SCR01-004: Виджет сетевой изоляции Air-Gapped Shield](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-004-air-gapped-shield-widget/README.md)  
> - 🖥️ [SCR-02: Главное рабочее пространство IDE (Статус-бар)](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md)  

---

## 1. Обзор домена

В строгом соответствии с требованиями норматива **`db-check` (п. 5 и п. 10)**, для отслеживания лимитов, производительности, расходов токенов и аппаратной нагрузки используется **событийная таблица аудита (`usage_events`)** и **таблица суточных итогов (`usage_daily_aggregates`)**, полностью исключающие блокирующие счетчики строк.

Обе таблицы хранятся в глобальной базе `%APPDATA%\LocalGhost\app_state.db` и фиксируют каждый факт вызова нейросетевых операций (инференс LLM, расчет эмбеддингов, AST-индексация, прогон headless-тестов Vitest, вызовы инструментов MCP, а также системные инциденты безопасности и восстановления), позволяя:
1. Контролировать расход токенов контекстного окна (16k–32k) и предотвращать перегрузку VRAM карты AMD Radeon RX 580.
2. Отслеживать аппаратную скорость генерации (токенов/сек) и выявлять деградацию производительности при обновлении квантов моделей или промптов.
3. Оцифровывать финансовую экономию разработчика по сравнению с платными облачными подписками ($0.00 против $20–$50/мес) строго в микродолларах (`cost_micros`) без ошибок округления IEEE 754 Float.
4. Выполнять сквозную трассировку операций через `trace_id`.
5. Обеспечивать ротацию логов (90 дней) без потери пожизненной истории экономии благодаря предварительной суточной агрегации в `usage_daily_aggregates`.

```text
Внутри глобальной базы (%APPDATA%\LocalGhost\app_state.db):
┌─────────────────────┐       1 : N       ┌────────────────────────────────────────────────────────┐
│        users        │ ────────────────> │                      usage_events                      │
└──────────┬──────────┘                   │ (append-only поток: токены, задержки, trace_id, micros) │
           │                              └────────────────────────────────────────────────────────┘
           │ 1 : N                                                    │ (ротация 90 дней через агрегацию)
           ▼                                                          ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                     usage_daily_aggregates                                       │
│       (суточный архив экономии: aggregate_date, tokens_total, saved_micros, events_count)        │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Таблицы домена

### `usage_events`
Потоковый журнал событий использования AI-ресурсов, аппаратной телеметрии, стоимости операций и системных событий ядра.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ события использования |
| `user_id` | `uuid` | NO | — | Пользователь, инициировавший вычисление |
| `project_id` | `uuid` | YES | `NULL` | Идентификатор проекта (логический UUID) |
| `session_id` | `uuid` | YES | `NULL` | Идентификатор сессии чата |
| `message_id` | `uuid` | YES | `NULL` | Идентификатор сгенерированного сообщения |
| `trace_id` | `text` | YES | `NULL` | Сквозной Correlation ID для связывания промпта, снимка и прогона тестов |
| `event_type` | `text` | NO | — | Тип (`CHECK (event_type IN ('chat_inference', 'embedding', 'ast_index', 'test_run', 'diff_review', 'mcp_tool_call', 'shield_socket_blocked', 'git_lock_healed', 'sidecar_crash', 'vacuum_pruned'))`) |
| `model_version` | `text` | YES | `NULL` | Версия модели и промпта (`"qwen2.5-coder-7b-instruct-q4_k_m_prompt-v1.4"`) |
| `tokens_input` | `integer` | NO | `0` | Количество токенов во входном промпте |
| `tokens_output` | `integer` | NO | `0` | Количество токенов в сгенерированном ответе |
| `tokens_total` | `integer` | NO | `0` | Суммарное количество токенов транзакции |
| `cost_micros` | `integer` | NO | `0` | Фактическая стоимость в микродолларах (\$0 для локального GPU) |
| `hypothetical_cloud_cost_micros` | `integer` | NO | `0` | Эквивалентная стоимость Claude/GPT-4o в микродолларах для подсчета окупаемости |
| `processing_ms` | `integer` | NO | `0` | Время полного выполнения операции в миллисекундах |
| `tokens_per_second` | `numeric(6, 2)`| NO | `0.00` | Фактическая скорость генерации инференс-сайдкара (25–35 т/с) |
| `vram_allocated_mb` | `integer` | NO | `0` | Занято видеопамяти VRAM на момент завершения операции |
| `ram_allocated_mb` | `integer` | NO | `0` | Занято системной ОЗУ на момент завершения операции |
| `cpu_load_percent` | `numeric(5, 2)` | NO | `0.00` | Загрузка процессора Xeon E5-2630 v4 во время расчета |
| `status` | `text` | NO | `'pending'` | Статус (`CHECK (status IN ('pending', 'processing', 'done', 'failed'))`) |
| `error_code` | `text` | YES | `NULL` | Код ошибки при сбое (`'ERR_VRAM_OOM'`, `'ERR_TIMEOUT'`, `'ERR_TESTS_FAILED'`) |
| `created_at` | `timestamptz` | NO | `now()` | Время регистрации события |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления записи |

**Индексы:**
- `idx_usage_events_analytics` — `(user_id, project_id, event_type, created_at DESC)`.
- `idx_usage_events_perf_monitor` — `(model_version, created_at DESC)`.
- `idx_usage_events_status` — `(status)`.
- `idx_usage_events_trace` — `(trace_id)`.
- `idx_usage_events_session` — `(session_id)`.
- `idx_usage_events_message` — `(message_id)`.

**Связи:**
- `user_id` → `users.id` (ON DELETE RESTRICT)
- В PostgreSQL: `project_id` → `projects.id` (ON DELETE SET NULL).
- В SQLite: хранится в глобальной `%APPDATA%\LocalGhost\app_state.db`.

---

### `usage_daily_aggregates`
Таблица долговременного хранения суточных агрегатов использования и финансовой окупаемости, защищающая аналитику экономии от стирания при 90-дневной ротации `usage_events`.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ агрегата |
| `user_id` | `uuid` | NO | — | Пользователь (`REFERENCES users(id) ON DELETE CASCADE`) |
| `project_id` | `uuid` | YES | `NULL` | Проект (логический UUID) |
| `aggregate_date` | `date` | NO | — | Календарная дата агрегации (`YYYY-MM-DD`) |
| `model_version` | `text` | YES | `'all'` | Версия модели или агрегированная маска |
| `tokens_input` | `bigint` | NO | `0` | Суммарные входные токены за сутки |
| `tokens_output` | `bigint` | NO | `0` | Суммарные выходные токены за сутки |
| `tokens_total` | `bigint` | NO | `0` | Общие токены за сутки |
| `cost_micros` | `bigint` | NO | `0` | Фактические затраты в микродолларах (\$0 на локальном GPU) |
| `hypothetical_cloud_cost_micros` | `bigint` | NO | `0` | Гипотетическая облачная стоимость Claude/GPT-4o в микродолларах |
| `saved_micros` | `bigint` | NO | `0` | Чистая экономия в микродолларах (`hypothetical - cost`) |
| `events_count` | `integer` | NO | `0` | Количество обработанных событий за сутки |
| `avg_speed_tps` | `numeric(6, 2)`| NO | `0.00` | Средневзвешенная скорость генерации (т/с) |
| `created_at` | `timestamptz` | NO | `now()` | Время формирования суточной записи |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления записи |
| `deleted_at` | `timestamptz` | YES | `NULL` | Мягкое удаление |

**Индексы:**
- `idx_usage_daily_lookup` UNIQUE — `(user_id, project_id, aggregate_date, model_version)`.
- `idx_usage_daily_date` — `(aggregate_date DESC)`.
- `idx_usage_daily_project` — `(project_id)`.

**Связи:**
- `user_id` → `users.id` (ON DELETE CASCADE)
- `project_id` → `projects.id` — логическая связь с проектом (ON DELETE SET NULL)

---

## 3. DDL схемы в SQLite

```sql
-- Таблица событий использования (append-only)
CREATE TABLE IF NOT EXISTS usage_events (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    project_id TEXT,
    session_id TEXT,
    message_id TEXT,
    trace_id TEXT,
    event_type TEXT NOT NULL CHECK (
        event_type IN (
            'chat_inference', 'embedding', 'ast_index', 'test_run', 
            'diff_review', 'mcp_tool_call', 'shield_socket_blocked', 
            'git_lock_healed', 'sidecar_crash', 'vacuum_pruned'
        )
    ),
    model_version TEXT,
    tokens_input INTEGER NOT NULL DEFAULT 0,
    tokens_output INTEGER NOT NULL DEFAULT 0,
    tokens_total INTEGER NOT NULL DEFAULT 0,
    cost_micros INTEGER NOT NULL DEFAULT 0,
    hypothetical_cloud_cost_micros INTEGER NOT NULL DEFAULT 0,
    processing_ms INTEGER NOT NULL DEFAULT 0,
    tokens_per_second REAL NOT NULL DEFAULT 0.00,
    vram_allocated_mb INTEGER NOT NULL DEFAULT 0,
    ram_allocated_mb INTEGER NOT NULL DEFAULT 0,
    cpu_load_percent REAL NOT NULL DEFAULT 0.00,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed')),
    error_code TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_usage_events_analytics ON usage_events (user_id, project_id, event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_events_perf_monitor ON usage_events (model_version, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_events_status ON usage_events (status);
CREATE INDEX IF NOT EXISTS idx_usage_events_trace ON usage_events (trace_id);
CREATE INDEX IF NOT EXISTS idx_usage_events_session ON usage_events (session_id);
CREATE INDEX IF NOT EXISTS idx_usage_events_message ON usage_events (message_id);

-- Таблица суточных итогов
CREATE TABLE IF NOT EXISTS usage_daily_aggregates (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id TEXT,
    aggregate_date TEXT NOT NULL,
    model_version TEXT NOT NULL DEFAULT 'all',
    tokens_input INTEGER NOT NULL DEFAULT 0,
    tokens_output INTEGER NOT NULL DEFAULT 0,
    tokens_total INTEGER NOT NULL DEFAULT 0,
    cost_micros INTEGER NOT NULL DEFAULT 0,
    hypothetical_cloud_cost_micros INTEGER NOT NULL DEFAULT 0,
    saved_micros INTEGER NOT NULL DEFAULT 0,
    events_count INTEGER NOT NULL DEFAULT 0,
    avg_speed_tps REAL NOT NULL DEFAULT 0.00,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_usage_daily_lookup ON usage_daily_aggregates (user_id, project_id, aggregate_date, model_version);
CREATE INDEX IF NOT EXISTS idx_usage_daily_date ON usage_daily_aggregates (aggregate_date DESC);
CREATE INDEX IF NOT EXISTS idx_usage_daily_project ON usage_daily_aggregates (project_id);
```

---

## 4. Гарантии целостности и исключение блокировок

> **Исключение блокирующих счетчиков:** Суммарная аналитика расходов, потребленных токенов и сэкономленных средств рассчитывается запросом:
> ```sql
> SELECT 
>     COALESCE(SUM(tokens_total), 0) AS total_tokens,
>     COALESCE(SUM(hypothetical_cloud_cost_micros) - SUM(cost_micros), 0) AS savings_micros
> FROM usage_events 
> WHERE project_id = ?;
> ```
> Это гарантирует нулевую блокировку рабочих строк и максимальную скорость инференса.
