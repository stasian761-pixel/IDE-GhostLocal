# Раздел технической разработки («docs/Develop»)

Этот раздел содержит утвержденные инженерные спецификации и архитектурные контракты системы **LocalGhost IDE**:

- 🛠️ **[Stack/stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md)** — Спецификация технического стека: Tauri v2, Rust 1.82+, React 19, Monaco Editor, AMD Vulkan инференс, расчет аппаратного бюджета (RX 580 8GB VRAM + Xeon E5-2630 v4 24GB RAM).
- 🗄️ **[Data Base/README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md)** — Полная спецификация базы данных: 20 типизированных сущностей в 7 доменах, схемы связей (ERD), маппинг типов (SQLite WAL ↔ PostgreSQL pgvector), порядок миграций и событийная телеметрия.
- 📋 **[Non Functional Requirement/README.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/README.md)** — Система нефункциональных требований (NFR): спецификация безопасности [security.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md), бюджет производительности [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md), отказоустойчивость [reliability.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/reliability.md), квоты данных [data-constraints.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/data-constraints.md), 100% Offline-First [privacy-and-compliance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/privacy-and-compliance.md) и приемочный чеклист [nfr-checklist.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/nfr-checklist.md).

---

## Связанные разделы проекта:
- 📜 [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) — Концепция продукта и 5 киллер-фич
- 📦 [Features README.md](file:///k:/New%20project%20IDE/docs/Features/README.md) — Реестр всех 71 фичи системы (FEAT-SCR01-001 .. FEAT-SCR13-026)
- 🖥️ [Screens README.md](file:///k:/New%20project%20IDE/docs/Screens/README.md) — Спецификации всех 13 экранов (SCR-01 .. SCR-13)
- 📑 [IMPLEMENTATION_PLAN.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md) — Генеральный мастер-план 7 фаз разработки
- 📋 [Task README.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/README.md) — Реестр 42 инженерных задач (TASK-001 .. TASK-042)
- 🎯 [Skills README.md](file:///k:/New%20project%20IDE/Skills/README.md) — Каталог навыков AI-агентов ([dev-doc-guide](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [doc-updater](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md), [test-writer](file:///k:/New%20project%20IDE/Skills/test-writer/SKILL.md))
