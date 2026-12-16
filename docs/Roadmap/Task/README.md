# Реестр детальных технических задач реализации (TASK-001 .. TASK-042)

> **Статус:** 📋 APPROVED / ACTIVE (Road Map 3.0 / Task Baseline)  
> **Прогресс:** 41 / 42 задач в статусе `✅ DEV_VERIFIED` (Фазы 0–5 полностью завершены; далее Фаза 6: `TASK-042` — Packaged App & Release Gate)  
> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Раздел:** `docs/Roadmap/Task/` — Детальные паспорта задач реализации  
> **Смежные разделы:**  
> - 📑 [docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md) — Генеральный мастер-план  
> - 🧭 [docs/Roadmap/Plan/README.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/README.md) — Фазовая дорожная карта и контрольные ворота  
> - 🛠️ [Skills/README.md](file:///k:/New%20project%20IDE/Skills/README.md) — Реестр специализированных навыков разработки ([dev-doc-guide](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [design-system](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [doc-updater](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md), [generate-feature](file:///k:/New%20project%20IDE/Skills/generate-feature/SKILL.md))  
> - 📜 [Rules/README.md](file:///k:/New%20project%20IDE/Rules/README.md) — Нормативные регламенты 01–08  

---

## 1. Инженерный цикл выполнения любой задачи (Task Execution Lifecycle)

Каждая задача из реестра выполняется AI-агентами по обязательному 5-этапному циклу Road Map 3.0 с использованием утвержденных навыков:

```
  ┌─────────────────────────┐
  │ 1. ВХОДНОЙ АУДИТ        │ ──> Активировать /dev-guide ([Skills/dev-doc-guide/SKILL.md])
  │ (Pre-Code Audit)        │     Проверить NFR, аппаратный бюджет (RX 580/Xeon), схему БД и экраны
  └───────────┬─────────────┘
              ▼
  ┌─────────────────────────┐
  │ 2. ДИЗАЙН И ЭРГОНОМИКА  │ ──> Активировать /ui ([Skills/design-system/SKILL.md])
  │ (Если затрагивается UI) │     Применить токены OKLCH, запрет #000000, тему Monaco, xterm, 60 FPS
  └───────────┬─────────────┘
              ▼
  ┌─────────────────────────┐
  │ 3. КОД И АВТОТЕСТЫ      │ ──> Активировать /quality ([Skills/code-quality-skill.md]) и /test-writer
  │ (Zero Untested Code)    │     100% покрытие Vitest для сторов/утилит, Cargo test с tempfile для ядра
  └───────────┬─────────────┘
              ▼
  ┌─────────────────────────┐
  │ 4. АКТУАЛИЗАЦИЯ ДОКОВ   │ ──> Активировать /doc-updater ([Skills/doc-updater/SKILL.md])
  │ (Единая транзакция)     │     Синхронизировать docs/Features/, docs/Screens/ и docs/Develop/Data Base/
  └───────────┬─────────────┘
              ▼
  ┌─────────────────────────┐
  │ 5. НЕЗАВИСИМОЕ РЕВЬЮ    │ ──> Активировать /pipeline ([Rules/08-subagent-pipeline-rules.md])
  │ (Coder -> Reviewer)     │     Вердикт REVIEW PASSED, снимок Checkpoint и Monaco Split Diff
  └─────────────────────────┘
```

---

## 2. Сводный реестр всех 42 задач с привязкой навыков

### Фаза 0: Risk-First Technical Spikes & Core Foundation

| Задача | Экран / Модуль | Целевые фичи | Применяемые навыки | Статус |
| :--- | :---: | :--- | :--- | :---: |
| **[TASK-001](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-001-tauri-core-shell.md)**: Tauri Shell & JobObject | Shell | `FEAT-SCR01-002` | `dev-doc-guide`, `hardware-budget`, `tauri-audit`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-002](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-002-vulkan-sidecar-spike.md)**: Vulkan Polaris 28 Layers | Sidecar | `FEAT-SCR05-011` | `dev-doc-guide`, `hardware-budget`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-003](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-003-air-gapped-network-shield.md)**: Socket Guard 127.0.0.1 | Network | `FEAT-SCR01-004` | `dev-doc-guide`, `air-gapped-shield`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-004](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-004-consolidated-storage-sqlite.md)**: SQLite WAL + sqlite-vec | Storage | `FEAT-SCR06-012` | `dev-doc-guide`, `database-transaction`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-005](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-005-portable-pty-terminal-engine.md)**: ConPTY xterm.js Engine | Terminal | `FEAT-SCR02-009` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |

### Фаза 1: Setup Wizard & Hardware Auto-Tuning (SCR-03 & SCR-05)

