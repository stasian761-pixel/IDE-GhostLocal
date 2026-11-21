# [FEAT-SCR04-010-SUB] Спецификация хранения, политик ротации и вакуумирования SQLite

> Родительская фича: [← FEAT-SCR04-010: Управление хранилищем и автоочистка чекпоинтов](./README.md)

---

## 1. Назначение (Purpose)
Детальная техническая спецификация системы обслуживания дискового хранилища контрольных точек: логика расчета занятого объема, конфигурационные параметры сроков хранения (retention policy), каскадное удаление устаревших BLOB-блоков и выполнение инкрементального вакуумирования SQLite WAL для дефрагментации файла на диске Windows NTFS.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `retention_days`: срок хранения в днях (`7 | 30 | 90 | -1` [бессрочно]).
  - `max_storage_mb`: лимит размера Zstd-снимков в мегабайтах (по умолчанию `1024`, в соответствии с ADR-DB-003).
  - `target_checkpoint_id`: идентификатор для принудительного ручного удаления.
- **Выходные данные (Outputs):**
  - `StorageStats`: `{ db_size_bytes: u64, total_checkpoints: u32, pinned_count: u32, free_disk_bytes: u64 }`.
  - Побочный эффект: освобожденное место на SSD и удаление связанных записей в таблицах `checkpoints` и `checkpoint_files`.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий фоновой ротации снимков:
1. **Запуск IDE / Таймер ротации:** При открытии проекта запускается легковесная фоновая проверка даты последнего аудита базы в `<project_root>\.localghost\project.db`.
2. **Оценка размера чекпоинтов:** Выполняется легковесный агрегатный запрос `SELECT COALESCE(SUM(compressed_size_bytes), 0) FROM checkpoint_files` (не искажается данными чатов и векторов в `project.db`).
3. **Фильтрация кандидатов на ротацию:**
   - Выбираются записи, удовлетворяющие условиям: `is_pinned = 0` И (`created_at < (now - retention_days)` ИЛИ суммарный объем превысил `max_storage_mb` (1024 МБ) ИЛИ количество снимков $> 100$).
   - Самый последний снимок исключается из выборки.
4. **Транзакция безопасного удаления и зануления BLOB (FK-Safe Pruning):**
   - Для кандидатов, на которые ссылается таблица `rollback_events`, жесткое удаление запрещено ограничением `ON DELETE RESTRICT`. Для них выполняется зануление тяжелых блобов:
     ```sql
     UPDATE checkpoint_files 
     SET content_blob = NULL, compressed_size_bytes = 0 
     WHERE checkpoint_id = :candidate_id;

     UPDATE checkpoints 
     SET prompt_summary = prompt_summary || ' [BLOB_PURGED]' 
     WHERE id = :candidate_id;
     ```
   - Для кандидатов без внешних ссылок в `rollback_events` выполняется каскадное удаление:
     ```sql
     DELETE FROM checkpoints WHERE id = :candidate_id;
     ```
5. **Инкрементальный вакуум:** Вызывается `PRAGMA incremental_vacuum(100);` для возврата страниц файловой системе NTFS.
6. **Журналирование и оповещение:** В таблицу `usage_events` записывается событие `vacuum_pruned` с объемом освобожденных байт, а в Zustand-стор отправляется событие для обновления счетчика в статус-баре.

