# Регламент 05: UI/UX и дизайн-система «Bright & Balanced Dark»

> **Статус:** ✅ Обязательный нормативный стандарт (Road Map 3.0 / Gate C1 / UI Design Contract)  
> **Проект:** LocalGhost IDE  
> **Смежные документы:**  
> - 🎨 [DESIGN_SYSTEM.md](file:///k:/New%20project%20IDE/docs/Design/DESIGN_SYSTEM.md) — Полная дизайн-спецификация  
> - 🖥️ [Screens README.md](file:///k:/New%20project%20IDE/docs/Screens/README.md) — Реестр 13 экранов (SCR-01..SCR-13)  
> - 📐 [bright-balanced-design-main/](file:///k:/New%20project%20IDE/docs/Design/bright-balanced-design-main) — Lovable Design Prototype

---

## 1. Визуальная идентичность — Цветовая палитра OKLCH

| Роль | CSS-переменная | OKLCH | HEX | Применение |
| :--- | :--- | :--- | :--- | :--- |
| **Background** | `--background` | `oklch(0.19 0.018 250)` | `#0E141C` | Основной фон всего приложения |
| **Primary (Мята)** | `--primary` | `oklch(0.86 0.15 165)` | `#5BF0B8` | CTA кнопки, активные состояния, Shield |
| **Foreground** | `--foreground` | `oklch(0.93 0.012 240)` | `#E1E9EF` | Основной текст, заголовки |
| **Card** | `--card` | `oklch(0.225 0.02 250)` | `#151D25` | Карточки, панели, виджеты |
| **Muted** | `--muted` | `oklch(0.30 0.015 245)` | `#1F2A35` | Вторичные поверхности |
| **Accent (Violet)** | `--accent` | `oklch(0.72 0.19 290)` | `#9B77F5` | Hover, фокус, стриминг AI |
| **Destructive** | `--destructive` | `oklch(0.65 0.22 25)` | `#F05050` | Ошибки, откат, Shield Alert |

### 1.1. Запреты цвета
- **Категорически запрещен `#000000`** — вызывает гало и размытие на IPS/OLED при многочасовой работе.
- **Категорически запрещен `#FFFFFF`** как основной цвет текста — использовать `--foreground` (`#E1E9EF`).
- Произвольные HEX-значения вне палитры запрещены. Только CSS-переменные.

### 1.2. Типографика
- **`Unbounded`** (`font-display`): заголовки окон, логотип GhostMark, статус Shield.
- **`JetBrains Mono`** (`font-mono`): весь код в Monaco, терминал xterm, имена файлов, хэши git.
- **`Inter`** (`font-sans`): интерфейсные тексты, лейблы, кнопки, toast-сообщения.
- Шрифты подключаются как **`@font-face` локально**, не через Google Fonts CDN.

---

## 2. Матрица состояний UI (Обязательная полнота)

Каждый интерактивный компонент поддерживает полный набор состояний:

| Состояние | Описание | Пример |
| :--- | :--- | :--- |
| `idle` | Готов к взаимодействию | Редактор открыт, курсор мигает |
| `loading` | Асинхронная операция | Загрузка модели, открытие проекта |
| `streaming` | Получение потоковых данных | Генерация кода агентом (SSE) |
| `success` | Операция завершена | Чекпоинт создан, тесты прошли |
| `error` | Ошибка с recovery-действием | VRAM OOM, Shield Alert |
| `empty` | Список/результат пуст | Нет файлов, нет истории |
| `disabled` | Недоступно | Git Push без remote URL |
| `cancelled` | Прервано пользователем | Остановка генерации `Escape` |

> [!IMPORTANT]
> Кнопка, ничего не делающая при нажатии, или молча поглощающая ошибку без Toast-уведомления, является критическим дефектом Gate.

---

## 3. Правила виртуализации и производительности

**Виртуализация 60 FPS:** Все списки с потенциально > 100 элементами **обязаны** использовать `@tanstack/react-virtual`:
- Дерево файлов проекта (Explorer).
- Quick Open / Command Palette (`Ctrl+P`, `Ctrl+Shift+P`).
- Таймлайн чекпоинтов.
- Граф коммитов Git.
- История диалога чата с субагентом.

Монтирование полного дерева из 10 000+ узлов в DOM без виртуализации — **критический дефект**.

---

## 4. Правила Monaco Editor

1. **Запрет замены Monaco:** `@monaco-editor/react ^4.6.0` — единственный авторизованный редактор. Замена на CodeMirror, Ace или `<textarea>` требует ADR.
2. **DiffEditor:** Используется строго для Checkpoint View и приемки diff от субагента (`renderSideBySide: true`).
3. **Ghost Values (Inline Suggestions):** Инлайн-подсказки от AI (`Ctrl+K`) — через Decoration API Monaco, цвет `--muted-foreground`, принятие клавишей `Tab`.
4. **Тема:** Кастомная тема `localghost-dark` (OKLCH токены), шрифт `JetBrains Mono`.

---

## 5. Правила xterm.js терминала

1. **WebGL-рендер:** `@xterm/addon-webgl` обязателен (аппаратное ускорение на RX 580).
2. **Автоподгонка:** `fitAddon.fit()` вызывается при каждом изменении размера панели (`ResizeObserver`).
3. **Запрет эмуляции на JS:** PTY-соединение — строго через Rust `portable-pty` → Tauri IPC → xterm.

---

## 6. Glassmorphism и визуальные эффекты

1. **Backdrop Blur:** Плавающие панели (контекстные меню, overlay Quick Open) — `backdrop-blur-[16px]` с `bg-card/80`.
2. **Aurora Background:** Три диффузных пятна радиального свечения (`bg-aurora`) + сетка микро-точек 22px (`grid-dots`).
3. **Анимации:** CSS transitions (`transition-all duration-200 ease-out`). Тяжелые JS-анимации в main thread запрещены.

---

## 7. Критерии приемки

- [ ] Нет хардкода `#000000`, `#FFFFFF` или произвольных HEX в коде.
- [ ] Все цвета через CSS-переменные (`bg-background`, `text-primary`, etc.).
- [ ] Компонент поддерживает минимум 5 состояний матрицы.
- [ ] Список > 100 элементов использует `@tanstack/react-virtual`.
- [ ] Monaco — тема `localghost-dark`, шрифт `JetBrains Mono`.
- [ ] xterm.js подключен с WebGL аддоном.
- [ ] Шрифты подключены через `@font-face` локально.
