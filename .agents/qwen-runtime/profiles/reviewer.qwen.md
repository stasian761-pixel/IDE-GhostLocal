# SKILL: reviewer
TRIGGER: >-

## INSTRUCTIONS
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
    

[TRUNCATED_FOR_QWEN_BUDGET: Read references/ on demand via read_file.]
