# Context7 MCP — Справочник инструментов

Этот справочник описывает нативную интеграцию Context7 через Model Context Protocol (MCP) в Antigravity и других совместимых средах.

---

## 1. Доступные инструменты MCP

MCP-сервер `context7` предоставляет два основных инструмента:

### 1.1 `resolve-library-id`
Преобразует общеупотребительное имя библиотеки в точный Context7 Library ID, готовый для запроса документации.

#### Аргументы:
- `libraryName` *(обязательный, string)*: название библиотеки (например, `expo`, `expo-sqlite`, `react-native`, `zustand`, `drizzle-orm`, `vitest`, `nativewind`, `lucide-react-native`).
- `query` *(обязательный, string)*: контекст задачи пользователя или что именно требуется найти в библиотеке. Контекст повышает точность ранжирования результатов.

#### Возвращаемые поля результата:
- `Title`: человекочитаемое название пакета.
- `Context7-compatible library ID`: идентификатор в формате `/org/project` (например, `/websites/expo_dev`, `/pmndrs/zustand`).
- `Description`: краткое описание проекта.
- `Code Snippets`: количество проиндексированных блоков кода.
- `Source Reputation`: индикатор авторитетности (`High`, `Medium`, `Low`, `Unknown`).
- `Benchmark Score`: показатель качества документации (от 0 до 100).
- `Versions`: перечень доступных версий (при наличии).

#### Стратегия выбора ID:
1. Выбирайте официальные пакеты и репозитории документации (репутация `High`).
2. При наличии нескольких источников отдавайте предпочтение сайтам официальной документации (префикс `/websites/...` или официальная организация разработчиков).
3. При указании конкретной версии приложения используйте версионированный ID формата `/org/project/version`.

---

### 1.2 `query-docs`
Извлекает актуальные разделы документации, сигнатуры функций и рабочие примеры кода по выбранному Library ID.

#### Аргументы:
- `libraryId` *(обязательный, string)*: точный идентификатор, полученный на шаге `resolve-library-id` (например, `/websites/expo_dev` или `/pmndrs/zustand`).
- `query` *(обязательный, string)*: точечный запрос, описывающий тему документации или функцию.
- `language` *(опционально, string)*: язык программирования (`TypeScript`, `JavaScript` и др.) для приоритета соответствующих сниппетов.

#### Структура ответа:
- **Code Snippets:** фрагменты кода с указанием источника URL, названия подраздела и языка подсветки.
- **Info Snippets:** текстовые пояснения, таблицы параметров, предостережения (caveats) и контекст хлебных крошек (breadcrumbs).

---

## 2. Примеры использования в Antigravity

В Antigravity вызов MCP-инструментов осуществляется через функцию `call_mcp_tool`:

### Пример 1: Поиск API SQLite в Expo
```json
{
  "ServerName": "context7",
  "ToolName": "resolve-library-id",
  "Arguments": {
    "libraryName": "expo-sqlite",
    "query": "how to execute transactions and runAsync in expo sqlite"
  }
}
```

После получения `/websites/expo_dev`:
```json
{
  "ServerName": "context7",
  "ToolName": "query-docs",
  "Arguments": {
    "libraryId": "/websites/expo_dev",
    "query": "SQLiteDatabase withExclusiveTransactionAsync and runAsync",
    "language": "TypeScript"
  }
}
```

### Пример 2: Стор Zustand с TypeScript
```json
{
  "ServerName": "context7",
  "ToolName": "resolve-library-id",
  "Arguments": {
    "libraryName": "zustand",
    "query": "typescript slice pattern and create with devtools"
  }
}
```

После получения `/pmndrs/zustand`:
```json
{
  "ServerName": "context7",
  "ToolName": "query-docs",
  "Arguments": {
    "libraryId": "/pmndrs/zustand",
    "query": "slices pattern typescript StateCreator",
    "language": "TypeScript"
  }
}
```

---

## 3. Версионные запросы

Если кодовая база зафиксирована на определенной версии:
- Получите перечень доступных версий из вывода `resolve-library-id`.
- Используйте формат `/org/project/version` (например, `/expo/expo/__branch__sdk-52`).
- Если версия не указана, используйте основной стабильный идентификатор (он всегда содержит самую свежую проиндексированную документацию).
