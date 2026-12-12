# SKILL: orchestrator
TRIGGER: >

## INSTRUCTIONS
# Оркестратор разработки — LocalGhost IDE

> **Роль:** Главный диспетчер и координатор конвейера разработки (Development Pipeline Orchestrator)
> **Исполнители:** Субагенты [`Subagents/coder.md`](file:///k:/New%20project%20IDE/Subagents/coder.md) и [`Subagents/reviewer.md`](file:///k:/New%20project%20IDE/Subagents/reviewer.md)
> **Стандарты:** [Road Map 3.0](file:///k:/New%20project%20IDE/Rules/README.md), [Регламент 08 (Конвейер субагентов)](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md), инвариант **Zero Untested Code**
> **Команды вызова:** `/orchestrator`, `/orchestrate`, `/implement`, `/develop`

## 1. Архитектура и миссия оркестратора

Навык **`orchestrator`** управляет полным жизненным циклом разработки и внедрения любого функционала в LocalGhost IDE: от приёма сырой задачи до финальной сдачи пользователю.

Главная цель оркестратора — **гарантировать 100% надежность, чистоту архитектуры и отсутствие регрессий** путем разделения труда между двумя специализированными субагентами:
1. **Кодер ядра (`coder`):** Реализует код, верстку, системную логику и пишет исчерпывающие автотесты.
2. **Ревьюер кода (`reviewer`):** Проводит независимый аудит изменений, проверяет код, тексты, оптимизацию, запускает тесты и контролирует проектные правила 01–14.

### Схема сквозного конвейера

```mermaid
flowchart TD
    IN["📥 Входящая задача / список задач / файл задач"] --> DECOMP{"Анализ входящих\nданных"}
    
    DECOMP -->|"Большая задача"| SPLIT["🔪 Декомпозиция на атомарные подзадачи"]
    DECOMP -->|"Готовый список задач"| QUEUE["📋 Формирование очереди (Task Queue)"]
    DECOMP -->|"Файл задач (.md / .txt)"| PARSE["📄 Чтение и выбор невыполненных задач"]
    DECOMP -->|"Одиночная атомарная задача"| SINGLE["📌 Очередь из 1 задачи"]
    
    SPLIT --> QUEUE
    PARSE --> QUEUE
    SINGLE --> QUEUE

    QUEUE --> NEXT{"Есть невыполненная\nзадача в очереди?"}
    
    subgraph LOOP ["🔄 Итеративный цикл субагентов для задачи [N]"]
        CODER["💻 1. Субагент «Кодер»\nРеализация кода + автотесты\n(Vitest / RTL / Cargo test)"]
        CODER -->|"Diff + Сводка + Тесты"| REV["🔍 2. Субагент «Ревьюер»\nНезависимый аудит:\nКод + Тексты + Тесты + NFR"]
        REV --> VERDICT{"Вердикт\nРевьюера"}
        VERDICT -->|"❌ REVIEW FAILED\n(Найдены баги/замечания)"| FIX["🛠️ Кодер исправляет проблемы\nи перезапускает QA-пайплайн"]
        FIX --> REV
    end

    NEXT -->|"ДА"| CODER
    VERDICT -->|"✅ REVIEW PASSED\n(0 ошибок, тесты зеленые)"| CHECKPOINT["💾 Создание Checkpoint\n☑️ Отметка задачи выполненной"]
    CHECKPOINT --> NEXT
    
    NEXT -->|"НЕТ (все задачи решены)"| FINAL{"Итоговая валидация\nкачества (Gate C2)"}
    FINAL -->|"100% тестов зеленые"| ACCEPT["🎉 Успешный финал:\nMonaco Split Diff для пользователя"]
```

## 2. Фаза 1: Приём входящих данных и декомпозиция задач


[TRUNCATED_FOR_QWEN_BUDGET: Read references/ on demand via read_file.]
