# Раздел дизайна и визуальной системы («docs/Design»)

> **Статус:** ✅ Утверждено пользователем (Gate C1 / UI Design Contract)  
> **Дата:** Ноябрь 2026  
> **Назначение:** Полная спецификация визуального стиля, дизайн-системы, токенов, эргономики и компонентов продукта **LocalGhost IDE**

---

## 🎨 Состав раздела

1. 📜 **[DESIGN_SYSTEM.md](file:///k:/New%20project%20IDE/docs/Design/DESIGN_SYSTEM.md)** — **Главная спецификация дизайн-системы «Bright & Balanced Dark»**:
   - **Visual Identity:** стиль `Frosted Cyber-Aurora Glassmorphism`, тональность, атмосфера комфорта для глаз.
   - **Color Palette:** 100% OKLCH-палитра с расчетом точных HEX-значений (Primary Mint `#5BF0B8`, Violet `#A9A6FA`, Coral `#FF9479`, Midnight Slate `#0E141C`).
   - **Typography:** шрифты `Unbounded` (акцентный/Display), `Manrope` (основной интерфейсный), `JetBrains Mono` (код, терминал, статус-бар) в оффлайн-сборке.
   - **Spacing & Layout:** 4px/8px модульная сетка, габариты панелей IDE (схема «Вариант А + Встроенный терминал»).
   - **Shape & Elevation:** шкала радиусов от `sm` (10px) до `4xl` (32px), эффекты матового стекла (`glass`), тени свечения (`shadow-glow`).
   - **Iconography:** библиотека `Lucide React`, размеры, семантическая палитра.
   - **Motion & Animation:** физика микроанимаций (`animate-rise`, `pulse-ring`, `animate-float`, `animate-blink`).
   - **Components:** кнопки, поля ввода, карточки, бейдж Air-Gapped Shield, шкалы железа (Hardware Meter), двухпанельный Diff View, PTY-терминал.
   - **States Matrix:** 15 состояний по стандарту Road Map 3.0 (*idle, loading, streaming, diff pending, validating, recovery и др.*).
   - **Background & Texture:** подложка `bg-aurora`, микро-сетка `grid-dots` (22px), запрет тяжелого зернистого шума.
   - **Anti-patterns:** список строгих запретов (запрет чистого `#000000`, запрет слепящего белого `#FFFFFF`, запрет внешних шрифтов).
   - **CSS Variables Master Ledger:** полный реестр токенов для Tailwind CSS v4 и React 19.

2. 💻 **[bright-balanced-design-main/](file:///k:/New%20project%20IDE/docs/Design/bright-balanced-design-main)** — **Интерактивный рабочий прототип интерфейса (Lovable / Vite / React 19)**:
   - Полный код экранных маршрутов (`/` — приветствие, `/setup` — мастер настройки железа, `/workspace` — рабочее пространство с Monaco Diff и терминалом).
   - Реализация дизайн-токенов в [`src/styles.css`](file:///k:/New%20project%20IDE/docs/Design/bright-balanced-design-main/src/styles.css).
   - Готовая библиотека компонентов UI (`src/components/ui/` и `src/components/ghost/ui.tsx`).

---

## 🧭 Взаимосвязь со смежными разделами

- 📜 [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) — 5 киллер-фич и утвержденный макет «Вариант А».
- 🎯 [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md) — Специализированный навык AI-агентов по верстке компонентов и экранов
- 🖥️ [Screens README.md](file:///k:/New%20project%20IDE/docs/Screens/README.md) — Спецификации всех экранов от SCR-01 до SCR-13
- 📦 [Features README.md](file:///k:/New%20project%20IDE/docs/Features/README.md) — Все 71 фича (FEAT-SCR01-001 .. FEAT-SCR13-026)
- 📑 [IMPLEMENTATION_PLAN.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md) — Мастер-план реализации (Фазы 0–6)
- 📋 [Task README.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/README.md) — Задачи интерфейсного слоя ([TASK-001](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-001-tauri-core-shell.md), [TASK-005](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-005-portable-pty-terminal-engine.md), [TASK-011](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-011-welcome-screen-launcher.md), [TASK-012](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-012-monaco-editor-workspace.md) и др.)
- 🛠️ [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Технический стек (Tauri v2 + React 19 + Monaco + xterm).
