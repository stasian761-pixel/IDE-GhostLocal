# Реестр нормативных правил: LocalGhost IDE

> **Статус:** ✅ Утвержденный свод правил (Road Map 3.0 / Gate C0–C3)  
> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Раздел:** `Rules/`

---

## Каталог правил проекта

| № | Файл правила | Зона ответственности | Связанный навык | Команда вызова |
| :---: | :--- | :--- | :--- | :--- |
| **01** | [01-air-gapped-shield-rules.md](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md) | 100% Offline-First, сокет-файрвол, шлюзы Model Hub и Git Remote, запрет внешней телеметрии | [air-gapped-shield](file:///k:/New%20project%20IDE/Skills/air-gapped-shield/SKILL.md) | `/shield`, `/air-gapped` |
| **02** | [02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md) | Аппаратный бюджет AMD RX 580 (8GB VRAM) + Xeon (AVX2, без AVX-512), Win32 JobObject, llama-server | [hardware-budget-sidecar](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar/SKILL.md) | `/hardware`, `/hw-budget` |
| **03** | [03-database-transaction-rules.md](file:///k:/New%20project%20IDE/Rules/03-database-transaction-rules.md) | Двухуровневый SQLite (глобальная + проектная БД), WAL, Soft Delete, микродоллары `cost_micros`, sqlite-vec | [database-transaction](file:///k:/New%20project%20IDE/Skills/database-transaction/SKILL.md) | `/db`, `/database` |
| **04** | [04-code-quality-typescript-rust-rules.md](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) | Стандарты кода: Biome, Vitest, Cargo Clippy, cargo test, запрет `any` и `.unwrap()`, Discriminated Unions | [code-quality](file:///k:/New%20project%20IDE/Skills/code-quality/SKILL.md) | `/quality`, `/lint-test` |
| **05** | [05-ui-design-ergonomics-rules.md](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md) | UI-контракт: палитра OKLCH («Bright & Balanced Dark»), запрет `#000000`, Monaco, xterm, виртуализация 60 FPS | [design-system](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md) | `/ui`, `/design` |
| **06** | [06-typescript-tauri-desktop-rules.md](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md) | Стандарты TypeScript + Tauri v2: Zustand v5, Biome, Tailwind, Vitest (Zero Untested Code), RTL, Zod, Air-Gapped IPC | [code-quality](file:///k:/New%20project%20IDE/Skills/code-quality/SKILL.md) | `/code-rules`, `/ts-tauri` |
| **07** | [07-dry-code-reuse-rules.md](file:///k:/New%20project%20IDE/Rules/07-dry-code-reuse-rules.md) | Принцип DRY: Single Source of Truth (SSOT), типизация IPC, централизация калькуляторов и конвертеров, баланс DRY vs KISS (AHA) | [code-quality](file:///k:/New%20project%20IDE/Skills/code-quality/SKILL.md) | `/dry`, `/reuse` |
| **08** | [08-subagent-pipeline-rules.md](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md) | Конвейер субагентов «Кодер → Ревьюер», формат двухпанельного диффа Monaco, гарантия Zero Untested Code | [orchestrator](file:///k:/New%20project%20IDE/Skills/orchestrator/SKILL.md) | `/pipeline`, `/subagents` |
| **09** | [09-rust-core-systems-rules.md](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md) | Стандарты ядра Rust 1.82+: распределение потоков Tokio/Rayon/std, RAII SafeHandle Win32, MoveFileExW, thiserror | [win32-sidecar-supervisor](file:///k:/New%20project%20IDE/Skills/win32-sidecar-supervisor/SKILL.md) | `/sidecar`, `/win32-job` |
| **10** | [10-tauri-ipc-contract-rules.md](file:///k:/New%20project%20IDE/Rules/10-tauri-ipc-contract-rules.md) | Контракт Tauri v2 IPC: CamelCase DTO, CancellationToken, разделение Commands/Channels, Path Traversal Guard | [tauri-audit](file:///k:/New%20project%20IDE/Skills/tauri-audit/SKILL.md) | `/tauri-audit`, `/audit-tauri` |
| **11** | [11-monaco-xterm-lifecycle-rules.md](file:///k:/New%20project%20IDE/Rules/11-monaco-xterm-lifecycle-rules.md) | Жизненный цикл Monaco & xterm: утилизация моделей dispose(), WebGL Context Loss Fallback, hotkey isolation | [monaco-xterm-expert](file:///k:/New%20project%20IDE/Skills/monaco-xterm-expert/SKILL.md) | `/monaco-xterm`, `/perf-ui` |
| **12** | [12-packaged-release-invariants.md](file:///k:/New%20project%20IDE/Rules/12-packaged-release-invariants.md) | Инварианты релиза (Gate C3): запрет env::current_dir(), бандлинг сайдкаров llama-server/sqlite-vec, Clean Machine Audit | [tauri-packager](file:///k:/New%20project%20IDE/Skills/tauri-packager/SKILL.md) | `/packager`, `/release-verify` |
| **13** | [13-cyclomatic-complexity-and-cognitive-load-rules.md](file:///k:/New%20project%20IDE/Rules/13-cyclomatic-complexity-and-cognitive-load-rules.md) | Лимиты сложности кода: $CC \le 12$, длина функций $\le 50$ строк, вложенность $\le 3$ уровней, Options Pattern | [code-quality](file:///k:/New%20project%20IDE/Skills/code-quality/SKILL.md) | `/complexity`, `/clean-code` |
| **14** | [14-accessibility-a11y-keyboard-first-rules.md](file:///k:/New%20project%20IDE/Rules/14-accessibility-a11y-keyboard-first-rules.md) | Доступность и Keyboard-First навигация: 100% фокус по Tab, обработчики Enter/Esc, WAI-ARIA, отсутствие focus traps | [design-system](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md) | `/a11y`, `/keyboard` |

---

## Архитектурные принципы применения правил

1. **Принцип инвариантности:** Никакое упрощение кода, библиотеки или спешка не имеют права нарушать правила 01–14.
2. **Протокол остановки линии (Stop the Line):** При выявлении нарушения правил статус задачи переводится в `BLOCKED`, слияние в ветку блокируется.
3. **Единая транзакция истины:** Код, тесты, документация и Evidence Ledger обновляются одновременно.
