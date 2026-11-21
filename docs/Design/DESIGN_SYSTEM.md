# 🎨 Design System: LocalGhost IDE («Bright & Balanced Dark»)

> **Статус:** ✅ Утверждено (Gate C1 / UI Design Contract)  
> **Дата:** Ноябрь 2026  
> **Раздел:** `docs/Design/` — Главная спецификация дизайн-системы и визуального языка продукта  
> **Первоисточник дизайна:** [`bright-balanced-design-main/`](file:///k:/New%20project%20IDE/docs/Design/bright-balanced-design-main) (Lovable Design Prototype)  
> **Смежные разделы:**  
> - 🎯 [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md) — Навык применения дизайн-системы для AI-агентов  
> - 📜 [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) — Продуктовая концепция, 5 киллер-фич, компоновка «Вариант А»  
> - 🖥️ [Screens README.md](file:///k:/New%20project%20IDE/docs/Screens/README.md) — Реестр и спецификации всех 13 экранов (SCR-01 .. SCR-13)  
> - 📦 [Features README.md](file:///k:/New%20project%20IDE/docs/Features/README.md) — Матрица всех 71 фичи (FEAT-SCR01-001 .. FEAT-SCR13-026)  
> - 📑 [IMPLEMENTATION_PLAN.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md) — Мастер-план реализации (UI/UX-задачи)  
> - 📋 [Task README.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/README.md) — Реестр 42 инженерных задач реализации  
> - 🛠️ [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Технический стек (Tauri v2 + React 19 + Monaco + xterm)  
> - 🛡️ [AGENTS.md](file:///k:/New%20project%20IDE/AGENTS.md) — Регламенты разработки и Road Map 3.0  

---

## 1. Visual Identity

### Style Keyword
**Стиль:** `Bright & Balanced Dark` / `Frosted Cyber-Aurora Glassmorphism`

### Tone
**Ключевые дескрипторы тональности:**
- *Сфокусированный* (Focused) — строгая организация рабочего пространства без визуального мусора.
- *Светящийся / Люминесцентный* (Luminescent) — мягкие неоновые северные акценты (Aurora Mint, Electric Violet, Sunset Coral) на глубоком фоне.
- *Тактильный и глубокий* (Tactile & Deep) — многослойное матовое стекло (Backdrop Blur 16px), деликатные границы 8% прозрачности и мягкие тени свечения.
- *Эргономичный для зрения* (Eye-Comfort) — специальная колористика на базе OKLCH, исключающая раздражение глаз при непрерывной многочасовой ночной работе.
- *Премиальный и технологичный* (High-Tech Craft) — высокоточная техническая типографика (Unbounded + JetBrains Mono), микросетка и живые аппаратные виджеты.
- *Надежный и защищенный* (Rock-Solid & Private) — визуальное ощущение бронированного автономного бункера (постоянный пульсирующий зеленый щит Air-Gapped Shield).

**Этот интерфейс выглядит как:**
- Высокотехнологичная среда разработки нового поколения, где функциональная мощь VS Code и Cursor соединена с атмосферой ночной аудиостудии звукозаписи и эстетикой северного сияния.
- Интерфейс с живой физикой микроанимаций, парящим градиентным маскотом (*GhostMark*), аккуратным размытием стекла (*Frosted Glass*) и выразительными неоновыми акцентами ключевых действий.
- Инструмент, за которым приятно проводить 10+ часов без усталости глаз, чувствуя полный контроль над железом (AMD RX 580 + Xeon).

**Этот интерфейс НЕ выглядит как:**
- ❌ Унылая серая офисная утилита времен Windows 95/2000.
- ❌ Кислотный, режущий глаза вырвиглазный киберпанк с ядовитыми неоновыми вспышками.
- ❌ Выжигающий сетчатку глаз монохромный чистый `#000000` (pitch black) с жестким белым текстом `#FFFFFF` (вызывает эффект гало и размытия на OLED/IPS).
- ❌ Перегруженная баннерами, карточками и промо-всплывашками маркетинговая SaaS-страница.
- ❌ Плоский безликий «материал» с серыми тенями и блеклыми кнопками.

### Общая атмосфера
**Глубокая полуночная бархатная атмосфера с мягким сиянием Авроры («Eye-comfort Midnight Aurora»):**  
Основное пространство погружено в глубокий полуночно-сланцевый оттенок с легким холодным синеватым подтоном (`oklch(0.19 0.018 250)` / `#0E141C`). Поверхность интерфейса оживлена тремя диффузными пятнами радиального свечения северного сияния (`bg-aurora`), полупрозрачной сеткой микро-точек с шагом 22px (`grid-dots`) и многослойными матовыми стеклянными панелями (`glass`), сквозь которые мягко проступает глубина. Все акценты статусов — живые, светящиеся, но приглушенные по площади, направляющие взгляд разработчика точно на код, diff и терминал.

---

## 2. Color Palette

Вся цветовая модель построена на стандарте **OKLCH** (perceptually uniform color space). Это гарантирует предсказуемую визуальную яркость, идеальный контраст и отсутствие искажений оттенков на любых мониторах.

### Base Colors

| Роль | Переменная (CSS) | OKLCH Значение | HEX Эквивалент | Описание применения |
| :--- | :--- | :--- | :--- | :--- |
| **Primary (Мята)** | `--primary` | `oklch(0.86 0.15 165)` | `#5BF0B8` | Главный акцент: кнопка «Открыть проект», кнопка «Принять diff», активные индикаторы, бейдж Air-Gapped Shield |
| **Primary Foreground** | `--primary-foreground` | `oklch(0.20 0.03 200)` | `#031A1B` | Контрастный глубокий петрольно-темный текст на Primary-элементах |
| **Background (Фон)** | `--background` | `oklch(0.19 0.018 250)` | `#0E141C` | Основной фон всего приложения: мягкий полуночно-сланцевый (не `#000000`) |
| **Foreground (Текст)** | `--foreground` | `oklch(0.93 0.012 240)` | `#E1E9EF` | Основной текст, заголовки, активный код — мягкий арктический белый |
| **Card (Карточка)** | `--card` | `oklch(0.225 0.02 250)` | `#151D25` | Подложка карточек, виджетов мониторинга, панелей инструментов |
| **Card Foreground** | `--card-foreground` | `oklch(0.93 0.012 240)` | `#E1E9EF` | Текст внутри карточек |
| **Popover / Modal** | `--popover` | `oklch(0.24 0.022 250)` | `#172029` | Всплывающие меню, модальные окна, тултипы, палитра Quick Open |
| **Popover Foreground** | `--popover-foreground` | `oklch(0.93 0.012 240)` | `#E1E9EF` | Текст во всплывающих контейнерах |
| **Secondary (Поверхность)** | `--secondary` | `oklch(0.27 0.022 250)` | `#1E2731` | Вторичные кнопки, подложка сообщений юзера в чате, активные вкладки |
| **Secondary Foreground**| `--secondary-foreground` | `oklch(0.90 0.01 240)` | `#D8DFE4` | Текст на вторичных поверхностях |
| **Muted (Приглушенный)** | `--muted` | `oklch(0.25 0.018 250)` | `#1B222A` | Неактивные кнопки, фон шорткатов `<kbd>`, фон треков прогресс-баров |
| **Muted Foreground** | `--muted-foreground` | `oklch(0.66 0.025 245)` | `#8694A1` | Второстепенный текст, подсказки, плейсхолдеры, номера строк в коде |
| **Border (Граница)** | `--border` | `oklch(0.93 0.02 240 / 8%)` | `rgba(225,233,239,0.08)` | Тонкие деликатные разделители панелей, контуры карточек и инпутов |
| **Input (Инпут)** | `--input` | `oklch(0.93 0.02 240 / 12%)`| `rgba(225,233,239,0.12)` | Обводка полей ввода, фокусные рамки селектов |
| **Ring (Фокус)** | `--ring` | `oklch(0.86 0.15 165 / 60%)`| `rgba(91,240,184,0.60)` | Неоновое фокусное кольцо доступности при навигации с клавиатуры |
| **Sidebar (Сайдбар)** | `--sidebar` | `oklch(0.17 0.016 250)` | `#0A1016` | Самая глубокая подложка левого Activity Bar, дерева файлов и статус-бара |
| **Sidebar Accent** | `--sidebar-accent` | `oklch(0.25 0.02 250)` | `#1A222B` | Фоновая подсветка активного инструмента в Activity Bar и выбранного файла |
| **Sidebar Border** | `--sidebar-border` | `oklch(0.93 0.02 240 / 7%)` | `rgba(225,233,239,0.07)` | Разделители между боковыми панелями и редактором |

### Semantic & Accent Colors

| Роль | Переменная (CSS) | OKLCH Значение | HEX Эквивалент | Применение |
| :--- | :--- | :--- | :--- | :--- |
| **Violet (Аврора Фиолет)** | `--violet` | `oklch(0.76 0.12 285)` | `#A9A6FA` | Блок адаптивной памяти (`@rules`), подсветка синтаксиса (keywords `import/export`), шкала ОЗУ |
| **Accent (Коралл/Закат)** | `--accent` | `oklch(0.78 0.14 35)` | `#FF9479` | Теплый акцент: бейджи рекомендаций («рекомендуем»), предупреждения, типы данных в коде |
| **Sun (Солнечное Золото)** | `--sun` | `oklch(0.88 0.13 90)` | `#F9D46B` | Иконки папок в дереве, строковые литералы в коде, мониторинг потоков CPU, предупреждения |
| **Destructive (Ошибка)** | `--destructive` | `oklch(0.70 0.17 22)` | `#F66C6D` | Удаление строк в Diff View (`−`), ошибки компиляции, критические сбои железа, кнопка «Отклонить» |
| **Destructive Foreground**| `--destructive-foreground`| `oklch(0.98 0 0)` | `#F8F8F8` | Белый текст на красных плашках и алертах |
| **Success (Успех)** | `--primary` | `oklch(0.86 0.15 165)` | `#5BF0B8` | Добавление строк в Diff View (`+`), успешные тесты Vitest (`✓`), прохождение ревью |
| **Info / Sky** | `--chart-5` | `oklch(0.75 0.12 230)` | `#4EBCEB` | Информационные подсказки, внешние ссылки, документация |

### Градиенты

```css
/* Фоновый градиент Северного Сияния (Aurora Glow) */
--gradient-aurora: radial-gradient(60% 50% at 15% 10%, oklch(0.86 0.15 165 / 18%), transparent 70%),
                   radial-gradient(50% 45% at 90% 20%, oklch(0.76 0.12 285 / 16%), transparent 70%),
                   radial-gradient(55% 50% at 60% 100%, oklch(0.78 0.14 35 / 12%), transparent 70%);
/* Применение: фоновая подложка главного экрана приветствия, мастера настройки и модалок */

/* Фирменный бренд-градиент (Brand Gradient: Mint -> Violet -> Coral) */
--gradient-brand: linear-gradient(120deg, var(--primary), var(--violet) 55%, var(--accent));
/* Применение: логотип GhostMark, акцентный градиентный текст (.text-brand), спидометр бенчмарка */

/* Градиент свечения кнопок и карточек */
--shadow-glow: 0 0 0 1px oklch(0.86 0.15 165 / 25%), 0 10px 40px -10px oklch(0.86 0.15 165 / 35%);
/* Применение: главная кнопка запуска, активные бейджи */

/* Мягкая глубокая тень для стеклянных поверхностей */
--shadow-soft: 0 20px 50px -20px oklch(0.05 0.02 250 / 70%);
/* Применение: карточки на экране приветствия, модальные окна, оверлеи */
```

---

## 3. Typography

### Шрифтовой стек (Local Bundled Fonts)

> [!IMPORTANT]
> В строгом соответствии с принципом **100% Offline-First** все шрифты поставляются в составе локального пакета приложения (`public/fonts/`). Запрещены внешние CDN-запросы к Google Fonts во время работы приложения.

| Роль | Семейство | Начертания | Применение |
| :--- | :--- | :--- | :--- |
| **Display (Акцентный)** | `Unbounded`, sans-serif | SemiBold (600), Bold (700) | Главные слоганы-герои (H1), цифры спидометра бенчмарка, ключевые экраны-витрины |
| **Основной (Интерфейс)** | `Manrope`, system-ui, sans-serif | Regular (400), Medium (500), SemiBold (600), Bold (700) | Все тексты UI, кнопки, списки файлов, диалоги чата, подсказки, лейблы |
| **Monospace (Код & Данные)**| `JetBrains Mono`, monospace | Regular (400), Medium (500) | Редактор Monaco, встроенный терминал xterm, diff view, телеметрия железа, шорткаты `<kbd>` |

### Type Scale

| Уровень | Размер (px / rem) | Weight | Line-height | Letter-spacing | Семейство | Применение |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Display Hero** | `60px` / `3.75rem` | `700` | `1.05` | `-0.03em` | Unbounded | Заголовок экрана приветствия (`SCR-01`) |
| **Display Sub** | `48px` / `3.00rem` | `600` | `1.10` | `-0.025em`| Unbounded | Крупные заголовки разделов, цифры бенчмарка (`31.4`) |
| **H1** | `30px` / `1.875rem`| `600` | `1.20` | `-0.02em` | Unbounded | Заголовки экранов и шагов визарда (`SCR-03`, `SCR-07`)|
| **H2** | `24px` / `1.50rem` | `600` | `1.25` | `-0.015em`| Manrope | Заголовки секций, крупных карточек |
| **H3** | `18px` / `1.125rem`| `600` | `1.30` | `-0.01em` | Manrope | Заголовки блоков, панелей, имя выбранного файла |
| **Body L** | `16px` / `1.00rem` | `400 / 500`| `1.50` | `0` | Manrope | Вводные описания, крупные подсказки |
| **Body M (Base)**| `14px` / `0.875rem`| `400 / 500`| `1.45` | `0` | Manrope | Основной текст интерфейса, списки, инпуты, чат агента |
| **Body S** | `13px` / `0.8125rem`| `400 / 500`| `1.40` | `0` | Manrope | Вторичные описания, подписи дерева файлов |
| **Caption / Micro**| `11px` / `0.6875rem`| `500` | `1.30` | `+0.04em` | Manrope (Uppercase)| Категории, надписи плашек, метаданные |
| **Code Base** | `13px` / `0.8125rem`| `400` | `1.60` | `0` | JetBrains Mono | Код в Monaco Editor, Diff View, инлайн-код |
| **Code Terminal**| `12px` / `0.75rem` | `400 / 500`| `1.50` | `0` | JetBrains Mono | Консоль терминала, логи llama-server, REPL отладчика |
| **Code Stats** | `11px` / `0.6875rem`| `500` | `1.20` | `0` | JetBrains Mono | Статус-бар: VRAM, RAM, скорость токенов, Git-статус |

### Правила типографики
1. **Запрет слепящего белого:** Для всех крупных текстов используется `--foreground` (`oklch(0.93 0.012 240)`), обладающий мягким ледяным оттенком.
2. **Контрастность второстепенных элементов:** Вторичные тексты оформляются цветом `--muted-foreground` (`oklch(0.66 0.025 245)`), гарантируя идеальный коэффициент контрастности WCAG AA $\ge 4.5:1$ на темно-сланцевом фоне.
3. **Цифры и технические параметры:** Любые числовые показатели (VRAM, время компиляции, FPS, порты, хеши коммитов) верстаются строго моноширинным шрифтом `JetBrains Mono` с включенными табличными цифрами (`font-variant-numeric: tabular-nums`).
4. **Русскоязычный интерфейс:** Полная поддержка кириллических глифов в `Unbounded`, `Manrope` и `JetBrains Mono`.

---

## 4. Spacing & Layout

### Базовая единица сетки
**Базовый шаг сетки: `4px` / `8px`**  
Все отступы (padding, margin, gap), размеры икон-боксов и высоты панелей строго кратны `4px` (предпочтительно `8px`).

### Spacing Scale

| Токен | Значение (px / rem) | Применение |
| :--- | :--- | :--- |
| `2xs` | `4px` / `0.25rem` | Микро-отступ между иконкой и бейджем, зазор в дереве файлов |
| `xs` | `8px` / `0.50rem` | Отступ между иконкой и текстом, компактный padding в списках |
| `sm` | `12px` / `0.75rem` | Внутренний padding инпутов, кнопок, тегов, элементов меню |
| `md` | `16px` / `1.00rem` | Стандартный padding карточек, сообщений чата, ячеек таблиц |
| `lg` | `24px` / `1.50rem` | Padding секций, зазоры между панелями рабочего пространства |
| `xl` | `32px` / `2.00rem` | Внутренний padding модальных окон, шапки экрана приветствия |
| `2xl` | `48px` / `3.00rem` | Внешние поля экрана приветствия и визарда настройки |
| `3xl` | `64px` / `4.00rem` | Крупные вертикальные отступы между блоками презентаций |

### Layout & Схема рабочего экрана IDE

Интерфейс спроектирован по утвержденной эргономичной схеме **«Вариант А + Встроенный терминал»**:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│  LocalGhost IDE   [📁 Открыть проект]  [▶ Сборка]          [🛡️ Shield: Active] [_][□][✕] │  Top Bar: 40px
├──────────────┬──────────────────────────────────────────┬──────────────────────────────┤
│ ФАЙЛЫ (240px)│ РЕДАКТОР (Monaco Editor Engine - flex-1) │ АГЕНТ (Чат справа: 360-420px)│
│ ├─ src/      │ ┌──────────────────────────────────────┐ │ ┌──────────────────────────┐ │
│ │  ├─ core/  │ │ 1  import dayjs from "dayjs";        │ │ │ 🤖 Ассистент (Qwen 7B)   │ │
│ │  └─ ui/    │ │ 2                                    │ │ │ Чем помочь по коду?      │ │
│ ├─ docs/     │ │ 3  // Inline Prompt [Ctrl+K]         │ │ ├──────────────────────────┤ │
│ └─ tests/    │ │ ┌──────────────────────────────────┐ │ │ [Чат / История диалога]   │ │
│              │ │ │ [⚡ Напиши тест для charge...]    │ │ │                            │ │
│              │ │ └──────────────────────────────────┘ │ │ [Принять / Откатить Diff]  │ │
│              │ └──────────────────────────────────────┘ │ └──────────────────────────┘ │
├──────────────┴──────────────────────────────────────────┴──────────────────────────────┤
│ ВСТРОЕННЫЙ ТЕРМИНАЛ (xterm.js + Rust ConPTY - 160-220px, Collapsible [Ctrl+`])         │
│ ➜ payments-core bun test  ✓ 2 passed · 0 failed                                        │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ GPU: RX 580 (Vulkan) | VRAM: 6.1/8.0 GB | RAM: 9.4/24.0 GB | 31 ток/с | 🌿 main       │  Status Bar: 28px
└────────────────────────────────────────────────────────────────────────────────────────┘
```

### Ключевые габариты панелей:
```
Window Titlebar / Top Bar:      40px (высота)
Activity Bar (левая полоса):    56px (ширина)
File Tree / Side Panel:         240px (ширина, min: 180px, max: 400px, Resizable)
Monaco Editor Area:             flex-1 (динамически растягивается)
Agent Chat Sidebar:             360px (ширина, min: 300px, max: 540px, Resizable)
Terminal Panel (нижняя):        176px (высота по умолчанию, min: 100px, max: 400px, скрываемая)
Status Bar (нижний статус-бар): 28px (высота)
Max Content Width (Welcome):    1152px (max-w-6xl)
```

### Breakpoints

| Название | Min-width | Поведение интерфейса |
| :--- | :--- | :--- |
| **Mobile** | `0px` | Ознакомительный / адаптивный режим (скрытие боковых панелей в бургер) |
| **Tablet** | `768px` | Компактный режим: отображение приветствия в 1 колонку, скрытие дерева файлов |
| **Desktop (Base)** | `1024px` | Полноценный запуск IDE: левый сайдбар + Monaco Editor + чат агента |
| **Wide Desktop** | `1440px+` | Оптимальный режим: дерево файлов + 2 вкладки редактора параллельно + чат + терминал |

---

## 5. Shape & Elevation

### Border Radius

Дизайн использует мягкие, современные, анатомически скругленные формы (Squircle-эстетика), избавляющие интерфейс от угловатости и агрессивности:

| Токен | CSS Переменная | Значение (rem / px) | Применение |
| :--- | :--- | :--- | :--- |
| `sm` | `--radius-sm` | `calc(var(--radius) - 4px)` (~`10px`) | Бейджи, теги, чипы категорий, шорткаты `<kbd>` |
| `md` | `--radius-md` | `calc(var(--radius) - 2px)` (~`12px`) | Кнопки, поля ввода, выпадающие пункты меню, чекбоксы |
| `lg` | `--radius-lg` | `var(--radius)` (~`14.4px` / `0.9rem`)| Вкладки редактора, карточки чата, мини-панели |
| `xl` | `--radius-xl` | `calc(var(--radius) + 4px)` (~`18px`) | Карточки недавних проектов, кнопки действий |
| `2xl` | `--radius-2xl` | `calc(var(--radius) + 8px)` (~`22px`) | Контейнеры инпутов, карточки визарда, окна диалогов |
| `3xl` | `--radius-3xl` | `calc(var(--radius) + 12px)` (~`26px`)| Крупные стеклянные карточки приветствия (`glass p-6`) |
| `4xl` | `--radius-4xl` | `calc(var(--radius) + 16px)` (~`32px`)| Главный контейнер мастера настройки (`rounded-[2rem]`)|
| `full` | `--radius-full` | `9999px` | Пилюли статуса Air-Gapped Shield, аватары, индикаторы |

### Shadows & Glass Elevation

Вместо грязно-серых теней используются цветные люминесцентные свечения и оптическое размытие:

```css
/* Уровень 1: Матовое стекло (Glass Surface) */
.glass {
  background: oklch(0.24 0.02 250 / 55%);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border: 1px solid var(--color-border);
}

/* Уровень 2: Мягкая глубинная тень (Soft Shadow) */
--shadow-soft: 0 20px 50px -20px oklch(0.05 0.02 250 / 70%);

/* Уровень 3: Люминесцентное неоновое свечение (Glow Shadow) */
--shadow-glow: 0 0 0 1px oklch(0.86 0.15 165 / 25%), 
               0 10px 40px -10px oklch(0.86 0.15 165 / 35%);

/* Уровень 4: Фокусное кольцо (Focus Ring) */
--ring-focus: 0 0 0 3px oklch(0.86 0.15 165 / 40%);
```

---

## 6. Iconography

- **Библиотека:** `Lucide React` (утвержденный стандарт легковесных, чистых контурных иконок).
- **Стиль:** Outline, равномерная толщина обводки 1.75px–2px, закругленные концы линий (`stroke-linecap="round"`).
- **Стандартные размеры:**
  - `14px` (`h-3.5 w-3.5`) — иконки в кодовом дереве файлов, шевроны, статус Git в статус-баре, мелкие чипы.
  - `16px–18px` (`h-4 w-4` / `h-[18px] w-[18px]`) — стандарт интерфейса: кнопки тулбара, вкладки, Activity Bar.
  - `20px` (`h-5 w-5`) — кнопки крупных действий («Открыть проект»), шаги визарда, системные модалки.
  - `28px–36px` — фирменный маскот `GhostMark` в шапке и статусных плашках.
  - `72px` — герой-маскот на экране приветствия с анимацией парения `animate-float`.
- **Семантическое цветовое кодирование иконок:**
  - Иконки папок: `text-sun` (`#F9D46B`).
  - Активный файл / успех / щит: `text-primary` (`#5BF0B8`).
  - Память и адаптивные правила: `text-violet` (`#A9A6FA`).
  - Предупреждения / огонь / бенчмарк: `text-accent` (`#FF9479`).
  - Деструктивные действия / ошибки: `text-destructive` (`#F66C6D`).
  - Нейтральные служебные: `text-muted-foreground` (`#8694A1`) с подсветкой до `text-foreground` при наведении.

---

## 7. Motion & Animation

### Принципы анимации
1. **Функциональная реактивность:** Все интерактивные элементы реагируют мгновенно (<150 мс), не задерживая работу разработчика.
2. **Живой воздух (Subtle Breathing):** Фоновые статусные процессы дышат мягкими анимациями (пульсация кольца щита, плавное покачивание маскота), сообщая пользователю, что локальный инференс активен.
3. **Физическая плавность:** Всплывающие панели и модальные окна появляются через выверенные кривые Безье `cubic-bezier(.2, .7, .2, 1)`.

### Базовые параметры

```css
Duration Instant: 100ms   — клики, переключение чекбоксов, hover кнопок
Duration Short:   180ms   — открытие выпадающих списков, тултипов, смена табов
Duration Medium:  300ms   — выезд терминала, переключение сайдбаров, toast
Duration Long:    600ms   — появление экранов (animate-rise), смена шагов визарда

Easing Default:   cubic-bezier(0.4, 0, 0.2, 1)    — стандартный UI transition
Easing Enter:     cubic-bezier(0.2, 0.7, 0.2, 1)  — плавный выезд элементов (.animate-rise)
Easing Exit:      cubic-bezier(0.4, 0, 1, 1)      — быстрое исчезновение
```

### Ключевые паттерны анимаций

```css
/* 1. Плавный подъем при монтировании экрана */
@keyframes rise {
  from { opacity: 0; transform: translateY(12px); }
  to   { opacity: 1; transform: none; }
}
.animate-rise { animation: rise 0.6s cubic-bezier(0.2, 0.7, 0.2, 1) both; }

/* 2. Пульсирующее кольцо активности (Air-Gapped Shield / Инференс) */
@keyframes pulse-ring {
  0%   { box-shadow: 0 0 0 0 oklch(0.86 0.15 165 / 50%); }
  100% { box-shadow: 0 0 0 10px oklch(0.86 0.15 165 / 0%); }
}
.animate-pulse-ring { animation: pulse-ring 1.8s ease-out infinite; }

/* 3. Парящий маскот (Floating Ghost) */
@keyframes float {
  0%, 100% { transform: translateY(0); }
  50%      { transform: translateY(-10px); }
}
.animate-float { animation: float 6s ease-in-out infinite; }

/* 4. Мигающий курсор терминала и стриминга */
@keyframes blink {
  50% { opacity: 0; }
}
.animate-blink { animation: blink 1s steps(1) infinite; }
```

---

## 8. Components Specification

### Button (Кнопка)

```yaml
Variants:
  Primary:
    Background: var(--color-primary) (#5BF0B8)
    Color: var(--color-primary-foreground) (#031A1B)
    Font: Manrope, font-semibold (600), 14px
    Radius: var(--radius-xl) (18px)
    Shadow: var(--shadow-glow)
    Hover: transform: translateY(-1px), filter: brightness(1.05)
    Active: transform: translateY(0), filter: brightness(0.95)
    Disabled: opacity: 0.35, cursor: not-allowed, transform: none

  Secondary:
    Background: var(--color-secondary) (#1E2731)
    Color: var(--color-foreground) (#E1E9EF)
    Font: Manrope, font-medium (500), 14px
    Radius: var(--radius-xl)
    Border: 1px solid var(--color-border)
    Hover: background: var(--color-muted), border-color: rgba(225,233,239,0.15)
    Active: background: var(--color-secondary)

  Glass:
    Background: oklch(0.24 0.02 250 / 55%)
    Backdrop-Filter: blur(16px)
    Border: 1px solid var(--color-border)
    Color: var(--color-foreground)
    Hover: background: var(--color-secondary)

  Destructive:
    Background: oklch(0.70 0.17 22 / 15%)
    Color: var(--color-destructive) (#F66C6D)
    Border: 1px solid oklch(0.70 0.17 22 / 30%)
    Hover: background: var(--color-destructive), color: #fff

  Ghost / Tool:
    Background: transparent
    Color: var(--color-muted-foreground) (#8694A1)
    Radius: var(--radius-md) (12px)
    Hover: color: var(--color-foreground), background: var(--color-sidebar-accent)
```

### Input / Textarea (Поля ввода)

```yaml
Base Input:
  Background: oklch(0.25 0.018 250 / 70%)
  Border: 1px solid var(--color-border)
  Radius: var(--radius-2xl) (22px)
  Padding: 10px 16px
  Color: var(--color-foreground)
  Font: Manrope, 14px
  Placeholder: var(--color-muted-foreground) (#8694A1)
  Focus: outline: none, ring: 1px solid oklch(0.86 0.15 165 / 50%)
  Error: border-color: var(--color-destructive), ring: 1px solid var(--color-destructive)

Chat Prompt Box:
  Container: rounded-2xl bg-muted/70 p-2 ring-1 ring-border
  Focus-within: ring-primary/50
  Textarea: resize-none bg-transparent px-2 py-1 outline-none font-sans text-sm
  Send Button: grid h-9 w-9 place-items-center rounded-xl bg-primary text-primary-foreground
```

### Card & Glass Panels (Карточки)

```yaml
Glass Card:
  Background: oklch(0.24 0.02 250 / 55%)
  Backdrop-Filter: blur(16px)
  Border: 1px solid var(--color-border)
  Radius: var(--radius-3xl) (26px)
  Shadow: var(--shadow-soft)
  Padding: 24px (p-6)
  Hover-Interactive: transform: translateY(-2px), border-color: oklch(0.86 0.15 165 / 20%)

Hardware Metric Card:
  Background: oklch(0.25 0.018 250 / 60%)
  Radius: var(--radius-2xl) (22px)
  Padding: 20px (p-5)
  Header: uppercase tracking-widest text-[11px] font-mono text-primary
```

### Badge & Status Indicator (Бейджи)

```yaml
Air-Gapped Shield Pill:
  Container: inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary
  Pulsing Dot: h-2 w-2 rounded-full bg-primary animate-pulse-ring
  Text: "Air-Gapped Shield · 100% Local"

Recommendation Chip:
  Container: rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-accent
  Text: "рекомендуем"

Rule Capture Chip:
  Container: rounded-2xl bg-violet/10 px-4 py-3 text-xs text-violet font-medium
  Icon: Lucide Brain (h-3.5 w-3.5)
```

### Hardware Meter (Прогресс-бар железа)

```yaml
Component Structure:
  Label Row: flex items-baseline justify-between text-xs (Label: text-muted-foreground, Value: font-mono text-foreground)
  Track: h-1.5 overflow-hidden rounded-full bg-muted
  Bar: h-full rounded-full transition-all duration-300
  Color Variants:
    primary: bg-primary (VRAM, GPU)
    violet: bg-violet (RAM, Memory)
    sun: bg-sun (CPU Threads)
    accent: bg-accent (Batch, Temperature)
```

### Diff View Component (Двухпанельный инспектор)

```yaml
Structure:
  Added Line:
    Background: oklch(0.86 0.15 165 / 10%)
    Marker: text-primary ("+")
    Text: font-mono text-[13px] text-foreground
  Deleted Line:
    Background: oklch(0.70 0.17 22 / 10%)
    Marker: text-destructive ("−")
    Text: font-mono text-[13px] text-muted-foreground line-through decoration-destructive/50
  Action Bar:
    Accept Button: inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground (Check icon)
    Reject Button: inline-flex items-center gap-1.5 rounded-xl bg-muted px-3 py-2 text-xs text-foreground (X icon)
    Undo Button: inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground (Undo2 icon)
```

### Terminal (PTY Window)

```yaml
Container:
  Height: 176px (border-t border-border bg-sidebar)
  Header: flex items-center gap-2 px-4 py-2 text-xs text-muted-foreground (TerminalSquare icon)
  Body: px-4 font-mono text-xs leading-6 text-muted-foreground select-text
  Prompt: text-primary ("➜") text-violet ("workspace-name") command
  Output Success: text-primary ("✓") test-name
  Cursor: inline-block w-2 text-foreground animate-blink ("▍")
```

---

## 9. States & Feedback Matrix (Road Map 3.0 Compliant)

В соответствии с требованиями **Road Map 3.0**, все интерактивные компоненты обязаны явно реализовывать следующие состояния:

| Состояние | Визуальное решение в LocalGhost IDE | Поведение компонентов |
| :--- | :--- | :--- |
| **Idle** | Стандартные фоны, деликатные границы, иконки `text-muted-foreground` | Готовность к вводу, хоткеи активны |
| **Hover** | Сдвиг `translateY(-1px)`, подсветка фона до `bg-secondary` или `bg-muted` | Курсор-указатель, проявление тултипов |
| **Active / Pressed** | Сдвиг `translateY(0)`, затемнение `brightness(0.95)` | Тактильный отклик |
| **Validating** | Скелетон или спиннер, статус «Скрининг оборудования...» | Блокировка кнопки «Далее», опрос Vulkan API |
| **Loading** | Плавный бегущий индикатор загрузки, пульсирующие скелетоны (`skeleton.tsx`) | Полупрозрачность `opacity-70` |
| **Partial / Streaming** | Стриминг текста в чат и редактор, мигающий курсор `animate-blink` | Кнопка «Стоп» (`Esc`), счетчик токенов/сек в реальном времени |
| **Success / Ready** | Зеленая плашка `bg-primary/15`, иконка `Check` (`#5BF0B8`), бейдж `Ready` | Разблокировка действий, автоматический фокус |
| **Empty State** | Иконка `GhostMark` / `FolderOpen`, сообщение «Нет недавних проектов», кнопки CTA | Дружелюбный экран старта |
| **Validation Error** | Оранжевая обводка `border-accent`, текстовое пояснение снизу | Фокус на поле с ошибкой |
| **Integration / System Error** | Красная плашка `bg-destructive/15`, текст ошибки на русском, кнопка «Повторить» | Логи в консоли, предложение авто-восстановления |
| **Permission Denied** | Желто-красный щит, предупреждение Air-Gapped Shield | Запрет внешнего сетевого сокета |
| **Disabled** | `opacity: 0.30`, `cursor: not-allowed`, сброс hover-эффектов | Полная неактивность |
| **Retry** | Кнопка «Повторить шаг» с вращающейся иконкой `RotateCw` | Повторный запуск неудавшегося шага |
| **Cancel / Cancelling**| Кнопка «Остановить генерацию», плавный откат незавершенного ответа | Немедленный сигнал прерывания в llama.cpp |
| **Recovery / Rollback**| Модальное окно восстановления чекпоинта, кнопка `Ctrl+Alt+Z` | Возврат файлов из локального SQLite-снимка |

---

## 10. Background & Texture

### Фон страницы и окон

```css
/* Основной фон приложения */
body {
  background-color: var(--color-background); /* oklch(0.19 0.018 250) */
  color: var(--color-foreground);             /* oklch(0.93 0.012 240) */
  overflow: hidden;
}

/* Фоновый слой Авроры */
.bg-aurora {
  background-image: var(--gradient-aurora);
}
```

### Текстура микро-точек (Grid Dots)

Для создания ощущения высокоточной инженерной сетки без утомления глаз используется радиальная сетка микро-точек с прозрачностью всего 6%:

```css
.grid-dots {
  background-image: radial-gradient(oklch(0.93 0.02 240 / 6%) 1px, transparent 1px);
  background-size: 22px 22px;
}
```

### Отсутствие агрессивного шума (No Heavy Noise)
В интерфейсе **отсутствует** грубый пленочный шум (film grain) и растровая зернистость, поскольку на мониторах высокого разрешения шум приводит к микро-мерцанию и переутомлению зрения при чтении программного кода. Все градиенты сглажены аппаратным дизерингом GPU.

---

## 11. Composition & Ergonomics

### Плотность интерфейса (Interface Density)
- **Экран приветствия (`SCR-01`) и Мастер настройки (`SCR-03`):** *Spacious / Воздушная* — крупные карточки (padding 24–40px), свободное дыхание элементов, акцент на удобстве первичного выбора.
- **Рабочее пространство IDE (`SCR-02`):** *Compact & Balanced / Высокоэффективная плотная* — максимальный полезный объем отдан коду Monaco Editor (более 65% площади экрана). Отступы в дереве файлов оптимизированы до 6–8px для комфортного обзора глубоких иерархий папок без горизонтального скролла.

### Визуальная иерархия
1. **Главный фокус (Уровень 1):** Редактор кода Monaco (центральная рабочая область) и поле инлайн-генерации `Ctrl+K`.
2. **Вторичный фокус (Уровень 2):** Лента диалога субагента (справа), подсвеченные строки Diff View, кнопки подтверждения изменений (`[ Принять ]`).
3. **Третичный фокус (Уровень 3):** Дерево файлов проекта, вкладки открытых документов, командная строка терминала.
4. **Служебный периметр (Уровень 4):** Статус-бар (нижняя полоса 28px) с аппаратными показателями VRAM/RAM/скорости и Activity Bar (крайняя левая полоса 56px).

### Выравнивание
- **Код и терминал:** Строго левостороннее выравнивание (`left-aligned`) с четкой табуляцией.
- **Числовые метрики:** Моноширинный шрифт, табличное выравнивание по правому краю в столбцах телеметрии.
- **Карточки приветствия и визарда:** Центрированная композиция (`max-w-6xl` и `max-w-4xl`), создающая ощущение сбалансированности и завершенности.

---

## 12. Anti-patterns (Категорические запреты)

В дизайн-системе LocalGhost IDE строго **ЗАПРЕЩЕНО**:

- ❌ **Запрещен чистый черный цвет `#000000`:** Никаких заливок абсолютным нулем. Черный фон вызывает эффект размытия краев белого текста (astigmatic halation) и утомляет глаза. Используется исключительно полуночный сланец `oklch(0.19 0.018 250)` (`#0E141C`).
- ❌ **Запрещен ослепляющий чистый белый цвет `#FFFFFF`:** Текст и светлые элементы используют мягкий полярный оттенок `oklch(0.93 0.012 240)` (`#E1E9EF`).
- ❌ **Запрещены ядовитые кислотные неконтролируемые вспышки:** Все акцентные цвета сбалансированы по светлоте $L \le 0.88$ и хроматичности $C \le 0.17$.
- ❌ **Запрещена подгрузка шрифтов из интернета:** Никаких запросов к внешним CDN в рантайме. Нарушение ломает 100% Offline-First и сетевую изоляцию Air-Gapped Shield.
- ❌ **Запрещены острые 0px углы у интерактивных кнопок и карточек:** Все элементы обязаны использовать радиусы из таблицы (`var(--radius-*)`).
- ❌ **Запрещены операции без мгновенной визуальной обратной связи:** Любое действие пользователя обязано сопровождаться сменой состояния (loading, streaming, pulse-ring, toast).
- ❌ **Запрещены модальные окна, блокирующие чтение кода:** Все диалоги правок агента выполняются инлайн (`Ctrl+K`) либо в боковой панели, не перекрывая контекст исходного файла.

---

## 13. CSS Variables Master Ledger (Сводный реестр токенов)

Ниже приведена полная итоговая таблица всех дизайн-токенов системы для мгновенной интеграции в Tailwind CSS v4 и React-компоненты:

```css
@theme inline {
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
  --radius-2xl: calc(var(--radius) + 8px);
  --radius-3xl: calc(var(--radius) + 12px);
  --radius-4xl: calc(var(--radius) + 16px);

  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);

  --color-violet: var(--violet);
  --color-sun: var(--sun);

  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);

  --font-sans: "Manrope", ui-sans-serif, system-ui, sans-serif;
  --font-display: "Unbounded", "Manrope", sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, monospace;
}

:root {
  /* Базовый радиус */
  --radius: 0.9rem; /* 14.4px */

  /* Основная палитра (OKLCH + расчетный HEX) */
  --background: oklch(0.19 0.018 250);               /* #0E141C - полуночный сланец */
  --foreground: oklch(0.93 0.012 240);               /* #E1E9EF - арктический белый */
  --card: oklch(0.225 0.02 250);                     /* #151D25 - карточки */
  --card-foreground: oklch(0.93 0.012 240);          /* #E1E9EF */
  --popover: oklch(0.24 0.022 250);                  /* #172029 - модалки, поповеры */
  --popover-foreground: oklch(0.93 0.012 240);       /* #E1E9EF */

  /* Фирменные акценты */
  --primary: oklch(0.86 0.15 165);                   /* #5BF0B8 - неоновая мята / аврора */
  --primary-foreground: oklch(0.20 0.03 200);        /* #031A1B - глубокий петрольный */
  --secondary: oklch(0.27 0.022 250);                /* #1E2731 - поверхность табов */
  --secondary-foreground: oklch(0.90 0.01 240);      /* #D8DFE4 */
  --muted: oklch(0.25 0.018 250);                    /* #1B222A - приглушенный */
  --muted-foreground: oklch(0.66 0.025 245);         /* #8694A1 - вторичный текст */
  --accent: oklch(0.78 0.14 35);                     /* #FF9479 - коралловый закат */
  --accent-foreground: oklch(0.20 0.03 30);          /* #22110E */
  --violet: oklch(0.76 0.12 285);                    /* #A9A6FA - фиолетовая аврора */
  --sun: oklch(0.88 0.13 90);                        /* #F9D46B - солнечное золото */
  --destructive: oklch(0.70 0.17 22);                /* #F66C6D - ошибка / удаление */
  --destructive-foreground: oklch(0.98 0 0);         /* #F8F8F8 */

  /* Границы и кольца */
  --border: oklch(0.93 0.02 240 / 8%);               /* rgba(225,233,239,0.08) */
  --input: oklch(0.93 0.02 240 / 12%);               /* rgba(225,233,239,0.12) */
  --ring: oklch(0.86 0.15 165 / 60%);                /* rgba(91,240,184,0.60) */

  /* Сайдбар и Activity Bar */
  --sidebar: oklch(0.17 0.016 250);                  /* #0A1016 - глубокий сайдбар */
  --sidebar-foreground: oklch(0.90 0.01 240);        /* #D8DFE4 */
  --sidebar-primary: oklch(0.86 0.15 165);           /* #5BF0B8 */
  --sidebar-primary-foreground: oklch(0.20 0.03 200);/* #031A1B */
  --sidebar-accent: oklch(0.25 0.02 250);            /* #1A222B */
  --sidebar-accent-foreground: oklch(0.93 0.012 240);/* #E1E9EF */
  --sidebar-border: oklch(0.93 0.02 240 / 7%);

  /* Градиенты и тени */
  --gradient-aurora: radial-gradient(60% 50% at 15% 10%, oklch(0.86 0.15 165 / 18%), transparent 70%),
                     radial-gradient(50% 45% at 90% 20%, oklch(0.76 0.12 285 / 16%), transparent 70%),
                     radial-gradient(55% 50% at 60% 100%, oklch(0.78 0.14 35 / 12%), transparent 70%);
  --gradient-brand: linear-gradient(120deg, var(--primary), var(--violet) 55%, var(--accent));
  --shadow-glow: 0 0 0 1px oklch(0.86 0.15 165 / 25%), 0 10px 40px -10px oklch(0.86 0.15 165 / 35%);
  --shadow-soft: 0 20px 50px -20px oklch(0.05 0.02 250 / 70%);
}
```
