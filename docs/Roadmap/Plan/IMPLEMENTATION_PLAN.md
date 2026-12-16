# Генеральный план реализации функционала LocalGhost IDE (Implementation Plan)

> **Статус документа:** 📋 УТВЕРЖДЕНО (Gate C1 — Baseline Architecture / Road Map 3.0)  
> **Дата:** Декабрь 2026  
> **Методология разработки:** Road Map 3.0 (Нормативная операционная система проекта)  
> **Архитектурный стандарт:** 100% Offline-First / Air-Gapped Desktop IDE  
> **Целевая аппаратная платформа:**  
> - **GPU:** AMD Radeon RX 580 (8192 MB GDDR5, архитектура Polaris / GCN 4.0, 2304 потоковых процессора, 256-bit шина, Vulkan 1.3).  
> - **CPU:** Intel Xeon E5-2630 v4 (10 физических ядер / 20 потоков Broadwell-EP, 2.20–3.10 GHz, 25MB L3 кэш, набор инструкций AVX2 + FMA3, 85W TDP).  
> - **RAM:** 24 GB DDR4 ECC Registered (четырехканальный режим, пропускная способность ~55–65 ГБ/с).  
> - **Storage:** Высокоскоростной SSD NVMe (PCIe 3.0 x4, скорость чтения/записи $\ge 2000$ МБ/с).  
> - **ОС:** Microsoft Windows 10/11 x64 (с поддержкой нативного ConPTY и WebView2).  

---

## 1. Концепция продукта и 5 Киллер-Фич

**LocalGhost IDE** — автономная настольная среда разработки со встроенным локальным AI-агентом, созданная для бескомпромиссной защиты интеллектуальной собственности и коммерческой тайны при разработке ПО.

```
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                               5 КИЛЛЕР-ФИЧ LOCALGHOST IDE (MUST-HAVE V1)                         │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ⚡ КИЛЛЕР-ФИЧА №1: Hardware Auto-Tuner & Vulkan Polaris Engine                                   │
│    Автоматический подбор конфигурации инференса для AMD RX 580 (8GB VRAM) через Vulkan Compute; │
│    полный оффлоад 28 слоев Qwen2.5-Coder-7B Q5_K_M; выдача 25–35 токенов/сек без OOM.           │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ 🧠 КИЛЛЕР-ФИЧА №2: Active Adaptive Memory & Continuous Learning                                  │
│    Эпизодическая память (learned_rules.json) + локальный семантический векторный поиск          │
│    (sqlite-vec, 768d, nomic-embed-text-v1.5) на процессоре Xeon (AVX2, 0 MB VRAM оверхед).      │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ 🛡️ КИЛЛЕР-ФИЧА №3: Local Ghost Shield & Air-Gapped Network Guard                                 │
│    100% физическая сетевая изоляция рабочего контура (строго loopback 127.0.0.1); аппаратный     │
│    сокетовый файрвол в ядре Rust с единственными контролируемыми шлюзами для Model Hub и Git.    │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ⏱️ КИЛЛЕР-ФИЧА №4: Atomic Checkpoint & Instant Rollback Engine                                   │
│    Локальная машина времени: мгновенное сохранение снимков затронутых файлов (Zstd lvl 3 в      │
│    SQLite) перед любым действием агента; безопасный откат кодовой базы по Ctrl+Alt+Z (<80 мс).  │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ 👥 КИЛЛЕР-ФИЧА №5: Subagent Pair Pipeline («Кодер + Ревьюер»)                                   │
│    Автономный тандем локальных субагентов: «Кодер» пишет код и юнит-тесты Vitest, «Ревьюер»     │
│    выполняет статический анализ типов и запускает тесты до показа диффа пользователю.            │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Нормативные правила разработки (Road Map 3.0 Operating System)

В соответствии с правилами проекта разработка подчиняется жестким инженерным инвариантам:
1. **Ни строчки кода без тестов (Zero Untested Code):** Любая логика обязана сопровождаться юнит-тестами (Vitest для UI/логики и Rust `#[test]` для нативного ядра).
2. **Конвейер субагентов:** Задачи не закрываются без вердикта `✅ REVIEW PASSED` от независимого субагента-ревьюера.
3. **Запрет молчаливых подмен (No Silent Fallback):** Запрещено заменять реальный локальный Vulkan-инференс заглушками, векторную базу — простым key-value словарем, а реальные системные процессы — статическими mock-данными.
4. **Машина состояний задач:**
   `NOT_STARTED` → `IN_DESIGN` → `RISK_SPIKE` → `IMPLEMENTED_UNVERIFIED` → `DEV_VERIFIED` → `PACKAGED_VERIFIED` → `USER_ACCEPTED`.
5. **Packaged App Verification:** Работа функционала в режиме `npm run dev` не является доказательством готовности. Окончательная верификация проводится исключительно в собранном бинарнике (`.exe` / NSIS installer) на целевом стенде без подключения к интернету.

---

## 3. Сводная фазовая структура дорожной карты

