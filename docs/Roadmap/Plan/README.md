# Генеральный план реализации: LocalGhost IDE (Road Map 3.0)

> **Статус:** 📋 ACTIVE / APPROVED (Gate C1 — Architecture Baseline)  
> **Дата утверждения:** Ноябрь 2026  
> **Методология:** Road Map 3.0 (Нормативная операционная система проекта)  
> **Целевая аппаратная платформа:** AMD Radeon RX 580 (8GB VRAM Vulkan 1.3) + Intel Xeon E5-2630 v4 (10C/20T AVX2) + 24GB DDR4 (Windows 10/11 x64)  
> **Архитектурный профиль:** 100% Offline-First / Air-Gapped Desktop IDE (Tauri v2 + React 19 + Monaco Editor Core + llama-server.exe + sqlite-vec)  

---

## 🧭 Навигация по разделу реализации

Настоящий каталог `docs/Roadmap/` содержит полную нормативную документацию сквозного процесса разработки и ввода в эксплуатацию среды **LocalGhost IDE**:

1. 📑 **[IMPLEMENTATION_PLAN.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md)** — **Генеральный мастер-план реализации системы:**
   - 7 сквозных фаз разработки (Фазы 0–6: от нативных риск-спайков до Packaged Release Gate).
   - Сквозная матрица трассировки всех **71 функционального модуля** ([FEAT-SCR01-001](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-001-recent-projects/README.md) .. [FEAT-SCR13-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-026-project-deployment-orchestrator-finalizer/README.md)).
   - Реализация всех **5 Киллер-фич** ([IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md)).
   - Граф зависимостей фаз, матрица состояний задач, контрольные ворота (Gates) и чеклист приемочных испытаний.

