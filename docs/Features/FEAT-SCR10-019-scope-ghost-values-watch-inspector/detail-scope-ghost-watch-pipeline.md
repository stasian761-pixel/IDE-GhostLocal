# [FEAT-SCR10-019-SUB] Пайплайн инспекции областей видимости, Ghost Values и Watch-выражений

> Родительская фича: [← FEAT-SCR10-019: Инспектор переменных Scope, инлайн-значений и Watch-выражений](./README.md)

---

## 1. Назначение (Purpose)
Детальная техническая спецификация архитектуры извлечения данных из памяти отлаживаемого процесса, ленивой подгрузки иерархических деревьев переменных (Local, Closure, Global), алгоритма рендеринга инлайн-значений (Ghost Values) в Monaco Editor и асинхронного движка вычисления Watch-выражений для экрана [SCR-10](../../Screens/SCR-10-debugger-gui.md).

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - Идентификатор фрейма стека вызовов `frameId` из [FEAT-SCR10-020](../FEAT-SCR10-020-call-stack-thread-navigator/README.md).
  - Список пользовательских выражений в секции Watch (строковые формулы).
  - Координаты курсора мыши в Monaco Editor для события Hover.
- **Выходные данные (Outputs):**
  - Персистентное сохранение Watch-выражений в таблицу `debug_watch_expressions` базы `<project_root>\.localghost\project.db` (DDL 08) с сохранением порядка сортировки и последних значений.
  - Виртуализированное дерево переменных в React-панели Scope.
  - Коллекция инлайн-контентных виджетов Monaco Editor с текстом `/* Ghost Value */`.
  - Всплывающее окно `HoverInspector` с интерактивным просмотром свойств.

---

## 3. Сквозной флоу извлечения данных и инлайн-рендеринга

### Пошаговый сценарий при паузе выполнения:
1. **Запрос областей видимости:** После остановки потока отправляется DAP-запрос `scopes({ frameId })`.
2. **Получение Scope References:** Адаптер возвращает идентификаторы областей (например, `variablesReference: 1001` для Local).
3. **Пакетный запрос верхнего уровня:** Запрашиваются переменные первого уровня (`variables({ variablesReference: 1001 })`).
4. **Формирование Ghost Values:**
   - Парсер сопоставляет имена переменных с идентификаторами в текущей строке кода Monaco Editor.
   - Формируется строка превью: `cost = 320.00 | sum = 1560.50`.
   - В Monaco внедряется `ContentWidget` с правым выравниванием.
5. **Параллельное вычисление Watch:** Запускаются независимые запросы `evaluate({ expression, frameId })` для каждого элемента Watch-листа.
6. **Ленивое раскрытие узлов:** При клике пользователя на стрелочку объекта `recipe` отправляется точечный запрос `variables({ variablesReference: recipe.variablesReference })`.

### ASCII-диаграмма пайплайна Scope, Ghost Values и Watch:
```text
┌────────────────────────────────────────────────────────┐
│ DAP Event: `stopped` -> Получен `frameId` (Ln 42)      │
└───────────────────────────┬────────────────────────────┘
                            │
              ┌─────────────┴─────────────┐
              ▼                           ▼
┌───────────────────────────┐ ┌───────────────────────────┐
│ DAP Request: `scopes`     │ │ Параллельный Watch-пул    │
│ Получение дескрипторов:   │ │ DAP Request: `evaluate`   │
│ Local / Closure / Global  │ │ Для каждого выражения     │
└─────────────┬─────────────┘ └───────────┬───────────────┘
              │                           │
              ▼                           ▼
┌───────────────────────────┐ ┌───────────────────────────┐
│ DAP Request: `variables`  │ │ Обновление значений Watch │
│ Загрузка 1-го уровня Local│ │ в боковой панели SCR-10   │
└─────────────┬─────────────┘ └───────────────────────────┘
              │
              ├───────────────────────────┐
              ▼                           ▼
┌───────────────────────────┐ ┌───────────────────────────┐
│ Построение Scope Tree:    │ │ Сопоставление с кодом Ln: │
│ Реактивное дерево в левой │ │ Рендеринг Ghost Values    │
│ панели отладчика SCR-10   │ │ прямо в Monaco Editor     │
└───────────────────────────┘ └───────────────────────────┘
```

---

## 4. Спецификация контрактов и моделей данных (TypeScript)

### Модель переменной отладчика:
```typescript
export interface DapVariable {
  readonly name: string;
  readonly value: string;
  readonly type?: string;
  readonly variablesReference: number; // > 0 если объект или массив
  readonly namedVariables?: number;
  readonly indexedVariables?: number;
  readonly evaluateName?: string;
  readonly memoryReference?: string;
}

export interface DapScopeDescriptor {
  readonly name: 'Local' | 'Closure' | 'Global' | string;
  readonly variablesReference: number;
  readonly expensive: boolean;
  readonly source?: { name: string; path: string };
  readonly line?: number;
}
```

### Модель элемента отслеживания (Watch Expression):
```typescript
export interface WatchExpressionItem {
  readonly id: string;
  readonly expression: string;
  readonly value: string | null;
  readonly type?: string;
  readonly isEvaluating: boolean;
  readonly hasError: boolean;
  readonly errorMessage?: string;
}
```

---

## 5. Алгоритм постраничной загрузки массивов и защита от зацикливания

1. **Пейджинг больших коллекций:** Если свойство `indexedVariables > 100`, дерево не загружает весь массив сразу, а формирует виртуальные узлы диапазонов `[0..99]`, `[100..199]`. Это исключает передачу мегабайтных JSON по каналу IPC и зависание UI.
2. **Безопасная инспекция функций с побочными эффектами:** При наведении курсора (Hover) и вычислении свойств выражения оцениваются исключительно в режиме чтения памяти без исполнения мутирующих методов.
3. **Редактирование в рантайме:** При вводе нового значения числа вызывается `setVariable({ variablesReference, name, value })`. При успехе вызывается принудительное обновление Ghost Values и Watch-списка.
