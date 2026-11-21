# [FEAT-SCR11-025-SUB] Архитектура многопоточного загрузчика весов и управление чанками

> Родительская фича: [← FEAT-SCR11-025: Нативный многопоточный возобновляемый загрузчик весов](./README.md)

---

## 1. Назначение (Purpose)
Детальная техническая спецификация архитектуры многопоточного загрузчика на базе Rust/Tokio, алгоритма разделения файла на чанки HTTP Range, предвыделения разреженных файлов на Windows (Sparse Files) и протокола возобновления в [SCR-11](../../Screens/SCR-11-model-hub.md).

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - Прямой URL: `downloadUrl: string`.
  - Целевой путь: `targetPath: string` (например `D:\LocalGhost\models\model.gguf.part`).
  - Ограничение скорости: `speedLimitKbps: number` (0 = без ограничений).
  - Число потоков: `chunkWorkers: number` (по умолчанию 4).
- **Выходные данные (Outputs):**
  - Непрерывный поток телеметрии в UI: `DownloadTelemetryPayload`.
  - Скачанный файл `.gguf.part` на диске с верифицированным размером.

---

## 3. Сквозной флоу и логика работы (Flow & Transitions)

### Пошаговый сценарий загрузки:
1. **HEAD-запрос:** Определение полного размера файла через заголовок `Content-Length` и проверка флага `Accept-Ranges: bytes`. Если `Content-Length > 34_359_738_368` байт (> 32 ГБ, норматив NFR `data-constraints.md#L28`), загрузка немедленно отклоняется с ошибкой `MODEL_SIZE_LIMIT_EXCEEDED`.
2. **Дисковый аудит:** Проверка свободного места на целевом томе. Если места $< \text{Size} + 1\text{ GB}$ — ошибка `DISK_SPACE_EXCEEDED`.
3. **Предвыделение (Sparse Allocation):** Создание файла `.part` через Windows API `SetEndOfFile` / `SetFileValidData`.
4. **Спавн 4 чанк-воркеров:** Разделение общего диапазона байт на 4 равных отрезка (например, по 1.71 ГБ для 6.85 ГБ модели).
5. **Стриминг и сборка:** Потоковая запись байт в целевые смещения (`seek(start)`) без фрагментации.
6. **Финализация:** По завершении всех 4 воркеров — эмит события `download:complete` для запуска [FEAT-SCR11-026](../FEAT-SCR11-026-sha256-integrity-verifier/README.md).

### ASCII-диаграмма чанк-загрузчика:
```text
┌──────────────────────────────────────┐
│  HEAD Request к Hugging Face LFS     │
│  (Проверка длины и Accept-Ranges)    │
└──────────────────┬───────────────────┘
                   │
                   ▼
┌──────────────────────────────────────┐
│  ⚙ Предвыделение sparse-файла .part  │
│  (На диске резервируется 6.85 ГБ)    │
└──────────────────┬───────────────────┘
                   │
                   ▼
┌──────────────────────────────────────────────────────────────┐
│           Разделение на 4 параллельных HTTP-Range чанка      │
│  Чанк 1: [0.00 — 1.71 ГБ] ──────→ Поток 1 (Tokio Worker 1)   │
│  Чанк 2: [1.71 — 3.42 ГБ] ──────→ Поток 2 (Tokio Worker 2)   │
│  Чанк 3: [3.42 — 5.13 ГБ] ──────→ Поток 3 (Tokio Worker 3)   │
│  Чанк 4: [5.13 — 6.85 ГБ] ──────→ Поток 4 (Tokio Worker 4)   │
└──────────────────────────────┬───────────────────────────────┘
                               │
                               ▼
┌──────────────────────────────────────────────────────────────┐
│  ⚡ Стриминг: 18.4 МБ/с | Скорость, ETA и прогресс в UI (60 FPS)│
└──────────────────────────────┬───────────────────────────────┘
                               │
               < Обрыв связи или клик Пауза? >
                               │
              [ДА]─────────────┴─────────────[НЕТ]
               │                                │
               ▼                                ▼
┌───────────────────────────────┐ ┌────────────────────────────┐
│ 💾 Сохранение .part на диске  │ │ 🟢 Все 4 чанка загружены!  │
│ Смещение записано в метаданные│ │ Передача в FEAT-026 SHA-256│
│ Кнопка: [ ▶ Возобновить ]     │ └────────────────────────────┘
└───────────────────────────────┘
```

