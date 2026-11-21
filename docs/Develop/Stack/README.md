# Раздел технического стека («docs/Develop/Stack»)

> **Статус:** ✅ Утверждено (Архитектурный стандарт Gate C1 / ADR-STACK-001)  
> **Дата:** Ноябрь 2026  
> **Раздел:** `docs/Develop/Stack/`  
> **Целевая конфигурация железа:** AMD Radeon RX 580 (8GB VRAM) + Intel Xeon E5-2630 v4 (10C/20T, 24GB RAM, Windows x64)

---

## 🛠️ Содержимое каталога

1. 📜 **[stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md)** — **Полная архитектурная спецификация технического стека LocalGhost IDE:**
   - **Нативная десктоп-оболочка:** Tauri v2 (Rust 1.82+) под Windows x64 — минимальное потребление RAM (~40–80 МБ) вместо 1–2 ГБ Electron.
   - **Пользовательский интерфейс (Frontend):** React 19 + TypeScript 5.x + Vite 6 + Tailwind CSS v4 + Zustand + Radix UI Primitives.
   - **Эргономика рабочего пространства:** `react-resizable-panels` (4-зонный сплиттер), `@tanstack/react-virtual` (виртуализация списков 60 FPS), `react-hotkeys-hook` (глобальные шорткаты).
   - **Редактор кода и Diff View:** `@monaco-editor/react` (Monaco Editor Core) с поддержкой встроенного двухпанельного `DiffEditor`, AST-навигации и инлайн-декораций Ghost Values.
   - **Встроенный терминал:** `@xterm/xterm` (с WebGL-акселерацией) + `portable-pty` (ConPTY PowerShell 7 / cmd.exe) для фонового прогона тестов и команд.
   - **Нативный Git-движок:** `git2` (обертка над `libgit2`) — стейджинг $<25$ мс, Hunk Staging, обход истории `Revwalk`, 3-Way Merge и Pre-Commit скан секретов.
   - **Атомарные снимки и шаблоны:** Сжатие Zstandard (`zstd` lvl 3), потоковая распаковка архивов (`tar`), распаковка пакетов расширений VSIX (`zip`), атомарная подмена файлов через Win32 `MoveFileExW`.
   - **Высокоскоростной нечеткий поиск:** `nucleo-matcher` ($<2$ мс), обход файлов с учетом `.gitignore` (`ignore::WalkBuilder`), многопоточность на 10 ядрах Xeon Broadwell (`rayon`), файловый вотчер (`notify-debouncer-mini`).
   - **Системная изоляция и супервизор процессов:** `windows-sys` (Win32 `JobObject` для гарантированного уничтожения дочерних процессов LSP/DAP/llama без утечек памяти и зомби).
   - **Локальный AI-инференс:** `llama-server.exe` (Vulkan backend) под AMD Radeon RX 580 (8GB VRAM) со скоростью 25–35 токенов/сек.
   - **Память и семантический RAG:** `rusqlite` (WAL-режим) + векторное расширение `sqlite-vec` + AST-парсер `tree-sitter` (TS, JS, Rust, Python) + нативная BPE-токенизация Hugging Face `tokenizers`.
   - **Модели весов:** `Qwen2.5-Coder-7B-Instruct-GGUF` (квант `Q4_K_M` 100% в VRAM, опционально `Q5_K_M`) + `nomic-embed-text-v1.5-GGUF` (на процессоре Xeon AVX2, 0 МБ VRAM).
   - **Многопоточный загрузчик весов:** `tokio` + `reqwest` (4 чанка HTTP-Range, разреженные файлы .part) + потоковый верификатор `sha2` (AVX2 SIMD, $\ge 220$ МБ/с).
   - **Инфраструктура тестирования (Road Map 3.0):** `Vitest` + `@testing-library/react` + `jsdom` + `cargo test` + `tempfile` + линтер `Biome`.

---

## 🧭 Связанная документация системы

- 📜 [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) — Продуктовая концепция, 5 киллер-фич и аппаратный базис
- 🗄️ [Data Base README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Спецификация базы данных (SQLite WAL + sqlite-vec)
- 📋 [Non Functional Requirement README.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/README.md) — NFR спецификации (безопасность, бюджеты, надежность)
- 📦 [Features README.md](file:///k:/New%20project%20IDE/docs/Features/README.md) — Матрица прослеживаемости всех 71 фичи (FEAT-SCR01-001 .. FEAT-SCR13-026)
- 🖥️ [Screens README.md](file:///k:/New%20project%20IDE/docs/Screens/README.md) — Спецификации всех 13 экранов системы
- 🎨 [Design README.md](file:///k:/New%20project%20IDE/docs/Design/README.md) — Дизайн-система «Bright & Balanced Dark» и прототип Lovable
- 🛡️ [AGENTS.md](file:///k:/New%20project%20IDE/AGENTS.md) — Конвейер субагентов разработки и Road Map 3.0
- 📜 [Rules Registry](file:///k:/New%20project%20IDE/Rules/README.md) — Свод нормативных правил 01–14 (Air-Gapped, Hardware, DB, QA, UI, TS, DRY, Pipeline, Rust Core, Tauri IPC, Monaco/xterm, Packaged Release, Complexity, A11y)
- 🎯 [Skills Registry](file:///k:/New%20project%20IDE/Skills/README.md) — Реестр специализированных навыков разработки (25 навыков)
- 🧭 [COMMAND_GUIDE.md](file:///k:/New%20project%20IDE/Command/COMMAND_GUIDE.md) — Руководство по командам и жизненному циклу разработки
