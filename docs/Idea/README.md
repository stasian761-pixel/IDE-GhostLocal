# Раздел концепции и продуктовой идеи («docs/Idea»)

> **Статус:** ✅ Утверждено пользователем (Gate C0 / Product Invariant)  
> **Дата:** Ноябрь 2026  
> **Назначение:** Концептуальный манифест, продуктовое видение, 5 киллер-фич и аппаратный базис **LocalGhost IDE**

---

## 💡 Содержимое каталога

1. 📜 **[IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md)** — **Главный концептуальный манифест продукта:**
   - **Суть и видение:** Автономная локальная среда разработки со встроенным локальным AI-агентом по стандарту **100% Offline-First** ($0/мес, абсолютная конфиденциальность по 98-ФЗ/152-ФЗ, независимость от интернета).
   - **Проблемы рынка и фактологические решения:** Анализ 6 ключевых болей (утечка кода в облака, обрыв связи Cursor/Copilot, ежемесячные подписки \$240–\$600/год, оверхед Electron, «амнезия» моделей, отсутствие ROCm для AMD Polaris на Windows) и прямые технические решения LocalGhost IDE.
   - **5 утвержденных киллер-фич:**
     1. ⚡ **Hardware Auto-Tuner & Vulkan Polaris:** Автоматический подбор параметров инференса на AMD Radeon RX 580 (8 ГБ VRAM) с выдачей 25–35 токенов/сек для модели Qwen 2.5 Coder 7B.
     2. 🧠 **Active Adaptive Memory & Continuous Learning:** База правил `learned_rules.json` + семантический векторный поиск через `sqlite-vec` (768d, `nomic-embed-text-v1.5`) на процессоре Xeon AVX2.
     3. 🛡️ **Local Ghost Shield & Safe Offline Extension Hub:** 100% Air-Gapped режим (loopback `127.0.0.1`), сокет-файрвол, оффлайн установка VSIX с аудитом сетевых вызовов и 2 санкционированных шлюза (Model Hub и Git Remote).
     4. ⏱️ **Atomic Checkpoint & Instant Rollback:** Локальная «машина времени» (Zstd-слепки файлов проекта в SQLite до любых правок агента) с мгновенным возвратом кодовой базы по `Ctrl+Alt+Z` (<100 мс).
     5. 👥 **Subagent Pair Pipeline («Кодер + Ревьюер»):** Автономный тандем локальных субагентов — «Кодер» пишет реализацию и тесты Vitest, «Ревьюер» проверяет типы и запускает тесты до показа диффа пользователю.
   - **Утвержденная архитектура интерфейса:** Компоновка **«Вариант А + Встроенный терминал»** (4-зонный сплит: файловое дерево + редактор Monaco + инлайн Ctrl+K + Split Diff + правый AI-чат + нижний терминал ConPTY + статус-бар).
   - **Целевая аппаратная платформа:** AMD Radeon RX 580 (8GB GDDR5, 2304 шейдера, 256-bit, Vulkan 1.3) + Intel Xeon E5-2630 v4 (10 ядер/20 потоков Broadwell, AVX2, 85W TDP) + 24GB RAM (DDR4 2133/2400 ECC Reg) + SSD NVMe.

---

## 🧭 Связанная документация системы

Каждый аспект продуктовой идеи декомпозирован в специализированных инженерных разделах:

- 🎨 **[Design / Дизайн-система](file:///k:/New%20project%20IDE/docs/Design/README.md):**
  - [DESIGN_SYSTEM.md](file:///k:/New%20project%20IDE/docs/Design/DESIGN_SYSTEM.md) — Спецификация «Bright & Balanced Dark» (OKLCH, матовое стекло, эргономика).
  - [bright-balanced-design-main/](file:///k:/New%20project%20IDE/docs/Design/bright-balanced-design-main) — Интерактивный прототип экранов (React 19 + Tailwind v4 + Vite).
- 🛠️ **[Develop / Технический стек](file:///k:/New%20project%20IDE/docs/Develop/Stack/README.md):**
  - [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Tauri v2, Rust 1.82+, Monaco Editor Core, `llama-server.exe` (Vulkan), `sqlite-vec`.
- 🗄️ **[Develop / База данных](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md):**
  - 36 таблиц, 8 доменов (`01-identity` .. `08-debugger`), архитектура двухуровневого хранения (`app_state.db` и `.localghost/project.db`).
- 📋 **[Develop / Нефункциональные требования (NFR)](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/README.md):**
  - [security.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md), [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md), [reliability.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/reliability.md), [data-constraints.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/data-constraints.md), [privacy-and-compliance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/privacy-and-compliance.md).
- 📦 **[Features / Реестр фич](file:///k:/New%20project%20IDE/docs/Features/README.md):**
  - Полная матрица трассировки всех 71 фичи ([FEAT-SCR01-001](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-001-recent-projects/README.md) .. [FEAT-SCR13-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-026-project-deployment-orchestrator-finalizer/README.md)).
  - [CULINARY_GUIDE.md](file:///k:/New%20project%20IDE/docs/Features/CULINARY_GUIDE.md) — Доступный гайд по фичам и алгоритмам.
- 🖥️ **[Screens / Экраны интерфейса](file:///k:/New%20project%20IDE/docs/Screens/README.md):**
  - Спецификации всех 13 экранов системы ([SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) .. [SCR-13](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md)) с ASCII-схемами и контрактами данных.
