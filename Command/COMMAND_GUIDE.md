# Руководство по командам и этапам разработки LocalGhost IDE

> **Статус:** ✅ Обязательный нормативный регламент (Road Map 3.0 / Gate C0–C3)  
> **Проект:** LocalGhost IDE — Автономная десктопная AI-IDE (Tauri v2 + Rust + React 19 + llama.cpp)  
> **Раздел:** `Command/` — Команды управления качеством, архитектурой и разработкой  

---

## 1. Сводный реестр команд

| Команда | Алиас | Активируемый навык | Нормативное правило | Назначение |
| :--- | :--- | :--- | :--- | :--- |
| **`/shield`** | `/air-gapped` | [air-gapped-shield](file:///k:/New%20project%20IDE/Skills/air-gapped-shield/SKILL.md) | [01-air-gapped-shield-rules.md](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md) | Аудит сокетов, изоляция `127.0.0.1`, контроль шлюзов Model Hub / Git Remote, запрет телеметрии |
| **`/hardware`** | `/hw-budget` | [hardware-budget-sidecar](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar/SKILL.md) | [02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md) | Расчет VRAM-бюджета (<= 7500 МБ), запуск llama-server Vulkan, запрет AVX-512, контроль Win32 JobObject |
| **`/db`** | `/database` | [database-transaction](file:///k:/New%20project%20IDE/Skills/database-transaction/SKILL.md) | [03-database-transaction-rules.md](file:///k:/New%20project%20IDE/Rules/03-database-transaction-rules.md) | Проектирование SQLite схем (36 таблиц), WAL PRAGMA, Soft Delete, `cost_micros INTEGER`, sqlite-vec |
| **`/quality`** | `/lint-test` | [code-quality](file:///k:/New%20project%20IDE/Skills/code-quality/SKILL.md) | [04-code-quality-typescript-rust-rules.md](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) | QA-пайплайн: Biome линтинг, Vitest тесты, Cargo Clippy, cargo test, запрет `any` и `.unwrap()` |
| **`/ui`** | `/design` | [design-system](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md) | [05-ui-design-ergonomics-rules.md](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md) | Стилизация по дизайн-системе «Bright & Balanced Dark», токены OKLCH, Monaco Editor, xterm.js, виртуализация 60 FPS |
| **`/sidecar`** | `/win32-job` | [win32-sidecar-supervisor](file:///k:/New%20project%20IDE/Skills/win32-sidecar-supervisor/SKILL.md) | [09-rust-core-systems-rules.md](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md) | Управление Win32 JobObject, безопасный порт 127.0.0.1, MoveFileExW атомарный откат, защита от зомби-процессов |
| **`/tree-sitter`**| `/rag-vector` | [tree-sitter-rag](file:///k:/New%20project%20IDE/Skills/tree-sitter-rag/SKILL.md) | [03](file:///k:/New%20project%20IDE/Rules/03-database-transaction-rules.md) & [09](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md) | AST-парсинг функций/классов, nomic-embed на CPU Xeon AVX2, KNN-поиск в sqlite-vec, токенизация Qwen2.5 |
| **`/git2`** | `/git-engine` | [git2-engine](file:///k:/New%20project%20IDE/Skills/git2-engine/SKILL.md) | [01](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md) & [09](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md) | Нативный доступ к Git через libgit2: Hunk Staging, топологический Revwalk, 3-Way Merge, Pre-Commit Secret Shield |
| **`/dap`** | `/debugger` | [dap-debugger](file:///k:/New%20project%20IDE/Skills/dap-debugger/SKILL.md) | [09](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md) & [11](file:///k:/New%20project%20IDE/Rules/11-monaco-xterm-lifecycle-rules.md) | Протокол DAP: сессии отладки GDB/LLDB/Node, Scope Ghost Values в Monaco, AI-диагностика крашей |
| **`/monaco-xterm`**| `/perf-ui` | [monaco-xterm-expert](file:///k:/New%20project%20IDE/Skills/monaco-xterm-expert/SKILL.md) | [11-monaco-xterm-lifecycle-rules.md](file:///k:/New%20project%20IDE/Rules/11-monaco-xterm-lifecycle-rules.md) | Zero-Leak утилизация Monaco и xterm, WebGL Context Loss Fallback на RX 580, ResizeObserver debounce |
| **`/packager`** | `/release-verify` | [tauri-packager](file:///k:/New%20project%20IDE/Skills/tauri-packager/SKILL.md) | [12-packaged-release-invariants.md](file:///k:/New%20project%20IDE/Rules/12-packaged-release-invariants.md) | Сборка NSIS-инсталлятора, бандлинг сайдкаров llama-server/sqlite-vec, аудит путей и Clean Machine Audit (Gate C3) |
| **`/tauri-audit`** | `/audit-tauri` | [tauri-audit](file:///k:/New%20project%20IDE/Skills/tauri-audit/SKILL.md) | [10-tauri-ipc-contract-rules.md](file:///k:/New%20project%20IDE/Rules/10-tauri-ipc-contract-rules.md) | Статический аудит конфигурации Tauri v2, CSP, capabilities, permissions, frameless window |
| **`/orchestrator`** | `/implement`, `/orchestrate`, `/develop` | [orchestrator](file:///k:/New%20project%20IDE/Skills/orchestrator/SKILL.md) | [08-subagent-pipeline-rules.md](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md) | Сквозная разработка: декомпозиция задач, цикл «Кодер ⇄ Ревьюер», 100% зеленые автотесты |

---

## 2. Матрица применения команд по этапам жизненного цикла разработки

Жизненный цикл разработки проекта строится на базе строгой машины состояний **Road Map 3.0**:

```
 ┌──────────────────┐    ┌──────────────────┐    ┌──────────────────┐    ┌──────────────────┐
 │     GATE C0      │───>│     GATE C1      │───>│   РЕАЛИЗАЦИЯ     │───>│   RELEASE GATE   │
 │   Согласование   │    │  Архитектура &   │    │  (Конвейер Кодер │    │    Packaged      │
 │    намерения     │    │  Бюджет ресурсов │    │   → Ревьюер)     │    │   Verification   │
 └──────────────────┘    └──────────────────┘    └──────────────────┘    └──────────────────┘
```

---

### Этап 1: Gate C0 — Согласование намерения (Playback before Build)

**Цель этапа:** Пересказать пользовательский сценарий в наблюдаемых шагах, зафиксировать Given/When/Then критерии и исключить скрытые допущения до написания кода.

| Вызываемая команда | Зачем вызывается на этапе C0 | Критерий прохождения |
| :--- | :--- | :--- |
| **`/shield`** | Проверить, предполагает ли фича работу с сетью. Зафиксировать, требует ли она шлюза (Model Hub / Git Remote) или выполняется строго локально. | Запрещены любые внешние облачные API. При необходимости внешней сети определен шлюз. |
| **`/hardware`** | Оценить влияние фичи на аппаратные ресурсы (потребление VRAM видеокарты RX 580 и загрузку 10 ядер CPU Xeon). | Доказано сохранение буфера VRAM >= 8% (~692 МБ) и RAM оболочки <= 80 МБ. |
| **`/db`** | Определить уровень хранения данных: глобальный (`app_state.db`) или проектный (`project.db`). Исключить тупики межфайловых FK. | Назначен целевой файл БД, утвержден формат UUID и аудит времени. |

---

### Этап 2: Gate C1 — Архитектурные контракты и бюджет сложности

**Цель этапа:** Зафиксировать неизменяемые схемы, контракты API, DTO и структуры компонентов до написания бизнес-логики.

| Вызываемая команда | Зачем вызывается на этапе C1 | Критерий прохождения |
| :--- | :--- | :--- |
| **`/db`** | Проверить DDL-схему новых таблиц на соответствие 10/10 критериям `db-check`: `created_at`, `updated_at`, `cost_micros INTEGER`, `COLLATE NOCASE`. | DDL успешно компилируется, триггеры настроены, soft-delete добавлен. |
| **`/sidecar`** | Зафиксировать точные флаги запуска sidecar-процессов (`llama-server.exe`, PTY) и привязку к Win32 JobObject. | Утверждены `-ngl 99`, `--flash-attn`, `--cache-type-k/v q8_0`, threads=10, `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`. |
| **`/tauri-audit`** | Проверить контракты IPC DTO и разрешения в `capabilities/*.json`. | Все DTO используют CamelCase, CancellationToken зарегистрирован для долгих задач. |
| **`/ui`** | Составить UI State Matrix для новых экранов (idle, loading, streaming, success, error, cancelled, empty) и утвердить токены OKLCH. | Матрица состояний содержит >= 5 состояний, хардкод `#000000` отсутствует. |

---

### Этап 3: Непосредственная реализация (Субагент «Кодер»)

**Цель этапа:** Написание чистого, полностью типизированного кода с обязательными модульными и интеграционными тестами.

> **Главная команда сквозного управления:** **`/orchestrator`** (алиасы: `/implement`, `/orchestrate`, `/develop`). Автоматически декомпозирует задачу, последовательно запускает цикл разработки «Кодер ⇄ Ревьюер», обрабатывает замечания по коду и текстам и продвигается по списку до 100% прохождения тестов (*Zero Untested Code*).

| Направление работ | Обязательная команда | Действие агента |
| :--- | :--- | :--- |
| **Backend / Rust Core** | **`/quality`** | Запуск `cargo clippy --all-targets -- -D warnings` и `cargo test`. Проверка отсутствия паник `.unwrap()` и `.expect()` в рабочих путях. |
| **Sidecars & Процессы** | **`/sidecar`** | Проверка регистрации каждого порожденного процесса в Win32 `JobObject` (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) и атомарного отката `MoveFileExW`. |
| **Сетевые шлюзы** | **`/shield`** | Проверка сокет-файрвола: соединение строго по `127.0.0.1`, обязательный скан секретов перед Git Push. |
| **RAG & Векторы** | **`/tree-sitter`** | AST-чанкинг функций/классов, расчет nomic-embed на CPU Xeon (0 VRAM), запись векторов в `sqlite-vec`. |
| **Git Движок** | **`/git2`** | Вызов libgit2 без `git.exe`, Hunk Staging, Revwalk топология, скан секретов. |
| **Отладка DAP** | **`/dap`** | Обработка протокола DAP over stdio, наложение Scope Ghost Values декораций в Monaco. |
| **База данных и DAL** | **`/db`** | Проверка выполнения PRAGMA при открытии коннекта, применение Soft Delete вместо прямого DELETE. |
| **Тяжелый UI (Monaco/xterm)** | **`/monaco-xterm`** | Zero-Leak утилизация `dispose()`, WebGL Context Loss fallback на Canvas, дебаунс сплит-панелей. |
| **Frontend / UI / TS** | **`/ui`** + **`/quality`** | Верстка по токенам OKLCH, виртуализация списков > 100 элементов (`@tanstack/react-virtual`), запуск Biome (`npx @biomejs/biome check --write ./src`) и проверка запрета `any`. |

---

### Этап 4: Независимое ревью (Субагент «Ревьюер»)

**Цель этапа:** Статический анализ, сквозной прогон тестов и проверка соблюдения инвариантов. Без вердикта `REVIEW PASSED` слияние в рабочую ветку запрещено.

**Последовательность вызова команд Ревьюером:**

```text
 ┌────────────────────────────────────────────────────────────────────────┐
 │ ШАГ 1: Запуск QA-пайплайна                                             │
 │ Команда: /quality                                                      │
 │ Проверка: Biome (0 ошибок) + tsc (0 ошибок) + Vitest + cargo test      │
 ├────────────────────────────────────────────────────────────────────────┤
 │ ШАГ 2: Проверка сетевой изоляции                                       │
 │ Команда: /shield                                                       │
 │ Проверка: отсутствие исходящих сокетов, нет внешней телеметрии         │
 ├────────────────────────────────────────────────────────────────────────┤
 │ ШАГ 3: Проверка Win32 супервизора процессов                            │
 │ Команда: /sidecar                                                      │
 │ Проверка: лимит VRAM <= 7500 МБ, флаги AVX2, Win32 JobObject           │
 ├────────────────────────────────────────────────────────────────────────┤
 │ ШАГ 4: Проверка схемы и транзакций (при изменениях в БД/DAL)           │
 │ Команда: /db                                                           │
 │ Проверка: UUID, WAL, Soft Delete, cost_micros INTEGER, COLLATE NOCASE  │
 ├────────────────────────────────────────────────────────────────────────┤
 │ ШАГ 5: Проверка эргономики Monaco & xterm                              │
 │ Команда: /monaco-xterm                                                 │
 │ Проверка: dispose() очистка, WebGL fallback, виртуализация TanStack    │
 └────────────────────────────────────────────────────────────────────────┘
```

---

### Этап 5: Release Gate (Packaged Verification Gate C3)

**Цель этапа:** Проверка собранного дистрибутива (`.msi` / `.exe` installer) на чистой машине или в изолированной среде Windows.

| Вызываемая команда | Фокус проверки на релизном шлюзе |
| :--- | :--- |
| **`/packager`** | Сборка NSIS-инсталлятора, бандлинг `llama-server.exe` и `sqlite-vec.dll`, аудит абсолютных путей `tauri::path`. |
| **`/shield`** | Полный мониторинг системных сокетов: ни один пакет не уходит в интернет при старте и типовой сессии. |
| **`/sidecar`** | Корректный опрос GPU RX 580 через Vulkan, оффлоад слоев, закрытие sidecar-процессов без остатка зомби. |
| **`/quality`** | Прогон E2E-тестов через `tauri-driver` на реальном окне приложения. |

---

## 3. Критерии блокировки (Stop the Line Protocol)

Любая из следующих ситуаций является нарушением категории **BLOCKER** и немедленно переводит задачу в статус `BLOCKED`:

1. ⛔ **Несанкционированный внешний сокет (`/shield`):** Любой фоновый сетевой запрос мимо `127.0.0.1` и без явного согласия пользователя.
2. ⛔ **Превышение лимита VRAM (`/hardware`, `/sidecar`):** Аллокация свыше 7 500 МБ VRAM на AMD RX 580 (риск падения DWM).
3. ⛔ **Инструкции AVX-512 (`/hardware`):** Наличие флага `+avx512f` в сборке (вызывает краш `STATUS_ILLEGAL_INSTRUCTION` на Xeon E5-2630 v4).
4. ⛔ **Float в деньгах (`/db`):** Использование типов `REAL`/`FLOAT` вместо `cost_micros INTEGER`.
5. ⛔ **Прямой DELETE (`/db`):** Удаление чекпоинтов, файлов или сообщений чата без предварительного создания снимка или Soft Delete.
6. ⛔ **Тип `any` в TypeScript (`/quality`):** Любое использование `any` в кодовой базе.
7. ⛔ **Паника `.unwrap()` в Rust (`/quality`):** Использование панических методов вне тестов `#[cfg(test)]`.
8. ⛔ **Черный фон `#000000` (`/ui`):** Нарушение цветового стандарта OKLCH (вызывает гало на экранах).
9. ⛔ **Длинный список без виртуализации (`/ui`, `/monaco-xterm`):** Рендеринг более 100 DOM-узлов подряд без `@tanstack/react-virtual`.
10. ⛔ **Утечка Monaco/xterm (`/monaco-xterm`):** Размонтирование вкладок без вызова `dispose()` текстовых моделей и терминала.
11. ⛔ **Относительный путь `env::current_dir()` (`/packager`):** Использование относительных путей в кодовой базе вместо `app.path()`.
