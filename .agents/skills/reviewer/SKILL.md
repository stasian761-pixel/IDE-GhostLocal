---
name: reviewer
description: >-
  Команда независимого аудита и верификации кода субагентом-ревьюером (Senior Code Reviewer & QA Engineer).
  Принимает код или места расположения написанного кода. Если объема кода немного — запускает субагента
  reviewer напрямую. Если объема кода много — разбивает проверку на подзадачи и для каждой запускает
  субагента reviewer из Subagents/reviewer.md. Обязательно проверяет: 1) Безопасность по NFR Security
  (LOCAL_SECRET, 127.0.0.1, Win32 JobObject, Path Traversal); 2) Оптимизацию по принципу DRY (Правило 07,
  вынос в функции/компоненты); 3) Полноту тестов для всех компонентов и состояний (Zero Untested Code);
  4) Синхронизацию документации с текущим кодом (Single Transaction of Truth). Результат выводит в чат.
  Вызывается командами /reviewer или /review.
---

# Команда аудита кода: Reviewer (`/reviewer`, `/review`)

> **Назначение команды:** Запуск процедуры независимого аудита, поиска уязвимостей, оптимизации и контроля качества написанного кода с делегированием задач субагенту «Ревьюер» ([`Subagents/reviewer.md`](file:///k:/New%20project%20IDE/Subagents/reviewer.md)).  
> **Алиасы вызова:** `/reviewer [код или пути]`, `/review [код или пути]`  
> **Исполнитель:** Специализированный субагент [`k:\New project IDE\Subagents\reviewer.md`](file:///k:/New%20project%20IDE/Subagents/reviewer.md)  
> **Вывод результата:** По умолчанию строго в **чат** (если в запросе пользователя явно не указан файл для сохранения отчета).  
> **Ключевые нормативные стандарты:**  
> - 🛡️ [docs/Develop/Non Functional Requirement/security.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md) — Стандарт безопасности, токен `LOCAL_SECRET`, изоляция Win32 JobObject, Air-Gapped Shield  
> - ♻️ [Rules/07-dry-code-reuse-rules.md](file:///k:/New%20project%20IDE/Rules/07-dry-code-reuse-rules.md) — Принцип DRY, SSOT для DTO/IPC, вынос дублирующегося кода в компоненты и утилиты  
> - 🧪 [Rules/04-code-quality-typescript-rust-rules.md](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) & [Skills/test-writer](file:///k:/New%20project%20IDE/Skills/test-writer/SKILL.md) — Принцип «Ни строчки кода без тестов» (Zero Untested Code) и матрица 5 состояний UI  
> - 📜 [Skills/doc-updater](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md) — Принцип «Единая транзакция истины» (Single Transaction of Truth), синхронизация кода с документацией  
> - ⚙️ [Rules/08-subagent-pipeline-rules.md](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md) — Протокол конвейера субагентов и критерии вердиктов  

---

## 1. Архитектура и схема работы команды

Команда анализирует переданный пользователем объем кода и выбирает оптимальную стратегию исполнения:

```mermaid
flowchart TD
    CMD["📥 Вызов /reviewer [код / пути к файлам]"] --> ANALYZE["📊 Анализ объема кода и структуры модулей"]
    
    ANALYZE --> DECIDE{"Объем кода?"}
    
    DECIDE -->|"Малый объем\n(<= 3 файлов или <= 200 строк)"| SINGLE["🚀 Одиночный запуск\nсубагента reviewer"]
    DECIDE -->|"Большой объем\n(> 3 файлов или > 200 строк,\nнесколько слоев)"| DECOMP["🔪 Декомпозиция на подзадачи\n(Backend / Frontend / Tests / Docs)"]
    
    DECOMP --> TASK1["1. Подзадача: Rust Core, DAL & IPC"]
    DECOMP --> TASK2["2. Подзадача: Frontend, Stores & UI"]
    DECOMP --> TASK3["3. Подзадача: Test Coverage & Mutation"]
    DECOMP --> TASK4["4. Подзадача: Documentation Parity"]
    
    TASK1 --> SUB1["🔍 Субагент reviewer (Срез 1)"]
    TASK2 --> SUB2["🔍 Субагент reviewer (Срез 2)"]
    TASK3 --> SUB3["🔍 Субагент reviewer (Срез 3)"]
    TASK4 --> SUB4["🔍 Субагент reviewer (Срез 4)"]
    
    SUB1 --> MERGE["📑 Агрегация результатов всех срезов"]
    SUB2 --> MERGE
    SUB3 --> MERGE
    SUB4 --> MERGE
    
    SINGLE --> VERDICT["🎯 Формирование вердикта:\n4 обязательных направления"]
    MERGE --> VERDICT
    
    VERDICT --> CHAT["💬 Вывод детального структурированного\nотчета ревью в чат"]
```

---

## 2. Эвристика оценки объема и правила декомпозиции

При вызове команды родительский агент оценивает входные данные:

### 2.1. Малый объем кода (прямой запуск)
* **Критерии:**
  - $\le 3$ файлов или суммарно $\le 200$ строк кода;
  - Код локализован в рамках одного модуля/компонента (например, только один React-компонент, либо один Zustand-стор, либо одна функция/структура Rust).
* **Действие:** Формируется единый промпт для субагента `reviewer` с полным списком требований и запускается через `invoke_subagent`.

### 2.2. Большой объем кода (декомпозиция на подзадачи)
* **Критерии:**
  - $> 3$ файлов или $> 200$ строк кода;
  - Изменения затрагивают несколько архитектурных слоев (например, ядро Rust + Tauri IPC + React-интерфейс + миграции SQLite);
  - Комплексный модуль или сквозная фича (Feature Slice).
* **Стратегии декомпозиции (на выбор по контексту):**
  1. **По архитектурным слоям (рекомендуется для сквозных фичей):**
     - **Подзадача 1 (Системное ядро и данные):** Код на Rust (`src-tauri/src/`), DAL SQLite, безопасность сокетов, Win32 JobObject, транзакции.
     - **Подзадача 2 (Клиентская логика и UI):** Фронтенд на TypeScript (`src/`), Zustand-сторы, React-компоненты, стилизация OKLCH, доступность a11y.
     - **Подзадача 3 (Тесты и верификация):** Полнота покрытия Vitest / Cargo test, проверка 5 состояний UI, мутационный аудит, линтеры (`biome`, `clippy`).
     - **Подзадача 4 (Аудит документации):** Сверка кода со спецификациями экранов (`docs/Screens/`), паспортами фичей (`docs/Features/`) и NFR.
  2. **По функциональным модулям (для независимых компонентов):**
     - Разделение по директориям/модулям (например, отдельно модуль терминала, отдельно модуль настроек, отдельно модуль RAG-памяти).
* **Исполнение подзадач:** Для каждой выделенной подзадачи запускается экземпляр субагента `reviewer`. По завершении их выводы объединяются в мастер-отчет.

---

## 3. Четыре обязательных фокуса проверки

Каждый запуск субагента-ревьюера **ОБЯЗАН** адресно проанализировать и отразить в отчете следующие 4 пункта:

### Фокус 1. Безопасность и соответствие [docs/Develop/Non Functional Requirement/security.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md)
* **Сессионный токен `LOCAL_SECRET`:** Защищен ли локальный HTTP/SSE порт инференса `llama-server.exe` 256-битным токеном `LOCAL_SECRET`? Передается ли токен строго через `Authorization: Bearer <LOCAL_SECRET>`? Исключено ли сохранение токена в открытом виде на диск?
* **Air-Gapped Shield (100% Offline-First):** Отсутствуют ли внешние сетевые вызовы (`fetch()`, `axios`, сторонние WebSocket-клиенты, внешние DNS)? Все сетевые привязки строго на `127.0.0.1`. Запрещена телеметрия (Sentry, PostHog, GA). MCP-серверы работают исключительно через `stdio`.
* **Изоляция процессов (Win32 `JobObject`):** Включен ли для дочерних процессов флаг `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`? Исключено ли появление процессов-зомби при аварийном завершении IDE?
* **Защита от Path Traversal:** Нормализуются ли пути Windows (`normalizeWin32Path`, `isSafeSubpath`), экранируются ли префиксы `\\?\`?
* **Принцип наименьших привилегий:** Отсутствуют ли требования повышения прав администратора (UAC Elevation / Run as Administrator)?
* **Pre-Commit Secret Shield:** Отсутствуют ли захардкоженные API-ключи, пароли, токены или абсолютные пути пользователя?

### Фокус 2. Принцип DRY и переиспользование по [Rules/07-dry-code-reuse-rules.md](file:///k:/New%20project%20IDE/Rules/07-dry-code-reuse-rules.md)
* **Single Source of Truth (SSOT) для IPC-контрактов:** Все ли команды и каналы объявлены в типизированном объекте `IPC_COMMANDS` в `src/types/ipc/channels.ts`? Отсутствуют ли «магические строки» в `invoke()` и `listen()`?
* **Централизация DTO:** Описаны ли структуры данных в `src/types/ipc/` с зеркалированием структур Rust? Отсутствуют ли дублирующиеся инлайн-интерфейсы в React-компонентах?
* **Вывод типов из Zod:** Для входящих конфигураций типы выводятся через `z.infer<typeof Schema>` без ручного дублирования интерфейсов?
* **Централизация вычислений и конвертеров:** Запрещено дублирование расчетов:
  - Память VRAM/RAM — строго через `units/bytes.ts` (`formatBytes`, `bytesToMb`);
  - Микродоллары — строго через `units/currency.ts` (`formatMicrosToUsd`, `usdToMicros`);
  - Скорость генерации — строго через `units/metrics.ts` (`calculateTokensPerSecond`);
  - Пути — строго через `fs/paths.ts`;
  - Парсинг diff — строго через `diff/patch.ts`.
* **Вынос дублирующегося кода:** Можно ли вынести повторяющуюся JSX-разметку в переиспользуемые компоненты, повторяющуюся логику — в кастомные React-хуки, а однотипные алгоритмы — в чистые функции?
* **Лимиты сложности ([Правило 13](file:///k:/New%20project%20IDE/Rules/13-cyclomatic-complexity-and-cognitive-load-rules.md)):** Цикломатическая сложность $CC \le 12$, длина функций $\le 50$ строк, вложенность $\le 3$ уровней.

### Фокус 3. Полнота и качество тестов (Zero Untested Code)
* **Покрытие логики:** Написаны ли тесты для ВСЕХ новых функций, парсеров, калькуляторов, Zustand-сторов и IPC-команд?
* **Матрица 5 состояний UI:** Покрыты ли компонентными тестами React (Vitest + RTL) все 5 состояний интерфейса:
  1. `idle` (исходное ожидание);
  2. `loading` (индикация загрузки/спиннер);
  3. `success` (успешный рендеринг данных);
  4. `error` (обработка ошибок и кнопка повтора);
  5. `empty` (пустое состояние / заглушка).
* **Инвариант Zero Fake Tests:** Отсутствуют ли фиктивные проверки без утверждений (`expect(true).toBe(true)`). Проверяют ли тесты реальное поведение и устойчивы ли к микромутациям (инверсия условий, пропуск guard clause)?
* **Изоляция в tempfile:** Используют ли тесты ядра Rust временные директории `tempfile::tempdir()` или базу SQLite `:memory:` без засорения диска?
* **Фактический запуск тестов:** Прогнаны ли `npx vitest run` и `cargo test --all` с подтверждением 0 падений?

### Фокус 4. Синхронизация с проектной документацией (Single Transaction of Truth)
* **Сверка с NFR и архитектурой:** Отражены ли изменения в [`docs/Develop/Non Functional Requirement/`](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/README.md) и [`docs/Develop/Stack/stack.md`](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md)?
* **Сверка со спецификациями экранов:** Соответствует ли верстка описанию в [`docs/Screens/`](file:///k:/New%20project%20IDE/docs/Screens/README.md) (структура блоков, хоткеи, обработка ошибок, состояния)?
* **Сверка с паспортами фичей:** Соответствует ли логика спецификациям в [`docs/Features/`](file:///k:/New%20project%20IDE/docs/Features/README.md)? Добавлены ли новые фичи в реестр?
* **Сверка со схемой базы данных:** Если изменялись таблицы или запросы, отражены ли они в [`docs/Develop/Data Base/`](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md)?
* **Фиксация расхождений:** Какие есть несоответствия между кодом и документацией (устаревшие поля, недокументированные параметры, отсутствующие фичи)?

---

## 4. Протокол запуска субагента (invoke_subagent)

### 4.1. Шаблон промпта для малого объема кода (Single Review)

```typescript
invoke_subagent({
  TypeName: "reviewer",
  Role: "Senior Code Reviewer & QA Engineer",
  Prompt: `Проведи независимый аудит качества, надежности и архитектурного соответствия кода.

Контекст проекта: LocalGhost IDE (100% Offline-First AI-IDE, Road Map 3.0)
Рабочая директория: k:/New project IDE
Инструкция субагента: k:/New project IDE/Subagents/reviewer.md

Код / Пути к файлам для проверки:
[Вставить переданный пользователем код или список путей к файлам]

ОБЯЗАТЕЛЬНЫЕ ФОКУСЫ ПРОВЕРКИ:
1. БЕЗОПАСНОСТЬ (docs/Develop/Non Functional Requirement/security.md):
   - Проверь сессионный токен LOCAL_SECRET для llama-server (256 бит, Bearer заголовок, нет утечки на диск).
   - Проверь Air-Gapped Shield: строго 127.0.0.1, никаких внешних fetch(), отсутствие телеметрии, stdio для MCP.
   - Проверь Win32 JobObject: флаг JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, защита от процессов-зомби.
   - Проверь Path Traversal Guard: нормализация путей normalizeWin32Path, экранирование \\\\?\\.
   - Проверь отсутствие требования прав Администратора и секретов в коде.

2. ПРИНЦИП DRY И ПЕРЕИСПОЛЬЗОВАНИЕ (Rules/07-dry-code-reuse-rules.md):
   - Проверь SSOT для IPC: типизированный IPC_COMMANDS в channels.ts, централизованные DTO в src/types/ipc/.
   - Проверь централизацию калькуляторов: units/bytes.ts, units/currency.ts (cost_micros), units/metrics.ts.
   - Проанализируй: можно ли оптимизировать код по принципу DRY? Вынести повторяющийся код в отдельные компоненты и функции?
   - Проверь лимиты сложности (Правило 13): CC <= 12, длина функций <= 50 строк, вложенность <= 3.

3. ТЕСТОВОЕ ПОКРЫТИЕ (Rules/04, Rules/06, Zero Untested Code):
   - Проверь: для ВСЕХ ли компонентов, сторов, парсеров и состояний написаны тесты?
   - Проверь матрицу 5 состояний UI: idle, loading, success, error, empty.
   - Запусти автотесты: npx vitest run и cargo test --all.
   - Убедись в отсутствии фиктивных тестов (Zero Fake Tests).

4. СИНХРОНИЗАЦИЯ С ДОКУМЕНТАЦИЕЙ (doc-updater, Road Map 3.0):
   - Все ли текущее состояние кода отражено в документации (docs/Screens, docs/Features, docs/Develop/Data Base, NFR)?
   - Какие есть расхождения и несоответствия между кодом и документами?

Сформируй аргументированный вердикт (✅ REVIEW PASSED или ❌ REVIEW FAILED) со ссылками на строки файлов.`
});
```

### 4.2. Шаблон декомпозиции для большого объема кода (Multi-Slice Review)

При большом объеме кода родительский агент делит проверку на изолированные подзадачи и для каждой вызывает `invoke_subagent`:

```typescript
// Подзадача 1: Аудит системного ядра, DAL и безопасности
invoke_subagent({
  TypeName: "reviewer",
  Role: "Senior Code Reviewer & QA Engineer",
  Prompt: `[Срез 1: Rust Core, DAL SQLite, Tauri IPC & Security Audit]
Файлы для аудита: [Список Rust/DAL файлов]
Фокус: Безопасность по docs/Develop/Non Functional Requirement/security.md, Air-Gapped Shield 127.0.0.1, Win32 JobObject, транзакции SQLite, DRY для IPC DTO, cargo test --all.`
});

// Подзадача 2: Аудит клиентской логики, компонентов и DRY
invoke_subagent({
  TypeName: "reviewer",
  Role: "Senior Code Reviewer & QA Engineer",
  Prompt: `[Срез 2: Frontend Logic, Zustand Stores & UI Components]
Файлы для аудита: [Список React/TS файлов]
Фокус: Оптимизация по Rules/07-dry-code-reuse-rules.md, вынос дублирующегося кода в компоненты и функции, селекторы Zustand v5, лимиты сложности CC <= 12, токены OKLCH, доступность a11y.`
});

// Подзадача 3: Аудит автотестов и синхронизации с документацией
invoke_subagent({
  TypeName: "reviewer",
  Role: "Senior Code Reviewer & QA Engineer",
  Prompt: `[Срез 3: Test Coverage & Documentation Parity Audit]
Файлы для аудита: [Список тестовых файлов и затронутых документов]
Фокус: Проверка полноты тестов для всех компонентов и состояний (Zero Untested Code, 5 состояний UI), npx vitest run, cargo test, сверка кода со спецификациями docs/Screens, docs/Features, docs/Develop/Data Base и NFR.`
});
```

---

## 5. Стандартный формат вывода результатов в чат

Родительский агент выводит итоговый отчет в чат в следующем формате:

```markdown
# 🔍 Отчет независимого аудита кода: [Название компонента / фичи / среза]

**Статус аудита:** `✅ REVIEW PASSED` ИЛИ `❌ REVIEW FAILED`  
**Проверенные файлы:**  
- [`src/.../Component.tsx`](file:///k:/New%20project%20IDE/src/.../Component.tsx)  
- [`src-tauri/src/.../service.rs`](file:///k:/New%20project%20IDE/src-tauri/src/.../service.rs)  
- [`tests/.../component.test.tsx`](file:///k:/New%20project%20IDE/tests/.../component.test.tsx)  
**Режим проверки:** Одиночный аудит / Декомпозиция на N подзадач  

---

### 🛡️ 1. Аудит безопасности (NFR Security)
- **Air-Gapped Shield (127.0.0.1):** [✅ Нарушений нет / ❌ Найден внешний вызов в строке L42]
- **Сессионный токен LOCAL_SECRET:** [✅ Валидируется / ❌ Отсутствует Bearer заголовок]
- **Win32 JobObject:** [✅ Изоляция процессов активна / ❌ Процесс запущен без JobObject]
- **Path Traversal & Least Privilege:** [✅ Пути нормализованы, прав админа не требуется]

### ♻️ 2. Оптимизация и принцип DRY (Правило 07)
- **SSOT для IPC и DTO:** [✅ Каналы типизированы в channels.ts, DTO централизованы]
- **Централизация конвертеров:** [✅ Использован units/bytes.ts / ❌ Дублирование расчета MB]
- **Вынос в компоненты и функции:**
  - *Рекомендация 1:* [Вынести повторяющийся блок пагинации в `<PaginationControls />`]
  - *Рекомендация 2:* [Вынести логику дебаунса ввода в хук `useDebouncedSearch()`]
- **Лимиты сложности (Правило 13):** [✅ Все функции CC <= 12, длина <= 50 строк]

### 🧪 3. Полнота и качество тестов (Zero Untested Code)
- **Покрытие компонентов и состояний:**
  - `idle`: [✅ Протестировано]
  - `loading`: [✅ Протестировано]
  - `success`: [✅ Протестировано]
  - `error`: [✅ Протестировано / ❌ Отсутствует тест ветки сбоя IPC]
  - `empty`: [✅ Протестировано]
- **Результаты выполнения тестов:**
  - `vitest run`: [N tests passed, 0 failed]
  - `cargo test --all`: [M tests passed, 0 failed]
- **Качество ассертов:** [✅ Фиктивные тесты отсутствуют, мутационный аудит пройден]

### 📜 4. Синхронизация с документацией (Single Transaction of Truth)
- **Соответствие спецификациям экранов (`docs/Screens/`):** [✅ Полное соответствие / ⚠️ В SCR-02 не описан новый хоткей Ctrl+Shift+K]
- **Соответствие паспортам фичей (`docs/Features/`):** [✅ Изменения зафиксированы в FEAT-SCR02-007]
- **Соответствие схеме БД (`docs/Develop/Data Base/`):** [✅ Изменений схемы не требовалось]
- **Выявленные несоответствия:** [Список расхождений для актуализации через doc-updater]

---

### 📋 Итоговое заключение и рекомендации:
[Краткое резюме для разработчика: можно ли мерджить/принимать код или какие блокеры необходимо исправить субагенту coder]
```

---

## 6. Примеры вызова команды пользователем

```text
/reviewer src/components/Sidebar/ModelSelector.tsx
```

```text
/review Проверь код сервиса чекпоинтов в src-tauri/src/services/checkpoint.rs и тесты в tests/checkpoint_integration.rs
```

```text
/reviewer Проведи аудит всей фичи QuickOpen: src/components/QuickOpen/, src/core/store/quickOpenStore.ts, src-tauri/src/commands/search.rs
```

```text
/review
// Фрагмент кода
export function calculateBudget(vram: number) { ... }
```
