# Design System

## 1. Visual Identity

### Style Keyword
<!-- Один-два термина, которые мгновенно передают стилистику -->
<!-- Примеры: glassmorphism, neumorphism, brutalism, flat, material, retro-futurism, dark minimal, bento -->

**Стиль:** ...

### Tone
<!-- 5–7 прилагательных, которые описывают визуальный стиль -->

**Этот интерфейс выглядит как:** ...

**Этот интерфейс НЕ выглядит как:** ...

### Общая атмосфера
<!-- Краткое описание общего ощущения от интерфейса: тёмный/светлый, плотный/воздушный, строгий/живой и т.д. -->

---

## 2. Color Palette

### Base Colors

| Роль         | Переменная           | HEX       | Описание применения                    |
|--------------|----------------------|-----------|----------------------------------------|
| Primary      | `--color-primary`    | `#______` | Акцентные кнопки, ключевые элементы    |
| Background   | `--color-bg`         | `#______` | Основной фон страницы                  |
| Surface      | `--color-surface`    | `#______` | Карточки, панели, модалки              |
| Surface Alt  | `--color-surface-alt`| `#______` | Вложенные поверхности, hover-состояния |
| Border       | `--color-border`     | `#______` | Обводки, разделители                   |
| Text         | `--color-text`       | `#______` | Основной текст                         |
| Text Muted   | `--color-text-muted` | `#______` | Второстепенный текст, плейсхолдеры     |

### Semantic Colors

| Роль     | HEX       | Применение              |
|----------|-----------|-------------------------|
| Success  | `#______` | Успешные действия        |
| Warning  | `#______` | Предупреждения           |
| Danger   | `#______` | Ошибки, удаление         |
| Info     | `#______` | Нейтральные уведомления  |

### Градиенты
<!-- Если используются. Описать направление, цвета, где применяются -->

```
Gradient Primary: linear-gradient(135deg, #______ 0%, #______ 100%)
Применение: ...
```

---

## 3. Typography

### Шрифты

| Роль        | Семейство | Подключение        |
|-------------|-----------|--------------------|
| Основной    | `______`  | Google Fonts / CDN |
| Дополнительный (если есть) | `______` | ... |
| Монospace (код) | `______` | ... |

### Type Scale

| Уровень   | Размер   | Weight | Line-height | Letter-spacing | Применение              |
|-----------|----------|--------|-------------|----------------|-------------------------|
| Display   | `__px`   | `___`  | `___`       | `___`          | Крупные заголовки-герои |
| H1        | `__px`   | `___`  | `___`       | `___`          | Заголовки страниц       |
| H2        | `__px`   | `___`  | `___`       | `___`          | Заголовки секций        |
| H3        | `__px`   | `___`  | `___`       | `___`          | Заголовки блоков        |
| Body L    | `__px`   | `___`  | `___`       | `___`          | Основной текст          |
| Body M    | `__px`   | `___`  | `___`       | `___`          | Вторичный текст         |
| Caption   | `__px`   | `___`  | `___`       | `___`          | Подписи, метки          |
| Code      | `__px`   | `___`  | `___`       | `___`          | Код, технические данные |

### Правила типографики
- ...

---

## 4. Spacing & Layout

### Базовая единица сетки
`__ px` (все отступы кратны этому значению)

### Spacing Scale

| Токен   | Значение | Применение                        |
|---------|----------|-----------------------------------|
| `xs`    | `__px`   | Между иконкой и текстом           |
| `sm`    | `__px`   | Внутри компактных компонентов     |
| `md`    | `__px`   | Стандартный padding компонентов   |
| `lg`    | `__px`   | Между блоками внутри секции       |
| `xl`    | `__px`   | Между секциями                    |
| `2xl`   | `__px`   | Крупные отступы, отступы страницы |

### Layout

```
Max content width:  ____px
Page padding (desktop): ____px
Page padding (mobile):  ____px
```

### Breakpoints

| Название | Min-width | Описание         |
|----------|-----------|------------------|
| Mobile   | `0px`     | ...              |
| Tablet   | `____px`  | ...              |
| Desktop  | `____px`  | ...              |

---

## 5. Shape & Elevation

### Border Radius

| Токен  | Значение | Применение                 |
|--------|----------|----------------------------|
| `sm`   | `__px`   | Бейджи, теги, чипы         |
| `md`   | `__px`   | Кнопки, инпуты             |
| `lg`   | `__px`   | Карточки, модалки          |
| `full` | `9999px` | Пилюли, аватары            |

### Shadows / Elevation
<!-- Описать, используются ли тени, и если да — в каком виде (box-shadow, glow, border вместо тени) -->

```
Surface shadow:  ...
Elevated shadow: ...
Glow (если есть): ...
```

---

## 6. Iconography

- **Библиотека:** ...
- **Размеры:** ... (например, 16px / 20px / 24px)
- **Стиль:** outline / solid / duotone
- **Цвет иконок:** наследует текст / фиксированный

---

## 7. Motion & Animation

### Принципы
<!-- Быстрый и функциональный? Плавный и кинематографичный? Минимальный? -->

