# Workspace Agent & Rules Manifest

Этот репозиторий использует нормативные стандарты **Road Map 3.0** и архитектуру **LocalGhost IDE** — 100% Offline-First настольной среды разработки со встроенным локальным AI-инференсом.

---

## 1. Реестр субагентов (Subagents Registry)

Субагенты конвейера разработки зафиксированы в директории [`Subagents/`](file:///k:/New%20project%20IDE/Subagents/):

| Субагент | Инструкция | Роль | Вызов | Назначение |
| :--- | :--- | :--- | :--- | :--- |
| **`coder`** | [`coder.md`](file:///k:/New%20project%20IDE/Subagents/coder.md) | Senior Desktop & Systems Coder | `/coder`, `/code`, `invoke_subagent("coder")` | Непосредственная реализация кода, рефакторинг, чистый TypeScript 5.x (React 19, Zustand v5, Monaco Editor, xterm.js), Rust 1.82+ ядро (Tauri v2 IPC, rusqlite, sqlite-vec, JobObject), написание 100% тестов и устранение замечаний Ревьюера. |
| **`reviewer`** | [`reviewer.md`](file:///k:/New%20project%20IDE/Subagents/reviewer.md) | Senior Code Reviewer & QA Engineer | `/reviewer`, `/review`, `invoke_subagent("reviewer")` | Независимый аудит качества кода, выявление скрытых багов и утечек, анализ оптимизации, запуск автотестов (Vitest / Cargo), проверка правил 01–14 и вынесение вердикта `REVIEW PASSED` / `REVIEW FAILED`. |
| **`orchestrator`** | [`orchestrator.md`](file:///k:/New%20project%20IDE/Skills/orchestrator/SKILL.md) | Development Pipeline Orchestrator | `/orchestrator`, `/implement`, `invoke_subagent("orchestrator")` | Сквозное управление задачами, декомпозиция, последовательный запуск конвейера «Кодер → Ревьюер», учет статусов по Road Map 3.0 и протокол Stop the Line. |

### Конвейер взаимодействия субагентов:
```mermaid
flowchart LR
    O["🎯 Оркестратор\n(orchestrator)"] -->|"ТЗ + Контекст NFR"| C["💻 Кодер\n(coder)"]
    C -->|"Сводка + Тесты + Diff"| R["🔍 Ревьюер\n(reviewer)"]
    R -->|"❌ REVIEW FAILED\n(Список BLOCKER)"| C
    R -->|"✅ REVIEW PASSED\n(Снимок Checkpoint)"| U["👤 Пользователь\n(Monaco Split Diff)"]
```

---

## 2. Реестр правил разработки (Rules Registry)

Все правила зафиксированы в директориях [`Rules/`](file:///k:/New%20project%20IDE/Rules/) и [`.agents/rules/`](file:///k:/New%20project%20IDE/.agents/rules/) и являются обязательными нормами:

* [01-air-gapped-shield-rules.md](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md): 100% Offline-First, сокет `127.0.0.1`, шлюзы Model Hub (Hugging Face SHA-256) и Git Remote, запрет внешней телеметрии, аудит VSIX и запуск MCP strictly на `stdio`.
* [02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md): Аппаратный бюджет AMD RX 580 (8GB VRAM $\le 7500$ МБ, Anti-OOM $\ge 8\%$), Xeon E5-2630 v4 (AVX2, категорический запрет AVX-512), Win32 JobObject для llama-server, nomic-embed на CPU (0 МБ VRAM).
* [03-database-transaction-rules.md](file:///k:/New%20project%20IDE/Rules/03-database-transaction-rules.md): Двухуровневый SQLite (36 таблиц), WAL PRAGMA, Soft Delete, микродоллары `cost_micros INTEGER`, расширение `sqlite-vec`.
* [04-code-quality-typescript-rust-rules.md](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md): Стандарты кода: Biome, Vitest, Cargo Clippy, cargo test, запрет `any` и `.unwrap()`, атомарная работа с файлами через `tempfile` и `MoveFileExW`.
* [05-ui-design-ergonomics-rules.md](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md): UI-контракт: палитра OKLCH («Bright & Balanced Dark»), запрет `#000000`, Monaco Editor (`localghost-dark`), xterm.js WebGL, виртуализация длинных списков `@tanstack/react-virtual`.
* [06-typescript-tauri-desktop-rules.md](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md): **Нормативный стандарт фронтенда** — TS 5.x, Tauri v2 IPC, Zustand v5, Zod, Vitest (Zero Untested Code), очистка слушателей `unlisten()` и инстансов Monaco/xterm.
* [07-dry-code-reuse-rules.md](file:///k:/New%20project%20IDE/Rules/07-dry-code-reuse-rules.md): Принцип DRY: Single Source of Truth для IPC DTO, централизация утилит, AsyncState Factory, баланс DRY vs KISS (Rule of Three).
* [08-subagent-pipeline-rules.md](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md): Конвейер субагентов «Кодер → Ревьюер», двухпанельный diff Monaco DiffEditor, обязательное тестирование и критерии сдачи кода.
* [09-rust-core-systems-rules.md](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md): **Нормативный стандарт ядра Rust** — распределение потоков Tokio/Rayon/std, RAII SafeHandle Win32, MoveFileExW, structured errors thiserror.
* [10-tauri-ipc-contract-rules.md](file:///k:/New%20project%20IDE/Rules/10-tauri-ipc-contract-rules.md): **Контракт Tauri IPC** — CamelCase DTO, CancellationToken для долгих задач, разделение Commands/Channels, Path Traversal Guard.
* [11-monaco-xterm-lifecycle-rules.md](file:///k:/New%20project%20IDE/Rules/11-monaco-xterm-lifecycle-rules.md): **Жизненный цикл тяжелых UI-компонентов** — утилизация моделей Monaco dispose(), fallback WebGL Context Loss на Canvas, изоляция хоткеев.
* [12-packaged-release-invariants.md](file:///k:/New%20project%20IDE/Rules/12-packaged-release-invariants.md): **Инварианты релиза (Gate C3)** — запрет env::current_dir(), бандлинг сайдкаров llama-server/sqlite-vec в NSIS, Clean Machine Audit.
* [13-cyclomatic-complexity-and-cognitive-load-rules.md](file:///k:/New%20project%20IDE/Rules/13-cyclomatic-complexity-and-cognitive-load-rules.md): **Цикломатическая сложность и когнитивная нагрузка** — CC $\le 12$, длина функций $\le 50$ строк, вложенность $\le 3$ уровней, Options Pattern, Guard Clauses.
* [14-accessibility-a11y-keyboard-first-rules.md](file:///k:/New%20project%20IDE/Rules/14-accessibility-a11y-keyboard-first-rules.md): **Доступность (A11y) и Keyboard-First** — 100% фокус через Tab, `focus-visible`, Enter/Esc, WAI-ARIA атрибуты (`aria-label`, `role`), отсутствие focus traps.
* [general-rules.md](file:///k:/New%20project%20IDE/.agents/rules/general-rules.md): Zero Hallucination, объяснения системных понятий простыми словами, кликабельные ссылки на файлы.

---

## 3. Реестр навыков (Skills Registry)

Все навыки подключены в директориях [`Skills/`](file:///k:/New%20project%20IDE/Skills/) и [`.agents/skills/`](file:///k:/New%20project%20IDE/.agents/skills/):

1. **`air-gapped-shield`**: Аудит сокетов, сетевая изоляция 127.0.0.1, шлюзы Hugging Face и Git Remote, пресечение телеметрии. Команды: `/shield`, `/air-gapped`.
2. **`hardware-budget-sidecar`**: Расчет VRAM-бюджета (<= 7500 МБ), запуск llama-server Vulkan, запрет AVX-512, контроль процессов Win32 JobObject. Команды: `/hardware`, `/hw-budget`.
3. **`database-transaction`**: Проектирование SQLite схем (36 таблиц), WAL PRAGMA, Soft Delete, `cost_micros INTEGER`, расширение sqlite-vec. Команды: `/db`, `/database`.
4. **`code-quality`**: QA-пайплайн: Biome линтинг, Vitest тесты, Cargo Clippy, cargo test, запрет `any` и `.unwrap()`. Команды: `/quality`, `/lint-test`.
5. **`design-system`**: Стилизация по дизайн-системе «Bright & Balanced Dark», токены OKLCH, Monaco Editor, xterm.js, виртуализация 60 FPS. Команды: `/ui`, `/design`.
6. **`dev-doc-guide`**: Входной аудит ДО написания кода: NFR, архитектура, схема 36 таблиц БД, спецификации экранов (SCR-01..SCR-13) и 71 фичи. Команды: `/dev-guide`, `/doc-guide`.
7. **`doc-updater`**: Синхронизация документации ПОСЛЕ изменений кода: «Единая транзакция истины» для Features, Screens, Data Base и Stack. Команды: `/doc-updater`, `/docs-sync`.
8. **`generate-feature`**: Проектирование фичей, сбор требований, продуктовое обоснование по ВКП/ТРИЗ, синхронизация со схемами экранов (`docs/Screens/`), генерация лаконичных спецификаций с ASCII-диаграммами. Команды: `/generate-feature`, `/feature`.
9. **`test-writer`**: Принцип «Zero Untested Code»: unit-тесты Vitest/RTL (100% покрытие сторов и логики) и интеграционные тесты Cargo в tempfile. Команды: `/test-writer`, `/write-tests`, `/run-tests`.
10. **`orchestrator`**: Сквозное управление задачами, декомпозиция, последовательный запуск конвейера «Кодер → Ревьюер», Stop the Line. Команды: `/orchestrator`, `/implement`.
11. **`coder`**: Субагент-кодер: разработка чистого TypeScript 5.x / React 19 / Rust 1.82+ ядра по стандартам Road Map 3.0. Команды: `/coder`, `/code`.
12. **`tauri-audit`**: Статический аудит проекта Tauri v2: проверка `tauri.conf.json`, `Cargo.toml`, CSP, capabilities, permissions, frameless window lifecycle и packaging. Команды: `/tauri-audit`, `/audit-tauri`.
13. **`win32-sidecar-supervisor`**: Управление процессами Win32 JobObject, запуск llama-server Vulkan, MoveFileExW атомарный откат, защита от процессов-зомби. Команды: `/sidecar`, `/win32-job`.
14. **`tree-sitter-rag`**: Семантический AST-парсинг функций/классов, nomic-embed на CPU Xeon (0 VRAM), KNN-поиск в sqlite-vec, квоты контекста токенов. Команды: `/tree-sitter`, `/rag-vector`.
15. **`git2-engine`**: Нативный доступ к Git через libgit2: Hunk Staging, топологический Revwalk, 3-Way Merge, Pre-Commit Secret Shield. Команды: `/git2`, `/git-engine`.
16. **`dap-debugger`**: Протокол Debug Adapter Protocol: управление сессиями GDB/LLDB/Node, инспекция Scope Ghost Values в Monaco, AI-диагностика крашей. Команды: `/dap`, `/debugger`.
17. **`monaco-xterm-expert`**: Zero-Leak утилизация Monaco и xterm, WebGL Context Loss Fallback на RX 580, ResizeObserver debounce, изоляция хоткеев. Команды: `/monaco-xterm`, `/perf-ui`.
18. **`tauri-packager`**: Сборка NSIS-инсталлятора, бандлинг сайдкаров llama-server/sqlite-vec, аудит путей и Clean Machine Verification (Gate C3). Команды: `/packager`, `/release-verify`.
19. **`context7`**: Извлечение актуальной документации библиотек и предотвращение галлюцинаций устаревших API. Команды: `/context7`, `/docs`, `/find-docs`.
20. **`hypothesis`**: Директивная проверка и жесткий аудит гипотез по модели ВКП и ТРИЗ (ИКР, 4 фильтра). Команды: `/hypothesis`, `/vkp`.
21. **`skill-creator`**: Полный цикл создания, оптимизации и тестирования новых навыков (skills) для AI-агентов. Команды: `/create-skill`, `/skill-creator`.
22. **`vpn-cf-audit`**: Диагностика сетевого контура, VPS и Cloudflare без перезапуска клиента Happ. Команды: `/vpn-verify`, `/check-vpn`.
23. **`mutation-testing`**: Мутационное тестирование кода: верификация устойчивости тестов к мутациям (Zero Fake Tests), расчет Mutation Score $\ge 80\%$. Команды: `/mutation-test`, `/mutate`.
24. **`perf-profiler`**: Профилирование производительности UI и системного ядра: 60 FPS, задержка IPC $\le 16$ мс, VRAM $\le 7500$ МБ, RAM $\le 450$ МБ. Команды: `/perf-check`, `/profile`.
25. **`dead-code-detector`**: Обнаружение мертвого кода, неиспользуемых экспортов, типов и зависимостей (`knip`, cargo clippy). Команды: `/dead-code`, `/knip`.
26. **`reviewer`**: Независимый аудит качества кода: запуск субагента-ревьюера (или декомпозиция на подзадачи для больших объемов), проверка безопасности (NFR Security), оптимизация DRY (Правило 07), 100% покрытие тестами (Zero Untested Code) и синхронизация с документацией. Команды: `/reviewer`, `/review`.
27. **`qwen-agent-sync`**: Адаптация и компиляция скиллов проекта под локальную модель Qwen 2.5 Coder (7B/14B/32B, KV-cache-safe Kernel Prompt, 1-строчный роутер, GBNF-грамматика и токен-бюджет RX 580). Команды: `/qwen-agent-sync`, `/qwen-sync`.
28. **`deploy-qwen-sync`**: Единая slash-команда внедрения под ключ `qwen-agent-sync` и сборки runtime-бандла `.agents/qwen-runtime/` для `llama-server`. Команды: `/deploy-qwen-sync`.

---

## 4. Обязательные инварианты для всех операций

1. **Ни строчки кода без тестов (Zero Untested Code):** Любое добавление или модификация функций обязаны сопровождаться unit-тестами Vitest (TS) или интеграционными тестами Cargo (Rust).
2. **Кликабельные ссылки:** Все файлы в ответах оформляются через markdown-ссылки формата `[файл](file:///путь)`.
3. **Строгий TypeScript:** Запрещен тип `any`. Только строгие интерфейсы и дискриминантные объединения.
4. **Обязательный стандарт кодовой части (TS + Rust + Tauri v2):** Вся разработка, рефакторинг и кодогенерация подчиняются правилам [04](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md), [06](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md), [08](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md), [09](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md), [10](file:///k:/New%20project%20IDE/Rules/10-tauri-ipc-contract-rules.md), [11](file:///k:/New%20project%20IDE/Rules/11-monaco-xterm-lifecycle-rules.md), [12](file:///k:/New%20project%20IDE/Rules/12-packaged-release-invariants.md), [13](file:///k:/New%20project%20IDE/Rules/13-cyclomatic-complexity-and-cognitive-load-rules.md) и [14](file:///k:/New%20project%20IDE/Rules/14-accessibility-a11y-keyboard-first-rules.md). Запрещены внешние сетевые вызовы (`fetch`), запрещены нетипизированные IPC-команды, обязательна очистка ресурсов Monaco/xterm и 100% покрытие тестами.