2. 🏛️ **[docs/Roadmap/Architecture/README.md](file:///k:/New%20project%20IDE/docs/Roadmap/Architecture/README.md)** — **Архитектура проекта и структура каталогов (Folder Architecture Baseline):**
   - Полная компонентная схема (Rust Core $\leftrightarrow$ React 19 Frontend).
   - Сквозное дерево каталогов репозитория: `src-tauri/`, `src/features/`, `bin/win32-x64/`, `tests/`.
   - Матрица маппинга всех 42 задач на конкретные файлы и модули.
   - Двухуровневое хранилище данных SQLite (глобальное vs локальное) и IPC-границы.

3. 📁 **[docs/Roadmap/Task/](file:///k:/New%20project%20IDE/docs/Roadmap/Task/)** — **Реестр детальных технических спецификаций задач (TASK-001 .. TASK-042):**
   - Каждая задача содержит: проблему пользователя, формулу ИКР, Given/When/Then контракт, архитектуру Rust/React/SQLite, UI State Matrix, тестовый план (Vitest/Rust) и чеклист Definition of Done.

---

## 🏗️ Сводная структура этапов реализации (Phases Overview)

```mermaid
flowchart TD
    subgraph P0 [" Фаза 0: Risk-First Technical Spikes & Core Foundation "]
        T001["TASK-001: Tauri v2 Core & JobObject Shell"]
        T002["TASK-002: Vulkan llama-server 28 Layers Spike"]
        T003["TASK-003: Air-Gapped Socket Guard 127.0.0.1"]
        T004["TASK-004: SQLite WAL + sqlite-vec Storage"]
        T005["TASK-005: ConPTY xterm.js Terminal Engine"]
    end

    subgraph P1 [" Фаза 1: Setup Wizard & Hardware Auto-Tuning (SCR-03 & SCR-05) "]
        T006["TASK-006: Hardware Audit Engine"]
        T007["TASK-007: VRAM Calculator & OOM Shield"]
        T008["TASK-008: Live Smoke Benchmark"]
        T009["TASK-009: Setup Wizard Controller"]
        T010["TASK-010: Model Registry Hot-Swap"]
    end

    subgraph P2 [" Фаза 2: Core Workspace & Critical Path End-to-End (SCR-01, SCR-02, SCR-04) "]
        T011["TASK-011: Welcome Screen Launcher"]
        T012["TASK-012: Monaco Editor & File Tree"]
        T013["TASK-013: Inline Agent Ctrl+K Overlay"]
        T014["TASK-014: Split Diff Viewer Engine"]
        T015["TASK-015: Subagent Pair Pipeline"]
        T016["TASK-016: Atomic Snapshot & Safe Undo"]
        T017["TASK-017: Checkpoint Timeline & Retention"]
        T018["TASK-018: On-Demand PTY Terminal"]
        T019["TASK-019: Telemetry Bar & Error Bridge"]
    end

    subgraph P3 [" Фаза 3: Active Adaptive Memory & Fast Command Palette (SCR-06 & SCR-08) "]
        T020["TASK-020: Declarative Rules Manager"]
        T021["TASK-021: Tree-Sitter AST & sqlite-vec Engine"]
        T022["TASK-022: RAG Inspector & Context Estimator"]
        T023["TASK-023: Episodic Memory Chronicle"]
        T024["TASK-024: Nucleo Matcher Quick Open"]
        T025["TASK-025: Unified Prefix Command Dispatcher"]
    end

    subgraph P4 [" Фаза 4: Developer Workflows: Git GUI & DAP Debugger (SCR-09 & SCR-10) "]
        T026["TASK-026: Native Git libgit2 Staging"]
        T027["TASK-027: AI Commit Generator"]
        T028["TASK-028: Commit Graph Branch Canvas"]
        T029["TASK-029: 3-Way Merge Conflict Resolver"]
        T030["TASK-030: Remote Sync & Secret Shield"]
        T031["TASK-031: DAP Debugger Session Engine"]
        T032["TASK-032: Scope Ghost Values Inspector"]
        T033["TASK-033: Debug REPL & AI Crash Analyzer"]
    end

    subgraph P5 [" Фаза 5: Settings, Model Hub, Extensions & Project Creation (SCR-07, 11, 12, 13) "]
        T034["TASK-034: Settings Cascade & Monaco JSON"]
        T035["TASK-035: Model Hub & Air-Gapped Gateway"]
        T036["TASK-036: Resumable Downloader & SHA-256"]
        T037["TASK-037: GGUF Header Parser & VRAM Fit"]
        T038["TASK-038: Offline VSIX Installer & Sentinel"]
        T039["TASK-039: AI Skills MCP & LSP Supervisor"]
        T040["TASK-040: Offline Templates & Collision Guard"]
        T041["TASK-041: AI Kickstart & Orchestrator CP-000"]
    end

    subgraph P6 [" Фаза 6: Multi-Screen Integration, Packaged App & Release Gate "]
        T042["TASK-042: NSIS Installer & Clean Machine Air-Gapped UAT"]
    end

    P0 ==> P1
    P1 ==> P2
    P2 ==> P3
    P3 ==> P4
    P4 ==> P5
    P5 ==> P6
```

---

## 📊 Матрица контрольных ворот (Gates Matrix)

| Gate | Название ворот | Критерий прохождения | Блокирующее действие при провале |
| :--- | :--- | :--- | :--- |
| **Gate C0** | Согласование намерений | Утвержден [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) и концепция 5 киллер-фич | Запрет на проектирование архитектуры |
| **Gate C1** | Архитектурный базис | Согласованы NFR, стек [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md), БД и [IMPLEMENTATION_PLAN.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md) | Запрет на написание прикладного кода |
| **Spike Gate** | Валидация нативных рисков | Реальный инференс `llama-server` на RX 580 (Vulkan 1.3), `sqlite-vec` на Xeon AVX2, изоляция сокетов | Остановка зависимых задач Фазы 1 и 2 |
| **Critical Path Gate** | Сквозной вертикальный срез | Сценарий: открытие проекта → правка кода через `Ctrl+K` → просмотр Diff → откат через `Ctrl+Alt+Z` работает end-to-end | Запрет на расширение функционала (Фазы 3–5) |
| **Packaged App Gate** | Пакетная верификация | Сборка NSIS инсталлятора, чистая установка на физический стенд без интернета | Запрет на релиз v1.0.0 |
| **Release Gate** | Пользовательская приемка | Успешное выполнение сквозных сценариев пользователем, подписанный `USER_ACCEPTED` | Запрет на закрытие проекта |

---

## 🛠️ Инженерный инструментарий и реестр навыков (Skills Ecosystem)

Все задачи генерального плана разработки ([TASK-001 .. TASK-042](file:///k:/New%20project%20IDE/docs/Roadmap/Task/README.md)) выполняются AI-агентами строго с использованием утвержденных навыков из каталога [`Skills/`](file:///k:/New%20project%20IDE/Skills/README.md):

1. **📐 Проектирование функционала:**
   - [`Skills/generate-feature/SKILL.md`](file:///k:/New%20project%20IDE/Skills/generate-feature/SKILL.md) (`/generate-feature`, `/feature`) — сбор требований, расчет ИКР по ВКП/ТРИЗ, паспорта фич (<2 мин) и двусторонняя привязка к экранам.
2. **🧭 Входной контроль ДО написания кода:**
   - [`Skills/dev-doc-guide/SKILL.md`](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md) (`/dev-guide`, `/doc-guide`) — обязательный аудит NFR (безопасность, лимит VRAM 7500 МБ, запрет AVX-512), схемы 36 таблиц БД SQLite и контрактов экранов перед стартом любой задачи.
3. **🎨 Верстка и UI-контракт:**
   - [`Skills/design-system/SKILL.md`](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md) (`/ui`, `/design`) — дизайн-система «Bright & Balanced Dark», точные токены OKLCH, типографика Unbounded/JetBrains Mono/Inter, запрет `#000000`, 60 FPS виртуализация.
4. **🧪 Контроль качества и тестирование:**
   - [`Skills/code-quality/SKILL.md`](file:///k:/New%20project%20IDE/Skills/code-quality/SKILL.md) (`/quality`) & [`Skills/test-writer/SKILL.md`](file:///k:/New%20project%20IDE/Skills/test-writer/SKILL.md) (`/test-writer`) — принцип «Ни строчки кода без тестов» (Vitest для TS, Cargo test с `tempfile` для Rust ядра).
5. **🛡️ Аппаратная и системная безопасность:**
   - [`Skills/air-gapped-shield/SKILL.md`](file:///k:/New%20project%20IDE/Skills/air-gapped-shield/SKILL.md) (`/shield`) — сокет 127.0.0.1, шлюзы Model Hub / Git, изоляция VSIX/MCP.
   - [`Skills/hardware-budget-sidecar/SKILL.md`](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar/SKILL.md) (`/hardware`) — бюджет AMD RX 580, nomic на CPU, Win32 JobObject.
   - [`Skills/win32-sidecar-supervisor/SKILL.md`](file:///k:/New%20project%20IDE/Skills/win32-sidecar-supervisor/SKILL.md) (`/sidecar`, `/win32-job`) — Win32 JobObject, MoveFileExW атомарный откат, защита от процессов-зомби.
   - [`Skills/database-transaction/SKILL.md`](file:///k:/New%20project%20IDE/Skills/database-transaction/SKILL.md) (`/db`) — WAL, Soft Delete, `cost_micros`, sqlite-vec.
6. **🧠 AST, Git и Отладка ядра:**
   - [`Skills/tree-sitter-rag/SKILL.md`](file:///k:/New%20project%20IDE/Skills/tree-sitter-rag/SKILL.md) (`/tree-sitter`) — AST-чанкинг, nomic-embed на CPU Xeon AVX2, KNN-поиск в sqlite-vec.
   - [`Skills/git2-engine/SKILL.md`](file:///k:/New%20project%20IDE/Skills/git2-engine/SKILL.md) (`/git2`) — нативный libgit2 без git.exe, Hunk Staging, Revwalk граф, Pre-Commit Secret Shield.
   - [`Skills/dap-debugger/SKILL.md`](file:///k:/New%20project%20IDE/Skills/dap-debugger/SKILL.md) (`/dap`) — протокол DAP, отладка GDB/LLDB/Node, Scope Ghost Values в Monaco, AI-анализ крашей.
7. **🖥️ Тяжелый UI и оптимизация памяти:**
   - [`Skills/monaco-xterm-expert/SKILL.md`](file:///k:/New%20project%20IDE/Skills/monaco-xterm-expert/SKILL.md) (`/monaco-xterm`) — Zero-Leak утилизация Monaco/xterm, WebGL fallback на Canvas, дебаунс сплит-панелей.
8. **📚 Выходная синхронизация ПОСЛЕ изменений:**
   - [`Skills/doc-updater/SKILL.md`](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md) (`/doc-updater`, `/docs-sync`) — поддержание документации в актуальном состоянии («Единая транзакция истины» Road Map 3.0).
9. **🦀 Аудит и релизная сборка Tauri v2:**
   - [`Skills/tauri-audit/SKILL.md`](file:///k:/New%20project%20IDE/Skills/tauri-audit/SKILL.md) (`/tauri-audit`, `/audit-tauri`) — валидация конфигурации `tauri.conf.json`, `Cargo.toml`, CSP, capabilities.
   - [`Skills/tauri-packager/SKILL.md`](file:///k:/New%20project%20IDE/Skills/tauri-packager/SKILL.md) (`/packager`, `/release-verify`) — NSIS инсталлятор, сайдкары llama-server/sqlite-vec, Clean Machine Audit (Gate C3).
10. **🎯 Сквозная оркестрация разработки:**
    - [`Skills/orchestrator/SKILL.md`](file:///k:/New%20project%20IDE/.agents/skills/orchestrator/SKILL.md) (`/orchestrator`, `/implement`) — конвейер субагентов «Кодер → Ревьюер» и соблюдение протокола Stop the Line.

Детальный реестр задач с распределением навыков по каждой задаче представлен в **[docs/Roadmap/Task/README.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/README.md)**.

