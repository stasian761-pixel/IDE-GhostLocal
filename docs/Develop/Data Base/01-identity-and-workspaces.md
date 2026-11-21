# Спецификация базы данных: Идентификация, настройки и рабочие пространства (Identity & Workspaces)

> **Раздел документации:** `docs/Develop/Data Base/01-identity-and-workspaces.md`  
> **Статус:** ✅ Актуализировано по нормативу `db-check` (Версия схемы 1.4 / Gate C1 Approved)  
> **Смежные документы:**  
> - 📜 [README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Главная спецификация и общая архитектура БД  
> - 📦 [FEAT-SCR01-001: Менеджер недавних проектов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-001-recent-projects/README.md)  
> - 📝 [FEAT-SCR02-005: Многовкладочный редактор Monaco и проводник](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-005-monaco-workspace-editor/README.md)  
> - ⚙️ [FEAT-SCR03-009: Генератор аппаратного профиля и финализатор старта](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-009-hardware-profile-startup-finalizer/README.md)  
> - ⚙️ [FEAT-SCR07-011: Двухуровневый менеджер конфигурации](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-011-scoped-settings-cascade-manager/README.md)  
> - ⌨️ [FEAT-SCR07-014: Менеджер горячих клавиш и детектор конфликтов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-014-keybindings-conflict-resolver/README.md)  
> - 🛡️ [FEAT-SCR09-021: Сетевой шлюз удаленной синхронизации и Pre-Commit сканер](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md)  
> - 📦 [FEAT-SCR13-023: Каталог автономных оффлайн-шаблонов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-023-offline-project-templates-engine/README.md)  
> - 🪄 [FEAT-SCR13-024: Конфигуратор параметров проекта и валидатор путей](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-024-project-configurator-path-collision-resolver/README.md)  
> - 🚀 [FEAT-SCR13-025: Движок автономной AI-генерации проекта «AI Project Kickstart»](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-025-ai-project-kickstart-engine/README.md)  
> - 🖥️ [SCR-01: Welcome Screen](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md)  
> - 🖥️ [SCR-02: Main Workspace](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md)  
> - 🖥️ [SCR-03: Setup Wizard](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md)  
> - 🖥️ [SCR-07: Settings Modal](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md)  
> - 🖥️ [SCR-09: Git GUI Panel](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md)  
> - 🖥️ [SCR-13: Project Wizard](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md)  

---

## 1. Обзор домена

Домен **Identity, Settings & Workspaces** отвечает за:
1. Изоляцию профилей разработчиков (`users`).
2. Глобальные настройки среды и шорткаты (`app_settings`, `custom_keybindings`).
3. Каталог встроенных оффлайн-шаблонов и сохраненных промптов генератора (`project_templates`, `kickstart_presets`).
4. Каталог открытых проектов на локальной файловой системе (`projects`).
5. Двухуровневое каскадное переопределение настроек проекта (`workspace_settings`).
6. Сохранение сессии вкладок, позиции курсора и геометрии UI редактора Monaco (`workspace_ui_sessions`).
7. Git-конфигурацию проекта, белый список хостов и Pre-Commit Shield ([FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md)) (`git_project_configs`).

```text
Глобальный уровень (%APPDATA%\LocalGhost\app_state.db):
┌─────────────────┐       1 : N       ┌──────────────────────┐
│      users      │ ────────────────> │     app_settings     │
└────────┬────────┘                   └──────────────────────┘
         │ 1 : N
         ├──────────────────────────> ┌──────────────────────┐
         │                            │  custom_keybindings  │
         │ 1 : N                      └──────────────────────┘
         ├──────────────────────────> ┌──────────────────────┐
         │                            │  kickstart_presets   │
         │ 1 : N                      └──────────────────────┘
         ├──────────────────────────> ┌──────────────────────┐
         │                            │  project_templates   │ (каталог шаблонов)
         │ 1 : N                      └──────────────────────┘
         ▼
┌─────────────────┐
│    projects     │
└────────┬────────┘
         │
         │ (Логическая связь через project_id в <project_root>\.localghost\project.db)
         ▼
Проектный уровень (<project_root>\.localghost\project.db):
┌─────────────────────────┬─────────────────────────┬─────────────────────────┐
│   workspace_settings    │  workspace_ui_sessions  │   git_project_configs   │
└─────────────────────────┴─────────────────────────┴─────────────────────────┘
```

---

## 2. Таблицы домена

### `users`
Хранение профилей локальных пользователей и учетных записей разработчиков.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ пользователя (в SQLite: `TEXT PRIMARY KEY`) |
| `email` | `text` | YES | `NULL` | Контактный email пользователя (опционален в оффлайн-режиме) |
| `username` | `text` | NO | `'local_developer'` | Системный никнейм / имя профиля |
| `display_name` | `text` | NO | `'Local Developer'` | Отображаемое имя в интерфейсе и Git-авторстве |
| `avatar_url` | `text` | YES | `NULL` | Путь к локальному ассету аватара |
| `role` | `text` | NO | `'developer'` | Роль пользователя (`CHECK (role IN ('admin', 'developer', 'viewer'))`) |
| `is_active` | `boolean` | NO | `true` | Флаг активности профиля |
| `created_at` | `timestamptz` | NO | `now()` | Время создания учетной записи |
| `updated_at` | `timestamptz` | NO | `now()` | Время последнего обновления профиля |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления (Soft delete) |

**Индексы:**
- `idx_users_username` — `(username)` UNIQUE WHERE deleted_at IS NULL.
- `idx_users_deleted_at` — `(deleted_at)` для фильтрации активных пользователей.

**Связи:**
- Отсутствуют внешние зависимости (корневая таблица).

---

### `app_settings`
Глобальные настройки среды LocalGhost IDE и состояние первого запуска [FEAT-SCR03-009](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-009-hardware-profile-startup-finalizer/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ настройки |
| `user_id` | `uuid` | NO | — | Пользователь / владелец настройки |
| `setting_key` | `text` | NO | — | Уникальный ключ (`'app.theme'`, `'wizard_completed'`, `'shield.strict_mode'`) |
| `setting_value_json` | `jsonb` | NO | — | Сериализованное значение (в SQLite: `TEXT`; любые секретные ключи и токены, например Hugging Face API Token, обязательно шифруются через Windows DPAPI `CryptProtectData`) |
| `scope` | `text` | NO | `'global'` | Скоуп (`CHECK (scope IN ('global', 'user'))`) |
| `created_at` | `timestamptz` | NO | `now()` | Время записи |
| `updated_at` | `timestamptz` | NO | `now()` | Время последнего изменения |

**Индексы:**
- `idx_app_settings_lookup` — `(user_id, setting_key)` UNIQUE для O(1) чтения конфигурации (покрывает поиск по `user_id` для каскадов).

**Связи:**
- `user_id` → `users.id` (ON DELETE CASCADE)

---

### `custom_keybindings`
Реестр переопределений горячих клавиш и защита шорткатов Киллер-фич [FEAT-SCR07-014](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-014-keybindings-conflict-resolver/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ сочетания клавиш |
| `user_id` | `uuid` | NO | — | Ссылка на пользователя |
| `command_id` | `text` | NO | — | Идентификатор команды (`'localghost.rollbackInstant'`, `'localghost.inlineAgent'`) |
| `key_combination` | `text` | NO | — | Комбинация клавиш Windows/Linux (`'Ctrl+Alt+Z'`, `'Ctrl+K'`) |
| `mac_key_combination` | `text` | YES | `NULL` | Комбинация для macOS (`'Cmd+Alt+Z'`, `'Cmd+K'`) |
| `when_context` | `text` | NO | `'global'` | Контекст выполнения (`'editorTextFocus'`, `'global'`, `'terminalFocus'`) |
| `source` | `text` | NO | `'user'` | Источник (`CHECK (source IN ('user', 'preset_jetbrains', 'preset_vim', 'default'))`) |
| `is_protected` | `boolean` | NO | `false` | Защита от случайного переопределения (Киллер-фичи) |
| `created_at` | `timestamptz` | NO | `now()` | Время назначения |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления |

**Индексы:**
- `idx_custom_keybindings_user_cmd` — `(user_id, command_id)` UNIQUE (покрывает каскадный поиск по `user_id`).
- `idx_custom_keybindings_lookup` — `(user_id, key_combination, when_context)`.

**Связи:**
- `user_id` → `users.id` (ON DELETE CASCADE)

---

### `project_templates`
Каталог проверенных встроенных оффлайн-шаблонов проектов [FEAT-SCR13-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-023-offline-project-templates-engine/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ шаблона |
| `user_id` | `uuid` | YES | `NULL` | Владелец (NULL для встроенных шаблонов, UUID для кастомных `category = 'custom'`) |
| `template_key` | `text` | NO | — | Уникальный ключ (`'react-vite-ts'`, `'rust-cli-tauri'`, `'fastapi-offline'`) |
| `display_name` | `text` | NO | — | Отображаемое название в SCR-13 |
| `category` | `text` | NO | `'frontend'` | Категория (`CHECK (category IN ('frontend', 'backend', 'desktop', 'ai-agent', 'custom'))`) |
| `description` | `text` | NO | — | Описание структуры и стека шаблона |
| `icon_name` | `text` | NO | `'code'` | Нейтральный идентификатор иконки |
| `archive_path` | `text` | NO | — | Относительный путь к распакованному или `tar.zst` архиву (`COLLATE NOCASE`) |
| `archive_sha256` | `text` | NO | — | Контрольная сумма архива шаблона (`CHECK (length(archive_sha256) = 64)`) |
| `package_managers_json` | `jsonb` | NO | `'["npm", "bun"]'`| Поддерживаемые менеджеры пакетов |
| `is_builtin` | `boolean` | NO | `true` | Встроенный оффлайн-шаблон ядра |
| `created_at` | `timestamptz` | NO | `now()` | Время регистрации |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления |

**Индексы:**
- `idx_project_templates_key` — `(template_key)` UNIQUE WHERE deleted_at IS NULL.
- `idx_project_templates_cat` — `(category, is_builtin)`.
- `idx_project_templates_user` — `(user_id)` для фильтрации кастомных шаблонов пользователя.

**Связи:**
- `user_id` → `users.id` (ON DELETE CASCADE)

---

### `kickstart_presets`
Сохраненные пресеты и библиотечные промпты генератора новых проектов [FEAT-SCR13-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-025-ai-project-kickstart-engine/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ пресета |
| `user_id` | `uuid` | NO | — | Пользователь-автор |
| `title` | `text` | NO | — | Название пресета («Калькулятор себестоимости», «CRM») |
| `prompt_text` | `text` | NO | — | Полный стартовый промпт для Qwen 2.5 |
| `stack_type` | `text` | NO | `'react-ts'` | Рекомендуемый стек для генерации |
| `times_used` | `integer` | NO | `0` | Количество созданных проектов на базе пресета |
| `created_at` | `timestamptz` | NO | `now()` | Время сохранения |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления (защита от случайной утраты) |

**Индексы:**
- `idx_kickstart_presets_user` — `(user_id, times_used DESC)` WHERE deleted_at IS NULL.

**Связи:**
- `user_id` → `users.id` (ON DELETE CASCADE)

---

### `projects`
Каталог открывавшихся и разрабатываемых проектов (рабочих областей) [FEAT-SCR01-001](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-001-recent-projects/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ проекта |
| `user_id` | `uuid` | NO | — | Ссылка на владельца рабочего пространства |
| `name` | `text` | NO | — | Название проекта (имя директории или кастомное имя) |
| `path` | `text` | NO | — | Абсолютный нормализованный путь к папке проекта на диске (в SQLite: `COLLATE NOCASE` для исключения коллизий регистра путей Windows) |
| `git_remote_url` | `text` | YES | `NULL` | Основной URL удаленного Git-репозитория (origin) для карточки Welcome Screen (детальная конфигурация remotes, сканера и хостов хранится строго в `git_project_configs` внутри `project.db`) |
| `default_branch` | `text` | NO | `'main'` | Основная рабочая ветка репозитория |
| `primary_language` | `text` | NO | `'Plain Text'` | Основной язык проекта |
| `is_pinned` | `boolean` | NO | `false` | Закреплен ли проект в блоке Welcome Screen [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) |
| `last_opened_at` | `timestamptz` | NO | `now()` | Время последнего открытия проекта в редакторе |
| `status` | `text` | NO | `'active'` | Статус (`CHECK (status IN ('active', 'missing_path', 'archived'))`) |
| `created_at` | `timestamptz` | NO | `now()` | Время первого открытия/создания проекта |
| `updated_at` | `timestamptz` | NO | `now()` | Время модификации метаданных проекта |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка мягкого удаления из списка недавних |

**Индексы:**
- `idx_projects_user_path` — `(user_id, path COLLATE NOCASE)` UNIQUE WHERE deleted_at IS NULL (покрывает каскадный поиск по `user_id` и исключает регистровые дубли в Win32).
- `idx_projects_lru_listing` — `(user_id, is_pinned DESC, last_opened_at DESC)` для высокоскоростного списка SCR-01.
- `idx_projects_status` — `(status)` для отсечения недоступных путей.

**Связи:**
- `user_id` → `users.id` (ON DELETE CASCADE)

---

### `workspace_settings`
Хранение каскадных конфигурационных параметров рабочей области (Workspace Scoped Settings) [FEAT-SCR07-011](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-011-scoped-settings-cascade-manager/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ записи настройки |
| `project_id` | `uuid` | NO | — | Ссылка на целевой проект (в `project.db` — текущий проект) |
| `user_id` | `uuid` | NO | — | Ссылка на пользователя |
| `scope` | `text` | NO | `'workspace'` | Скоуп (`CHECK (scope IN ('workspace', 'folder'))`) |
| `setting_key` | `text` | NO | — | Иерархический ключ конфигурации (`'editor.fontSize'`) |
| `setting_value_json` | `jsonb` | NO | — | JSON-значение конфигурационного параметра |
| `created_at` | `timestamptz` | NO | `now()` | Время добавления переопределения |
| `updated_at` | `timestamptz` | NO | `now()` | Время изменения переопределения |

**Индексы:**
- `idx_workspace_settings_lookup` — `(project_id, setting_key)` UNIQUE. *(Примечание: отдельный индекс по `project_id` удален как избыточный).*
- `idx_workspace_settings_user` — `(user_id)` для каскадного аудита.

**Связи:**
- В PostgreSQL: `project_id` → `projects.id` (ON DELETE CASCADE), `user_id` → `users.id` (ON DELETE CASCADE).
- В локальном SQLite: хранится в `<project_root>\.localghost\project.db`.

---

### `workspace_ui_sessions`
Сохранение состояния сессии редактора Monaco, открытых вкладок и геометрии панелей [FEAT-SCR02-005](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-005-monaco-workspace-editor/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ сессии интерфейса |
| `project_id` | `uuid` | NO | — | Идентификатор проекта |
| `user_id` | `uuid` | NO | — | Идентификатор пользователя |
| `active_file_path` | `text` | YES | `NULL` | Относительный путь к активному файлу во вкладках (`COLLATE NOCASE`) |
| `open_tabs_json` | `jsonb` | NO | `'[]'` | Массив открытых вкладок с координатами скролла и курсора |
| `ai_panel_width_px` | `integer` | NO | `380` | Ширина боковой панели AI `║` (280–800 px) |
| `terminal_height_px`| `integer` | NO | `240` | Высота встроенного терминала ConPTY |
| `is_terminal_open` | `boolean` | NO | `false` | Открыта ли панель терминала |
| `active_terminal_tab`| `text` | NO | `'Terminal'` | Активная вкладка нижней панели (`CHECK (active_terminal_tab IN ('Terminal', 'Output', 'Debug'))`) |
| `active_sidebar_tab`| `text` | NO | `'explorer'` | Активная вкладка боковой панели (`CHECK (active_sidebar_tab IN ('explorer', 'git', 'ai', 'debug'))`) |
| `is_sidebar_collapsed`| `boolean`| NO | `false` | Свернута ли панель навигации |
| `created_at` | `timestamptz` | NO | `now()` | Время первого создания сессии |
| `updated_at` | `timestamptz` | NO | `now()` | Время сохранения последнего состояния |

**Индексы:**
- `idx_workspace_ui_session_unique` — `(project_id, user_id)` UNIQUE для мгновенного восстановления экрана SCR-02.
- `idx_workspace_ui_sessions_user` — `(user_id)` для RLS и аудита.

**Связи:**
- `project_id` → `projects.id` — логическая связь с проектом (в SQLite хранится в `project.db`, каскад контролируется DAL).
- `user_id` → `users.id` — связь с пользователем (контролируется DAL).

---

### `git_project_configs`
Детальная конфигурация Git-репозитория и сканера безопасности [FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ конфигурации |
| `project_id` | `uuid` | NO | — | Ссылка на проект |
| `user_id` | `uuid` | NO | — | Ссылка на пользователя |
| `remotes_json` | `jsonb` | NO | `'[]'` | Конфигурация нескольких remotes (`name`, `fetch_url`, `push_url`). Персональные токены (PAT, OAuth) в URL автоматически извлекаются и шифруются через Windows DPAPI (`CryptProtectData`), исключая хранение в открытом виде |
| `precommit_scan_enabled` | `boolean` | NO | `true` | Активен ли Pre-Commit сканер секретов |
| `entropy_threshold` | `numeric(4, 2)`| NO | `4.50` | Порог энтропии Шеннона для детекции API-ключей |
| `whitelisted_hosts_json`| `jsonb` | NO | `'[]'` | Список доверенных FQDN хостов для Push/Pull |
| `custom_secret_regex_json`| `jsonb`| NO | `'[]'` | Пользовательские регулярные выражения поиска секретов |
| `git_author_name` | `text` | YES | `NULL` | Локальный Git Author Name |
| `git_author_email`| `text` | YES | `NULL` | Локальный Git Author Email |
| `signing_key_id` | `text` | YES | `NULL` | ID GPG/SSH ключа подписи коммитов |
| `created_at` | `timestamptz` | NO | `now()` | Время создания |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления |

**Индексы:**
- `idx_git_project_configs_unique` — `(project_id)` UNIQUE.
- `idx_git_project_configs_user` — `(user_id)`.

**Связи:**
- `project_id` → `projects.id` — логическая связь с проектом (в SQLite хранится в `project.db`, каскад контролируется DAL).
- `user_id` → `users.id` — связь с пользователем (контролируется DAL).
