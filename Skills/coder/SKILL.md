---
name: coder
description: >-
  Вызывает специализированного субагента-кодера (Senior Desktop & Systems Coder) для решения
  задач разработки, написания чистого кода на TypeScript 5.x (React 19, Zustand v5, Monaco Editor, xterm.js)
  и Rust 1.82+ (Tauri v2 IPC, rusqlite, sqlite-vec, Win32 JobObject) по стандартам Road Map 3.0
  и написания 100% тестов (Vitest, Cargo test). Вызывается командами /coder или /code.
---

# Команда вызова субагента: Coder (`/coder`, `/code`)

> **Назначение команды:** Запуск автономного процесса разработки с делегированием задачи субагенту «Кодер» (`coder`).  
> **Алиасы вызова:** `/coder [задача]`, `/code [задача]`  
> **Инструкция субагента:** [`k:\New project IDE\Subagents\coder.md`](file:///k:/New%20project%20IDE/Subagents/coder.md)  
> **Парный субагент (Ревьюер):** [`k:\New project IDE\Subagents\reviewer.md`](file:///k:/New%20project%20IDE/Subagents/reviewer.md)  
> **Обязательный регламент конвейера:** [`k:\New project IDE\Rules\08-subagent-pipeline-rules.md`](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md) (принцип «Ни строчки кода без тестов» — Zero Untested Code)

---

## 1. Порядок выполнения команды родительским агентом

При получении команды `/coder` или `/code` родительский агент выполняет следующие действия:

1. **Анализ контекста задачи:**
   - Извлечь постановку задачи из сообщения пользователя.
   - Определить целевые модули в рамках архитектуры **LocalGhost IDE** (71 фича на 13 экранах):
     - Фронтенд: React 19 + TypeScript 5.x + Zustand v5 + Tailwind CSS v4 + Monaco Editor Core + xterm.js.
     - Бэкенд/Ядро: Tauri v2 + Rust 1.82+ + SQLite WAL (36 таблиц) + sqlite-vec + llama-server (Win32 JobObject).

2. **Запуск субагента:**
   - Вызвать инструмент `invoke_subagent` со следующими параметрами:
     ```typescript
     invoke_subagent({
       TypeName: "coder",
       Role: "Senior Desktop & Systems Coder",
       Prompt: `Контекст проекта: LocalGhost IDE (100% Offline-First AI-IDE, Road Map 3.0)
Задача: [Описание задачи от пользователя]
Требования:
- Обязательно соблюдай инструкцию субагента: k:/New project IDE/Subagents/coder.md
- Соблюдай правила Air-Gapped Shield: строго 127.0.0.1, никаких внешних fetch()
- Соблюдай аппаратный бюджет: RX 580 (VRAM <= 7500 МБ), Xeon E5-2630 v4 AVX2 (без AVX-512)
- Соблюдай UI-контракт: палитра OKLCH, запрет #000000, Monaco localghost-dark
- ОБЯЗАТЕЛЬНОЕ ТЕСТИРОВАНИЕ (Zero Untested Code):
  1. Написать модульные тесты Vitest (*.test.ts) для сторов Zustand, парсеров и калькуляторов
  2. Написать интеграционные тесты Rust (cargo test) с крейтом tempfile для IPC и DAL
  3. Прогнать проверки: npx tsc --noEmit, npx @biomejs/biome check ./src, npx vitest run, cargo clippy -- -D warnings, cargo test --all
  4. Запрещено завершать задачу без написанных тестов и подтверждения 0 падений
- Подготовь структурированную сводку и дифф для субагента «Ревьюер»`
     });
     ```

3. **Ожидание, проверка тестов и передача результата:**
   - Дождаться завершения работы субагента.
   - Проверить отчет о прогоне тестов (`vitest`, `cargo test`) и статическом анализе (`biome`, `clippy`).
   - При успешном завершении передать задачу на ревью субагенту «Ревьюер» (`reviewer`).

---

## 2. Примеры использования команды

```text
/coder Реализовать компонент Quick Open (Ctrl+P) с нечетким поиском Nucleo и виртуализацией TanStack Virtual
```

```text
/code Написать DAL-сервис создания чекпоинтов на Rust с атомарной подменой MoveFileExW и тестами в tempfile
```

```text
/coder Провести рефакторинг Zustand-стора hardwareStore с типизированными IPC-командами и тестами Vitest
```
