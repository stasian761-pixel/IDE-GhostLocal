# Context7 CLI — Справочник команд

CLI-утилита `ctx7` позволяет запрашивать актуальную документацию из терминала без обязательной настройки MCP.

---

## 1. Запуск через `npx` (без установки)

Для гарантированного использования самой свежей версии утилиты рекомендуется запускать через `npx ctx7@latest`:

```bash
# Разрешение имени библиотеки в ID
npx ctx7@latest library <имя_пакета> "<запрос>"

# Запрос документации
npx ctx7@latest docs <libraryId> "<запрос>"
```

---

## 2. Команды

### 2.1 `ctx7 library <name> <query>`
Ищет пакет в индексе Context7 и возвращает список совпадений с их идентификаторами.

```bash
npx ctx7@latest library react "How to clean up useEffect with async operations"
npx ctx7@latest library "expo-sqlite" "runAsync parameter binding"
npx ctx7@latest library "drizzle-orm" "expo sqlite relations query"
```

#### Флаги:
- `--json`: вывод результатов в формате чистого JSON для последующего парсинга через `jq` или скрипты.

```bash
npx ctx7@latest library "zustand" "persist middleware" --json
```

---

### 2.2 `ctx7 docs <libraryId> <query>`
Запрашивает страницы документации и блоки кода для выбранного Library ID.

```bash
npx ctx7@latest docs /websites/expo_dev "SQLiteDatabase execAsync runAsync"
npx ctx7@latest docs /pmndrs/zustand "typescript slice pattern"
```

#### Флаги:
- `--language <name>`: приоритизирует примеры кода на указанном языке (`TypeScript`, `JavaScript`, `Python` и т.д.).
- `--json`: вывод структуры сниппетов в формате JSON.

---

### 2.3 Служебные команды

- `ctx7 setup`: интерактивный мастер настройки Context7 для редакторов и агентов (Claude Code, Cursor, OpenCode, Antigravity).
- `ctx7 login`: вход через OAuth в браузере для получения персонального API-ключа и снятия жестких ограничений по квоте.
- `ctx7 login --no-browser`: вывод авторизационной ссылки в терминал без автоматического открытия браузера.
- `ctx7 whoami`: проверка текущего статуса авторизации.
- `ctx7 logout`: удаление сохраненных локальных токенов авторизации.

---

## 3. Авторизация и переменные окружения

Context7 работает "из коробки" без обязательной регистрации. Для профессионального использования и предотвращения ошибок исчерпания лимитов:

```bash
# Установка персонального API-ключа
export CONTEXT7_API_KEY="ваш_ключ"

# В PowerShell (Windows):
$env:CONTEXT7_API_KEY="ваш_ключ"
```
Получить бесплатный персональный ключ можно на странице [context7.com/dashboard](https://context7.com/dashboard).
