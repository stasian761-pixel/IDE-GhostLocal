# Технический стек: LocalGhost IDE

> **Статус:** ✅ Актуально (v1.0.0 — Фазы 0–5+ + NSIS Release Bundle)  
> **Дата актуализации:** 16 Декабря 2026  
> **Файл спецификации:** `docs/Develop/Stack/stack.md`  
> **Смежные документы:**  
> - 📜 [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) — Продуктовая концепция и 5 киллер-фич  
> - 📦 [Features README.md](file:///k:/New%20project%20IDE/docs/Features/README.md) — Реестр всех 71 фичи и матрица прослеживаемости  
> - 🖥️ [Screens README.md](file:///k:/New%20project%20IDE/docs/Screens/README.md) — Реестр всех 13 экранов интерфейса (SCR-01 .. SCR-13)  
> - 🛡️ [AGENTS.md](file:///k:/New%20project%20IDE/AGENTS.md) — Регламент взаимодействия субагентов и реестр навыков  
> - 📜 [Rules Registry](file:///k:/New%20project%20IDE/Rules/README.md) — Нормативные регламенты 01–14 (Air-Gapped, Hardware, DB, QA, UI, TS, DRY, Pipeline, Rust Core, Tauri IPC, Monaco/xterm, Packaged Release, Complexity, A11y)  
> - 🎯 [Skills Registry](file:///k:/New%20project%20IDE/Skills/README.md) — Реестр специализированных навыков (28 навыков)  
> - 🧭 [COMMAND_GUIDE.md](file:///k:/New%20project%20IDE/Command/COMMAND_GUIDE.md) — Руководство по командам и этапам разработки  

---

## 1. Введение и архитектурные цели

Спецификация технического стека **LocalGhost IDE** сформирована в строгом соответствии с нормативными требованиями **Road Map 3.0**, продуктовой концепцией, зафиксированной в [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md), и детальными требованиями всех **71 функционального модуля ([FEAT-SCR01-001](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-001-recent-projects/README.md) .. [FEAT-SCR13-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-026-project-deployment-orchestrator-finalizer/README.md))**, реализуемых на **13 экранах интерфейса (SCR-01 .. SCR-13)**.

Спецификация гарантирует согласованность всех уровней приложения: от аппаратного взаимодействия с графическим процессором и Win32 API до реактивного интерфейса, многопоточного индексатора и локального контура искусственного интеллекта.

### Ключевые архитектурные инварианты:
1. **100% Offline-First & Air-Gapped изоляция:** Полный запрет на исходящие сокеты во внешнюю сеть в критическом контуре. Весь AI-инференс (`llama-server.exe` Vulkan + Multi-LoRA), эмбеддинги, векторная память, отладка и аудит плагинов функционируют строго на локальном хосте `127.0.0.1`. Контролируемые исключения работают только через **Explicit Multi-Gateway** с явным согласием пользователя и Windows DPAPI: загрузка моделей/конфигов с Hugging Face ([FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md)), синхронизация Git ([FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md)), веб-поиск Tavily/Web Reader и SSH VPS.
2. **Экстремальная легковесность оболочки (Zero Bloat):** Полный отказ от ресурсоемкого Electron в пользу **Tauri v2 (Rust)** + **Vite 6 `manualChunks`** (`vendor-monaco`, `vendor-xterm`, `vendor-icons`, `vendor-react`) и релизного NSIS-инсталлятора `LocalGhost IDE_1.0.0_x64-setup.exe` (`24.10 MiB`). Потребление памяти оболочкой составляет **40–80 МБ ОЗУ**, а кэш пула SQLite ограничен `6 × 32 МБ`.
3. **Аппаратная оптимизация под целевой профиль железа:**
   - **GPU:** AMD Radeon RX 580 (8 ГБ GDDR5, архитектура Polaris / GCN 4.0, Vulkan 1.3). Инференс через **llama.cpp Vulkan backend** (без устаревшего или отсутствующего на Windows ROCm). Скорость генерации: **25–35 токенов/сек**.
   - **CPU:** Intel Xeon E5-2630 v4 (10 ядер / 20 потоков, архитектура Broadwell-EP, инструкции AVX2 + FMA3). Распараллеливание задач нечеткого поиска, криптографии и эмбеддингов на 10 физических ядрах через `rayon`. Сборка бинарников строго с AVX2 (без AVX-512 для исключения сбоя `STATUS_ILLEGAL_INSTRUCTION`).
   - **RAM:** 24 ГБ DDR4. Достаточно для одновременной работы Windows, IDE, контекстного кэша 16k–32k токенов и векторной базы `sqlite-vec`.

---

## 2. Общая многоуровневая архитектура системы

```text
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                ПОЛЬЗОВАТЕЛЬСКИЙ ИНТЕРФЕЙС (UI)                         │
│  React 19 + TypeScript 5.x + Tailwind CSS + Lucide Icons + Radix UI Primitives        │
│  Zustand Store + Monaco Editor Core (с DiffView & Decorations) + @xterm/xterm Canvas   │
│  Split Panes (react-resizable-panels) + Virtualized Lists (@tanstack/react-virtual)   │
│  Hotkeys Manager (react-hotkeys-hook) + Markdown (react-markdown + Shiki) + Sonner     │
│  (13 экранов: Welcome, Workspace, Setup, Checkpoints, Auto-Tuner, Memory, Git, DAP...) │
└───────────────────────────────────────────┬────────────────────────────────────────────┘
                                            │ Tauri IPC (Commands / Events / Streaming)
┌───────────────────────────────────────────▼────────────────────────────────────────────┐
│                       DESKTOP SHELL & RUNTIME (Rust Core Engine)                       │
│ ┌───────────────────────┐ ┌──────────────────────────┐ ┌─────────────────────────────┐ │
│ │ Hardware Auto-Tuner   │ │ Air-Gapped Shield Gate   │ │ PTY Terminal Engine         │ │
│ │ (Vulkan API/sysinfo)  │ │ (Socket Guard 127.0.0.1) │ │ (portable-pty ConPTY Win10) │ │
│ └───────────────────────┘ └──────────────────────────┘ └─────────────────────────────┘ │
│ ┌───────────────────────┐ ┌──────────────────────────┐ ┌─────────────────────────────┐ │
│ │ Native Git Engine     │ │ Atomic Checkpoint Engine │ │ Fast Nucleo Matcher         │ │
│ │ (git2 / libgit2)      │ │ (zstd lvl 3 + similar)   │ │ (nucleo + ignore + rayon)   │ │
│ └───────────────────────┘ └──────────────────────────┘ └─────────────────────────────┘ │
│ ┌───────────────────────┐ ┌──────────────────────────┐ ┌─────────────────────────────┐ │
│ │ Win32 Job Supervisor  │ │ Resumable Downloader     │ │ VSIX & Templates Engine     │ │
│ │ (windows-sys JobObj)  │ │ (tokio + reqwest HTTP-R) │ │ (zip + tar.zst unpacker)    │ │
│ └───────────────────────┘ └──────────────────────────┘ └─────────────────────────────┘ │
│ ┌───────────────────────┐ ┌──────────────────────────┐ ┌─────────────────────────────┐ │
│ │ Vector AST Engine     │ │ SIMD SHA-256 Verifier    │ │ GGUF v3 Binary Parser       │ │
│ │ (tree-sitter grammars)│ │ (sha2 AVX2 Xeon crypto)  │ │ (byteorder fast metadata)   │ │
│ └───────────────────────┘ └──────────────────────────┘ └─────────────────────────────┘ │
└───────────────────────────────┬───────────────────────────┬────────────────────────────┘
                                │ Local HTTP/SSE            │ Direct SQLite WAL / FS
┌───────────────────────────────▼───────────┐ ┌─────────────▼────────────────────────────┐
│           AI INFERENCE SIDECAR            │ │               LOCAL STORAGE              │
│  llama-server.exe (Vulkan Build)          │ │  • SQLite 3.46+ via rusqlite (WAL mode)  │
│  • Qwen2.5-Coder-7B-Instruct (Q5_K_M)     │ │  • sqlite-vec (Векторный RAG-индекс)     │
│  • nomic-embed-text-v1.5 (Q8_0 на CPU)    │ │  • project.db (Чекпоинты, чат, RAG)    │
│  • Flash Attention + KV Cache (q8_0)      │ │  • learned_rules.json (База знаний)      │
│  • tokenizers (Hugging Face BPE Qwen)     │ │  • launch.json / settings.json (Схемы)   │
└───────────────────────────────────────────┘ └──────────────────────────────────────────┘
```

---

## 3. Полная матрица утвержденного технического стека

### 3.1. Системное ядро и нативный слой (Desktop & Native Shell — Rust Core)

| Компонент / Крейт | Точная версия | Назначение в проекте | Связанные фичи / Обоснование выбора |
| :--- | :--- | :--- | :--- |
| **`tauri`** | `^2.1.0` | Нативная Windows-оболочка (WebView2 + Rust) | Потребляет ~50 МБ RAM против ~1.5 ГБ у Electron. Прямой доступ к API ОС через Rust без Node.js. |
| **`rustc`** | `1.82+` (2021) | Системное ядро IDE: память, файлы, безопасность | Максимальная скорость, отсутствие пауз сборщика мусора (Zero GC), надежность типов. |
| **`tokio`** | `^1.40.0` (`full`) | Асинхронный рантайм ввода-вывода | Многопоточный загрузчик весов [FEAT-SCR11-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-025-resumable-chunk-downloader/README.md), Stdio MCP-каналы [FEAT-SCR12-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-025-ai-skills-mcp-manager/README.md) и PTY IPC. |
| **`portable-pty`** | `^0.8.0` | Управление псевдотерминалами Windows | Поддержка ConPTY (Windows 10/11) для запуска PowerShell 7 и cmd.exe в [FEAT-SCR02-009](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-009-on-demand-pty-terminal/README.md). |
| **`sysinfo`** | `^0.31.0` | Мониторинг VRAM, CPU, RAM и процессов | Сбор аппаратных метрик железа раз в 1 с без нагрузки на CPU для статус-бара [FEAT-SCR02-010](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-010-hardware-telemetry-bar/README.md). |
| **`similar`** | `^2.6.0` | Высокопроизводительный движок Diff & Patch | Расчет построчных различий «Было / Стало» в ядре Rust для [FEAT-SCR02-007](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-007-split-diff-viewer/README.md) и [FEAT-SCR04-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-008-atomic-rollback-safe-undo/README.md). |
| **`git2`** | `^0.19.0` | Нативный доступ к Git-репозиторию (libgit2) | [FEAT-SCR09-017](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-017-native-git-staging-manager/README.md), [FEAT-SCR09-019](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-019-commit-graph-branch-navigator/README.md), [FEAT-SCR09-020](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-020-ai-merge-conflict-resolver/README.md). Опрос статусов $<25$ мс, Hunk Staging, топологический обход `Revwalk`, 3-Way Merge. |
| **`zstd`** | `^0.13.0` | Потоковое сжатие Zstandard (Level 3) | Сжатие BLOB-снимков за $<20$ мс в [FEAT-SCR04-005](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-005-atomic-snapshot-engine/README.md) и распаковка шаблонов проектов в [FEAT-SCR13-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-023-offline-project-templates-engine/README.md). |
| **`tar`** | `^0.4.42` | Потоковая распаковка POSIX tar-архивов | Мгновенная распаковка шаблонов проектов `tar.zst` ($<200$ мс) без временных файлов на диске ([FEAT-SCR13-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-023-offline-project-templates-engine/README.md)). |
| **`zip`** | `^2.2.0` | Распаковка ZIP-архивов расширений VSIX | Извлечение `extension/package.json` и кода плагинов в оффлайн-установщике [FEAT-SCR12-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-023-offline-vsix-installer-shield-audit/README.md). |
| **`nucleo-matcher`** | `^0.3.1` | Высокоскоростной нечеткий матчинг (Fuzzy) | Поиск файлов за $<2$ мс в командной палитре [FEAT-SCR08-018](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR08-018-nucleo-fuzzy-file-matcher/README.md) и настройках [FEAT-SCR07-013](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-013-settings-fuzzy-search-navigator/README.md). |
| **`ignore`** | `^0.4.23` | Обход дерева файлов с учетом `.gitignore` | Рекурсивный `WalkBuilder` из ripgrep для быстрого построения RAM-кэша путей без мусора (`node_modules`, `.git`). |
| **`rayon`** | `^1.10.0` | Параллельные итераторы данных на CPU | Распараллеливание поиска Nucleo и криптографических проверок по 10 физическим ядрам процессора Xeon. |
| **`notify-debouncer-mini`** | `^0.4.1` | Файловый вотчер с дебаунсингом событий | Отслеживание изменений файлов на диске без шторма событий и избыточных перерисовок UI. |
| **`windows-sys`** | `^0.59.0` | Низкоуровневые системные вызовы Win32 API | `JobObject` (защита от зомби-процессов LSP/DAP/llama), `MoveFileExW` (атомарный откат файлов $<80$ мс), `GetProcessMemoryInfo`. |
| **`reqwest`** | `^0.12.0` (`stream`, `rustls-tls`) | Асинхронный HTTP-клиент с поддержкой Range | Многопоточная докачка чанков весов с Hugging Face через Air-Gapped шлюз [FEAT-SCR11-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-025-resumable-chunk-downloader/README.md). |
| **`sha2`** + **`subtle`** | `^0.10.8` / `^2.6.1` | Криптографический SIMD-хэшер SHA-256 | Верификация весов со скоростью $\ge 220$ МБ/с на AVX2 ([FEAT-SCR11-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-026-sha256-integrity-verifier/README.md)) и тайминг-безопасное сравнение хэшей `ConstantTimeEq`. |
| **`byteorder`** | `^1.5.0` | Чтение Little-Endian бинарных структур | Парсинг заголовка GGUF v3 и чтение метаданных модели ($<20$ мс) без загрузки весов в ОЗУ ([FEAT-SCR11-027](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-027-local-model-storage-inspector/README.md)). |
| **`tokenizers`** | `^0.20.0` | Нативная BPE-токенизация Hugging Face | Точный подсчет токенов Qwen2.5 (словарь 152k токенов) для RAG-инспектора и калькулятора контекста [FEAT-SCR06-013](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-013-rag-inspector-context-estimator/README.md). |
| **`tree-sitter`** + grammars | `^0.23.0` | Семантический синтаксический разбор AST | Разрезание кода по границам функций и классов для RAG-памяти ([FEAT-SCR06-012](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-012-vector-ast-knowledge-engine/README.md)). Грамматики: TS, JS, Rust, Python. |
| **`schemars`** + **`serde_json`** | `^0.8.21` / `^1.0.130` | Валидация JSON-схем и сериализация | Валидация параметров MCP-инструментов ([FEAT-SCR12-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-025-ai-skills-mcp-manager/README.md)) и манифестов `skill.json` до исполнения. |
| **`regex`** | `^1.11.0` | Высокоскоростной движок регулярных выражений | Скан скриптов VSIX на сокеты ([FEAT-SCR12-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-023-offline-vsix-installer-shield-audit/README.md)) и Pre-Commit скан паролей и API-токенов ([FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md)). |

---

### 3.2. Пользовательский интерфейс (Frontend Layer — React 19 Ecosystem)

| Компонент / Пакет | Точная версия | Назначение в проекте | Связанные фичи / Обоснование выбора |
| :--- | :--- | :--- | :--- |
| **React 19** | `^19.0.0` | Реактивное ядро пользовательского интерфейса | Стандарт фронтенд-разработки, поддержка современных Action Hooks, оптимизированный рендеринг без лишних перерисовок. |
| **TypeScript** | `^5.6.0` | Строгая статическая типизация интерфейса | Полный запрет типа `any` согласно [typescript-expo-agent-rules.md](file:///k:/New%20project%20IDE/.agents/rules/typescript-expo-agent-rules.md). Дискриминантные объединения DTO. |
| **Vite** | `^6.0.0` | Быстрый Dev-сервер и бандлер ES-модулей | Мгновенный старт сборки ($<300$ мс), нативная поддержка ES-модулей, бесшовная интеграция с Tauri CLI v2. |
| **Tailwind CSS** | `^3.4.0` | Утилитарная верстка и дизайн-система | Zero CSS runtime overhead, профессиональная темная IDE-тема (Frosted Glass), эргономичные токены. |
| **Zustand** | `^5.0.0` | Глобальный стейт-менеджер UI | Вес ~1 КБ, нулевой бойлерплейт, высокая скорость, подписка вне компонентов React на стриминг токенов SSE и PTY-данные. |
| **Radix UI Primitives** | Latest Stable | Контекстные меню, модалки, тултипы, аккордеоны | Headless доступность (WAI-ARIA), управление клавиатурным фокусом (Focus Trap в [FEAT-SCR08-017](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR08-017-quick-open-overlay-focus-engine/README.md)). |
| **`@monaco-editor/react`** | `^4.6.0` | Центральный редактор кода и Diff View | Движок VS Code в WebView. Поддержка подсветки, миникарты, мультикурсоров, `DiffEditor` и декораций Ghost Values ([FEAT-SCR10-019](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-019-scope-ghost-values-watch-inspector/README.md)). |
| **`react-resizable-panels`** | `^2.1.0` | Сплит-панели рабочего пространства IDE | Плавный ресайзинг 4 зон экрана [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) (дерево, редактор, чат субагентов, терминал) с сохранением пропорций в хранилище. |
| **`@tanstack/react-virtual`** | `^3.10.0` | Виртуализация длинных списков (60 FPS) | Скролл 50k+ файлов в Quick Open ([FEAT-SCR08-018](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR08-018-nucleo-fuzzy-file-matcher/README.md)), таймлайна чекпоинтов ([FEAT-SCR04-006](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-006-checkpoint-timeline-inspector/README.md)) и графа коммитов Git ([FEAT-SCR09-019](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-019-commit-graph-branch-navigator/README.md)). |
| **`@xterm/xterm`** | `^5.5.0` | Фронтенд-компонент терминала | Официальный эмулятор терминала (стандарт VS Code), Canvas/WebGL-рендеринг в [FEAT-SCR02-009](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-009-on-demand-pty-terminal/README.md). |
| **`@xterm/addon-fit`** | `^0.8.0` | Автоподгонка размеров терминала | Динамически масштабирует колонки и строки xterm при ресайзе нижней панели терминала. |
| **`@xterm/addon-webgl`** | `^0.16.0` | Аппаратное ускорение рендеринга PTY | Рендеринг символов терминала через WebGL на графическом процессоре RX 580 без нагрузки на CPU. |
| **`react-hotkeys-hook`** | `^4.6.0` | Диспетчер глобальных и контекстных хоткеев | Перехват `Ctrl+K`, `Ctrl+P`, `Ctrl+Shift+P`, `Ctrl+Alt+Z`, `F5..F11` ([FEAT-SCR07-014](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-014-keybindings-conflict-resolver/README.md)) с изоляцией от текстовых инпутов. |
| **`react-markdown`** + **`shiki`** | `^9.0.0` / `^1.22.0` | Форматирование Markdown и подсветка кода | Рендеринг структурированных ответов субагентов в чате [FEAT-SCR02-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/README.md) и описаний плагинов [FEAT-SCR12-022](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-022-dual-panel-extension-navigator/README.md). |
| **`sonner`** | `^1.7.0` | Легковесные Toast-нотификации | Информирование о снимках (*«Создан снимок #CHK-042 [Отменить]»*), статусах Git и предупреждениях Shield. |
| **`zod`** | `^3.23.0` | Валидация контрактов и схем форм | Проверка параметров визарда создания проектов ([FEAT-SCR13-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-024-project-configurator-path-collision-resolver/README.md)) и настроек `settings.json` ([FEAT-SCR07-015](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-015-dual-settings-monaco-json-editor/README.md)). |
| **Lucide React** | `^0.460.0` | Векторные SVG-иконки интерфейса | Минималистичные иконки файлов, состояний сетевого щита, терминала и отладчика. |

---

### 3.3. Данные, векторная память и AI Sidecar

| Компонент / Модуль | Точная версия / Формат | Назначение в проекте | Обоснование выбора и преимущества |
| :--- | :--- | :--- | :--- |
| **`llama-server.exe`** | Release `b4000+` (Vulkan Build) | Локальный инференс LLM и эмбеддингов | Единственный стабильный высокопроизводительный движок для AMD Polaris на Windows. Дает 25–35 токенов/сек на RX 580 (8GB). |
| **SQLite 3 via `rusqlite`** | `^0.32.0` (bundled SQLite) | Персистентность настроек, истории и чекпоинтов | 100% Offline, нулевая конфигурация, режим WAL (Write-Ahead Logging), многопоточное неблокирующее чтение. |
| **`sqlite-vec`** | `^0.1.3` | Хранение и быстрый KNN-поиск эмбеддингов | Локальное C/Rust расширение для SQLite. Быстрее и проще внешних сервисов (Chroma/Qdrant), хранится в файле `<project_root>\.localghost\project.db`. |
| **Qwen2.5-Coder-7B-Instruct** | GGUF (базовый `Q4_K_M`, опционально `Q5_K_M`) | Генерация кода, рефакторинг, ревью, чат | SOTA-модель до 14B параметров. Размер ~4.4 ГБ (Q4_K_M), полностью помещается в 8 ГБ VRAM карты RX 580 вместе с KV-кэшем и DWM с безопасным буфером 20%. |
| **nomic-embed-text-v1.5** | GGUF (`Q8_0` / `FP16`) | Векторизация файлов проекта и правил | Размер всего ~270 МБ. Запускается на CPU Xeon с AVX2 ускорением, потребляя 0 МБ VRAM графического процессора. |

---

### 3.4. Инструменты контроля качества, тестирования и сборки (Road Map 3.0)

| Инструмент | Версия | Назначение | Обоснование по Road Map 3.0 |
| :--- | :--- | :--- | :--- |
| **`Vitest`** | `^3.0.0` | Тестовый раннер UI и бизнес-логики | Быстрый параллельный запуск модульных тестов TypeScript, полная совместимость с конфигурацией Vite. |
| **`@testing-library/react`** | `^16.0.0` | Интеграционное тестирование компонентов | Тестирование состояний экранов по матрице UI State Matrix (*idle, loading, error, success*). |
| **`@testing-library/user-event`**| `^14.5.0` | Симуляция действий пользователя | Проверка клавиатурной навигации в оверлеях и визардах с соблюдением Focus Trap. |
| **`jsdom`** | `^25.0.0` | Эмуляция DOM в тестовой среде | Изоляция тестов Vitest без запуска тяжелого браузера. |
| **`cargo test`** | Built-in | Тестирование системного ядра Rust | Проверка безопасности памяти, сетевых сокетов Shield, распаковки zstd и отката файлов. |
| **`tempfile`** (Rust) | `^3.13.0` | Изолированные тестовые директории | Безопасное тестирование файловых транзакций отката `MoveFileExW` и распаковки шаблонов. |
| **`Biome`** | `^1.9.0` | Линтер и форматтер фронтенда | Замена ESLint/Prettier: форматирование и проверка типов за $<50$ мс, строгий запрет `any`. |

---

## 4. Расчет аппаратного бюджета ресурсов (Hardware Budget)

### 4.1. Видеопамять GPU (AMD Radeon RX 580 8192 MB VRAM)
```text
┌────────────────────────────────────────────────────────┬──────────────┐
│ Статья расхода памяти VRAM                             │ Объем VRAM   │
├────────────────────────────────────────────────────────┼──────────────┤
│ Базовый резерв Windows DWM / Дисплейный буфер (1080p) │ ~450 МБ      │
│ Веса модели Qwen2.5-Coder-7B-Instruct (Q5_K_M, 28 слоев)│ ~5 150 МБ    │
│ Контекстный кэш KV (Flash Attention, q8_0, 16k context)│ ~1 400 МБ    │
│ Рабочие буферы вычислений Vulkan Compute               │ ~500 МБ      │
├────────────────────────────────────────────────────────┼──────────────┤
│ ИТОГО VRAM ИСПОЛЬЗУЕТСЯ:                               │ ~7 500 МБ    │
│ ЗАПАС СВОБОДНОЙ VRAM (Защита от Out-Of-Memory crash):  │ ~692 МБ (8%) │
└────────────────────────────────────────────────────────┴──────────────┘
```

> **Вывод:** Модель `Qwen2.5-Coder-7B (Q5_K_M)` оффлоадится в видеопамять RX 580 на 100% со всеми слоями (`-ngl 99`), что гарантирует максимальную скорость инференса **25–35 токенов/сек** без падения производительности на шину PCIe.

### 4.2. Оперативная память RAM (24 576 MB)
```text
┌────────────────────────────────────────────────────────┬──────────────┐
│ Статья расхода системной ОЗУ (RAM)                     │ Объем RAM    │
├────────────────────────────────────────────────────────┼──────────────┤
│ Операционная система Windows 10/11 x64                 │ ~3 500 МБ    │
│ LocalGhost IDE (Tauri v2 + WebView2 UI)                │ ~80 МБ       │
│ Модель эмбеддингов nomic-embed-text-v1.5 (в ОЗУ CPU)   │ ~300 МБ      │
│ Индекс векторов проекта (sqlite-vec cache в RAM)       │ ~200 МБ      │
│ RAM-кэш путей проекта (nucleo-matcher на 50k файлов)   │ ~15 МБ       │
│ Процессы LSP/DAP под контролем Win32 JobObject         │ ~1 500 МБ    │
│ Запас под компиляторы пользователя (Rust/Node/Python)  │ ~6 000 МБ    │
│ Резерв под системный дисковый кэш ОС                   │ ~4 000 МБ    │
├────────────────────────────────────────────────────────┼──────────────┤
│ ИТОГО ОЗУ В ПИКЕ:                                      │ ~15 595 МБ   │
│ СВОБОДНЫЙ БУФЕР ОЗУ:                                   │ ~8 981 МБ    │
└────────────────────────────────────────────────────────┴──────────────┘
```

---

## 5. Сетевой контур и протокол Air-Gapped изоляции

1. **Air-Gapped Shield (Киллер-фича №3):**
   - Нативное ядро Tauri на Rust физически изолировано: приложению запрещено открывать сокеты во внешнюю сеть.
   - Разрешенный сетевой интерфейс для внутреннего обмена: строго `loopback` (`127.0.0.1`).
   - `llama-server.exe` запускается как изолированный дочерний процесс (`std::process::Command` в Win32 Job Object) с привязкой к порту на `127.0.0.1` со случайно сгенерированным сессионным API-токеном в заголовке `Authorization: Bearer <LOCAL_SECRET>`.
2. **Контролируемый шлюз Model Hub ([FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md)):**
   - Докачка моделей с Hugging Face осуществляется исключительно по явному согласию пользователя через доверенный whitelist доменов (`huggingface.co`, `cdn-lfs.huggingface.co`).
   - Соединение закрывается немедленно после завершения загрузки и подтверждения хэша SHA-256.
3. **Безопасность удаленного Git ([FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md)):**
   - Перед любой операцией `git push` или коммитом модуль выполняет регулярный статический скан файлов на предмет утекших секретов и API-ключей.

---

## 6. Чеклист соответствия стандартам Road Map 3.0

- [x] **Top-Down соответствие:** Стек на 100% закрывает потребности всех 71 фичи из [Features README.md](file:///k:/New%20project%20IDE/docs/Features/README.md) и всех 13 экранов из [Screens README.md](file:///k:/New%20project%20IDE/docs/Screens/README.md).
- [x] **Hardware Feasibility:** Расчет VRAM/RAM доказал стабильную работу на связке AMD RX 580 (8GB) + Xeon E5-2630 v4 без риска OOM.
- [x] **Air-Gapped Security:** Исключены сторонние облачные SDK и неконтролируемая телеметрия.
- [x] **Zero Untested Code:** Предусмотрена тестовая инфраструктура (Vitest, Testing Library, JSDOM, `cargo test`, `tempfile`).
- [x] **Замыкание зависимостей:** Утверждены все библиотеки для Git (`git2`), сжатия (`zstd`, `tar`, `zip`), быстрого поиска (`nucleo-matcher`, `ignore`, `rayon`), Win32 API (`windows-sys`), токенизации (`tokenizers`), сплит-панелей (`react-resizable-panels`) и виртуализации (`@tanstack/react-virtual`).
