# Спецификация базы данных: LocalGhost IDE (Database Schema)

> **Статус документа:** ✅ Утверждено (Архитектурный стандарт Gate C1 / ADR-DB-001 v1.4 — 10 / 10)  
> **Раздел:** `docs/Develop/Data Base/`  
> **Смежные документы:**  
> - 📜 [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) — Продуктовая концепция и 5 киллер-фич  
> - 📦 [Features README.md](file:///k:/New%20project%20IDE/docs/Features/README.md) — Матрица всех 71 фичи системы (FEAT-SCR01-001 .. FEAT-SCR13-026)  
> - 🖥️ [Screens README.md](file:///k:/New%20project%20IDE/docs/Screens/README.md) — Спецификации всех 13 экранов  
> - 📑 [IMPLEMENTATION_PLAN.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md) — Генеральный мастер-план (Фаза 1: Слой хранения)  
> - 📋 [Task README.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/README.md) — Задачи слоя данных ([TASK-004](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-004-consolidated-storage-sqlite.md), [TASK-016](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-016-atomic-snapshot-rollback-engine.md), [TASK-021](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-021-tree-sitter-ast-sqlite-vec.md))  
> - 🎯 [database-transaction](file:///k:/New%20project%20IDE/Skills/database-transaction-skill.md) — Специализированный навык проектирования и транзакций SQLite  
> - 🔄 [doc-updater](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md) — Обязательный навык синхронизации схем БД и DDL («Единая транзакция истины»)  
> - 🧭 [dev-doc-guide](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md) — Навык обязательного входного аудита схемы данных перед кодингом  
> - 🛠️ [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Технический стек и бюджет аппаратных ресурсов  
> - 🛡️ [AGENTS.md](file:///k:/New%20project%20IDE/AGENTS.md) — Конвейер субагентов разработки  
> - 📊 [GLOBAL_FEATURE_AUDIT_REPORT.md](file:///k:/New%20project%20IDE/docs/Develop/GLOBAL_FEATURE_AUDIT_REPORT.md) — Аналитический отчет: глобальный аудит фич и схем данных (Road Map 3.0)  

---

## 1. Overview (Общий обзор архитектуры данных)

Схема базы данных **LocalGhost IDE** спроектирована исходя из чистой бизнес-логики автономной оффлайн-среды разработки, требований регламента **Road Map 3.0** и нормативов проектирования корпоративных реляционных баз данных (`db-check`).

Схема включает **36 таблиц**, разделенных на **8 изолированных функциональных доменов**, поддерживающих как десктопный **100% Offline-First** режим (SQLite WAL via `rusqlite` + `sqlite-vec`), так и готовность к корпоративной облачной синхронизации (PostgreSQL + `pgvector`).

### Ключевые показатели схемы v1.4:
- **Всего сущностей:** 36 бизнес-таблиц + системная таблица `schema_migrations` в обеих базах с исчерпывающей типизацией и CHECK-констрейнтами.
- **Первичные ключи:** Строго `UUID` во всех таблицах (`gen_random_uuid()` в PostgreSQL / `TEXT PRIMARY KEY` в SQLite). Для векторного поиска `code_chunks` снабжен суррогатным `rowid_chunk INTEGER PRIMARY KEY AUTOINCREMENT` для совместимости с `sqlite-vec (vec0)`.
- **Аудит времени:** Поля `created_at` и `updated_at` присутствуют во всех 36 таблицах без исключений (100% покрытие).
- **Безопасность данных (Soft Delete):** Поле `deleted_at` добавлено во все сущности, удаление которых влечет потерю данных (`users`, `projects`, `checkpoints`, `checkpoint_files`, `chat_sessions`, `agent_messages`, `subagent_runs`, `learned_rules`, `indexed_files`, `code_chunks`, `chunk_embeddings`, `rule_conflicts`, `model_registry`, `installed_extensions`, `mcp_servers`, `mcp_tools`, `ai_skills`, `project_templates`, `kickstart_presets`, `debug_breakpoints`, `debug_launch_configs`, `debug_watch_expressions`, `usage_daily_aggregates`).
- **Мониторинг асинхронных операций:** Унифицированное поле `status` со значениями `'pending'`, `'processing'`, `'done'`, `'failed'`.
- **Финансовая и стоимостная точность:** В SQLite хранится строго в целочисленных микродолларах (`cost_micros INTEGER NOT NULL DEFAULT 0`, \$1.00 = 1 000 000), полностью исключая ошибки округления IEEE 754 float.
- **Отслеживание AI-моделей и сбоев:** Все таблицы сохранения генераций (`agent_messages`, `subagent_runs`, `ai_crash_diagnostics`, `usage_events`) содержат атрибуты `model_version`, `trace_id`, `tokens_input`, `tokens_output`, `processing_ms`.
- **Событийный аудит:** Учет лимитов, токенов и нагрузки вынесен в отдельную таблицу `usage_events`, исключая блокирующие счетчики строк.
- **Векторный поиск:** Векторы размерности 768 float32 (модель `nomic-embed-text-v1.5`) с каскадным триггером удаления `trg_code_chunks_vec_sync` в SQLite.
- **Win32 Collation:** Поле `projects.path` снабжено модификатором `COLLATE NOCASE` для исключения коллизий регистра путей Windows.

---

## 2. Модульная структура документации (Domain Index)

Документация структурирована по 8 детальным файлам доменных областей:

| Документ | Домен | Содержит таблицы | Назначение |
|:---|:---|:---|:---|
| 📜 **[01-identity-and-workspaces.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/01-identity-and-workspaces.md)** | Идентификация, настройки и проекты | `users`, `app_settings`, `custom_keybindings`, `project_templates`, `kickstart_presets`, `projects`, `workspace_settings`, `workspace_ui_sessions`, `git_project_configs` | Профили, глобальные настройки, шорткаты, шаблоны, недавние проекты [FEAT-001], сессии Monaco [FEAT-005], каскадные настройки [FEAT-011], Git Shield [FEAT-021]. |
| 📜 **[02-checkpoints-and-rollback.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/02-checkpoints-and-rollback.md)** | Чекпоинты и машина времени | `checkpoints`, `checkpoint_files`, `rollback_events` | ⏱️ Киллер-фича №4: Zstd-слепки файлов до правок [FEAT-005], таймлайн [FEAT-006], откат [FEAT-008], автоочистка [FEAT-010]. |
| 📜 **[03-ai-chat-and-subagents.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/03-ai-chat-and-subagents.md)** | AI-чат и конвейер субагентов | `chat_sessions`, `agent_messages`, `subagent_runs` | 👥 Киллер-фича №5: Тандем «Кодер + Ревьюер» [FEAT-008], инлайн Ctrl+K [FEAT-006], логи тестов Vitest. |
| 📜 **[04-memory-and-rag-knowledge.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/04-memory-and-rag-knowledge.md)** | Адаптивная память и RAG | `learned_rules`, `indexed_files`, `code_chunks`, `chunk_embeddings`, `rule_conflicts`, `episodic_memory_events` | 🧠 Киллер-фича №2: База правил [FEAT-011], AST Tree-Sitter [FEAT-012], sqlite-vec 768d, коллизии [FEAT-014], хроника [FEAT-015]. |
| 📜 **[05-models-hardware-and-downloads.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/05-models-hardware-and-downloads.md)** | Модели, железо и загрузки | `hardware_profiles`, `model_registry`, `model_lora_adapters`, `download_tasks`, `download_chunks`, `app_credentials`, `ssh_vps_profiles` | ⚡ Киллер-фича №1: Авто-тюнер Vulkan [FEAT-009], Hot-Swap [FEAT-013], Multi-LoRA [TASK-043], загрузчик [FEAT-025], DPAPI-ключи HF/Tavily и SSH VPS профили. |
| 📜 **[06-plugins-and-mcp-tools.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/06-plugins-and-mcp-tools.md)** | Плагины и MCP-инструменты | `installed_extensions`, `extension_audit_logs`, `ai_skills`, `mcp_servers`, `mcp_tools` | 🛡️ Киллер-фича №3: VSIX-менеджер [FEAT-022], Shield Audit [FEAT-023], AI-навыки и Stdio MCP [FEAT-025]. |
| 📜 **[07-usage-events-and-telemetry.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/07-usage-events-and-telemetry.md)** | События использования и аудит | `usage_events`, `usage_daily_aggregates` | Событийный учет токенов, стоимости, скорости (т/с), системных инцидентов и суточная агрегация окупаемости. |
| 📜 **[08-debugger-dap-and-diagnostics.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/08-debugger-dap-and-diagnostics.md)** | Отладчик DAP и диагностика сбоев | `debug_breakpoints`, `debug_launch_configs`, `debug_watch_expressions`, `ai_crash_diagnostics` | DAP-сессии [FEAT-017], брейкпоинты [FEAT-018], Watch-переменные [FEAT-019], анализатор сбоев Qwen 2.5 [FEAT-022]. |
| 📊 **[GLOBAL_FEATURE_AUDIT_REPORT.md](file:///k:/New%20project%20IDE/docs/Develop/GLOBAL_FEATURE_AUDIT_REPORT.md)** | Глобальный аудит фич и схем данных | Реестр архитектурных решений Road Map 3.0 | Экспертный скрининг 6 критериев, снятие тупика SQLite Cross-DB FK, план исправлений. |

---

## 3. Entity Relationship (Архитектура связей)

### 3.1. Двухуровневое физическое размещение (Актуализированный ADR-DB-002)

С целью устранения архитектурного тупика SQLite (где внешние ключи между разными файлами физически не поддерживаются СУБД) база данных разделена на два изолированных уровня:

1. **Глобальный уровень (`%APPDATA%\LocalGhost\app_state.db`):**
   - Содержит глобальные профили разработчика, настройки среды, клавиатурные привязки, шаблоны проектов, аппаратные профили, витрину GGUF-моделей, очередь чанков скачивания, установленные расширения VSIX, аудит Shield, серверы MCP и сквозной журнал `usage_events`.
   - Таблицы (17): `users`, `app_settings`, `custom_keybindings`, `project_templates`, `kickstart_presets`, `projects`, `hardware_profiles`, `model_registry`, `download_tasks`, `download_chunks`, `installed_extensions`, `extension_audit_logs`, `ai_skills`, `mcp_servers`, `mcp_tools`, `usage_events`, `usage_daily_aggregates`.

2. **Проектный уровень (`<project_root>\.localghost\project.db`):**
   - Все сущности проекта консолидированы в **один SQLite файл** внутри репозитория. Это обеспечивает 100% переносимость проекта и восстанавливает нативную поддержку транзакций ACID и каскадных внешних ключей `ON DELETE CASCADE / SET NULL` между чекпоинтами, субагентами, диалогами, отладчиком и векторной базой знаний.
   - Таблицы: `workspace_settings`, `workspace_ui_sessions`, `git_project_configs`, `checkpoints`, `checkpoint_files`, `rollback_events`, `chat_sessions`, `agent_messages`, `subagent_runs`, `learned_rules`, `indexed_files`, `code_chunks`, `chunk_embeddings`, `rule_conflicts`, `episodic_memory_events`, `debug_breakpoints`, `debug_launch_configs`, `debug_watch_expressions`, `ai_crash_diagnostics`.

3. **Связь между базами (Cross-Database Resolution):**
   - Межфайловые поля (`user_id`, `project_id`, `active_model_id`, `pre_install_checkpoint_id`, `learned_rules.skill_id`) являются логическими строковыми UUID-идентификаторами. В DDL SQLite на них осознанно не накладываются физические ограничения `REFERENCES`, что полностью предотвращает ошибки компиляции движка SQLite. Целостность транзакций и каскадные очистки между глобальной базой и файлом проекта контролируются слоем Tauri Rust Data Access Layer (DAL).

---

### 3.2. Архитектурная диаграмма Master ERD

```text
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                   ГЛОБАЛЬНАЯ БАЗА (%APPDATA%\LocalGhost\app_state.db)                  │
│                                                                                        │
│                                  ┌───────────────┐                                     │
│                                  │     users     │                                     │
│                                  └───────┬───────┘                                     │
│            ┌─────────────────────────────┼─────────────────────────────┐               │
│            │ 1:N                         │ 1:N                         │ 1:N           │
│            ▼                             ▼                             ▼               │
│  ┌──────────────────┐          ┌──────────────────┐          ┌──────────────────┐      │
│  │   app_settings   │          │hardware_profiles │          │   usage_events   │      │
│  └──────────────────┘          └──────────────────┘          └─────────┬────────┘      │
│            │ 1:N                         │                             │ 90d roll      │
│            ▼                             ▼ 1:N                         ▼               │
│  ┌──────────────────┐          ┌──────────────────┐          ┌──────────────────┐      │
│  │custom_keybindings│          │  model_registry  │          │usage_daily_aggr  │      │
│  └──────────────────┘          └─────────┬────────┘          └──────────────────┘      │
│            │ 1:N                         │ 1:N                         │               │
│            ▼                             ▼                             │               │
│  ┌──────────────────┐          ┌──────────────────┐                    │               │
│  │project_templates │          │  download_tasks  │                    │               │
│  └──────────────────┘          └─────────┬────────┘                    │               │
│            │ 1:N                         │ 1:N                         │               │
│            ▼                             ▼                             │               │
│  ┌──────────────────┐          ┌──────────────────┐                    │               │
│  │kickstart_presets │          │ download_chunks  │                    │               │
│  └──────────────────┘          └──────────────────┘                    │               │
│            │ 1:N                                                       │               │
│            ▼                                                           │               │
│  ┌──────────────────┐          ┌──────────────────┐                    │               │
│  │  installed_ext   │ ───────> │extension_audit_lg│                    │               │
│  └─────────┬────────┘ 1:N      └──────────────────┘                    │               │
│            │ 1:N                                                       │               │
│            ├─────────────────────────────┐                             │               │
│            ▼                             ▼                             │               │
│  ┌──────────────────┐          ┌──────────────────┐                    │               │
│  │   mcp_servers    │ ───────> │    ai_skills     │                    │               │
│  └─────────┬────────┘ 1:N      └──────────────────┘                    │               │
│            │ 1:N                                                       │               │
│            ▼                                                           │               │
│  ┌──────────────────┐                                                  │               │
│  │    mcp_tools     │                                                  │               │
│  └──────────────────┘                                                  │               │
│            │ (users 1:N)                                               │               │
│            ▼                                                           │               │
│  ┌──────────────────┐                                                  │               │
│  │     projects     │ ─────────────────────────────────────────────────┘               │
│  └─────────┬────────┘                                                                  │
└────────────┼───────────────────────────────────────────────────────────────────────────┘
             │ (Логический UUID: project_id)
             ▼
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                   ПРОЕКТНАЯ БАЗА (<project_root>\.localghost\project.db)               │
│                                                                                        │
│     ┌─────────────────────┬─────────────────────┬─────────────────────┐                │
│     │ workspace_settings  │workspace_ui_sessions│ git_project_configs │                │
│     └─────────────────────┴─────────────────────┴─────────────────────┘                │
│                                                                                        │
│     ┌───────────────────────────────────────────┐                                      │
│     │                checkpoints                │ ◄─────────────────────────┐          │
│     └──────┬─────────────────────────────┬──────┘                           │          │
│            │ 1:N                         │ 1:N                              │ 1:1      │
│            ▼                             ▼                                  │          │
│     ┌─────────────┐               ┌─────────────┐                           │          │
│     │checkpoint_fl│               │rollback_evts│                           │          │
│     └─────────────┘               └─────────────┘                           │          │
│                                                                             │          │
│     ┌─────────────┐       1:N     ┌─────────────┐       1:N   ┌─────────────┴──────┐   │
│     │chat_sessions│ ────────────> │agent_message│ ──────────> │   subagent_runs    │   │
│     └─────────────┘               └─────────────┘             └────────────────────┘   │
│                                                                                        │
│     ┌─────────────┐       1:N     ┌─────────────┐       1:1   ┌────────────────────┐   │
│     │indexed_files│ ────────────> │ code_chunks │ ──────────> │  chunk_embeddings  │   │
│     └─────────────┘               │(rowid_chunk)│             │ (sqlite-vec vec0)  │   │
│                                   └─────────────┘             └────────────────────┘   │
│                                                                                        │
│     ┌─────────────┐       1:N     ┌─────────────┐                                      │
│     │learned_rules│ ────────────> │episodic_evts│                                      │
│     └──────┬──────┘               └─────────────┘                                      │
│            │ 1:N (rule_a / rule_b)                                                     │
│            ▼                                                                           │
│     ┌─────────────┐                                                                    │
│     │rule_conflict│                                                                    │
│     └─────────────┘                                                                    │
│                                                                                        │
│     ┌─────────────────────┬─────────────────────┬─────────────────────┐                │
│     │  debug_breakpoints  │ debug_launch_configs│debug_watch_expressns│                │
│     └─────────────────────┴─────────────────────┴─────────────────────┘                │
│            │                                                                           │
│            ▼ 1:N                                                                       │
│     ┌─────────────────────┐                                                            │
│     │ai_crash_diagnostics │ ───────────────────────────────────────────────────────────┘
│     └─────────────────────┘ (мост к мгновенному откату)                                │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Сводный реестр сущностей (Entity Catalog — 36 таблиц)

| # | Таблица | Первичный ключ | Домен | Документ с деталями | Физическая база размещения | Назначение сущности |
|:---:|:---|:---:|:---|:---|:---|:---|
| 1 | `users` | UUID | Identity | [01-identity-and-workspaces.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/01-identity-and-workspaces.md) | `app_state.db` | Учетные записи и локальные профили разработчиков. |
| 2 | `app_settings` | UUID | Identity | [01-identity-and-workspaces.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/01-identity-and-workspaces.md) | `app_state.db` | Глобальные настройки IDE и флаг `wizard_completed` [FEAT-009]. |
| 3 | `custom_keybindings` | UUID | Identity | [01-identity-and-workspaces.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/01-identity-and-workspaces.md) | `app_state.db` | Пользовательские шорткаты и защита клавиш Киллер-фич [FEAT-014]. |
| 4 | `project_templates` | UUID | Identity | [01-identity-and-workspaces.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/01-identity-and-workspaces.md) | `app_state.db` | Каталог автономных оффлайн-шаблонов проектов [FEAT-023]. |
| 5 | `kickstart_presets` | UUID | Identity | [01-identity-and-workspaces.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/01-identity-and-workspaces.md) | `app_state.db` | Пресеты и библиотеки промптов AI Kickstart [FEAT-025]. |
| 6 | `projects` | UUID | Identity | [01-identity-and-workspaces.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/01-identity-and-workspaces.md) | `app_state.db` | Реестр проектов, пути на диске, недавние проекты [FEAT-001]. |
| 7 | `workspace_settings` | UUID | Identity | [01-identity-and-workspaces.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/01-identity-and-workspaces.md) | `project.db` | Каскадные настройки конкретного проекта [FEAT-011]. |
| 8 | `workspace_ui_sessions`| UUID | Identity | [01-identity-and-workspaces.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/01-identity-and-workspaces.md) | `project.db` | Сохранение открытых вкладок Monaco, позиции курсора и сплиттера [FEAT-005]. |
| 9 | `git_project_configs`| UUID | Identity | [01-identity-and-workspaces.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/01-identity-and-workspaces.md) | `project.db` | Настройки нескольких remotes, белый список хостов и Pre-Commit Shield [FEAT-021]. |
| 10 | `checkpoints` | UUID | Checkpoints | [02-checkpoints-and-rollback.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/02-checkpoints-and-rollback.md) | `project.db` | Снимки состояния с поддержкой DAG-ветвления [FEAT-005, FEAT-006]. |
| 11 | `checkpoint_files` | UUID | Checkpoints | [02-checkpoints-and-rollback.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/02-checkpoints-and-rollback.md) | `project.db` | Zstandard Level 3 сжатые слепки файлов до правок. |
| 12 | `rollback_events` | UUID | Checkpoints | [02-checkpoints-and-rollback.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/02-checkpoints-and-rollback.md) | `project.db` | Журнал транзакций мгновенного отката ($<80$ мс) [FEAT-008]. |
| 13 | `chat_sessions` | UUID | AI Chat | [03-ai-chat-and-subagents.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/03-ai-chat-and-subagents.md) | `project.db` | Диалоговые треды и сессии в боковой панели. |
| 14 | `agent_messages` | UUID | AI Chat | [03-ai-chat-and-subagents.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/03-ai-chat-and-subagents.md) | `project.db` | Сообщения, токены, задержки инференса, микродоллары и `trace_id`. |
| 15 | `subagent_runs` | UUID | AI Chat | [03-ai-chat-and-subagents.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/03-ai-chat-and-subagents.md) | `project.db` | Прогоны конвейера «Кодер + Ревьюер», тесты Vitest и diff-патчи [FEAT-008]. |
| 16 | `learned_rules` | UUID | Memory & RAG | [04-memory-and-rag-knowledge.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/04-memory-and-rag-knowledge.md) | `project.db` | Декларативные правила, ревизии и изоляция Git/локальных [FEAT-011]. |
| 17 | `indexed_files` | UUID | Memory & RAG | [04-memory-and-rag-knowledge.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/04-memory-and-rag-knowledge.md) | `project.db` | Реестр проиндексированных AST-парсером файлов [FEAT-012]. |
| 18 | `code_chunks` | UUID + INT PK | Memory & RAG | [04-memory-and-rag-knowledge.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/04-memory-and-rag-knowledge.md) | `project.db` | Чанки кода с суррогатным `rowid_chunk` для совместимости с `sqlite-vec`. |
| 19 | `chunk_embeddings` | UUID | Memory & RAG | [04-memory-and-rag-knowledge.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/04-memory-and-rag-knowledge.md) | `project.db` | Векторы 768d (nomic-embed) в виртуальной таблице `vec0`. |
| 20 | `rule_conflicts` | UUID | Memory & RAG | [04-memory-and-rag-knowledge.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/04-memory-and-rag-knowledge.md) | `project.db` | Семантические коллизии между правилами [FEAT-014]. |
| 21 | `episodic_memory_events`| UUID | Memory & RAG | [04-memory-and-rag-knowledge.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/04-memory-and-rag-knowledge.md) | `project.db` | Хроника жизненного цикла и полезности правил [FEAT-015]. |
| 22 | `hardware_profiles`| UUID | Models & Hardware | [05-models-hardware-and-downloads.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/05-models-hardware-and-downloads.md) | `app_state.db` | Профиль железа RX 580/Xeon и сохраненные флаги инференса [FEAT-009]. |
| 23 | `model_registry` | UUID | Models & Hardware | [05-models-hardware-and-downloads.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/05-models-hardware-and-downloads.md) | `app_state.db` | Каталог моделей GGUF, кванты, хеши SHA-256 [FEAT-013, FEAT-023]. |
| 24 | `download_tasks` | UUID | Models & Hardware | [05-models-hardware-and-downloads.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/05-models-hardware-and-downloads.md) | `app_state.db` | Задачи загрузки весов с Hugging Face [FEAT-025]. |
| 25 | `download_chunks` | UUID | Models & Hardware | [05-models-hardware-and-downloads.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/05-models-hardware-and-downloads.md) | `app_state.db` | Состояние 4 параллельных HTTP-Range чанков для докачки [FEAT-025]. |
| 26 | `installed_extensions` | UUID | Plugins & MCP | [06-plugins-and-mcp-tools.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/06-plugins-and-mcp-tools.md) | `app_state.db` | Реестр установленных VSIX-плагинов со статусами [FEAT-022]. |
| 27 | `extension_audit_logs` | UUID | Plugins & MCP | [06-plugins-and-mcp-tools.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/06-plugins-and-mcp-tools.md) | `app_state.db` | Журнал статического аудита сокетов Air-Gapped Shield [FEAT-023]. |
| 28 | `ai_skills` | UUID | Plugins & MCP | [06-plugins-and-mcp-tools.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/06-plugins-and-mcp-tools.md) | `app_state.db` | Реестр AI-навыков, триггеров и системных промптов [FEAT-025]. |
| 29 | `mcp_servers` | UUID | Plugins & MCP | [06-plugins-and-mcp-tools.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/06-plugins-and-mcp-tools.md) | `app_state.db` | Процессы MCP (строго stdio-транспорт в Win32 JobObject) [FEAT-025]. |
| 30 | `mcp_tools` | UUID | Plugins & MCP | [06-plugins-and-mcp-tools.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/06-plugins-and-mcp-tools.md) | `app_state.db` | Каталог функций инструментов MCP без блокирующих счетчиков. |
| 31 | `usage_events` | UUID | Usage & Audit | [07-usage-events-and-telemetry.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/07-usage-events-and-telemetry.md) | `app_state.db` | Потоковый аудит токенов, задержек, стоимости в микродолларах и `trace_id`. |
| 32 | `debug_breakpoints` | UUID | Debugger DAP | [08-debugger-dap-and-diagnostics.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/08-debugger-dap-and-diagnostics.md) | `project.db` | Точки останова Monaco Gutter (Conditional, Logpoint) [FEAT-018]. |
| 33 | `debug_launch_configs`| UUID | Debugger DAP | [08-debugger-dap-and-diagnostics.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/08-debugger-dap-and-diagnostics.md) | `project.db` | Профили отладки, аргументы запуска, env, `skipFiles` [FEAT-017]. |
| 34 | `debug_watch_expressions`| UUID| Debugger DAP | [08-debugger-dap-and-diagnostics.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/08-debugger-dap-and-diagnostics.md) | `project.db` | Пользовательские выражения наблюдения Watch [FEAT-019]. |
| 35 | `ai_crash_diagnostics`| UUID| Debugger DAP | [08-debugger-dap-and-diagnostics.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/08-debugger-dap-and-diagnostics.md) | `project.db` | Анализ необработанных исключений Qwen 2.5 и откат чекпоинта [FEAT-022]. |
| 36 | `usage_daily_aggregates`| UUID| Usage & Audit | [07-usage-events-and-telemetry.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/07-usage-events-and-telemetry.md) | `app_state.db` | Суточный архив финансовой экономии и агрегации токенов (защита от стирания при 90-дневной ротации). |

---

## 5. Таблица маппинга типов (PostgreSQL ↔ SQLite 3 WAL)

| Концептуальный тип | Тип в PostgreSQL | Тип в SQLite 3 (`rusqlite`) | Примечание по реализации |
|:---|:---|:---|:---|
| **Первичный ключ** | `uuid DEFAULT gen_random_uuid()` | `TEXT PRIMARY KEY` | Формат RFC 4122 v4 строка 36 символов. |
| **Целочисленный PK для векторов**| `bigserial` / `bigint` | `INTEGER PRIMARY KEY AUTOINCREMENT` | Поле `rowid_chunk` в `code_chunks` для связи с `vec0`. |
| **Метка времени** | `timestamptz DEFAULT now()` | `TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))` | ISO 8601 UTC строка с миллисекундами (канонический формат для совместимости с Serde/Chrono и JSON фронтенда; в служебных таблицах миграций допускается unixepoch). |
| **Бинарные данные** | `bytea` | `BLOB` | Сжатые Zstandard Level 3 блоки файлов в `checkpoint_files`. |
| **JSON структуры** | `jsonb` | `TEXT` | Сериализация Serde / Zod JSON, валидация при чтении. |
| **Векторы эмбеддингов** | `vector(768)` via `pgvector` | `float[768]` via `sqlite-vec (vec0)` | 768 измерений модели `nomic-embed-text-v1.5`. |
| **Стоимость и деньги** | `numeric(10, 6)` | `cost_micros INTEGER NOT NULL DEFAULT 0` | В SQLite хранится строго в целочисленных микродолларах ($\times 10^6$). |
| **Энтропия и проценты** | `numeric(4, 2)` / `numeric(5, 2)` | `REAL` | Для энтропии Шеннона (`entropy_threshold`) и `utility_score` в SQLite используется `REAL` (дробные числа без накопления ошибок биллинга). |
| **Флаги (Булевы)** | `boolean DEFAULT true` | `INTEGER DEFAULT 1 CHECK (x IN (0, 1))` | Строгий констрейнт целочисленного бита. |
| **Хеши SHA-256** | `text` | `TEXT CHECK (length(x) = 64)` | Строгая проверка длины 64 символа hex. |

---

## 6. Системная таблица миграций (Migration Engine)

Для безопасного обновления схемы баз данных при релизах новых версий IDE в ядре Tauri/Rust используется встроенный механизм миграций (`rusqlite_migration` / `refinery`). В обеих базах (`app_state.db` и `project.db`) инициализируется служебная таблица:

```sql
CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,           -- Монотонно возрастающий номер миграции (1, 2, 3...)
    name TEXT NOT NULL,                   -- Имя миграции ('01_initial_schema_v1_2')
    applied_on INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000), -- Время применения в мс Unix
    checksum TEXT NOT NULL                -- SHA-256 хеш содержимого SQL-файла для обнаружения повреждений
);
```

---

## 7. Migration Order (Топологический порядок миграций v1.2)

Миграции выполняются независимо для двух физических баз данных:

### База А: Глобальный уровень (`app_state.db`)
```text
Уровень 0 (Система и справочники):
  00_create_table_schema_migrations
  01_create_table_users
  02_create_table_model_registry
  03_create_table_project_templates

Уровень 1 (Зависимости пользователя):
  04_create_table_app_settings         (FK -> users)
  05_create_table_custom_keybindings   (FK -> users)
  06_create_table_kickstart_presets    (FK -> users)
  07_create_table_projects             (FK -> users)
  08_create_table_hardware_profiles    (FK -> users, model_registry)
  09_create_table_installed_extensions (FK -> users)
  10_create_table_download_tasks       (FK -> model_registry, users)

Уровень 2 (Логи и процессы):
  11_create_table_download_chunks      (FK -> download_tasks)
  12_create_table_extension_audit_logs (FK -> installed_extensions, users)
  13_create_table_mcp_servers          (FK -> installed_extensions, users)

Уровень 3 (Инструменты и аудит):
  14_create_table_mcp_tools            (FK -> mcp_servers, users)
  15_create_table_ai_skills            (FK -> installed_extensions, mcp_servers, users)
  16_create_table_usage_events         (FK -> users)
  17_create_table_usage_daily_aggregates (FK -> users, агрегация пожизненной экономии)
```

### База Б: Проектный уровень (`project.db`)
```text
Уровень 0 (Система, расширения и корни):
  00_create_table_schema_migrations
  01_create_extension_sqlite_vec
  02_create_table_workspace_settings
  03_create_table_workspace_ui_sessions
  04_create_table_git_project_configs
  05_create_table_checkpoints          (самореферентный FK -> checkpoints.parent_checkpoint_id)
  06_create_table_chat_sessions
  07_create_table_indexed_files
  08_create_table_learned_rules
  09_create_table_debug_launch_configs

Уровень 1 (Первый уровень связей):
  10_create_table_checkpoint_files     (FK -> checkpoints)
  11_create_table_rollback_events      (FK -> checkpoints)
  12_create_table_agent_messages       (FK -> chat_sessions)
  13_create_table_code_chunks          (FK -> indexed_files, с rowid_chunk PK)
  14_create_table_rule_conflicts       (FK -> learned_rules)
  15_create_table_episodic_memory_events(FK -> learned_rules, chat_sessions)
  16_create_table_debug_breakpoints
  17_create_table_debug_watch_expressions

Уровень 2 (Глубокие связи, триггеры и векторы):
  18_create_table_subagent_runs        (FK -> agent_messages, chat_sessions, checkpoints)
  19_create_table_chunk_embeddings     (FK -> code_chunks.rowid_chunk)
  20_create_virtual_table_vec_chunks   (sqlite-vec vec0)
  21_create_triggers_vector_integrity (триггеры синхронизации и защиты от Vector Dilution: trg_code_chunks_vec_sync, trg_code_chunks_soft_delete, trg_indexed_files_soft_delete)
  22_create_table_ai_crash_diagnostics (FK -> chat_sessions, checkpoints, learned_rules)
```

---

## 8. Утвержденные архитектурные решения пользователя (User Sign-Off / Gate C1 Decisions)

### ADR-DB-001: Инициализация PRAGMA и защита от блокировок
* **Статус:** ✅ Утверждено пользователем.
* **Норматив:**
  ```sql
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA auto_vacuum = INCREMENTAL;
  ```
* **Обоснование:** Таймаут `busy_timeout = 5000` (5 секунд) предотвращает ошибки `SQLITE_BUSY` при параллельной записи чекпоинтов во время фоновой векторной RAG-индексации. Инкрементальный вакуум позволяет возвращать свободные страницы файловой системе Windows без подвисания UI.

---

### ADR-DB-002: Двухуровневое размещение локальных баз на диске (Ревизия 1.1)
* **Статус:** ✅ Утверждено пользователем с консолидацией проектных файлов.
* **Архитектурный стандарт:**
  1. Глобальная база `%APPDATA%\LocalGhost\app_state.db` отвечает за межпроектный контекст, профили пользователей, витрину GGUF и аудит.
  2. Проектная база `<project_root>\.localghost\project.db` консолидирует все данные проекта в **единый файл SQLite**.
* **Обоснование ревизии 1.1:** Предотвращает отказ внешних ключей в SQLite, исключает рассинхронизацию между чекпоинтами и чатом при падениях ОС, гарантирует полную атомарность транзакций ACID и переносимость репозитория при копировании папки проекта.

---

### ADR-DB-003: Политика удержания и автоочистки чекпоинтов (100 снимков / 1024 МБ)
* **Статус:** ✅ Утверждено пользователем.
* **Норматив:**
  - Лимит количества: удерживаются **последние 100 чекпоинтов** на проект.
  - Лимит дискового объема: суммарный размер Zstd BLOB-данных в `checkpoint_files` строго $\le 1024$ МБ (`SUM(compressed_size_bytes) <= 1024 MB`).
  - **Исключение (Retention Shield):** Снимки с установленным флагом `is_pinned = 1` **никогда не удаляются** автоочисткой, независимо от возраста и размера базы.
  - **Снимки с историей отката (`rollback_events`):** Метаданные сохраняются для аудита, а бинарный контент зануляется (`UPDATE checkpoint_files SET content_blob = NULL`), предотвращая нарушение констрейнта `ON DELETE RESTRICT`.
  - **Квотная очистка:** Выполняет Hard Delete (`DELETE FROM checkpoints`) незакрепленных снимков с последующим `PRAGMA incremental_vacuum(100);` для возврата физического пространства на диске. (Soft delete через `deleted_at` зарезервирован исключительно для ручного удаления снимков пользователем через UI).

---

### ADR-DB-004: Избирательное сохранение консольных логов Vitest в `subagent_runs`
* **Статус:** ✅ Утверждено пользователем.
* **Норматив:**
  - При `verdict = 'REVIEW_FAILED'`: полный stdout/stderr лог (`test_output_log`) сохраняется в обязательном порядке для анализа субагентом «Кодер» в цикле автоисправления (до 2 итераций).
  - При `verdict = 'REVIEW_PASSED'`: поле `test_output_log` устанавливается в `NULL`. В базе сохраняются только агрегированные счетчики (`tests_total`, `tests_passed`, `tests_failed = 0`, `processing_ms`).
* **Обоснование:** Предотвращает неконтролируемое раздувание базы данных сотнями мегабайт повторяющихся успешных логов консоли при частых запусках тестов.

---

### ADR-DB-005: Финансовая точность и сохранение пожизненной статистики
* **Статус:** ✅ Утверждено пользователем.
* **Норматив:**
  - Полный отказ от дробных типов с плавающей точкой (`REAL/FLOAT` и поля `cost_usd`) во избежание ошибок округления IEEE 754. Все денежные эквиваленты сохраняются строго в микродолларах: `cost_micros INTEGER NOT NULL` ($1.00 = 1\,000\,000$ микродолларов).
  - Введена вспомогательная таблица `usage_daily_aggregates` (день, модель, суммарные prompt/completion токены, суммарная экономия `saved_micros`).
  - Перед удалением записей `usage_events` старше 90 дней статистика агрегируется, что обеспечивает сохранность пожизненного дашборда экономии ($0/mo навсегда).

---

### ADR-DB-006: Синхронизация виртуальной таблицы `vec0` при Soft Delete
* **Статус:** ✅ Утверждено пользователем.
* **Норматив:**
  Виртуальная таблица векторов `vec_chunks` (`sqlite-vec`) не поддерживает внешние ключи. Для синхронизации при мягком удалении чанков в `project.db` компилируется триггер:
  ```sql
  CREATE TRIGGER trg_code_chunks_soft_delete
  AFTER UPDATE OF deleted_at ON code_chunks
  WHEN NEW.deleted_at IS NOT NULL
  BEGIN
      DELETE FROM vec_chunks WHERE chunk_id = NEW.rowid_chunk;
  END;
  ```
* **Обоснование:** Исключает появление фантомных совпадений при векторном семантическом поиске (RAG) для удаленных или измененных фрагментов кода.

---

### ADR-DB-007: Стандартизация CHECK-констрейнтов системных операций
* **Статус:** ✅ Утверждено пользователем.
* **Норматив:**
  CHECK-констрейнты в `checkpoints.trigger_source` и аудите расширены для поддержки системных неинтерактивных событий:
  - `trigger_source IN ('ai_pair_pipeline', 'inline_ctrl_k', 'git_merge', 'vsix_install', 'manual_user', 'rollback_safety', 'template_deploy', 'ai_crash_recovery')`.

---

### ADR-DB-008: Норматив батчинга векторизации и паузы 10 мс (Anti-Lock SQLite WAL)
* **Статус:** ✅ Утверждено (Архитектурный стандарт RAG-пайплайна).
* **Норматив:**
  В фоновом воркере векторизации `llama-embedding-worker` нарезка и инсерт эмбеддингов выполняются порциями до $\le 16$ чанков в транзакции. Между батчами строго выдерживается нормативная пауза 10 мс (`tokio::time::sleep(Duration::from_millis(10))`), освобождающая блокировку записи и гарантированно предотвращающая ошибку `SQLITE_BUSY` при одновременных операциях со стороны редактора Monaco или агента.
* **Обоснование:** Защищает от деградации отзывчивости UI и таймаутов SQLite WAL при параллельной работе фонового Tree-Sitter / nomic-embed индексатора и основного потока IDE.