> **Текущий статус реализации (16 Декабря 2026 — ветка `phase-5` → `main`):**
> - **Фазы 0–5+ (`TASK-001..TASK-041`, `TASK-043`, `TASK-044`):** **43 / 44 задач переведены в `✅ DEV_VERIFIED`** (**`Ecosystem Gate PASSED`**), включая:
>   - **Antigravity 2.0 Agentic Window UI Shell** (`AgenticLeftSidebar`, `AgenticAuxPane`, `ReviewChangesPanel`, выдвижные шторки Monaco/Git/Debugger, вертикальная миникарта чекпоинтов, голубые чипы `/команд` и цитат, сохранение всех 5 цветовых схем);
>   - **Multi-LoRA & Converter (`TASK-043` + `TASK-044`)**: таблица `model_lora_adapters`, Windows-safe `--lora` + `POST /lora-adapters`, встроенный конвертер PEFT `.safetensors` → `.gguf` (`lora_converter.rs`, `ModelLoraSection.tsx`, `LoraConverterPanel.tsx`) и локальный QLoRA-экспортер (`scripts/lora/`);
>   - **Qwythos-9B-v2 Optimization, 2-Pass Deep Agent & Tools**: `--cache-ram 4096`, `--reasoning-format deepseek`, `--spec-type ngram-simple`, `<move_file>`, `<read_file_lines>`, `<grep_search>`, `RepoMap`, Self-Verification Guard, Few-Shot Adaptive Memory;
>   - **Tavily Web Search API + DPAPI & SSH VPS Explicit Gateway**: безопасный веб-поиск с Air-Gapped Consent (`web_gateway.rs`, `dpapi.rs`) и управление VPS-профилями (`ssh_vps.rs`, `SshServersModal.tsx`).
> - **Фаза 6 (`TASK-042` — `🟡 PACKAGED_BUILT_PENDING_UAT`):** релизный NSIS-инсталлятор **`LocalGhost IDE_1.0.0_x64-setup.exe`** (`24.10 MiB`, SHA-256 зафиксирован в [RELEASE_VERIFICATION_REPORT.md](file:///k:/New%20project%20IDE/docs/Roadmap/RELEASE_VERIFICATION_REPORT.md)) собран с `bin/llama-server.exe` Vulkan; устранены последние `std::env::current_dir()` (Правило 12); `cargo clippy -- -D warnings` — 0 warnings, `cargo test --lib` — **143/143 PASS**, `pnpm build` — PASS. Ожидается финальная пользовательская приёмка (`USER_ACCEPTED`).

Весь объем функционала (71 фича на 13 экранах) сгруппирован в **7 последовательных фаз реализации**:

```mermaid
flowchart TD
    P0["🏁 Фаза 0: Risk-First Technical Spikes & Core Foundation\n(Ядро Tauri v2, Vulkan Sidecar, Shield, SQLite WAL, PTY)"]
    P1["⚙️ Фаза 1: Setup Wizard & Hardware Auto-Tuning\n(SCR-03 & SCR-05: Скрининг RX 580, VRAM калькулятор, Smoke-тест)"]
    P2["🖥️ Фаза 2: Core Workspace & Critical Path End-to-End\n(SCR-01, SCR-02, SCR-04: Monaco, Ctrl+K, Split Diff, Чекпоинты, Откат)"]
    P3["🧠 Фаза 3: Active Adaptive Memory & Fast Command Palette\n(SCR-06 & SCR-08: sqlite-vec, Tree-Sitter AST, RAG, Nucleo Matcher)"]
    P4["🛠️ Фаза 4: Developer Workflows: Git GUI & DAP Debugger\n(SCR-09 & SCR-10: libgit2 Staging, 3-Way Merge, DAP Отладка, REPL)"]
    P5["📦 Фаза 5: Settings, Model Hub, Extensions & Project Creation\n(SCR-07, SCR-11, SCR-12, SCR-13: Каскадные настройки, VSIX, Шаблоны)"]
    P6["🚀 Фаза 6: Multi-Screen Integration, Packaged App & Release Gate\n(NSIS Installer, Air-Gapped UAT, Clean Machine Verification)"]

    P0 ==>|"Spike Gate PASSED"| P1
    P1 ==>|"Hardware Gate PASSED"| P2
    P2 ==>|"Critical Path Gate PASSED"| P3
    P3 ==>|"Memory & Navigation Gate PASSED"| P4
    P4 ==>|"DevTools Gate PASSED"| P5
    P5 ==> P6
```

---

## 4. Детализированный реестр фаз и задач реализации

### Фаза 0: Risk-First Technical Spikes & Core Foundation (Фундамент и нативные риски)
> **Главная цель:** Снять ключевые технологические риски взаимодействия с низкоуровневым железом и ОС до написания прикладного UI. Доказать работоспособность Vulkan-инференса на AMD Polaris RX 580, изоляцию сокетов и производительность SQLite WAL.  
> **Контрольные ворота:** `Spike Gate` — **✅ PASSED (Все 5 задач переведены в DEV_VERIFIED, 100% тестов зеленые)**.

| ID задачи | Название задачи | Реализуемые компоненты | Ссылка на спецификацию задачи | Статус |
| :--- | :--- | :--- | :--- | :---: |
| **TASK-001** | Инициализация ядра Tauri v2, Win32 JobObject супервизор, системный трей, IPC мост и базовый каркас React 19 + Tailwind CSS + Lucide | Tauri v2, `windows-sys`, `JobObject`, React 19, Lucide, Tailwind v4 | [TASK-001-tauri-core-shell.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-001-tauri-core-shell.md) | `✅ DEV_VERIFIED` |
| **TASK-002** | Risk-Spike инференса llama-server на AMD Radeon RX 580 (Vulkan 1.3), оффлоад 28 слоев Qwen 2.5 7B Q5_K_M, SSE стриминг (25-35 т/с), аварийный перезапуск | `llama-server.exe`, Vulkan 1.3, SSE клиент, оффлоад слоев, watchdog | [TASK-002-vulkan-sidecar-spike.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-002-vulkan-sidecar-spike.md) | `✅ DEV_VERIFIED` |
| **TASK-003** | Аппаратный сокет-файрвол ядра (loopback 127.0.0.1, перехват внешних соединений, consent gate) | Socket firewall, WinSock hook/filter, 127.0.0.1 guard, HF/Git gate | [TASK-003-air-gapped-network-shield.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-003-air-gapped-network-shield.md) | `✅ DEV_VERIFIED` |
| **TASK-004** | Архитектура консолидированных баз данных: глобальная `app_state.db` и локальная `<project>/.localghost/project.db` (36 таблиц, rusqlite WAL mode, sqlite-vec, zstd) | `rusqlite`, WAL mode, 36 таблиц, `sqlite-vec` extension, `zstd` level 3 | [TASK-004-consolidated-storage-sqlite.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-004-consolidated-storage-sqlite.md) | `✅ DEV_VERIFIED` |
| **TASK-005** | Ядро псевдотерминала на portable-pty (ConPTY Windows 10/11), двухсторонний IPC канал стриминга вывода терминала в xterm.js Canvas | `portable-pty`, ConPTY, `xterm.js`, bidirectional async streaming | [TASK-005-portable-pty-terminal-engine.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-005-portable-pty-terminal-engine.md) | `✅ DEV_VERIFIED` |

---

### Фаза 1: Setup Wizard & Hardware Auto-Tuning (Первичная настройка и профилирование железа)
> **Связанные экраны:** [SCR-03 (Setup Wizard)](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md), [SCR-05 (Auto-Tuner)](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md).  
> **Связанные фичи:** `FEAT-SCR03-005` .. `FEAT-SCR03-009`, `FEAT-SCR05-011` .. `FEAT-SCR05-015`.  
> **Главная цель:** Реализовать Киллер-фичу №1 (Hardware Auto-Tuner): скрининг железа, автоматический расчет безопасных параметров инференса под RX 580 (8GB), превентивный OOM-щит, живой Smoke-бенчмарк и генерацию профиля `hardware_profile.json`.  
> **Контрольные ворота:** `Hardware Gate` (валидация инференса $\ge 25$ т/с на живой RX 580 без падений драйвера).

| ID задачи | Название задачи | Реализуемые фичи | Ссылка на спецификацию задачи | Статус |
| :--- | :--- | :--- | :--- | :---: |
| **TASK-006** | Аппаратный скрининг железа Direct3D/Vulkan (RX 580 8GB VRAM) и Xeon E5-2630 v4 (AVX2), валидация бинарника llama-server.exe | `FEAT-SCR03-006`, `FEAT-SCR05-011`, `FEAT-SCR05-015` | [TASK-006-hardware-audit-vulkan-validator.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-006-hardware-audit-vulkan-validator.md) | `✅ DEV_VERIFIED` |
| **TASK-007** | Селектор моделей, динамический калькулятор VRAM (расчет слоев -ngl, контекстного окна 16k-32k, KV-кэша q8_0) и OOM Shield | `FEAT-SCR03-007`, `FEAT-SCR05-012` | [TASK-007-model-selector-vram-safeguard.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-007-model-selector-vram-safeguard.md) | `✅ DEV_VERIFIED` |
| **TASK-008** | Интерактивный Live Smoke-бенчмарк инференса на живом GPU с замером TTFT, скорости токенов/сек и VRAM телеметрии | `FEAT-SCR03-008`, `FEAT-SCR05-014` | [TASK-008-live-smoke-inference-benchmark.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-008-live-smoke-inference-benchmark.md) | `✅ DEV_VERIFIED` |
| **TASK-009** | Пошаговый контроллер визарда первичной настройки (5 шагов, навигация, валидация) и финализатор аппаратного профиля `hardware_profile.json` | `FEAT-SCR03-005`, `FEAT-SCR03-009` | [TASK-009-wizard-step-controller-finalizer.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-009-wizard-step-controller-finalizer.md) | `✅ DEV_VERIFIED` |
| **TASK-010** | Менеджер локального модельного ряда, регистрация весов GGUF и горячая смена (Hot-Swap) активной модели без перезапуска IDE | `FEAT-SCR05-013` | [TASK-010-model-registry-hot-swap.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-010-model-registry-hot-swap.md) | `✅ DEV_VERIFIED` |

---

### Фаза 2: Core Workspace & Critical Path End-to-End (Главный рабочий сценарий)
> **Связанные экраны:** [SCR-01 (Welcome)](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md), [SCR-02 (Workspace)](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-04 (Checkpoints)](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md).  
> **Связанные фичи:** `FEAT-SCR01-001` .. `FEAT-SCR01-004`, `FEAT-SCR02-005` .. `FEAT-SCR02-010`, `FEAT-SCR04-005` .. `FEAT-SCR04-010`.  
> **Главная цель:** Замкнуть **сквозной критический путь разработчика**: Открытие проекта → Проводник и редактор Monaco → Инлайн AI-правка по `Ctrl+K` → Просмотр двухпанельного Split Diff → Запуск автономного тандема «Кодер + Ревьюер» → Атомарный снимок Zstd в SQLite → Мгновенный откат по `Ctrl+Alt+Z` (<80 мс) → Работа встроенного терминала ConPTY.  
> **Контрольные ворота:** `Critical Path Gate` (полный сценарий проходит без сбоев на живом проекте).

| ID задачи | Название задачи | Реализуемые фичи | Ссылка на спецификацию задачи | Статус |
| :--- | :--- | :--- | :--- | :---: |
| **TASK-011** | Экран приветствия (Welcome Screen): список недавних проектов из SQLite, fuzzy-поиск, pin, диалог выбора папки, запуск визарда и виджет Air-Gapped Shield | `FEAT-SCR01-001`, `FEAT-SCR01-002`, `FEAT-SCR01-003`, `FEAT-SCR01-004` | [TASK-011-welcome-screen-launcher.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-011-welcome-screen-launcher.md) | `✅ DEV_VERIFIED` |
| **TASK-012** | Главный редактор кода на базе Monaco Editor Core: многовкладочный интерфейс, проводник файлов проекта (виртуализированное дерево), синтаксическая подсветка, атомарное сохранение на диск | `FEAT-SCR02-005` | [TASK-012-monaco-editor-workspace.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-012-monaco-editor-workspace.md) | `✅ DEV_VERIFIED` |
| **TASK-013** | Инлайн-ассистент генерации и редактирования кода по Ctrl+K: плавающий оверлей над выделенным кодом в Monaco, стриминг ответа нейросети 32 т/с, быстрый контекст @file | `FEAT-SCR02-006` | [TASK-013-inline-agent-overlay.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-013-inline-agent-overlay.md) | `✅ DEV_VERIFIED` |
| **TASK-014** | Двухпанельный инспектор различий (Split Diff Viewer): сравнение «Было / Стало» на крейте similar, подсветка изменений intra-line, выборочный прием строк / файлов | `FEAT-SCR02-007` | [TASK-014-split-diff-viewer.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-014-split-diff-viewer.md) | `✅ DEV_VERIFIED` |
| **TASK-015** | Боковая панель AI-ассистента и автономный конвейер «Кодер + Ревьюер»: сплит-чат, интерактивный режим цитирования (Quote Mode), мульти-контекстный селектор (@folder, @file, фрагменты кода Monaco, drag-n-drop), автозапуск тестов, вердикт REVIEW PASSED | `FEAT-SCR02-008` (Киллер-фича №5) | [TASK-015-subagent-pair-pipeline.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-015-subagent-pair-pipeline.md) | `✅ DEV_VERIFIED` |
| **TASK-016** | Движок атомарных снимков (Atomic Snapshot Engine) и механизм мгновенного отката (Safe Undo): сжатие Zstd lvl 3 в SQLite, быстрый откат через Win32 MoveFileExW (<80 мс), хоткей Ctrl+Alt+Z | `FEAT-SCR04-005`, `FEAT-SCR04-007`, `FEAT-SCR04-008` (Киллер-фича №4) | [TASK-016-atomic-snapshot-rollback-engine.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-016-atomic-snapshot-rollback-engine.md) | `✅ DEV_VERIFIED` |
| **TASK-017** | Хронологический таймлайн чекпоинтов с виртуализацией 60 FPS, тегированием (AI Step, Manual, Git), поиском и автоочисткой хранилища (квота 1024 МБ, авто-вакуум) | `FEAT-SCR04-006`, `FEAT-SCR04-010` | [TASK-017-checkpoint-timeline-retention.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-017-checkpoint-timeline-retention.md) | `✅ DEV_VERIFIED` |
| **TASK-018** | Встроенный выпадающий терминал по требованию (Ctrl+`): PowerShell 7 / CMD через portable-pty, xterm.js рендерер, ресайз окна, сохранение состояния сессий | `FEAT-SCR02-009` | [TASK-018-on-demand-pty-terminal.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-018-on-demand-pty-terminal.md) | `✅ DEV_VERIFIED` |
| **TASK-019** | Аппаратный статус-бар (телеметрия RX 580 VRAM, RAM, т/с, щит, статус Git) и мост фиксации ошибок агента в базу знаний при откате чекпоинта | `FEAT-SCR02-010`, `FEAT-SCR04-009` | [TASK-019-telemetry-bar-error-bridge.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-019-telemetry-bar-error-bridge.md) | `✅ DEV_VERIFIED` |

---

### Фаза 3: Active Adaptive Memory & Fast Command Palette (База знаний и быстрая навигация)
> **Связанные экраны:** [SCR-06 (Adaptive Memory)](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md), [SCR-08 (Quick Open)](file:///k:/New%20project%20IDE/docs/Screens/SCR-08-quick-open-palette.md).  
> **Связанные фичи:** `FEAT-SCR06-011` .. `FEAT-SCR06-016`, `FEAT-SCR08-017` .. `FEAT-SCR08-022`.  
> **Главная цель:** Реализовать Киллер-фичу №2 (Active Adaptive Memory): AST-парсинг через `tree-sitter`, векторный индекс проекта в `sqlite-vec` (768d, `nomic-embed-text-v1.5` на процессоре Xeon), интерактивный RAG-инспектор, журнал эпизодической памяти `learned_rules.json` и сверхбыстрый поиск файлов по `Ctrl+P` (<2 мс) на базе Rust `nucleo-matcher`.  
> **Контрольные ворота:** `Memory & Navigation Gate` — **✅ PASSED (Все 6 задач переведены в DEV_VERIFIED, 100% тестов зеленые: 313 Vitest, 10 Rust integration)**.

| ID задачи | Название задачи | Реализуемые фичи | Ссылка на спецификацию задачи | Статус |
| :--- | :--- | :--- | :--- | :---: |
| **TASK-020** | Декларативный менеджер правил: парсинг .cursorrules, управление правилами проекта и глобальными правилами, переключатели активности, реляционная связка с навыками, слэш-командами и субагентами | `FEAT-SCR06-011` (Киллер-фича №2) | [TASK-020-declarative-rules-manager.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-020-declarative-rules-manager.md) | `✅ DEV_VERIFIED` |
| **TASK-021** | Семантический AST-векторизатор и база знаний: парсинг AST через tree-sitter, чанкирование функций, генерация эмбеддингов через nomic-embed-text-v1.5 на CPU (AVX2, 0 MB VRAM) и индексация в sqlite-vec (768d) | `FEAT-SCR06-012` (Киллер-фича №2) | [TASK-021-tree-sitter-ast-sqlite-vec.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-021-tree-sitter-ast-sqlite-vec.md) | `✅ DEV_VERIFIED` |
| **TASK-022** | Интерактивный RAG-инспектор и калькулятор контекста: визуализация релевантности найденных чанков (Cosine Similarity), точный подсчет токенов Hugging Face BPE, детектор конфликтов правил | `FEAT-SCR06-013`, `FEAT-SCR06-014` | [TASK-022-rag-inspector-context-estimator.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-022-rag-inspector-context-estimator.md) | `✅ DEV_VERIFIED` |
| **TASK-023** | Журнал эпизодической памяти learned_rules.json, регистрация правок пользователя, метрики полезности правил (upvote/downvote), шлюз импорта/экспорта и Git-синхронизации правил | `FEAT-SCR06-015`, `FEAT-SCR06-016` | [TASK-023-episodic-memory-rules-bridge.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-023-episodic-memory-rules-bridge.md) | `✅ DEV_VERIFIED` |
| **TASK-024** | Быстрый поиск файлов по Ctrl+P: оверлей с фокус-ловушкой (Focus Trap), высокоскоростной fuzzy matcher на Rust nucleo-matcher (<2 мс), фильтрация .gitignore через ignore | `FEAT-SCR08-017`, `FEAT-SCR08-018` | [TASK-024-quick-open-nucleo-matcher.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-024-quick-open-nucleo-matcher.md) | `✅ DEV_VERIFIED` |
| **TASK-025** | Единый префиксный диспетчер команд (>, /, @, #, :, ?): вызов команд IDE, слэш-команды вызова скиллов и субагентов, семантический RAG-поиск по кодовой базе, AST символы Monaco | `FEAT-SCR08-019`, `FEAT-SCR08-020`, `FEAT-SCR08-021`, `FEAT-SCR08-022` | [TASK-025-command-dispatcher-semantic-search.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-025-command-dispatcher-semantic-search.md) | `✅ DEV_VERIFIED` |

---

### Фаза 4: Developer Workflows: Git GUI & DAP Debugger (Контроль версий и отладка)
> **Связанные экраны:** [SCR-09 (Git GUI)](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md), [SCR-10 (Debugger)](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md).  
> **Связанные фичи:** `FEAT-SCR09-017` .. `FEAT-SCR09-022`, `FEAT-SCR10-017` .. `FEAT-SCR10-022`.  
> **Главная цель:** Реализовать полный цикл локального контроля версий на `libgit2` (стейджинг, генерация Conventional Commits через Qwen 2.5, 3-Way Merge с помощью ИИ, защита от утечек через Secret Shield) и визуальный отладчик по протоколу DAP (точки останова, инлайн ghost-значения переменных, call stack, интерактивный REPL и AI Crash Analyzer).  
> **Контрольные ворота:** `DevTools Gate` — **✅ PASSED (Все 8 задач переведены в DEV_VERIFIED, 100% тестов зеленые: 543 Vitest в 81 файле, интеграционные тесты Rust пройдены)**.

| ID задачи | Название задачи | Реализуемые фичи | Ссылка на спецификацию задачи | Статус |
| :--- | :--- | :--- | :--- | :---: |
| **TASK-026** | Нативный менеджер контроля версий на базе libgit2 (git2 crate): просмотр статусов рабочей копии (<25 мс), построчный/покусковой стейджинг (Hunk Staging), безопасный откат изменений | `FEAT-SCR09-017`, `FEAT-SCR09-022` | [TASK-026-native-git-staging-manager.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-026-native-git-staging-manager.md) | `✅ DEV_VERIFIED` |
| **TASK-027** | Интеллектуальный генератор сообщений коммитов по стандарту Conventional Commits: анализ staged diff через локальную модель Qwen 2.5 Coder 7B с учетом контекста задачи | `FEAT-SCR09-018` | [TASK-027-ai-commit-generator.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-027-ai-commit-generator.md) | `✅ DEV_VERIFIED` |
| **TASK-028** | Интерактивный визуализатор графа коммитов и веток: 60 FPS HTML5 Canvas / SVG рендеринг истории, топологическая сортировка ревизий, ветвление, checkout | `FEAT-SCR09-019` | [TASK-028-commit-graph-branch-navigator.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-028-commit-graph-branch-navigator.md) | `✅ DEV_VERIFIED` |
| **TASK-029** | Трехпанельный визуализатор и AI-резолвер конфликтов слияния (3-Way Merge): Ours vs Theirs vs Base с автоматическим синтезом корректного кода нейросетью и прогоном тестов | `FEAT-SCR09-020` | [TASK-029-ai-merge-conflict-resolver.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-029-ai-merge-conflict-resolver.md) | `✅ DEV_VERIFIED` |
| **TASK-030** | Сетевой шлюз удаленной синхронизации Git (Fetch, Pull, Push) с пре-коммит сканером секретов (защита от утечки токенов, паролей, приватных ключей) и ручным подтверждением исходящего трафика | `FEAT-SCR09-021` (Киллер-фича №3) | [TASK-030-remote-sync-secret-shield.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-030-remote-sync-secret-shield.md) | `✅ DEV_VERIFIED` |
| **TASK-031** | Движок сессий отладки по протоколу DAP (Debug Adapter Protocol) в локальном контуре 127.0.0.1, контроллер точек останова (Breakpoints) и плавающий тулбар шагов (Step Over/In/Out) | `FEAT-SCR10-017`, `FEAT-SCR10-018` | [TASK-031-dap-session-debugger-engine.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-031-dap-session-debugger-engine.md) | `✅ DEV_VERIFIED` |
| **TASK-032** | Инспектор переменных Scope, инлайн-значения Ghost Values в редакторе Monaco, вычисление Watch-выражений и навигатор стека вызовов/потоков (Call Stack) | `FEAT-SCR10-019`, `FEAT-SCR10-020` | [TASK-032-scope-ghost-values-watch-inspector.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-032-scope-ghost-values-watch-inspector.md) | `✅ DEV_VERIFIED` |
| **TASK-033** | Интерактивная консоль отладки Debug REPL (DAP Evaluate) и автоматический анализатор сбоев (AI Crash Analyzer) с предложением авто-исправления и мостом отката | `FEAT-SCR10-021`, `FEAT-SCR10-022` | [TASK-033-debug-repl-ai-crash-analyzer.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-033-debug-repl-ai-crash-analyzer.md) | `✅ DEV_VERIFIED` |

---

### Фаза 5: Settings, Model Hub, Extensions & Project Creation (Экосистема и конфигурация)
> **Связанные экраны:** [SCR-07 (Settings)](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md), [SCR-11 (Model Hub)](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md), [SCR-12 (Plugins)](file:///k:/New%20project%20IDE/docs/Screens/SCR-12-plugin-manager.md), [SCR-13 (Project Wizard)](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md).  
> **Связанные фичи:** `FEAT-SCR07-011` .. `FEAT-SCR07-016`, `FEAT-SCR11-023` .. `FEAT-SCR11-028`, `FEAT-SCR12-022` .. `FEAT-SCR12-026`, `FEAT-SCR13-023` .. `FEAT-SCR13-026`.  
> **Главная цель:** Реализовать экосистемный слой: каскадное управление настройками со схемой Monaco JSON; каталог и возобновляемый 4-поточный загрузчик GGUF-весов с Hugging Face через защитный шлюз; потоковую верификацию SHA-256 ($\ge 220$ МБ/с); установщик VSIX плагинов с аудитом сетевых сокетов; менеджер локальных MCP-сайдкаров; мастер создания проектов по оффлайн-шаблонам (`tar.zst`) с генерацией AI-бойлерплейта и первичным чекпоинтом `CP-000`.  
> **Контрольные ворота:** `Ecosystem Gate` — **✅ PASSED (Все 8 задач `TASK-034..TASK-041` + Phase 5.1 AI Cognition & UX Polish переведены в `DEV_VERIFIED`, 100% тестов зеленые: 675 Vitest в 100 файлах, 98 Rust lib тестов, 8 Python `qwen-agent-sync` тестов)**.

| ID задачи | Название задачи | Реализуемые фичи | Ссылка на спецификацию задачи |
| :--- | :--- | :--- | :--- |
| **TASK-034** (`✅ DEV_VERIFIED`) | Двухуровневый менеджер настроек (Global User vs Workspace), каскадное переопределение, каскад из 5 тем (`dark-default`, `deep-graphite`, `light-paper`, `beige-gold-warm`, `custom` с выбором цветов фона/текста/кнопок и обоями с затемнением), поиск настроек, резолвер хоткеев и Monaco JSON со схемой | `FEAT-SCR07-011` .. `FEAT-SCR07-016` | [TASK-034-scoped-settings-monaco-schema.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-034-scoped-settings-monaco-schema.md) |
| **TASK-035** (`✅ DEV_VERIFIED`) | Витрина каталога моделей (Model Hub), классификатор под RX 580 / CPU, защитный шлюз загрузки моделей и шлюз Web Search & URL Reader с ручным подтверждением согласия (Air-Gapped Consent) | `FEAT-SCR11-023`, `FEAT-SCR11-024` (Киллер-фича №3) | [TASK-035-curated-model-catalog-gateway.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-035-curated-model-catalog-gateway.md) |
| **TASK-036** (`✅ DEV_VERIFIED`) | Нативный многопоточный возобновляемый загрузчик весов (Rust Tokio HTTP-Range, 4 чанка, разреженный файл .part) и потоковый SIMD AVX2 верификатор SHA-256 (>= 220 МБ/с) | `FEAT-SCR11-025`, `FEAT-SCR11-026` | [TASK-036-resumable-downloader-sha256-verifier.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-036-resumable-downloader-sha256-verifier.md) |
| **TASK-037** (`✅ DEV_VERIFIED`) | Парсер бинарных заголовков GGUF v3 (<20 мс) без загрузки весов в RAM, менеджер локального хранилища с Drag & Drop и динамический диспетчер VRAM Fit с горячей активацией модели | `FEAT-SCR11-027`, `FEAT-SCR11-028` | [TASK-037-gguf-metadata-parser-vram-fit.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-037-gguf-metadata-parser-vram-fit.md) |
| **TASK-038** (`✅ DEV_VERIFIED`) | Двухпанельный навигатор расширений, оффлайн-установщик пакетов VSIX с аудитом сетевых сокетов (Shield Audit) и предохранительный снимок с мгновенным откатом плагинов | `FEAT-SCR12-022`, `FEAT-SCR12-023`, `FEAT-SCR12-024` (Киллер-фича №4) | [TASK-038-offline-vsix-installer-sentinel.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-038-offline-vsix-installer-sentinel.md) |
| **TASK-039** (`✅ DEV_VERIFIED`) | Реестр AI-навыков и Студия оркестрации субагентов (связка: слэш-команда → навык → субагенты → правила), локальные Stdio MCP и 3-пуловый супервизор LSP/DAP *(мультимодальные сайдкары `whisper.cpp` / Vision вынесены в Post-Phase 5 / v1.1)* | `FEAT-SCR12-025`, `FEAT-SCR12-026` | [TASK-039-ai-skills-mcp-lsp-supervisor.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-039-ai-skills-mcp-lsp-supervisor.md) |
| **TASK-040** (`✅ DEV_VERIFIED`) | Каталог автономных оффлайн-шаблонов проектов (tar.zst), конфигуратор параметров проекта, валидатор файловой системы и резолвер коллизий путей Win32 | `FEAT-SCR13-023`, `FEAT-SCR13-024` | [TASK-040-offline-templates-project-configurator.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-040-offline-templates-project-configurator.md) |
| **TASK-041** (`✅ DEV_VERIFIED`) | Движок автономной AI-генерации проектов «AI Project Kickstart», оркестратор развертывания проекта, создание корневого чекпоинта CP-000 и первичная семантическая RAG-индексация | `FEAT-SCR13-025`, `FEAT-SCR13-026` | [TASK-041-ai-kickstart-deployment-orchestrator.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-041-ai-kickstart-deployment-orchestrator.md) |

---

### Фаза 6: Multi-Screen Integration, Packaged App & Release Gate (Релизная сборка и приёмка)
> **Связанные экраны:** Все 13 экранов системы ([SCR-01 .. SCR-13](file:///k:/New%20project%20IDE/docs/Screens/README.md)).  
> **Связанные фичи:** Все 71 функциональный модуль ([FEAT-SCR01-001 .. FEAT-SCR13-026](file:///k:/New%20project%20IDE/docs/Features/README.md)).  
> **Главная цель:** Финализировать сборку дистрибутива Windows NSIS (`LocalGhost-Setup-1.0.0.exe`), провести сквозные приемочные испытания на физическом целевом компьютере (AMD RX 580 8GB + Xeon E5-2630 v4 + 24GB RAM) в 100% Air-Gapped режиме без сети, зафиксировать Evidence Ledger и подписать акт пользовательской приёмки.  
> **Контрольные ворота:** `Release Gate` (подписание статуса `USER_ACCEPTED`).

| ID задачи | Название задачи | Реализуемые компоненты | Ссылка на спецификацию задачи |
| :--- | :--- | :--- | :--- |
| **TASK-042** | Сквозная интеграция 13 экранов, сборка инсталлятора NSIS (Tauri v2 bundle), packaged verification на чистой машине Windows x64 (AMD RX 580 + Xeon E5-2630 v4) в 100% Air-Gapped режиме, регрессионный прогон и пользовательская приемка (User Acceptance Sign-Off) | NSIS Bundle, Clean Machine Runner, Air-Gapped Audit, UAT Protocol | [TASK-042-packaged-app-release-verification.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-042-packaged-app-release-verification.md) |

---

## 5. Полная матрица прослеживаемости 71 фичи (Comprehensive Traceability Matrix)

Каждый из 71 функционального модуля, описанных в `docs/Features/`, однозначно привязан к конкретной задаче, экрану, таблицам базы данных и нефункциональным требованиям (NFR):

| № | ID фичи в каталоге | Название фичи | Экран | Задача реализации | Домен БД | Ключевой NFR / SLA |
| :-: | :--- | :--- | :-: | :-: | :-: | :--- |
| 1 | `FEAT-SCR01-001` | Менеджер недавних проектов | SCR-01 | [TASK-011](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-011-welcome-screen-launcher.md) | `01-identity` (`recent_projects`) | Время чтения из SQLite $<15$ мс |
| 2 | `FEAT-SCR01-002` | Аппаратный статус-монитор | SCR-01 | [TASK-011](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-011-welcome-screen-launcher.md) | `04-hardware` (`gpu_telemetry`) | Опрос железа через sysinfo раз в 1 с |
| 3 | `FEAT-SCR01-003` | Панель быстрых действий запуска | SCR-01 | [TASK-011](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-011-welcome-screen-launcher.md) | `01-identity` (`user_preferences`) | Открытие диалога Win32 $<100$ мс |
| 4 | `FEAT-SCR01-004` | Виджет сетевой изоляции Shield | SCR-01 | [TASK-011](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-011-welcome-screen-launcher.md) | `07-security` (`network_audit_log`) | 100% Air-Gapped блокировка |
| 5 | `FEAT-SCR02-005` | Редактор Monaco и дерево файлов | SCR-02 | [TASK-012](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-012-monaco-editor-workspace.md) | `02-workspace` (`open_tabs`) | Открытие файла $<50$ мс, 60 FPS скролл |
| 6 | `FEAT-SCR02-006` | Инлайн-ассистент (Ctrl+K) | SCR-02 | [TASK-013](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-013-inline-agent-overlay.md) | `03-chat` (`inline_history`) | Стриминг инференса $25–35$ токенов/сек |
| 7 | `FEAT-SCR02-007` | Split Diff Viewer | SCR-02 | [TASK-014](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-014-split-diff-viewer.md) | `02-workspace` (`diff_staging`) | Расчет diff на `similar` $<30$ мс |
| 8 | `FEAT-SCR02-008` | Subagent Pair Pipeline & Quote Chat | SCR-02 | [TASK-015](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-015-subagent-pair-pipeline.md) | `03-chat` (`pipeline_runs`, `chat_context`) | Quote Mode, чипы контекста, автотесты |
| 9 | `FEAT-SCR02-009` | On-Demand PTY терминал | SCR-02 | [TASK-018](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-018-on-demand-pty-terminal.md) | `02-workspace` (`terminal_sessions`)| Задержка ввода/вывода $<16$ мс (ConPTY) |
| 10 | `FEAT-SCR02-010` | Аппаратный статус-бар | SCR-02 | [TASK-019](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-019-telemetry-bar-error-bridge.md) | `04-hardware` (`gpu_telemetry`) | Нулевая нагрузка на CPU при опросе |
| 11 | `FEAT-SCR03-005` | Контроллер шагов визарда | SCR-03 | [TASK-009](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-009-wizard-step-controller-finalizer.md) | `01-identity` (`app_state`) | Валидация перехода между шагами |
| 12 | `FEAT-SCR03-006` | Аппаратный аудит Vulkan | SCR-03 | [TASK-006](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-006-hardware-audit-vulkan-validator.md) | `04-hardware` (`system_specs`) | Определение AMD RX 580 (8192 MB) |
| 13 | `FEAT-SCR03-007` | Селектор моделей и калькулятор VRAM | SCR-03 | [TASK-007](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-007-model-selector-vram-safeguard.md) | `04-hardware` (`model_profiles`) | Расчет оффлоада 28 слоев без OOM |
| 14 | `FEAT-SCR03-008` | Live Smoke-бенчмарк инференса | SCR-03 | [TASK-008](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-008-live-smoke-inference-benchmark.md) | `04-hardware` (`benchmark_runs`) | TTFT $<350$ мс (Warm Hit), $25–35$ т/с |
| 15 | `FEAT-SCR03-009` | Финализатор профиля железа | SCR-03 | [TASK-009](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-009-wizard-step-controller-finalizer.md) | `01-identity` (`hardware_profile`) | Атомарная запись `hardware_profile.json` |
| 16 | `FEAT-SCR04-005` | Движок атомарных снимков | SCR-04 | [TASK-016](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-016-atomic-snapshot-rollback-engine.md) | `05-checkpoints` (`snapshots`, `blobs`) | Zstd lvl 3 сжатие $<20$ мс на снимок |
| 17 | `FEAT-SCR04-006` | Таймлайн чекпоинтов | SCR-04 | [TASK-017](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-017-checkpoint-timeline-retention.md) | `05-checkpoints` (`checkpoints`) | Плавная виртуализация 60 FPS |
| 18 | `FEAT-SCR04-007` | Инспектор различий снимков | SCR-04 | [TASK-016](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-016-atomic-snapshot-rollback-engine.md) | `05-checkpoints` (`snapshots`) | Monaco Diff между любыми ревизиями |
| 19 | `FEAT-SCR04-008` | Атомарный откат (Safe Undo) | SCR-04 | [TASK-016](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-016-atomic-snapshot-rollback-engine.md) | `05-checkpoints` (`rollback_audit`) | Восстановление файлов $<80$ мс (`MoveFileExW`) |
| 20 | `FEAT-SCR04-009` | Мост обучения на ошибках и Git | SCR-04 | [TASK-019](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-019-telemetry-bar-error-bridge.md) | `06-knowledge` (`episodic_memory`) | Автозапись правила в базу при откате |
| 21 | `FEAT-SCR04-010` | Автоочистка и вакуум чекпоинтов | SCR-04 | [TASK-017](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-017-checkpoint-timeline-retention.md) | `05-checkpoints` (`quota_settings`) | Квота 1024 МБ по `SUM(compressed_size)` |
| 22 | `FEAT-SCR05-011` | Автопрофилировщик Auto-Tuner | SCR-05 | [TASK-006](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-006-hardware-audit-vulkan-validator.md) | `04-hardware` (`auto_tune_presets`) | Оптимальные флаги `-ngl 28 -c 16384` |
| 23 | `FEAT-SCR05-012` | Предохранитель OOM Shield | SCR-05 | [TASK-007](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-007-model-selector-vram-safeguard.md) | `04-hardware` (`oom_events`) | Защита от TDR-таймаута Windows (2 с) |
| 24 | `FEAT-SCR05-013` | Модельный ряд и Hot-Swap | SCR-05 | [TASK-010](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-010-model-registry-hot-swap.md) | `04-hardware` (`registered_models`) | Переключение модели $<3$ с без утечки VRAM |
| 25 | `FEAT-SCR05-014` | Живой бенчмарк инференса | SCR-05 | [TASK-008](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-008-live-smoke-inference-benchmark.md) | `04-hardware` (`benchmark_runs`) | Замер скорости в реальном времени |
| 26 | `FEAT-SCR05-015` | Супервизор Sidecar и восстановление | SCR-05 | [TASK-006](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-006-hardware-audit-vulkan-validator.md) | `04-hardware` (`sidecar_health`) | Авто-перезапуск при сбое $<1.5$ с |
| 27 | `FEAT-SCR06-011` | Декларативный менеджер правил | SCR-06 | [TASK-020](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-020-declarative-rules-manager.md) | `06-knowledge` (`project_rules`) | Парсинг `.cursorrules` $<20$ мс |
| 28 | `FEAT-SCR06-012` | Семантический AST-векторизатор | SCR-06 | [TASK-021](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-021-tree-sitter-ast-sqlite-vec.md) | `06-knowledge` (`ast_chunks`, `embeddings`) | Индексация на 10 ядрах CPU Xeon AVX2 |
| 29 | `FEAT-SCR06-013` | RAG-инспектор и калькулятор | SCR-06 | [TASK-022](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-022-rag-inspector-context-estimator.md) | `06-knowledge` (`rag_inspections`) | Токенизация BPE, прозрачность инъекций |
| 30 | `FEAT-SCR06-014` | Резолвер конфликтов правил | SCR-06 | [TASK-022](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-022-rag-inspector-context-estimator.md) | `06-knowledge` (`rule_conflicts`) | Детекция противоречий в prompt |
| 31 | `FEAT-SCR06-015` | Журнал эпизодической памяти | SCR-06 | [TASK-023](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-023-episodic-memory-rules-bridge.md) | `06-knowledge` (`learned_rules`) | Обучение на правках пользователя |
| 32 | `FEAT-SCR06-016` | Шлюз импорта/экспорта правил | SCR-06 | [TASK-023](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-023-episodic-memory-rules-bridge.md) | `06-knowledge` (`rules_sync`) | Синхронизация правил через Git |
| 33 | `FEAT-SCR07-011` | Каскадные настройки Scope Manager | SCR-07 | [TASK-034](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-034-scoped-settings-monaco-schema.md) | `01-identity` (`user_settings`) | Приоритет Workspace над Global |
| 34 | `FEAT-SCR07-012` | Реактивный Hot-Reload тем и обоев | SCR-07 | [TASK-034](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-034-scoped-settings-monaco-schema.md) | `01-identity` (`theme_config`) | Dark, Light, Beige-Gold, шкала цветов, обои с затемнением |
| 35 | `FEAT-SCR07-013` | Fuzzy-поиск по настройкам | SCR-07 | [TASK-034](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-034-scoped-settings-monaco-schema.md) | `01-identity` (`settings_index`) | Поиск категории настройки $<2$ мс |
| 36 | `FEAT-SCR07-014` | Менеджер горячих клавиш | SCR-07 | [TASK-034](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-034-scoped-settings-monaco-schema.md) | `01-identity` (`keybindings`) | Детекция конфликтующих комбинаций |
| 37 | `FEAT-SCR07-015` | Двусторонний редактор Monaco JSON | SCR-07 | [TASK-034](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-034-scoped-settings-monaco-schema.md) | `01-identity` (`json_settings`) | Live-синхронизация формы и JSON |
| 38 | `FEAT-SCR07-016` | Конфигуратор ИИ и профиля Vulkan | SCR-07 | [TASK-034](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-034-scoped-settings-monaco-schema.md) | `04-hardware` (`inference_config`) | Тонкая настройка потоков префикса |
| 39 | `FEAT-SCR08-017` | Оверлей и фокус-менеджер Quick Open | SCR-08 | [TASK-024](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-024-quick-open-nucleo-matcher.md) | `02-workspace` (`quick_open_state`) | Focus Trap, мгновенное открытие |
| 40 | `FEAT-SCR08-018` | Нечеткий матчер файлов nucleo | SCR-08 | [TASK-024](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-024-quick-open-nucleo-matcher.md) | `02-workspace` (`file_cache_index`) | Поиск по 50,000 файлов $<2$ мс |
| 41 | `FEAT-SCR08-019` | Префиксный диспетчер команд и слэш-команд | SCR-08 | [TASK-025](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-025-command-dispatcher-semantic-search.md) | `02-workspace` (`actions_registry`) | Маршрутизация префиксов `>`, `/`, `@`, `#`, `:` |
| 42 | `FEAT-SCR08-020` | Семантический RAG-поиск по коду | SCR-08 | [TASK-025](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-025-command-dispatcher-semantic-search.md) | `06-knowledge` (`embeddings`) | Поиск по смыслу с ранжированием |
| 43 | `FEAT-SCR08-021` | Навигатор AST символов и переход к строке | SCR-08 | [TASK-025](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-025-command-dispatcher-semantic-search.md) | `06-knowledge` (`ast_symbols`) | Мгновенный скролл к определению |
| 44 | `FEAT-SCR08-022` | Мост поиска по чекпоинтам | SCR-08 | [TASK-025](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-025-command-dispatcher-semantic-search.md) | `05-checkpoints` (`checkpoints`) | Откат к чекпоинту прямо из палитры |
| 45 | `FEAT-SCR09-017` | Нативный менеджер стейджинга Git | SCR-09 | [TASK-026](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-026-native-git-staging-manager.md) | `02-workspace` (`git_staging`) | Опрос статусов `libgit2` $<25$ мс |
| 46 | `FEAT-SCR09-018` | Генератор коммитов Conventional Commits | SCR-09 | [TASK-027](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-027-ai-commit-generator.md) | `03-chat` (`commit_generations`) | Генерация описания изменений Qwen 2.5 |
| 47 | `FEAT-SCR09-019` | Визуализатор графа коммитов | SCR-09 | [TASK-028](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-028-commit-graph-branch-navigator.md) | `02-workspace` (`git_graph_cache`) | Топологический обход `Revwalk` 60 FPS |
| 48 | `FEAT-SCR09-020` | AI-резолвер конфликтов слияния | SCR-09 | [TASK-029](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-029-ai-merge-conflict-resolver.md) | `02-workspace` (`merge_conflicts`) | 3-Way Merge с верификацией тестами |
| 49 | `FEAT-SCR09-021` | Шлюз синхронизации и Secret Shield | SCR-09 | [TASK-030](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-030-remote-sync-secret-shield.md) | `07-security` (`secret_scans`) | Детекция токенов и ключей перед push |
| 50 | `FEAT-SCR09-022` | Менеджер локов и восстановления Git | SCR-09 | [TASK-026](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-026-native-git-staging-manager.md) | `02-workspace` (`git_locks`) | Авто-снятие зависшего `index.lock` (15 с) |
| 51 | `FEAT-SCR10-017` | Движок сессий отладки DAP | SCR-10 | [TASK-031](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-031-dap-session-debugger-engine.md) | `08-debugger` (`debug_sessions`) | Изолированный сокет `127.0.0.1` |
| 52 | `FEAT-SCR10-018` | Контроллер точек останова и шагов | SCR-10 | [TASK-031](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-031-dap-session-debugger-engine.md) | `08-debugger` (`breakpoints`) | Step Over/In/Out плавающий тулбар |
| 53 | `FEAT-SCR10-019` | Scope Ghost Values и Watch инспектор | SCR-10 | [TASK-032](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-032-scope-ghost-values-watch-inspector.md) | `08-debugger` (`variables_watch`) | Инлайн-значения над кодом в Monaco |
| 54 | `FEAT-SCR10-020` | Навигатор стека вызовов и потоков | SCR-10 | [TASK-032](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-032-scope-ghost-values-watch-inspector.md) | `08-debugger` (`call_stack_frames`)| Фильтрация системных фреймов `skipFiles` |
| 55 | `FEAT-SCR10-021` | Интерактивная консоль Debug REPL | SCR-10 | [TASK-033](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-033-debug-repl-ai-crash-analyzer.md) | `08-debugger` (`repl_history`) | Вычисление выражений `dap.evaluate` |
| 56 | `FEAT-SCR10-022` | AI Crash Analyzer и мост отката | SCR-10 | [TASK-033](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-033-debug-repl-ai-crash-analyzer.md) | `08-debugger` (`crash_reports`) | Анализ стектрейса и авто-исправление |
| 57 | `FEAT-SCR11-023` | Витрина проверенного каталога моделей | SCR-11 | [TASK-035](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-035-curated-model-catalog-gateway.md) | `04-hardware` (`model_catalog`) | Классификация под 8GB VRAM |
| 58 | `FEAT-SCR11-024` | Шлюз загрузки моделей и Web Search | SCR-11 | [TASK-035](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-035-curated-model-catalog-gateway.md) | `07-security` (`network_consents`) | Ручной consent пользователя на скачивание/поиск |
| 59 | `FEAT-SCR11-025` | Многопоточный возобновляемый загрузчик | SCR-11 | [TASK-036](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-036-resumable-downloader-sha256-verifier.md) | `04-hardware` (`download_tasks`) | 4 параллельных HTTP-Range чанка |
| 60 | `FEAT-SCR11-026` | SIMD SHA-256 верификатор | SCR-11 | [TASK-036](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-036-resumable-downloader-sha256-verifier.md) | `04-hardware` (`integrity_hashes`) | AVX2 ускорение $\ge 220$ МБ/с на Xeon |
| 61 | `FEAT-SCR11-027` | Инспектор метаданных GGUF v3 | SCR-11 | [TASK-037](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-037-gguf-metadata-parser-vram-fit.md) | `04-hardware` (`local_models`) | Парсинг заголовка GGUF $<20$ мс |
| 62 | `FEAT-SCR11-028` | Диспетчер VRAM Fit и горячая активация | SCR-11 | [TASK-037](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-037-gguf-metadata-parser-vram-fit.md) | `04-hardware` (`active_model_state`)| Активация модели в один клик |
| 63 | `FEAT-SCR12-022` | Двухпанельный навигатор расширений | SCR-12 | [TASK-038](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-038-offline-vsix-installer-sentinel.md) | `02-workspace` (`installed_extensions`)| Управление активными плагинами |
| 64 | `FEAT-SCR12-023` | Оффлайн-установщик VSIX с аудитом | SCR-12 | [TASK-038](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-038-offline-vsix-installer-sentinel.md) | `07-security` (`vsix_audits`) | Сканирование сокетов в `package.json` |
| 65 | `FEAT-SCR12-024` | Предохранительный снимок плагинов | SCR-12 | [TASK-038](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-038-offline-vsix-installer-sentinel.md) | `05-checkpoints` (`extension_snaps`) | Мгновенный откат поврежденного плагина |
| 66 | `FEAT-SCR12-025` | Студия AI-навыков, субагентов и мультимодальность | SCR-12 | [TASK-039](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-039-ai-skills-mcp-lsp-supervisor.md) | `06-knowledge` (`mcp_servers`, `ai_skills`) | Связка: команда-навык-субагент-правила, whisper.cpp, Vision |
| 67 | `FEAT-SCR12-026` | Супервизор процессов LSP и DAP | SCR-12 | [TASK-039](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-039-ai-skills-mcp-lsp-supervisor.md) | `04-hardware` (`lsp_supervision`) | Ограничение RAM и авто-убийство зомби |
| 68 | `FEAT-SCR13-023` | Каталог оффлайн-шаблонов проектов | SCR-13 | [TASK-040](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-040-offline-templates-project-configurator.md) | `02-workspace` (`project_templates`)| Распаковка `tar.zst` $<200$ мс |
| 69 | `FEAT-SCR13-024` | Конфигуратор и резолвер коллизий путей | SCR-13 | [TASK-040](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-040-offline-templates-project-configurator.md) | `02-workspace` (`path_validations`) | Валидатор запрещенных путей Windows |
| 70 | `FEAT-SCR13-025` | Движок AI Project Kickstart | SCR-13 | [TASK-041](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-041-ai-kickstart-deployment-orchestrator.md) | `03-chat` (`kickstart_prompts`) | Генерация бойлерплейта через Qwen 2.5 |
| 71 | `FEAT-SCR13-026` | Оркестратор развертывания CP-000 | SCR-13 | [TASK-041](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-041-ai-kickstart-deployment-orchestrator.md) | `05-checkpoints` (`root_checkpoints`) | Создание `CP-000` и RAG-индексация |

---

## 6. Граф зависимостей и критический путь (Critical Path Analysis)

```mermaid
flowchart LR
    TASK001["TASK-001\nTauri Shell"] --> TASK002["TASK-002\nVulkan Spike"]
    TASK001 --> TASK003["TASK-003\nShield Guard"]
    TASK001 --> TASK004["TASK-004\nSQLite WAL"]
    TASK001 --> TASK005["TASK-005\nPTY Engine"]

    TASK002 --> TASK006["TASK-006\nHardware Audit"]
    TASK002 --> TASK007["TASK-007\nVRAM Calculator"]
    TASK006 --> TASK008["TASK-008\nSmoke Benchmark"]
    TASK007 --> TASK009["TASK-009\nSetup Finalizer"]

    TASK009 --> TASK011["TASK-011\nWelcome Screen"]
    TASK004 --> TASK012["TASK-012\nMonaco Workspace"]
    TASK012 --> TASK013["TASK-013\nInline Ctrl+K"]
    TASK013 --> TASK014["TASK-014\nSplit Diff"]
    TASK014 --> TASK015["TASK-015\nSubagent Pair"]
    TASK004 --> TASK016["TASK-016\nAtomic Snapshots"]
    TASK016 --> TASK017["TASK-017\nRollback Timeline"]

    TASK004 --> TASK021["TASK-021\nAST sqlite-vec"]
    TASK021 --> TASK022["TASK-022\nRAG Inspector"]
    TASK012 --> TASK024["TASK-024\nNucleo Matcher"]

    TASK012 --> TASK026["TASK-026\nGit Staging"]
    TASK012 --> TASK031["TASK-031\nDAP Debugger"]
    
    TASK003 --> TASK035["TASK-035\nModel Hub"]
    TASK035 --> TASK036["TASK-036\nChunk Downloader"]

    TASK015 --> TASK042["TASK-042\nRelease Gate NSIS"]
    TASK017 --> TASK042
    TASK036 --> TASK042
```

---

## 7. Риски реализации и стратегия их минимизации

1. **Риск падения TDR-видеодрайвера AMD Radeon RX 580:**
   - *Причина:* Длинный префиксный промпт (32k токенов) выполняет расчет на GPU дольше 2 секунд, вызывая срабатывание таймаута TDR Windows (`Timeout Detection and Recovery`).
   - *Решение в плане:* Разбиение префикса на чанки `--batch-size 512` и гибридная передача части вычислений префикса на многопоточный CPU Xeon (AVX2), где тайм-аут TDR физически отсутствует ([TASK-002](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-002-vulkan-sidecar-spike.md), [TASK-007](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-007-model-selector-vram-safeguard.md)).
2. **Риск блокировки сокетов и утечки кода:**
   - *Причина:* Сторонние расширения или сетевые библиотеки могут пытаться совершать скрытые исходящие запросы телеметрии.
   - *Решение в плане:* Нативный сокет-файрвол в ядре Rust блокирует любые вызовы `connect()` вне адреса `127.0.0.1`. Разрешение на внешние запросы выдается строго через модальный диалог согласия пользователя (Consent Gate) для Model Hub и Git Remote ([TASK-003](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-003-air-gapped-network-shield.md)).
3. **Риск зависания файла Git `index.lock`:**
   - *Причина:* Аварийное завершение процесса или конфликт параллельного доступа агента.
   - *Решение в плане:* Реализован автоматический супервизор локов, проверяющий возраст `index.lock`: если блокировка не меняется $>15$ секунд, пользователю выводится плавающее уведомление с кнопкой безопасного снятия лока ([TASK-026](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-026-native-git-staging-manager.md)).
4. **Риск переполнения диска историей чекпоинтов:**
   - *Причина:* Частые снимки кодовой базы агентом при больших проектах.
   - *Решение в плане:* Потоковое сжатие Zstd Level 3, дедупликация идентичных файлов по SHA-256 хэшу и жесткая квота 1024 МБ по сжатому объему BLOB с автоматическим удалением старых снимков и `VACUUM` ([TASK-016](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-016-atomic-snapshot-rollback-engine.md), [TASK-017](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-017-checkpoint-timeline-retention.md)).

---

## 8. Процедура приёмки (Release Gate & Acceptance Checklist)

Релиз версии **LocalGhost IDE v1.0.0** допускается исключительно после успешного выполнения чек-листа:
- [ ] Все 42 задачи переведены в статус `DEV_VERIFIED` с прикрепленными логами тестов (Evidence Ledger).
- [ ] Собрана дистрибутивная сборка NSIS (`tauri build --bundles nsis`).
- [ ] Проведена чистая установка на эталонном стенде (AMD RX 580 8GB + Xeon E5-2630 v4 + 24GB RAM) без интернета.
- [ ] Пройден сквозной сценарий первого запуска (визард первичной настройки, валидация Vulkan, Smoke-бенчмарк).
- [ ] Пройден сквозной сценарий разработки (открытие проекта, вызов `Ctrl+K`, генерация кода, Split Diff, откат по `Ctrl+Alt+Z`, сборка в ConPTY терминале).
- [ ] Пройден тест безопасности: проверка сетевого трафика через Wireshark подтверждает 0 исходящих внешних пакетов в рабочем режиме.
- [ ] Подписан протокол приемки пользователем со статусом `USER_ACCEPTED`.

---

## 9. Инструментарий разработки: Специализированные навыки AI-агентов (Skills Ecosystem)

В соответствии с методологией **Road Map 3.0** реализация каждой из 42 задач плана выполняется AI-агентами строго через специализированные инженерные навыки из каталога [`Skills/`](file:///k:/New%20project%20IDE/Skills/README.md):

```
                        СКВОЗНОЙ ЦИКЛ ПРИМЕНЕНИЯ НАВЫКОВ ДЛЯ ЛЮБОЙ ЗАДАЧИ
  ┌──────────────────────┐        ┌──────────────────────┐        ┌──────────────────────┐
  │ 1. ВХОДНОЙ АУДИТ     │        │ 2. ДИЗАЙН И ВЕРСТКА  │        │ 3. КОД И ТЕСТЫ       │
  │ /dev-guide           │───────>│ /ui                  │───────>│ /quality, /test-guide│
  │ Проверка NFR, стека, │        │ Стилизация OKLCH,    │        │ Vitest + Cargo test, │
  │ схемы БД и экранов   │        │ Monaco, xterm (UI)   │        │ 0 untested code      │
  └──────────────────────┘        └──────────────────────┘        └──────────────────────┘
                                                                             │
                                                                             ▼
  ┌──────────────────────┐        ┌──────────────────────┐        ┌──────────────────────┐
  │ 6. ПРИЕМКА           │        │ 5. АКТУАЛИЗАЦИЯ ДОКОВ│        │ 4. РЕВЬЮ И ДИФФ      │
  │ User Acceptance      │◄───────│ /doc-updater         │◄───────│ /pipeline            │
  │ Monaco Split Diff,   │        │ Синхронизация фич,   │        │ Независимый аудит    │
  │ Checkpoint commit    │        │ экранов и DDL схемы  │        │ субагентом-ревьюером │
  └──────────────────────┘        └──────────────────────┘        └──────────────────────┘
```

### Матрица привязки навыков к фазам реализации

| Навык | Расположение | Команда вызова | Применяемые фазы и задачи | Назначение в дорожной карте |
| :--- | :--- | :--- | :--- | :--- |
| **`generate-feature`** | [`Skills/generate-feature/SKILL.md`](file:///k:/New%20project%20IDE/Skills/generate-feature/SKILL.md) | `/generate-feature`, `/feature` | Все фазы (0–6), проектирование новых фич | Оцифровка проблемы рынка, ИКР, паспорта фич (<2 мин), двусторонняя связка с экранами |
| **`dev-doc-guide`** | [`Skills/dev-doc-guide/SKILL.md`](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md) | `/dev-guide`, `/doc-guide` | **Обязателен перед каждой задачей** (TASK-001 .. TASK-042) | Входной аудит NFR ([security](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md), [performance](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md), [reliability](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/reliability.md)), схемы 36 таблиц БД и контрактов |
| **`design-system`** | [`Skills/design-system/SKILL.md`](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md) | `/ui`, `/design` | Фазы 1, 2, 3, 4, 5 (все UI-экраны SCR-01..SCR-13) | Палитра OKLCH («Bright & Balanced Dark»), запрет `#000000`, тема Monaco `localghost-dark`, 60 FPS виртуализация |
| **`code-quality`** | [`Skills/code-quality/SKILL.md`](file:///k:/New%20project%20IDE/Skills/code-quality/SKILL.md) | `/quality`, `/lint-test` | Все задачи разработки (TASK-001 .. TASK-042) | QA-пайплайн: Biome линтинг, Vitest тесты, Cargo Clippy, cargo test, запрет `any` и `.unwrap()` |
| **`test-writer`** | [`Skills/test-writer/SKILL.md`](file:///k:/New%20project%20IDE/Skills/test-writer/SKILL.md) | `/test-writer`, `/write-tests` | Все задачи разработки (Zero Untested Code) | 100% покрытие сторов Zustand, утилит, изоляция тестов ядра в `tempfile` |
| **`air-gapped-shield`** | [`Skills/air-gapped-shield/SKILL.md`](file:///k:/New%20project%20IDE/Skills/air-gapped-shield/SKILL.md) | `/shield`, `/air-gapped` | Фаза 0, 2, 4, 5 (TASK-003, TASK-030, TASK-035, TASK-038) | Аудит сокетов, изоляция 127.0.0.1, шлюзы Model Hub / Git, проверка VSIX/MCP |
| **`hardware-budget`** | [`Skills/hardware-budget-sidecar/SKILL.md`](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar/SKILL.md) | `/hardware`, `/hw-budget` | Фаза 0, 1, 2, 5 (TASK-002, TASK-006..010, TASK-019, TASK-037) | Расчет VRAM RX 580 ($\le 7500$ МБ), nomic на CPU, запрет AVX-512, Win32 JobObject |
| **`database-transaction`**| [`Skills/database-transaction/SKILL.md`](file:///k:/New%20project%20IDE/Skills/database-transaction/SKILL.md) | `/db`, `/database` | Фаза 0, 2, 3, 5 (TASK-004, TASK-016, TASK-020..023, TASK-034) | 36 таблиц SQLite, PRAGMA WAL, Soft Delete, `cost_micros`, векторное расширение `sqlite-vec` |
| **`win32-sidecar-supervisor`**| [`Skills/win32-sidecar-supervisor/SKILL.md`](file:///k:/New%20project%20IDE/Skills/win32-sidecar-supervisor/SKILL.md) | `/sidecar`, `/win32-job` | Фаза 0, 1, 2, 5 (TASK-002, TASK-005, TASK-010, TASK-018) | Win32 JobObject (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`), MoveFileExW атомарный откат, ликвидация зомби-процессов |
| **`tree-sitter-rag`** | [`Skills/tree-sitter-rag/SKILL.md`](file:///k:/New%20project%20IDE/Skills/tree-sitter-rag/SKILL.md) | `/tree-sitter`, `/rag-vector` | Фаза 3 (TASK-021, TASK-022, TASK-023) | AST-парсинг функций/классов через tree-sitter, nomic-embed на CPU AVX2, KNN-поиск в sqlite-vec |
| **`git2-engine`** | [`Skills/git2-engine/SKILL.md`](file:///k:/New%20project%20IDE/Skills/git2-engine/SKILL.md) | `/git2`, `/git-engine` | Фаза 4 (TASK-026, TASK-027, TASK-028, TASK-029, TASK-030) | Нативный доступ к Git через libgit2: Hunk Staging, Revwalk топология, 3-Way Merge, Pre-Commit Secret Shield |
| **`dap-debugger`** | [`Skills/dap-debugger/SKILL.md`](file:///k:/New%20project%20IDE/Skills/dap-debugger/SKILL.md) | `/dap`, `/debugger` | Фаза 4 (TASK-031, TASK-032, TASK-033) | Протокол DAP over stdio: управление сессиями GDB/LLDB/Node, Scope Ghost Values в Monaco, AI-диагностика крашей |
| **`monaco-xterm-expert`**| [`Skills/monaco-xterm-expert/SKILL.md`](file:///k:/New%20project%20IDE/Skills/monaco-xterm-expert/SKILL.md) | `/monaco-xterm`, `/perf-ui` | Фаза 1, 2, 4 (TASK-012, TASK-014, TASK-018, TASK-024) | Zero-Leak утилизация Monaco и xterm, WebGL fallback на Canvas при сбое RX 580, ResizeObserver debounce |
| **`tauri-packager`** | [`Skills/tauri-packager/SKILL.md`](file:///k:/New%20project%20IDE/Skills/tauri-packager/SKILL.md) | `/packager`, `/release-verify` | Фаза 6 (TASK-042, Release Gate C3) | Сборка NSIS-инсталлятора, бандлинг сайдкаров llama-server/sqlite-vec, Clean Machine Verification |
| **`doc-updater`** | [`Skills/doc-updater/SKILL.md`](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md) | `/doc-updater`, `/docs-sync` | **Обязателен после каждой задачи** (TASK-001 .. TASK-042) | «Единая транзакция истины»: синхронизация паспортов фич в `docs/Features/`, экранов `docs/Screens/` и схемы БД |
| **`tauri-audit`** | [`Skills/tauri-audit/SKILL.md`](file:///k:/New%20project%20IDE/Skills/tauri-audit/SKILL.md) | `/tauri-audit`, `/audit-tauri` | Фаза 0, 2, 6 (TASK-001, TASK-011, TASK-042) | Статический аудит конфигурации Tauri v2 (`tauri.conf.json`, `Cargo.toml`, CSP, capabilities, permissions) и валидация сборки |
| **`orchestrator`** | [`Skills/orchestrator/SKILL.md`](file:///k:/New%20project%20IDE/.agents/skills/orchestrator/SKILL.md) | `/orchestrator`, `/implement` | Сквозное ведение дорожной карты | Автоматический цикл «Кодер → Ревьюер», Stop the Line при падении тестов |

