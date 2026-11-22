# Спецификация базы данных: AI-диалоги и конвейер субагентов (AI Chat & Subagents)

> **Раздел документации:** `docs/Develop/Data Base/03-ai-chat-and-subagents.md`  
> **Статус:** ✅ Актуализировано по нормативу `db-check` (Версия схемы 1.4 / Gate C1 Approved)  
> **Смежные документы:**  
> - 📜 [README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Главная спецификация и общая архитектура БД  
> - 👥 [FEAT-SCR02-008: Боковая панель AI-агента и парный конвейер](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/README.md)  
> - ⚡ [FEAT-SCR02-006: Инлайн-ассистент генерации кода Ctrl+K](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-006-inline-agent-overlay/README.md)  
> - 🪟 [FEAT-SCR02-007: Двухпанельный Split Diff Viewer](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-007-split-diff-viewer/README.md)  
> - 🖥️ [SCR-02: Главное рабочее пространство IDE](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md)  
> - 🛡️ [AGENTS.md](file:///k:/New%20project%20IDE/AGENTS.md) — Конвейер субагентов разработки  

---

## 1. Обзор домена

Домен **AI Chat & Subagents** реализует **Киллер-фичу №5** («Subagent Pair Pipeline»). Система хранит диалоговые сессии разработчика, сообщения ленты чата и инлайн-оверлея `Ctrl+K`, а также протоколы автономных итераций конвейера «Кодер → Ревьюер» с детальным учетом токенов, задержек инференса на GPU AMD RX 580 и результатов headless-тестов Vitest.

```text
Внутри проектной базы (<project_root>\.localghost\project.db):
┌─────────────────────┐       1 : N       ┌──────────────────────┐       1 : N       ┌──────────────────────┐
│    chat_sessions    │ ────────────────> │    agent_messages    │ ────────────────> │    subagent_runs     │
│                     │                   │                      │                   │ (итерации 1 и 2,     │
└─────────────────────┘                   └──────────────────────┘                   │  parent_run_id link) │
                                                                                     └──────────────────────┘
```

---

## 2. Таблицы домена

### `chat_sessions`
Сессии диалога и контекстные треды в боковой панели AI-ассистента [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ диалоговой сессии |
| `project_id` | `uuid` | NO | — | Идентификатор проекта |
| `user_id` | `uuid` | NO | — | Пользователь, ведущий диалог |
| `title` | `text` | NO | `'Новый диалог'` | Заголовок сессии (автоматически генерируется по первому промпту) |
| `mode` | `text` | NO | `'pair_pipeline'` | Режим (`CHECK (mode IN ('chat', 'coder', 'reviewer', 'pair_pipeline', 'inline_agent', 'crash_analyzer'))`) |
| `active_model_id` | `uuid` | YES | `NULL` | Ссылка на активную модель из `model_registry` |
| `pinned_message_id`| `uuid` | YES | `NULL` | Закрепленное сообщение контекста |
| `status` | `text` | NO | `'active'` | Статус (`CHECK (status IN ('active', 'archived', 'deleted'))`) |
| `created_at` | `timestamptz` | NO | `now()` | Время старта сессии |
| `updated_at` | `timestamptz` | NO | `now()` | Время последнего сообщения |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления сессии |

**Индексы:**
- `idx_chat_sessions_listing` — `(project_id, user_id, updated_at DESC)` WHERE deleted_at IS NULL для вывода списка истории тредов.
- `idx_chat_sessions_user` — `(user_id)` для контроля доступа и каскадных проверок.
- `idx_chat_sessions_mode` — `(mode)` для фильтрации сессий по типу ассистента.
- `idx_chat_sessions_active_model` — `(active_model_id)` для быстрого каскадного обновления при смене модели.
- `idx_chat_sessions_pinned_msg` — `(pinned_message_id)` для быстрого перехода к закрепленному сообщению контекста.

**Связи:**
- В PostgreSQL: `project_id` → `projects.id` (ON DELETE CASCADE), `user_id` → `users.id` (ON DELETE RESTRICT), `active_model_id` → `model_registry.id` (ON DELETE SET NULL).
- `pinned_message_id` → `agent_messages.id` (ON DELETE SET NULL) — при удалении сообщения закреп сбрасывается без потери сессии.
- В локальном SQLite: хранится в `<project_root>\.localghost\project.db`.

> **Норматив по счетчикам (п. 5 инструкции db-check):** Поле `total_tokens_consumed` удалено из таблицы во избежание блокировок строк (Hot Row Contention). Расход токенов рассчитывается динамически агрегацией `SUM(tokens_total)` по таблице `usage_events` и кэшируется в оперативной памяти UI Zustand store.

---

### `agent_messages`
Хранение всех сообщений чата, инлайн-запросов `Ctrl+K`, системных контекстных инъекций и метрик инференса.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ сообщения |
| `session_id` | `uuid` | NO | — | Ссылка на сессию диалога |
| `user_id` | `uuid` | NO | — | Автор сообщения / пользователь |
| `trace_id` | `text` | YES | `NULL` | Сквозной Correlation ID операции (промпт → патч → ревью) |
| `sender` | `text` | NO | — | Отправитель (`CHECK (sender IN ('user', 'coder', 'reviewer', 'system'))`) |
| `content` | `text` | NO | — | Текст сообщения в формате Markdown |
| `context_mentions_json`| `jsonb` | NO | `'[]'` | Список упомянутых тегов `[@file, @rules, @terminal]` |
| `quote_message_id` | `uuid` | YES | `NULL` | Режим Quote Mode: ID цитируемого сообщения (связь с `agent_messages.id` ON DELETE SET NULL) |
| `context_attachments_json` | `jsonb` | NO | `'[]'` | Массив структурированных прикреплений (`@folder`, `@file`, `code_snippet` с диапазоном строк Monaco) |
| `status` | `text` | NO | `'pending'` | Статус (`CHECK (status IN ('pending', 'processing', 'done', 'failed'))`) |
| `model_version` | `text` | YES | `NULL` | Идентификатор модели и версии промпта (`"qwen2.5-coder-7b-instruct-q4_k_m_prompt-v1.2"`) |
| `tokens_input` | `integer` | NO | `0` | Количество токенов в промпте (вход) |
| `tokens_output` | `integer` | NO | `0` | Количество сгенерированных токенов (выход) |
| `cost_micros` | `integer` | NO | `0` | Стоимость генерации в микродолларах (\$0 для локального GPU) |
| `processing_ms` | `integer` | NO | `0` | Время обработки ответа в миллисекундах |
| `created_at` | `timestamptz` | NO | `now()` | Время отправки/создания сообщения |
| `updated_at` | `timestamptz` | NO | `now()` | Время завершения стриминга |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления |

**Индексы:**
- `idx_agent_messages_feed` — `(session_id, created_at ASC)` WHERE deleted_at IS NULL.
- `idx_agent_messages_status` — `(status)` для обнаружения прерванных стримов.
- `idx_agent_messages_perf` — `(model_version, processing_ms)` для аналитики скорости токенизации.
- `idx_agent_messages_user_id` — `(user_id)` для каскадного контроля доступа.
- `idx_agent_messages_trace` — `(trace_id)` для сквозного аудита операции.

**Связи:**
- `session_id` → `chat_sessions.id` (ON DELETE CASCADE)
- `user_id` → `users.id` — логическая связь с пользователем (контролируется DAL)

---

### `subagent_runs`
Журнал выполнения итераций парного конвейера «Кодер + Ревьюер», результатов автоматического запуска тестов Vitest и верификации diff-патчей.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ прогона субагента |
| `message_id` | `uuid` | NO | — | Ссылка на инициирующее сообщение чата |
| `session_id` | `uuid` | NO | — | Ссылка на диалоговую сессию |
| `user_id` | `uuid` | NO | — | Пользователь / владелец задачи |
| `trace_id` | `text` | YES | `NULL` | Сквозной Correlation ID операции конвейера |
| `parent_run_id` | `uuid` | YES | `NULL` | Ссылка на предыдущую итерацию (связка 2-й итерации с 1-й) |
| `role` | `text` | NO | — | Роль (`CHECK (role IN ('coder', 'reviewer'))`) |
| `iteration_number` | `integer` | NO | `1` | Номер итерации в цикле исправления (`CHECK (iteration_number IN (1, 2))`) |
| `status` | `text` | NO | `'pending'` | Статус (`CHECK (status IN ('pending', 'processing', 'done', 'failed'))`) |
| `test_framework` | `text` | NO | `'vitest'` | Используемый тестовый фреймворк |
| `tests_total` | `integer` | NO | `0` | Общее количество обнаруженных тестов |
| `tests_passed` | `integer` | NO | `0` | Успешно пройденных тестов |
| `tests_failed` | `integer` | NO | `0` | Упавших тестов |
| `type_errors_count`| `integer` | NO | `0` | Ошибок статической типизации `tsc` |
| `lint_errors_count`| `integer` | NO | `0` | Нарушений архитектурных правил Biome |
| `test_output_log` | `text` | YES | `NULL` | Stdout/stderr лог консоли (сохраняется только при `REVIEW_FAILED`) |
| `review_feedback` | `text` | YES | `NULL` | Замечания Ревьюера, переданные Кодеру для исправления |
| `files_affected_json`| `jsonb`| NO | `'[]'` | Список путей затронутых файлов (`["src/core/calc.ts"]`) |
| `diff_patch` | `text` | YES | `NULL` | Унифицированный diff предложенных изменений кода |
| `verdict` | `text` | YES | `NULL` | Вердикт (`CHECK (verdict IN ('REVIEW_PASSED', 'REVIEW_FAILED', 'BLOCKED'))`) |
| `checkpoint_id` | `uuid` | YES | `NULL` | Ссылка на созданный атомарный снимок перед проверкой |
| `model_version` | `text` | NO | — | Версия модели и промпта (`"qwen2.5-coder-7b-instruct-q4_k_m_prompt-v1.0"`) |
| `tokens_input` | `integer` | NO | `0` | Входные токены этапа |
| `tokens_output` | `integer` | NO | `0` | Выходные токены этапа |
| `cost_micros` | `integer` | NO | `0` | Стоимость этапа в микродолларах (\$0 на локальном GPU) |
| `processing_ms` | `integer` | NO | `0` | Длительность выполнения этапа в миллисекундах |
| `created_at` | `timestamptz` | NO | `now()` | Время старта итерации |
| `updated_at` | `timestamptz` | NO | `now()` | Время завершения шага конвейера |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления |

**Индексы:**
- `idx_subagent_runs_message` — `(message_id, iteration_number)`.
- `idx_subagent_runs_session` — `(session_id)` для каскадного удаления тредов.
- `idx_subagent_runs_user` — `(user_id)` для RLS и аудита.
- `idx_subagent_runs_parent` — `(parent_run_id)`.
- `idx_subagent_runs_trace` — `(trace_id)`.
- `idx_subagent_runs_verdict` — `(verdict)` для контроля качества генераций.
- `idx_subagent_runs_checkpoint` — `(checkpoint_id)` для связи с машиной времени отката.

**Связи:**
- `message_id` → `agent_messages.id` (ON DELETE CASCADE)
- `session_id` → `chat_sessions.id` (ON DELETE CASCADE)
- `user_id` → `users.id` — логическая связь с пользователем (контролируется DAL)
- `parent_run_id` → `subagent_runs.id` (ON DELETE CASCADE)
- `checkpoint_id` → `checkpoints.id` (ON DELETE SET NULL)
