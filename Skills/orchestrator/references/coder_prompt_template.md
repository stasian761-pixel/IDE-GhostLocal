# Шаблон постановки задачи для Субагента «Кодер» (coder)

Этот шаблон используется оркестратором при запуске субагента [`Subagents/coder.md`](file:///k:/New%20project%20IDE/Subagents/coder.md).

---

```markdown
### Постановка задачи для Кодера ядра (LocalGhost Coder)

Задача: {{TASK_TITLE}}
Порядковый номер: {{CURRENT_INDEX}} из {{TOTAL_TASKS}}
Рабочая директория: k:/New project IDE

1. ТЗ и требования реализации:
{{TASK_DESCRIPTION}}

2. Архитектурный контекст и NFR:
- Фронтенд: React 19 + TypeScript 5.x + Zustand v5 (со селекторами) + Tailwind CSS v4 OKLCH
- Системное ядро: Tauri v2 + Rust 1.82+ + SQLite WAL (36 таблиц) + rusqlite + sqlite-vec
- Сетевая изоляция (Регламент 01): 100% Offline-First, внутренний сокет strictly 127.0.0.1, никаких fetch наружу
- Аппаратный бюджет (Регламент 02): AMD RX 580 (VRAM <= 7500 МБ), Xeon E5-2630 v4 (AVX2, строго без AVX-512)
- Качество кода (Регламенты 04, 06, 09, 13, 14): Запрет `any`, запрет `.unwrap()` в Rust, CC <= 12, A11y Tab-фокус

3. Обязательное требование к автотестам (Zero Untested Code):
- Написать 100% автотесты: Vitest (*.test.ts) для TS-логики/сторов или cargo test в tempfile для ядра Rust
- Запустить локальный QA-пайплайн:
  * npx @biomejs/biome check --write ./src
  * npx tsc --noEmit
  * npx vitest run
  * cargo fmt --all --check
  * cargo clippy --all-targets -- -D warnings
  * cargo test --all
- Все тесты обязаны завершиться со статусом PASSED (0 падений).

4. Ожидаемый результат:
- Список созданных/измененных файлов
- Краткое описание архитектурного решения
- Лог успешного прогона тестов (зеленые тесты)
- Diff изменений для передачи Ревьюеру
```
