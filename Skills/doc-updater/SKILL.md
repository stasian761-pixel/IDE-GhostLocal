---
name: doc-updater
description: >-
  Используется при внесении любых изменений, обновлений или нововведений в код, архитектуру ядра,
  IPC-контракты, дизайн, базу данных SQLite (36 таблиц), экраны (13 экранов SCR-01..SCR-13)
  или фичи (71 фича FEAT-SCR01-001..FEAT-SCR13-026) проекта LocalGhost IDE.
  Обязателен для контроля инвариантов Road Map 3.0, принципа «Единая транзакция истины»
  (код, тесты, документация и Evidence Ledger обновляются одновременно) и предотвращения рассинхронизации.
  Вызывается командами /doc-updater, /docs-sync.
---

# Мастер-скилл: Поддержание документации в актуальном состоянии («Doc Updater»)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Статус регламента:** Действующий инженерный стандарт (Road Map 3.0)  
> **Команды вызова:** `/doc-updater`, `/docs-sync`  
> **Смежные разделы:** [`docs/Features/`](file:///k:/New%20project%20IDE/docs/Features/README.md), [`docs/Screens/`](file:///k:/New%20project%20IDE/docs/Screens/README.md), [`docs/Develop/Data Base/`](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md), [`docs/Develop/Stack/`](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md)

---

## 1. Фундаментальный принцип: Единая транзакция истины (Road Map 3.0)

В **LocalGhost IDE** запрещено изменять код без синхронного обновления документации.  
**«Карта проекта не может лгать»**: код, тесты, схема БД, спецификации экранов и матрица фич обновляются в рамках одной атомарной транзакции задачи.

### Контролируемые области:
1. **Реестр фич ([docs/Features/](file:///k:/New%20project%20IDE/docs/Features/README.md)):**
   - 71 фича ([FEAT-SCR01-001](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-001-recent-projects/README.md) .. [FEAT-SCR13-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-026-project-deployment-orchestrator-finalizer/README.md)).
   - При изменении логики обновляется статус, критерии приемки AC и детальные файлы `detail-*.md`.
2. **Спецификации экранов ([docs/Screens/](file:///k:/New%20project%20IDE/docs/Screens/README.md)):**
   - 13 экранов интерфейса (SCR-01 .. SCR-13).
   - Обязательное поддержание двусторонних ссылок: экран $\leftrightarrow$ фичи.
3. **Схема базы данных ([docs/Develop/Data Base/](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md)):**
   - 36 таблиц (17 в глобальной `app_state.db` и 19 в проектной `project.db`).
   - Синхронизация DDL, триггеров `updated_at`, индексов и типов полей.
4. **Технический стек ([docs/Develop/Stack/stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md)):**
   - Версии библиотек, бюджеты памяти и NFR.

---

## 2. Пошаговый пайплайн синхронизации

```mermaid
flowchart TD
    STEP1["Шаг 1: Анализ изменений в коде\n(Какие TypeScript/Rust файлы затронуты?)"] --> STEP2["Шаг 2: Определение затронутых фич и экранов\n(Сопоставление с матрицей Traceability)"]
    STEP2 --> STEP3["Шаг 3: Синхронизация паспортов фич\n(docs/Features/FEAT-SCR*/README.md)"]
    STEP3 --> STEP4["Шаг 4: Проверка обратных ссылок в экранах\n(docs/Screens/SCR-*.md)"]
    STEP4 --> STEP5["Шаг 5: Проверка схемы БД и DDL\n(docs/Develop/Data Base/)"]
    STEP5 --> STEP6["Шаг 6: Фиксация в Evidence Ledger\n(Road Map 3.0 отчет)"]
```

---

## 3. Чеклист актуализации документации

- [ ] Паспорт фичи в `docs/Features/` отражает реальный код и поведение.
- [ ] Экран в `docs/Screens/` содержит актуальную обратную ссылку на фичу.
- [ ] При изменении структуры данных обновлены DDL и связи в `docs/Develop/Data Base/`.
- [ ] В документации нет следов других проектов (нет Expo, Maestro, Next.js, Prisma).
- [ ] Все пути к файлам оформлены как рабочие markdown-ссылки `[текст](file:///...)`.
