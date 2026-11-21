# Реестр фич и функциональных модулей: LocalGhost IDE

> **Статус:** ✅ Утверждено (Road Map 3.0 / Traceability Matrix)  
> **Раздел:** `docs/Features/` — Модульные спецификации функционала и матрица прослеживаемости  
> **Смежные документы:**  
> - 📜 [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) — Главная продуктовая концепция и 5 киллер-фич  
> - 🍳 [CULINARY_GUIDE.md](file:///k:/New%20project%20IDE/docs/Features/CULINARY_GUIDE.md) — Кулинарный путеводитель по фичам и алгоритмам «для чайников»  
> - 🖥️ [Screens README.md](file:///k:/New%20project%20IDE/docs/Screens/README.md) — Реестр всех 13 экранов интерфейса (SCR-01 .. SCR-13)  
> - 📑 [IMPLEMENTATION_PLAN.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md) — Генеральный мастер-план разработки (Фазы 0–6)  
> - 📋 [Task README.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/README.md) — Реестр 42 инженерных задач реализации (TASK-001 .. TASK-042)  
> - 🎯 [Skills README.md](file:///k:/New%20project%20IDE/Skills/README.md) — Экосистема навыков AI-агентов ([generate-feature](file:///k:/New%20project%20IDE/Skills/generate-feature/SKILL.md), [dev-doc-guide](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [doc-updater](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md))  
> - 🛠️ [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Технический стек и расчет аппаратных ресурсов  
> - 🛡️ [AGENTS.md](file:///k:/New%20project%20IDE/AGENTS.md) — Регламент разработки и конвейер субагентов  

---

## 1. Концепция модульной документации фичей

В соответствии с нормативными стандартами **Road Map 3.0** и регламентом обновленного навыка `generate-feature`:
1. **Краткость главного файла:** Главный документ каждой фичи (`README.md` в каталоге фичи) читается **менее чем за 2 минуты** (~80–120 строк) и содержит лаконичный паспорт: статус MVP, трассировку, концепцию и ценность по ВКП/ТРИЗ, пользовательские истории, критерии приемки AC-1..AC-N, матрицу состояний UI и API-контракты.
2. **Продуктовое обоснование по модели ВКП и ТРИЗ (ИКР):** Каждая фича ОБЯЗАНА содержать раздел *«1. Концепция и ценность (Concept & Value Proposition — VKP & IFR)»*: оцифрованную проблему рынка/пользователя (Market Problem с измеримыми потерями времени/оттока) и формулу Идеального Конечного Результата (IFR / ИКР — система решает задачу сама с нулевыми затратами, локально и без барьеров).
3. **Детализация сложной логики (>20 строк):** Любая секция сложнее 20 строк выносится в отдельный детальный подфайл (`detail-*.md`) со схемами данных, ASCII-диаграммами алгоритмов Unicode (`─ │ ┌ ┐ └ ┘ ├ ┤ ┬ ┴ ┼`) и пограничными случаями (Edge Cases & Recovery).
4. **Двусторонняя связность с экранами:** Каждая фича строго привязана к экранам системы ([SCR-01 .. SCR-13](file:///k:/New%20project%20IDE/docs/Screens/README.md)), а файлы экранов обязательно содержат обратные ссылки на реализуемые фичи.
5. **Инженерная честность и аудит рисков:** При выявлении архитектурных или UX-конфликтов проводится аудит по формуле: *«Это ничему не противоречит? Или лучше сделать по-другому? Как лучше сделать: ...»*.

---

## 2. Матрица прослеживаемости фич (Traceability Matrix)

### Фичи экрана SCR-01 (Экран приветствия и запуска проектов / Welcome Screen)

| ID фичи | Название фичи | Киллер-фича / Домен | Экран | Главный документ | Детальный файл | Статус |
|:---|:---|:---|:---|:---|:---|:---:|
| **FEAT-SCR01-001** | [Менеджер недавних проектов](./FEAT-SCR01-001-recent-projects/README.md) | Управление проектами / Zero Friction | [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR01-001-recent-projects/README.md) | [detail-recent-projects-flow.md](./FEAT-SCR01-001-recent-projects/detail-recent-projects-flow.md) | ✅ Готово |
| **FEAT-SCR01-002** | [Аппаратный статус-монитор и автозагрузка AI](./FEAT-SCR01-002-hardware-status-monitor/README.md) | ⚡ Киллер-фича №1: Hardware Auto-Tuner | [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) → [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR01-002-hardware-status-monitor/README.md) | [detail-hardware-monitor-ipc.md](./FEAT-SCR01-002-hardware-status-monitor/detail-hardware-monitor-ipc.md) | ✅ Готово |
| **FEAT-SCR01-003** | [Панель быстрых действий запуска](./FEAT-SCR01-003-quick-start-launcher/README.md) | Точка входа / Нативный файловый диалог | [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) → [SCR-13](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md) | [README.md](./FEAT-SCR01-003-quick-start-launcher/README.md) | [detail-quick-launcher-dialog.md](./FEAT-SCR01-003-quick-start-launcher/detail-quick-launcher-dialog.md) | ✅ Готово |
| **FEAT-SCR01-004** | [Виджет сетевой изоляции Air-Gapped Shield](./FEAT-SCR01-004-air-gapped-shield-widget/README.md) | 🛡️ Киллер-фича №3: Local Ghost Shield | [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) → [SCR-07](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md) | [README.md](./FEAT-SCR01-004-air-gapped-shield-widget/README.md) | [detail-air-gapped-shield.md](./FEAT-SCR01-004-air-gapped-shield-widget/detail-air-gapped-shield.md) | ✅ Готово |

### Фичи экрана SCR-02 (Главное рабочее пространство IDE / Main Workspace Screen)

| ID фичи | Название фичи | Киллер-фича / Домен | Экран | Главный документ | Детальный файл | Статус |
|:---|:---|:---|:---|:---|:---|:---:|
| **FEAT-SCR02-005** | [Многовкладочный редактор Monaco и проводник файлов](./FEAT-SCR02-005-monaco-workspace-editor/README.md) | Редактор кода / Monaco Engine | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR02-005-monaco-workspace-editor/README.md) | [detail-monaco-editor-core.md](./FEAT-SCR02-005-monaco-workspace-editor/detail-monaco-editor-core.md) | ✅ Готово |
| **FEAT-SCR02-006** | [Инлайн-ассистент генерации и редактирования кода (Ctrl+K)](./FEAT-SCR02-006-inline-agent-overlay/README.md) | Инлайн AI-генерация / Quick Context | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR02-006-inline-agent-overlay/README.md) | [detail-inline-agent-overlay.md](./FEAT-SCR02-006-inline-agent-overlay/detail-inline-agent-overlay.md) | ✅ Готово |
| **FEAT-SCR02-007** | [Двухпанельный верификатор и инспектор диффов (Split Diff)](./FEAT-SCR02-007-split-diff-viewer/README.md) | Приемка правок нейросети / Monaco Diff | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR02-007-split-diff-viewer/README.md) | [detail-split-diff-flow.md](./FEAT-SCR02-007-split-diff-viewer/detail-split-diff-flow.md) | ✅ Готово |
| **FEAT-SCR02-008** | [Боковая панель AI-агента и конвейер «Кодер + Ревьюер»](./FEAT-SCR02-008-subagent-pair-pipeline/README.md) | 👥 Киллер-фича №5: Subagent Pair Pipeline | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR02-008-subagent-pair-pipeline/README.md) | [detail-subagent-pipeline-chat.md](./FEAT-SCR02-008-subagent-pair-pipeline/detail-subagent-pipeline-chat.md) | ✅ Готово |
| **FEAT-SCR02-009** | [Встроенный терминал по требованию (On-Demand PTY)](./FEAT-SCR02-009-on-demand-pty-terminal/README.md) | Rust Portable-PTY / ConPTY Terminal | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR02-009-on-demand-pty-terminal/README.md) | [detail-pty-terminal-ipc.md](./FEAT-SCR02-009-on-demand-pty-terminal/detail-pty-terminal-ipc.md) | ✅ Готово |
| **FEAT-SCR02-010** | [Аппаратный статус-бар и телеметрия инференса](./FEAT-SCR02-010-hardware-telemetry-bar/README.md) | ⚡ Киллер-фича №1 & 🛡️ Киллер-фича №3 | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR02-010-hardware-telemetry-bar/README.md) | [detail-hardware-telemetry-bar.md](./FEAT-SCR02-010-hardware-telemetry-bar/detail-hardware-telemetry-bar.md) | ✅ Готово |

### Фичи экрана SCR-03 (Мастер первичной настройки / First Run Setup Wizard)

| ID фичи | Название фичи | Киллер-фича / Домен | Экран | Главный документ | Детальный файл | Статус |
|:---|:---|:---|:---|:---|:---|:---:|
| **FEAT-SCR03-005** | [Пошаговый контроллер визарда и навигации](./FEAT-SCR03-005-wizard-step-controller/README.md) | Управление состоянием / State Machine | [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) → [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) / [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR03-005-wizard-step-controller/README.md) | [detail-wizard-controller-flow.md](./FEAT-SCR03-005-wizard-step-controller/detail-wizard-controller-flow.md) | ✅ Готово |
| **FEAT-SCR03-006** | [Аппаратный аудит и валидация Vulkan/Sidecar](./FEAT-SCR03-006-hardware-audit-engine-validator/README.md) | ⚡ Киллер-фича №1 & 🛡️ Киллер-фича №3 | [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) → [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR03-006-hardware-audit-engine-validator/README.md) | [detail-hardware-audit-engine.md](./FEAT-SCR03-006-hardware-audit-engine-validator/detail-hardware-audit-engine.md) | ✅ Готово |
| **FEAT-SCR03-007** | [Селектор моделей и визуальный калькулятор VRAM](./FEAT-SCR03-007-model-selector-vram-calculator/README.md) | Предотвращение OOM / AMD RX 580 VRAM | [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) → [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) | [README.md](./FEAT-SCR03-007-model-selector-vram-calculator/README.md) | [detail-model-vram-calculator.md](./FEAT-SCR03-007-model-selector-vram-calculator/detail-model-vram-calculator.md) | ✅ Готово |
| **FEAT-SCR03-008** | [Интерактивный Smoke-бенчмарк инференса](./FEAT-SCR03-008-inference-smoke-benchmark/README.md) | ⚡ Киллер-фича №1: Live Vulkan Benchmark | [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) → [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR03-008-inference-smoke-benchmark/README.md) | [detail-smoke-benchmark-telemetry.md](./FEAT-SCR03-008-inference-smoke-benchmark/detail-smoke-benchmark-telemetry.md) | ✅ Готово |
| **FEAT-SCR03-009** | [Генератор аппаратного профиля и финализатор старта](./FEAT-SCR03-009-hardware-profile-startup-finalizer/README.md) | Конфигурация среды / Атомарная запись | [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) → [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) / [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) / [SCR-13](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md) | [README.md](./FEAT-SCR03-009-hardware-profile-startup-finalizer/README.md) | [detail-hardware-profile-persistence.md](./FEAT-SCR03-009-hardware-profile-startup-finalizer/detail-hardware-profile-persistence.md) | ✅ Готово |

### Фичи экрана SCR-04 (Панель истории чекпоинтов и отката / Checkpoint History & Rollback)

| ID фичи | Название фичи | Киллер-фича / Домен | Экран | Главный документ | Детальный файл | Статус |
|:---|:---|:---|:---|:---|:---|:---:|
| **FEAT-SCR04-005** | [Движок создания атомарных снимков](./FEAT-SCR04-005-atomic-snapshot-engine/README.md) | ⏱️ Киллер-фича №4: Atomic Snapshot Engine | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) → [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) | [README.md](./FEAT-SCR04-005-atomic-snapshot-engine/README.md) | [detail-snapshot-engine-storage.md](./FEAT-SCR04-005-atomic-snapshot-engine/detail-snapshot-engine-storage.md) | ✅ Готово |
| **FEAT-SCR04-006** | [Хронологический таймлайн и инспектор чекпоинтов](./FEAT-SCR04-006-checkpoint-timeline-inspector/README.md) | Навигация и фильтрация / 60 FPS Virtualization | [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) | [README.md](./FEAT-SCR04-006-checkpoint-timeline-inspector/README.md) | [detail-timeline-filtering-logic.md](./FEAT-SCR04-006-checkpoint-timeline-inspector/detail-timeline-filtering-logic.md) | ✅ Готово |
| **FEAT-SCR04-007** | [Встроенный инспектор различий](./FEAT-SCR04-007-snapshot-diff-viewer/README.md) | Визуализация изменений / Monaco Diff | [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR04-007-snapshot-diff-viewer/README.md) | [detail-monaco-diff-integration.md](./FEAT-SCR04-007-snapshot-diff-viewer/detail-monaco-diff-integration.md) | ✅ Готово |
| **FEAT-SCR04-008** | [Механизм мгновенного атомарного отката](./FEAT-SCR04-008-atomic-rollback-safe-undo/README.md) | ⏱️ Киллер-фича №4: Instant Rollback & Safe Undo | [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR04-008-atomic-rollback-safe-undo/README.md) | [detail-atomic-rollback-protocol.md](./FEAT-SCR04-008-atomic-rollback-safe-undo/detail-atomic-rollback-protocol.md) | ✅ Готово |
| **FEAT-SCR04-009** | [Мост обучения на ошибках и экспорта в Git](./FEAT-SCR04-009-error-learning-git-bridge/README.md) | 🧠 Синергия Киллер-фич №4 + №2 + Git | [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) → [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) / [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) | [README.md](./FEAT-SCR04-009-error-learning-git-bridge/README.md) | [detail-rules-git-bridge-flow.md](./FEAT-SCR04-009-error-learning-git-bridge/detail-rules-git-bridge-flow.md) | ✅ Готово |
| **FEAT-SCR04-010** | [Управление хранилищем и автоочистка чекпоинтов](./FEAT-SCR04-010-checkpoint-storage-retention/README.md) | Оптимизация диска / SQLite Auto-Vacuum | [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) → [SCR-07](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md) | [README.md](./FEAT-SCR04-010-checkpoint-storage-retention/README.md) | [detail-storage-retention-vacuum.md](./FEAT-SCR04-010-checkpoint-storage-retention/detail-storage-retention-vacuum.md) | ✅ Готово |

