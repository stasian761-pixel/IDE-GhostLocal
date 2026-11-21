# Спецификация базы данных: Модели, оборудование и загрузки (Models, Hardware & Downloads)

> **Раздел документации:** `docs/Develop/Data Base/05-models-hardware-and-downloads.md`  
> **Статус:** ✅ Актуализировано по нормативу `db-check` (Версия схемы 1.4 / Gate C1 Approved)  
> **Смежные документы:**  
> - 📜 [README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Главная спецификация и общая архитектура БД  
> - ⚡ [FEAT-SCR01-002: Аппаратный статус-монитор и автозагрузка AI](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-002-hardware-status-monitor/README.md)  
> - ⚙️ [FEAT-SCR03-009: Генератор аппаратного профиля](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-009-hardware-profile-startup-finalizer/README.md)  
> - 🛡️ [FEAT-SCR05-012: Превентивная защита от переполнения VRAM и OOM Shield](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-012-vram-overcommit-safeguard/README.md)  
> - 🔄 [FEAT-SCR05-013: Менеджер модельного ряда и горячая смена](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-013-model-registry-hot-swap/README.md)  
> - 📦 [FEAT-SCR11-023: Витрина проверенного каталога моделей](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-023-curated-model-catalog/README.md)  
> - 🌐 [FEAT-SCR11-024: Защитный сетевой шлюз Air-Gapped Shield](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md)  
> - 📥 [FEAT-SCR11-025: Нативный возобновляемый многопоточный загрузчик весов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-025-resumable-chunk-downloader/README.md)  
> - 🔒 [FEAT-SCR11-026: Потоковый SIMD-верификатор SHA-256](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-026-sha256-integrity-verifier/README.md)  
> - 🖥️ [SCR-05: Hardware Auto-Tuner](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md)  
> - 🖥️ [SCR-11: Model Hub & Downloader](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md)  

---

## 1. Обзор домена

Домен **Models, Hardware & Downloads** реализует **Киллер-фичу №1** («Hardware Auto-Tuner») и **Киллер-фичу №3** («Local Ghost Shield»). Все таблицы домена хранятся в глобальной базе `%APPDATA%\LocalGhost\app_state.db`:
1. Автоматическое профилирование аппаратных ресурсов ПК (GPU AMD Radeon RX 580 8GB VRAM + CPU Intel Xeon E5-2630 v4 24GB RAM).
2. Сохранение рабочих флагов запуска `llama-server.exe` (`-ngl`, `-c`, `-b`, `--threads`, `--flash-attn`, `127.0.0.1:8080`).
3. Реестр GGUF-моделей с контрольными суммами SHA-256, температурой и квантованием.
4. Управление возобновляемыми загрузками весов с Hugging Face через очередь HTTP-Range чанков (`download_chunks`).

```text
Внутри глобальной базы (%APPDATA%\LocalGhost\app_state.db):
┌────────────────────────┐       1 : N       ┌────────────────────────┐
│   hardware_profiles    │ ────────────────> │     model_registry     │
└────────────────────────┘                   └───────────┬────────────┘
                                                         │ 1 : N
                                                         ▼
                                             ┌────────────────────────┐
                                             │     download_tasks     │
                                             └───────────┬────────────┘
                                                         │ 1 : N (4 чанка)
                                                         ▼
                                             ┌────────────────────────┐
                                             │    download_chunks     │
                                             └────────────────────────┘
```

---

## 2. Таблицы домена

### `hardware_profiles`
Профили обнаруженного физического оборудования и сохраненные параметры запуска локального инференс-сайдкара `llama-server.exe`.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ аппаратного профиля |
| `user_id` | `uuid` | NO | — | Пользователь / рабочая станция |
| `profile_name` | `text` | NO | `'Default Workstation'` | Человекочитаемое имя профиля |
| `gpu_name` | `text` | NO | — | Название видеокарты (`'AMD Radeon RX 580 Series'`) |
| `gpu_vram_total_mb` | `integer` | NO | `8192` | Полный объем видеопамяти VRAM в МБ |
| `gpu_vram_usable_mb` | `integer` | NO | `7300` | Безопасный лимит VRAM под AI (1080p: <=7300 МБ, 4K: <=6900 МБ) |
| `cpu_name` | `text` | NO | — | Название процессора (`'Intel Xeon E5-2630 v4'`) |
| `cpu_cores` | `integer` | NO | `10` | Число физических ядер |
| `cpu_threads` | `integer` | NO | `20` | Число логических потоков |
| `cpu_has_avx2` | `boolean` | NO | `true` | Наличие инструкций AVX2 + FMA3 |
| `ram_total_mb` | `integer` | NO | `24576` | Полный объем системной оперативной памяти в МБ |
| `vulkan_supported` | `boolean` | NO | `true` | Доступность драйвера Vulkan 1.3 |
| `custom_ngl` | `integer` | NO | `99` | Рабочее число слоев оффлоада в VRAM (флаг `-ngl`, 28 слоев для Qwen 2.5 7B) |
| `context_window` | `integer` | NO | `16384` | Рабочий размер контекстного окна в токенах (флаг `-c`) |
| `batch_size` | `integer` | NO | `512` | Логический размер пакета промпта (флаг `-b`) |
| `ubatch_size` | `integer` | NO | `256` | Физический микропакет (флаг `-ub`, 256 для защиты от Windows TDR) |
| `split_mode` | `text` | NO | `'layer'` | Режим разделения (`CHECK (split_mode IN ('layer', 'row', 'none'))`) |
| `cpu_threads_ai` | `integer` | NO | `8` | Число потоков AVX2 для фазы промпта (флаг `-t`) |
| `flash_attention` | `boolean` | NO | `true` | Включен ли механизм Flash Attention (`--flash-attn`) |
| `sidecar_host` | `text` | NO | `'127.0.0.1'` | Локальный хост инференса (запрещен внешний трафик) |
| `sidecar_port` | `integer` | NO | `8080` | Локальный порт инференса (базовый 8080, fallback 8081..8090) |
| `recommended_kv_cache`| `text` | NO | `'q8_0'` | Тип квантования контекстного кэша (`'q8_0'`, `'q4_0'`, `'f16'`) |
| `last_benchmark_ttft_ms` | `integer` | YES | `NULL` | Замер TTFT на микро-промпте (<300 мс; боевой холодный Prefill 2k токенов <= 15 с) |
| `last_benchmark_tokens_per_sec` | `numeric(6, 2)` | YES | `NULL` | Замер скорости генерации (25–35 т/с) |
| `active_model_id` | `uuid` | YES | `NULL` | Текущая активная модель генератора |
| `is_active` | `boolean` | NO | `true` | Активен ли профиль в текущей сессии IDE |
| `created_at` | `timestamptz` | NO | `now()` | Время первого сканирования оборудования |
| `updated_at` | `timestamptz` | NO | `now()` | Время перекалибровки профиля |

**Индексы:**
- `idx_hardware_profiles_user_profile` — `(user_id, profile_name)` UNIQUE.
- `idx_hardware_profiles_user` — `(user_id, is_active)`.
- `idx_hardware_profiles_model` — `(active_model_id)`.

**Связи:**
- `user_id` → `users.id` (ON DELETE CASCADE)
- `active_model_id` → `model_registry.id` (ON DELETE SET NULL)

---

### `model_registry`
Реестр верифицированных и локально установленных нейросетевых моделей формата GGUF v3.

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ модели |
| `name` | `text` | NO | — | Полное название модели (`'Qwen2.5-Coder-7B-Instruct'`) |
| `family` | `text` | NO | `'qwen2.5'` | Семейство архитектуры (`'qwen2.5'`, `'nomic-bert'`, `'llama3'`) |
| `filename` | `text COLLATE NOCASE` | NO | — | Имя файла на диске (`'qwen2.5-coder-7b-instruct-q4_k_m.gguf'`) |
| `role` | `text` | NO | `'code-generator'`| Роль (`CHECK (role IN ('code-generator', 'rag-embedding', 'deep-analysis'))`) |
| `quantization` | `text` | NO | `'Q4_K_M'` | Тип квантования (`'Q4_K_M'`, `'Q5_K_M'`, `'Q8_0'`, `'FP16'`) |
| `param_size_b` | `numeric(4, 1)` | NO | `7.0` | Размер параметров в миллиардах (7.0B, 14.0B, 0.1B) |
| `file_size_bytes` | `bigint` | NO | — | Точный размер файла весов в байтах |
| `sha256_hash` | `text` | NO | — | Контрольная сумма (`CHECK (length(sha256_hash) = 64)`) |
| `local_path` | `text COLLATE NOCASE` | YES | `NULL` | Абсолютный путь к файлу весов на локальном накопителе |
| `vram_required_mb` | `integer` | NO | `4400` | Расход видеопамяти при полном оффлоаде слоев (Q4_K_M, Qwen2.5-7B ≈ 4 400 МБ) |
| `ram_required_mb` | `integer` | NO | `300` | Расход системного ОЗУ (RAM) |
| `context_window_max`| `integer` | NO | `32768` | Максимальное контекстное окно модели в токенах |
| `default_temperature`| `numeric(3, 2)`| NO | `0.20` | Рекомендуемая температура для кодогенерации |
| `default_top_p` | `numeric(3, 2)`| NO | `0.95` | Рекомендуемый Top-P порог |
| `default_repeat_penalty`| `numeric(3, 2)`| NO | `1.05` | Штраф за повторы токенов |
| `tags_json` | `jsonb` | NO | `'["recommended", "vulkan-optimized"]'` | Теги витрины моделей |
| `architecture_details_json`| `jsonb`| NO | `'{}'` | Дополнительные метаданные GGUF |
| `user_id` | `uuid` | YES | `NULL` | Пользователь, импортировавший кастомный GGUF (`NULL` для встроенных моделей каталога) |
| `is_curated` | `boolean` | NO | `true` | Входит ли в проверенный каталог LocalGhost |
| `is_installed` | `boolean` | NO | `false` | Присутствует ли физически на диске |
| `is_active` | `boolean` | NO | `false` | Загружена ли модель в данный момент в `llama-server` |
| `download_url` | `text` | YES | `NULL` | Прямая ссылка Hugging Face LFS |
| `created_at` | `timestamptz` | NO | `now()` | Время внесения в каталог |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления статуса/пути |
| `deleted_at` | `timestamptz` | YES | `NULL` | Метка удаления весов с диска |

**Индексы:**
- `idx_model_registry_role_active` — `(role, is_active)`.
- `idx_model_registry_hash` — `(sha256_hash)` UNIQUE WHERE deleted_at IS NULL.
- `idx_model_registry_installed` — `(is_installed)`.
- `idx_model_registry_user` — `(user_id)`.

**Связи:**
- `user_id` → `users.id` (ON DELETE SET NULL)

---

### `download_tasks`
Задачи управления фоновыми многопоточными загрузками файлов весов с Hugging Face через возобновляемый chunk-загрузчик [FEAT-SCR11-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-025-resumable-chunk-downloader/README.md).

| Поле | Тип | Nullable | Default | Описание |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ задачи скачивания |
| `model_id` | `uuid` | NO | — | Ссылка на целевую модель из `model_registry` |
| `user_id` | `uuid` | NO | — | Пользователь, подтвердивший загрузку в сетевом шлюзе |
| `download_url` | `text` | NO | — | Прямой URL Hugging Face CDN |
| `destination_path` | `text COLLATE NOCASE` | NO | — | Абсолютный путь сохранения на диске (`.part` файл) |
| `total_bytes` | `bigint` | NO | `0` | Полный размер файла (Content-Length) |
| `downloaded_bytes` | `bigint` | NO | `0` | Фактически скачано байт на текущий момент |
| `chunk_count` | `integer` | NO | `4` | Количество параллельных HTTP-Range чанков (потоков) |
| `active_workers` | `integer` | NO | `4` | Количество активных потоков скачивания |
| `speed_bps` | `bigint` | NO | `0` | Текущая сглаженная скорость скачивания (байт/сек) |
| `speed_limit_kbps`| `integer` | NO | `0` | Лимит скорости полосы пропускания (0 = безлимитно) |
| `eta_seconds` | `integer` | NO | `0` | Расчетное оставшееся время до окончания загрузки |
| `status` | `text` | NO | `'pending'` | Статус (`CHECK (status IN ('pending', 'processing', 'done', 'failed', 'cancelled'))`) |
| `sub_status` | `text` | NO | `'idle'` | Подстатус (`CHECK (sub_status IN ('idle', 'allocating', 'downloading', 'paused', 'verifying_sha256'))`) |
| `sha256_calculated`| `text` | YES | `NULL` | Фактически вычисленный хеш после скачивания (`CHECK (sha256_calculated IS NULL OR length(sha256_calculated) = 64)`) |
| `sha256_verified_at`| `timestamptz`| YES | `NULL` | Время успешной верификации SHA-256 |
| `sha256_duration_ms`| `integer` | YES | `NULL` | Длительность SIMD AVX2 верификации хеша |
| `error_message` | `text` | YES | `NULL` | Описание ошибки сети или диска |
| `started_at` | `timestamptz` | YES | `NULL` | Время фактического старта передачи байт |
| `completed_at` | `timestamptz` | YES | `NULL` | Время завершения проверки контрольной суммы |
| `created_at` | `timestamptz` | NO | `now()` | Время постановки в очередь |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления прогресса |

**Индексы:**
- `idx_download_tasks_status` — `(status, sub_status)`.
- `idx_download_tasks_model` — `(model_id)`.
- `idx_download_tasks_user` — `(user_id)`.

**Связи:**
- `model_id` → `model_registry.id` (ON DELETE CASCADE)
- `user_id` → `users.id` (ON DELETE RESTRICT)

---

### `download_chunks`
Состояние 4 параллельных HTTP-Range чанков для возобновляемой докачки файлов весов без потери прогресса [FEAT-SCR11-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-025-resumable-chunk-downloader/README.md).

| `Поле` | `Тип` | `Nullable` | `Default` | `Описание` |
|:---|:---|:---:|:---|:---|
| `id` | `uuid` | NO | `gen_random_uuid()` | Первичный ключ чанка |
| `task_id` | `uuid` | NO | — | Ссылка на родительскую задачу загрузки |
| `user_id` | `uuid` | NO | — | Пользователь / инициатор загрузки (для multi-tenancy) |
| `chunk_index` | `integer` | NO | `0` | Номер чанка (`CHECK (chunk_index BETWEEN 0 AND 7)`) |
| `byte_start` | `bigint` | NO | — | Начальное байтовое смещение Range |
| `byte_end` | `bigint` | NO | — | Конечное байтовое смещение Range |
| `downloaded_bytes` | `bigint` | NO | `0` | Загружено байт в данном чанке |
| `status` | `text` | NO | `'pending'` | Статус (`CHECK (status IN ('pending', 'downloading', 'paused', 'done', 'failed'))`) |
| `worker_pid` | `integer` | YES | `NULL` | PID Tokio-потока обработчика чанка |
| `error_message` | `text` | YES | `NULL` | Ошибка соединения для конкретного чанка |
| `created_at` | `timestamptz` | NO | `now()` | Время создания чанка |
| `updated_at` | `timestamptz` | NO | `now()` | Время обновления прогресса |

**Индексы:**
- `idx_download_chunks_task_idx` — `(task_id, chunk_index)` UNIQUE.
- `idx_download_chunks_status` — `(status)`.
- `idx_download_chunks_user` — `(user_id)`.

**Связи:**
- `task_id` → `download_tasks.id` (ON DELETE CASCADE)
- `user_id` → `users.id` (ON DELETE RESTRICT)
