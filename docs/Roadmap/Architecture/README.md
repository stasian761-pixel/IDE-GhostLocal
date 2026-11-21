# Архитектура проекта и структура каталогов: LocalGhost IDE

> **Статус документа:** 🏛️ УТВЕРЖДЕНО (Gate C1 — Baseline Architecture / Road Map 3.0)  
> **Дата:** Ноябрь 2026  
> **Методология:** Road Map 3.0 (Нормативная операционная система проекта)  
> **Связанные документы:**  
> - 📑 **[IMPLEMENTATION_PLAN.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md)** — Генеральный мастер-план 7 фаз реализации  
> - 📁 **[Task README.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/README.md)** — Реестр технических спецификаций задач (TASK-001 .. TASK-042)  
> - 🎯 **[Skills README.md](file:///k:/New%20project%20IDE/Skills/README.md)** — Экосистема 25 навыков AI-агентов (Win32, Tree-sitter, Git2, DAP, Monaco, Packager, Mutation Testing, Perf Profiler, Dead Code Detector)  
> - 📜 **[Rules README.md](file:///k:/New%20project%20IDE/Rules/README.md)** — Свод 14 нормативных правил (01–14) архитектуры и разработки  
> - 🛠️ **[stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md)** — Архитектурная спецификация технического стека  
> - 🗄️ **[Data Base README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md)** — Двухуровневая консолидированная БД (36 таблиц)  
> - 🎨 **[DESIGN_SYSTEM.md](file:///k:/New%20project%20IDE/docs/Design/DESIGN_SYSTEM.md)** — Дизайн-система «Bright & Balanced Dark» (Serene UI)  
> - 🖥️ **[Screens README.md](file:///k:/New%20project%20IDE/docs/Screens/README.md)** — Спецификации 13 экранов (SCR-01 .. SCR-13)  
> - 📦 **[Features README.md](file:///k:/New%20project%20IDE/docs/Features/README.md)** — Матрица всех 71 фичи (FEAT-SCR01-001 .. FEAT-SCR13-026)  
> - 🛡️ **[AGENTS.md](file:///k:/New%20project%20IDE/AGENTS.md)** — Регламент субагентов разработки (Кодер, Ревьюер, Оркестратор)

---

## 1. Введение и фундаментальные принципы организации проекта

Настоящий документ определяет **каноническую файловую и компонентную структуру кодовой базы LocalGhost IDE**. Структура разработана в строгом соответствии с требованиями **Road Map 3.0**, мастер-плана **[IMPLEMENTATION_PLAN.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md)** и технических задач **[TASK-001 .. TASK-042](file:///k:/New%20project%20IDE/docs/Roadmap/Task/)**.

### Ключевые архитектурные инварианты:
1. **Двухуровневое разделение (Native Core $\leftrightarrow$ Web Frontend):**
   - **Низкоуровневое ядро (Rust 1.82+ / Tauri v2):** Модуль `src-tauri/`. Отвечает за прямое взаимодействие с ОС Windows x64, Win32 API, GPU Vulkan, запуск бинарных sidecar-процессов в изолированных `JobObject`, работу с SQLite WAL и `sqlite-vec`, сжатие снимков Zstandard, нативный Git на `libgit2` и сокет-файрвол. Потребление RAM: $\le 80$ МБ.
   - **Высокопроизводительный UI (React 19 / TypeScript 5.x / Vite 6):** Модуль `src/`. Построен по принципу **Domain-Driven Feature-Sliced Architecture**. Каждый экран (`SCR-01` .. `SCR-13`) и соответствующий пул задач изолированы в независимые функциональные модули (`src/features/*`), взаимодействующие через строгий типизированный IPC-контракт.
2. **Абсолютная оффлайн-изоляция (100% Air-Gapped Network Shield):**
   - Архитектура папок физически отделяет внешние сетевые шлюзы (Model Hub, Git Sync) от локального контура. Весь внутренний IPC и DAP-трафик строго завязан на адрес петли `127.0.0.1`.
3. **Разделение глобального и локального контекстов данных:**
   - Отсутствие единого монолитного файла данных: глобальные настройки, профили оборудования и кэш моделей хранятся в `%APPDATA%\LocalGhost\app_state.db`, а проектные чекпоинты, история диалогов и векторы AST — строго в `<project_root>\.localghost\project.db`.
4. **Принцип «Ни строчки кода без тестов» (Zero Untested Code):**
   - Каждый модуль в Rust и TypeScript содержит зеркальный тестовый слой (Unit-тесты в Vitest, интеграционные тесты в `cargo test`, E2E-сценарии в `tests/e2e/`).

---

## 2. Генеральная диаграмма компонентной архитектуры

```mermaid
graph TB
    subgraph HostOS [" 💻 Хостовая ОС: Windows 10/11 x64 (AMD RX 580 + Intel Xeon E5-2630 v4) "]
        subgraph Hardware [" Аппаратные ресурсы "]
            GPU["🎮 AMD Radeon RX 580 (8GB GDDR5, Vulkan 1.3)"]
            CPU["⚡ Intel Xeon E5-2630 v4 (10C/20T, AVX2 + FMA3)"]
            RAM["🧠 24GB DDR4 ECC Registered"]
            NVMe["💾 Высокоскоростной SSD NVMe"]
        end

        subgraph ProcessBoundary [" Граница системных процессов (Win32 JobObject) "]
            TauriApp["👻 LocalGhost IDE Main Process (Tauri v2 Shell)"]
            LlamaSidecar["🤖 Sidecar: llama-server.exe (Vulkan 28 Layers, 127.0.0.1:8080)"]
            ConPTYProc["📟 ConPTY Worker (PowerShell 7 / cmd.exe)"]
            DAPProc["🐞 DAP Debug Server (Debugpy / LLDB / Node-inspect)"]
            LSPProc["📝 LSP Servers & MCP Sidecars (JSON-RPC Stdio)"]
        end
    end

    subgraph RustCore [" 🦀 Rust Native Core (src-tauri/) "]
        JobSupervisor["Win32 JobObject Supervisor\n(src-tauri/src/supervisor/)"]
        InferenceEngine["Vulkan Inference & Watchdog\n(src-tauri/src/inference/)"]
        SocketShield["Air-Gapped Network Shield\n(src-tauri/src/security/)"]
        StorageEngine["Dual SQLite WAL & Zstd Engine\n(src-tauri/src/storage/)"]
        CheckpointEngine["Atomic Snapshot & Safe Undo\n(src-tauri/src/checkpoints/)"]
        TerminalEngine["Portable-PTY IPC Streamer\n(src-tauri/src/terminal/)"]
        GitEngine["libgit2 Staging & Secret Shield\n(src-tauri/src/git/)"]
        KnowledgeEngine["Tree-Sitter AST & sqlite-vec\n(src-tauri/src/knowledge/)"]
        DAPEngine["DAP Session & Ghost Values\n(src-tauri/src/debugger/)"]
        ModelManager["Chunk Downloader & SHA-256 SIMD\n(src-tauri/src/models/)"]
        PluginManager["VSIX Installer & MCP Supervisor\n(src-tauri/src/plugins/)"]
    end

    subgraph FrontendUI [" ⚛️ React 19 Frontend Shell (src/) "]
        subgraph UIState [" Стейт и IPC шина "]
            ZustandStores["Zustand Global Stores\n(src/core/stores/)"]
            TauriIPC["Typed IPC Bridge & Events\n(src/core/ipc/)"]
        end

        subgraph FeatureModules [" Доменные модули экранов (SCR-01 .. SCR-13) "]
            F_Welcome["welcome/ (SCR-01)"]
            F_Workspace["workspace/ (SCR-02)"]
            F_Editor["editor/ (SCR-02)"]
            F_Inline["inline_assistant/ (SCR-02)"]
            F_Diff["diff/ (SCR-02)"]
            F_Subagents["subagents/ (SCR-02)"]
            F_Wizard["setup_wizard/ (SCR-03)"]
            F_Checkpoints["checkpoints/ (SCR-04)"]
            F_AutoTuner["auto_tuner/ (SCR-05)"]
            F_Memory["memory/ (SCR-06)"]
            F_Settings["settings/ (SCR-07)"]
            F_QuickOpen["quick_open/ (SCR-08)"]
            F_Git["git/ (SCR-09)"]
            F_Debugger["debugger/ (SCR-10)"]
            F_ModelHub["model_hub/ (SCR-11)"]
            F_Plugins["plugins/ (SCR-12)"]
            F_ProjectWizard["project_wizard/ (SCR-13)"]
        end
    end

    TauriApp --> RustCore
    RustCore --> ProcessBoundary
    TauriApp --> FrontendUI
    JobSupervisor -.-> LlamaSidecar
    JobSupervisor -.-> ConPTYProc
    JobSupervisor -.-> DAPProc
    JobSupervisor -.-> LSPProc
    InferenceEngine --> GPU
    KnowledgeEngine --> CPU
    StorageEngine --> NVMe
```

---

## 3. Полное дерево каталогов проекта (Full Repository Structure)

Ниже представлена утвержденная сквозная структура папок проекта, полностью покрывающая все задачи **TASK-001 .. TASK-042**:

```
LocalGhost-IDE/
├── .agents/                                # Нормативные регламенты, субагенты и правила Road Map 3.0
│   ├── rules/                              # Реестр инженерных стандартов и инвариантов
│   │   ├── code-quality-and-testing-rules.md
│   │   ├── develop-rules.md
│   │   ├── dry-and-code-reuse-rules.md
│   │   ├── general-rules.md
│   │   ├── security-rules.md
│   │   └── typescript-expo-agent-rules.md
│   └── skills/                             # Специализированные навыки разработки (AI Skills)
│       ├── coder/                          # Субагент-кодер
│       ├── test-writer/                    # Скилл «Ни строчки кода без тестов»
│       ├── context7/                       # Извлечение актуальной документации
│       ├── design-system/                  # Стандарты Serene UI
│       ├── dev-doc-guide/                  # Аудит архитектуры и NFR
│       └── doc-updater/                    # Синхронизация документации
│
├── .github/                                # CI/CD воркфлоу (линтер, валидация сборки, тесты)
│   └── workflows/
│       ├── test-and-lint.yml               # Автопрогон Biome + Vitest + Cargo test
│       └── package-nsis.yml                # Сборка оффлайн NSIS инсталлятора
│
├── bin/                                    # Прекомпилированные бинарники и нативные расширения
│   ├── win32-x64/                          # Целевая архитектура Windows x64
│   │   ├── llama-server.exe                # Vulkan 1.3 бинарник llama.cpp (TASK-002, TASK-006)
│   │   ├── sqlite-vec.dll                  # Расширение векторного поиска sqlite-vec AVX2 (TASK-004, TASK-021)
│   │   └── zstd.dll                        # Быстрое сжатие Zstandard lvl 3 (TASK-016)
│   └── templates/                          # Встроенные оффлайн-шаблоны проектов (TASK-040)
│       ├── react-vite.tar.zst              # Шаблон React 19 + Vite + Tailwind
│       ├── rust-cli.tar.zst                # Шаблон Rust CLI приложения
│       ├── python-fastapi.tar.zst          # Шаблон Python 3.11 FastAPI оффлайн
│       └── blank.tar.zst                   # Пустой изолированный проект
│
├── docs/                                   # Единый источник истины документации (System of Record)
│   ├── Design/                             # Дизайн-система «Bright & Balanced Dark» и прототип Lovable
│   │   ├── DESIGN_SYSTEM.md
│   │   ├── README.md
│   │   └── bright-balanced-design-main/    # Исходный интерактивный UI-прототип Lovable
│   ├── Develop/                            # Инженерные спецификации, NFR, БД и стек
│   │   ├── Data Base/                      # 36 таблиц в 7 доменах, WAL-режим, миграции
│   │   ├── Non Functional Requirement/     # Бюджеты скорости, безопасности, надежности
│   │   └── Stack/                          # Архитектурный выбор стека (ADR-STACK-001)
│   ├── Features/                           # Спецификации всех 71 фичи (FEAT-SCR01 .. FEAT-SCR13)
│   ├── Idea/                               # Продуктовое видение и 5 Киллер-Фич (IDEA.md)
│   ├── Roadmap/                            # Нормативная операционная система реализации
│   │   ├── Architecture/                   # Настоящий раздел архитектуры папок
│   │   │   └── README.md                   # Главный архитектурный мастер-файл структуры
│   │   ├── Plan/                           # Мастер-план реализации (IMPLEMENTATION_PLAN.md)
│   │   └── Task/                           # Спецификации задач TASK-001 .. TASK-042
│   └── Screens/                            # Спецификации 13 экранов системы (SCR-01 .. SCR-13)
│
├── src-tauri/                              # 🦀 Нативное низкоуровневое ядро приложения (Rust 1.82+)
│   ├── Cargo.toml                          # Манифест зависимостей ядра Tauri v2
│   ├── build.rs                            # Скрипт сборки Tauri и линковки Win32 ресурсов
│   ├── tauri.conf.json                     # Конфигурация Tauri v2, бандлера NSIS и прав IPC
│   ├── capabilities/                       # Манифесты безопасности Tauri v2
│   │   └── default.json                    # Ограничение прав WebView2 (loopback-only, fs sandbox)
│   ├── migrations/                         # SQL-миграции баз данных (TASK-004)
│   │   ├── global/                         # Миграции глобальной app_state.db (17 таблиц)
│   │   │   ├── 001_identity_and_models.sql
│   │   │   ├── 002_settings_and_telemetry.sql
│   │   │   └── 003_extensions_and_mcp.sql
│   │   └── project/                        # Миграции проектной project.db (19 таблиц)
│   │       ├── 001_workspace_and_tabs.sql
│   │       ├── 002_checkpoints_zstd.sql
│   │       ├── 003_knowledge_sqlite_vec.sql
│   │       ├── 004_git_and_debugger.sql
│   │       └── 005_chat_and_subagents.sql
│   └── src/                                # Исходный код Rust ядра
│       ├── main.rs                         # Точка входа Tauri v2 приложения
│       ├── lib.rs                          # Регистрация IPC-команд, плагинов и стейта
│       │
│       ├── supervisor/                     # Супервизор дочерних процессов (TASK-001, TASK-039)
│       │   ├── mod.rs
│       │   ├── job_object.rs               # Win32 CreateJobObjectW + KILL_ON_JOB_CLOSE
│       │   └── process_guard.rs            # Мониторинг зомби-процессов и лимиты RAM (1 GB)
│       │
│       ├── inference/                      # Движок локального инференса AI (TASK-002, 007, 008, 010)
│       │   ├── mod.rs
│       │   ├── sidecar.rs                  # Запуск и перезапуск llama-server.exe на RX 580
│       │   ├── vulkan_client.rs            # SSE-клиент инференса (127.0.0.1:8080/completion)
│       │   ├── vram_calculator.rs          # Динамический расчет VRAM слоев (-ngl 28, context 16k)
│       │   ├── oom_shield.rs               # Защита от TDR-таймаута Windows (2 с)
│       │   ├── benchmark.rs                # Smoke-бенчмарк инференса (TTFT, токенов/сек)
│       │   └── model_registry.rs           # Горячая замена (Hot-Swap) активной модели GGUF
│       │
│       ├── security/                       # 100% Air-Gapped Network Shield (TASK-003, TASK-030)
│       │   ├── mod.rs
│       │   ├── network_shield.rs           # Сокет-файрвол ядра (loopback 127.0.0.1 guard)
│       │   ├── socket_interceptor.rs       # Перехват недопустимых исходящих TCP/UDP вызовов
│       │   ├── consent_gate.rs             # Мост согласия пользователя на сетевой доступ
│       │   └── secret_scanner.rs           # Сигнатурный Pre-Commit сканер паролей и токенов
│       │
│       ├── storage/                        # Консолидированное хранилище SQLite (TASK-004)
│       │   ├── mod.rs
│       │   ├── db_manager.rs               # Пул r2d2 для app_state.db и project.db
│       │   ├── wal_config.rs               # Настройка PRAGMA (WAL, normal, busy_timeout=5000)
│       │   ├── sqlite_vec_loader.rs        # Загрузка динамического расширения sqlite-vec
│       │   └── migrations.rs               # Диспетчер версионирования schema_migrations
│       │
│       ├── checkpoints/                    # Машина времени: атомарные снимки и откат (TASK-016, 017)
│       │   ├── mod.rs
│       │   ├── snapshot_engine.rs          # Сжатие затронутых файлов через Zstd Level 3
│       │   ├── rollback_manager.rs         # Мгновенный откат через Win32 MoveFileExW (<80 мс)
│       │   ├── retention_policy.rs         # Контроль квоты хранилища (1024 МБ) и VACUUM
│       │   └── diff_calc.rs                # Расчет изменений между снимками на крейте similar
│       │
│       ├── terminal/                       # Встроенный ConPTY терминал (TASK-005, TASK-018)
│       │   ├── mod.rs
│       │   ├── pty_session.rs              # Создание и контроль ConPTY через portable-pty
│       │   └── pty_stream.rs               # Двунаправленный стриминг вывода терминала в IPC
│       │
│       ├── hardware/                       # Аппаратный скрининг и профилирование (TASK-006, 009)
│       │   ├── mod.rs
│       │   ├── vulkan_probe.rs             # Запрос возможностей GPU AMD RX 580 через Vulkan API
│       │   ├── cpu_probe.rs                # Определение инструкций Xeon AVX2/FMA3 и топологии
│       │   └── profile_finalizer.rs        # Атомарное сохранение hardware_profile.json
│       │
│       ├── agents/                         # Автономный тандем субагентов (TASK-015)
│       │   ├── mod.rs
│       │   ├── pair_pipeline.rs            # Конвейер «Кодер + Ревьюер»
│       │   ├── headless_runner.rs          # Фоновый запуск линтера и тестов Vitest
│       │   └── prompt_filter.rs            # Цензурирование секретов и конфиденциальных данных
│       │
│       ├── knowledge/                      # RAG и адаптивная память (TASK-020, 021, 022, 023)
│       │   ├── mod.rs
│       │   ├── tree_sitter_parser.rs       # AST-парсинг TS, JS, Rust, Python на чанки
│       │   ├── embedding_engine.rs         # nomic-embed-text на CPU Xeon AVX2 (0 МБ VRAM)
│       │   ├── vector_indexer.rs           # Векторная индексация и поиск в sqlite-vec (768d)
│       │   ├── rules_manager.rs            # Парсинг и валидация .cursorrules правил
│       │   └── episodic_memory.rs          # Журнал learned_rules.json и фиксация ошибок
│       │
│       ├── search/                         # Высокоскоростной поиск файлов (TASK-024, TASK-025)
│       │   ├── mod.rs
│       │   ├── nucleo_matcher.rs           # Fuzzy-поиск на Rust nucleo-matcher (<2 мс)
│       │   └── file_indexer.rs             # Обход диска ignore::WalkBuilder с учетом .gitignore
│       │
│       ├── git/                            # Нативный Git-движок libgit2 (TASK-026 .. TASK-030)
│       │   ├── mod.rs
│       │   ├── staging_manager.rs          # Статусы репозитория и Hunk Staging (<25 мс)
│       │   ├── commit_graph.rs             # Топологический обход Revwalk и ветвление
│       │   ├── merge_resolver.rs           # 3-Way Merge (Ours vs Theirs vs Base)
│       │   ├── lock_supervisor.rs          # Обнаружение и снятие зависшего index.lock (>15 с)
│       │   └── remote_shield.rs            # Контролируемый сетевой шлюз Fetch/Push
│       │
│       ├── debugger/                       # Отладка по протоколу DAP (TASK-031, 032, 033)
│       │   ├── mod.rs
│       │   ├── dap_client.rs               # Клиент протокола DAP через локальный сокет 127.0.0.1
│       │   ├── breakpoint_controller.rs    # Управление точками останова (Line, Conditional)
│       │   └── call_stack_inspector.rs     # Инспекция фреймов стека и фильтр skipFiles
│       │
│       ├── settings/                       # Двухуровневый менеджер настроек (TASK-034)
│       │   ├── mod.rs
│       │   ├── cascade_manager.rs          # Наследование: Global User vs Project Workspace
│       │   └── keybindings_resolver.rs     # Детекция и разрешение конфликтов хоткеев
│       │
│       ├── models/                         # Менеджер моделей и загрузчик (TASK-035, 036, 037)
│       │   ├── mod.rs
│       │   ├── curated_catalog.rs          # Витрина проверенных моделей Hugging Face
│       │   ├── chunk_downloader.rs         # 4-поточный возобновляемый загрузчик HTTP-Range
│       │   ├── sha256_simd.rs              # AVX2 потоковая проверка хэша (>= 220 МБ/с)
│       │   └── gguf_parser.rs              # Быстрый парсер бинарных заголовков GGUF v3 (<20 мс)
│       │
│       ├── plugins/                        # Оффлайн VSIX и MCP сайдкары (TASK-038, TASK-039)
│       │   ├── mod.rs
│       │   ├── vsix_installer.rs           # Распаковка zip-пакетов VSIX с защитой от Zip-бомб
│       │   ├── permissions_audit.rs        # Статический аудит сокетов и прав в package.json
│       │   └── mcp_supervisor.rs           # Супервизор MCP-серверов по протоколу Stdio JSON-RPC
│       │
│       ├── templates/                      # Оффлайн-шаблоны и AI Kickstart (TASK-040, TASK-041)
│       │   ├── mod.rs
│       │   ├── template_extractor.rs       # Потоковая in-memory распаковка tar.zst архивов
│       │   ├── path_validator.rs           # Валидатор путей Windows (длина MAX_PATH, спецсимволы)
│       │   └── kickstart_orchestrator.rs   # Развертывание проекта, чекпоинт CP-000 и RAG
│       │
│       └── telemetry/                      # Мониторинг оборудования и статус-бар (TASK-019)
│           ├── mod.rs
│           ├── gpu_telemetry.rs            # Замер свободной VRAM RX 580, температуры, т/с
│           └── system_telemetry.rs         # Мониторинг RAM Xeon, загрузки CPU и диска
│
├── src/                                    # ⚛️ Пользовательский интерфейс (React 19 + TypeScript 5.x)
│   ├── main.tsx                            # Точка монтирования React в DOM
│   ├── index.html                          # Корневой HTML-шаблон WebView2
│   ├── styles/                             # Глобальные стили и токены дизайн-системы
│   │   ├── globals.css                     # OKLCH цветовая палитра и переменные Serene Dark
│   │   ├── typography.css                  # Шрифты: JetBrains Mono, Unbounded, Manrope
│   │   └── animations.css                  # 60 FPS плавные переходы и акцентные эффекты
│   │
│   ├── core/                               # Системное ядро фронтенда (IPC, события, хранилища)
│   │   ├── ipc/                            # Строго типизированные обертки над @tauri-apps/api
│   │   │   ├── client.ts                   # Базовый типизированный invoke-клиент
│   │   │   ├── events.ts                   # Подписка на IPC-события (Rust -> React)
│   │   │   └── types.ts                    # Синхронизированные с Rust TypeScript-типы DTO
│   │   ├── stores/                         # Глобальное реактивное состояние (Zustand)
│   │   │   ├── appStateStore.ts            # Текущий проект, активный экран, статус инициализации
│   │   │   ├── hardwareStore.ts            # Телеметрия GPU/CPU, скорость токенов/сек
│   │   │   ├── shieldStore.ts              # Статус сетевого щита (Air-Gapped / Consent)
│   │   │   ├── editorStore.ts              # Открытые вкладки, активный файл, грязные буферы
│   │   │   └── settingsStore.ts            # Реактивные настройки IDE и активная тема
│   │   └── error/                          # Перехват и обработка системных сбоев
│   │       ├── ErrorBoundary.tsx           # Корневой предохранитель рендеринга React 19
│   │       └── ErrorLogger.ts              # Мост фиксации ошибок в базу данных
│   │
│   ├── shared/                             # Переиспользуемые компоненты и дизайн-система
│   │   ├── components/                     # Атомарные UI-примитивы (Radix UI + Serene UI)
│   │   │   ├── Button/                     # Кнопки всех состояний (Primary, Ghost, Danger)
│   │   │   ├── Modal/                      # Модальные диалоги с фокус-ловушкой (Focus Trap)
│   │   │   ├── Tooltip/                    # Информационные подсказки
│   │   │   ├── Badge/                      # Статусные бейджи (Shield, Review Passed, т/с)
│   │   │   ├── Splitter/                   # 4-зонный сплиттер панелей (react-resizable-panels)
│   │   │   ├── VirtualList/                # Виртуализированный скролл (@tanstack/react-virtual)
│   │   │   └── Input/                      # Поля ввода, чекбоксы, селекторы
│   │   ├── hooks/                          # Общие хуки интерфейса
│   │   │   ├── useHotkeys.ts               # Глобальный перехват сочетаний клавиш
│   │   │   ├── useDebounce.ts              # Дебаунс пользовательского ввода
│   │   │   ├── useVirtualScroll.ts         # Управление виртуализированными окнами
│   │   │   └── useTheme.ts                 # Реактивная смена цветовой темы
│   │   └── utils/                          # Вспомогательные утилиты
│   │       ├── formatters.ts               # Форматирование байт (МБ, ГБ), токенов/сек, дат
│   │       ├── pathUtils.ts                # Нормализация путей файлов Windows x64
│   │       └── assertions.ts               # Runtime тайпгарды и инварианты
│   │
│   └── features/                           # 🎯 Доменные функциональные модули экранов (SCR-01 .. SCR-13)
│       │
│       ├── welcome/                        # Экран приветствия (SCR-01, TASK-011)
│       │   ├── WelcomeScreen.tsx           # Корневой компонент экрана приветствия
│       │   ├── RecentProjectsList.tsx      # Виртуализированный список проектов из SQLite
│       │   ├── QuickStartPanel.tsx         # Кнопки: Открыть, Создать, Настроить
│       │   ├── HardwareStatusCard.tsx      # Виджет готовности железа (RX 580 + Xeon)
│       │   └── AirGappedShieldBadge.tsx    # Статус полной изоляции сети
│       │
│       ├── workspace/                      # Главное рабочее пространство (SCR-02, TASK-012)
│       │   ├── WorkspaceLayout.tsx         # 4-зонная разметка с ресайзом панелей
│       │   ├── TabBar.tsx                  # Вкладки открытых файлов с индикатором dirty
│       │   ├── FileExplorer/               # Дерево файлов проекта
│       │   │   ├── FileTree.tsx            # Виртуализированное дерево файлов
│       │   │   ├── FileTreeNode.tsx        # Узел файла/папки с иконками типов
│       │   │   └── FileContextMenu.tsx     # Контекстное меню (Создать, Удалить, Откат)
│       │   └── ActivityBar.tsx             # Боковая панель переключения режимов
│       │
│       ├── editor/                         # Интеграция Monaco Editor (SCR-02, TASK-012)
│       │   ├── MonacoWorkspace.tsx         # Обертка над @monaco-editor/react
│       │   ├── themeAdapter.ts             # Маппинг цветов Serene Dark в токены Monaco
│       │   ├── editorKeybindings.ts        # Привязка хоткеев (Ctrl+K, Ctrl+P, Ctrl+Alt+Z)
│       │   └── ghostDecorations.ts         # Инлайн-декорации значений переменных отладчика
│       │
│       ├── inline_assistant/               # Инлайн AI-ассистент по Ctrl+K (SCR-02, TASK-013)
│       │   ├── InlineAssistantOverlay.tsx  # Плавающий оверлей над выделенным кодом
│       │   ├── PromptInputField.tsx        # Поле ввода запроса с историей
│       │   ├── StreamingResponseView.tsx   # Плавный рендеринг стриминга 32 т/с
│       │   └── ContextChipBar.tsx          # Чипсы активного контекста (@file, @rule)
│       │
│       ├── diff/                           # Двухпанельный Split Diff Viewer (SCR-02, TASK-014)
│       │   ├── SplitDiffViewer.tsx         # Двухпанельный инспектор Monaco Diff
│       │   ├── IntraLineHighlighter.ts     # Посимвольная подсветка изменений на similar
│       │   └── HunkStagingBar.tsx          # Построчный/покусковой прием изменений
│       │
│       ├── subagents/                      # Конвейер «Кодер + Ревьюер» (SCR-02, TASK-015)
│       │   ├── SubagentPipelinePanel.tsx   # Сплит-панель диалога тандема субагентов
│       │   ├── CoderOutputCard.tsx         # Карточка генерации кода субагентом «Кодер»
│       │   ├── ReviewerAuditCard.tsx       # Результаты аудита и прогона тестов «Ревьюера»
│       │   ├── PipelineStepTimeline.tsx    # Таймлайн шагов: План -> Код -> Тест -> Diff
│       │   └── SecretRedactionWarning.tsx  # Уведомление об автоцензурировании паролей
│       │
│       ├── terminal/                       # Встроенный ConPTY терминал (SCR-02, TASK-005, 018)
│       │   ├── TerminalPanel.tsx           # Выпадающая панель терминала по Ctrl+`
│       │   ├── XtermCanvas.tsx             # Рендерер xterm.js с WebGL-акселерацией
│       │   ├── TerminalTabBar.tsx          # Мульти-вкладки сессий PowerShell / CMD
│       │   └── useTerminalSession.ts       # Управление ConPTY процессом через IPC
│       │
│       ├── status_bar/                     # Аппаратный статус-бар (SCR-02, TASK-019)
│       │   ├── TelemetryStatusBar.tsx      # Нижняя панель состояния IDE
│       │   ├── GpuVramGauge.tsx            # Индикатор свободной видеопамяти RX 580
│       │   ├── InferenceSpeedMeter.tsx     # Спидометр скорости генерации (токенов/сек)
│       │   ├── NetworkShieldToggle.tsx     # Индикатор петли 127.0.0.1 и Consent Gate
│       │   ├── GitBranchIndicator.tsx      # Текущая ветка и статус синхронизации
│       │   └── RollbackErrorNotifier.tsx   # Уведомление о фиксации ошибки в базе знаний
│       │
│       ├── setup_wizard/                   # Мастер первичной настройки (SCR-03, TASK-006 .. 009)
│       │   ├── SetupWizardModal.tsx        # 5-шаговый контейнер визарда
│       │   ├── Step1_HardwareScreening.tsx # Аудит Direct3D/Vulkan (RX 580) и Xeon AVX2
│       │   ├── Step2_VulkanEngineCheck.tsx # Валидация бинарника llama-server.exe
│       │   ├── Step3_ModelSelection.tsx    # Выбор модели и калькулятор VRAM
│       │   ├── Step4_LiveSmokeBenchmark.tsx# Живой прогон инференса с замером TTFT
│       │   └── Step5_FinalizeProfile.tsx   # Генерация hardware_profile.json
│       │
│       ├── checkpoints/                    # Машина времени и откат (SCR-04, TASK-016, 017)
│       │   ├── CheckpointHistoryModal.tsx  # Полноразмерный модальный таймлайн снимков
│       │   ├── CheckpointVirtualTimeline.tsx# 60 FPS список ревизий кодовой базы
│       │   ├── CheckpointDiffInspector.tsx # Monaco Diff между выбранным снимком и рабочей копией
│       │   ├── InstantRollbackButton.tsx   # Кнопка безопасного отката по Ctrl+Alt+Z (<80 мс)
│       │   ├── StorageQuotaGauge.tsx       # Индикатор квоты 1024 МБ и кнопка Vacuum
│       │   └── ErrorLearnerDialog.tsx      # Диалог сохранения антипаттерна при откате
│       │
│       ├── auto_tuner/                     # Hardware Auto-Tuner (SCR-05, TASK-006 .. 010)
│       │   ├── AutoTunerDashboard.tsx      # Центр мониторинга и тюнинга ресурсов
│       │   ├── VramSegmentationChart.tsx   # Интерактивная диаграмма 8GB VRAM RX 580
│       │   ├── ModelHotSwapSelector.tsx    # Горячее переключение модели без рестарта
│       │   ├── LiveInferenceSpeedometer.tsx# Спидометр токенов/сек и задержки первого токена
│       │   └── SidecarWatchdogLogs.tsx     # Живой просмотр консольных логов llama-server
│       │
│       ├── memory/                         # База знаний и память (SCR-06, TASK-020 .. 023)
│       │   ├── AdaptiveMemoryView.tsx      # Главная панель управления памятью и правилами
│       │   ├── CursorRulesManager.tsx      # Редактор .cursorrules с валидацией синтаксиса
│       │   ├── RagInspector.tsx            # Визуализация релевантности найденных чанков
│       │   ├── BpeTokenEstimator.tsx       # Подсчет токенов Hugging Face BPE
│       │   ├── LearnedRulesChronicle.tsx   # Журнал learned_rules.json (правки юзера)
│       │   └── RulesGitSyncGateway.tsx     # Импорт/экспорт и версионирование правил
│       │
│       ├── settings/                       # Модальное окно настроек (SCR-07, TASK-034)
│       │   ├── SettingsModal.tsx           # Окно настроек с двухуровневым переключателем
│       │   ├── ScopeSelector.tsx           # Переключатель: Global User vs Workspace
│       │   ├── CategoryNavigation.tsx      # 11 категорий настроек с поиском
│       │   ├── MonacoJsonConfigEditor.tsx  # Синхронизированный JSON-редактор со схемой
│       │   ├── KeybindingsResolver.tsx     # Менеджер горячих клавиш и детекция коллизий
│       │   └── ThemeSelector.tsx           # Реактивный Hot-Reload тем оформления
│       │
│       ├── quick_open/                     # Быстрый поиск файлов (SCR-08, TASK-024, TASK-025)
│       │   ├── QuickOpenOverlay.tsx        # Всплывающий оверлей по Ctrl+P с Focus Trap
│       │   ├── PrefixCommandDispatcher.tsx # Обработка префиксов (>, @, #, :, ?)
│       │   ├── NucleoSearchResultsList.tsx # Список нечеткого поиска nucleo-matcher (<2 мс)
│       │   ├── SemanticCodeSearchTab.tsx   # Семантический RAG-поиск по коду
│       │   └── AstSymbolNavigator.tsx      # Переход к AST-символу и номеру строки
│       │
│       ├── git/                            # Панель контроля версий Git (SCR-09, TASK-026 .. 030)
│       │   ├── GitPanel.tsx                # Боковая панель Git на базе libgit2
│       │   ├── StagingAreaList.tsx         # Списки Staged / Unstaged с Hunk Staging
│       │   ├── AiCommitGenerator.tsx       # Генератор Conventional Commits через Qwen 2.5
│       │   ├── CommitGraphCanvas.tsx       # 60 FPS Canvas интерактивный граф веток
│       │   ├── ThreeWayMergeResolver.tsx   # 3-Way Merge с автоматическим синтезом кода
│       │   ├── SecretShieldModal.tsx       # Пре-коммит блокировщик утечки паролей и ключей
│       │   └── GitLockSupervisorBar.tsx    # Предупреждение и безопасное снятие index.lock
│       │
│       ├── debugger/                       # Панель отладки DAP (SCR-10, TASK-031 .. TASK-033)
│       │   ├── DebuggerPanel.tsx           # Боковая панель режима отладки (Debug Mode)
│       │   ├── FloatingDebugToolbar.tsx    # Плавающий тулбар шагов (F5, F10, F11, Shift+F5)
│       │   ├── BreakpointsListView.tsx     # Список брейкпоинтов с условиями
│       │   ├── ScopeVariablesInspector.tsx # Дерево переменных (Local, Closure, Global)
│       │   ├── CallStackView.tsx           # Стек вызовов с фильтрацией системных фреймов
│       │   ├── DebugReplConsole.tsx        # Консоль интерактивного вычисления выражений
│       │   └── AiCrashAnalyzerCard.tsx     # Автоанализ стектрейса падений и мост отката
│       │
│       ├── model_hub/                      # Каталог моделей Model Hub (SCR-11, TASK-035 .. 037)
│       │   ├── ModelHubScreen.tsx          # Витрина проверенных моделей Hugging Face
│       │   ├── VramFitClassifierBadge.tsx  # Бейдж совместимости с 8GB VRAM карты RX 580
│       │   ├── AirGappedDownloadGateway.tsx# Модальный диалог согласия на скачивание
│       │   ├── ChunkDownloadProgress.tsx   # Прогресс-бар 4-поточного скачивания .part
│       │   ├── Sha256SimdVerifier.tsx      # Индикатор потоковой верификации хэша AVX2
│       │   └── GgufMetadataInspector.tsx   # Инспектор заголовков GGUF v3 и Drag & Drop
│       │
│       ├── plugins/                        # Менеджер плагинов VSIX (SCR-12, TASK-038, 039)
│       │   ├── PluginManagerScreen.tsx     # Двухпанельный навигатор расширений
│       │   ├── OfflineVsixInstaller.tsx    # Оффлайн-установщик .vsix пакетов
│       │   ├── SecurityShieldAuditCard.tsx # Отчет аудита сетевых сокетов расширения
│       │   ├── McpSidecarsSupervisor.tsx   # Управление локальными MCP-серверами (JSON-RPC)
│       │   ├── LspProcessMonitor.tsx       # Мониторинг RAM и процессов языковых серверов
│       │   └── ExtensionRollbackButton.tsx # Мгновенный откат поврежденного расширения
│       │
│       └── project_wizard/                 # Мастер создания проектов (SCR-13, TASK-040, 041)
│           ├── ProjectWizardModal.tsx      # Пошаговый мастер создания проектов
│           ├── OfflineTemplateCatalog.tsx  # Каталог встроенных оффлайн-шаблонов (.tar.zst)
│           ├── Win32PathValidator.tsx      # Конфигуратор и валидатор путей Windows
│           ├── AiProjectKickstartBox.tsx   # Поле промпта для автономной генерации проекта
│           └── DeploymentOrchestratorBar.tsx# Прогресс: Распаковка -> CP-000 -> RAG индекс
│
├── tests/                                  # 🧪 Инфраструктура сквозного тестирования (Road Map 3.0)
│   ├── unit/                               # Модульные тесты логики и UI
│   │   ├── frontend/                       # Тесты Vitest + React Testing Library
│   │   │   ├── vram_calculator.test.ts
│   │   │   ├── diff_intra_line.test.ts
│   │   │   ├── subagent_pipeline.test.tsx
│   │   │   ├── rules_parser.test.ts
│   │   │   └── settings_cascade.test.ts
│   │   └── backend/                        # Модульные тесты Rust (cargo test)
│   │       ├── test_job_object.rs
│   │       ├── test_zstd_compression.rs
│   │       ├── test_nucleo_matcher.rs
│   │       └── test_gguf_header.rs
│   │
│   ├── integration/                        # Интеграционные тесты низкоуровневых шлюзов
│   │   ├── test_sqlite_wal_concurrency.rs  # Параллельное чтение/запись без блокировок
│   │   ├── test_sqlite_vec_retrieval.rs    # Косинусный поиск векторов nomic-embed
│   │   ├── test_network_shield_guard.rs    # Блокировка внешних сокетов вне 127.0.0.1
│   │   ├── test_portable_pty_conpty.rs     # Стриминг вывода ConPTY в канал
│   │   └── test_libgit2_staging.rs         # Hunk staging и снятие index.lock
│   │
│   ├── e2e/                                # Сквозные автоматизированные сценарии
│   │   ├── critical_path_e2e.test.ts       # Welcome -> Monaco -> Ctrl+K -> Diff -> Safe Undo
│   │   ├── hardware_autotune_e2e.test.ts   # Скрининг RX 580 -> Бенчмарк -> hardware_profile.json
│   │   └── airgapped_isolation_e2e.test.ts # Wireshark аудит: 0 байт исходящего трафика
│   │
│   └── evidence/                           # Журналы доказательств прохождения Gates (Evidence Ledgers)
│       ├── EVIDENCE_TASK_001_SHELL.md
│       ├── EVIDENCE_TASK_002_VULKAN.md
│       ├── EVIDENCE_TASK_003_SHIELD.md
│       ├── EVIDENCE_TASK_004_STORAGE.md
│       ├── EVIDENCE_TASK_016_ROLLBACK.md
│       └── RELEASE_VERIFICATION_REPORT.md  # Итоговый акт приемочных испытаний (TASK-042)
│
├── package.json                            # Спецификация зависимостей фронтенда Node.js
├── pnpm-lock.yaml                          # Зафиксированные версии пакетов
├── biome.json                              # Конфигурация строгого линтера и форматтера Biome
├── tsconfig.json                           # Строгие правила компилятора TypeScript 5.x
├── tsconfig.node.json
├── vite.config.ts                          # Конфигурация сборщика Vite 6 под WebView2
└── vitest.config.ts                        # Конфигурация тестового раннера Vitest
```

---

## 4. Матрица трассировки: Задачи (TASK-001 .. TASK-042) $\to$ Файлы архитектуры

В таблице ниже зафиксировано однозначное отображение каждой из 42 технических задач на конкретные модули и файлы низкоуровневого ядра Rust (`src-tauri/`) и клиентского интерфейса (`src/features/`):

| ID задачи | Название задачи | Ключевые файлы в `src-tauri/` (Rust Backend) | Ключевые файлы в `src/features/` (React Frontend) | Реализуемые экраны и фичи |
| :--- | :--- | :--- | :--- | :--- |
| **TASK-001** | Tauri v2 Core, JobObject, Tray | `src/supervisor/job_object.rs`, `src/main.rs`, `src/lib.rs` | `src/core/ipc/client.ts`, `src/shared/components/Splitter/` | Базовый каркас, SCR-01, SCR-02 |
| **TASK-002** | Vulkan Sidecar Spike 28 Layers | `src/inference/sidecar.rs`, `src/inference/vulkan_client.rs` | `src/features/auto_tuner/SidecarWatchdogLogs.tsx` | Киллер-фича №1, SCR-05 |
| **TASK-003** | Air-Gapped Network Shield | `src/security/network_shield.rs`, `src/security/consent_gate.rs` | `src/features/welcome/AirGappedShieldBadge.tsx` | Киллер-фича №3, SCR-01, SCR-02 |
| **TASK-004** | Consolidated SQLite Storage | `src/storage/db_manager.rs`, `src/storage/sqlite_vec_loader.rs` | `src/core/stores/appStateStore.ts` | База данных (36 таблиц), все экраны |
| **TASK-005** | Portable-PTY ConPTY Engine | `src/terminal/pty_session.rs`, `src/terminal/pty_stream.rs` | `src/features/terminal/XtermCanvas.tsx` | SCR-02 (`FEAT-SCR02-009`) |
| **TASK-006** | Hardware Audit Vulkan | `src/hardware/vulkan_probe.rs`, `src/hardware/cpu_probe.rs` | `src/features/setup_wizard/Step1_HardwareScreening.tsx` | SCR-03, SCR-05 |
| **TASK-007** | Model Selector & VRAM Safeguard| `src/inference/vram_calculator.rs`, `src/inference/oom_shield.rs`| `src/features/setup_wizard/Step3_ModelSelection.tsx` | SCR-03, SCR-05 |
| **TASK-008** | Live Smoke Benchmark | `src/inference/benchmark.rs` | `src/features/setup_wizard/Step4_LiveSmokeBenchmark.tsx` | SCR-03, SCR-05 |
| **TASK-009** | Setup Controller & Finalizer | `src/hardware/profile_finalizer.rs` | `src/features/setup_wizard/SetupWizardModal.tsx` | SCR-03 (`FEAT-SCR03-005`, 009) |
| **TASK-010** | Model Registry Hot-Swap | `src/inference/model_registry.rs` | `src/features/auto_tuner/ModelHotSwapSelector.tsx` | SCR-05 (`FEAT-SCR05-013`) |
| **TASK-011** | Welcome Screen Launcher | `src/storage/db_manager.rs` (запрос recent_projects) | `src/features/welcome/WelcomeScreen.tsx` | SCR-01 (`FEAT-SCR01-001` .. 004) |
| **TASK-012** | Monaco Editor Workspace | `src-tauri/src/lib.rs` (файловые команды чтения/записи) | `src/features/workspace/`, `src/features/editor/` | SCR-02 (`FEAT-SCR02-005`) |
| **TASK-013** | Inline Agent Ctrl+K Overlay | `src/inference/vulkan_client.rs` (SSE стриминг) | `src/features/inline_assistant/InlineAssistantOverlay.tsx` | SCR-02 (`FEAT-SCR02-006`) |
| **TASK-014** | Split Diff Viewer Engine | `src/checkpoints/diff_calc.rs` (крейт `similar`) | `src/features/diff/SplitDiffViewer.tsx` | SCR-02 (`FEAT-SCR02-007`) |
| **TASK-015** | Subagent Pair Pipeline | `src/agents/pair_pipeline.rs`, `src/agents/headless_runner.rs` | `src/features/subagents/SubagentPipelinePanel.tsx` | Киллер-фича №5, SCR-02 |
| **TASK-016** | Atomic Snapshots & Safe Undo | `src/checkpoints/snapshot_engine.rs`, `rollback_manager.rs` | `src/features/checkpoints/InstantRollbackButton.tsx` | Киллер-фича №4, SCR-04 |
| **TASK-017** | Checkpoint Timeline & Retention| `src/checkpoints/retention_policy.rs` | `src/features/checkpoints/CheckpointVirtualTimeline.tsx` | SCR-04 (`FEAT-SCR04-006`, 010) |
| **TASK-018** | On-Demand PTY Terminal | `src/terminal/pty_session.rs` | `src/features/terminal/TerminalPanel.tsx` | SCR-02 (`FEAT-SCR02-009`) |
| **TASK-019** | Telemetry Bar & Error Bridge | `src/telemetry/gpu_telemetry.rs`, `src/knowledge/episodic_memory.rs`| `src/features/status_bar/TelemetryStatusBar.tsx` | SCR-02 (`FEAT-SCR02-010`), SCR-04 |
| **TASK-020** | Declarative Rules Manager | `src/knowledge/rules_manager.rs` | `src/features/memory/CursorRulesManager.tsx` | Киллер-фича №2, SCR-06 |
| **TASK-021** | Tree-Sitter AST & sqlite-vec | `src/knowledge/tree_sitter_parser.rs`, `vector_indexer.rs` | `src/features/memory/AdaptiveMemoryView.tsx` | Киллер-фича №2, SCR-06 |
| **TASK-022** | RAG Inspector & Estimator | `src/knowledge/embedding_engine.rs` | `src/features/memory/RagInspector.tsx` | SCR-06 (`FEAT-SCR06-013`, 014) |
| **TASK-023** | Episodic Memory Rules Bridge | `src/knowledge/episodic_memory.rs` | `src/features/memory/LearnedRulesChronicle.tsx` | SCR-06 (`FEAT-SCR06-015`, 016) |
| **TASK-024** | Quick Open Nucleo Matcher | `src/search/nucleo_matcher.rs`, `src/search/file_indexer.rs` | `src/features/quick_open/QuickOpenOverlay.tsx` | SCR-08 (`FEAT-SCR08-017`, 018) |
| **TASK-025** | Prefix Command Dispatcher | `src/search/nucleo_matcher.rs`, `src/knowledge/vector_indexer.rs`| `src/features/quick_open/PrefixCommandDispatcher.tsx` | SCR-08 (`FEAT-SCR08-019` .. 022) |
| **TASK-026** | Native Git Staging Manager | `src/git/staging_manager.rs`, `src/git/lock_supervisor.rs` | `src/features/git/GitPanel.tsx`, `StagingAreaList.tsx` | SCR-09 (`FEAT-SCR09-017`, 022) |
| **TASK-027** | AI Commit Generator | `src/inference/vulkan_client.rs` (промпт Conventional Commits)| `src/features/git/AiCommitGenerator.tsx` | SCR-09 (`FEAT-SCR09-018`) |
| **TASK-028** | Commit Graph Branch Navigator | `src/git/commit_graph.rs` (обход libgit2 `Revwalk`) | `src/features/git/CommitGraphCanvas.tsx` | SCR-09 (`FEAT-SCR09-019`) |
| **TASK-029** | AI Merge Conflict Resolver | `src/git/merge_resolver.rs` (3-Way Merge логика) | `src/features/git/ThreeWayMergeResolver.tsx` | SCR-09 (`FEAT-SCR09-020`) |
| **TASK-030** | Remote Sync & Secret Shield | `src/git/remote_shield.rs`, `src/security/secret_scanner.rs` | `src/features/git/SecretShieldModal.tsx` | SCR-09 (`FEAT-SCR09-021`), Киллер-фича №3 |
| **TASK-031** | DAP Debugger Engine | `src/debugger/dap_client.rs`, `src/debugger/breakpoint_controller.rs`| `src/features/debugger/DebuggerPanel.tsx` | SCR-10 (`FEAT-SCR10-017`, 018) |
| **TASK-032** | Scope Ghost Values Inspector | `src/debugger/call_stack_inspector.rs` | `src/features/debugger/ScopeVariablesInspector.tsx` | SCR-10 (`FEAT-SCR10-019`, 020) |
| **TASK-033** | Debug REPL & Crash Analyzer | `src/debugger/dap_client.rs` (evaluate), `src/agents/prompt_filter.rs`| `src/features/debugger/DebugReplConsole.tsx` | SCR-10 (`FEAT-SCR10-021`, 022) |
| **TASK-034** | Scoped Settings & Schema | `src/settings/cascade_manager.rs`, `keybindings_resolver.rs` | `src/features/settings/SettingsModal.tsx` | SCR-07 (`FEAT-SCR07-011` .. 016) |
| **TASK-035** | Model Hub & Air-Gapped Gateway| `src/models/curated_catalog.rs`, `src/security/consent_gate.rs`| `src/features/model_hub/ModelHubScreen.tsx` | SCR-11 (`FEAT-SCR11-023`, 024) |
| **TASK-036** | Resumable Downloader SHA-256 | `src/models/chunk_downloader.rs`, `src/models/sha256_simd.rs` | `src/features/model_hub/ChunkDownloadProgress.tsx` | SCR-11 (`FEAT-SCR11-025`, 026) |
| **TASK-037** | GGUF Parser & VRAM Fit | `src/models/gguf_parser.rs`, `src/inference/vram_calculator.rs` | `src/features/model_hub/GgufMetadataInspector.tsx` | SCR-11 (`FEAT-SCR11-027`, 028) |
| **TASK-038** | Offline VSIX Installer | `src/plugins/vsix_installer.rs`, `src/plugins/permissions_audit.rs`| `src/features/plugins/OfflineVsixInstaller.tsx` | SCR-12 (`FEAT-SCR12-022` .. 024) |
| **TASK-039** | AI Skills, MCP & LSP Supervisor| `src/plugins/mcp_supervisor.rs`, `src/supervisor/process_guard.rs`| `src/features/plugins/McpSidecarsSupervisor.tsx` | SCR-12 (`FEAT-SCR12-025`, 026) |
| **TASK-040** | Offline Templates Configurator | `src/templates/template_extractor.rs`, `path_validator.rs` | `src/features/project_wizard/OfflineTemplateCatalog.tsx`| SCR-13 (`FEAT-SCR13-023`, 024) |
| **TASK-041** | AI Kickstart & Orchestrator | `src/templates/kickstart_orchestrator.rs` | `src/features/project_wizard/AiProjectKickstartBox.tsx` | SCR-13 (`FEAT-SCR13-025`, 026) |
| **TASK-042** | Packaged App Release Gate | `src-tauri/tauri.conf.json` (NSIS Bundle), `tests/evidence/` | `tests/e2e/critical_path_e2e.test.ts` | Все 13 экранов, релиз v1.0.0 |

---

## 5. Границы модулей и протокол межпроцессного взаимодействия (IPC Architecture)

### 5.1. Типизированный IPC-мост (Rust $\leftrightarrow$ React 19)
Взаимодействие фронтенда и бэкенда организовано по строгому контракту:
1. **Команды запрос-ответ (`invoke<T>`):**
   - Фронтенд вызывает Rust-функцию с типизированными аргументами.
   - Любая ошибка возвращается как дискриминантное объединение `{ error: string, code: ErrorCode }`, перехватываемое централизованным клиентом `src/core/ipc/client.ts`.
2. **Асинхронные потоки событий (`listen<T>` / `emit`):**
   - Стриминг инференса: событие `llm:token` передает чанки сгенерированного текста с задержкой $\le 16$ мс.
   - Вывод терминала: событие `terminal:stdout` стримит бинарные ANSI-последовательности в xterm.js.
   - Телеметрия оборудования: событие `telemetry:tick` (раз в 1000 мс) передает загрузку VRAM RX 580 и CPU Xeon.
   - Прогресс индексации RAG: событие `rag:progress` информирует о количестве обработанных файлов AST.

### 5.2. Схема архитектурных границ системы

```
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│                          REACT 19 FRONTEND LAYER (WEBVIEW2 SHELL)                           │
│  [Zustand Stores] ◄──► [Domain Feature Modules (SCR-01..13)] ◄──► [Monaco Editor Core]      │
└──────────────────────────────────────────────┬──────────────────────────────────────────────┘
                                               │ Typed IPC Bridge (invoke / listen)
                                               ▼
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│                              TAURI V2 RUST CORE RUNTIME                                     │
│                                                                                             │
│  ┌───────────────────────┐   ┌──────────────────────────┐   ┌────────────────────────────┐  │
│  │   Win32 JobObject     │   │   Air-Gapped Shield      │   │  Dual SQLite Pool (WAL)    │  │
│  │   Process Supervisor  │   │   Loopback 127.0.0.1     │   │  app_state.db (Global)     │  │
│  │   (Zero Zombie Procs) │   │   Socket Interceptor     │   │  project.db (Workspace)    │  │
│  └───────────┬───────────┘   └────────────┬─────────────┘   └─────────────┬──────────────┘  │
│              │                            │                               │                 │
│              ▼                            ▼                               ▼                 │
│  ┌───────────────────────┐   ┌──────────────────────────┐   ┌────────────────────────────┐  │
│  │  Inference Watchdog   │   │  Native Git (libgit2)    │   │  Atomic Snapshot Engine    │  │
│  │  SSE Streamer 35 t/s  │   │  Hunk Staging & Revwalk  │   │  Zstandard lvl 3 (<80 ms)  │  │
│  └───────────┬───────────┘   └────────────┬─────────────┘   └─────────────┬──────────────┘  │
│              │                            │                               │                 │
└──────────────┼────────────────────────────┼───────────────────────────────┼─────────────────┘
               │                            │                               │
               ▼ Win32 Handle               ▼ Local Filesystem              ▼ Disk I/O
┌──────────────────────────────┐ ┌──────────────────────────┐ ┌───────────────────────────────┐
│  llama-server.exe (Vulkan)   │ │  Рабочая папка проекта   │ │ %APPDATA%\LocalGhost\         │
│  RX 580 (8GB VRAM) 28 Layers │ │  .git / .localghost/     │ │ app_state.db / models cache   │
└──────────────────────────────┘ └──────────────────────────┘ └───────────────────────────────┘
```

---

## 6. Двухуровневое хранилище данных: Разделение глобального и проектного контекстов

В соответствии со спецификацией **[Data Base README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md)** и задачей **[TASK-004](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-004-consolidated-storage-sqlite.md)**, система полностью исключает монолитную базу данных и разделена на два изолированных пула соединений SQLite:

```
УРОВЕНЬ 1: ГЛОБАЛЬНЫЙ КОНТЕКСТ СИСТЕМЫ
%APPDATA%\LocalGhost\app_state.db (17 таблиц)
├── app_state                (Состояние визарда, версия схемы, флаги первого старта)
├── user_settings            (Глобальные настройки интерфейса, шрифтов, редактора)
├── hardware_profile         (Профиль RX 580: VRAM 8192 MB, слои -ngl 28, контекст 16k)
├── gpu_telemetry_history    (Логи производительности инференса, температура GPU)
├── registered_models        (Реестр скачанных GGUF файлов весов нейросетей)
├── model_catalog_cache      (Кэш проверенной витрины Hugging Face моделей)
├── download_tasks           (Состояния 4-поточных загрузок весов, контрольные суммы)
├── installed_extensions     (Реестр оффлайн VSIX расширений и LSP плагинов)
├── extension_audit_logs     (Результаты аудита сокетов и прав расширений)
├── mcp_servers_registry     (Конфигурация Stdio JSON-RPC MCP сайдкаров)
├── recent_projects          (Список открывавшихся проектов, пути, метки pin)
├── keybinding_overrides     (Пользовательские переопределения хоткеев)
├── network_audit_log        (Журнал сетевых запросов и Consent Gate событий)
└── schema_migrations        (История накатывания глобальных миграций)

УРОВЕНЬ 2: ЛОКАЛЬНЫЙ КОНТЕКСТ ПРОЕКТА
<project_root>\.localghost\project.db (19 таблиц)
├── workspace_settings       (Специфичные настройки проекта, переопределяющие глобальные)
├── open_tabs_state          (Восстановление открытых вкладок и позиции курсора)
├── snapshots                (Метаданные чекпоинтов: ID, родитель, автор, причина отката)
├── snapshot_blobs           (Сжатые Zstandard lvl 3 бинарные слепки затронутых файлов)
├── rollback_audit_log       (Журнал откатов кодовой базы и спасенных файлов)
├── project_rules            (Парсинг .cursorrules и локальных правил поведения агента)
├── learned_rules            (Журнал эпизодической памяти: зафиксированные ошибки юзера)
├── ast_file_chunks          (Синтаксические чанки кода: функции, классы, методы)
├── ast_embeddings_vec       (Виртуальная векторная таблица sqlite-vec 768d float32)
├── rag_queries_log          (История семантических поисковых запросов агента)
├── chat_sessions            (Сессии диалогов с локальным ИИ)
├── agent_messages           (История сообщений, включая вызовы системных инструментов)
├── subagent_runs            (Логи автономного конвейера «Кодер + Ревьюер»)
├── git_staging_cache        (Кэш статусов файлов libgit2 для мгновенного отображения)
├── merge_conflict_history   (История разрешенных 3-Way Merge конфликтов)
├── debug_breakpoints        (Сохраненные брейкпоинты проекта с условиями)
├── debug_watch_expressions  (Пользовательские Watch-выражения отладчика)
├── debug_repl_history       (История команд и вычислений интерактивного REPL)
└── schema_migrations        (История миграций проектной схемы)
```

> [!IMPORTANT]
> **Архитектурный инвариант целостности:** Запрещено создание cross-database Foreign Keys между `app_state.db` и `project.db`. Любая связь между глобальным реестром проектов и локальной базой реализуется программно через Rust Storage Manager (`src-tauri/src/storage/db_manager.rs`) по строковому пути проекта `project_path`.

---

## 7. Размещение внешних сред исполнения и sidecar-процессов (Runtime & Sidecars)

Для выполнения требований **100% Offline-First** и нулевой зависимости от внешнего интернета, установленная сборка приложения компонует бинарные исполняемые файлы в каталог `bin/win32-x64/`:

1. **`llama-server.exe` (Vulkan 1.3 Build):**
   - Скомпилирован под Windows x64 с бэкендом `GGML_VULKAN=ON`.
   - Поддерживает оффлоад 28 трансформерных слоев в 8 ГБ GDDR5 видеопамяти карты AMD Radeon RX 580.
   - Запускается исключительно на локальном сокете `http://127.0.0.1:8080`.
   - Жестко контролируется супервизором Win32 JobObject (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`).
2. **`sqlite-vec.dll` (AVX2-Accelerated Vector Extension):**
   - Динамически подключается ко всем открываемым соединениям `project.db` через вызов `rusqlite::Connection::load_extension()`.
   - Выполняет операции скалярного произведения и косинусного расстояния векторов размерности 768 float с задействованием SIMD-инструкций AVX2 и FMA3 процессора Intel Xeon E5-2630 v4 без нагрузки на видеопамять GPU.
3. **Оффлайн-шаблоны проектов (`bin/templates/*.tar.zst`):**
   - Хранятся в сжатом виде Zstandard.
   - Распаковываются потоково в оперативной памяти без создания мусорных временных файлов при вызове мастера создания проектов SCR-13.

---

## 8. Архитектура инфраструктуры тестирования (Test & Verification Architecture)

В соответствии с инвариантом Road Map 3.0 **«Ни строчки кода без тестов»**, кодовая база разделена на 3 эшелона автоматической верификации:

```
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│                           ПИРАМИДА ТЕСТИРОВАНИЯ LOCALGHOST IDE                              │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ 🏆 ЭШЕЛОН 3: E2E & Packaged Air-Gapped Verification (TASK-042)                               │
│    - Запуск NSIS сборки на чистом стенде Windows x64 (RX 580 + Xeon E5-2630 v4)             │
│    - Сквозной сценарий: Welcome -> Monaco -> Ctrl+K -> Diff -> Safe Undo (<80 мс)          │
│    - Wireshark сетевой сниффинг: подтверждение 0 внешних пакетов (100% Air-Gapped)           │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ ⚙️ ЭШЕЛОН 2: Integration & Subsystem Spikes (TASK-001 .. TASK-005, TASK-026, TASK-031)      │
│    - Интеграция rusqlite WAL (параллельное чтение/запись под нагрузкой 50 потоков)          │
│    - Векторное извлечение sqlite-vec (nomic-embed 768d, Cosine Similarity)                  │
│    - Перехват сокетов Network Shield (блокировка TCP коннектов вне 127.0.0.1)               │
│    - ConPTY стриминг вывода терминала в виртуальный PTY-канал                               │
│    - Staging и коммиты в реальный Git-репозиторий через libgit2                             │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ 🔬 ЭШЕЛОН 1: Unit & Component Isolation Tests (Каждый модуль src/ и src-tauri/)            │
│    - Frontend: Vitest + @testing-library/react (тестирование хуков, сторов, рендера UI)     │
│    - Backend: cargo test (тесты Win32 JobObject, парсера GGUF заголовков, Zstd сжатия)      │
│    - Калькулятор VRAM: 100% покрытие граничных условий (8GB VRAM, слои 0..32, OOM Shield)  │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

Каждая выполненная задача сопровождается заполнением журнала доказательств в каталоге `tests/evidence/EVIDENCE_TASK_XXX.md` с фиксацией терминальных логов и хэшей коммитов.

---

## 9. Соответствие нормативным воротам Road Map 3.0 (Gates Compliance)

| Gate | Контрольные ворота | Архитектурное подтверждение в структуре папок |
| :--- | :--- | :--- |
| **Gate C0** | Утверждение намерений | Директория `docs/Idea/` содержит утвержденный манифест [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) с 5 киллер-фичами. |
| **Gate C1** | Архитектурный базис | Настоящий документ `docs/Roadmap/Architecture/README.md` фиксирует каноническую структуру, стек и границы модулей. |
| **Spike Gate** | Валидация нативных рисков | Модули `src-tauri/src/inference/sidecar.rs`, `src-tauri/src/security/network_shield.rs`, `src-tauri/src/storage/` реализуют задачи Фазы 0. |
| **Critical Path Gate** | Сквозной срез разработки | Модули `src/features/workspace/`, `src/features/inline_assistant/`, `src/features/diff/`, `src/features/checkpoints/` образуют сквозной контур. |
| **Packaged App Gate** | Пакетная верификация | Модули `src-tauri/tauri.conf.json` (конфиг NSIS бандла), `bin/win32-x64/` и `tests/e2e/` обеспечивают чистую оффлайн-сборку. |
| **Release Gate** | Приемка пользователем | Итоговый отчет `tests/evidence/RELEASE_VERIFICATION_REPORT.md` подтверждает успешность всех 71 пользовательских сценариев. |

---

## 10. Правила внесения изменений в архитектуру (Change Control)

1. **Запрет произвольного создания файлов в корне:**  
   Любые новые модули обязаны строго следовать Domain-Driven структуре: нативные системные сервисы размещаются в подпапках `src-tauri/src/<domain>/`, а компоненты пользовательского интерфейса — в `src/features/<feature_name>/`.
2. **Запрет циклических зависимостей:**  
   Модули в `src/features/` не имеют права напрямую импортировать приватные компоненты других фичей. Взаимодействие между экранами осуществляется исключительно через глобальные Zustand-сторы (`src/core/stores/`) или через события шины данных.
3. **Синхронизация документации (ADR):**  
   Любое изменение структуры папок, добавление сторонней зависимости или изменение формата схемы базы данных требует оформления архитектурного решения (ADR) в каталоге `docs/Develop/` и обновления настоящего мастер-документа.
