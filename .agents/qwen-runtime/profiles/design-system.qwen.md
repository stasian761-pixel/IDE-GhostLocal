# SKILL: design-system
TRIGGER: >-

## INSTRUCTIONS
# Мастер-скилл: Дизайн-система «Bright & Balanced Dark» (LocalGhost IDE)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE
> **Статус:** Обязательный нормативный стандарт интерфейса (Road Map 3.0 / UI Contract)
> **Команды вызова:** `/ui`, `/design`
> **Смежные регламенты:** [`Rules/05-ui-design-ergonomics-rules.md`](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md), [`Rules/06-typescript-tauri-desktop-rules.md`](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md)
> **Дизайн-прототип:** [`docs/Design/bright-balanced-design-main/`](file:///k:/New%20project%20IDE/docs/Design/bright-balanced-design-main/)

## 1. Фундаментальные принципы визуальной системы

Интерфейс LocalGhost IDE спроектирован для многочасовой продуктивной работы программиста в условиях локального инференса.

### 1.1. Цветовая палитра OKLCH
| Роль | CSS-токен | Значение OKLCH | HEX-эквивалент | Назначение |
| :--- | :--- | :--- | :--- | :--- |
| **Background** | `--background` | `oklch(0.19 0.018 250)` | `#0E141C` | Основной фон окон и рабочих зон |
| **Primary (Мята)** | `--primary` | `oklch(0.86 0.15 165)` | `#5BF0B8` | Главные кнопки CTA, активные тумблеры, статус Shield |
| **Foreground** | `--foreground` | `oklch(0.93 0.012 240)` | `#E1E9EF` | Основной текст, заголовки, активный код |
| **Card / Panel** | `--card` | `oklch(0.225 0.02 250)` | `#151D25` | Боковые панели, карточки, диалоговые окна |
| **Muted** | `--muted` | `oklch(0.30 0.015 245)` | `#1F2A35` | Вторичные поверхности, рамки инпутов |
| **Accent (Violet)** | `--accent` | `oklch(0.72 0.19 290)` | `#9B77F5` | Hover-эффекты, фокус, стриминг токенов AI |
| **Destructive** | `--destructive` | `oklch(0.65 0.22 25)` | `#F05050` | Ошибки, алерты VRAM OOM, откат чекпоинтов |

> [!CAUTION]
> **Категорические запреты:**
> 1. **Запрещен чистый черный `#000000`** — вызывает визуальное утомление и размытие на OLED/IPS дисплеях.
> 2. **Запрещен чистый белый `#FFFFFF`** для сплошного текста — использовать `--foreground` (`#E1E9EF`).
> 3. Запрещен произвольный хардкод HEX-цветов — строго CSS-классы Tailwind на основе CSS-переменных.

## 2. Типографика и шрифтовой стек

Шрифты подключены **строго локально** через `@font-face` (запрещены ссылки на Google Fonts CDN):
- **`Unbounded` (`font-display`):** Главные заголовки, логотип GhostMark, бейджи статуса Shield и Auto-Tuner.
- **`JetBrains Mono` (`font-mono`):** Код в Monaco Editor, строки терминала xterm, хэши Git/SHA-256, пути к файлам.
- **`Inter` (`font-sans`):** Тексты интерфейса, подписи полей, кнопки, тултипы и уведомления toast.

## 3. Матрица обязательных состояний UI

Любой интерактивный компонент обязан поддерживать полный набор состояний:
- `idle`: готов к работе, курсор мигает.
- `loading`: спиннер или скелетон при асинхронных IPC-операциях.

[TRUNCATED_FOR_QWEN_BUDGET: Read references/ on demand via read_file.]
