# [FEAT-SCR09-017-SUB] Пошаговый пайплайн стейджинга, частичной индексации (Hunk Staging) и безопасного сброса (Safety Discard)

> Родительская фича: [← FEAT-SCR09-017 Нативный менеджер стейджинга и рабочих копий](./README.md)  
> Экран: [SCR-09: Панель контроля версий Git GUI](../../Screens/SCR-09-git-gui-panel.md)

---

## 1. Назначение (Purpose)

Документ регламентирует сквозной цикл работы с рабочим деревом (Working Tree) и индексом Git (Staging Area) в LocalGhost IDE:
1. Высокоскоростной опрос статусов файлов через Rust `git2` (< 25 мс).
2. Пофайловая и пакетная индексация / деиндексация файлов.
3. Построчный перенос диффа (Partial Hunk Staging) прямо из Monaco Diff View.
4. Протокол гарантированного сохранения данных при сбросе изменений (Safety Discard): создание микро-снимка в SQLite перед вызовом `git checkout`.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `workspace_root`: абсолютный путь к открытой директории проекта (`string`).
  - `target_paths`: список путей к файлам для стейджинга или сброса (`string[]`).
  - `hunk_patch`: unified diff фрагмента для частичной индексации (`string`, optional).
  - `discard_scope`: масштаб сброса (`'single_file' | 'all_unstaged'`).
- **Выходные данные (Outputs):**
  - `GitStatusReport`: структура со списками файлов по статусам (`staged`, `unstaged`, `untracked`).
  - `checkpoint_id`: идентификатор спасительного снимка в SCR-04 (`string`, при discard).
  - `is_clean`: булев флаг отсутствия модификаций в рабочей копии.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий безопасного сброса изменений (Safety Discard Flow):
1. **Запрос пользователя:** Нажатие кнопки `[ ↩ Откатить изменения ]` у файла или `[ ↩ Откатить все ]`.
2. **Создание Safety Snapshot:** Tauri Rust бэкенд перехватывает путь к файлу, сжимает текущее состояние через zstd и записывает снимок в `<project_root>/.localghost/project.db` (SCR-04) со статусом `SAFETY_PRE_DISCARD`.
3. **Нативный Checkout:** Вызов `libgit2::Repository::checkout_head` с флагом `FORCE` для целевых файлов.
4. **Реактивное обновление UI:** Сброс статуса файла, удаление из списка Unstaged, вывод Toast-уведомления с кнопкой моментальной отмены: *«Изменения сброшены. Создан чекпоинт #CHK-042 [Отменить откат]»*.

### ASCII-диаграмма переходов и защиты данных:
```text
┌──────────────────────────┐
│ Клик [↩ Откатить файл]   │
└─────────────┬────────────┘
              │
              ▼
┌──────────────────────────┐     ┌────────────────────────────────┐
│ ⚙ Сборка контекста пути  │ ──→ │ ⏱️ Запись в SQLite Checkpoints │
└──────────────────────────┘     │   (Авто-снимок SCR-04, zstd-3) │
                                 └───────────────┬────────────────┘
                                                 │
                                                 ▼
┌──────────────────────────┐     ┌────────────────────────────────┐
│ UI Toast с кнопкой       │ ←── │ ⚙ libgit2::checkout_head(path) │
│ [ ↩ Вернуть из снимка ]  │     │   (Перезапись рабочей копии)   │
└──────────────────────────┘     └────────────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и алгоритмы (Detailed Rules)

### 4.1. Алгоритм частичного стейджинга (Hunk Staging):
1. Пользователь выделяет диапазон строк в Monaco Diff View и нажимает кнопку `[ Stage Selected Lines ]`.
2. Редактор формирует дельту строк:
   ```text
   @@ -26,3 +26,4 @@
   -  tax: number
   +  tax: number,
   +  discountPercent?: number
   ```
3. Rust Core парсит заголовок чанка `@@ -l,s +l,s @@`, накладывает патч только на целевые смещения в Git Index (`libgit2::Index::add_frombuffer`), оставляя остальные строки файла в статусе `Unstaged`.
4. Веб-интерфейс немедленно пересчитывает diff и разделяет файл на две секции: индексированные строки и остаточные изменения.

### 4.2. Правило игнорирования мусора (.gitignore):
- Файлы, подпадающие под `.gitignore`, не отображаются в секции `Untracked`.
- Если в репозитории отсутствует `.gitignore`, система выводит ненавязчивую подсказку в секции `Untracked`: *«Создать стандартный .gitignore для проекта?»*.

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### TypeScript контракты статусов Git:
```typescript
export type GitFileDeltaStatus = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked';

export interface GitFileEntry {
  path: string;
  originalPath?: string; // при rename
  status: GitFileDeltaStatus;
  staged: boolean;
  insertions: number;
  deletions: number;
  isBinary: boolean;
}

export interface GitStatusSummary {
  branch: string;
  upstreamBranch?: string;
  ahead: number;
  behind: number;
  stagedFiles: GitFileEntry[];
  unstagedFiles: GitFileEntry[];
  untrackedFiles: GitFileEntry[];
  hasConflicts: boolean;
}
```

### Tauri IPC Commands (Rust):
```rust
#[tauri::command]
pub async fn git_get_status(workspace_path: String) -> Result<GitStatusSummary, String>;

#[tauri::command]
pub async fn git_stage_paths(workspace_path: String, paths: Vec<String>) -> Result<(), String>;

#[tauri::command]
pub async fn git_unstage_paths(workspace_path: String, paths: Vec<String>) -> Result<(), String>;

#[tauri::command]
pub async fn git_stage_hunk(workspace_path: String, file_path: String, patch_content: String) -> Result<(), String>;

#[tauri::command]
pub async fn git_safe_discard_path(workspace_path: String, file_path: String) -> Result<String, String>; // возвращает checkpoint_id
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код / Тип ошибки | Причина возникновения | Реакция системы / UI | Сценарий восстановления |
|---|---|---|---|
| `GIT_INDEX_LOCKED` | Зависший процесс Git оставил `.git/index.lock` | Модальное окно предупреждения | Кнопка `[ 🛠️ Удалить lock ]` (переход в [FEAT-SCR09-022](../FEAT-SCR09-022-repository-lifecycle-lock-supervisor/README.md)) |
| `FILE_PERMISSION_DENIED` | Файл занят внешним редактором / IDE | Ошибка в Toast с путем к файлу | Подсказка закрыть стороннее приложение и кнопка `[ Ретрай ]` |
| `LARGE_BINARY_STAGE` | Попытка добавить файл > 50 МБ | Предупреждение о размере | Диалог: «Добавить файл в LFS, в .gitignore или продолжить?» |
| `CHECKOUT_CONFLICT` | Локальные правки конфликтуют с checkout | Блокировка сброса | Принудительное создание полного чекпоинта перед действием |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Файлы с кириллицей и спецсимволами в путях):** В Windows `libgit2` настроен на UTF-8 с автоматическим отключением экранирования `core.quotepath = false`, пути `src/компоненты/Кнопка.tsx` отображаются корректно.
- **Кейс 2 (Разногласия окончаний строк CRLF / LF):** При стейджинге проверяется `core.autocrlf`. Если файл модифицирован только сменой переносов строк, панель выводит пометку `Only whitespace/EOL changes` и позволяет стейджить без искажения истории.
- **Кейс 3 (Удаление файлов вне IDE):** Если файл удален в проводнике Windows, File Watcher переводит его в секцию `Changes (Unstaged)` со статусом `deleted`, позволяя застейджить удаление или восстановить файл.
