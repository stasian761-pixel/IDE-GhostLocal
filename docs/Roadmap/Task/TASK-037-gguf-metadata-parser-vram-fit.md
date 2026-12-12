# TASK-037: Парсер бинарных заголовков GGUF v3 (<20 мс) без загрузки весов в RAM, менеджер локального хранилища с Drag & Drop и динамический диспетчер VRAM Fit с горячей активацией модели

> **Статус:** ✅ DEV_VERIFIED (Road Map 3.0 / Phase 5 — `TASK-037.1..2` REVIEW PASSED)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-11: Model Hub](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md), [SCR-01: Welcome Screen](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md), [SCR-02: Main Workspace](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-05: Hardware Auto-Tuner](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md)  
> **Связанные фичи:**  
> - [FEAT-SCR11-027: Менеджер локального хранилища, Drag & Drop и инспектор метаданных GGML](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-027-local-model-storage-inspector/README.md)  
> - [FEAT-SCR11-028: Динамический калькулятор VRAM Fit и диспетчер горячей активации](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-028-vram-fit-hot-swap-dispatcher/README.md)  
> **Киллер-фичи:** 🚀 Киллер-фича №1 («Hardware Auto-Tuner & Dynamic VRAM Fit Dispatcher»)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/hardware-budget-sidecar-skill.md](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar-skill.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-037-gguf-metadata-parser-vram-fit.md`

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
1. **Паралич системы при инспекции тяжелых файлов:** У разработчиков хранятся скачанные модели GGUF (4–16 ГБ). В других инструментах попытка просмотреть параметры модели приводит к аллокации сотен мегабайт или полному зависанию интерфейса, пока парсер читает файл целиком.
2. **Слепая смена моделей и вылеты по VRAM:** При смене модели пользователь не знает, поместится ли она в 8 ГБ видеопамяти видеокарты AMD Radeon RX 580. Попытка переключения «вслепую» приводит к падению драйвера видеокарты из-за Out-Of-Memory (OOM) или необходимости перезапуска всей IDE.

### Формула Идеального Конечного Результата (ИКР / IFR)
Пользователь просто перетаскивает `.gguf` файл мышью в окно IDE (Drag & Drop). Нативный Rust-парсер считывает бинарный заголовок GGML/GGUF v3 за $\le 20$ мс, читая строго первые килобайты файла без загрузки тензоров в RAM. На карточке модели мгновенно рассчитывается шкала **VRAM Fit** под профиль RX 580 (зеленый = 100% GPU, желтый = гибрид с RAM). При клике `[Сделать активной]` диспетчер за $\le 1.5$ с чисто выгружает прежнюю модель и инициализирует новую в `llama-server.exe` без перезапуска окна и потери открытых вкладок.

### Пользовательский Playback сценарий (Given / When / Then)
* **Сценарий 1 (Импорт GGUF через Drag & Drop и парсинг заголовка):**
  - **Given:** Пользователь открыл экран `SCR-11: Model Hub (Вкладка «Локальные модели»)`.
  - **When:** Пользователь перетаскивает файл `DeepSeek-Coder-6.7B-Q5_K_M.gguf` (4.8 ГБ) из проводника Windows в область окна IDE.
  - **Then:** Область подсвечивается бирюзовой рамкой `[Отпустите файл для импорта]`. В течение 18 мс парсер извлекает: архитектуру `llama`, 32 слоя, 4096 контекст, 32 attention heads. Модель появляется в списке с точными параметрами без задержки UI.
* **Сценарий 2 (Инспекция VRAM Fit шкалы):**
  - **Given:** В списке локальных моделей отображаются `Qwen 2.5 Coder 7B` и `Qwen 2.5 Coder 14B`.
  - **When:** Пользователь просматривает карточки.
  - **Then:** На карточке 7B горит зеленый бейдж `🟢 100% GPU VRAM Fit (6.55 ГБ / 8.00 ГБ, Headroom 1642 МБ)`. На карточке 14B горит желтый бейдж `🟡 Hybrid Offload (30 слоев GPU / 18 слоев CPU, Ожидаемая скорость: 4–7 т/с)`.
* **Сценарий 3 (Горячая смена модели Hot-Swap):**
  - **Given:** Активна модель `Qwen 2.5 Coder 7B`.
  - **When:** Пользователь нажимает кнопку `[🚀 Сделать активной]` у модели `Qwen 2.5 Coder 14B`.
  - **Then:** В течение 1.2 с сайдкар `llama-server.exe` перезапускается с параметрами `-ngl 30 --threads 10`, в статус-баре SCR-02 обновляется имя модели, а пользователь получает уведомление «Модель 14B активирована в гибридном режиме».

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Компонент | Приоритет | Ссылка на спецификацию |
| :--- | :--- | :---: | :--- |
| **REQ-FS-001** | Fast GGUF v3 Binary Header Parser & Drag & Drop | **Must** | [FEAT-SCR11-027](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-027-local-model-storage-inspector/README.md) |
| **REQ-HW-002** | Dynamic VRAM Fit Gauge & Hot-Swap Dispatcher | **Must** | [FEAT-SCR11-028](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-028-vram-fit-hot-swap-dispatcher/README.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Ядро Tauri v2)

#### Крейты и зависимости:
- `byteorder` (чтение Little-Endian целых чисел и чисел с плавающей точкой из бинарного потока).
- `notify` (слежение за добавлением/удалением файлов в директории `models/`).
- `windows-sys` (создание жестких ссылок `CreateHardLinkW` или символических ссылок при Drag & Drop).
- `rusqlite` (обновление таблицы `model_registry`).

#### Структуры данных Rust:
```rust
// src-tauri/src/model_hub/gguf_parser.rs
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const GGUF_MAGIC: u32 = 0x46554747; // "GGUF" в little-endian

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GgufHeaderMetadata {
    pub magic: u32,
    pub version: u32,
    pub tensor_count: u64,
    pub metadata_kv_count: u64,
    pub architecture: String,
    pub block_count: u32,       // число слоев (n_layer)
    pub context_length: u32,    // context window
    pub embedding_length: u32,  // n_embd
    pub feed_forward_length: u32,
    pub head_count: u32,
    pub head_count_kv: u32,
    pub file_size_bytes: u64,
    pub quantization_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VramFitCalculation {
    pub total_vram_mb: u32,          // 8192 под RX 580
    pub usable_vram_mb: u32,         // 7300 (1080p) / 6900 (4K)
    pub system_headroom_mb: u32,     // DWM + Vulkan context
    pub weights_vram_mb: u32,
    pub kv_cache_vram_mb: u32,
    pub estimated_total_used_mb: u32,
    pub fit_category: String,        // "gpu_full" | "hybrid" | "oom_hazard"
    pub recommended_ngl: u32,
    pub recommended_cpu_threads: u32,
    pub estimated_tokens_sec: f32,
}
```

#### Tauri Команды (`#[tauri::command]`):
```rust
// src-tauri/src/model_hub/model_commands.rs

#[tauri::command]
pub async fn parse_gguf_metadata(
    file_path: String,
) -> Result<GgufHeaderMetadata, String>;

#[tauri::command]
pub async fn get_installed_local_models(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<InstalledModelInfo>, String>;

#[tauri::command]
pub async fn calculate_model_vram_fit(
    file_path: String,
    target_context_tokens: Option<u32>,
    display_resolution: Option<String>, // "1080p" | "4k"
    state: tauri::State<'_, AppState>,
) -> Result<VramFitCalculation, String>;

#[tauri::command]
pub async fn hot_swap_active_model(
    model_id: String,
    ngl_layers: Option<u32>,
    state: tauri::State<'_, AppState>,
    app_handle: tauri::AppHandle,
) -> Result<HotSwapResult, String>;

#[tauri::command]
pub async fn delete_local_model_file(
    model_id: String,
    to_recycle_bin: bool,
    state: tauri::State<'_, AppState>,
) -> Result<(), String>;
```

#### Алгоритм бинарного парсинга GGUF v3:
1. Открывается `File::open(path)` и оборачивается в `BufReader`.
2. Читается ровно 4 байта: проверка `magic == 0x46554747`. При несовпадении немедленно возвращается `Err("INVALID_GGUF_MAGIC")`.
3. Читается версия (u32: 2 или 3).
4. Читаются `tensor_count` (u64) и `metadata_kv_count` (u64).
5. В цикле читаются пары ключ-значение KV. Значения типизированы (STRING, UINT32, INT32, FLOAT32, BOOL, ARRAY).
6. Извлекаются ключевые поля: `general.architecture`, `*.block_count`, `*.context_length`, `*.embedding_length`.
7. **Внимание:** Чтение завершается до достижения блока тензоров! Общий объем прочитанных данных не превышает 64 КБ, время парсинга на SSD $\le 20$ мс.

#### Формула VRAM Fit:
```text
VRAM_used = VRAM_dwm(500) + VRAM_vulkan(500) + Weights_mb + KV_cache_mb
KV_cache_mb = (2 * n_layers * n_heads_kv * head_dim * context_tokens * bytes_per_element) / (1024 * 1024)
Если VRAM_used <= 7300 (1080p) -> GpuFullFit (ngl = block_count)
Если VRAM_used > 7300 -> HybridOffload (ngl рассчитывается пропорционально оставшейся памяти)
```

---

### 3.2. Frontend Layer (React 19, Zustand, Tailwind v4)

#### Zustand Store (`useLocalModelsStore.ts`):
```typescript
interface LocalModelsState {
  installedModels: InstalledModelInfo[];
  selectedModel: InstalledModelInfo | null;
  selectedModelMetadata: GgufHeaderMetadata | null;
  vramFitInfo: VramFitCalculation | null;
  isInspecting: boolean;
  isHotSwapping: boolean;
  isDraggingFile: boolean;
  
  scanLocalFolder: () => Promise<void>;
  inspectModel: (model: InstalledModelInfo) => Promise<void>;
  activateModel: (modelId: string, customNgl?: number) => Promise<void>;
  deleteModel: (modelId: string) => Promise<void>;
  handleDropFile: (filePath: string) => Promise<void>;
}
```

#### Компоненты UI:
- `LocalModelsList.tsx`: Список файлов с их размерами, бейджами активного статуса и кнопками управления.
- `GgufInspectorCard.tsx`: Карточка с разобранными параметрами: архитектура, размер контекста, число слоев, тип квантования.
- `VramFitGauge.tsx`: Визуальная полоса видеопамяти 8GB с цветовыми секторами (система, веса, KV-кэш, свободный Headroom).

---

### 3.3. Data & Storage & DRY Reuse (SQLite: `app_state.db`, инкрементальная миграция v2)

> **Инвариант DRY (Правило 07):** НЕ дублировать уже работающие модули Фазы 1 ([commands/vram.rs](file:///k:/New%20project%20IDE/app/src-tauri/src/commands/vram.rs), [commands/models.rs](file:///k:/New%20project%20IDE/app/src-tauri/src/commands/models.rs), `ModelHotSwapDispatcher`, `modelRegistryStore.ts`). Парсер GGUF v3 и Drag & Drop интегрируются поверх существующего `model_registry` (расширяемого в миграции v2 полями `file_size_bytes`, `architecture`, `block_count`, `sha256` без поломки колонок v1). Перед расширением/оптимизацией существующих модулей согласовать с пользователем.

Таблица `model_registry` (v1 + миграция v2):
- Существующие v1: `id`, `model_name`, `gguf_path`, `parameter_size`, `quantization`, `context_length`, `n_gpu_layers`, `is_active`, `created_at`, `updated_at`, `deleted_at`.
- Добавляемые в v2: `file_size_bytes INTEGER`, `architecture TEXT`, `block_count INTEGER`, `sha256 TEXT`.

---

### 3.4. Hardware & NFR Constraints
- **Память и процессор:** Парсер считывает $\le 64$ КБ бинарных данных, что гарантирует время парсинга $\le 20$ мс без всплесков использования RAM.
- **Ограничения RX 580:** Гарантия запаса Headroom $\ge 892$ МБ (1080p) / $\ge 492$ МБ (4K) для предотвращения сбоев Windows TDR.
- **Горячая смена:** Перезапуск `llama-server.exe` с новыми весами $\le 1.5$ с.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние | Визуальное представление в SCR-11 | Доступность действий | Переход в состояние |
| :--- | :--- | :--- | :--- |
| **`idle`** | Список установленных моделей с бейджами VRAM Fit, активная модель отмечена галочкой | Все кнопки активны | Завершение сканирования каталога |
| **`loading`** | Скелетон списка моделей, спиннер чтения каталога с диска | Блокировка действий | Открытие вкладки «Локальные» |
| **`partial/streaming`** | Спиннер у карточки файла во время парсинга заголовка GGUF (<20 мс) | Остальной интерфейс активен | Клик по новому файлу |
| **`success/ready`** | Зеленый бейдж `🟢 АКТИВНА В ПАМЯТИ` у выбранной модели | Кнопка «Перезагрузить» активна | Завершение горячего переключения |
| **`empty`** | Пустая корзина с кнопкой «Перетащите сюда .gguf файл или скачайте из каталога» | Дроп-зона активна | В папке `models/` нет файлов |
| **`validation_error`** | Красный алерт: «Файл не является валидным GGUF (неверная сигнатура 0x...)» | Файл не добавляется в реестр | Попытка импорта поврежденного файла |
| **`system_error`** | Алерт: «Не удалось выгрузить процесс llama-server.exe (код ошибки Win32)» | Кнопка «Принудительный рестарт» | Зависание сайдкара |
| **`disabled`** | Кнопка «Удалить» заблокирована для активной модели в рантайме | Доступно только переключение | Модель в данный момент в VRAM |
| **`retry`** | Повторная попытка захвата дескриптора файла после освобождения проводником | Кнопка «Повторить» | Временная блокировка Win32 |
| **`cancel`** | Отмена Drag & Drop при уводе курсора за пределы окна | Возврат к списку | Курсор покинул окно IDE |
| **`recovery`** | Сообщение: «Ошибка активации модели. Автоматический возврат к стабильной Qwen 2.5 7B» | Система восстановлена | Сбой аллокации слоев новой модели |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)

#### Rust Unit Tests (`src-tauri/src/model_hub/gguf_parser_tests.rs`):
```rust
#[test]
fn test_parse_gguf_v3_header_valid_file() {
    let dummy_gguf = create_mock_gguf_header("qwen2", 28, 16384, "Q4_K_M");
    let header = parse_gguf_bytes(&dummy_gguf).unwrap();
    assert_eq!(header.magic, GGUF_MAGIC);
    assert_eq!(header.architecture, "qwen2");
    assert_eq!(header.block_count, 28);
    assert_eq!(header.context_length, 16384);
}

#[test]
fn test_parse_gguf_invalid_magic_fails() {
    let invalid_data = vec![0x00, 0x01, 0x02, 0x03];
    let result = parse_gguf_bytes(&invalid_data);
    assert!(result.is_err());
    assert_eq!(result.unwrap_err(), "INVALID_GGUF_MAGIC");
}

#[test]
fn test_vram_fit_calculation_rx580() {
    let fit = calculate_vram_fit_internal(4400, 28, 16384, 8192, "1080p");
    assert_eq!(fit.fit_category, "gpu_full");
    assert_eq!(fit.recommended_ngl, 28);
    assert!(fit.estimated_total_used_mb <= 7300);
}
```

#### Vitest Frontend Tests (`src/features/modelHub/__tests__/VramGauge.test.tsx`):
- `VramGauge.test.tsx`: Проверка отображения сегментов шкалы VRAM (Веса + KV-кэш + Буфер ОС) и корректности цветовых индикаторов.
- `HotSwapButton.test.tsx`: Проверка отправки IPC-команды `hot_swap_active_model` и блокировки повторных нажатий во время выполнения.

### 5.2. Интеграционные тесты Tauri IPC
- `test_gguf_parser_performance()`: Замер времени чтения заголовка 5 ГБ файла: строго $\le 20$ мс.
- `test_hot_swap_sidecar_lifecycle()`: Вызов горячей смены модели, проверка завершения старого процесса `llama-server.exe` и успешного запуска нового с флагом `-ngl`.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Время парсинга бинарного заголовка GGUF файла любого объема не превышает **20 мс**.
- [x] **AC-2:** Перетаскивание файла `.gguf` из проводника Windows мгновенно регистрирует модель в каталоге.
- [x] **AC-3:** Шкала VRAM Fit точно рассчитывает потребление видеопамяти под RX 580 с учетом резерва Windows DWM и KV-кэша.
- [x] **AC-4:** Переключение активной модели занимает не более **1.5 секунд** без перезапуска IDE.
- [x] **AC-5:** Удаление активной в данный момент модели заблокировано для предотвращения падения сайдкара.
- [x] **AC-6:** При сбое запуска новой модели происходит автоматический откат на базовую рабочую конфигурацию.

### 5.4. Требования к Evidence Ledger
- **Команды запуска тестов:**
  ```powershell
  cargo test --package localghost-core --lib model_hub::gguf_parser_tests
  pnpm vitest run src/features/modelHub/__tests__/VramGauge.test.tsx
  ```
- **Ожидаемый вывод:** `test result: ok. 8 passed; 0 failed`. Время выполнения $\le 300$ мс.

---

## 6. Definition of Done (DoD)

- [x] Спецификации [FEAT-SCR11-027](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-027-local-model-storage-inspector/README.md) и [FEAT-SCR11-028](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-028-vram-fit-hot-swap-dispatcher/README.md) полностью закрыты кодом и тестами.
- [x] Реализован бинарный парсер заголовка GGUF v3 (<20 мс) без чтения тензоров.
- [x] Интегрирован Drag & Drop обработчик файлов `.gguf`.
- [x] Реализован расчет VRAM Fit и диспетчер горячей смены моделей `llama-server.exe`.
- [x] Пройдены все тесты приемки.
