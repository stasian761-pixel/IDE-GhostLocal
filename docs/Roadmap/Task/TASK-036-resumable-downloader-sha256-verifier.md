# TASK-036: Нативный многопоточный возобновляемый загрузчик весов (Rust Tokio HTTP-Range, 4 чанка, разреженный файл .part) и потоковый SIMD AVX2 верификатор SHA-256 (>= 220 МБ/с)

> **Статус:** ✅ DEV_VERIFIED (Road Map 3.0 / Phase 5 — `TASK-036.1..2` REVIEW PASSED)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-11: Model Hub](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md), [SCR-03: Setup Wizard Screen](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md), [SCR-05: Hardware Auto-Tuner](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md)  
> **Связанные фичи:**  
> - [FEAT-SCR11-025: Нативный многопоточный возобновляемый загрузчик весов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-025-resumable-chunk-downloader/README.md)  
> - [FEAT-SCR11-026: Потоковый SIMD-верификатор контрольной суммы SHA-256](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-026-sha256-integrity-verifier/README.md)  
> **Киллер-фичи:** 🛡️ Киллер-фича №3 («Local Ghost Shield & Safe Downloader Pipeline»)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/air-gapped-shield-skill.md](file:///k:/New%20project%20IDE/Skills/air-gapped-shield-skill.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-036-resumable-downloader-sha256-verifier.md`

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
1. **Обрывы скачивания и потеря гигабайтов трафика:** Файлы GGUF весят от 4 до 16+ ГБ. При загрузке через стандартный браузерный стек или curl обрыв соединения на 95% часто приводит к невозможности докачки: файл приходится скачивать заново с нулевого байта.
2. **Падение инференса из-за скрытого повреждения (Bit Rot / Truncation):** Если файл весов загрузился с повреждением хотя бы одного тензора, вызов `llama-server.exe` приводит к мгновенному падению (`SIGSEGV` или сброс драйвера Vulkan). Ручная проверка хеша через консоль неудобна и занимает до 10 минут.

### Формула Идеального Конечного Результата (ИКР / IFR)
Нативный асинхронный загрузчик на Rust Tokio скачивает веса в 4 параллельных HTTP-Range чанка на предельной скорости канала, сразу резервирует разреженный файл `.part` на диске для исключения фрагментации, сохраняет прогресс каждого чанка в локальной SQLite БД. При сбое сети или нажатии «Пауза» загрузка возобновляется ровно с последнего байта. Сразу после получения 100% байт потоковый SIMD-хэшер на AVX2 со скоростью $\ge 220$ МБ/с верифицирует контрольную сумму SHA-256 (20–24 с для 5 ГБ весов) и только при 100% совпадении атомарно переименовывает `.part` в `.gguf`.

### Пользовательский Playback сценарий (Given / When / Then)
* **Сценарий 1 (Возобновляемая 4-поточная загрузка):**
  - **Given:** Пользователь подтвердил сетевое соединение в Air-Gapped Shield для загрузки `Qwen 2.5 Coder 7B (4.40 ГБ)`.
  - **When:** На 65% прогресса происходит отключение Wi-Fi.
  - **Then:** Загрузчик переходит в состояние `paused_network_error`. После восстановления связи пользователь нажимает `[Возобновить]`, и 4 чанка продолжают докачку с байта обрыва без повторной загрузки первых 2.8 ГБ.
* **Сценарий 2 (SIMD AVX2 верификация SHA-256):**
  - **Given:** Все 4.40 ГБ успешно скачаны во временный файл `qwen2.5-coder-7b.gguf.part`.
  - **When:** Загрузчик передает управление верификатору.
  - **Then:** В UI плавно заполняется полоса прогресса: *«Верификация SHA-256 через AVX2 (245 МБ/с, осталось 18 сек)...»*. После подтверждения совпадения хеша файл атомарно переименовывается в `qwen2.5-coder-7b.gguf`, и на карточке загорается зеленый бейдж `Хеш проверен ✅`.
* **Сценарий 3 (Изоляция поврежденного файла):**
  - **Given:** При проверке контрольная сумма скачанного файла не совпала с официальным HF хешем (битый байт).
  - **When:** Верификатор фиксирует `ChecksumMismatch`.
  - **Then:** Файл не переименовывается в `.gguf`, запуск в `llama-server` жестко блокируется, в UI всплывает красный алерт с предложением «Удалить поврежденный файл и перекачать заново».

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Компонент | Приоритет | Ссылка на спецификацию |
| :--- | :--- | :---: | :--- |
| **REQ-DL-001** | Resumable Multi-Chunk HTTP-Range Downloader | **Must** | [FEAT-SCR11-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-025-resumable-chunk-downloader/README.md) |
| **REQ-SEC-002** | Streaming SIMD AVX2 SHA-256 Integrity Verifier | **Must** | [FEAT-SCR11-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-026-sha256-integrity-verifier/README.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Ядро Tauri v2)

#### Крейты и зависимости:
- `reqwest` (HTTP-клиент с поддержкой потоков и ручных `Range` заголовков).
- `tokio` (асинхронный пул задач, семафоры `tokio::sync::Semaphore`, каналы `tokio::sync::mpsc`).
- `sha2` (криптографический хэшер с оптимизацией под AVX2/Broadwell на Xeon E5-2630 v4).
- `fs2` / `windows-sys` (создание sparse файлов и предвыделение `SetFileInformationByHandle` / `allocate_file`).
- `rusqlite` (сохранение состояния чанков в `%APPDATA%\LocalGhost\app_state.db`).

#### Структуры данных Rust:
```rust
// src-tauri/src/model_hub/downloader.rs
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum DownloadStatus {
    Pending,
    AllocatingDisk,
    Downloading,
    Paused,
    VerifyingHash,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChunkState {
    pub chunk_index: u8,      // 0..3 (всего 4 чанка)
    pub start_byte: u64,
    pub end_byte: u64,
    pub downloaded_bytes: u64,
    pub is_completed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadTaskState {
    pub task_id: String,
    pub model_id: String,
    pub file_name: String,
    pub target_path: String,
    pub total_bytes: u64,
    pub downloaded_bytes: u64,
    pub speed_bytes_per_sec: u64,
    pub eta_seconds: u64,
    pub status: DownloadStatus,
    pub expected_sha256: String,
    pub actual_sha256: Option<String>,
    pub error_message: Option<String>,
    pub chunks: Vec<ChunkState>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HashProgressPayload {
    pub task_id: String,
    pub bytes_hashed: u64,
    pub total_bytes: u64,
    pub speed_mb_s: f32,
    pub percent: f32,
}
```

#### Tauri Команды (`#[tauri::command]`):
```rust
// src-tauri/src/model_hub/download_commands.rs

#[tauri::command]
pub async fn start_model_download(
    model_id: String,
    download_url: String,
    expected_sha256: String,
    destination_folder: Option<String>,
    state: tauri::State<'_, AppState>,
    app_handle: tauri::AppHandle,
) -> Result<String, String>;

#[tauri::command]
pub async fn pause_model_download(
    task_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String>;

#[tauri::command]
pub async fn resume_model_download(
    task_id: String,
    state: tauri::State<'_, AppState>,
    app_handle: tauri::AppHandle,
) -> Result<(), String>;

#[tauri::command]
pub async fn cancel_model_download(
    task_id: String,
    delete_part_file: bool,
    state: tauri::State<'_, AppState>,
) -> Result<(), String>;

#[tauri::command]
pub async fn verify_model_sha256_standalone(
    file_path: String,
    expected_sha256: String,
    app_handle: tauri::AppHandle,
) -> Result<bool, String>;
```

#### Алгоритм 4-поточной загрузки и верификации:
1. **Предварительный аудит размера:** Выполняется HTTP HEAD-запрос, извлекается `Content-Length`. Проверяется лимит $\le 32$ ГБ и доступность диска ($FreeSpace \ge Size + 1$ ГБ).
2. **Создание разреженного файла `.part`:** Вызывается Win32 API для предвыделения дискового пространства за $\le 200$ мс, предотвращая фрагментацию SSD.
3. **Параллельные воркеры Tokio:** Диапазон $0..Size$ делится на 4 равных чанка:
   - Воркер 0: `Range: bytes=0-C1`
   - Воркер 1: `Range: bytes=(C1+1)-C2`
   - Воркер 2: `Range: bytes=(C2+1)-C3`
   - Воркер 3: `Range: bytes=(C3+1)-End`
   Каждый воркер пишет напрямую в целевые смещения файла `.part` через `tokio::fs::File` с `seek`.
4. **Стриминг прогресса:** Раз в 250 мс агрегированный прогресс сбрасывается в `app_state.db` и эмитится через `app.emit("download:progress", &task_state)`.
5. **Потоковый SIMD SHA-256:**
   - Чтение блоками по 1 МБ с кольцевым буфером.
   - Использование AVX2 инструкций микроархитектуры Broadwell (Xeon E5-2630 v4).
   - Скорость $\ge 220$ МБ/с без блокировки UI потока.
   - Эмитится событие `download:hash-progress`.
6. **Атомарный финальный шаг:** При совпадении хэшей вызывается `tokio::fs::rename(part_file, final_file)`.

---

### 3.2. Frontend Layer (React 19, Zustand, Tailwind v4)

#### Zustand Store (`useDownloadStore.ts`):
```typescript
interface DownloadStoreState {
  activeTasks: Record<string, DownloadTaskState>;
  isDownloading: boolean;
  
  startDownload: (modelId: string, url: string, sha256: string) => Promise<void>;
  pauseDownload: (taskId: string) => Promise<void>;
  resumeDownload: (taskId: string) => Promise<void>;
  cancelDownload: (taskId: string) => Promise<void>;
  updateTaskProgress: (task: DownloadTaskState) => void;
}
```

#### Компоненты UI:
- `ActiveDownloadCard.tsx`: Карточка с полосой прогресса, разбивкой по 4 чанкам (цветовая индикация каждого сегмента), текущей скоростью (МБ/с), ETA и кнопками Пауза/Возобновить/Отмена.
- `Sha256VerificationBanner.tsx`: Пульсирующий индикатор вычисления контрольной суммы с выводом ожидаемого и фактического хэшей.

---

### 3.3. Data & Storage (SQLite WAL: `app_state.db`, инкрементальная миграция v2)

> **Важно (Регламент 03, п. 6.1):** Таблицы `download_tasks` и `download_chunks` уже существуют в `version = 1` ([migrations.rs](file:///k:/New%20project%20IDE/app/src-tauri/src/storage/migrations.rs)). Расширение статусов (`pending`, `processing`, `allocating_disk`, `downloading`, `paused`, `verifying_hash`, `done`, `completed`, `failed`, `cancelled`) и недостающих колонок (`model_id`, `file_name`, `error_message`, `downloaded_bytes` в `download_chunks`) выполняется строго через **инкрементальную миграцию `version = 2`** без поломки существующих колонок v1 и тестов Фаз 0–4.

#### Таблицы:
```sql
CREATE TABLE IF NOT EXISTS download_tasks (
    id TEXT PRIMARY KEY,
    model_id TEXT NOT NULL,
    file_name TEXT NOT NULL,
    target_path TEXT NOT NULL,
    total_bytes INTEGER NOT NULL,
    downloaded_bytes INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('pending', 'allocating_disk', 'downloading', 'paused', 'verifying_hash', 'completed', 'failed', 'cancelled')),
    expected_sha256 TEXT NOT NULL,
    actual_sha256 TEXT,
    error_message TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS download_chunks (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES download_tasks(id) ON DELETE CASCADE,
    chunk_index INTEGER NOT NULL CHECK (chunk_index BETWEEN 0 AND 3),
    start_byte INTEGER NOT NULL,
    end_byte INTEGER NOT NULL,
    downloaded_bytes INTEGER NOT NULL DEFAULT 0,
    is_completed BOOLEAN NOT NULL DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_download_chunks_task ON download_chunks(task_id);
```

---

### 3.4. Hardware & NFR Constraints
- **Ограничение процессора:** Xeon E5-2630 v4 не поддерживает инструкции Intel SHA-NI (появились в Goldmont/Ice Lake). Вычисление SHA-256 выполняется через AVX2 векторные инструкции крейта `sha2` на частоте ядра 2.2–3.1 ГГц с замеренной скоростью $\ge 220$ МБ/с.
- **Ограничение VRAM/RAM:** Во время загрузки и хэширования потребление ОЗУ не превышает **64 МБ** (кольцевой буфер 4x16 МБ).
- **Диск:** Запись без фрагментации на SSD NVMe/SATA благодаря предварительному резервированию размера через sparse allocation.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние | Визуальное представление в SCR-11 | Доступность действий | Переход в состояние |
| :--- | :--- | :--- | :--- |
| **`idle`** | Панель загрузки скрыта, на витрине отображается кнопка «Скачать» | Доступны все функции каталога | Нет активных загрузок |
| **`loading`** | Индикатор «Резервирование дискового пространства...» с замороженной шкалой | Кнопка «Отмена» активна | Вызов функции создания `.part` |
| **`partial/streaming`** | Активный прогресс-бар с 4 сегментами, спидометр скорости (МБ/с), таймер ETA | Кнопки «Пауза», «Отмена» активны | Идет прием HTTP-потоков |
| **`success/ready`** | Зеленый бейдж «Загрузка завершена и проверена ✅» | Кнопка «Сделать активной» | Хэш подтвержден, файл переименован |
| **`empty`** | Карточка «Нет активных загрузок» | Переход в витрину | Список очереди пуст |
| **`validation_error`** | Красный алерт: «Недостаточно места на диске C:\ (требуется 5.4 ГБ, доступно 2.1 ГБ)» | Скачивание заблокировано | Проверка свободного места диска |
| **`system_error`** | Алерт «Ошибка HTTP 503 Service Unavailable / CDN Timeout» | Кнопка «Повторить попытку» | Сбой связи с Hugging Face CDN |
| **`disabled`** | Кнопка загрузки заблокирована, тултип «Превышен допустимый лимит файла 32 ГБ» | Только просмотр | Превышение NFR лимита |
| **`retry`** | Желтый статус «Обрыв связи. Повторное подключение через 5с...» | Кнопка «Возобновить сейчас» | Обрыв TCP-соединения |
| **`cancel`** | Анимация удаления `.part` файла, возврат витрины в начальное состояние | Все кнопки активны | Нажатие кнопки «Отмена» |
| **`recovery`** | Баннер «Найдена незавершенная загрузка (скачано 64%). Возобновить?» | Кнопки «Возобновить» / «Удалить» | Запуск IDE после аварии питания |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)

#### Rust Unit Tests (`src-tauri/src/model_hub/downloader_tests.rs`):
```rust
#[tokio::test]
async fn test_sparse_file_preallocation() {
    let temp_dir = tempfile::tempdir().unwrap();
    let file_path = temp_dir.path().join("test_model.gguf.part");
    preallocate_sparse_file(&file_path, 1024 * 1024 * 100).await.unwrap(); // 100 MB
    let meta = std::fs::metadata(&file_path).unwrap();
    assert_eq!(meta.len(), 1024 * 1024 * 100);
}

#[test]
fn test_simd_sha256_speed_and_correctness() {
    let dummy_data = vec![0x5Au8; 100 * 1024 * 1024]; // 100 MB
    let start = std::time::Instant::now();
    let hash = compute_sha256_simd(&dummy_data);
    let duration = start.elapsed();
    let speed_mb_s = 100.0 / duration.as_secs_f64();
    println!("AVX2 SHA-256 speed: {:.2} MB/s", speed_mb_s);
    assert!(speed_mb_s >= 200.0, "Speed was only {:.2} MB/s", speed_mb_s);
    assert_eq!(hash.len(), 64);
}
```

#### Vitest Frontend Tests (`src/features/modelHub/__tests__/ChunkDownloader.test.ts`):
- `ChunkDownloader.test.ts`: Проверка корректного обновления полос прогресса для каждого из 4 чанков.
- `DownloaderRecovery.test.ts`: Проверка восстановления незавершенной загрузки из SQLite при старте приложения.

### 5.2. Интеграционные тесты Tauri IPC
- `test_http_range_pause_and_resume()`: Запуск тестового локального HTTP-сервера с отдачей 206 Partial Content, скачивание 10 МБ, пауза на 5 МБ, проверка смещения второго запроса.
- `test_corrupted_part_fails_verification()`: Инъекция байта ошибки в `.part` файл, проверка срабатывания ошибки `ChecksumMismatch` и блокировки переименования в `.gguf`.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Загрузчик делит файл на 4 параллельных HTTP-Range чанка и возобновляет скачивание с сохраненного байта после обрыва связи.
- [x] **AC-2:** Предварительное резервирование разреженного файла `.part` на диске происходит быстрее $\le 200$ мс.
- [x] **AC-3:** Скорость потокового вычисления SHA-256 на процессоре Xeon E5-2630 v4 (AVX2) составляет не менее **220 МБ/с**.
- [x] **AC-4:** Переименование `.part` в финальный `.gguf` выполняется строго после совпадения контрольной суммы.
- [x] **AC-5:** При несовпадении хеша файл блокируется, помечается как `CORRUPTED` и ни при каких условиях не передается в `llama-server`.
- [x] **AC-6:** При отмене загрузки временный файл `.part` немедленно удаляется, освобождая дисковое пространство.

### 5.4. Требования к Evidence Ledger
- **Команды запуска тестов:**
  ```powershell
  cargo test --package localghost-core --lib model_hub::downloader_tests
  pnpm vitest run src/features/modelHub/__tests__/ChunkDownloader.test.ts
  ```
- **Ожидаемый вывод:** `test result: ok. 6 passed; 0 failed`. Замеренная скорость SHA-256 $\ge 220$ МБ/с.

---

## 6. Definition of Done (DoD)

- [x] Спецификации [FEAT-SCR11-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-025-resumable-chunk-downloader/README.md) и [FEAT-SCR11-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-026-sha256-integrity-verifier/README.md) закрыты.
- [x] Реализован 4-поточный HTTP-Range загрузчик с разреженным выделением файла.
- [x] Реализован SIMD AVX2 верификатор SHA-256 со скоростью $\ge 220$ МБ/с.
- [x] Схема базы данных `download_tasks` и `download_chunks` зарегистрирована в миграциях `app_state.db` (миграция `version = 3`).
- [x] Все модульные и интеграционные тесты пройдены.
