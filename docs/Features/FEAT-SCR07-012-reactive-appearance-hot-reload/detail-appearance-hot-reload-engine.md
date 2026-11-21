# [FEAT-SCR07-012-SUB] Детальная архитектура реактивного Hot-Reload и моста Monaco Editor

> Родительская фича: [← FEAT-SCR07-012: Реактивный Hot-Reload и движок внешнего вида](./README.md)

---

## 1. Назначение (Purpose)

Настоящий документ описывает архитектурный механизм горячего переключения тем оформления, CSS-переменных дизайн-системы Serene UI и динамической инъекции опций форматирования/типографики в инстансы Monaco Editor и xterm.js без вызова тяжелых хуков жизненного цикла React и без перезагрузки Tauri-окна.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `themeId`: Идентификатор темы (`'localghost-dark' | 'oled-black' | 'cyberpunk-neon'`).
  - `editorTypography`: `{ fontFamily: string, fontSize: number, lineHeight: number, fontLigatures: boolean }`.
  - `editorLayout`: `{ tabSize: 2 | 4, insertSpaces: boolean, wordWrap: 'on' | 'off', minimap: boolean }`.
  - `uiScale`: Числовой коэффициент масштабирования (`1.0 | 1.1 | 1.25`).
- **Выходные данные (Outputs):**
  - DOM Mutation: Мутация атрибута `data-theme` на элементе `<html>` и пересчет CSS-переменных `:root`.
  - Monaco Event: Вызов `monaco.editor.remeasureFonts()` и `editor.updateOptions()`.
  - Terminal Event: Обновление `terminal.options.theme` и `terminal.options.fontFamily`.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий применения визуальных настроек:
1. **Событие UI:** Пользователь передвигает ползунок размера шрифта или выбирает другую тему в SCR-07.
2. **Локальный превью-сниппет:** Внутренний мини-инстанс Monaco в карточке настроек обновляется за <2 мс.
3. **Обновление стора:** Мутация Zustand-стора `useThemeStore` и `useEditorSettingsStore`.
4. **Инъекция в DOM:**
   - Если изменена тема: обновляются переменные `--bg-primary`, `--accent-primary`, `--border-subtle`.
   - Если изменен масштаб: мутирует `--ui-zoom` на корневом контейнере.
5. **Рассылка в Monaco:** Через внутреннюю шину событий `themeBridge.emit('update-options')` все открытые редакторы кода (включая Diff View и инлайн-промпт `Ctrl+K`) синхронизируют параметры.

### ASCII-диаграмма реактивного Hot-Reload:
```text
┌──────────────────────────────────────────────┐
│ Элемент управления SCR-07                    │
│ (Слайдер шрифта / Селектор темы / Лигатуры)  │
└──────────────────────┬───────────────────────┘
                       │
                       ▼
       ┌───────────────────────────────┐
       │ ⚡ Zustand Reactive Dispatch   │
       │ (Без ререндера тяжелых веток) │
       └───────────────┬───────────────┘
                       │
           ┌───────────┴───────────┐
           ▼                       ▼
┌─────────────────────┐ ┌───────────────────────────┐
│ 🎨 CSS Root Mutator │ │ ⌨ Monaco Theme Bridge     │
│ documentElement.set │ │ monaco.editor.updateOpt() │
└──────────┬──────────┘ └─────────────┬─────────────┘
           │                          │
           ▼                          ▼
┌─────────────────────┐ ┌───────────────────────────┐
│ 🪟 Весь UI IDE:     │ │ 📄 Все активные редакторы:│
│ Панели, сайдбар,    │ │ Main Monaco, Split Diff,  │
│ кнопки, статус-бар  │ │ Inline Prompt Ctrl+K      │
│ (Время: < 3 мс)     │ │ (Время: < 8 мс)           │
└─────────────────────┘ └───────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и алгоритмы (Detailed Rules)

### 4.1. Карта CSS-токенов дизайн-системы (Tokens Contract)
| CSS-переменная | LocalGhost Dark (Дефолт) | OLED Pure Black | Cyberpunk Neon |
|---|---|---|---|
| `--bg-app` | `#0F1117` | `#000000` | `#0B0E14` |
| `--bg-panel` | `#161922` | `#080808` | `#121622` |
| `--accent-primary` | `#3B82F6` (Electric Blue) | `#38BDF8` (Sky) | `#06B6D4` (Cyan) |
| `--accent-success` | `#10B981` (Emerald) | `#10B981` | `#00FF66` |
| `--border-subtle` | `rgba(255,255,255,0.08)` | `rgba(255,255,255,0.12)` | `rgba(6,182,212,0.2)` |

### 4.2. Алгоритм плавной перерисовки Monaco
При смене семейств шрифта браузеру может потребоваться несколько миллисекунд для загрузки глифов. Алгоритм:
1. Выполнить `document.fonts.load(fontSpec)`.
2. После разрешения промиса вызвать `monaco.editor.remeasureFonts()`.
3. Применить `fontFamily` к опциям редактора, предотвращая временное «наползание» символов друг на друга.

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### TypeScript интерфейс конфигурации темы и редактора:
```typescript
export interface EditorAppearanceConfig {
  theme: 'localghost-dark' | 'oled-black' | 'cyberpunk-neon';
  fontFamily: string;
  fontSize: number;       // min: 10, max: 24, default: 14
  lineHeight: number;     // min: 1.2, max: 2.0, step: 0.05, default: 1.55
  fontLigatures: boolean; // default: true
  tabSize: 2 | 4;         // default: 2
  insertSpaces: boolean;  // default: true
  wordWrap: 'on' | 'off' | 'wordWrapColumn';
  minimap: {
    enabled: boolean;
    side: 'right' | 'left';
  };
  bracketPairColorization: boolean;
}

export interface LivePreviewState {
  sampleCode: string;
  isLigatureActive: boolean;
  computedLineHeightPx: number;
}
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код / Тип ошибки | Причина возникновения | Реакция системы / UI | Сценарий восстановления |
|---|---|---|---|
| `FONT_LOAD_TIMEOUT` | Указан сетевой или поврежденный локальный шрифт | Локальный fallback на `Consolas` | Monaco автоматически использует monospace |
| `INVALID_FONT_SIZE` | Пользователь ввел через JSON значение < 8 или > 48 | Валидатор отсекает значение | Сброс к безопасному значению по умолчанию (14px) |
| `HIGH_DPI_BLUR` | Сбой рендеринга canvas в миникарте Monaco на 4K | Пересчет `devicePixelRatio` | Принудительный `layout()` инстанса редактора |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Смена темы во время активного инлайн-промпта Ctrl+K):** Оверлей не закрывается и не теряет введенный пользователем текст; его фон и границы плавно меняют стили вместе с базовым окном.
- **Кейс 2 (Редактирование параметров в сплит-диффе):** Обе панели (левая «Было» и правая «Стало») синхронно обновляют размер шрифта и высоту строки без рассинхронизации скролла.