---

## 4. Специфичные алгоритмы расчета прогресса и скорости

1. **Скорость скачивания (Exponential Moving Average — EMA):**
   $$S_{\text{current}} = \alpha \times S_{\text{instant}} + (1 - \alpha) \times S_{\text{previous}}, \quad \alpha = 0.25$$
   Устраняет дрожание показателей скорости при кратковременных скачках сети.
2. **Расчет оставшегося времени (ETA):**
   $$\text{ETA}_{\text{seconds}} = \frac{\text{Bytes}_{\text{remaining}}}{S_{\text{current}}}$$
   Форматируется в человекопонятный вид: `02 мин 24 сек`.

---

## 5. Схемы данных и контракты API

### DTO телеметрии прогресса (TypeScript / Rust):
```typescript
/**
 * Схема сохранения состояния задач скачивания в SQLite базе данных
 * (app_state.db, DDL-05: 05-models-hardware-and-downloads.md)
 */
export interface DownloadTaskRecord {
  id: string; // UUID v4
  model_id: string;
  user_id: string;
  download_url: string;
  destination_path: string;
  total_bytes: number;
  downloaded_bytes: number;
  chunk_count: number; // По умолчанию 4
  active_workers: number;
  speed_bps: number;
  speed_limit_kbps?: number;
  eta_seconds: number;
  status: 'pending' | 'processing' | 'done' | 'failed' | 'cancelled';
  sub_status?: 'idle' | 'allocating' | 'downloading' | 'paused' | 'verifying_sha256';
  sha256_calculated?: string;
  error_message?: string;
  created_at: string;
  updated_at: string;
}

export interface DownloadChunkRecord {
  id: string; // UUID v4
  task_id: string;
  user_id: string;
  chunk_index: number; // 0..3
  byte_start: number;
  byte_end: number;
  downloaded_bytes: number;
  status: 'pending' | 'downloading' | 'paused' | 'done' | 'failed';
  error_message?: string;
  created_at?: string;
  updated_at?: string;
}

export interface DownloadTelemetryPayload {
  modelId: string;
  bytesDownloaded: number;
  totalBytes: number;
  progressPercent: number; // e.g. 62.4
  speedBytesPerSec: number; // e.g. 19293798 (~18.4 MB/s)
  etaSeconds: number; // e.g. 144
  activeWorkers: number; // e.g. 4
  status: 'allocating' | 'downloading' | 'paused' | 'verifying' | 'completed' | 'error';
  errorMessage?: string;
}
```

---

## 6. Обработка ошибок и сценарии восстановления

| Ошибка | Причина | Реакция системы | Восстановление |
|---|---|---|---|
| `DISK_FULL` | Накопитель заполнен во время докачки | Остановка потоков, алерт в UI | Освобождение места или смена папки моделей |
| `CONNECTION_RESET` | Обрыв Wi-Fi или сбой провайдера | Автоматический ретрай через 3, 5, 10 сек | Если неудачно — пауза с сохранением прогресса |
| `SERVER_NO_RANGE` | Сервер не поддерживает HTTP 206 | Фоллбэк на классическую 1-поточную загрузку | Загрузка продолжается одним потоком |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Превышение размера файла 4 ГБ на FAT32):** Rust-загрузчик проверяет тип файловой системы целевого диска; при FAT32 выдается предупреждение о необходимости NTFS/exFAT.
- **Кейс 2 (Повторный клик по кнопке старта):** Идемпотентность — если загрузка уже активна, повторный вызов возвращает ошибку `DOWNLOAD_ALREADY_IN_PROGRESS`.