### ASCII-диаграмма конвейера обслуживания базы данных:
```text
┌──────────────────────────────┐
│ Старт IDE / Фоновый таймер   │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ Чтение метаданных диска      │
│ project.db & WAL             │
└──────────────┬───────────────┘
               │
               ▼
     < Размер > 1024 МБ или истек срок? >───[НЕТ]───→ ┌──────────────────────────┐
               │                                     │ 🟢 База в норме          │
             [ДА]                                    │ Завершение проверки      │
               │                                     └──────────────────────────┘
               ▼
┌──────────────────────────────┐
│ Выборка незакрепленных       │
│ снимков (is_pinned = 0)      │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ 🗑️ Каскадное удаление:       │
│ checkpoints + zstd BLOBs     │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ 🧹 PRAGMA incremental_vacuum │
│ Дефрагментация файла на SSD  │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│ Обновление статус-бара SCR-04│
│ 💾 Занято на диске: X.X МБ   │
└──────────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и SQL-запросы

### 4.1. Инициализация параметров базы SQLite:
```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA auto_vacuum = INCREMENTAL;
PRAGMA foreign_keys = ON;
```

### 4.2. Алгоритм очистки по сроку и ротации квоты (FK-Safe):
```sql
-- 1. Определение кандидатов на удаление (старше N дней или сверх лимита в 100 снимков / 1024 МБ)
-- Кандидаты с историей отката получают зануление блобов для сохранения аудита
UPDATE checkpoint_files
SET content_blob = NULL,
    compressed_size_bytes = 0
WHERE checkpoint_id IN (
    SELECT c.id FROM checkpoints c
    INNER JOIN rollback_events r ON r.checkpoint_id = c.id
    WHERE c.is_pinned = 0
      AND c.id != (SELECT id FROM checkpoints ORDER BY created_at DESC LIMIT 1)
      AND (c.created_at < :expiration_cutoff_iso OR (SELECT COUNT(*) FROM checkpoints) > 100)
);

-- 2. Кандидаты без внешних ссылок удаляются полностью каскадом
DELETE FROM checkpoints
WHERE is_pinned = 0
  AND id != (SELECT id FROM checkpoints ORDER BY created_at DESC LIMIT 1)
  AND id NOT IN (SELECT DISTINCT checkpoint_id FROM rollback_events)
  AND (created_at < :expiration_cutoff_iso OR (SELECT COUNT(*) FROM checkpoints) > 100);

-- 3. Инкрементальное возвращение страниц ОС
PRAGMA incremental_vacuum(100);
```

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### TypeScript DTO интерфейс:
```typescript
export interface StorageStats {
  dbSizeBytes: number;
  totalCheckpoints: number;
  pinnedCount: number;
  freeDiskBytes: number;
  storageStatus: 'NORMAL' | 'WARNING' | 'CRITICAL';
}

export interface RetentionConfig {
  retentionDays: 7 | 30 | 90 | -1;
  maxStorageMb: number;
  autoVacuumEnabled: boolean;
}
```

### Tauri IPC Commands:
```rust
#[tauri::command]
pub async fn get_checkpoint_storage_stats(
    project_path: String,
) -> Result<StorageStats, String>;

#[tauri::command]
pub async fn run_checkpoint_retention_cleanup(
    project_path: String,
    config: RetentionConfig,
) -> Result<StorageStats, String>;

#[tauri::command]
pub async fn delete_checkpoint(
    checkpoint_id: String,
) -> Result<(), String>;
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код ошибки | Причина возникновения | Реакция интерфейса (UI) | Сценарий восстановления |
|---|---|---|---|
| `ERR_VACUUM_BUSY` | Выполнение вакуума прервано активным чтением/записью | Мягкое откладывание операции на 30 сек | Повтор операции в момент бездействия пользователя |
| `ERR_CANNOT_DELETE_PINNED` | Попытка удалить снимок с флагом `is_pinned = 1` | Предупреждающий тост | Требование предварительно открепить снимок |
| `ERR_SSD_CRITICAL_SPACE` | На системном диске осталось менее 1 ГБ места | Модальное окно критического предупреждения | Предложение экстренной очистки всех неприколотых снимков |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Все снимки закреплены пользователем):** Если все 100 снимков имеют статус `is_pinned = 1`, автоматическая очистка не удалит ни одного снимка. Пользователю будет показан диалог: *«Хранилище заполнено закрепленными снимками. Открепите ненужные снимки для освобождения места»*.
- **Кейс 2 (Проект на сетевом или медленном диске):** Инкрементальный вакуум выполняется порциями по 100 страниц, предотвращая длительную блокировку файловых дескрипторов на медленных HDD/USB накопителях.
- **Кейс 3 (Внезапное отключение питания):** Режим SQLite WAL гарантирует сохранение целостности транзакций без повреждения файловых BLOB-ов.
