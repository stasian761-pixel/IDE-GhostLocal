# Реестр субагентов разработки (LocalGhost IDE)

> **Статус:** ✅ Утвержденный нормативный реестр субагентов (Road Map 3.0 / Киллер-фича №5)  
> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Раздел:** `Subagents/`

---

## Доступные субагенты

| № | Субагент | Файл инструкции | Роль | Вызов | Назначение в конвейере |
| :-: | :--- | :--- | :--- | :--- | :--- |
| **1** | 💻 **`coder`** | [`coder.md`](file:///k:/New%20project%20IDE/Subagents/coder.md) | Senior Desktop & Systems Coder | `/coder`, `/code`, `invoke_subagent("coder")` | Реализация функционала, написание чистого TypeScript 5.x / Rust 1.82+ кода, создание 100% автотестов (Vitest / Cargo), локальный QA-пайплайн и устранение замечаний Ревьюера. |
| **2** | 🔍 **`reviewer`** | [`reviewer.md`](file:///k:/New%20project%20IDE/Subagents/reviewer.md) | Senior Code Reviewer & QA Engineer | `/reviewer`, `/review`, `invoke_subagent("reviewer")` | Независимый аудит качества кода, выявление скрытых багов и утечек, анализ производительности и оптимизации, запуск автотестов, контроль регламентов 01–14 и вынесение вердикта `REVIEW PASSED` / `REVIEW FAILED`. |

---

### 1. 💻 **Кодер ядра (Senior Desktop & Systems Coder)**
- **Файл инструкции:** [`coder.md`](file:///k:/New%20project%20IDE/Subagents/coder.md)
- **Команды вызова:** `/coder`, `/code`, программно `invoke_subagent("coder")`
- **Роль:** Разработка функционала, написание чистого TypeScript 5.x кода (React 19, Zustand v5, Monaco Editor, xterm.js, Tailwind OKLCH), разработка системного ядра Rust 1.82+ (Tauri v2 IPC, rusqlite, sqlite-vec, Tokio/Rayon, Win32 JobObject) и написание 100% тестов.
- **Парный субагент:** Передает результаты на ревью субагенту [`reviewer`](file:///k:/New%20project%20IDE/Subagents/reviewer.md) и обрабатывает замечания в цикле Feedback Loop.
- **Используемые навыки и регламенты:**
  - Полный свод правил: [Rules/01..14](file:///k:/New%20project%20IDE/Rules/README.md)
  - Каталог навыков: [Skills/](file:///k:/New%20project%20IDE/Skills/README.md) (`dev-doc-guide`, `context7`, `code-quality`, `test-writer`, `mutation-testing`, `perf-profiler`, `dead-code-detector`, `database-transaction`, `win32-sidecar-supervisor`, `tree-sitter-rag`, `git2-engine`, `dap-debugger`, `monaco-xterm-expert`, `tauri-audit`, `tauri-packager`, `doc-updater`, `orchestrator`).

### 2. 🔍 **Ревьюер кода (Senior Code Reviewer & QA Engineer)**
- **Файл инструкции:** [`reviewer.md`](file:///k:/New%20project%20IDE/Subagents/reviewer.md)
- **Команды вызова:** `/reviewer`, `/review`, программно `invoke_subagent("reviewer")`
- **Роль:** Независимый статический и динамический анализ кода, поиск потенциальных багов и дефектов, проверка оптимизации производительности (селекторы Zustand, виртуализация, разгрузка Tokio рантайма, утилизация `dispose()`), запуск тестов (Vitest / RTL / Cargo), аудит Air-Gapped Shield и контроль принципа Zero Untested Code.
- **Запускается строго после:** Субагента «Кодер» (`coder`) как обязательный этап конвейера ([Rules/08-subagent-pipeline-rules.md](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md)).
- **Используемые навыки и регламенты:**
  - Полный свод правил: [Rules/01..14](file:///k:/New%20project%20IDE/Rules/README.md)
  - Каталог навыков: [Skills/](file:///k:/New%20project%20IDE/Skills/README.md) (`code-quality`, `test-writer`, `mutation-testing`, `perf-profiler`, `dead-code-detector`, `tauri-audit`, `air-gapped-shield`, `hardware-budget-sidecar`, `database-transaction`, `monaco-xterm-expert`, `git2-engine`, `context7`, `doc-updater`).

---

## Конвейер субагентов (Road Map 3.0)

```mermaid
flowchart LR
    O["🎯 Оркестратор\n(Постановка задачи)"] -->|"ТЗ + Контекст NFR"| C["💻 Кодер\n(Subagents/coder.md)"]
    C -->|"Сводка + Тесты + Diff"| R["🔍 Ревьюер\n(Subagents/reviewer.md)"]
    R -->|"❌ REVIEW FAILED\n(Список замечаний BLOCKER)"| C
    R -->|"✅ REVIEW PASSED\n(Снимок Checkpoint)"| U["👤 Пользователь\n(Monaco Split Diff)"]
```

---

## Вызов субагентов и оркестрация

1. **Сквозная оркестрация (рекомендуется):**
   - Навык управления конвейером: [`Skills/orchestrator/SKILL.md`](file:///k:/New%20project%20IDE/Skills/orchestrator/SKILL.md)
   - Команды: `/orchestrator <задача / список / файл>`, `/implement`, `/orchestrate`
   - Автоматически декомпозирует задачу, запускает цикл «Кодер ⇄ Ревьюер», обрабатывает замечания до зеленых тестов и продвигается по списку.
2. **Точечный вызов в чате:**
   - Для запуска разработки: `/coder <описание задачи>` (навык [`Skills/coder/SKILL.md`](file:///k:/New%20project%20IDE/Skills/coder/SKILL.md))
   - Для запуска ревью: `/reviewer <код или пути>` или `/review` (навык [`Skills/reviewer/SKILL.md`](file:///k:/New%20project%20IDE/Skills/reviewer/SKILL.md) с авто-декомпозицией и 4 фокусами аудита)
3. **Программный вызов в агенте / оркестраторе:**
   - Кодер: `invoke_subagent({ TypeName: "coder", Role: "Senior Desktop & Systems Coder", Prompt: "..." })`
   - Ревьюер: `invoke_subagent({ TypeName: "reviewer", Role: "Senior Code Reviewer & QA Engineer", Prompt: "..." })`
