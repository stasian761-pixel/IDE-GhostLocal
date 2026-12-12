# SKILL: test-writer
TRIGGER: >-

## INSTRUCTIONS
# Мастер-скилл: Непрерывное тестирование и обеспечение надежности («Test Writer»)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE
> **Статус регламента:** Обязательный инженерный стандарт контроля качества (Road Map 3.0 / Киллер-фича №5)
> **Команды быстрого вызова:** `/test-writer`, `/write-tests`, `/run-tests`, `/test-guide`
> **Смежные регламенты:** [`Rules/08-subagent-pipeline-rules.md`](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md), [`Rules/04-code-quality-typescript-rust-rules.md`](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md), [`Rules/06-typescript-tauri-desktop-rules.md`](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md)

## 1. Инженерная философия: «Ни строчки кода без тестов» (Zero Untested Code)

В **LocalGhost IDE** AI-агент взаимодействует с критическими системными ресурсами: GPU VRAM (AMD RX 580), файловой системой (атомарный откат файлов), базой данных (36 таблиц SQLite WAL) и локальным инференсом (`llama-server.exe`).
- **Ошибка в расчете VRAM** ведет к аппаратному крашу драйвера GPU (VRAM OOM).
- **Ошибка в атомарном откате** ведет к повреждению пользовательских файлов на диске.
- **Ошибка в сокет-гарде Shield** ведет к несанкционированной сетевой утечке кода.

### Главный закон скилла:
> **Любое изменение кода ОБЯЗАНО сопровождаться автоматическими тестами.**
> AI-агент не имеет права рапортовать об успешном внедрении фичи или завершении рефакторинга, пока для нового/измененного функционала не написаны тесты и не подтверждено их 100% успешное прохождение.

## 2. Матрица тестовых суитов LocalGhost IDE

| Слой системы | Инструмент | Зона ответственности | Команда запуска |
| :--- | :--- | :--- | :--- |
| **Бизнес-логика TS** | **Vitest ^3.0.0** | Сторы Zustand v5, парсеры GGUF, расчет микродолларов `cost_micros`, расчет VRAM | `npx vitest run` |
| **UI-компоненты** | **RTL ^16 + JSDOM ^25** | Матрица состояний UI (`idle`, `loading`, `error`, `empty`, `success`), виртуализация | `npx vitest run --reporter=verbose` |
| **Ядро Rust / IPC** | **cargo test** | Win32 JobObject, SQLite WAL DAL, атомарная замена `MoveFileExW`, SHA-256 | `cargo test --all` |
| **Статический аудит** | **Biome + Clippy** | Запрет `any`, запрет `.unwrap()` вне тестов, форматирование | `npx @biomejs/biome check ./src` && `cargo clippy -- -D warnings` |

## 3. Регламент модульного тестирования: Vitest

1. **Изоляция и сброс моков:**
   Каждый тестовый файл содержит обязательный сброс моков:
   ```typescript
   beforeEach(() => {
     vi.clearAllMocks();
   });
   ```
2. **Мокирование Tauri IPC:**
   ```typescript
   import { vi, describe, it, expect, beforeEach } from 'vitest';
   import { invoke } from '@tauri-apps/api/core';

   vi.mock('@tauri-apps/api/core', () => ({
     invoke: vi.fn(),
   }));
   ```
3. **100% покрытие для:**

[TRUNCATED_FOR_QWEN_BUDGET: Read references/ on demand via read_file.]
