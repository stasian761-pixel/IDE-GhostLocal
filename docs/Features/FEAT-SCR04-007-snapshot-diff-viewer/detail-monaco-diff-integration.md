# [FEAT-SCR04-007-SUB] Интеграция Monaco Diff Editor и распаковка zstd

> Родительская фича: [← FEAT-SCR04-007: Встроенный инспектор различий](./README.md)

---

## 1. Назначение (Purpose)
Детальная техническая спецификация компонента визуального сравнения различий: интеграция `@monaco-editor/react`, пайплайн распаковки zstd-блоков из базы SQLite через Tauri Core, синхронизация скролла, переключение режимов inline/split и управление памятью виртуальных моделей Monaco.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `checkpoint_id`: идентификатор целевого снимка (напр. `chk_20261114_142810_a7f9`).
  - `file_path`: относительный путь к файлу в проекте (`src/core/calculator.ts`).
  - `view_mode`: `'split' | 'inline'`.
- **Выходные данные (Outputs):**
  - Отрендеренный двухпанельный Monaco Diff Editor с визуализацией изменений.
  - Навигационные события: `onNextDiff`, `onPrevDiff`, `onToggleFullscreen`.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий рендеринга Diff:
1. **Выбор файла в инспекторе:** Пользователь кликает по строке `src/core/calculator.ts` в списке затронутых файлов.
2. **Параллельная загрузка версий:**
   - *Версия снимка (Оригинал):* Вызывается Tauri-команда `get_checkpoint_file_content(id, path)`. Rust-бэкенд извлекает сжатый BLOB из SQLite, выполняет `zstd::decode_all` и возвращает UTF-8 строку.
   - *Текущая версия (Стало):* Считывается актуальный файл с диска через `tokio::fs::read_to_string`. Если файл открыт в буфере Monaco с несохраненными правками, приоритет отдается буферу вкладки.
3. **Инициализация Monaco Models:** Создаются две виртуальные модели редактора с URI `localghost-diff://original/...` и `localghost-diff://modified/...`.
4. **Отрисовка Diff:** Monaco выполняет расчет различий (Myers Diff algorithm) и подсвечивает изменения.

### ASCII-диаграмма загрузки и рендеринга Diff:
```text
┌──────────────────────────────┐
│ Клик по файлу в списке SCR-04│
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┬──────────────────────────────┐
│ ⚙ Rust: SQLite BLOB zstd     │ ⚙ Rust / Monaco Buffer:      │
│ Чтение и декодирование в UTF8│ Чтение текущего файла        │
└──────────────┬───────────────┴──────────────┬───────────────┘
               │                              │
               └──────────────┬───────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│ Создание моделей Monaco Diff:                               │
│ originalModel (Снимок) <──vs──> modifiedModel (Текущий код) │
└─────────────────────────────┬───────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│ 🔎 Рендеринг двухпанельного Diff View:                      │
│ [Красные блоки: -удалено]  [Зеленые блоки: +добавлено]      │
└─────────────────────────────────────────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и параметры Monaco

### 4.1. Конфигурация Monaco Diff Editor:
```typescript
export const DIFF_EDITOR_OPTIONS: monaco.editor.IDiffEditorOptions = {
  readOnly: true,
  renderSideBySide: true, // true: Split, false: Inline
  enableSplitViewResizing: true,
  originalEditable: false,
  automaticLayout: true,
  glyphMargin: true,
  folding: true,
  lineNumbers: 'on',
  renderWhitespace: 'selection',
  diffWordWrap: 'off',
  scrollBeyondLastLine: false,
  smoothScrolling: true,
  fontSize: 13,
  fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, monospace",
};
```

### 4.2. Очистка моделей при смене файла (Memory Leak Prevention):
```typescript
function disposeDiffModels(originalUri: string, modifiedUri: string) {
  const origModel = monaco.editor.getModel(monaco.Uri.parse(originalUri));
  if (origModel) origModel.dispose();
  
  const modModel = monaco.editor.getModel(monaco.Uri.parse(modifiedUri));
  if (modModel) modModel.dispose();
}
```

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### Rust DTO структуры:
```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CheckpointFileContent {
    pub checkpoint_id: String,
    pub file_path: String,
    pub original_content: String,
    pub is_binary: bool,
    pub size_bytes: usize,
}
```

### Tauri IPC Commands:
```rust
#[tauri::command]
pub async fn get_checkpoint_file_content(
    checkpoint_id: String,
    file_path: String,
) -> Result<CheckpointFileContent, String>;

#[tauri::command]
pub async fn diff_between_checkpoints(
    checkpoint_id_a: String,
    checkpoint_id_b: String,
    file_path: String,
) -> Result<String, String>;
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код ошибки | Причина возникновения | Реакция интерфейса (UI) | Сценарий восстановления |
|---|---|---|---|
| `ERR_BINARY_DIFF` | Попытка открыть бинарный файл (картинка, exe, sqlite) | Замена Diff View на заглушку | Отображение сообщения: *«Бинарный файл. Текстовое сравнение недоступно»* |
| `ERR_ZSTD_CORRUPT` | Сбой контрольной суммы zstd BLOB | Предупреждающий баннер ошибки | Предложение восстановить файл из Git или резервной копии |
| `ERR_FILE_DELETED_ON_DISK` | Файл из снимка отсутствует на диске | Правая панель отображается пустой | Индикация статуса: *«Файл удален на диске»* |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Файл с различными окончаниями строк):** При расчете Diff нормализатор заменяет все `\r\n` на `\n`, чтобы исключить ложные срабатывания diff по каждой строке файла при кроссплатформенной работе.
- **Кейс 2 (Файлы без изменений):** Если хеш SHA-256 файла в чекпоинте совпадает с хешем текущего файла на диске, вместо тяжелого Monaco Editor выводится компактная плашка *«Файл полностью идентичен (изменения отсутствуют)»*.
- **Кейс 3 (Горячие клавиши навигации):** При активном фокусе внутри Diff клавиши `Alt+Down` и `Alt+Up` переходят к следующему/предыдущему модифицированному файлу в списке чекпоинта без необходимости кликать мышью.
