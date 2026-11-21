# Реестр команд запуска: LocalGhost IDE

> **Статус:** ✅ Утвержденный реестр команд (Road Map 3.0)  
> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Раздел:** `Command/`  
> **Главное руководство:** 📖 [COMMAND_GUIDE.md](file:///k:/New%20project%20IDE/Command/COMMAND_GUIDE.md) — Подробная инструкция применения команд по этапам жизненного цикла  

---

## Быстрый доступ к командам

| Команда | Файл спецификации команды | Активируемый навык | Нормативное правило | Назначение |
| :--- | :--- | :--- | :--- | :--- |
| **`/shield`** (`/air-gapped`) | [shield-command.md](file:///k:/New%20project%20IDE/Command/shield-command.md) | [air-gapped-shield-skill.md](file:///k:/New%20project%20IDE/Skills/air-gapped-shield-skill.md) | [01-air-gapped-shield-rules.md](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md) | Аудит сокетов, изоляция `127.0.0.1`, контроль шлюзов Model Hub и Git Remote, запрет телеметрии |
| **`/hardware`** (`/hw-budget`) | [hardware-command.md](file:///k:/New%20project%20IDE/Command/hardware-command.md) | [hardware-budget-sidecar-skill.md](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar-skill.md) | [02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md) | Расчет VRAM-бюджета (<= 7500 МБ), запуск llama-server Vulkan, запрет AVX-512, Win32 JobObject |
| **`/db`** (`/database`) | [db-command.md](file:///k:/New%20project%20IDE/Command/db-command.md) | [database-transaction-skill.md](file:///k:/New%20project%20IDE/Skills/database-transaction-skill.md) | [03-database-transaction-rules.md](file:///k:/New%20project%20IDE/Rules/03-database-transaction-rules.md) | Схемы SQLite (36 таблиц), WAL PRAGMA, Soft Delete, микродоллары `cost_micros`, sqlite-vec |
| **`/quality`** (`/lint-test`) | [quality-command.md](file:///k:/New%20project%20IDE/Command/quality-command.md) | [code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md) | [04-code-quality-typescript-rust-rules.md](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) | QA-пайплайн: Biome линтинг, Vitest тесты, Cargo Clippy, cargo test, запрет `any` и `.unwrap()` |
| **`/ui`** (`/design`) | [ui-command.md](file:///k:/New%20project%20IDE/Command/ui-command.md) | [ui-design-ergonomics-skill.md](file:///k:/New%20project%20IDE/Skills/ui-design-ergonomics-skill.md) | [05-ui-design-ergonomics-rules.md](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md) | Стилизация по дизайн-системе «Bright & Balanced Dark», токены OKLCH, Monaco Editor, xterm.js, виртуализация 60 FPS |

---

## Когда какую команду применять (Шпаргалка)

```
 Планирование (C0) ──> Архитектура (C1) ──> Разработка (Кодер) ──> Ревью (Ревьюер) ──> Релиз
 ──────────────────────────────────────────────────────────────────────────────────────────
 • /shield              • /db                • /quality            • /quality          • /shield
 • /hardware            • /hardware          • /ui                 • /shield           • /hardware
 • /db                  • /ui                • /db                 • /hardware         • /quality
                                             • /shield             • /db
                                             • /hardware           • /ui
```

Детальное описание критериев входа и выхода для каждого этапа см. в [COMMAND_GUIDE.md](file:///k:/New%20project%20IDE/Command/COMMAND_GUIDE.md).