### Фичи экрана SCR-05 (Hardware Auto-Tuner & Управление моделями / Hardware Profiler & Model Manager)

| ID фичи | Название фичи | Киллер-фича / Домен | Экран | Главный документ | Детальный файл | Статус |
|:---|:---|:---|:---|:---|:---|:---:|
| **FEAT-SCR05-011** | [Автоматический профилировщик и расчет оптимума VRAM](./FEAT-SCR05-011-auto-tune-optimizer/README.md) | ⚡ Киллер-фича №1: Auto-Tune Optimizer Engine | [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR05-011-auto-tune-optimizer/README.md) | [detail-vram-optimizer-flow.md](./FEAT-SCR05-011-auto-tune-optimizer/detail-vram-optimizer-flow.md) | ✅ Готово |
| **FEAT-SCR05-012** | [Превентивная защита от переполнения VRAM и OOM Shield](./FEAT-SCR05-012-vram-overcommit-safeguard/README.md) | ⚡ Киллер-фича №1: VRAM Overcommit Safeguard | [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR05-012-vram-overcommit-safeguard/README.md) | [detail-oom-shield-recovery.md](./FEAT-SCR05-012-vram-overcommit-safeguard/detail-oom-shield-recovery.md) | ✅ Готово |
| **FEAT-SCR05-013** | [Менеджер локального модельного ряда и горячая смена](./FEAT-SCR05-013-model-registry-hot-swap/README.md) | ⚡ Киллер-фича №1: Hot-Swap & Model Registry | [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) → [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) | [README.md](./FEAT-SCR05-013-model-registry-hot-swap/README.md) | [detail-hot-swap-pipeline.md](./FEAT-SCR05-013-model-registry-hot-swap/detail-hot-swap-pipeline.md) | ✅ Готово |
| **FEAT-SCR05-014** | [Интерактивный экспресс-бенчмарк инференса](./FEAT-SCR05-014-live-inference-benchmark/README.md) | ⚡ Киллер-фича №1: Live Vulkan Benchmark | [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR05-014-live-inference-benchmark/README.md) | [detail-live-benchmark-telemetry.md](./FEAT-SCR05-014-live-inference-benchmark/detail-live-benchmark-telemetry.md) | ✅ Готово |
| **FEAT-SCR05-015** | [Супервизор процесса Sidecar и самовосстановление](./FEAT-SCR05-015-sidecar-supervisor-recovery/README.md) | ⚡ Киллер-фича №1: Process Supervisor & Recovery | [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR05-015-sidecar-supervisor-recovery/README.md) | [detail-sidecar-supervisor-ipc.md](./FEAT-SCR05-015-sidecar-supervisor-recovery/detail-sidecar-supervisor-ipc.md) | ✅ Готово |

### Фичи экрана SCR-06 (База знаний и адаптивная память / Active Adaptive Memory & Knowledge Base)

