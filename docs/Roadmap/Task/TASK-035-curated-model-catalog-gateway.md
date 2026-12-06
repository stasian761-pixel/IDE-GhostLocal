# TASK-035: Витрина проверенного каталога моделей (Model Hub), классификатор под RX 580 / CPU, и защитный сетевой шлюз Air-Gapped Gateway с ручным подтверждением соединения пользователем

> **Статус:** ✅ DEV_VERIFIED (Road Map 3.0 / Phase 5 — `TASK-035.1..2` REVIEW PASSED)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-11: Model Hub](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md), [SCR-01: Welcome Screen](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md), [SCR-03: Setup Wizard Screen](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md), [SCR-05: Hardware Auto-Tuner](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md)  
> **Связанные фичи:**  
> - [FEAT-SCR11-023: Витрина проверенного каталога и классификатор моделей](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-023-curated-model-catalog/README.md)  
> - [FEAT-SCR11-024: Защитный сетевой шлюз Air-Gapped Shield и контроль подключений](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md)  
> **Киллер-фичи:** 🛡️ Киллер-фича №3 («Local Ghost Shield / Физический экран приватности»)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/air-gapped-shield-skill.md](file:///k:/New%20project%20IDE/Skills/air-gapped-shield-skill.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-035-curated-model-catalog-gateway.md`

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
1. **Хаос квантований и фатальные OOM-ошибки:** На Hugging Face представлены десятки тысяч GGUF-репозиториев со специфическими суффиксами (`Q4_K_M`, `IQ3_XXS`, `Q8_0`). Неопытный разработчик загружает неподходящие FP16-веса (30+ ГБ) или 70B модели, которые вызывают падение драйвера AMD из-за исчерпания 8GB VRAM видеокарты RX 580.
2. **Паранойя сетевых утечек в AI-инструментах:** Закрытые редакторы (Cursor, GitHub Copilot) в фоновом режиме отправляют телеметрию, дампы кода и токены на серверы третьих лиц. Инженеры в закрытых контурах (NDA, Enterprise) не имеют права запускать инструменты с открытыми внешними сокетами.

### Формула Идеального Конечного Результата (ИКР / IFR)
IDE по умолчанию функционирует в режиме абсолютной сетевой изоляции (100% Air-Gapped, сокеты строго `127.0.0.1`). При открытии Model Hub экран за $\le 15$ мс из встроенного локального манифеста отрисовывает проверенную витрину SOTA-моделей с автоматической классификацией под профиль **AMD RX 580 (8GB VRAM) + Xeon E5-2630 v4**. При попытке загрузки весов ядро Rust перехватывает операцию, открывает модальное окно шлюза **Air-Gapped Shield** с исчерпывающей декларацией удаленного хоста (`cdn-lfs.huggingface.co`), порта (443 TLS 1.3), контрольной суммы SHA-256 и объема трафика. Соединение открывается строго после явного клика пользователя `[Разрешить]` и физически закрывается сразу после скачивания.

### Пользовательский Playback сценарий (Given / When / Then)
* **Сценарий 1 (Просмотр и фильтрация каталога под RX 580):**
  - **Given:** Пользователь открыл экран `SCR-11: Model Hub`.
  - **When:** Пользователь нажимает на фильтр `[100% GPU VRAM]`.
  - **Then:** Каталог мгновенно фильтрует карточки, выдвигая на первый план `Qwen 2.5 Coder 7B Instruct (Q4_K_M)` (28 слоев в 8GB VRAM, 4.40 ГБ весов, скорость 30–34 т/с, запас VRAM $\ge 1.6$ ГБ).
* **Сценарий 2 (Срабатывание сетевого шлюза User Consent Gate):**
  - **Given:** Модели нет на диске. Пользователь нажимает кнопку `[Скачать веса]`.
  - **When:** Происходит обращение к внешнему сетевому транспорту.
  - **Then:** Ядро Rust блокирует сокет и генерирует событие `shield://consent-required`. В UI всплывает защитное модальное окно с зеленым щитом:
    - *Целевой хост:* `https://huggingface.co/.../qwen2.5-coder-7b-instruct-q4_k_m.gguf`
    - *Размер:* 4.40 ГБ
    - *SHA-256:* `a8f9...31c2`
    - *Гарантия:* «Ваш исходный код, промпты и ключи не покидают компьютер. Соединение будет открыто только для скачивания весов».
* **Сценарий 3 (Отказ пользователя или завершение):**
  - **Given:** Открыто модальное окно Air-Gapped Shield.
  - **When:** Пользователь нажимает `Esc` («Отклонить»).
  - **Then:** Сокет не создается, статус-бар сохраняет индикатор `🛡️ Air-Gapped Shield: 100% Local`, в лог безопасности записывается событие отказа `AUDIT_REJECTED`.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Компонент | Приоритет | Ссылка на спецификацию |
| :--- | :--- | :---: | :--- |
| **REQ-AI-001** | Curated Model Catalog & Hardware Sizing Engine | **Must** | [FEAT-SCR11-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-023-curated-model-catalog/README.md) |
| **REQ-SEC-001** | Air-Gapped Network Gateway & User Consent Shield | **Must** | [FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md) |
| **REQ-SEC-002** | DPAPI Protected Storage for Hugging Face Tokens | **Should** | [FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md) |
| **REQ-SEC-003** | Web Search & URL Reader Gateway (Поиск в интернете и загрузка страниц по ссылкам со строгим ручным подтверждением Air-Gapped Consent) | **Must** | [FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Ядро Tauri v2)

#### Крейты и зависимости:
- `reqwest` (клиент с отключенной глобальной телеметрией, кастомным DNS и пулом соединений).
- `windows-sys` / `dpapi` (Windows DPAPI `CryptProtectData` для безопасного хранения `HF_TOKEN`).
- `tokio` (асинхронный рантайм, таймауты, каналы `tokio::sync::oneshot` для ожидания согласия юзера).
- `tracing` (аудит-журнал `shield_gateway.log`).

#### Структуры данных Rust:
```rust
// src-tauri/src/model_hub/catalog.rs
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum HardwareFitCategory {
    GpuFullFit,      // 100% слоев в VRAM RX 580 (8GB)
    GpuCpuHybrid,    // Часть слоев на GPU, часть на Xeon AVX2
    CpuOnly,         // 0 МБ VRAM (Эмбеддинги для RAG nomic-embed)
    OomHazard,       // Превышает лимит RAM/VRAM
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CuratedModelMetadata {
    pub id: String,
    pub name: String,
    pub author: String,
    pub quantization: String,
    pub parameter_size: String, // "7B", "14B", "0.1B"
    pub file_size_bytes: u64,
    pub sha256: String,
    pub download_url: String,
    pub context_length_default: u32,
    pub recommended_ngl: u32,
    pub fit_category: HardwareFitCategory,
    pub tags: Vec<String>,
    pub description_ru: String,
    pub hf_repo_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkConsentRequest {
    pub request_id: String,
    pub target_host: String,
    pub resolved_ip: Option<String>,
    pub file_name: String,
    pub file_size_bytes: u64,
    pub sha256_checksum: String,
    pub purpose: String,
    pub timestamp: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkConsentResponse {
    pub request_id: String,
    pub granted: bool,
    pub remember_for_session: bool,
}
```

#### Tauri Команды (`#[tauri::command]`):
```rust
// src-tauri/src/model_hub/commands.rs

#[tauri::command]
pub async fn get_curated_models(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<CuratedModelMetadata>, String>;

#[tauri::command]
pub async fn request_network_consent(
    model_id: String,
    state: tauri::State<'_, AppState>,
    app_handle: tauri::AppHandle,
) -> Result<NetworkConsentRequest, String>;

#[tauri::command]
pub async fn submit_network_consent(
    response: NetworkConsentResponse,
    state: tauri::State<'_, AppState>,
) -> Result<bool, String>;

#[tauri::command]
pub async fn set_huggingface_token(
    token: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String>;

#[tauri::command]
pub async fn get_shield_network_status(
    state: tauri::State<'_, AppState>,
) -> Result<ShieldNetworkStatus, String>;
```

#### Логика шлюза Air-Gapped Shield (Раздельные профили по Регламенту 01):
1. Существующий `AirGappedNetworkShield` ([network_shield.rs](file:///k:/New%20project%20IDE/app/src-tauri/src/security/network_shield.rs)) **не переписывается и не заменяется** жёстким HF-фильтром (чтобы сохранить работающий Git Remote Gateway из `TASK-030`). Вместо этого вводятся **3 изолированных профиля шлюза**:
   - **`ModelHubHf` (Шлюз №1):** валидируется строгим Regex белого списка `^(huggingface\.co|cdn-lfs\.huggingface\.co|[a-z0-9\-]+\.r2\.cloudflarestorage\.com)$`. Любые другие домены в этом профиле отклоняются с ошибкой `BLOCKED_BY_AIR_GAPPED_SHIELD`.
   - **`GitRemote` (Шлюз №2):** существующая авторизация удалённых Git-хостов через `authorize_host()` + Secret Shield (`TASK-030`).
   - **`WebSearchReader` (Шлюз №3, `REQ-SEC-003`):** контролируемый Read-Only (`HTTP GET`) интернет-поиск и чтение URL по явному запросу пользователя/агента с подтверждением Air-Gapped Consent (однократно или на сессию поиска) и логированием в `network_audit_log`.
2. Запрос на скачивание модели или веб-поиск вызывает `cmd_request_network_consent` с указанием `gateway_profile`.
3. Создается канал `tokio::sync::oneshot::channel::<bool>()`, идентификатор `request_id` сохраняется в активной сессии `ActiveConsentsMap`.
4. Фронтенд получает эвент `shield://show-consent-modal` с деталями соединения (хост, профиль, назначение, SHA-256 для моделей).
5. До клика юзера сетевой сокет физически не открывается.
6. При получении согласия (`granted == true`) выполняется разрешённый запрос, при отказе (`granted == false`) промис реджектится, сокет аннулируется, режим возвращается в `StrictAirGapped`.

---

### 3.2. Frontend Layer (React 19, Zustand, Tailwind v4)

#### Zustand Store (`useModelCatalogStore.ts`):
```typescript
interface ModelCatalogState {
  models: CuratedModelMetadata[];
  installedModelIds: Set<string>;
  activeFilter: 'all' | 'gpu_fit' | 'hybrid' | 'rag';
  searchQuery: string;
  consentModal: {
    isOpen: boolean;
    request: NetworkConsentRequest | null;
  };
  shieldActive: boolean;
  
  fetchCatalog: () => Promise<void>;
  setFilter: (filter: 'all' | 'gpu_fit' | 'hybrid' | 'rag') => void;
  setSearchQuery: (query: string) => void;
  initiateDownload: (model: CuratedModelMetadata) => Promise<void>;
  handleConsentDecision: (granted: boolean, remember: boolean) => Promise<void>;
}
```

#### Компоненты интерфейса:
- `ModelHubShowcase.tsx`: Сетка карточек моделей с плашками «100% GPU VRAM (RX 580)», расчетным FPS, тегами и кнопками действий.
- `AirGappedConsentModal.tsx`: Модальное окно подтверждения с зеленым анимированным щитом, деталями DNS/CDN, объемом файла и кнопками `[Отклонить (Esc)]` / `[Разрешить загрузку (Enter)]`.
- `ShieldStatusIndicator.tsx`: Виджет в верхней панели со статусом изоляции (`100% Offline` / `HF Gateway Active`).

---

### 3.3. Data & Storage (SQLite & Windows DPAPI)

1. **Манифест витрины (`curated_models.json`):** Вшит в ресурсы приложения для холодного рендера за $\le 15$ мс.
2. **Таблицы в `%APPDATA%\LocalGhost\app_state.db` (инкрементальная миграция v2 поверх [migrations.rs](file:///k:/New%20project%20IDE/app/src-tauri/src/storage/migrations.rs)):**
   - Существующая таблица `model_registry` (расширяется в v2 полями `file_size_bytes`, `sha256`, `vram_usage_mb` с обратной совместимостью с `TASK-010`).
   - Новые таблицы миграции v2: `network_audit_log` (id, gateway_profile, target_url, ip_address, bytes_transferred, consent_granted, created_at, updated_at) и `app_credentials` (DPAPI blob).
3. **Хранение токенов HF:** Секретные токены шифруются вызовом Win32 `CryptProtectData` (DPAPI) с привязкой к учетной записи пользователя Windows и сохраняются в blob-поле таблицы `app_credentials`.

---

### 3.4. Hardware & NFR Constraints
- **Память и процессор:** Витрина моделей оптимизирована под целевую станцию:
  - Кодовые модели (`Qwen 2.5 Coder 7B`) жестко проверены на объем весов $\le 4.4$ ГБ для гарантированного влезания в 8192 МБ VRAM карты AMD RX 580 под драйвером Vulkan 1.3.
  - Модели эмбеддингов (`nomic-embed-text-v1.5`) помечены флагом CPU AVX2 Only (0 МБ VRAM) с утилизацией 10 ядер Xeon E5-2630 v4.
- **Быстродействие UI:** Рендеринг витрины $\le 15$ мс, фильтрация по тегам $\le 5$ мс.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние | Визуальное представление в SCR-11 | Доступность действий | Переход в состояние |
| :--- | :--- | :--- | :--- |
| **`idle`** | Сетка карточек активна, зеленый щит `100% Local`, бейджи совместимости отображаются | Поиск, выбор фильтров, клик по карточке | Завершение загрузки витрины |
| **`loading`** | Скелетоны карточек моделей с градиентным мерцанием | Фильтры заблокированы | Первичное считывание манифеста |
| **`partial/streaming`** | Быстрое обновление фильтрации при вводе в поиск с подсветкой ключевых слов | Поле ввода активно | Ввод текста в поисковую строку |
| **`success/ready`** | Карточка модели помечена бейджем `🟢 Установлена` или `🟢 Активна в VRAM` | Кнопки «Активировать», «Удалить» | Завершение верификации весов |
| **`empty`** | Сообщение «Модель не найдена в проверенном каталоге» с кнопкой сброса фильтров | Кнопка «Сбросить фильтры» | Результат поиска дал 0 записей |
| **`validation_error`** | Всплывающий алерт «Неверный формат Hugging Face токена (ожидался префикс hf_...)» | Поле токена выделено красным | Ввод невалидного токена доступа |
| **`system_error`** | Красный баннер «Ошибка доступа к сокет-файрволу ядра Rust» | Кнопка «Диагностика Shield» | Ошибка локальной сетевой подсистемы |
| **`disabled`** | Кнопка «Скачать» заблокирована (серый цвет, tooltip «Недостаточно места на диске C:\») | Доступны только локальные действия | Свободно на SSD < размера модели + 1 ГБ |
| **`retry`** | Кнопка «Повторить запрос разрешения» при таймауте модального окна | Активна кнопка повтора | Таймаут ожидания клика пользователя |
| **`cancel`** | Модальное окно Shield закрыто по нажатию Esc, загрузка не начата | Возврат в нормальное состояние витрины | Нажатие кнопки «Отклонить» |
| **`recovery`** | Баннер «Обнаружена незавершенная сессия шлюза. Сокет принудительно разорван» | Кнопка «Закрыть» | Аварийный рестарт IDE во время шлюза |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)

#### Rust Unit Tests (`src-tauri/src/model_hub/tests.rs`):
```rust
#[test]
fn test_curated_models_manifest_parsing() {
    let json_data = include_str!("../../../resources/curated_models.json");
    let models: Vec<CuratedModelMetadata> = serde_json::from_str(json_data).unwrap();
    assert!(!models.is_empty());
    let qwen = models.iter().find(|m| m.id == "qwen-2.5-coder-7b-q4_k_m").unwrap();
    assert_eq!(qwen.fit_category, HardwareFitCategory::GpuFullFit);
    assert_eq!(qwen.recommended_ngl, 28);
}

#[test]
fn test_air_gapped_shield_domain_whitelist() {
    assert!(is_allowed_domain("https://huggingface.co/models/download"));
    assert!(is_allowed_domain("https://cdn-lfs.huggingface.co/repos/123/weights.gguf"));
    assert!(is_allowed_domain("https://pub-abc.r2.cloudflarestorage.com/hf-lfs"));
    
    // Запрещенные домены немедленно отсекаются
    assert!(!is_allowed_domain("https://api.openai.com/v1/chat"));
    assert!(!is_allowed_domain("https://telemetry.cursor.com"));
    assert!(!is_allowed_domain("http://malicious-host.com/payload.exe"));
}
```

#### Vitest Frontend Tests (`src/features/modelHub/__tests__/AirGappedModal.test.tsx`):
- `AirGappedConsentModal.test.tsx`: Проверка отображения хоста, SHA-256 и объема файла. Проверка вызова `submit_network_consent(false)` при нажатии `Esc` и `true` при нажатии `Enter`.
- `ModelFiltering.test.ts`: Проверка корректности разбивки моделей на категории GPU Full Fit, Hybrid и CPU-only.

### 5.2. Интеграционные тесты Tauri IPC
- `test_network_consent_lifecycle()`: Проверка полного цикла: запрос разрешения $\rightarrow$ генерация эвента $\rightarrow$ подтверждение $\rightarrow$ открытие сетевого сокета $\rightarrow$ закрытие сокета при завершении.
- `test_dpapi_hf_token_encryption()`: Сохранение тестового токена `hf_test_12345`, шифрование через DPAPI, чтение обратно, проверка равенства расшифрованной строки.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Каталог моделей считывается и отображается в UI $\le 15$ мс без единого внешнего HTTP-запроса.
- [x] **AC-2:** До явного подтверждения пользователя в модальном окне Air-Gapped Shield ни один внешний сетевой сокет не открывается (Zero Silent Sockets).
- [x] **AC-3:** В профиле `ModelHubHf` сокет-файрвол Rust жестко блокирует любые адреса, кроме доменов Hugging Face и авторизованных LFS CDN хранилищ; в профиле `WebSearchReader` (`REQ-SEC-003`) разрешены только подтверждённые пользователем Read-Only `GET`-запросы без нарушения работы `GitRemote`.
- [x] **AC-4:** Все токены Hugging Face шифруются через Windows DPAPI (`CryptProtectData`) и не сохраняются в открытом виде на SSD.
- [x] **AC-5:** Карточка `Qwen 2.5 Coder 7B Instruct` четко маркируется как 100% GPU VRAM с расчетом запаса памяти под AMD RX 580.
- [x] **AC-6:** При нажатии клавиши `Esc` в окне шлюза сетевое соединение отменяется, а статус-бар остается в состоянии `100% Local`.

### 5.4. Требования к Evidence Ledger
- **Команды запуска тестов:**
  ```powershell
  cargo test --package localghost-core --lib model_hub::tests
  pnpm vitest run src/features/modelHub
  ```
- **Ожидаемый вывод:** `test result: ok. 9 passed; 0 failed`. Время выполнения $\le 500$ мс.

---

## 6. Definition of Done (DoD)

- [x] Спецификации фич [FEAT-SCR11-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-023-curated-model-catalog/README.md) и [FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md) полностью закрыты.
- [x] Реализован сокет-файрвол Rust с перехватом исходящих вызовов и белым списком доменов.
- [x] Реализовано модальное окно Air-Gapped Shield с клавиатурной эргономикой (`Enter`/`Esc`).
- [x] Интегрировано Windows DPAPI шифрование токенов Hugging Face.
- [x] Манифест проверенных моделей валидирован под AMD Radeon RX 580 и Xeon E5-2630 v4.
- [x] Все модульные и интеграционные тесты завершились успешно.
