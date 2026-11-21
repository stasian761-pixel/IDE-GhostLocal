# [FEAT-SCR04-009-SUB] Спецификация моста обучения на ошибках и экспорта в Git

> Родительская фича: [← FEAT-SCR04-009: Мост обучения на ошибках и экспорта в Git](./README.md)

---

## 1. Назначение (Purpose)
Детальная техническая спецификация двух интеграционных мостов:
1. Запись извлеченных антипаттернов в журнал адаптивной памяти `.localghost/learned_rules.json` и инкрементальная генерация векторов для базы `sqlite-vec` ([SCR-06](../../Screens/SCR-06-adaptive-memory.md)).
2. Интеграция с локальной подсистемой Git через `git2-rs` для оформления коммитов и генерации `.patch` файлов ([SCR-09](../../Screens/SCR-09-git-gui-panel.md)).

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `checkpoint_id`: идентификатор чекпоинта, который был откачен или выбран для коммита.
  - `rule_reason`: выбранная категория ошибки или произвольный текст разработчика.
  - `commit_message`: текст сообщения для Git-коммита.
- **Выходные данные (Outputs):**
  - Запись в базу SQLite `learned_rules` (`source_type = 'auto_learned_rollback'`) и векторное сохранение в `code_chunks` / `vec_chunks`.
  - Новый коммит в локальном репозитории Git (`git_commit_sha`).
  - Файл `<checkpoint_id>.patch` на файловой системе.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий обучения на ошибке после отката:
1. **Успешный откат:** Завершается выполнение `execute_rollback` ([FEAT-SCR04-008](../FEAT-SCR04-008-atomic-rollback-safe-undo/README.md)).
2. **Проверка автора:** Если `author_type == 'AI_AGENT'`, фронтенд открывает диалог `Synergy Dialog`.
3. **Выбор причины:** Разработчик выбирает радиокнопку (например, *«Нарушена типизация TypeScript: появились типы any»*) или пишет комментарий.
4. **Клик «Записать правило»:**
   - Формируется объект правила с типом `ANTI_PATTERN`.
   - Добавляется запись в `.localghost/learned_rules.json`.
   - Легковесная модель `nomic-embed-text-v1.5` строит вектор (768 dim).
   - Вектор сохраняется в `sqlite-vec`.
5. **Тост успеха:** Появляется уведомление: *«🧠 Правило зафиксировано. Агент больше не допустит эту ошибку»*.

### ASCII-диаграмма конвейера обучения и Git-экспорта:
```text
┌──────────────────────────────┐
│  Откат кода AI-агента        │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ Диалог: Обучить интеллект    │
│ на этой ошибке?              │
└──────────────┬───────────────┘
               │
      < Пользователь подтвердил? >──────────[НЕТ]──────────→ ┌──────────────────────────┐
               │                                             │ Закрыть диалог           │
             [ДА]                                            │ без создания правила     │
               │                                             └──────────────────────────┘
               ▼
┌──────────────────────────────┐
│ 📝 Запись в файл             │
│ .localghost/learned_rules    │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ 🧠 nomic-embed-text (CPU)    │
│ Генерация вектора (768 dim)  │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ 💾 Вставка в sqlite-vec:     │
│ Инъекция в контекст агента   │
└──────────────────────────────┘

─────────────────────────────────────────────────────────────
ПАРАЛЛЕЛЬНЫЙ СЦЕНАРИЙ: ЭКСПОРТ В GIT-КОММИТ
─────────────────────────────────────────────────────────────
┌──────────────────────────────┐
│ Клик: Сделать Git-коммитом   │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ Предзаполнение Commit Message│
│ текстом промпта снимка       │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ 🌿 Rust git2::Repository:    │
│ index.add_all() + commit()   │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ Обновление git_commit_sha    │
│ в таблице checkpoints        │
└──────────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и форматы данных

### 4.1. Структура записи в `.localghost/learned_rules.json`:
```json
{
  "rules": [
    {
      "id": "rule_20261114_143000_c3d4",
      "created_at": 1794645000000,
      "category": "ANTI_PATTERN",
      "source_checkpoint_id": "chk_20261114_142810_a7f9",
      "trigger_prompt": "Рефакторинг калькулятора себестоимости и Zod-схемы",
      "rule_text": "Не используй тип any в TypeScript. Всегда декларируй строгие интерфейсы и Zod-схемы валидации.",
      "is_active": true
    }
  ]
}
```

### 4.2. Схема векторной таблицы в SQLite (`sqlite-vec`):
```sql
-- Векторный RAG-поиск использует утвержденную таблицу vec_chunks (DDL-04)
CREATE VIRTUAL TABLE IF NOT EXISTS vec_chunks USING vec0(
    chunk_id INTEGER PRIMARY KEY,
    embedding float[768] distance_metric=cosine
);

-- Вставка правила в каноническую таблицу learned_rules (DDL-04)
-- INSERT INTO learned_rules (id, project_id, user_id, title, rule_content, priority, source_type, is_active, created_at, updated_at)
-- VALUES (gen_random_uuid(), :project_id, :user_id, :title, :rule_content, 'STRICT', 'auto_learned_rollback', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
```

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### TypeScript DTO интерфейс:
```typescript
export interface LearnedRulePayload {
  sourceCheckpointId: string;
  category: 'ANTI_PATTERN' | 'CODE_STYLE' | 'ARCHITECTURE';
  ruleText: string;
  triggerPrompt?: string;
}

export interface GitCommitPayload {
  checkpointId: string;
  commitMessage: string;
  createBranch?: string;
}
```

### Tauri IPC Commands:
```rust
#[tauri::command]
pub async fn add_learned_rule_from_rollback(
    project_path: String,
    payload: LearnedRulePayload,
) -> Result<String, String>;

#[tauri::command]
pub async fn commit_checkpoint_to_git(
    project_path: String,
    payload: GitCommitPayload,
) -> Result<String, String>;

#[tauri::command]
pub async fn export_checkpoint_patch(
    checkpoint_id: String,
    target_patch_path: String,
) -> Result<(), String>;
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код ошибки | Причина возникновения | Реакция интерфейса (UI) | Сценарий восстановления |
|---|---|---|---|
| `ERR_GIT_NOT_INITIALIZED` | В проекте нет репозитория Git (отсутствует папка `.git`) | Модальное предложение инициализировать Git | Вызов команды `git init` за 1 клик |
| `ERR_EMBEDDING_UNAVAILABLE` | Модель эмбеддингов выгружена из памяти | Правило сохраняется в JSON без векторизации | Отложенная фоновая переиндексация при старте |
| `ERR_GIT_DIRTY_TREE` | В репозитории есть конфликтующие незакоммиченные файлы | Предупреждение перед созданием коммита | Предложение сделать stash или создать новую ветку |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Дубликаты правил):** Если пользователь формулирует правило, семантически близкое к уже существующему (косинусное сходство векторов >0.92), интерфейс мягко подсказывает: *«Похожее правило уже существует в базе знаний: [...]»*.
- **Кейс 2 (Большой объем патча):** При экспорте патча для изменений более 50 000 строк система генерирует сжатый gzip `.patch.gz` файл, исключая нехватку буфера в UI.
- **Кейс 3 (Откат снимка, который уже был закоммичен в Git):** Если чекпоинт уже имел связанный `git_commit_sha`, при откате Git HEAD не смещается автоматически, пользователю предлагается сделать мягкий `git revert` в [SCR-09](../../Screens/SCR-09-git-gui-panel.md).