### Базовые параметры

```
Duration short:   ____ms  — hover, маленькие состояния
Duration medium:  ____ms  — появление элементов, раскрытие
Duration long:    ____ms  — переходы между экранами

Easing default:   cubic-bezier(...)
Easing enter:     cubic-bezier(...)
Easing exit:      cubic-bezier(...)
```

### Паттерны анимаций
- Появление элементов: ...
- Hover-эффекты: ...
- Переходы между страницами: ...
- Загрузка (skeleton/spinner): ...

---

## 8. Components

### Button

```
Variants: Primary | Secondary | Ghost | Danger | Link

Primary:
  background: var(--color-primary)
  color: #______
  border-radius: var(--radius-md)
  padding: __px __px
  font: ______

  :hover  → ...
  :active → ...
  :disabled → opacity: 0.4, cursor: not-allowed

Secondary: ...
Ghost: ...
```

### Input / Textarea

```
border: 1px solid var(--color-border)
border-radius: var(--radius-md)
padding: __px __px
background: var(--color-surface)
color: var(--color-text)

:focus → border-color: var(--color-primary), outline: none
:error → border-color: var(--color-danger)

Placeholder color: var(--color-text-muted)
```

### Card

```
background: var(--color-surface)
border: 1px solid var(--color-border)
border-radius: var(--radius-lg)
padding: __px

Variants: Default | Elevated | Interactive (hover-эффект)
```

### Badge / Tag

```
Variants: Default | Success | Warning | Danger | Info

Размер: font __ px, padding __ __ px, border-radius: var(--radius-sm)
```

### Navigation

```
Тип: Top bar / Sidebar / Bottom bar
Высота / Ширина: ____px
Фон: ...
Активный элемент: ...
```

### Modal / Dialog

```
Overlay: background rgba(0,0,0, __), backdrop-filter: blur(__px)
Container: border-radius: var(--radius-lg), max-width: ____px
Анимация появления: ...
```

### Toast / Notification

```
Позиция: top-right / bottom-center / ...
Варианты: Success | Error | Info | Warning
Автозакрытие: ____ms
```

---

## 9. States & Feedback

| Состояние    | Визуальное решение                        |
|--------------|-------------------------------------------|
| Loading      | ...                                       |
| Empty state  | ...                                       |
| Error state  | ...                                       |
| Success      | ...                                       |
| Disabled     | opacity: 0.4, cursor: not-allowed         |
| Skeleton     | ...                                       |

---

## 10. Background & Texture

### Фон страницы

```
Тип: solid / gradient / noise / mesh-gradient / паттерн
Цвет / описание: ...
```

### Градиентные акценты
<!-- Декоративные градиентные пятна, glow-эффекты на фоне -->

```
Элемент 1: ...  (цвет, позиция, размер, blur, opacity)
Элемент 2: ...
```

### Текстуры

```
Шум (grain):         да / нет,  opacity: __%,  blend-mode: ...
Зернистость (film):  да / нет,  ...
```

### Декоративные элементы

```
Геометрические фигуры:   да / нет — описание
Линии / сетка (grid):    да / нет — описание
Блобы / органика:        да / нет — описание
Иллюстрации / паттерны:  да / нет — описание
```

---

## 11. Composition

### Плотность интерфейса

```
Стиль: compact / balanced / spacious
Описание: ...
```

### Визуальная иерархия

```
Главный акцент на странице: ...
Второстепенные элементы:    ...
Третичные / служебные:      ...
```

### Выравнивание

```
Общий принцип: left-aligned / centered / mixed
Заголовки:     ...
Контент:       ...
CTA-блоки:     ...
```

### Акцентные зоны
<!-- Какие области страницы намеренно выделяются: hero, sidebar, CTA-секция и т.д. -->

```
- ...
- ...
```

### Сетка (Grid)

```
Колонки (desktop): __
Колонки (tablet):  __
Колонки (mobile):  __
Gutter:            __px
```

---

## 12. Anti-patterns

<!-- Явный список того, чего делать нельзя -->

- ❌ ...
- ❌ ...
- ❌ ...

---

## 13. CSS Variables (сводная таблица)

```css
:root {
  /* Colors */
  --color-primary:    #______;
  --color-bg:         #______;
  --color-surface:    #______;
  --color-surface-alt:#______;
  --color-border:     #______;
  --color-text:       #______;
  --color-text-muted: #______;

  /* Semantic */
  --color-success:    #______;
  --color-warning:    #______;
  --color-danger:     #______;
  --color-info:       #______;

  /* Radius */
  --radius-sm:  __px;
  --radius-md:  __px;
  --radius-lg:  __px;
  --radius-full: 9999px;

  /* Spacing */
  --space-xs:  __px;
  --space-sm:  __px;
  --space-md:  __px;
  --space-lg:  __px;
  --space-xl:  __px;
  --space-2xl: __px;

  /* Typography */
  --font-main:  '______', sans-serif;
  --font-mono:  '______', monospace;

  /* Motion */
  --duration-short:  ____ms;
  --duration-medium: ____ms;
  --easing-default:  cubic-bezier(...);
}
```
