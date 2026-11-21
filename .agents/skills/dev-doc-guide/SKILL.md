---
name: dev-doc-guide
description: >-
  Обязательный последовательный мастер-скилл для любого AI-агента (кодера, архитектора, ревьюера)
  перед началом и в процессе разработки, верстки UI, написания кода, рефакторинга или модификации БД
  в LocalGhost IDE. Регламентирует строгое пошаговое руководство проектной документацией:
  обязательный аудит нефункциональных требований (NFR в docs/Develop/Non Functional Requirement),
  проверку структуры и схемы базы данных (docs/Develop/Data Base), изучение экранов интерфейса
  (docs/Screens) и паспортов фич (docs/Features). Вызывается командами /dev-guide, /doc-guide.
---

# Мастер-скилл: Разработка с ориентацией на документацию («Dev Doc Guide»)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Статус регламента:** Действующий инженерный стандарт разработки ядра (Road Map 3.0)  
> **Команды вызова:** `/dev-guide`, `/doc-guide`  
> **Обязательность:** Активируется **ДО** написания первой строчки кода, создания файла, миграции БД или изменения UI.  
> **Корневые разделы документации:**  
> - 🛡️ [docs/Develop/Non Functional Requirement/](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/README.md) — Нефункциональные требования (NFR)  
> - 🗄️ [docs/Develop/Data Base/](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Схема базы данных SQLite (36 таблиц, 8 доменов)  
> - 🖥️ [docs/Screens/](file:///k:/New%20project%20IDE/docs/Screens/README.md) — Спецификации и схемы 13 экранов системы (SCR-01 .. SCR-13)  
> - 📦 [docs/Features/](file:///k:/New%20project%20IDE/docs/Features/README.md) — Реестр и паспорта 71 фичи (FEAT-SCR01-001 .. FEAT-SCR13-026)  
> - 🛠️ [docs/Develop/Stack/stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Спецификация стека и аппаратный бюджет  

---

## 1. Фундаментальный принцип: Documentation-Driven Development

В LocalGhost IDE действует железный норматив Road Map 3.0: **«Код является производным от документации, а не наоборот»**. 
Любой агент (человек, автономный кодер, архитектор или ревьюер) перед началом выполнения любой инженерной задачи **ОБЯЗАН** выполнить последовательную сверку с четырьмя уровнями проектной документации.

```mermaid
flowchart TD
    TASK(["🎯 Входящая задача разработки\n(Фича, багфикс, UI-компонент, IPC, БД)"]) --> S1["Шаг 1. Аудит нефункциональных требований\n(docs/Develop/Non Functional Requirement/)"]
    
    S1 -->|"NFR инварианты проверены"| S2["Шаг 2. Сверка с архитектурой базы данных\n(docs/Develop/Data Base/)"]
    
    S2 -->|"Схема таблиц и DAL определены"| S3{"Задача затрагивает\nUI / UX / Экраны?"}
    
    S3 -->|"Да"| S3A["Шаг 3. Сверка со схемами экранов\n(docs/Screens/SCR-01 .. SCR-13)"]
    S3 -->|"Нет (чистый backend/DAL/LSP)"| S4["Шаг 4. Сверка с паспортом фичи\n(docs/Features/FEAT-*)"]
    S3A --> S4
    
    S4 --> S5{"Есть ли архитектурный\nконфликт или несогласие?"}
    
    S5 -->|"Да"| S5A["Шаг 5. Аудит несогласия по Road Map 3.0\n(«Это ничему не противоречит? Или лучше...»)\nЗапрос решения у пользователя"]
    S5 -->|"Нет (всё согласовано)"| S6["Шаг 6. Исполнение задачи субагентом\n(Код + 100% Тесты Vitest/Cargo)"]
    S5A -->|"Пользователь согласовал"| S6
    
    S6 --> S7["Шаг 7. Синхронизация документации\n(Вызов скилла doc-updater)"]
    S7 --> DONE(["✅ Готово (Единая транзакция истины)"])
```

---

## 2. Пошаговый протокол ориентации на документацию

### Шаг 1: Обязательный аудит нефункциональных требований (NFR)
> **Каталог:** [`docs/Develop/Non Functional Requirement/`](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/README.md)  
> **Инвариант:** Проверяется **ВСЕГДА ПЕРВЫМ**. Нарушение NFR блокирует сдачу кода, даже если функционал полностью работает.

Перед разработкой агент обязан открыть и изучить релевантные NFR-спецификации:

1. 🔒 **Безопасность и сетевая изоляция — [`security.md`](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md):**
   - **100% Air-Gapped Shield:** Запрещены любые исходящие сетевые запросы (`fetch`, `reqwest`, `curl`, WebSocket во внешнюю сеть). Сокеты биндятся строго на loopback `127.0.0.1`.
   - **Только 2 легальных шлюза:** Model Hub Gateway ([FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md)) и Git Remote Gateway ([FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md)) с явного согласия пользователя.
   - **Аутентификация IPC:** Наличие заголовка `Authorization: Bearer <LOCAL_SECRET>` (32-байтный сессионный токен).
   - **Pre-Commit Shield:** Перехват ключей `.env`, `*.pem`, `id_rsa`, `credentials.json` до попадания в Git или AI-контекст.
   - **MCP Серверы:** Запуск строго локально через транспорт `stdio` (запрет открытия портов и сокетов).

2. ⚡ **Производительность и аппаратный бюджет — [`performance.md`](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md):**
   - **Бюджет GPU (AMD Radeon RX 580, 8GB VRAM):** Расход VRAM под AI-модель $\le 7300$ МБ (1080p) и $\le 6900$ МБ (4K). Защитный буфер против OOM $\ge 8\%$.
   - **Бюджет CPU (Intel Xeon E5-2630 v4):** 10 ядер / 20 потоков, поддержка AVX2. **Категорический запрет инструкций AVX-512** (приводит к аварийному падению процесса на Xeon Broadwell).
   - **SLA латентностей:**
     - Холодный старт IDE: $\le 800$ мс.
     - Нечеткий поиск по 50k файлов (`nucleo-matcher`): $\le 2.0$ мс.
     - Построчный Split Diff: $\le 20$ мс (до 5000 строк).
     - Мгновенный откат файлов на диске: $\le 80$ мс.
     - Инференс `Qwen2.5-Coder-7B`: $25–35$ токенов/сек (Vulkan).
     - Векторизация `nomic-embed-text-v1.5`: строго на CPU (0 МБ VRAM).

3. 🛡️ **Надежность и жизненный цикл процессов — [`reliability.md`](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/reliability.md):**
   - **Win32 JobObject:** Все дочерние процессы (`llama-server.exe`, терминал ConPTY, LSP, DAP) обязаны регистрироваться в JobObject с флагом `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`. 0 процессов-зомби при любом выходе из IDE.
   - **Транзакционная надежность SQLite:** Режим `PRAGMA journal_mode = WAL;` и `PRAGMA synchronous = NORMAL;`.
   - **OOM Shield & Fallback:** При нехватке видеопамяти — автоматический ступенчатый сброс слоев на CPU Xeon без падения драйвера Vulkan.

4. 📦 **Ограничения на данные — [`data-constraints.md`](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/data-constraints.md):**
   - Максимум размера файла кода в Monaco: 10 МБ.
   - Максимум размера файла для AST Tree-Sitter парсинга: 2 МБ.
   - Квота диска под чекпоинты: $\le 100$ снимков и $\le 1024$ МБ на проект (ADR-DB-003). Снимки с `is_pinned = 1` защищены от автоочистки.

5. 👁️ **Конфиденциальность — [`privacy-and-compliance.md`](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/privacy-and-compliance.md):**
   - Zero Telemetry: 0 байт наружу. Запрещены Sentry, Google Analytics, PostHog. Отключение телеметрии WebView2 и PowerShell.

6. 📋 **Итоговый операционный чеклист — [`nfr-checklist.md`](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/nfr-checklist.md):**
   - Сверка задачи по 7 контрольным доменам перед переходом к коду.

---

### Шаг 2: Сверка с архитектурой базы данных
> **Каталог:** [`docs/Develop/Data Base/`](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md)  
> **Инвариант:** Схема включает **36 таблиц** в **8 функциональных доменах**. Запрещено изобретать собственные таблицы, менять типы данных или писать нетипизированные запросы в обход DAL.

1. **Определение физического уровня размещения базы данных:**
   - **Глобальная база (`%APPDATA%\LocalGhost\app_state.db`, 17 таблиц):**
     - Пользователи, глобальные настройки, шорткаты, профили железа, реестр GGUF-моделей, очередь чанков скачивания, расширения VSIX, MCP-серверы, аудит событий `usage_events`, суточная агрегация `usage_daily_aggregates`.
   - **Проектная база (`<project_root>\.localghost\project.db`, 19 таблиц):**
     - Настройки воркспейса, сессии Monaco, Git-конфиг, чекпоинты (`checkpoints`, `checkpoint_files`, `rollback_events`), чаты субагентов (`chat_sessions`, `agent_messages`, `subagent_runs`), база знаний RAG (`learned_rules`, `indexed_files`, `code_chunks`, `chunk_embeddings`, `rule_conflicts`, `episodic_memory_events`), отладчик DAP (`debug_breakpoints`, `debug_launch_configs`, `debug_watch_expressions`, `ai_crash_diagnostics`).

2. **Изучение релевантного доменного файла:**
   - [`01-identity-and-workspaces.md`](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/01-identity-and-workspaces.md) — Профили, сессии Monaco, Git Shield.
   - [`02-checkpoints-and-rollback.md`](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/02-checkpoints-and-rollback.md) — Zstd-слепки, история и откат файлов.
   - [`03-ai-chat-and-subagents.md`](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/03-ai-chat-and-subagents.md) — Сообщения, запуски пар субагентов, токены.
   - [`04-memory-and-rag-knowledge.md`](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/04-memory-and-rag-knowledge.md) — Векторы nomic-embed 768d, sqlite-vec, правила.
   - [`05-models-hardware-and-downloads.md`](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/05-models-hardware-and-downloads.md) — Профили железа, 4-поточный загрузчик.
   - [`06-plugins-and-mcp-tools.md`](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/06-plugins-and-mcp-tools.md) — Расширения VSIX, MCP инструменты.
   - [`07-usage-events-and-telemetry.md`](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/07-usage-events-and-telemetry.md) — События использования, скорость инференса.
   - [`08-debugger-dap-and-diagnostics.md`](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/08-debugger-dap-and-diagnostics.md) — Точки останова, переменные, дампы сбоев.

3. **Обязательные стандарты DDL и SQL:**
   - Первичные ключи: строго `UUID TEXT PRIMARY KEY`.
   - Аудит времени: `created_at` и `updated_at` (ISO 8601 UTC) во всех 36 таблицах.
   - Мягкое удаление: `deleted_at DATETIME NULL` (Soft Delete для всех восстанавливаемых сущностей).
   - Финансовая точность: строго `cost_micros INTEGER NOT NULL DEFAULT 0` ($1.00 = 1 000 000). Запрещен float!
   - Win32 пути: модификатор `COLLATE NOCASE` для исключения коллизий регистра Windows.
   - Статусы операций: `'pending'`, `'processing'`, `'done'`, `'failed'`.

---

### Шаг 3: Сверка со схемами экранов интерфейса (Screens)
> **Каталог:** [`docs/Screens/`](file:///k:/New%20project%20IDE/docs/Screens/README.md)  
> **Инвариант:** Применяется, если задача затрагивает UI-компоненты, верстку, hotkeys, модальные окна, панели или переходы между экранами.

1. **Изучение User Flow системы в [`docs/Screens/README.md`](file:///k:/New%20project%20IDE/docs/Screens/README.md):**
   - Определить, к какому из **13 экранов** относится разрабатываемый компонент:
     - `SCR-01`: Экран приветствия (Welcome Screen / Launcher).
     - `SCR-02`: Главное рабочее пространство (Main Workspace: Monaco, терминал, боковая панель).
     - `SCR-03`: Мастер первичной настройки (Setup Wizard / Hardware Benchmark).
     - `SCR-04`: История чекпоинтов и откат (Checkpoint History & Rollback).
     - `SCR-05`: Hardware Auto-Tuner & Управление моделями.
     - `SCR-06`: База знаний и адаптивная память (sqlite-vec + learned_rules).
     - `SCR-07`: Настройки IDE (Settings Modal: cascade configs).
     - `SCR-08`: Быстрый поиск файлов и командная палитра (Quick Open Palette).
     - `SCR-09`: Панель Git (Source Control GUI & Pre-Commit Shield).
     - `SCR-10`: Визуальный отладчик (Debugger GUI: DAP sessions).
     - `SCR-11`: Каталог и загрузчик моделей (Model Hub & Downloader).
     - `SCR-12`: Менеджер расширений (Plugin Manager / Marketplace).
     - `SCR-13`: Мастер создания нового проекта (Project Wizard).

2. **Проверка файла экрана (`SCR-XX-*.md`):**
   - Изучить ASCII-макет компоновки экрана, расположение панелей и сайдбаров.
   - Проверить горячие клавиши (Hotkeys: Ctrl+K, Ctrl+P, Ctrl+Shift+G, F5, Ctrl+Alt+Z и др.).
   - Убедиться в соблюдении дизайна «Bright & Balanced Dark» (палитра OKLCH, акцентная мята `#5BF0B8`, фиолетовый `#9B77F5`, запрет чистого `#000000`).
   - Проверить виртуализацию длинных списков (`@tanstack/react-virtual` для 60 FPS).

3. **Обязательная матрица состояний UI по Road Map 3.0:**
   - Компонент обязан обрабатывать все 13 состояний:  
     `idle` | `validating` | `loading` | `partial/streaming` | `success/ready` | `empty` | `validation_error` | `integration_error` | `permission_denied` | `disabled` | `retry` | `cancel` | `recovery`.
   - Запрещены «кнопки-пустышки» или проглатывание ошибок без обратной связи пользователю.

---

### Шаг 4: Сверка с реестром и паспортами фич (Features)
> **Каталог:** [`docs/Features/`](file:///k:/New%20project%20IDE/docs/Features/README.md)  
> **Инвариант:** Каждая строчка кода должна принадлежать конкретной фиче из реестра 71 фичи.

1. **Поиск фичи в матрице прослеживаемости ([Features README.md](file:///k:/New%20project%20IDE/docs/Features/README.md)):**
   - Найти фичу по коду экрана:
     - `SCR-01`: `FEAT-SCR01-001` .. `FEAT-SCR01-004`
     - `SCR-02`: `FEAT-SCR02-005` .. `FEAT-SCR02-010`
     - `SCR-03`: `FEAT-SCR03-005` .. `FEAT-SCR03-009`
     - `SCR-04`: `FEAT-SCR04-005` .. `FEAT-SCR04-010`
     - `SCR-05`: `FEAT-SCR05-011` .. `FEAT-SCR05-015`
     - `SCR-06`: `FEAT-SCR06-011` .. `FEAT-SCR06-016`
     - `SCR-07`: `FEAT-SCR07-011` .. `FEAT-SCR07-016`
     - `SCR-08`: `FEAT-SCR08-017` .. `FEAT-SCR08-022`
     - `SCR-09`: `FEAT-SCR09-017` .. `FEAT-SCR09-022`
     - `SCR-10`: `FEAT-SCR10-017` .. `FEAT-SCR10-022`
     - `SCR-11`: `FEAT-SCR11-023` .. `FEAT-SCR11-028`
     - `SCR-12`: `FEAT-SCR12-022` .. `FEAT-SCR12-026`
     - `SCR-13`: `FEAT-SCR13-023` .. `FEAT-SCR13-026`

2. **Изучение паспорта фичи (`docs/Features/FEAT-SCR*/`):**
   - **Главный файл `README.md` фичи (<2 минут чтения):**
     - Продуктовая ценность по ВКП/ТРИЗ: Market Problem и ИКР (Идеальный Конечный Результат).
     - Критерии приемки AC-1..AC-N (Given / When / Then).
     - API/IPC контракты команд Tauri (`invoke`).
   - **Детальный файл `detail-*.md`:**
     - ASCII-диаграммы последовательности вызовов и логики обработки данных.
     - Пограничные случаи (Edge Cases) и сценарии аварийного восстановления (Recovery).

---

### Шаг 5: Протокол аудита несогласия и Stop the Line
> **Норма:** Если агент видит противоречие между ТЗ пользователя и документацией, либо архитектурную неоптимальность, агент **ОБЯЗАН** остановить кодирование и запустить аудит несогласия.

**Обязательная формула аудита:**
```markdown
> ⚠️ **Архитектурный аудит перед разработкой:**
> «Это ничему не противоречит? Или лучше сделать по-другому?
> 
> - **Выявленное противоречие:** [Описание нестыковки с NFR, БД, экраном или фичей]
> - **Риск:** [Потеря данных, OOM Vulkan, утечка сокета, поломка обратной совместимости]
> - **Как лучше сделать:** [Инженерное предложение, сохраняющее инварианты Road Map 3.0]»
```

**Категорически запрещено:**
- Молчаливо заменять технологии (например, подменять SQLite на JSON-файлы, Vulkan на CPU, или реальный инференс на mock).
- Игнорировать существующие схемы таблиц и изобретать временные структуры данных.
- Писать код без тестов.

---

### Шаг 6: Инженерный чеклист сдачи работы (Единая транзакция истины)

Перед завершением turn или передачей кода субагенту-ревьюеру агент обязан подтвердить:

- [ ] **NFR:** Ни один инвариант безопасности, Air-Gapped Shield или бюджета железа не нарушен.
- [ ] **Data Base:** Использованы существующие таблицы из `docs/Develop/Data Base/`, поля `created_at`/`updated_at`, Soft Delete (`deleted_at`) и `cost_micros`.
- [ ] **UI / Screens:** Компонент соответствует макету экрана из `docs/Screens/` и реализует матрицу состояний UI.
- [ ] **Features:** Выполнены все критерии приемки AC-1..AC-N из паспорта фичи в `docs/Features/`.
- [ ] **Tests:** Написаны 100% unit-тесты (Vitest) для бизнес-логики/сторов или тесты ядра (Cargo).
- [ ] **Doc Sync:** Если внесены архитектурные изменения или добавлены контракты, запущен скилл `doc-updater` для синхронизации документации по принципу «Единая транзакция истины».