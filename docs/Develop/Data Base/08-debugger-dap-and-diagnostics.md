# Спецификация базы данных: Визуальная отладка DAP и диагностика сбоев (Debugger & Diagnostics)

> **Раздел документации:** `docs/Develop/Data Base/08-debugger-dap-and-diagnostics.md`  
> **Статус:** ✅ Актуализировано по нормативу `db-check` (Версия схемы 1.4 / Gate C1 Approved)  
> **Смежные документы:**  
> - 📜 [README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Главная спецификация и общая архитектура БД  
> - 🛡️ [FEAT-SCR10-017: Движок управления сессиями DAP и изоляцией отладки](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-017-dap-session-airgapped-engine/README.md)  
> - 🛑 [FEAT-SCR10-018: Контроллер точек останова и пошагового выполнения](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-018-breakpoint-stepping-controller/README.md)  
> - 🔍 [FEAT-SCR10-019: Инспектор переменных Scope, инлайн-значений и Watch-выражений](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-019-scope-ghost-values-watch-inspector/README.md)  
> - 💥 [FEAT-SCR10-022: Интеллектуальный анализатор сбоев ИИ и мост отката](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-022-ai-crash-analyzer-rollback-bridge/README.md)  
> - 🖥️ [SCR-10: Панель визуальной отладки Debugger GUI](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md)  
> - 🖥️ [SCR-04: Панель истории чекпоинтов и отката](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md)  

---

## 1. Обзор домена

Домен **Debugger & Diagnostics** отвечает за сохранение состояния сессий визуальной отладки Debug Adapter Protocol (DAP), точек останова, выражений наблюдения и протоколов аварийной диагностики сбоев.  
Все сущности домена хранятся локально в проектной базе `<project_root>\.localghost\project.db`, гарантируя переносимость конфигурации отладки внутри репозитория:
1. Точки останова Monaco Gutter (`debug_breakpoints`) с поддержкой условий, hit counts и логпоинтов.
2. Профили отладки и запуска (`debug_launch_configs`), аналогичные `launch.json`.
3. Пользовательские выражения наблюдения (`debug_watch_expressions`).
4. Журнал перехвата необработанных исключений (`ai_crash_diagnostics`) со снимками стека вызовов, скоупа переменных и мостом к мгновенному откату чекпоинтов.

```text
Внутри проектной базы (<project_root>\.localghost\project.db):
┌─────────────────────────┐       1 : N       ┌─────────────────────────┐
│        projects         │ ────────────────> │    debug_breakpoints    │ (Monaco Breakpoints)
└───────────┬─────────────┘                   └─────────────────────────┘
            │
            │ 1 : N
            ├───────────────────────────────> ┌─────────────────────────┐
            │                                 │  debug_launch_configs   │ (Профили запуска)
            │ 1 : N                           └─────────────────────────┘
            ├───────────────────────────────> ┌─────────────────────────┐
            │                                 │ debug_watch_expressions │ (Watch-выражения)
            │ 1 : N                           └─────────────────────────┘
            ▼
┌─────────────────────────┐                   ┌─────────────────────────┐
│  ai_crash_diagnostics   │ ────────────────> │       checkpoints       │ (Мост к мгновенному
│ (экспресс-анализ краша) │                   │  (Safety Checkpoint)    │  откату машины времени)
└─────────────────────────┘                   └─────────────────────────┘
```

---

## 2. Таблицы домена

### `debug_breakpoints`
Реестр точек останова, установленных разработчиком в редакторе Monaco [FEAT-SCR10-018](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-018-breakpoint-stepping-controller/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ точки останова |
| `project_id` | `uuid` | NO | — | Идентификатор проекта |
| `user_id` | `uuid` | NO | — | Пользователь / владелец точки останова |
| `file_path` | `text` | NO | — | Относительный путь к файлу (`COLLATE NOCASE` в SQLite DDL для Windows NTFS) |
| `line_number` | `integer` | NO | — | Номер строки (1-based) |
| `column_number` | `integer` | YES | `NULL` | Номер колонки (опционально) |
| `is_enabled` | `boolean` | NO | `true` | Активна ли точка останова |
| `kind` | `text` | NO | `'standard'` | Тип (`CHECK (kind IN ('standard', 'conditional', 'logpoint', 'exception'))`) |
| `condition_expression`| `text` | YES | `NULL` | Условие срабатывания (`"totalCost > 1000"`) |
| `hit_condition` | `text` | YES | `NULL` | Условие количества попаданий (`"> 5"`) |
| `log_message` | `text` | YES | `NULL` | Сообщение логпоинта (`"Evaluating item: {item.id}"`) |
| `is_verified` | `boolean` | NO | `false` | Подтверждена ли точка ядром DAP-адаптера |
| `created_at` | `timestamptz` | NO | `now()` | Время установки |
| `updated_at` | `timestamptz` | NO | `now()` | Время изменения |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления |

**Индексы:**
- `idx_debug_bp_file_line` — `(project_id, file_path COLLATE NOCASE, line_number)` UNIQUE WHERE deleted_at IS NULL.
- `idx_debug_bp_project` — `(project_id, is_enabled)`.
- `idx_debug_bp_user` — `(user_id)`.

**Связи:**
- `project_id` → `projects.id` — логическая связь (в SQLite Cross-DB FK физически не поддерживаются движком; каскад контролируется DAL Tauri при закрытии/удалении проекта).
- `user_id` → `users.id` — логическая связь с пользователем (контролируется DAL Tauri).

---

### `debug_launch_configs`
Профили запуска и конфигурации сессий отладки DAP [FEAT-SCR10-017](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-017-dap-session-airgapped-engine/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ конфигурации отладки |
| `project_id` | `uuid` | NO | — | Идентификатор проекта |
| `user_id` | `uuid` | NO | — | Пользователь / владелец |
| `name` | `text` | NO | — | Человекочитаемое имя («Debug Vitest Unit Tests») |
| `adapter_type` | `text` | NO | `'node'` | Тип отладчика (`CHECK (adapter_type IN ('node', 'python', 'lldb', 'gdb'))`) |
| `request_type` | `text` | NO | `'launch'` | Тип запроса (`CHECK (request_type IN ('launch', 'attach'))`) |
| `program` | `text` | NO | — | Запускаемый файл или модуль (`'./node_modules/vitest/vitest.mjs'`, `COLLATE NOCASE`) |
| `runtime_executable`| `text` | YES | `NULL` | Кастомный путь к рантайму (`'node.exe'`, `'python.exe'`, `COLLATE NOCASE`) |
| `runtime_args_json`| `jsonb` | NO | `'[]'` | Аргументы рантайма |
| `args_json` | `jsonb` | NO | `'["run"]'` | Аргументы командной строки программы |
| `cwd` | `text` | NO | `'${workspaceFolder}'` | Рабочий каталог (`COLLATE NOCASE`) |
| `env_json` | `jsonb` | NO | `'{}'` | Локальные переменные окружения (чувствительные секреты шифруются через Windows DPAPI `CryptProtectData`) |
| `console_type` | `text` | NO | `'integratedTerminal'` | Консоль (`CHECK (console_type IN ('internalConsole', 'integratedTerminal', 'externalTerminal'))`) |
| `skip_files_json` | `jsonb` | NO | `'["<node_internals>/**", "**/node_modules/**"]'` | Маски пропуска чужого кода |
| `port` | `integer` | YES | `9229` | Локальный порт для режима attach (строго 127.0.0.1) |
| `is_default` | `boolean` | NO | `false` | Профиль запуска по умолчанию (`F5`) |
| `created_at` | `timestamptz` | NO | `now()` | Время создания |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления |

**Индексы:**
- `idx_debug_launch_project` — `(project_id, name)` UNIQUE WHERE deleted_at IS NULL.
- `idx_debug_launch_user` — `(user_id)`.

**Связи:**
- `project_id` → `projects.id` — логическая связь (Cross-DB FK; контролируется DAL Tauri).
- `user_id` → `users.id` — логическая связь (контролируется DAL Tauri).

---

### `debug_watch_expressions`
Пользовательские выражения наблюдения, пересчитываемые отладчиком при остановке [FEAT-SCR10-019](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-019-scope-ghost-values-watch-inspector/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ выражения |
| `project_id` | `uuid` | NO | — | Идентификатор проекта |
| `user_id` | `uuid` | NO | — | Пользователь |
| `expression` | `text` | NO | — | Выражение кода (`"recipe.ingredients.length"`, `"cost * 1.2"`) |
| `is_enabled` | `boolean` | NO | `true` | Включено ли вычисление выражения |
| `sort_order` | `integer` | NO | `0` | Порядок сортировки в панели SCR-10 |
| `last_evaluated_value`| `text` | YES | `NULL` | Последнее вычисленное строковое значение |
| `last_evaluated_type` | `text` | YES | `NULL` | Тип данных (`'number'`, `'object'`, `'string'`) |
| `has_error` | `boolean` | NO | `false` | Вызвало ли выражение ошибку выполнения |
| `error_message` | `text` | YES | `NULL` | Текст ошибки вычисления выражения |
| `created_at` | `timestamptz` | NO | `now()` | Время добавления |
| `updated_at` | `timestamptz` | NO | `now()` | Время последнего пересчета |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления |

**Индексы:**
- `idx_debug_watch_project` — `(project_id, sort_order)` WHERE deleted_at IS NULL.
- `idx_debug_watch_user` — `(user_id)`.

**Связи:**
- `project_id` → `projects.id` — логическая связь (Cross-DB FK; контролируется DAL Tauri).
- `user_id` → `users.id` — логическая связь (контролируется DAL Tauri).

---

### `ai_crash_diagnostics`
Журнал перехваченных исключений, экспресс-анализа сбоев нейросетью Qwen 2.5 и мост мгновенного отката [FEAT-SCR10-022](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-022-ai-crash-analyzer-rollback-bridge/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ записи сбоя |
| `project_id` | `uuid` | NO | — | Идентификатор проекта |
| `user_id` | `uuid` | NO | — | Пользователь |
| `session_id` | `uuid` | YES | `NULL` | Ссылка на активную сессию чата |
| `trace_id` | `text` | YES | `NULL` | Сквозной Correlation ID для связывания анализа краша с трейсом отката |
| `error_name` | `text` | NO | — | Название ошибки (`'TypeError'`, `'NullReferenceException'`) |
| `error_message` | `text` | NO | — | Полный текст сообщения ошибки |
| `file_path` | `text` | NO | — | Файл, в котором произошел сбой (`COLLATE NOCASE` в SQLite DDL) |
| `line_number` | `integer` | NO | — | Номер строки сбоя |
| `call_stack_json` | `jsonb` | NO | `'[]'` | Стек вызовов потока выполнения на момент падения |
| `scope_variables_json`| `jsonb`| NO | `'{}'` | Снимок переменных (персональные пути `C:\Users\...` и секреты маскируются на `[REDACTED]`) |
| `model_version` | `text` | YES | `NULL` | Идентификатор модели анализатора сбоев (`"qwen2.5-coder-7b-instruct-q4_k_m"`) |
| `tokens_input` | `integer` | NO | `0` | Входные токены контекста сбоя |
| `tokens_output` | `integer` | NO | `0` | Сгенерированные токены экспресс-анализа |
| `cost_micros` | `integer` | NO | `0` | Финансовый эквивалент вычислений анализа ($0 на локальном GPU) |
| `processing_ms` | `integer` | NO | `0` | Время работы анализатора сбоев (3.0–5.0 с по NFR / TTFT 1.5–3.0 с на AMD RX 580) |
| `ai_root_cause_analysis`| `text` | YES | `NULL` | Экспресс-анализ причины сбоя от Qwen 2.5 (3.0–5.0 с по NFR) |
| `suggested_patch_diff` | `text` | YES | `NULL` | Предложенный ИИ diff-патч исправления |
| `action_taken` | `text` | NO | `'pending'` | Действие (`CHECK (action_taken IN ('pending', 'patch_applied', 'rolled_back', 'rule_saved', 'ignored'))`) |
| `checkpoint_id` | `uuid` | YES | `NULL` | Ссылка на чекпоинт (если пользователь откатил состояние) |
| `learned_rule_id`| `uuid` | YES | `NULL` | Ссылка на сохраненное антипаттерн-правило в `@rules` |
| `created_at` | `timestamptz` | NO | `now()` | Время перехвата сбоя |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления записи |

**Индексы:**
- `idx_ai_crash_project` — `(project_id, created_at DESC)`.
- `idx_ai_crash_file` — `(project_id, file_path COLLATE NOCASE)`.
- `idx_ai_crash_session` — `(session_id)` для быстрого поиска сбоев в текущем диалоге.
- `idx_ai_crash_trace` — `(trace_id)` для сквозной трассировки.
- `idx_ai_crash_checkpoint` — `(checkpoint_id)`.
- `idx_ai_crash_rule` — `(learned_rule_id)`.
- `idx_ai_crash_user` — `(user_id)`.

**Связи:**
- `project_id` → `projects.id` — логическая связь (контролируется DAL).
- `user_id` → `users.id` — логическая связь с пользователем (контролируется DAL).
- `session_id` → `chat_sessions.id` (ON DELETE SET NULL)
- `checkpoint_id` → `checkpoints.id` (ON DELETE SET NULL)
- `learned_rule_id` → `learned_rules.id` (ON DELETE SET NULL)
