# Регламент 08: Конвейер субагентов «Кодер → Ревьюер» и инвариант Zero Untested Code

> **Статус:** ✅ Обязательный нормативный стандарт (Road Map 3.0 / Gate C1–C2 / Киллер-фича №5)  
> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Раздел:** `Rules/` — Нормативные регламенты проекта  
> **Назначение:** Обязательный протокол автономной разработки через конвейер взаимодействующих субагентов «Кодер → Ревьюер», формат передачи контекста, стандарты двухпанельного диффа Monaco DiffEditor и гарантия принципа «Ни строчки кода без тестов» (*Zero Untested Code*).  
> **Смежные документы:**  
> - 📜 [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) — Продуктовая концепция (Киллер-фича №5: Multi-Agent Pipeline & Zero Untested Code)  
> - 🛠️ [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Инфраструктура тестирования (секция 3.4)  
> - 📦 [FEAT-SCR02-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/README.md) — Subagent Pair Pipeline  
> - 📦 [FEAT-SCR02-007](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-007-split-diff-viewer/README.md) — Split Diff Viewer  
> - 📜 [04-code-quality-typescript-rust-rules.md](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) — Стандарты качества TS и Rust  
> - 📜 [06-typescript-tauri-desktop-rules.md](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md) — Стандарты разработки TypeScript + Tauri  

---

## 1. Фундаментальный принцип

В **LocalGhost IDE** разработка любого функционала, рефакторинг, добавление IPC-команд Rust или создание UI-компонентов подчиняются закону:  
**Ни один коммит не принимается без автоматических тестов и независимого ревью субагентом-контролером.**

```mermaid
flowchart LR
    O["🎯 Оркестратор\n(Постановка задачи)"] -->|"ТЗ + Контекст NFR"| C["💻 Кодер\n(Реализация + Тесты)"]
    C -->|"Код + Vitest/Cargo + Diff"| R["🔍 Ревьюер\n(Независимый аудит и QA)"]
    R -->|"❌ REVIEW FAILED\n(Список замечаний BLOCKER)"| C
    R -->|"✅ REVIEW PASSED\n(Снимок Checkpoint)"| U["👤 Пользователь\n(Monaco Split Diff)"]
```

---

## 2. Роли и зоны ответственности

### 2.1. Субагент «Кодер» (Senior Desktop & Systems Developer)
- **Рабочая инструкция:** [`Subagents/coder.md`](file:///k:/New%20project%20IDE/Subagents/coder.md)
- **Зона ответственности:** Написание чистого кода на TypeScript 5.x (React 19, Zustand v5, Tailwind CSS v4) и Rust 1.82+ (Tauri v2 IPC, rusqlite, sqlite-vec, JobObject).
- **Обязанности перед передачей на ревью:**
  - Реализовать функционал строго в границах утвержденного ТЗ.
  - **Обязательно написать автотесты** на всю новую бизнес-логику, парсеры, калькуляторы и Zustand-сторы (`*.test.ts`) и интеграционные тесты Rust (`tests/*.rs`).
  - Запустить локальный QA-пайплайн:
    ```bash
    npx @biomejs/biome check --write ./src
    npx tsc --noEmit
    npx vitest run
    cargo fmt --all --check
    cargo clippy --all-targets -- -D warnings
    cargo test --all
    ```
  - Убедиться, что все тесты зеленые (0 падений) и линтеры возвращают код `0`.
  - Подготовить структурированный отчет: список измененных файлов, описание реализации и протокол прогона тестов.
- **Обязанности при получении `❌ REVIEW FAILED`:**
  - Немедленно устранить все выявленные баги, неоптимальности и проблемы с тестами.
  - Перезапустить локальный QA-пайплайн и вернуть отчет Ревьюеру (максимум 3 итерации).

### 2.2. Субагент «Ревьюер» (Senior Code Reviewer & QA Engineer)
- **Рабочая инструкция:** [`Subagents/reviewer.md`](file:///k:/New%20project%20IDE/Subagents/reviewer.md)
- **Зона ответственности:** Независимый статический и динамический анализ кода, проверка соблюдения инвариантов Road Map 3.0, NFR, безопасности и контроль качества тестов.
- **Обязанности проверки:**
  - **Поиск багов и скрытых дефектов:** Необработанные ошибки/промисы, утечки памяти (отсутствие `unlisten()` и `dispose()`), race conditions, Path Traversal.
  - **Анализ оптимизации:** Лишние ререндеры React (отсутствие селекторов Zustand), отсутствие виртуализации списков > 100 элементов `@tanstack/react-virtual`, блокировка Tokio async runtime в Rust синхронными тяжелыми задачами.
  - **Проверка и запуск тестов (Zero Untested Code):** Запуск `vitest run` и `cargo test --all`. Отклонение кода при отсутствии тестов, падении тестов или фиктивных тестах-пустышках без валидных проверок. Покрытие 5 состояний матрицы UI (`idle/loading/success/error/empty`).
  - **Проверка Air-Gapped Shield ([01-air-gapped-shield-rules.md](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md)):** Полное отсутствие внешних сетевых вызовов (`fetch()`, WebSocket наружу) и телеметрии. Сокет strictly `127.0.0.1`.
  - **Проверка аппаратных бюджетов ([02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md)):** Запрет AVX-512, лимит VRAM RX 580 $\le 7500$ МБ, привязка к Win32 `JobObject`.
  - **Проверка стандартов типов ([04](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) / [06](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md)):** Отсутствие `any` в TS, отсутствие `.unwrap()` / `.expect()` в prod Rust коде, атомарность через `MoveFileExW`.
  - **Проверка дизайна ([05-ui-design-ergonomics-rules.md](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md)):** Отсутствие чистого `#000000`, палитра OKLCH.
- **Вынесение вердикта:**
  - При наличии замечаний: структурированный вердикт `❌ REVIEW FAILED` с разбивкой (баги, оптимизация, тесты, регламенты), файлами, строками и рекомендациями.
  - При полном соответствии: вердикт `✅ REVIEW PASSED` с протоколом верификации.

---

## 3. Стандарты тестирования (Zero Untested Code)

### 3.1. Фронтенд (Vitest + React Testing Library)
- **100% покрытие** для:
  - Всех селекторов и экшенов Zustand-сторов;
  - Парсеров GGUF-метаданных, утилит расчета токенов и микродолларов (`cost_micros`);
  - Валидаторов Zod и хелперов путей Windows.
- **Изоляция:** Каждый тестовый файл сбрасывает моки через `beforeEach(() => { vi.clearAllMocks(); })`.
- **Компонентные тесты:** Проверка минимум 5 состояний UI (`idle`, `loading`, `success`, `error`, `empty`).

### 3.2. Ядро Rust (`cargo test`)
- Тестирование изоляции через крейт `tempfile` (никаких записей в реальные директории пользователя в тестах).
- 100% покрытие для:
  - Атомарного отката файлов (`MoveFileExW` / `replace_file`);
  - Сканера секретов Git Remote Gateway;
  - Хэширования SHA-256 для Model Hub;
  - PRAGMA-настроек и DAL-запросов SQLite.

---

## 4. Регламент визуального диффа (Monaco Split Diff)

1. Перед фиксацией изменений создается защитный снимок чекпоинта (`FEAT-SCR04-005`).
2. В интерфейсе [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) открывается двухпанельный `DiffEditor` (`renderSideBySide: true`):
   - **Слева (Original):** Исходное состояние файла до генерации агентом.
   - **Справа (Modified):** Изменения, предложенные Кодером и одобренные Ревьюером.
3. Пользователю предоставляются кнопки пофайловой или пакетной приемки:
   - `[ ✅ Принять правки ]` — запись изменений на диск с сохранением в чекпоинт.
   - `[ ❌ Отклонить ]` — мгновенный откат без модификации рабочей копии.

---

## 5. Запрещенные практики (Anti-Patterns)

1. **Запрет фиктивных тестов:** Тесты без реальных утверждений (`expect(true).toBe(true)`) или с пустыми проверками приравниваются к отсутствию тестов.
2. **Запрет мокирования локального ядра вместо интеграционных тестов:** Мокировать разрешено только Tauri IPC на уровне UI-компонентов. В ядре Rust тесты обязаны проверять реальную базу SQLite в памяти (`:memory:`) или временном каталоге `tempfile`.
3. **Запрет самоодобрения:** Кодер не может выносить вердикт `✅ REVIEW PASSED` самому себе.
4. **Запрет молчаливого пропуска ошибок:** Любой сбой в тестах или линтерах блокирует переход к следующей задаче.

---

## 6. Контрольный чеклист приемки конвейера (Stop the Line)

- [ ] Написаны модульные тесты Vitest на всю новую TypeScript-логику.
- [ ] Написаны интеграционные тесты Rust `cargo test` на все новые IPC-команды.
- [ ] `npx @biomejs/biome check ./src` — 0 ошибок.
- [ ] `npx tsc --noEmit` — 0 ошибок типов, 0 `any`.
- [ ] `cargo clippy --all-targets -- -D warnings` — 0 предупреждений.
- [ ] `npx vitest run` — 100% тестов зеленые.
- [ ] `cargo test --all` — 100% тестов зеленые.
- [ ] Получен вердикт `✅ REVIEW PASSED` от субагента «Ревьюер».
