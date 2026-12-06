# Реестр навыков (Skills Registry): LocalGhost IDE

> **Статус:** ✅ Утвержденный реестр специализированных навыков (Road Map 3.0)  
> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Раздел:** `Skills/`

---

## Каталог навыков

| Навык | Активируемый регламент / раздел | Команда запуска | Зона ответственности |
| :--- | :--- | :--- | :--- |
| **[air-gapped-shield](file:///k:/New%20project%20IDE/Skills/air-gapped-shield/SKILL.md)** | [01-air-gapped-shield-rules.md](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md) | `/shield`, `/air-gapped` | Аудит сокетов, сетевая изоляция 127.0.0.1, шлюзы Hugging Face и Git Remote, пресечение телеметрии |
| **[hardware-budget-sidecar](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar/SKILL.md)** | [02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md) | `/hardware`, `/hw-budget` | Расчет VRAM-бюджета (<= 7500 МБ), запуск llama-server Vulkan, запрет AVX-512, контроль процессов Win32 JobObject |
| **[database-transaction](file:///k:/New%20project%20IDE/Skills/database-transaction/SKILL.md)** | [03-database-transaction-rules.md](file:///k:/New%20project%20IDE/Rules/03-database-transaction-rules.md) | `/db`, `/database` | Проектирование SQLite схем (36 таблиц), WAL PRAGMA, Soft Delete, `cost_micros INTEGER`, расширение sqlite-vec |
| **[code-quality](file:///k:/New%20project%20IDE/Skills/code-quality/SKILL.md)** | [04-code-quality-typescript-rust-rules.md](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) | `/quality`, `/lint-test` | QA-пайплайн: Biome линтинг, Vitest тесты, Cargo Clippy, cargo test, запрет `any` и `.unwrap()` |
| **[design-system](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md)** | [05-ui-design-ergonomics-rules.md](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md) | `/ui`, `/design` | Стилизация по дизайн-системе «Bright & Balanced Dark», токены OKLCH, Monaco Editor, xterm.js, виртуализация 60 FPS |
| **[dev-doc-guide](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md)** | [NFR](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/README.md) & [Stack](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) | `/dev-guide`, `/doc-guide` | Входной аудит ДО написания кода: NFR, архитектура, схема 36 таблиц БД, спецификации экранов (SCR-01..SCR-13) и 71 фичи |
| **[doc-updater](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)** | Road Map 3.0 (Gate C0–C3) | `/doc-updater`, `/docs-sync` | Синхронизация документации ПОСЛЕ изменений кода: «Единая транзакция истины» для Features, Screens, Data Base и Stack |
| **[generate-feature](file:///k:/New%20project%20IDE/Skills/generate-feature/SKILL.md)** | ВКП / ТРИЗ / Road Map 3.0 | `/generate-feature`, `/feature` | Проектирование новых фичей с нуля: оцифровка проблемы рынка, ИКР, двусторонняя привязка к экранам, лаконичный паспорт (<2 мин) |
| **[test-writer](file:///k:/New%20project%20IDE/Skills/test-writer/SKILL.md)** | [04](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) & [06](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md) | `/test-writer`, `/write-tests`, `/run-tests` | Принцип «Zero Untested Code»: unit-тесты Vitest/RTL (100% покрытие сторов и логики) и интеграционные тесты Cargo в tempfile |
| **[orchestrator](file:///k:/New%20project%20IDE/Skills/orchestrator/SKILL.md)** | [08-subagent-pipeline-rules.md](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md) | `/orchestrator`, `/implement` | Сквозное управление задачами, декомпозиция, последовательный запуск конвейера «Кодер → Ревьюер», Stop the Line |
| **[coder](file:///k:/New%20project%20IDE/Skills/coder/SKILL.md)** | [04](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md), [06](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md), [09](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md) | `/coder`, `/code` | Субагент-кодер: разработка чистого TypeScript 5.x / React 19 / Rust 1.82+ ядра по стандартам Road Map 3.0 |
| **[tauri-audit](file:///k:/New%20project%20IDE/Skills/tauri-audit/SKILL.md)** | [06](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md) & [10](file:///k:/New%20project%20IDE/Rules/10-tauri-ipc-contract-rules.md) | `/tauri-audit`, `/audit-tauri` | Статический аудит конфигурации Tauri v2 (`tauri.conf.json`, `Cargo.toml`, CSP, capabilities, permissions, frameless window) |
| **[win32-sidecar-supervisor](file:///k:/New%20project%20IDE/Skills/win32-sidecar-supervisor/SKILL.md)** | [02](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md) & [09](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md) | `/sidecar`, `/win32-job` | Управление Win32 JobObject, безопасный запуск llama-server Vulkan, MoveFileExW атомарный откат, защита от процессов-зомби |
| **[tree-sitter-rag](file:///k:/New%20project%20IDE/Skills/tree-sitter-rag/SKILL.md)** | [03](file:///k:/New%20project%20IDE/Rules/03-database-transaction-rules.md) & [09](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md) | `/tree-sitter`, `/rag-vector` | Семантический AST-парсинг функций/классов, nomic-embed на CPU Xeon (0 VRAM), KNN-поиск в sqlite-vec, квоты контекста |
| **[git2-engine](file:///k:/New%20project%20IDE/Skills/git2-engine/SKILL.md)** | [01](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md) & [09](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md) | `/git2`, `/git-engine` | Нативный доступ к Git через libgit2: Hunk Staging, топологический Revwalk, 3-Way Merge, Pre-Commit Secret Shield |
| **[dap-debugger](file:///k:/New%20project%20IDE/Skills/dap-debugger/SKILL.md)** | [09](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md) & [11](file:///k:/New%20project%20IDE/Rules/11-monaco-xterm-lifecycle-rules.md) | `/dap`, `/debugger` | Протокол Debug Adapter Protocol: управление сессиями GDB/LLDB/Node, инспекция Scope Ghost Values в Monaco, AI-диагностика крашей |
| **[monaco-xterm-expert](file:///k:/New%20project%20IDE/Skills/monaco-xterm-expert/SKILL.md)** | [05](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md) & [11](file:///k:/New%20project%20IDE/Rules/11-monaco-xterm-lifecycle-rules.md) | `/monaco-xterm`, `/perf-ui` | Zero-Leak утилизация Monaco и xterm, WebGL Context Loss Fallback на RX 580, ResizeObserver debounce, изоляция хоткеев |
| **[tauri-packager](file:///k:/New%20project%20IDE/Skills/tauri-packager/SKILL.md)** | [12-packaged-release-invariants.md](file:///k:/New%20project%20IDE/Rules/12-packaged-release-invariants.md) | `/packager`, `/release-verify` | Сборка NSIS-инсталлятора, бандлинг сайдкаров llama-server/sqlite-vec, аудит путей и Clean Machine Verification (Gate C3) |
| **[context7](file:///k:/New%20project%20IDE/Skills/context7/SKILL.md)** | Zero Hallucination | `/context7`, `/docs`, `/find-docs` | Актуальная документация и API-сигнатуры сторонних библиотек без галлюцинаций |
| **[hypothesis](file:///k:/New%20project%20IDE/Skills/hypothesis/SKILL.md)** | ВКП / ТРИЗ | `/hypothesis`, `/vkp` | Стресс-тест и валидация продуктовых гипотез по 4 фильтрам ВКП и ИКР |
| **[skill-creator](file:///k:/New%20project%20IDE/Skills/skill-creator/SKILL.md)** | Custom Skills Lifecycle | `/create-skill`, `/skill-creator` | Проектирование, оптимизация и эвалы новых навыков для AI-агентов |
| **[vpn-cf-audit](file:///k:/New%20project%20IDE/Skills/vpn-cf-audit/SKILL.md)** | Network Diagnostics | `/vpn-verify`, `/check-vpn` | Диагностика сетевого контура, VPS и Cloudflare строго без перезапуска клиента Happ |
| **[mutation-testing](file:///k:/New%20project%20IDE/Skills/mutation-testing/SKILL.md)** | [04](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) & [08](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md) | `/mutation-test`, `/mutation` | Мутационный аудит тестов: симуляция багов в коде, отлов фиктивных ассертов (инвариант Zero Fake Tests) |
| **[perf-profiler](file:///k:/New%20project%20IDE/Skills/perf-profiler/SKILL.md)** | [02](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md), [05](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md), [10](file:///k:/New%20project%20IDE/Rules/10-tauri-ipc-contract-rules.md) | `/perf-profiler`, `/benchmark`, `/latency` | Профилирование задержек IPC (<16 мс), 60 FPS рендера, замеры потребления VRAM RX 580 и ОЗУ WebView2 |
| **[dead-code-detector](file:///k:/New%20project%20IDE/Skills/dead-code-detector/SKILL.md)** | [04](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md), [07](file:///k:/New%20project%20IDE/Rules/07-dry-code-reuse-rules.md), [12](file:///k:/New%20project%20IDE/Rules/12-packaged-release-invariants.md) | `/dead-code`, `/knip`, `/clean-deps` | Выявление мертвого кода, неиспользуемых экспортов knip и забытых зависимостей в package.json и Cargo.toml |
| **[reviewer](file:///k:/New%20project%20IDE/Skills/reviewer/SKILL.md)** | [04](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md), [07](file:///k:/New%20project%20IDE/Rules/07-dry-code-reuse-rules.md), [08](file:///k:/New%20project%20IDE/Rules/08-subagent-pipeline-rules.md), NFR Security | `/reviewer`, `/review` | Независимый аудит качества, декомпозиция крупных задач, проверка безопасности (NFR Security), оптимизация DRY, 100% тестов и синхронизации с документацией |
| **[qwen-agent-sync](file:///k:/New%20project%20IDE/Skills/qwen-agent-sync/SKILL.md)** | [02](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md) & Local LLM Runtime | `/qwen-agent-sync`, `/qwen-sync` | Компиляция скиллов под Qwen 2.5 Coder (7B/14B/32B), KV-cache-safe Kernel Prompt, роутер и GBNF для `llama-server` |
| **[deploy-qwen-sync](file:///k:/New%20project%20IDE/Skills/deploy-qwen-sync/SKILL.md)** | [02](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md) & Local LLM Runtime | `/deploy-qwen-sync` | Внедрение под ключ `qwen-agent-sync` и сборка runtime-бандла `.agents/qwen-runtime/` для `llama-server` |

---

## Взаимосвязь навыков в конвейере разработки

```
                                  СХЕМА АКТИВАЦИИ НАВЫКОВ
  ┌──────────────────────┐        ┌──────────────────────┐        ┌──────────────────────┐
  │  /generate-feature   │───────>│  /dev-guide          │───────>│  /shield             │
  │  (Проектирование)    │        │  (Входной аудит NFR) │        │  (Сетевой аудит)     │
  └──────────────────────┘        └──────────────────────┘        └──────────────────────┘
                                                                             │
                                                                             ▼
  ┌──────────────────────┐        ┌──────────────────────┐        ┌──────────────────────┐
  │  /sidecar            │───────>│  /tree-sitter        │───────>│  /hardware           │
  │  (Win32 Job & Vulkan)│        │  (AST & sqlite-vec)  │        │  (Бюджет VRAM/CPU)   │
  └──────────────────────┘        └──────────────────────┘        └──────────────────────┘
             │                                                               │
             ▼                                                               ▼
  ┌──────────────────────┐        ┌──────────────────────┐        ┌──────────────────────┐
  │  /git2               │───────>│  /db                 │───────>│  /monaco-xterm       │
  │  (libgit2 & Secrets) │        │  (SQLite & DAL)      │        │  (Monaco & xterm)    │
  └──────────────────────┘        └──────────────────────┘        └──────────────────────┘
             │                                                               │
             ▼                                                               ▼
  ┌──────────────────────┐        ┌──────────────────────┐        ┌──────────────────────┐
  │  /dap                │───────>│  /quality            │───────>│  /packager           │
  │  (Отладка & Стек)    │        │  (QA & Vitest/Cargo) │        │  (Gate C3 Релиз)     │
  └──────────────────────┘        └──────────────────────┘        └──────────────────────┘
```
