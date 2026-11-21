# [FEAT-SCR08-021-SUB] Движок навигации по символам AST Monaco и алгоритм перехода к строке

> Родительская фича: [← FEAT-SCR08-021 Навигатор символов AST и моментальный переход к строкам](./README.md)  
> Экран интерфейса: [SCR-08: Быстрый поиск файлов и командная палитра](../../Screens/SCR-08-quick-open-palette.md)  

---

## 1. Назначение (Purpose)

Настоящий документ регламентирует извлечение символов синтаксического дерева (AST) из активной модели редактора Monaco, маппинг типов символов, обработку глобального поиска символов `@:` / `#` и алгоритм безопасного позиционирования курсора при переходе по координатам `:строка[:колонка]`.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `editorInstance`: активный экземпляр `monaco.editor.ICodeEditor`.
  - `symbolFilter: string`: фильтр символов после `@`.
  - `coordinateInput: string`: строковые координаты после `:` (например, `"142:15"` или `"84"`).
- **Выходные данные (Outputs):**
  - `symbolsList`: плоский или иерархический список символов с номерами строк.
  - `editorPosition`: перемещение каретки и выделение строки через `editor.setPosition()` и `revealLineInCenter()`.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### ASCII-диаграмма навигации по символам и строкам:
```text
┌───────────────────────────┐
│ Ввод префикса: '@' или ':'│
└─────────────┬─────────────┘
              │
      < Какой префикс? >
       │              │
    ['@' Символ]     [':' Строка]
       │              │
       ▼              ▼
┌──────────────┐ ┌──────────────────────────────────────┐
│ Monaco AST / │ │ Парсинг: lineRegex = /^(\d+)(?::(\d+))?$/│
│ getDocument  │ └──────────────────┬───────────────────┘
│ Symbols()    │                    │
└──────┬───────┘                    ▼
       │                 < 1 ≤ line ≤ maxLines? >
       │                  │                    │
       │                [нет]                 [да]
       │                  │                    ▼
       │                  │        ┌────────────────────────────┐
       │                  │        │ Извлечение 3 строк кода:   │
       │                  │        │ targetLine - 1, line, + 1  │
       │                  │        └───────────┬────────────────┘
       │                  ▼                    │
       │         ┌──────────────────┐          │
       │         │ Ошибка диапазона │          │
       │         │ "Строка > N"     │          │
       │         └──────────────────┘          │
       │                                       │
       ▼                                       ▼
┌──────────────────────────────┐   ┌────────────────────────────┐
│ Виртуализированный список    │   │ Живой превью-бокс в SCR-08 │
│ [🟨 func] [🟩 interface]     │   │ со строкой и маркером ▶    │
└──────────────┬───────────────┘   └───────────┬────────────────┘
               │                               │
               └───────────────┬───────────────┘
                               │ Нажатие Enter
                               ▼
                 ┌───────────────────────────┐
                 │ Monaco Editor:            │
                 │ 1. setPosition(line, col) │
                 │ 2. revealLineInCenter()   │
                 │ 3. Закрытие оверлея SCR-08│
                 └───────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и маппинг символов

### 1. Таблица иконок типов символов Monaco:
```text
┌────────────────────────┬─────────────┬──────────────┬────────────────────────────┐
│ Тип символа AST        │ Иконка      │ Цвет бейджа  │ Пример отображения         │
├────────────────────────┼─────────────┼──────────────┼────────────────────────────┤
│ Function / Method      │ 🟨 [Func]   │ Желтый       │ function calculateMargin() │
│ Interface / Type       │ 🟩 [Type]   │ Зеленый      │ interface MarginConfig     │
│ Class / Struct         │ 🟪 [Class]  │ Фиолетовый   │ class CostCalculator       │
│ Variable / Constant    │ 🟦 [Const]  │ Синий        │ const TAX_RATE = 0.20      │
│ Property / Field       │ 🟧 [Prop]   │ Оранжевый    │ public items: Item[]       │
│ Enum                   │ 🟫 [Enum]   │ Коричневый   │ enum OrderStatus           │
└────────────────────────┴─────────────┴──────────────┴────────────────────────────┘
```

### 2. Алгоритм парсинга координат строки:
```typescript
export function parseLineCoordinate(input: string, maxLines: number): { line: number; col: number; isValid: boolean } {
  const match = input.match(/^:?(\d+)(?::(\d+))?$/);
  if (!match) return { line: 1, col: 1, isValid: false };

  const parsedLine = parseInt(match[1], 10);
  const parsedCol = match[2] ? parseInt(match[2], 10) : 1;

  const validLine = Math.min(Math.max(1, parsedLine), maxLines);
  return {
    line: validLine,
    col: Math.max(1, parsedCol),
    isValid: parsedLine >= 1 && parsedLine <= maxLines
  };
}
```

---

## 5. Схемы данных и контракты DTO (TypeScript)

```typescript
export interface DocumentSymbolItem {
  name: string;
  detail: string;
  kind: 'function' | 'interface' | 'class' | 'variable' | 'property' | 'enum';
  range: {
    startLineNumber: number;
    startColumn: number;
    endLineNumber: number;
    endColumn: number;
  };
  selectionRange: {
    startLineNumber: number;
    startColumn: number;
  };
}

export interface LinePreviewSnippet {
  targetLine: number;
  targetColumn: number;
  totalLines: number;
  lines: Array<{
    lineNumber: number;
    content: string;
    isTarget: boolean;
  }>;
}
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Ошибка | Причина | Реакция системы | Сценарий восстановления |
|---|---|---|---|
| `NO_ACTIVE_EDITOR` | Пользователь нажал `Ctrl+G`, находясь на стартовом экране SCR-01 | Переход к строке блокируется | Оверлей сообщает: *«Откройте файл в редакторе для перехода к строке»* |
| `FILE_TOO_LARGE_FOR_AST` | Размер файла превышает 2 МБ | Полный AST-парсинг отключается | Переключение на легковесный regex-сканер экспортов; оверлей сообщает: *«Упрощенный режим символов для файла > 2 МБ»* |
| `PARSER_TIMEOUT` | Файл содержит синтаксические ошибки или генерирует циклический AST | Fallback на построчный regex-парсер | Извлечение функций по регулярным выражениям `export function / const` |
| `NEGATIVE_LINE_NUMBER` | Пользователь ввел `:-5` | Число принудительно приводится к строке `1` | Индикатор ошибки формата ввода |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Минифицированные файлы из одной строки в 100 КБ):** При вводе `:1` превью строки усекается до первых 120 символов с многоточием во избежание зависания интерфейса.
- **Кейс 2 (Символы с одинаковыми именами):** Если в файле перегружены функции или методы интерфейса, в скобках выводится номер строки: `calculateMargin (стр. 84)` и `calculateMargin (стр. 120)`.
- **Кейс 3 (Файлы размером более 2 МБ):** Для защиты производительности CPU/UI файлы $>2$ МБ не передаются в дерево синтаксического разбора (AST Tree-Sitter); построчный переход по номеру `:line:col` работает без ограничений, а список `@` извлекает только верхнеуровневые декларации.
