# Спецификация базы данных: Плагины, расширения и MCP-инструменты (Plugins & MCP)

> **Раздел документации:** `docs/Develop/Data Base/06-plugins-and-mcp-tools.md`  
> **Статус:** ✅ Актуализировано по нормативу `db-check` (Версия схемы 1.4 / Gate C1 Approved)  
> **Смежные документы:**  
> - 📜 [README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Главная спецификация и общая архитектура БД  
> - 🧩 [FEAT-SCR12-022: Двухпанельный навигатор расширений и реестр плагинов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-022-dual-panel-extension-navigator/README.md)  
> - 📦 [FEAT-SCR12-023: Оффлайн-установщик VSIX и аудит песочницы Shield](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-023-offline-vsix-installer-shield-audit/README.md)  
> - ⏱️ [FEAT-SCR12-024: Предохранительный снимок и откат плагинов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-024-extension-checkpoint-sentinel-rollback/README.md)  
> - 🔌 [FEAT-SCR12-025: Реестр AI-навыков и локальных MCP-сайдкаров](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-025-ai-skills-mcp-manager/README.md)  
> - 🛡️ [FEAT-SCR12-026: Супервизор процессов LSP/DAP](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-026-lsp-dap-process-supervisor/README.md)  
> - 🖥️ [SCR-12: Plugin Manager](file:///k:/New%20project%20IDE/docs/Screens/SCR-12-plugin-manager.md)  

---

## 1. Обзор домена

Домен **Plugins & MCP** обеспечивает расширяемость LocalGhost IDE в строгом соответствии с принципом **100% Offline-First**:
1. Локальная распаковка расширений VSIX и проверка манифестов на отсутствие скрытых сетевых сокетов (`extension_audit_logs`).
2. Управление жизненным циклом локальных MCP-серверов (Model Context Protocol) через петлевой Stdio-транспорт (`stdin`/`stdout`) в изолированных Win32 `JobObject`.
3. Реестр AI-навыков (`ai_skills`) с системными промптами и шорт-триггерами для субагентов.
4. Каталог инструментов (`mcp_tools`), доступных языковой модели без блокирующих счетчиков.

```text
Внутри глобальной базы (%APPDATA%\LocalGhost\app_state.db):
┌─────────────────────────┐       1 : N       ┌─────────────────────────┐
│  installed_extensions   │ ────────────────> │  extension_audit_logs   │ (Shield Audit)
└───────────┬─────────────┘                   └─────────────────────────┘
            │
            │ 1 : N
            ├───────────────────────────────> ┌─────────────────────────┐
            │                                 │        ai_skills        │ (AI-навыки и триггеры)
            │ 1 : N                           └─────────────────────────┘
            ▼
┌─────────────────────────┐       1 : N       ┌─────────────────────────┐
│       mcp_servers       │ ────────────────> │        mcp_tools        │
│ (транспорт: stdio ONLY) │                   │  (инструменты для LLM)  │
└─────────────────────────┘                   └─────────────────────────┘
```

---

## 2. Таблицы домена

### `installed_extensions`
Реестр локально установленных расширений VSIX, языковых серверов и пакетов AI-навыков.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ плагина |
| `user_id` | `uuid` | NO | — | Пользователь / профиль IDE |
| `extension_identifier`| `text` | NO | — | Уникальный строковый ID (`'localghost.rust-analyzer'`) |
| `name` | `text` | NO | — | Системное имя расширения |
| `display_name` | `text` | NO | — | Отображаемое название в интерфейсе SCR-12 |
| `version` | `text` | NO | `'1.0.0'` | Версия семантического версионирования (SemVer) |
| `author` | `text` | NO | — | Автор или организация-разработчик пакета |
| `category` | `text` | NO | `'tools'` | Категория (`CHECK (category IN ('ai-skills', 'lsp', 'themes', 'tools'))`) |
| `icon_name` | `text` | NO | `'puzzle'` | Нейтральный идентификатор иконки или относительный URI ассета |
| `install_path` | `text COLLATE NOCASE` | NO | — | Абсолютный путь к распакованной папке плагина |
| `status` | `text` | NO | `'installed'` | Статус (`CHECK (status IN ('pending', 'auditing', 'awaiting_approval', 'installing', 'installed', 'disabled', 'failed'))`) |
| `error_message` | `text` | YES | `NULL` | Текст ошибки установки или нарушения песочницы Shield |
| `is_enabled` | `boolean` | NO | `true` | Включен ли плагин в текущем сеансе |
| `is_shield_verified` | `boolean` | NO | `false` | Прошел ли пакет статический аудит Air-Gapped Shield |
| `package_sha256` | `text` | YES | `NULL` | Хеш VSIX архива (`CHECK (package_sha256 IS NULL OR length(package_sha256) = 64)`) |
| `pre_install_checkpoint_id`| `uuid`| YES | `NULL` | Предохранительный снимок до установки для мгновенного отката (логический UUID в `app_state.db` без физического SQLite REFERENCES к `project.db`) |
| `manifest_json` | `jsonb` | NO | — | Содержимое оригинального `package.json` расширения |
| `created_at` | `timestamptz` | NO | `now()` | Время установки плагина |
| `updated_at` | `timestamptz` | NO | `now()` | Время смены статуса (вкл/выкл) |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка удаления плагина |

**Индексы:**
- `idx_installed_ext_identifier` — `(user_id, extension_identifier)` UNIQUE WHERE deleted_at IS NULL.
- `idx_installed_ext_category` — `(category, is_enabled)`.
- `idx_installed_ext_status` — `(status)`.
- `idx_installed_ext_user` — `(user_id)`.

**Связи:**
- `user_id` → `users.id` (ON DELETE CASCADE)
- `pre_install_checkpoint_id` → `checkpoints.id` (логический UUID в `app_state.db`; в PostgreSQL: ON DELETE SET NULL, в локальном SQLite: DAL-контроль без кросс-файлового FK)

---

### `extension_audit_logs`
Журнал статического аудита безопасности VSIX и инспекции отсутствия внешних сокетов [FEAT-SCR12-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-023-offline-vsix-installer-shield-audit/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ записи аудита |
| `user_id` | `uuid` | NO | — | Пользователь, запросивший установку |
| `extension_id` | `uuid` | YES | `NULL` | Ссылка на установленное расширение (если утверждено) |
| `package_identifier`| `text` | NO | — | Идентификатор пакета (`'author.extension'`) |
| `package_version` | `text` | NO | — | Версия проверяемого пакета |
| `archive_sha256` | `text` | NO | — | Контрольная сумма архива (`CHECK (length(archive_sha256) = 64)`) |
| `package_size_bytes`| `bigint`| NO | `0` | Размер файла архива |
| `is_offline_compliant`| `boolean`| NO | `true` | Соответствует ли стандарту 100% Offline-First |
| `security_level` | `text` | NO | `'SAFE_AIRGAPPED'`| Уровень (`CHECK (security_level IN ('SAFE_AIRGAPPED', 'WARNING_NATIVE_BINARY', 'BLOCKED_NETWORK_SOCKETS'))`) |
| `network_calls_found_json`| `jsonb`| NO | `'[]'` | Список обнаруженных вызовов сетевых библиотек (`fetch`, `net.connect`) |
| `filesystem_access_scope`| `text`| NO | `'sandbox'` | Область доступа к диску (`CHECK (filesystem_access_scope IN ('sandbox', 'project_only', 'full_os'))`) |
| `native_binaries_json`| `jsonb` | NO | `'[]'` | Список исполняемых файлов `.exe`, `.dll`, `.node` |
| `recommended_action`| `text` | NO | — | Рекомендация Shield (`CHECK (recommended_action IN ('ALLOW', 'WARN_USER', 'BLOCK'))`) |
| `user_decision` | `text` | NO | `'approved'` | Решение (`CHECK (user_decision IN ('approved', 'rejected', 'sandboxed'))`) |
| `audit_duration_ms` | `integer` | NO | `0` | Время AST-парсинга и сканирования архива |
| `created_at` | `timestamptz` | NO | `now()` | Время выполнения проверки |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления записи аудита |

**Индексы:**
- `idx_ext_audit_pkg` — `(package_identifier, package_version)`.
- `idx_ext_audit_user` — `(user_id)`.
- `idx_ext_audit_extension` — `(extension_id)` для предотвращения Full Table Scan при удалении плагина.

**Связи:**
- `user_id` → `users.id` (ON DELETE CASCADE)
- `extension_id` → `installed_extensions.id` (ON DELETE SET NULL)

---

### `ai_skills`
Реестр специализированных AI-навыков, системных промптов и шорт-триггеров [FEAT-SCR12-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-025-ai-skills-mcp-manager/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ AI-навыка |
| `user_id` | `uuid` | NO | — | Ссылка на пользователя |
| `project_id` | `uuid` | YES | `NULL` | Привязка к проекту (если навык специфичен для репозитория) |
| `extension_id` | `uuid` | YES | `NULL` | Ссылка на родительский плагин |
| `skill_identifier` | `text` | NO | — | Уникальный код навыка (`'localghost.triz-architect'`) |
| `display_name` | `text` | NO | — | Отображаемое имя (`'Архитектор ТРИЗ и ВКП'`) |
| `triggers_json` | `jsonb` | NO | `'["@triz", "/triz"]'` | Массив префиксных триггеров вызова |
| `slash_command` | `text` | YES | `NULL` | Быстрая слэш-команда вызова (`'/triz'`, `'/audit'`) |
| `linked_rules_ids_json` | `jsonb` | NO | `'[]'` | Список связанных правил из `learned_rules`, загружаемых вместе с навыком |
| `target_subagents_json`| `jsonb`| NO | `'["coder", "reviewer"]'` | Субагенты, использующие данный навык |
| `multimodal_config_json`| `jsonb`| NO | `'{}'` | Параметры мультимодальности (Audio STT `whisper.cpp`, Vision модель) |
| `system_prompt_snippet`| `text` | NO | — | Текст директивы навыка (<2k токенов) |
| `auto_activation_keywords_json`| `jsonb`| NO | `'[]'` | Ключевые слова для автоматической активации навыка |
| `rules_count` | `integer` | NO | `0` | Количество связанных правил в `learned_rules` |
| `mcp_server_id` | `uuid` | YES | `NULL` | Связанный MCP-сервер инструментов |
| `is_enabled` | `boolean` | NO | `true` | Включен ли навык в контекст модели |
| `created_at` | `timestamptz` | NO | `now()` | Время регистрации |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления |

**Индексы:**
- `idx_ai_skills_user` — `(user_id)` безусловный индекс для каскадного удаления пользователя.
- `idx_ai_skills_ident` — `(user_id, skill_identifier)` UNIQUE WHERE deleted_at IS NULL.
- `idx_ai_skills_enabled` — `(is_enabled)`.
- `idx_ai_skills_server` — `(mcp_server_id)`.
- `idx_ai_skills_project` — `(project_id)` для фильтрации навыков уровня рабочего пространства.
- `idx_ai_skills_extension` — `(extension_id)` для каскадного удаления плагина.

**Связи:**
- `user_id` → `users.id` (ON DELETE CASCADE)
- `project_id` → `projects.id` (ON DELETE SET NULL)
- `extension_id` → `installed_extensions.id` (ON DELETE CASCADE)
- `mcp_server_id` → `mcp_servers.id` (ON DELETE SET NULL)

---

### `mcp_servers`
Реестр локальных серверов протокола Model Context Protocol (MCP), запускаемых как дочерние процессы без сетевых сокетов.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ MCP-сервера |
| `extension_id` | `uuid` | YES | `NULL` | Ссылка на родительский плагин |
| `user_id` | `uuid` | NO | — | Пользователь / профиль |
| `server_name` | `text` | NO | — | Уникальное имя MCP-сервера (`'triz-tools'`) |
| `transport_type` | `text` | NO | `'stdio'` | Тип транспорта (`CHECK (transport_type = 'stdio')` — сокеты строго запрещены) |
| `executable_path` | `text COLLATE NOCASE` | NO | — | Путь к бинарнику или интерпретатору (`.exe`, `node.exe`, `python.exe`) |
| `args_json` | `jsonb` | NO | `'[]'` | Аргументы командной строки запуска |
| `env_json` | `jsonb` | NO | `'{}'` | Локальные переменные окружения (секретные значения шифруются через Windows DPAPI `CryptProtectData`) |
| `status` | `text` | NO | `'pending'` | Статус процесса (`CHECK (status IN ('pending', 'processing', 'done', 'failed'))`) |
| `error_message` | `text` | YES | `NULL` | Ошибка инициализации JSON-RPC канала |
| `is_active` | `boolean` | NO | `true` | Разрешен ли сервер к запуску |
| `created_at` | `timestamptz` | NO | `now()` | Время регистрации сервера |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления конфигурации |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления |

**Индексы:**
- `idx_mcp_servers_lookup` — `(user_id, server_name)` UNIQUE WHERE deleted_at IS NULL.
- `idx_mcp_servers_status` — `(status, is_active)`.
- `idx_mcp_servers_extension` — `(extension_id)` (критично для каскада при деинсталляции VSIX).
- `idx_mcp_servers_user` — `(user_id)`.

**Связи:**
- `extension_id` → `installed_extensions.id` (ON DELETE CASCADE)
- `user_id` → `users.id` (ON DELETE CASCADE)

---

### `mcp_tools`
Каталог декларативных инструментов и функций, опубликованных активными MCP-серверами для вызова субагентами.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ инструмента |
| `server_id` | `uuid` | NO | — | Ссылка на предоставивший инструмент MCP-сервер |
| `user_id` | `uuid` | NO | — | Ссылка на пользователя |
| `tool_name` | `text` | NO | — | Системное имя инструмента (`'resolve_contradiction'`) |
| `display_name` | `text` | NO | — | Человекочитаемое название в подсказках палитры |
| `description` | `text` | NO | — | Описание функции для передачи в системный промпт LLM |
| `danger_level` | `text` | NO | `'read_only'` | Уровень опасности (`CHECK (danger_level IN ('read_only', 'workspace_mutate', 'system_execute'))`) |
| `input_schema_json` | `jsonb` | NO | — | Валидная JSON-Schema входных параметров инструмента |
| `is_enabled` | `boolean` | NO | `true` | Разрешен ли вызов инструмента агентом |
| `created_at` | `timestamptz` | NO | `now()` | Время обнаружения инструмента через `tools/list` |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления схемы параметров |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления |

**Индексы:**
- `idx_mcp_tools_server_fk` — `(server_id)` безусловный индекс для каскадного удаления сервера.
- `idx_mcp_tools_server_name` — `(server_id, tool_name)` UNIQUE WHERE deleted_at IS NULL.
- `idx_mcp_tools_danger` — `(danger_level)` для высокоскоростной фильтрации прав вызова (Human-in-the-Loop).
- `idx_mcp_tools_active` — `(is_enabled)`.
- `idx_mcp_tools_user` — `(user_id)`.

**Связи:**
- `server_id` → `mcp_servers.id` (ON DELETE CASCADE)
- `user_id` → `users.id` (ON DELETE CASCADE)

> **Норматив по счетчикам (п. 5 инструкции db-check):** Блокирующее поле `call_count` удалено из таблицы `mcp_tools`. Каждый факт вызова инструмента логируется как асинхронное событие `'mcp_tool_call'` в таблице `usage_events`, исключая строчные блокировки при вызове инструментов несколькими параллельными субагентами.
