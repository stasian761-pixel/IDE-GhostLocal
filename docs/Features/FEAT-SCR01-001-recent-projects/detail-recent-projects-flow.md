# [FEAT-SCR01-001-SUB] Схема данных и флоу менеджера недавних проектов

> Родительская фича: [← FEAT-SCR01-001: Менеджер недавних проектов](./README.md)

---

## 1. Назначение (Purpose)
Детальная техническая спецификация подсистемы недавних проектов: локальная схема SQLite, DTO интерфейсы обмена данными между ядром Tauri v2 (Rust) и фронтендом на React 19 / Zustand, пошаговые сценарии валидации файловых путей и алгоритмы ранжирования с защитой от сбоев файловой системы.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `project_path`: абсолютный путь к папке проекта на диске (Windows string, напр. `K:\Projects\BakeCost-Pro`).
  - `filter_query`: строка поискового запроса из поля `Ctrl+F` (case-insensitive string).
  - `pin_action`: флаг закрепления/открепления (`pinned: boolean`).
- **Выходные данные (Outputs):**
  - `RecentProjectItem[]`: типизированный список проектов, упорядоченный по `pinned DESC, last_opened_at DESC`.
  - `ValidationResult`: `{ exists: true, branch: string, language: string }` или код ошибки `ERR_PATH_NOT_FOUND`.
  - Побочный эффект: атомарная запись в локальную таблицу SQLite `projects` (`app_state.db`, DDL-01) в режиме WAL.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий открытия проекта:
1. **Клик пользователя / Enter:** Пользователь выбирает карточку проекта в списке [SCR-01](../../Screens/SCR-01-welcome-screen.md).
2. **Асинхронная верификация пути:** Rust-команда `verify_and_open_project(path)` проверяет `std::path::Path::new(&path).exists()`.
3. **Ветвление (Проверка существования):**
   - *Путь валиден:* Считывается имя ветки Git (`.git/HEAD`), обновляется поле `last_opened_at = now()`, стейт-стор Zustand переключает активный экран на [SCR-02](../../Screens/SCR-02-main-workspace.md).
   - *Путь не найден:* Вызывается модальное окно обработки ошибки `ERR_PATH_NOT_FOUND` с предложением удалить недействительную запись.

### ASCII-диаграмма переходов:
```text
┌────────────────────────┐
│ Клик по карточке в     │
│ списке проектов SCR-01 │
└───────────┬────────────┘
            │
            ▼
┌────────────────────────┐
│ ⚙ Проверка пути на     │
│ диске в Rust Core      │
└───────────┬────────────┘
            │
            ▼
     < Папка найдена? >──────────[НЕТ]──────────→ ┌──────────────────────────┐
            │                                     │ Показать алерт:          │
          [ДА]                                    │ «Папка удалена/смещена.  │
            │                                     │  Удалить из недавних?»   │
            ▼                                     └─────────────┬────────────┘
┌────────────────────────┐                                      │
│ Чтение ветки Git и     │                                      ▼
│ обновление даты открытия                               ┌──────────────────────────┐
└───────────┬────────────┘                               │ ✕ Удалить запись из      │
            │                                            │ таблицы projects (DDL-01)│
            ▼                                            └──────────────────────────┘
┌────────────────────────┐
│ 🚀 Переход в SCR-02    │
│ (Main Workspace IDE)   │
└────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и алгоритмы (Detailed Rules)

### 4.1. Схема базы данных SQLite (Таблица `projects`)
Таблица хранится в файле `%APPDATA%/LocalGhost/app_state.db` (согласно DDL-01):

```sql
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    path TEXT NOT NULL COLLATE NOCASE,
    git_remote_url TEXT,
    default_branch TEXT NOT NULL DEFAULT 'main',
    primary_language TEXT NOT NULL DEFAULT 'plaintext',
    is_pinned BOOLEAN NOT NULL DEFAULT 0,
    last_opened_at TEXT NOT NULL DEFAULT (STRFTIME('%Y-%m-%dT%H:%M:%fZ', 'now')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'missing_path', 'archived')),
    created_at TEXT NOT NULL DEFAULT (STRFTIME('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (STRFTIME('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_user_path 
ON projects (user_id, path COLLATE NOCASE) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_projects_lru_listing 
ON projects (user_id, is_pinned DESC, last_opened_at DESC) WHERE deleted_at IS NULL;
```

### 4.2. Алгоритм LRU-ротации при превышении лимита (50 записей):
```sql
-- Удаление наименее свежих не закрепленных проектов при превышении 50 записей:
DELETE FROM projects
WHERE id NOT IN (
    SELECT id FROM projects
    WHERE user_id = :user_id AND deleted_at IS NULL
    ORDER BY is_pinned DESC, last_opened_at DESC
    LIMIT 50
) AND is_pinned = 0 AND user_id = :user_id;
```

### 4.3. Определение основного языка по корневым файлам:
1. `package.json` + `tsconfig.json` → `TypeScript`
2. `Cargo.toml` → `Rust`
3. `pyproject.toml` / `requirements.txt` → `Python`
4. `go.mod` → `Go`
5. Иначе → `Plain Text`

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### TypeScript DTO интерфейс:
```typescript
export interface RecentProject {
  path: string;           // K:\Projects\BakeCost-Pro
  name: string;           // BakeCost Pro
  lastOpenedAt: number;   // UNIX timestamp (ms)
  pinned: boolean;        // true, если закреплен пользователем
  gitBranch: string | null; // main, dev или null
  language: 'TypeScript' | 'Rust' | 'Python' | 'Go' | 'Plain Text';
}
```

### Контракт команд Tauri Core (Rust):
```rust
#[tauri::command]
pub async fn get_recent_projects() -> Result<Vec<RecentProject>, String>;

#[tauri::command]
pub async fn toggle_pin_project(path: String, pinned: bool) -> Result<(), String>;

#[tauri::command]
pub async fn remove_recent_project(path: String) -> Result<(), String>;

#[tauri::command]
pub async fn verify_and_open_project(path: String) -> Result<RecentProject, String>;

#[tauri::command]
pub async fn show_in_explorer(path: String) -> Result<(), String>;
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код ошибки | Причина возникновения | Реакция интерфейса (UI) | Сценарий восстановления |
|---|---|---|---|
| `ERR_PATH_NOT_FOUND` | Папка была переименована или удалена через проводник ОС | Красная рамка карточки + диалог | Предложение удалить недействительный путь за 1 клик |
| `ERR_PERMISSION_DENIED` | Недостаточно прав Windows на чтение директории | Всплывающий тост с предупреждением | Подсказка запустить IDE с правами администратора |
| `ERR_DB_LOCKED` | SQLite база занята фоновым процессом | Ретрай через 50 мс (до 3 попыток) | Повтор запроса без прерывания сессии пользователя |
| `ERR_GIT_CORRUPTED` | Поврежден `.git/HEAD` | Отображение поля ветки как `—` | IDE открывается штатно, статус ветки скрывается |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Сетевой диск или USB-накопитель):** Проект находился на отключенной флешке `E:\Project`. При клике система не зависает, а фиксирует таймаут 200 мс и выводит уведомление: *«Диск E: недоступен. Подключите устройство или удалите проект из списка»*.
- **Кейс 2 (Быстрый повторный клик):** Пользователь нажал `Enter` или кликнул дважды по карточке — флаг `isOpening = true` в Zustand предотвращает дублирование инициализации рабочего пространства.
- **Кейс 3 (Длинные пути Windows >260 символов):** В ядре Rust используется префикс расширенных путей `\\?\` для корректной работы с глубокой вложенностью папок.