| Задача | Экран / Модуль | Целевые фичи | Применяемые навыки | Статус |
| :--- | :---: | :--- | :--- | :---: |
| **[TASK-006](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-006-hardware-audit-vulkan-validator.md)**: Hardware Audit | [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) | `FEAT-SCR03-006` | `dev-doc-guide`, `hardware-budget`, `design-system`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-007](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-007-model-selector-vram-safeguard.md)**: VRAM Calculator | [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) | `FEAT-SCR03-007` | `dev-doc-guide`, `hardware-budget`, `design-system`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-008](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-008-live-smoke-inference-benchmark.md)**: Live Smoke Benchmark | [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) | `FEAT-SCR03-008` | `dev-doc-guide`, `hardware-budget`, `design-system`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-009](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-009-wizard-step-controller-finalizer.md)**: Wizard Step Controller | [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) | `FEAT-SCR03-005`, `009` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-010](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-010-model-registry-hot-swap.md)**: Model Registry Hot-Swap | [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | `FEAT-SCR05-013`, `015` | `dev-doc-guide`, `hardware-budget`, `design-system`, `doc-updater` | `✅ DEV_VERIFIED` |

### Фаза 2: Core Workspace & Critical Path End-to-End (SCR-01, SCR-02, SCR-04)

| Задача | Экран / Модуль | Целевые фичи | Применяемые навыки | Статус |
| :--- | :---: | :--- | :--- | :---: |
| **[TASK-011](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-011-welcome-screen-launcher.md)**: Welcome Screen Launcher | [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) | `FEAT-SCR01-001`, `003` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-012](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-012-monaco-editor-workspace.md)**: Monaco Workspace & File Tree | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | `FEAT-SCR02-005` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-013](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-013-inline-agent-overlay.md)**: Inline Agent Overlay (Ctrl+K) | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | `FEAT-SCR02-006` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-014](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-014-split-diff-viewer.md)**: Split Diff Viewer Engine | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | `FEAT-SCR02-007` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-015](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-015-subagent-pair-pipeline.md)**: Subagent Pair Pipeline | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | `FEAT-SCR02-008` | `dev-doc-guide`, `orchestrator`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-016](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-016-atomic-snapshot-rollback-engine.md)**: Atomic Snapshot Engine | [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) | `FEAT-SCR04-005`, `008` | `dev-doc-guide`, `database-transaction`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-017](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-017-checkpoint-timeline-retention.md)**: Checkpoint Timeline | [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) | `FEAT-SCR04-006`, `010` | `dev-doc-guide`, `design-system`, `database-transaction`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-018](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-018-on-demand-pty-terminal.md)**: On-Demand PTY Terminal | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | `FEAT-SCR02-009` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-019](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-019-telemetry-bar-error-bridge.md)**: Telemetry Bar & Error Bridge | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | `FEAT-SCR02-010`, `009` | `dev-doc-guide`, `hardware-budget`, `design-system`, `doc-updater` | `✅ DEV_VERIFIED` |

### Фаза 3: Active Adaptive Memory & Fast Command Palette (SCR-06 & SCR-08)

| Задача | Экран / Модуль | Целевые фичи | Применяемые навыки | Статус |
| :--- | :---: | :--- | :--- | :---: |
| **[TASK-020](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-020-declarative-rules-manager.md)**: Declarative Rules Manager | [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) | `FEAT-SCR06-011`, `014` | `dev-doc-guide`, `design-system`, `database-transaction`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-021](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-021-tree-sitter-ast-sqlite-vec.md)**: AST Parser & sqlite-vec | [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) | `FEAT-SCR06-012` | `dev-doc-guide`, `database-transaction`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-022](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-022-rag-inspector-context-estimator.md)**: RAG Context Estimator | [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) | `FEAT-SCR06-013` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-023](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-023-episodic-memory-rules-bridge.md)**: Episodic Memory Chronicle | [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) | `FEAT-SCR06-015`, `016` | `dev-doc-guide`, `design-system`, `database-transaction`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-024](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-024-quick-open-nucleo-matcher.md)**: Quick Open Nucleo Matcher | [SCR-08](file:///k:/New%20project%20IDE/docs/Screens/SCR-08-quick-open-palette.md) | `FEAT-SCR08-017`, `018` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-025](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-025-command-dispatcher-semantic-search.md)**: Command Dispatcher | [SCR-08](file:///k:/New%20project%20IDE/docs/Screens/SCR-08-quick-open-palette.md) | `FEAT-SCR08-019`, `020` | `dev-doc-guide`, `design-system`, `database-transaction`, `doc-updater` | `✅ DEV_VERIFIED` |

### Фаза 4: Developer Workflows: Git GUI & DAP Debugger (SCR-09 & SCR-10)

| Задача | Экран / Модуль | Целевые фичи | Применяемые навыки | Статус |
| :--- | :---: | :--- | :--- | :---: |
| **[TASK-026](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-026-native-git-staging-manager.md)**: Git libgit2 Staging | [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) | `FEAT-SCR09-017` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-027](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-027-ai-commit-generator.md)**: AI Commit Generator | [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) | `FEAT-SCR09-018` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-028](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-028-commit-graph-branch-navigator.md)**: Commit Graph Canvas | [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) | `FEAT-SCR09-019` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-029](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-029-ai-merge-conflict-resolver.md)**: 3-Way Merge Resolver | [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) | `FEAT-SCR09-020` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-030](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-030-remote-sync-secret-shield.md)**: Remote Sync Secret Shield | [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) | `FEAT-SCR09-021`, `022` | `dev-doc-guide`, `air-gapped-shield`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-031](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-031-dap-session-debugger-engine.md)**: DAP Debugger Engine | [SCR-10](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md) | `FEAT-SCR10-017`, `018` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-032](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-032-scope-ghost-values-watch-inspector.md)**: Scope Ghost Values | [SCR-10](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md) | `FEAT-SCR10-019`, `020` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-033](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-033-debug-repl-ai-crash-analyzer.md)**: Debug REPL & Crash Analyzer | [SCR-10](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md) | `FEAT-SCR10-021`, `022` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |

