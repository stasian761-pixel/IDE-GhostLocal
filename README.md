# 👻 LocalGhost IDE

> **Автономная настольная AI-IDE со 100% Offline-First архитектурой**  
> **Статус проекта:** ✅ Концепция утверждена (Gate C0) / Архитектура экранов согласована (Gate C1)  
> **Целевая аппаратная платформа:** AMD Radeon RX 580 (8GB VRAM) + Intel Xeon E5-2630 v4 (10C/20T) + 24GB RAM (Windows x64)

---

## 🌟 О проекте

**LocalGhost IDE** — это высокопроизводительная локальная среда разработки со встроенным автономным искусственным интеллектом, не требующая подключения к интернету и сторонних облачных подписок ($0/мес навсегда).

Проект спроектирован специально для максимальной отдачи от доступного железа:
- Инференс через **Vulkan Compute** на видеокарте **AMD Radeon RX 580 (8 ГБ VRAM)** со скоростью **25–35 токенов/сек** для модели `Qwen2.5-Coder-7B`.
- 100% изоляция приватности: **Air-Gapped Shield** блокирует внешние сетевые сокеты.
- Легковесная оболочка на **Tauri v2 (Rust)** с потреблением всего 40–80 МБ ОЗУ (вместо гигабайтов Electron).

---

## 🧭 Навигация по документации проекта