| ID фичи | Название фичи | Киллер-фича / Домен | Экран | Главный документ | Детальный файл | Статус |
|:---|:---|:---|:---|:---|:---|:---:|
| **FEAT-SCR06-011** | [Декларативный менеджер правил и привычек](./FEAT-SCR06-011-declarative-rules-manager/README.md) | 🧠 Киллер-фича №2: Active Adaptive Memory | [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) ↔ [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR06-011-declarative-rules-manager/README.md) | [detail-declarative-rules-flow.md](./FEAT-SCR06-011-declarative-rules-manager/detail-declarative-rules-flow.md) | ✅ Готово |
| **FEAT-SCR06-012** | [Семантический AST-векторизатор и база знаний](./FEAT-SCR06-012-vector-ast-knowledge-engine/README.md) | 🧠 Киллер-фича №2 / sqlite-vec (AVX2, 0 MB VRAM) | [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) ↔ [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR06-012-vector-ast-knowledge-engine/README.md) | [detail-ast-vector-indexer-pipeline.md](./FEAT-SCR06-012-vector-ast-knowledge-engine/detail-ast-vector-indexer-pipeline.md) | ✅ Готово |
| **FEAT-SCR06-013** | [Интерактивный RAG-инспектор и калькулятор контекста](./FEAT-SCR06-013-rag-inspector-context-estimator/README.md) | 🧠 RAG Inspector / Прозрачность инъекций | [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR06-013-rag-inspector-context-estimator/README.md) | [detail-rag-inspector-ranking-bench.md](./FEAT-SCR06-013-rag-inspector-context-estimator/detail-rag-inspector-ranking-bench.md) | ✅ Готово |
| **FEAT-SCR06-014** | [Интеллектуальный резолвер конфликтов правил](./FEAT-SCR06-014-rule-conflict-resolver/README.md) | Предотвращение галлюцинаций / AI Consistency | [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) | [README.md](./FEAT-SCR06-014-rule-conflict-resolver/README.md) | [detail-rule-conflict-resolution-flow.md](./FEAT-SCR06-014-rule-conflict-resolver/detail-rule-conflict-resolution-flow.md) | ✅ Готово |
| **FEAT-SCR06-015** | [Журнал автообучения и эпизодическая хроника](./FEAT-SCR06-015-episodic-memory-chronicle/README.md) | Эпизодическая память / Трекинг пользы | [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) ↔ [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) | [README.md](./FEAT-SCR06-015-episodic-memory-chronicle/README.md) | [detail-episodic-memory-ledger.md](./FEAT-SCR06-015-episodic-memory-chronicle/detail-episodic-memory-ledger.md) | ✅ Готово |
| **FEAT-SCR06-016** | [Шлюз импорта, экспорта и Git-синхронизации](./FEAT-SCR06-016-rules-import-export-bridge/README.md) | Миграция .cursorrules / Командный Git | [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) → [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) | [README.md](./FEAT-SCR06-016-rules-import-export-bridge/README.md) | [detail-rules-git-import-export.md](./FEAT-SCR06-016-rules-import-export-bridge/detail-rules-git-import-export.md) | ✅ Готово |

### Фичи экрана SCR-07 (Модальное окно настроек IDE / Settings Modal)

| ID фичи | Название фичи | Киллер-фича / Домен | Экран | Главный документ | Детальный файл | Статус |
|:---|:---|:---|:---|:---|:---|:---:|
| **FEAT-SCR07-011** | [Двухуровневый менеджер конфигурации и каскадного переопределения](./FEAT-SCR07-011-scoped-settings-cascade-manager/README.md) | Конфигурация среды / Scoped Settings | [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) / [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) → [SCR-07](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md) | [README.md](./FEAT-SCR07-011-scoped-settings-cascade-manager/README.md) | [detail-scoped-cascade-persistence.md](./FEAT-SCR07-011-scoped-settings-cascade-manager/detail-scoped-cascade-persistence.md) | ✅ Готово |
| **FEAT-SCR07-012** | [Реактивный Hot-Reload и движок внешнего вида](./FEAT-SCR07-012-reactive-appearance-hot-reload/README.md) | Внешний вид и темы / Monaco Engine | [SCR-07](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR07-012-reactive-appearance-hot-reload/README.md) | [detail-appearance-hot-reload-engine.md](./FEAT-SCR07-012-reactive-appearance-hot-reload/detail-appearance-hot-reload-engine.md) | ✅ Готово |
| **FEAT-SCR07-013** | [Интеллектуальный нечеткий поиск и навигатор категорий](./FEAT-SCR07-013-settings-fuzzy-search-navigator/README.md) | Навигация и фильтрация / Fuzzy Search | [SCR-07](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md) | [README.md](./FEAT-SCR07-013-settings-fuzzy-search-navigator/README.md) | [detail-settings-search-indexing.md](./FEAT-SCR07-013-settings-fuzzy-search-navigator/detail-settings-search-indexing.md) | ✅ Готово |
| **FEAT-SCR07-014** | [Менеджер горячих клавиш и детектор конфликтов](./FEAT-SCR07-014-keybindings-conflict-resolver/README.md) | Управление клавиатурой / Conflict Resolver | [SCR-07](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR07-014-keybindings-conflict-resolver/README.md) | [detail-keybindings-conflict-resolution.md](./FEAT-SCR07-014-keybindings-conflict-resolver/detail-keybindings-conflict-resolution.md) | ✅ Готово |
| **FEAT-SCR07-015** | [Двусторонний редактор настроек Monaco JSON и валидатор схемы](./FEAT-SCR07-015-dual-settings-monaco-json-editor/README.md) | Конфигурация среды / Monaco JSON Schema | [SCR-07](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md) | [README.md](./FEAT-SCR07-015-dual-settings-monaco-json-editor/README.md) | [detail-dual-settings-sync-schema.md](./FEAT-SCR07-015-dual-settings-monaco-json-editor/detail-dual-settings-sync-schema.md) | ✅ Готово |
| **FEAT-SCR07-016** | [Конфигуратор параметров локального ИИ и профиля Vulkan](./FEAT-SCR07-016-ai-inference-hardware-configurator/README.md) | ⚡ Киллер-фича №1 & 👥 Киллер-фича №5 | [SCR-07](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md) → [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) / [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) | [README.md](./FEAT-SCR07-016-ai-inference-hardware-configurator/README.md) | [detail-inference-hardware-tuner.md](./FEAT-SCR07-016-ai-inference-hardware-configurator/detail-inference-hardware-tuner.md) | ✅ Готово |

### Фичи экрана SCR-08 (Быстрый поиск файлов и командная палитра / Quick Open & Command Palette)

