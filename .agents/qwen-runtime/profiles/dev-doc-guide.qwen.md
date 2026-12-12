# SKILL: dev-doc-guide
TRIGGER: >-

## INSTRUCTIONS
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

## 2. Пошаговый протокол ориентации на документацию

### Шаг 1: Обязательный аудит нефункциональных требований (NFR)

[TRUNCATED_FOR_QWEN_BUDGET: Read references/ on demand via read_file.]