### 1. Продуктовое видение и киллер-фичи
- 📜 [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) — Главный концептуальный манифест, 5 утвержденных киллер-фич и эргономическая компоновка «Вариант А + Встроенный терминал».
- 📋 [Idea README.md](file:///k:/New%20project%20IDE/docs/Idea/README.md) — Обзор раздела идей.

### 2. Технический стек и архитектура
- 🛠️ [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Архитектура Tauri v2, React 19, Monaco Editor, llama-server sidecar, sqlite-vec.
- 📦 [Stack README.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/README.md) — Обзор технического стека.

### 3. Архитектура и спецификации экранов (UI Contract)
- 🖥️ [Screens README.md](file:///k:/New%20project%20IDE/docs/Screens/README.md) — Полный реестр всех 13 экранов и модальных панелей (SCR-01 .. SCR-13), карта переходов (User Flow).
- ⭐ [SCR-01: Экран приветствия и запуска проектов](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) — Детальная спецификация, полноразмерная ASCII-схема интерфейса, альтернативные состояния (Empty State, Model Missing, Benchmarking) и перелинковка.
- 💻 [SCR-02: Главное рабочее пространство IDE](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) — Полноразмерная ASCII-схема ячеек интерфейса «Вариант А + Встроенный терминал», инлайн-генератор `Ctrl+K`, двухпанельный Diff View, тандем субагентов и отладчик F5.
- 🛠️ [SCR-03: Мастер первичной настройки](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) — Пошаговый визард 5 этапов, детальные ASCII-схемы (скрининг железа, движок Vulkan, калькулятор VRAM, живой Smoke-бенчмарк инференса, восстановление при ошибках) и перелинковка.
- ⏱️ [SCR-04: Панель истории чекпоинтов и отката](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) — Полноразмерная ASCII-схема машины времени («Atomic Checkpoint & Instant Rollback»), таймлайн микро-снимков агента, двухпанельный Monaco Diff инспектор, гарантия безопасности отката (100% Safe Undo), альтернативные состояния и связка с адаптивной памятью (@rules).
- 🚀 [SCR-05: Hardware Auto-Tuner & Управление моделями](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) — Полноразмерная ASCII-схема центра мониторинга и тюнинга ресурсов (Киллер-фича №1), сегментированная диаграмма VRAM карты RX 580, спидометр инференса (т/с, TTFT), переключение моделей GGUF, защита от OOM и живые логи sidecar.
- 🧠 [SCR-06: База знаний и адаптивная память](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) — Полноразмерная ASCII-схема центра адаптивной памяти и RAG (Киллер-фича №2), двухпанельный менеджер правил и привычек (`learned_rules.json`), живой семантический RAG-инспектор чанков (`sqlite-vec` + `nomic-embed-text` на CPU Xeon E5 AVX2 с Zero GPU Overhead), авто-захват антипаттернов из чекпоинтов отката SCR-04 и AI-разрешение коллизий.
- ⚙️ [SCR-07: Модальное окно настроек IDE](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md) — Полноразмерная ASCII-схема окна настроек IDE, 11 категорий конфигурации (Monaco, локальный AI, аппаратное ускорение Vulkan RX 580, Air-Gapped Shield, глубина чекпоинтов, терминал, хоткеи).
- 🔍 [SCR-08: Быстрый поиск файлов и командная палитра](file:///k:/New%20project%20IDE/docs/Screens/SCR-08-quick-open-palette.md) — Полноразмерные ASCII-схемы всплывающего оверлея (`Ctrl+P` / `Ctrl+Shift+P`), 4 режима работы (Fuzzy поиск файлов, Командная палитра IDE, Семантический поиск по коду через `sqlite-vec`, Навигация по AST-символам и строкам), клавиатурная эргономика и интеграция со всеми экранами.
- 🌿 [SCR-09: Панель контроля версий (Git GUI)](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) — Полноразмерные ASCII-схемы боковой панели Git, списков Staging, AI-генерации коммитов Conventional Commits, интерактивного графа веток, 3-Way Merge и связки с чекпоинтами SCR-04.
- 🐞 [SCR-10: Панель визуальной отладки (Debugger GUI)](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md) — Полноразмерная ASCII-схема ячеек отладки в режиме Debug Mode («Вариант А»), плавающий тулбар над Monaco Editor, инспекция Scope (Local, Closure, Global), Watch, Call Stack, брейкпоинты, интерактивная консоль Debug REPL, оперативный AI-анализ исключений локальным ИИ и откат чекпоинтов.
- 📥 [SCR-11: Каталог и загрузчик моделей (Model Hub)](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) — Полноразмерные ASCII-схемы витрины проверенных моделей Hugging Face (Qwen 2.5 Coder, DeepSeek, nomic-embed-text), аппаратного калькулятора совместимости VRAM под AMD RX 580 (8 ГБ), защищенного менеджера докачки с Air-Gapped Shield, верификации SHA-256 и Drag & Drop локальных GGUF-файлов.
- 🧩 [SCR-12: Менеджер расширений и плагинов (Plugin Manager)](file:///k:/New%20project%20IDE/docs/Screens/SCR-12-plugin-manager.md) — Полноразмерные ASCII-схемы автономного центра расширений (боковая панель + вкладка деталей в Monaco Editor), 100% оффлайн-импорт пакетов `.vsix` и папок, песочница и аудит прав Air-Gapped Shield (Zero Silent Permissions), управление языковыми LSP-серверами, темами оформления, AI-навыками (@triz, @test) и локальными MCP-сайдкарами, авто-снимок чекпоинта перед установкой для безопасного отката `Ctrl+Alt+Z`.
- 🪄 [SCR-13: Мастер создания нового проекта по шаблонам](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md) — Полноразмерные ASCII-схемы пошагового визарда создания проектов (React 19, Tauri v2, Rust CLI, Python FastAPI, Blank), 100% оффлайн-шаблоны, конфигурация Git, создание стартового снимка безопасности CP-000 в SCR-04, киллер-опция «AI Project Kickstart» на базе Qwen2.5-Coder-7B (~30 т/с на RX 580) и авто-векторизация в sqlite-vec.

### 4. Реестр фич и функциональных модулей (Features Registry)
- 📦 [Features README.md](file:///k:/New%20project%20IDE/docs/Features/README.md) — Матрица прослеживаемости Road Map 3.0, спецификации фич и детальные контракты данных.
  - 🕒 [FEAT-001: Менеджер недавних проектов](file:///k:/New%20project%20IDE/docs/Features/FEAT-001-recent-projects/README.md) (экран SCR-01).
  - ⚡ [FEAT-002: Аппаратный статус-монитор и автозагрузка AI](file:///k:/New%20project%20IDE/docs/Features/FEAT-002-hardware-status-monitor/README.md) (Киллер-фича №1, экран SCR-01).
  - 🚀 [FEAT-003: Панель быстрых действий запуска](file:///k:/New%20project%20IDE/docs/Features/FEAT-003-quick-start-launcher/README.md) (экран SCR-01).
  - 🛡️ [FEAT-004: Виджет сетевой изоляции Air-Gapped Shield](file:///k:/New%20project%20IDE/docs/Features/FEAT-004-air-gapped-shield-widget/README.md) (Киллер-фича №3, экран SCR-01).
  - ⏱️ [FEAT-005: Движок создания атомарных снимков](file:///k:/New%20project%20IDE/docs/Features/FEAT-005-atomic-snapshot-engine/README.md) (Киллер-фича №4, экраны SCR-02 / SCR-04).

### 5. Дизайн-система и визуальный стиль (UI & Design System)
- 🎨 [DESIGN_SYSTEM.md](file:///k:/New%20project%20IDE/docs/Design/DESIGN_SYSTEM.md) — Главная спецификация дизайн-системы «Bright & Balanced Dark» (13 разделов: OKLCH-палитра, типографика Unbounded/Manrope/JetBrains Mono, шкала скруглений и теней, сетка 4px/8px, состояния компонентов по Road Map 3.0, антипаттерны, мастер-реестр CSS переменных).
- 📋 [Design README.md](file:///k:/New%20project%20IDE/docs/Design/README.md) — Обзор раздела дизайна и интерактивного прототипа.
- 💻 [bright-balanced-design-main/](file:///k:/New%20project%20IDE/docs/Design/bright-balanced-design-main) — Интерактивный рабочий прототип интерфейса на React 19 + Tailwind CSS + Lucide Icons.

### 6. Регламенты разработки и агенты
- 🛡️ [AGENTS.md](file:///k:/New%20project%20IDE/AGENTS.md) — Реестр субагентов (Кодер, Ревьюер, Оркестратор), скиллов и правил Road Map 3.0.
- ⚙️ [develop-rules.md](file:///k:/New%20project%20IDE/.agents/rules/develop-rules.md) — NFR-метрики (старт <800 мс, пересчет <35 мс) и Zero Scope Creep.

### 7. Дорожная карта и архитектура реализации (Roadmap & Architecture)
- 📑 [IMPLEMENTATION_PLAN.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md) — Генеральный мастер-план реализации (7 фаз, 42 задачи, 71 фича).
- 🏛️ [Architecture README.md](file:///k:/New%20project%20IDE/docs/Roadmap/Architecture/README.md) — Сквозная архитектура проекта и структура папок (`src-tauri/`, `src/features/`, `bin/`, `tests/`), матрица трассировки задач и IPC-границы.
- 📁 [Roadmap Task Registry](file:///k:/New%20project%20IDE/docs/Roadmap/Task/) — Спецификации всех 42 инженерных задач (TASK-001 .. TASK-042).
