# SKILL: dead-code-detector
TRIGGER: >

## INSTRUCTIONS
# Навык: Детектор мертвого кода (Dead Code Detector)

> **Статус:** ✅ Обязательный инструментарий контроля качества (Road Map 3.0 / Gate C2–C3)
> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE
> **Раздел:** `Skills/` — Специализированные навыки разработки и QA
> **Смежные документы:**
> - 📜 [Rules/04-code-quality-typescript-rust-rules.md](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) — Стандарты чистоты кода
> - 📜 [Rules/07-dry-code-reuse-rules.md](file:///k:/New%20project%20IDE/Rules/07-dry-code-reuse-rules.md) — Принцип DRY и KISS
> - 📦 [Rules/12-packaged-release-invariants.md](file:///k:/New%20project%20IDE/Rules/12-packaged-release-invariants.md) — Инварианты размера дистрибутива
> - 🔍 [Subagents/reviewer.md](file:///k:/New%20project%20IDE/Subagents/reviewer.md) — Субагент-ревьюер

## 1. Назначение и ценность навыка

В процессе итеративной разработки локальными агентами часто накапливаются:
- забытые типы и интерфейсы, которые нигде не импортируются;
- временные вспомогательные функции, оставшиеся после рефакторинга;
- неиспользуемые npm-пакеты и cargo-крейты, увеличивающие время сборки и вес дистрибутива NSIS;
- отладочные инструкции (`console.log`, `dbg!`, `println!`).

Навык **`dead-code-detector`** гарантирует инвариант **Zero-Bloat**: ни один байт неиспользуемого кода или сторонней зависимости не попадает в релизную сборку LocalGhost IDE.

## 2. Инструменты и команды проверки

### 2.1. Фронтенд (TypeScript / React)
Анализ выполняется через инструмент **`knip`** и строгий компилятор `tsc`:

```bash
# 1. Поиск неиспользуемых файлов, экспортов и зависимостей в TypeScript
npx knip

# 2. Проверка неиспользуемых локальных переменных и параметров
npx tsc --noEmit
```

**Что ищет `knip`:**
- `Unused files`: файлы, на которые нет ни одного импорта от точки входа (`main.tsx`).
- `Unused dependencies`: пакеты в `package.json`, которые не импортируются в `src/`.
- `Unused exports`: экспортированные функции, хуки или типы, которые используются только внутри одного файла или не используются вовсе.
- `Unused exported types`: устаревшие интерфейсы.

### 2.2. Бэкенд (Rust 1.82+ / Tauri v2)
Анализ выполняется встроенными механизмами компилятора `rustc`, линтера `clippy` и `cargo-udeps`:

```bash
# 1. Проверка неиспользуемого кода в Rust (предупреждения расцениваются как ошибки)
cargo clippy --all-targets -- -D dead_code -D unused_variables -D unused_imports

# 2. Проверка неиспользуемых зависимостей в Cargo.toml
cargo check --all-targets
```

## 3. Чеклист очистки кода перед сдачей Ревьюеру

Субагент «Кодер» перед передачей на ревью, а субагент «Ревьюер» во время проверки контролируют:
- [ ] Отсутствуют неиспользуемые импорты (`unused imports`).
- [ ] Отсутствуют временные файлы с суффиксами `.old`, `.bak`, `copy.ts`.
- [ ] Удалены все отладочные вызовы `console.log()` и `dbg!()`.

[TRUNCATED_FOR_QWEN_BUDGET: Read references/ on demand via read_file.]