### Фаза 5: Settings, Model Hub, Extensions & Project Creation (SCR-07, 11, 12, 13)

| Задача | Экран / Модуль | Целевые фичи | Применяемые навыки | Статус |
| :--- | :---: | :--- | :--- | :---: |
| **[TASK-034](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-034-scoped-settings-monaco-schema.md)**: Settings Cascade & JSON | [SCR-07](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md) | `FEAT-SCR07-011`..`016` | `dev-doc-guide`, `design-system`, `database-transaction`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-035](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-035-curated-model-catalog-gateway.md)**: Curated Model Catalog | [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) | `FEAT-SCR11-023`, `024` | `dev-doc-guide`, `air-gapped-shield`, `design-system`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-036](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-036-resumable-downloader-sha256-verifier.md)**: Resumable Downloader | [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) | `FEAT-SCR11-025`, `026` | `dev-doc-guide`, `air-gapped-shield`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-037](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-037-gguf-metadata-parser-vram-fit.md)**: GGUF Parser & VRAM Fit | [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) | `FEAT-SCR11-027`, `028` | `dev-doc-guide`, `hardware-budget`, `design-system`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-038](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-038-offline-vsix-installer-sentinel.md)**: Offline VSIX Installer | [SCR-12](file:///k:/New%20project%20IDE/docs/Screens/SCR-12-plugin-manager.md) | `FEAT-SCR12-022`..`024` | `dev-doc-guide`, `air-gapped-shield`, `design-system`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-039](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-039-ai-skills-mcp-lsp-supervisor.md)**: AI Skills MCP & LSP | [SCR-12](file:///k:/New%20project%20IDE/docs/Screens/SCR-12-plugin-manager.md) | `FEAT-SCR12-025`, `026` | `dev-doc-guide`, `hardware-budget`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-040](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-040-offline-templates-project-configurator.md)**: Offline Templates Engine | [SCR-13](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md) | `FEAT-SCR13-023`, `024` | `dev-doc-guide`, `design-system`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-041](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-041-ai-kickstart-deployment-orchestrator.md)**: AI Kickstart CP-000 | [SCR-13](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md) | `FEAT-SCR13-025`, `026` | `dev-doc-guide`, `design-system`, `database-transaction`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-043](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-043-multi-lora-adapter-attachment.md)**: Multi-LoRA Attachment (`.gguf`) | [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) / [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) | `REQ-LORA-001`..`006` | `hardware-budget`, `database-transaction`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |
| **[TASK-044](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-044-lora-safetensors-to-gguf-converter.md)**: LoRA Safetensors → GGUF Converter | [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) / [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) | `REQ-LORACONV-001`..`006` | `air-gapped-shield`, `win32-sidecar-supervisor`, `code-quality`, `doc-updater` | `✅ DEV_VERIFIED` |

### Фаза 6: Multi-Screen Integration, Packaged App & Release Gate

| Задача | Экран / Модуль | Целевые фичи | Применяемые навыки | Статус |
| :--- | :---: | :--- | :--- | :---: |
| **[TASK-042](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-042-packaged-app-release-verification.md)**: NSIS Installer & UAT | Release | Все 71 фича (SCR-01..13) + LoRA + Agentic Window | `dev-doc-guide`, `air-gapped-shield`, `hardware-budget`, `tauri-audit`, `tauri-packager`, `code-quality`, `doc-updater` | `🟡 PACKAGED_BUILT_PENDING_UAT` |

---

## 3. Навигация по связанной документации

- 📜 [docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md) — Генеральный план и критический путь
- 🏛️ [docs/Roadmap/Architecture/README.md](file:///k:/New%20project%20IDE/docs/Roadmap/Architecture/README.md) — Архитектурная карта компонентов
- 📦 [docs/Features/README.md](file:///k:/New%20project%20IDE/docs/Features/README.md) — Реестр всех 71 фичи системы
- 🖥️ [docs/Screens/README.md](file:///k:/New%20project%20IDE/docs/Screens/README.md) — Спецификации 13 экранов системы
- 🛠️ [Skills/README.md](file:///k:/New%20project%20IDE/Skills/README.md) — Реестр всех навыков