| ID фичи | Название фичи | Киллер-фича / Домен | Экран | Главный документ | Детальный файл | Статус |
|:---|:---|:---|:---|:---|:---|:---:|
| **FEAT-SCR08-017** | [Клавиатурный оверлей и фокус-менеджер](./FEAT-SCR08-017-quick-open-overlay-focus-engine/README.md) | Навигация и оверлей / Focus Trap | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) → [SCR-08](file:///k:/New%20project%20IDE/docs/Screens/SCR-08-quick-open-palette.md) | [README.md](./FEAT-SCR08-017-quick-open-overlay-focus-engine/README.md) | [detail-overlay-focus-lifecycle.md](./FEAT-SCR08-017-quick-open-overlay-focus-engine/detail-overlay-focus-lifecycle.md) | ✅ Готово |
| **FEAT-SCR08-018** | [Высокоскоростной нечеткий поисковик файлов](./FEAT-SCR08-018-nucleo-fuzzy-file-matcher/README.md) | Rust nucleo-matcher / RAM Cache (<2 мс) | [SCR-08](file:///k:/New%20project%20IDE/docs/Screens/SCR-08-quick-open-palette.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR08-018-nucleo-fuzzy-file-matcher/README.md) | [detail-nucleo-matcher-cache-pipeline.md](./FEAT-SCR08-018-nucleo-fuzzy-file-matcher/detail-nucleo-matcher-cache-pipeline.md) | ✅ Готово |
| **FEAT-SCR08-019** | [Единый префиксный диспетчер и командная палитра](./FEAT-SCR08-019-unified-prefix-command-dispatcher/README.md) | Диспетчер команд / Реестр действий | [SCR-08](file:///k:/New%20project%20IDE/docs/Screens/SCR-08-quick-open-palette.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) / [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR08-019-unified-prefix-command-dispatcher/README.md) | [detail-prefix-dispatcher-action-registry.md](./FEAT-SCR08-019-unified-prefix-command-dispatcher/detail-prefix-dispatcher-action-registry.md) | ✅ Готово |
| **FEAT-SCR08-020** | [Семантический RAG-поиск по коду и правилам](./FEAT-SCR08-020-semantic-rag-rules-search-engine/README.md) | 🧠 Киллер-фича №2: Active Adaptive Memory | [SCR-08](file:///k:/New%20project%20IDE/docs/Screens/SCR-08-quick-open-palette.md) → [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) | [README.md](./FEAT-SCR08-020-semantic-rag-rules-search-engine/README.md) | [detail-semantic-rag-search-pipeline.md](./FEAT-SCR08-020-semantic-rag-rules-search-engine/detail-semantic-rag-search-pipeline.md) | ✅ Готово |
| **FEAT-SCR08-021** | [Навигатор символов AST и переход к строке](./FEAT-SCR08-021-ast-symbol-navigator-line-jump/README.md) | Monaco AST Symbols / Go to Line | [SCR-08](file:///k:/New%20project%20IDE/docs/Screens/SCR-08-quick-open-palette.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR08-021-ast-symbol-navigator-line-jump/README.md) | [detail-ast-symbol-line-jump-engine.md](./FEAT-SCR08-021-ast-symbol-navigator-line-jump/detail-ast-symbol-line-jump-engine.md) | ✅ Готово |
| **FEAT-SCR08-022** | [Поиск чекпоинтов и мост мгновенного отката](./FEAT-SCR08-022-checkpoint-search-rollback-bridge/README.md) | ⏱️ Киллер-фича №4: Instant Rollback Bridge | [SCR-08](file:///k:/New%20project%20IDE/docs/Screens/SCR-08-quick-open-palette.md) → [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) | [README.md](./FEAT-SCR08-022-checkpoint-search-rollback-bridge/README.md) | [detail-checkpoint-search-rollback-flow.md](./FEAT-SCR08-022-checkpoint-search-rollback-bridge/detail-checkpoint-search-rollback-flow.md) | ✅ Готово |

### Фичи экрана SCR-09 (Панель контроля версий / Source Control / Git GUI)

| ID фичи | Название фичи | Киллер-фича / Домен | Экран | Главный документ | Детальный файл | Статус |
|:---|:---|:---|:---|:---|:---|:---:|
| **FEAT-SCR09-017** | [Нативный менеджер стейджинга и рабочих копий](./FEAT-SCR09-017-native-git-staging-manager/README.md) | Ядро libgit2 / Zero Latency / Safety Discard | [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) / [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) | [README.md](./FEAT-SCR09-017-native-git-staging-manager/README.md) | [detail-staging-working-tree-flow.md](./FEAT-SCR09-017-native-git-staging-manager/detail-staging-working-tree-flow.md) | ✅ Готово |
| **FEAT-SCR09-018** | [Интеллектуальный генератор коммитов Conventional Commits](./FEAT-SCR09-018-ai-commit-generator/README.md) | ⚡ Киллер-фича №1 (Vulkan RX 580) + 🧠 Киллер-фича №2 | [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) → [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) / [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR09-018-ai-commit-generator/README.md) | [detail-ai-commit-generation-pipeline.md](./FEAT-SCR09-018-ai-commit-generator/detail-ai-commit-generation-pipeline.md) | ✅ Готово |
| **FEAT-SCR09-019** | [Интерактивный визуализатор графа коммитов и веток](./FEAT-SCR09-019-commit-graph-branch-navigator/README.md) | Полноэкранный репозиторий / 60 FPS Canvas Graph | [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) / [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) | [README.md](./FEAT-SCR09-019-commit-graph-branch-navigator/README.md) | [detail-commit-graph-renderer-pipeline.md](./FEAT-SCR09-019-commit-graph-branch-navigator/detail-commit-graph-renderer-pipeline.md) | ✅ Готово |
| **FEAT-SCR09-020** | [Интеллектуальный трехпанельный резолвер конфликтов слияния](./FEAT-SCR09-020-ai-merge-conflict-resolver/README.md) | 3-Way Merge / AI Intent Synthesis / Vitest | [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR09-020-ai-merge-conflict-resolver/README.md) | [detail-merge-conflict-resolution-flow.md](./FEAT-SCR09-020-ai-merge-conflict-resolver/detail-merge-conflict-resolution-flow.md) | ✅ Готово |
| **FEAT-SCR09-021** | [Сетевой шлюз удаленной синхронизации и Pre-Commit сканер](./FEAT-SCR09-021-remote-sync-precommit-shield/README.md) | 🛡️ Киллер-фича №3: Local Ghost Shield / Secret Guard | [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) → [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) / [SCR-07](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md) | [README.md](./FEAT-SCR09-021-remote-sync-precommit-shield/README.md) | [detail-air-gapped-sync-secret-scanner.md](./FEAT-SCR09-021-remote-sync-precommit-shield/detail-air-gapped-sync-secret-scanner.md) | ✅ Готово |
| **FEAT-SCR09-022** | [Менеджер жизненного цикла репозитория и аварийного восстановления](./FEAT-SCR09-022-repository-lifecycle-lock-supervisor/README.md) | Отказоустойчивость / git init / index.lock Auto-Heal | [SCR-09](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md) → [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) / [SCR-13](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md) | [README.md](./FEAT-SCR09-022-repository-lifecycle-lock-supervisor/README.md) | [detail-repo-lifecycle-recovery-flow.md](./FEAT-SCR09-022-repository-lifecycle-lock-supervisor/detail-repo-lifecycle-recovery-flow.md) | ✅ Готово |

### Фичи экрана SCR-10 (Панель визуальной отладки / Debugger GUI & Control)

| ID фичи | Название фичи | Киллер-фича / Домен | Экран | Главный документ | Детальный файл | Статус |
|:---|:---|:---|:---|:---|:---|:---:|
| **FEAT-SCR10-017** | [Движок управления сессиями DAP и изоляцией отладки](./FEAT-SCR10-017-dap-session-airgapped-engine/README.md) | 🛡️ Киллер-фича №3: Local Ghost Shield (127.0.0.1) | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) → [SCR-10](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md) | [README.md](./FEAT-SCR10-017-dap-session-airgapped-engine/README.md) | [detail-dap-session-lifecycle.md](./FEAT-SCR10-017-dap-session-airgapped-engine/detail-dap-session-lifecycle.md) | ✅ Готово |
| **FEAT-SCR10-018** | [Контроллер точек останова и пошагового выполнения](./FEAT-SCR10-018-breakpoint-stepping-controller/README.md) | Пошаговое выполнение / Плавающий тулбар | [SCR-10](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md) ↔ [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR10-018-breakpoint-stepping-controller/README.md) | [detail-breakpoint-stepping-flow.md](./FEAT-SCR10-018-breakpoint-stepping-controller/detail-breakpoint-stepping-flow.md) | ✅ Готово |
| **FEAT-SCR10-019** | [Инспектор переменных Scope, инлайн-значений и Watch-выражений](./FEAT-SCR10-019-scope-ghost-values-watch-inspector/README.md) | Инлайн-значения Ghost Values / Scope Inspector | [SCR-10](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md) ↔ [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR10-019-scope-ghost-values-watch-inspector/README.md) | [detail-scope-ghost-watch-pipeline.md](./FEAT-SCR10-019-scope-ghost-values-watch-inspector/detail-scope-ghost-watch-pipeline.md) | ✅ Готово |
| **FEAT-SCR10-020** | [Навигатор стека вызовов и многопоточного контекста](./FEAT-SCR10-020-call-stack-thread-navigator/README.md) | Call Stack & Threads / Фильтрация skipFiles | [SCR-10](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR10-020-call-stack-thread-navigator/README.md) | [detail-call-stack-thread-navigator.md](./FEAT-SCR10-020-call-stack-thread-navigator/detail-call-stack-thread-navigator.md) | ✅ Готово |
| **FEAT-SCR10-021** | [Интерактивная консоль отладки Debug REPL](./FEAT-SCR10-021-interactive-debug-repl-console/README.md) | REPL-консоль / DAP Evaluate / IntelliSense | [SCR-10](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md) ↔ [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR10-021-interactive-debug-repl-console/README.md) | [detail-debug-repl-console-flow.md](./FEAT-SCR10-021-interactive-debug-repl-console/detail-debug-repl-console-flow.md) | ✅ Готово |
| **FEAT-SCR10-022** | [Интеллектуальный анализатор сбоев ИИ и мост отката](./FEAT-SCR10-022-ai-crash-analyzer-rollback-bridge/README.md) | 👥 Киллер-фича №5 + ⏱️ №4 + 🧠 №2 | [SCR-10](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md) → [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) / [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) | [README.md](./FEAT-SCR10-022-ai-crash-analyzer-rollback-bridge/README.md) | [detail-ai-crash-analyzer-bridge.md](./FEAT-SCR10-022-ai-crash-analyzer-rollback-bridge/detail-ai-crash-analyzer-bridge.md) | ✅ Готово |

### Фичи экрана SCR-11 (Каталог и загрузчик моделей / Model Hub & Downloader)

| ID фичи | Название фичи | Киллер-фича / Домен | Экран | Главный документ | Детальный файл | Статус |
|:---|:---|:---|:---|:---|:---|:---:|
| **FEAT-SCR11-023** | [Витрина проверенного каталога и классификатор моделей](./FEAT-SCR11-023-curated-model-catalog/README.md) | ⚡ Киллер-фича №1 & 🧠 Киллер-фича №2 | [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) ↔ [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) / [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) | [README.md](./FEAT-SCR11-023-curated-model-catalog/README.md) | [detail-model-catalog-indexing.md](./FEAT-SCR11-023-curated-model-catalog/detail-model-catalog-indexing.md) | ✅ Готово |
| **FEAT-SCR11-024** | [Защитный сетевой шлюз Air-Gapped Shield и контроль подключений](./FEAT-SCR11-024-air-gapped-download-gateway/README.md) | 🛡️ Киллер-фича №3: Local Ghost Shield / Consent Firewall | [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) → [SCR-07](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md) | [README.md](./FEAT-SCR11-024-air-gapped-download-gateway/README.md) | [detail-air-gapped-gateway-protocol.md](./FEAT-SCR11-024-air-gapped-download-gateway/detail-air-gapped-gateway-protocol.md) | ✅ Готово |
| **FEAT-SCR11-025** | [Нативный многопоточный возобновляемый загрузчик весов](./FEAT-SCR11-025-resumable-chunk-downloader/README.md) | Rust Tokio HTTP-Range / 4 Чанка / Sparse Part File | [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) → [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) | [README.md](./FEAT-SCR11-025-resumable-chunk-downloader/README.md) | [detail-chunk-download-engine.md](./FEAT-SCR11-025-resumable-chunk-downloader/detail-chunk-download-engine.md) | ✅ Готово |
| **FEAT-SCR11-026** | [Потоковый SIMD-верификатор контрольной суммы SHA-256](./FEAT-SCR11-026-sha256-integrity-verifier/README.md) | SIMD AVX2 Xeon Crypto / Hugging Face Integrity Guard | [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) → [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR11-026-sha256-integrity-verifier/README.md) | [detail-sha256-simd-verifier.md](./FEAT-SCR11-026-sha256-integrity-verifier/detail-sha256-simd-verifier.md) | ✅ Готово |
| **FEAT-SCR11-027** | [Менеджер локального хранилища, Drag & Drop и инспектор метаданных GGML](./FEAT-SCR11-027-local-model-storage-inspector/README.md) | Drag & Drop / Парсер заголовка GGUF v3 (<20 мс) | [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) ↔ [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR11-027-local-model-storage-inspector/README.md) | [detail-gguf-metadata-parser.md](./FEAT-SCR11-027-local-model-storage-inspector/detail-gguf-metadata-parser.md) | ✅ Готово |
| **FEAT-SCR11-028** | [Динамический калькулятор VRAM Fit и диспетчер горячей активации](./FEAT-SCR11-028-vram-fit-hot-swap-dispatcher/README.md) | ⚡ Киллер-фича №1: Hardware Auto-Tuner & Hot-Swap | [SCR-11](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md) → [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) / [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) | [README.md](./FEAT-SCR11-028-vram-fit-hot-swap-dispatcher/README.md) | [detail-vram-fit-hot-swap-flow.md](./FEAT-SCR11-028-vram-fit-hot-swap-dispatcher/detail-vram-fit-hot-swap-flow.md) | ✅ Готово |

### Фичи экрана SCR-12 (Менеджер расширений и плагинов / Plugin Manager)

| ID фичи | Название фичи | Киллер-фича / Домен | Экран | Главный документ | Детальный файл | Статус |
|:---|:---|:---|:---|:---|:---|:---:|
| **FEAT-SCR12-022** | [Двухпанельный навигатор расширений и реестр активных плагинов](./FEAT-SCR12-022-dual-panel-extension-navigator/README.md) | Навигация и реестр / 100% Offline-First | [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) → [SCR-12](file:///k:/New%20project%20IDE/docs/Screens/SCR-12-plugin-manager.md) | [README.md](./FEAT-SCR12-022-dual-panel-extension-navigator/README.md) | [detail-extension-navigator-state-machine.md](./FEAT-SCR12-022-dual-panel-extension-navigator/detail-extension-navigator-state-machine.md) | ✅ Готово |
| **FEAT-SCR12-023** | [Оффлайн-установщик пакетов VSIX и аудит песочницы Shield](./FEAT-SCR12-023-offline-vsix-installer-shield-audit/README.md) | 🛡️ Киллер-фича №3: Local Ghost Shield | [SCR-12](file:///k:/New%20project%20IDE/docs/Screens/SCR-12-plugin-manager.md) → [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) | [README.md](./FEAT-SCR12-023-offline-vsix-installer-shield-audit/README.md) | [detail-vsix-unpacking-shield-audit-pipeline.md](./FEAT-SCR12-023-offline-vsix-installer-shield-audit/detail-vsix-unpacking-shield-audit-pipeline.md) | ✅ Готово |
| **FEAT-SCR12-024** | [Предохранительный снимок и мгновенный откат плагинов](./FEAT-SCR12-024-extension-checkpoint-sentinel-rollback/README.md) | ⏱️ Киллер-фича №4: Atomic Rollback & Safe-Undo | [SCR-12](file:///k:/New%20project%20IDE/docs/Screens/SCR-12-plugin-manager.md) → [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) | [README.md](./FEAT-SCR12-024-extension-checkpoint-sentinel-rollback/README.md) | [detail-extension-checkpoint-rollback-protocol.md](./FEAT-SCR12-024-extension-checkpoint-sentinel-rollback/detail-extension-checkpoint-rollback-protocol.md) | ✅ Готово |
| **FEAT-SCR12-025** | [Реестр AI-навыков, системных промптов и локальных MCP-сайдкаров](./FEAT-SCR12-025-ai-skills-mcp-manager/README.md) | 🧠 Киллер-фича №2 & 👥 Киллер-фича №5 | [SCR-12](file:///k:/New%20project%20IDE/docs/Screens/SCR-12-plugin-manager.md) → [SCR-06](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md) | [README.md](./FEAT-SCR12-025-ai-skills-mcp-manager/README.md) | [detail-ai-skills-stdio-mcp-pipeline.md](./FEAT-SCR12-025-ai-skills-mcp-manager/detail-ai-skills-stdio-mcp-pipeline.md) | ✅ Готово |
| **FEAT-SCR12-026** | [Супервизор процессов LSP/DAP и телеметрия ресурсов рантайма](./FEAT-SCR12-026-lsp-dap-process-supervisor/README.md) | ⚡ Киллер-фича №1: Auto-Tuner & Resource Guard | [SCR-12](file:///k:/New%20project%20IDE/docs/Screens/SCR-12-plugin-manager.md) → [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR12-026-lsp-dap-process-supervisor/README.md) | [detail-lsp-dap-process-supervisor-lifecycle.md](./FEAT-SCR12-026-lsp-dap-process-supervisor/detail-lsp-dap-process-supervisor-lifecycle.md) | ✅ Готово |

### Фичи экрана SCR-13 (Мастер создания нового проекта по шаблонам / New Project Wizard)

| ID фичи | Название фичи | Киллер-фича / Домен | Экран | Главный документ | Детальный файл | Статус |
|:---|:---|:---|:---|:---|:---|:---:|
| **FEAT-SCR13-023** | [Каталог автономных оффлайн-шаблонов и селектор стеков](./FEAT-SCR13-023-offline-project-templates-engine/README.md) | 🛡️ Киллер-фича №3: Local Ghost Shield / 100% Offline-First | [SCR-13](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md) ↔ [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) | [README.md](./FEAT-SCR13-023-offline-project-templates-engine/README.md) | [detail-offline-templates-spec-pipeline.md](./FEAT-SCR13-023-offline-project-templates-engine/detail-offline-templates-spec-pipeline.md) | ✅ Готово |
| **FEAT-SCR13-024** | [Конфигуратор параметров проекта, валидатор файловой системы и резолвер коллизий](./FEAT-SCR13-024-project-configurator-path-collision-resolver/README.md) | Защита от потери данных / Win32 Path Collision Guard | [SCR-13](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md) → [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) | [README.md](./FEAT-SCR13-024-project-configurator-path-collision-resolver/README.md) | [detail-path-collision-resolution-matrix.md](./FEAT-SCR13-024-project-configurator-path-collision-resolver/detail-path-collision-resolution-matrix.md) | ✅ Готово |
| **FEAT-SCR13-025** | [Движок автономной AI-генерации проекта «AI Project Kickstart»](./FEAT-SCR13-025-ai-project-kickstart-engine/README.md) | ⚡ Киллер-фича №1 (Vulkan RX 580) + 👥 Киллер-фича №5 | [SCR-13](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md) ↔ [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md) | [README.md](./FEAT-SCR13-025-ai-project-kickstart-engine/README.md) | [detail-ai-kickstart-generation-pipeline.md](./FEAT-SCR13-025-ai-project-kickstart-engine/detail-ai-kickstart-generation-pipeline.md) | ✅ Готово |
| **FEAT-SCR13-026** | [Оркестратор развертывания проекта, атомарный чекпоинт CP-000 и семантическая RAG-инициализация](./FEAT-SCR13-026-project-deployment-orchestrator-finalizer/README.md) | ⏱️ Киллер-фича №4 (CP-000) + 🧠 Киллер-фича №2 (RAG) | [SCR-13](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md) → [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) / [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) | [README.md](./FEAT-SCR13-026-project-deployment-orchestrator-finalizer/README.md) | [detail-deployment-orchestrator-pipeline.md](./FEAT-SCR13-026-project-deployment-orchestrator-finalizer/detail-deployment-orchestrator-pipeline.md) | ✅ Готово |

---

## 3. Схемы взаимосвязи фич

### 3.1. Схема взаимосвязи фич экрана SCR-01 (Welcome Screen)

```mermaid
flowchart TD
    subgraph SCR01 [" Экран приветствия SCR-01 (Welcome / Launcher) "]
        F004["🛡️ FEAT-SCR01-004: Air-Gapped Shield\n(Виджет сетевой изоляции)"]
        F003["🚀 FEAT-003: Быстрые действия\n(Открыть папку, Создать, Клонировать)"]
        F001["🕒 FEAT-001: Недавние проекты\n(Fuzzy-поиск, Pin, Валидация SQLite)"]
        F002["⚡ FEAT-002: Аппаратный статус-монитор\n(VRAM RX 580, автозагрузка Qwen 2.5)"]
    end
    
    F001 ==>|"Клик по проекту"| SCR02["🖥️ SCR-02: Главное рабочее пространство"]
    F003 ==>|"Выбор папки через диалог"| SCR02
    F003 -->|"Создать по шаблону"| SCR13["🪄 SCR-13: Мастер создания проекта"]
    F002 -->|"Клик по карточке GPU/VRAM"| SCR05["⚡ SCR-05: Hardware Auto-Tuner"]
    F004 -->|"Клик по бейджу щита"| SCR07["⚙️ SCR-07: Настройки IDE"]
    F002 -.->|"При отсутствии весов"| SCR11["📥 SCR-11: Каталог моделей Model Hub"]
```

---

### 3.2. Схема взаимосвязи фич экрана SCR-02 (Main Workspace Screen)

```mermaid
flowchart TD
    subgraph SCR02 [" Главное рабочее пространство SCR-02 (Main Workspace) "]
        F005["📝 FEAT-SCR02-005: Monaco Editor & Tree\n(Вкладки, проводник, атомарная запись)"]
        F006["⚡ FEAT-SCR02-006: Inline Agent Ctrl+K\n(Оверлей над кодом, стриминг 32 t/s)"]
        F007["🔍 FEAT-SCR02-007: Split Diff Viewer\n(Было vs Стало, similar crate)"]
        F008["👥 FEAT-SCR02-008: Subagent Pair Pipeline\n(Кодер + Ревьюер, сплиттер ║)"]
        F009["📟 FEAT-SCR02-009: On-Demand Terminal\n(ConPTY PowerShell 7, скрыт по умолчанию)"]
        F010["📊 FEAT-SCR02-010: Hardware Telemetry Bar\n(VRAM RX 580, t/s, Air-Gapped Shield)"]
    end

    F005 <==>|"Выделение кода / Ctrl+K"| F006
    F006 ==>|"Tab / Проверить diff"| F007
    F008 ==>|"Клик 'Показать Diff'"| F007
    F007 ==>|"Ctrl+Enter / Принять патч"| F005
    F008 -.->|"Автопрогон тестов"| F009
    F007 ==>|"Перед записью"| SCR04["⏱️ SCR-04: Чекпоинты SQLite"]
    F008 <==>|"Инъекция @rules"| SCR06["🧠 SCR-06: База знаний @rules"]
    F010 ==>|"Клик по виджету GPU"| SCR05["⚡ SCR-05: Hardware Auto-Tuner"]
    F010 ==>|"Клик по ветке Git"| SCR09["🌿 SCR-09: Git GUI Panel"]
    F010 ==>|"Клик по модели"| SCR11["📥 SCR-11: Model Hub"]
```

---

### 3.3. Схема взаимосвязи фич экрана SCR-03 (First Run Setup Wizard)

```mermaid
flowchart TD
    SCR01["⭐ SCR-01: Welcome Screen\n(Первый запуск)"] ==>|"Флаг wizard_completed = 0"| F005

    subgraph SCR03 [" Мастер первичной настройки SCR-03 "]
        F005["🧭 FEAT-005: Step Controller\n(Степпер, навигация Назад/Далее, Skip)"]
        F006["⚡ FEAT-SCR03-006: Hardware & Engine Audit\n(AMD RX 580 Vulkan, Xeon 8 потоков, 127.0.0.1)"]
        F007["🧠 FEAT-SCR03-007: Model Selector & VRAM\n(Qwen 2.5 7B, VRAM стек, Hybrid Offload)"]
        F008["📊 FEAT-008: Live Smoke Benchmark\n(SSE-стриминг, TTFT < 300мс, 32.4 т/с)"]
        F009["💾 FEAT-SCR02-009: Profile & Finalizer\n(hardware_profile.json, SQLite flag)"]
    end

    F005 -->|"Шаг 1 и 2"| F006
    F006 -->|"Шаг 3"| F007
    F007 -->|"Шаг 4"| F008
    F008 -->|"Шаг 5"| F009

    F006 -.->|"Сбой Vulkan"| SCR05["⚡ SCR-05: Auto-Tuner (CPU Fallback)"]
    F007 -.->|"Нет файла .gguf"| SCR11["📥 SCR-11: Model Hub"]
    
    F009 ==>|"Штатный старт"| SCR01_DONE["⭐ SCR-01: Экран приветствия"]
    F009 -->|"Открыть проект"| SCR02_WS["🖥️ SCR-02: Главное рабочее пространство"]
    F009 -->|"Создать по шаблону"| SCR13["🪄 SCR-13: Мастер создания проекта"]
```

---

### 3.4. Схема взаимосвязи фич экрана SCR-04 (Atomic Checkpoints & Rollback Panel)

```mermaid
flowchart TD
    SCR02["🖥️ SCR-02: Main Workspace\n(Генерация AI / Правка кода / Ctrl+Alt+Z)"]
    
    subgraph SCR04 [" Панель истории чекпоинтов SCR-04 "]
        F005["⏱️ FEAT-005: Snapshot Engine\n(Автоперехват AI, zstd lvl 3, SQLite WAL)"]
        F006["🕒 FEAT-006: Timeline & Inspector\n(Virtualization, Fuzzy Search, Chk List)"]
        F007["🔎 FEAT-007: Monaco Diff Viewer\n(Было vs Стало, Syntax, Fullscreen)"]
        F008["⏪ FEAT-SCR04-008: Atomic Rollback\n(Safe Undo, MoveFileExW, <80 мс)"]
        F009["🧠 FEAT-009: Learning & Git Bridge\n(Запись в @rules, экспорт в Git)"]
        F010["💾 FEAT-010: Storage Retention\n(Монитор диска, Pin, Auto-Vacuum)"]
    end

    SCR02 ==>|"Перед правкой AI / Ctrl+Alt+S"| F005
    F005 ==>|"Новый снимок"| F006
    F006 -->|"Выбор файла"| F007
    F006 -->|"Клик 'Откатить весь проект' / файл"| F008
    F008 ==>|"Атомарная перезапись файлов"| SCR02
    F008 -->|"Автосоздание Safety Snapshot"| F005
    F008 ==>|"После отката кода AI"| F009
    F009 ==>|"Запись антипаттерна"| SCR06["🧠 SCR-06: База знаний @rules"]
    F009 -->|"Клик 'Сделать коммитом'"| SCR09["🌿 SCR-09: Git GUI Panel"]
    F010 -->|"Клик 'Настройки хранения'"| SCR07["⚙️ SCR-07: Настройки IDE"]
```

---

### 3.5. Схема взаимосвязи фич экрана SCR-05 (Hardware Auto-Tuner & Model Manager)

```mermaid
flowchart TD
    SCR02["🖥️ SCR-02: Main Workspace\n(Клик по VRAM в статус-баре / Ctrl+Shift+H)"] ==> SCR05
    SCR01["⭐ SCR-01: Welcome Screen\n(Карточка GPU / FEAT-002)"] --> SCR05
    SCR03["🛠️ SCR-03: Setup Wizard\n(Первичный аудит FEAT-006)"] --> SCR05
    
    subgraph SCR05 [" Экран авто-тюнера SCR-05 (Hardware Auto-Tuner) "]
        F011["🪄 FEAT-SCR05-011: Auto-Tune Optimizer\n(-ngl 99, 16k Ctx, q8_0 KV, Пресеты 1..3)"]
        F012["🛡️ FEAT-SCR05-012: OOM Shield Safeguard\n(Валидация VRAM, 3 сценария восстановления)"]
        F013["🔄 FEAT-SCR05-013: Model Registry & Hot-Swap\n(Селектор, 4-фазный своп, nomic в ОЗУ)"]
        F014["⚡ FEAT-SCR05-014: Live Benchmark & Speedometer\n(100 токенов, TTFT ≤ 220мс, датчики AMD)"]
        F015["⚙️ FEAT-SCR05-015: Sidecar Supervisor\n(Win32 Job Object, перезапуск, лог-консоль)"]
    end

    F011 <==>|"Расчет бюджета VRAM"| F012
    F012 -.->|"При дефиците VRAM"| F011
    F013 ==>|"Выбор активного файла .gguf"| F011
    F011 ==>|"Запуск инференса"| F015
    F014 ==>|"Стресс-тест 100 токенов"| F015
    F015 -.->|"Сбой TDR / Device Lost"| F012
    
    F013 -->|"Каталог моделей Hugging Face"| SCR11["📥 SCR-11: Model Hub"]
    F013 -.->|"Сервис эмбеддингов RAG в ОЗУ"| SCR06["🧠 SCR-06: База знаний sqlite-vec"]
    F015 -->|"Настройки портов и сокетов"| SCR07["⚙️ SCR-07: Настройки IDE"]
    F011 ==>|"Обновление VRAM и скорости"| SCR02
```

---

### 3.6. Схема взаимосвязи фич экрана SCR-06 (Active Adaptive Memory & Knowledge Base)

```mermaid
flowchart TD
    SCR02["🖥️ SCR-02: Main Workspace\n(Шорткат Ctrl+Shift+R / @rules / Ctrl+K)"]
    SCR04["⏱️ SCR-04: Checkpoints\n(Кнопка [ 🧠 В @rules ])"]
    SCR09["🌿 SCR-09: Git GUI\n(Коммит и версионирование)"]

    subgraph SCR06 [" База знаний и адаптивная память SCR-06 "]
        F011["📜 FEAT-SCR06-011: Declarative Rules\n(learned_rules.json, категории, Few-Shot)"]
        F012["🗄️ FEAT-SCR06-012: Vector AST Engine\n(Tree-Sitter, nomic-embed-text AVX2, sqlite-vec)"]
        F013["🔬 FEAT-SCR06-013: RAG Inspector\n(Тест-стенд, порог Cosine, калькулятор токенов)"]
        F014["⚠️ FEAT-014: Conflict Resolver\n(Детектор коллизий, замена/слияние правил)"]
        F015["🧬 FEAT-SCR06-015: Episodic Chronicle\n(Хроника автообучения, счетчики пользы)"]
        F016["📤 FEAT-SCR06-016: Rules Import/Export\n(Парсинг .cursorrules, экспорт в Git)"]
    end

    SCR02 <==>|"Инъекция @rules и контекста"| F011
    SCR04 ==>|"Прием антипаттерна из отката"| F011
    F011 ==>|"Новое/измененное правило"| F014
    F014 -->|"Проверка коллизий перед записью"| F011
    F011 ==>|"Сигнал на векторизацию"| F012
    F012 ==>|"Векторы и AST-чанки"| F013
    F013 ==>|"Скопировать контекст в промпт"| SCR02
    SCR02 -.->|"Трекинг полезности в диалоге"| F015
    SCR04 -.->|"Привязка источника #CHK"| F015
    F015 -->|"Архивация устаревших правил"| F011
    F016 ==>|"Импорт сторонних правил"| F011
    F011 ==>|"Экспорт манифеста правил"| F016
    F016 ==>|"Стейджинг и коммит правил"| SCR09
```

---

### 3.7. Схема взаимосвязи фич экрана SCR-07 (Settings Modal)

```mermaid
flowchart TD
    SCR01["🚀 SCR-01: Welcome Screen\n(Шестеренка в шапке)"] -->|"Открыть настройки"| MODAL_IN
    SCR02["🖥️ SCR-02: Main Workspace\n(Ctrl+, / Шестеренка статус-бара)"] -->|"Открыть настройки"| MODAL_IN

    subgraph SCR07 [" Модальное окно настроек SCR-07 "]
        MODAL_IN["⚙️ Точка входа SCR-07\n(Settings Modal Shell)"]
        F013["🔍 FEAT-013: Fuzzy Search\n(Ctrl+F по 148 опциям, Empty State)"]
        F011["📁 FEAT-SCR07-011: Scoped Settings\n(User %APPDATA% vs Workspace .localghost)"]
        F012["🎨 FEAT-012: Hot-Reload Engine\n(Темы, шрифты, лигатуры, <15 мс)"]
        F014["⌨️ FEAT-SCR07-014: Keybindings Manager\n(Запись шорткатов, детектор коллизий)"]
        F015["📄 FEAT-015: Monaco JSON Editor\n(Сырой settings.json, JSON Schema)"]
        F016["🤖 FEAT-SCR07-016: Local AI & Vulkan\n(Qwen 2.5 7B, RX 580 -ngl 99, 16k context)"]
        F004["🛡️ FEAT-SCR01-004: Air-Gapped Shield\n(Сокет 127.0.0.1, Bearer токен, Whitelist)"]
        F010["💾 FEAT-SCR04-010: Checkpoint Retention\n(Глубина хранения 30 дней, zstd-3)"]
    end

    MODAL_IN ==> F013
    MODAL_IN ==> F011
    F013 -->|"Фильтрация опций"| F011
    F011 <==>|"Смена темы/шрифта"| F012
    F011 <==>|"Шорткаты IDE"| F014
    F011 <==>|"Режим Raw JSON"| F015
    F011 <==>|"Параметры инференса"| F016
    F011 <==>|"Сетевая изоляция"| F004
    F011 <==>|"Политика снимков"| F010

    F012 ==>|"Реактивная инъекция токенов"| SCR02
    F014 ==>|"Регистрация хоткеев"| SCR02
    F016 -.->|"Живой бенчмарк слоев GPU"| SCR05["⚡ SCR-05: Hardware Auto-Tuner"]
    F016 -.->|"Выбор и скачивание весов"| SCR11["📥 SCR-11: Model Hub"]
```

---

### 3.8. Схема взаимосвязи фич экрана SCR-08 (Quick Open & Command Palette Overlay)

```mermaid
flowchart TD
    SCR02["🖥️ SCR-02: Main Workspace\n(Ctrl+P / Ctrl+Shift+P / Ctrl+G / Ctrl+Shift+O)"] ==> F017

    subgraph SCR08 [" Оверлей быстрого поиска и палитра SCR-08 "]
        F017["🪟 FEAT-017: Клавиатурный оверлей\n(Focus Trap, Frosted Glass, Virtualized 60 FPS)"]
        F018["⚡ FEAT-SCR08-018: Nucleo Fuzzy Matcher\n(Rust 20 потоков Xeon, <2 мс, RAM Cache <12 МБ)"]
        F019["🎯 FEAT-019: Префиксный диспетчер\n(Режимы >, ?, @, :, !, реестр команд IDE)"]
        F020["🧠 FEAT-020: Семантический RAG-поиск\n(sqlite-vec, 0 МБ VRAM на RX 580, CPU AVX2)"]
        F021["📍 FEAT-SCR08-021: AST Символы и строки\n(Monaco AST, :line[:col], live snippet)"]
        F022["⏱️ FEAT-022: Мост чекпоинтов\n(Префикс !, откат <80 мс, Safety Snapshot)"]
    end

    F017 ==>|"Ввод без префикса"| F018
    F017 ==>|"Ввод префикса >, ?, @, :, !"| F019
    F019 -->|"Префикс ?"| F020
    F019 -->|"Префикс @ или :"| F021
    F019 -->|"Префикс !"| F022

    F018 ==>|"Enter / Открыть файл"| SCR02
    F018 ==>|"Ctrl+Enter / Открыть в сплите"| SCR02
    F019 ==>|"Команда: Запуск субагентов"| SCR02
    F019 ==>|"Команда: Auto-Tuner"| SCR05["⚡ SCR-05: Hardware Auto-Tuner"]
    F019 ==>|"Команда: Настройки"| SCR07["⚙️ SCR-07: Настройки IDE"]
    F020 ==>|"Выбор чанка / Enter"| SCR02
    F020 -.->|"Просмотр в инспекторе"| SCR06["🧠 SCR-06: База знаний @rules"]
    F021 ==>|"Переход к строке / символу"| SCR02
    F022 ==>|"Атомарный откат файлов"| SCR02
    F022 -.->|"Инспекция различий снимка"| SCR04["⏱️ SCR-04: Чекпоинты"]
```

---

### 3.9. Схема взаимосвязи фич экрана SCR-09 (Source Control / Git GUI)

```mermaid
flowchart TD
    SCR02["🖥️ SCR-02: Main Workspace\n(Ctrl+Shift+G / Monaco Diff / Клик по файлу)"] ==> F017
    SCR04["⏱️ SCR-04: Checkpoints\n(Связка #CHK ↔ Коммит / Safety Discard)"] <==> F017
    
    subgraph SCR09 [" Панель контроля версий SCR-09 (Git GUI Panel) "]
        F017["🌿 FEAT-017: Нативный стейджинг\n(libgit2 <25 мс, Hunk Staging, Safety Discard)"]
        F018["✨ FEAT-SCR09-018: AI Commit Generator\n(Qwen 2.5 7B RX 580 Vulkan, 32 т/с, Conventional)"]
        F019["🌲 FEAT-019: Граф коммитов и веток\n(Ctrl+Shift+H, 60 FPS Canvas, Stash, Cherry-pick)"]
        F020["⚠️ FEAT-SCR09-020: 3-Way Merge Резолвер\n(Ours vs Theirs, AI Smart Resolve, Vitest)"]
        F021["🛡️ FEAT-SCR09-021: Remote Sync & Shield\n(Шлюз Push/Pull, Pre-Commit Secret Scanner)"]
        F022["🛠️ FEAT-022: Жизненный цикл и Lock\n(git init, шаблоны .gitignore, снятие index.lock)"]
    end

    F017 ==>|"Индексированные файлы (Stage)"| F018
    F017 ==>|"Полноэкранный режим (Ctrl+Shift+H)"| F019
    F017 -.->|"При конфликтах слияния"| F020
    F017 ==>|"Перед вызовом git commit"| F021
    F022 ==>|"Инициализация .git и снятие блокировок"| F017

    F018 ==>|"Инъекция скоупов и правил"| SCR06["🧠 SCR-06: База знаний @rules"]
    F018 ==>|"Инференс модели на GPU"| SCR05["⚡ SCR-05: Hardware Auto-Tuner"]
    F019 ==>|"Двухпанельный diff коммита"| SCR02
    F019 -.->|"Сравнение коммита со снимком"| SCR04
    F020 ==>|"Тестирование объединенного кода"| SCR02
    F021 ==>|"Подтверждение сетевого шлюза"| SCR07["⚙️ SCR-07: Настройки IDE"]
    F021 ==>|"Статус Air-Gapped изоляции"| SCR01["⭐ SCR-01: Welcome Screen"]
    F022 ==>|"Создание проекта по шаблону"| SCR13["🪄 SCR-13: Мастер создания проекта"]
```

---

### 3.10. Схема взаимосвязи фич экрана SCR-10 (Debugger GUI & Control)

```mermaid
flowchart TD
    SCR02["🖥️ SCR-02: Main Workspace\n(F5 / Ctrl+Shift+D / Monaco Editor)"] ==> F017

    subgraph SCR10 [" Панель визуальной отладки SCR-10 (Debugger GUI) "]
        F017["🛡️ FEAT-SCR10-017: DAP Session & Shield\n(Петлевой сокет 127.0.0.1, Job Object, <350 мс)"]
        F018["🔴 FEAT-018: Брейкпоинты и шаги\n(F10/F11, условные 🔶, плавающий тулбар <25 мс)"]
        F019["🔍 FEAT-SCR10-019: Scope & Ghost Values\n(Инлайн в коде Monaco, Hover, Watch <30 мс)"]
        F020["🥞 FEAT-SCR10-020: Call Stack & Threads\n(Фильтрация skipFiles, смена фрейма <20 мс)"]
        F021["📟 FEAT-021: Debug REPL Console\n(Ctrl+Shift+Y, DAP evaluate, Tab IntelliSense)"]
        F022["🤖 FEAT-SCR10-022: AI Crash Analyzer & Bridge\n(Экспресс-диагноз Qwen 2.5, откат <80 мс, @rules)"]
    end

    F017 ==>|"Сессия активна"| F018
    F018 ==>|"Событие stopped"| F019
    F018 ==>|"Событие stopped"| F020
    F020 ==>|"Смена frameId"| F019
    F020 ==>|"Смена frameId"| F021
    F018 -.->|"Сбой / Исключение"| F022

    F018 ==>|"Стрелка Ln ➔ и подсветка"| SCR02
    F019 ==>|"Ghost Values справа от кода"| SCR02
    F021 ==>|"Нижняя панель REPL"| SCR02
    F022 ==>|"✨ Применить AI-патч"| SCR02
    F022 ==>|"⏪ Откатить проект (Ctrl+Alt+Z)"| SCR04["⏱️ SCR-04: Чекпоинты"]
    F022 ==>|"🧠 Сохранить в @rules"| SCR06["🧠 SCR-06: База знаний @rules"]
    F017 -.->|"Настройка портов и адаптеров"| SCR07["⚙️ SCR-07: Настройки IDE"]
    F017 -.->|"При отсутствии адаптера"| SCR12["🧩 SCR-12: Менеджер плагинов"]
```

---

### 3.11. Схема взаимосвязи фич экрана SCR-11 (Model Hub & Downloader)

```mermaid
flowchart TD
    SCR01["⭐ SCR-01: Welcome Screen\n(Кнопка «Каталог моделей» / FEAT-002)"] --> SCR11
    SCR02["🖥️ SCR-02: Main Workspace\n(Статус-бар / Селектор активной модели)"] --> SCR11
    SCR03["🛠️ SCR-03: Setup Wizard\n(Шаг 3: Выбор первой модели)"] --> SCR11

    subgraph SCR11 [" Каталог и загрузчик моделей SCR-11 (Model Hub) "]
        F023["⭐ FEAT-SCR11-023: Curated Model Catalog\n(SOTA витрина, Qwen 7B/14B, nomic RAG, теги)"]
        F024["🛡️ FEAT-SCR11-024: Air-Gapped Gateway\n(Шлюз Hugging Face, модальное согласие, whitelist)"]
        F025["📥 FEAT-SCR11-025: Resumable Downloader\n(4 HTTP-Range чанка, sparse .part, пауза/докачка)"]
        F026["🔒 FEAT-026: SHA-256 SIMD Verifier\n(AVX2 на Xeon, ≥220 МБ/с, сверка с HF, переименование)"]
        F027["📁 FEAT-SCR11-027: Local Storage & Inspector\n(Drag & Drop, парсер заголовка GGUF v3 <20 мс)"]
        F028["⚡ FEAT-SCR11-028: VRAM Fit & Hot-Swap\n(Шкала RX 580 8GB, 4-фазный своп, мост в Auto-Tuner)"]
    end

    F023 ==>|"Клик «Скачать веса»"| F024
    F024 ==>|"Согласие подтверждено"| F025
    F025 ==>|"100% скачано"| F026
    F026 ==>|"Хеш совпал / .part → .gguf"| F027
    F027 ==>|"Выбор модели из локальных"| F028
    F023 -.->|"Если уже скачана"| F028

    F028 ==>|"Клик «Протестировать в Auto-Tuner»"| SCR05["⚡ SCR-05: Hardware Auto-Tuner"]
    F028 ==>|"Обновление активной модели"| SCR02
    F023 -.->|"Модель эмбеддингов nomic (CPU)"| SCR06["🧠 SCR-06: База знаний sqlite-vec"]
    F024 -.->|"Настройка белых списков и прокси"| SCR07["⚙️ SCR-07: Настройки IDE"]
```

---

### 3.12. Схема взаимосвязи фич экрана SCR-13 (New Project Wizard / Templates)

```mermaid
flowchart TD
    SCR01["⭐ SCR-01: Welcome Screen\n(Кнопка «Создать по шаблону» / FEAT-003)"] --> SCR13
    SCR02["🖥️ SCR-02: Main Workspace\n(Файл → Новый проект... / Ctrl+Shift+N)"] --> SCR13
    SCR03["🛠️ SCR-03: Setup Wizard\n(Финал первичной настройки / FEAT-009)"] --> SCR13

    subgraph SCR13 [" Мастер создания проектов SCR-13 (Project Wizard) "]
        F023["📦 FEAT-SCR12-023: Offline Templates Catalog\n(8 встроенных стеков, zstd, pnpm/cargo кэш)"]
        F024["⚙️ FEAT-024: Path & Collision Resolver\n(Win32 валидация, суффикс -2, Git/CP флаги)"]
        F025["🪄 FEAT-SCR12-025: AI Project Kickstart\n(Qwen 2.5 Coder на AMD RX 580 Vulkan ~32 т/с)"]
        F026["🚀 FEAT-026: Deployment Orchestrator\n(Распаковка <200мс, CP-000, sqlite-vec, запуск)"]
    end

    F023 ==>|"Выбор шаблона (Enter)"| F024
    F024 ==>|"Путь подтвержден"| F025
    F025 ==>|"Код сгенерирован (или Bypass)"| F026
    
    F025 <==>|"Инференс Vulkan 30-35 т/с"| SCR05["⚡ SCR-05: Hardware Auto-Tuner"]
    F026 ==>|"Стартовый снимок CP-000"| SCR04["⏱️ SCR-04: Чекпоинты (Instant Rollback)"]
    F026 ==>|"Индексация learned_rules и RAG"| SCR06["🧠 SCR-06: База знаний sqlite-vec"]
    F026 ==>|"Инициализация ветки main"| SCR09["🌿 SCR-09: Git GUI Panel"]
    F026 ==>|"Бесшовный запуск редактора"| SCR02
```

---

### 3.13. Схема взаимосвязи фич экрана SCR-12 (Extensions & Plugins Manager)

```mermaid
flowchart TD
    SCR02["🖥️ SCR-02: Main Workspace\n(Ctrl+Shift+X / Вкладка плагинов)"] ==> F022

    subgraph SCR12 [" Менеджер расширений и плагинов SCR-12 "]
        F022["🧩 FEAT-022: Двухпанельный навигатор\n(Fuzzy Search <10мс, 7 категорий, Monaco Tab, тумблеры)"]
        F023["📦 FEAT-023: Оффлайн-установщик VSIX\n(Drag & Drop, SHA-256 SIMD, AST-аудит, Shield Firewall)"]
        F024["⏱️ FEAT-024: Предохранительный снимок\n(CP-Pre_Install <40мс, Safe-Undo откат Ctrl+Alt+Z <80мс)"]
        F025["🤖 FEAT-SCR12-025: Реестр AI-навыков & MCP\n(@triz, @test, векторизация AVX2 в sqlite-vec, Stdio IPC)"]
        F026["⚡ FEAT-SCR12-026: Супервизор LSP/DAP\n(Win32 JobObject, телеметрия RAM 1 Гц, авто-рестарт <150мс)"]
    end

    F022 ==>|"Drag & Drop .vsix пакета"| F023
    F023 ==>|"Перед распаковкой файлов"| F024
    F024 ==>|"Атомарная запись на диск"| F022
    F022 ==>|"Активация AI-навыка"| F025
    F022 ==>|"Запуск языкового сервера / отладчика"| F026

    F024 ==>|"Откат при сбое (Ctrl+Alt+Z)"| SCR04["⏱️ SCR-04: Чекпоинты (Instant Rollback)"]
    F025 ==>|"Векторизация правил в sqlite-vec"| SCR06["🧠 SCR-06: База знаний @rules"]
    F025 ==>|"Триггеры @skill в чате субагентов"| SCR02
    F026 ==>|"Телеметрия расхода ОЗУ (защита VRAM/RAM)"| SCR05["⚡ SCR-05: Hardware Auto-Tuner"]
    F026 ==>|"Предоставление DAP-адаптеров отладки"| SCR10["🐞 SCR-10: Панель визуальной отладки"]
    F022 ==>|"Экспорт команд в палитру (Ctrl+Shift+P)"| SCR08["🔍 SCR-08: Командная палитра"]
    F022 ==>|"Синхронизация опций в settings.json"| SCR07["⚙️ SCR-07: Настройки IDE"]
```
