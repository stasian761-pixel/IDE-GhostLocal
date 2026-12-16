# TASK-044: Конвертер LoRA-адаптеров из Hugging Face `.safetensors` в `.gguf` внутри IDE (Offline-First)

> **Статус:** ✅ `DEV_VERIFIED` (Road Map 3.0 / Phase 5+ — Local Inference & Customization)  
> **Целевой релиз:** v1.1.0  
> **Связанные экраны:** `SCR-05` (`Hardware Auto-Tuner & Управление моделями`), `SCR-11` (`Каталог локальных моделей`)  
> **Зависимости:** `TASK-001` (`Win32JobSupervisor`), `TASK-003` (`Air-Gapped Network Shield / Consent Gate`), `TASK-035` (`Model Hub`), `TASK-043` (подключение LoRA `.gguf` к базовой модели)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-044-lora-safetensors-to-gguf-converter.md`

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя
Инструменты дообучения (Unsloth, PEFT, Google Colab, Axolotl) по умолчанию сохраняют обученную LoRA-«наклейку» в формате Hugging Face PEFT: папка с файлами `adapter_config.json` и `adapter_model.safetensors`. Однако встроенный движок `bin/llama-server.exe` (`llama.cpp`) принимает внешние адаптеры исключительно в формате **`.gguf`** (`--lora-scaled`). Без встроенного конвертера пользователь вынужден вручную клонировать `llama.cpp`, ставить Python-зависимости и запускать CLI-скрипт в консоли, либо скачивать целую пересобранную модель на `5–6 ГБ` вместо `~100–200 МБ`.

### Формула Идеального Конечного Результата (ИКР)
Пользователь выбирает в UI папку с обученным LoRA-адаптером (`adapter_config.json` + `adapter_model.safetensors`), нажимает «Конвертировать в GGUF» и за 5–15 секунд получает готовый файл `<name>.gguf` с точностью `f16` (по умолчанию) без скачивания тяжёлых весов базовой модели (`0 МБ` весов — нужны только лёгкие `config.json` и `tokenizer_config.json`), который сразу автоматически прикрепляется к базовой модели через `TASK-043`.

### Пользовательский сценарий (Given / When / Then)
- **Given:** Пользователь скачал из Google Colab папку `qwythos_v2_lora_final/` (`adapter_config.json` + `adapter_model.safetensors`).
- **When:** В модальном окне подключения LoRA (`SCR-05` / `SCR-11`, `TASK-043`) пользователь нажимает «Импорт из Safetensors (.safetensors -> .gguf)» и указывает эту папку.
- **Then:** Ядро проверяет наличие `adapter_config.json`, находит `base_model_name_or_path` (например, `empero-ai/Qwythos-9B-v2`), берёт локально закэшированный `config.json` (или запрашивает одноразовый Consent Gate на скачивание `< 50 КБ` JSON-конфига), запускает конвертер в изоляции `Win32JobSupervisor`, валидирует заголовок `GGUF` и сразу подключает готовый `.gguf` адаптер к выбранной модели.

---

## 2. Матрица требований

| Requirement ID | Требование | Приоритет |
| :--- | :--- | :---: |
| `REQ-LORACONV-001` | Валидация входной папки LoRA (`adapter_config.json` + `adapter_model.safetensors` / `.bin`) и защита от Path Traversal | Must |
| `REQ-LORACONV-002` | Автоматическое определение `base_model_name_or_path` и `r` / `lora_alpha` / `target_modules` из `adapter_config.json` | Must |
| `REQ-LORACONV-003` | Кэширование только конфигов базовой модели (`config.json`, `tokenizer_config.json`, `tokenizer.json`) в `models/base_configs/<slug>/` без весов (100% офлайн при повторных конвертациях) | Must |
| `REQ-LORACONV-004` | Строгое соблюдение `TASK-003` (Air-Gapped Shield): если локального конфига нет, загрузка `config.json` с Hugging Face выполняется ТОЛЬКО после явного Consent Gate или выбора локальной папки `--base` | Must |
| `REQ-LORACONV-005` | Запуск конвертации с выбором типа точности (`f16` по умолчанию, `bf16`, `q8_0`) и стримингом прогресса/логов в UI | Must |
| `REQ-LORACONV-006` | Верификация выходного файла по магическим байтам `b"GGUF"` и опциональное авто-прикрепление к базовой модели (`TASK-043`) | Must |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Архитектурный принцип (Без тяжёлых весов базовой модели)
Для конвертации LoRA `adapter_model.safetensors` в `.gguf` скрипту `llama.cpp/convert_lora_to_gguf.py` **не нужны гигабайтные веса базовой модели** — ему нужна только схема слоёв и токенизатора из `config.json` (и `tokenizer_config.json` / `tokenizer.json`) через флаг `--base <local_config_dir>`:

```text
  [Папка PEFT LoRA]                          [Лёгкий кэш конфигов (без весов!)]
  ├── adapter_config.json                    └── models/base_configs/<model_slug>/
  └── adapter_model.safetensors                  ├── config.json (~3 KB)
                 \                               └── tokenizer_config.json (~10 KB)
                  \                             /
                   v                           v
          [convert_lora_to_gguf.py --base ... --outtype f16]
                                 |
                                 v  (~5-15 сек, <500 MB RAM)
                   [Готовый файл: my_lora.gguf]
                                 |
                                 v  (автоподключение через TASK-043)
          llama-server.exe -m base.gguf --lora-scaled my_lora.gguf:1.0
```

### 3.2. Rust Backend (`app/src-tauri/src/inference/lora_converter.rs`)
1. **Инспектор PEFT-папки (`inspect_peft_lora_dir`):**
   - Проверяет существование `adapter_config.json` и `adapter_model.safetensors` (или `.bin`).
   - Парсит `adapter_config.json` (`serde_json`), извлекая `base_model_name_or_path`, `r`, `lora_alpha`, `peft_type` (`LORA`), и проверяет, есть ли локальный кэш `models/base_configs/<slug>/config.json`.
2. **Менеджер лёгких конфигов (`ensure_base_model_config`):**
   - При наличии локальной папки `--base` от пользователя — использует её напрямую (100% Air-Gapped).
   - Иначе проверяет `models/base_configs/<slug>/`. Если отсутствует — возвращает UI статус `NeedsConsentForBaseConfig { repo_id }` (для `TASK-003` Air-Gapped Consent Gate), после одобрения скачивает только `config.json` и `tokenizer_config.json` (игнорируя `.safetensors`/`.bin` файлы).
3. **Запуск конвертера (`convert_lora_to_gguf`):**
   - Спавнит бандленный Python/портативный конвертер (`convert_lora_to_gguf.py` с `gguf` + `safetensors` + `numpy`) под управлением `Win32JobSupervisor` (`CREATE_NO_WINDOW = 0x08000000`) с аргументами:
     ```text
     --base <local_config_dir>
     --outfile <target_gguf_path>
     --outtype <f16|bf16|q8_0>
     <peft_lora_dir>
     ```
   - Стримит `stdout`/`stderr` событиями `lora-convert-progress` во фронтенд.
   - После завершения (exit code `0`) проверяет, что выходной файл существует, не пустой и начинается с `b"GGUF"`.
4. **Tauri IPC команды (`commands/lora.rs`):**
   - `inspect_peft_lora(dir_path)` → возвращает метаданные адаптера и флаг `has_local_base_config`.
   - `convert_lora_safetensors_to_gguf(request)` → запускает конвертацию и возвращает путь и размер `.gguf`.
   - Зарегистрировать команды в `lib.rs` и разрешить в `capabilities/`.

### 3.3. Frontend UI (`React 19 + Tailwind + Lucide`)
- В диалоге `TASK-043` (`SCR-05` / `SCR-11`):
  - При попытке выбрать `.safetensors` файл или папку с `adapter_config.json` автоматически открывается мастер-карточка **«Конвертация LoRA в GGUF»**:
    - Показывает `base_model_name_or_path`, ранг `r`, `lora_alpha` и размер `.safetensors`.
    - Выбор точности (`F16 — рекомендуется`, `BF16`, `Q8_0 — компактнее`).
    - Выбор источника конфигурации базовой модели: *Авто из кэша / Hugging Face (Consent Gate, ~15 КБ)* или *Указать локальную папку с `config.json` (100% офлайн)*.
    - Прогресс-бар + живой лог конвертации + галочка **«Сразу подключить к выбранной модели после конвертации»**.

---

## 4. Критерии приёмки и обязательные тесты (Zero Untested Code)

1. **Rust unit-тесты (`cargo test`):**
   - Парсинг валидного и битого `adapter_config.json` (отклонение не-`LORA` типов и отсутствующих весов).
   - Проверка Path Traversal и whitelist допустимых `outtype` (`f16`, `bf16`, `q8_0`).
   - Проверка запрета сетевого запроса без явного разрешения, если локальный `config.json` отсутствует (`Air-Gapped Shield`).
   - Проверка генерации аргументов команды и валидации `b"GGUF"` заголовка результата.
2. **Frontend тесты (`vitest run`):**
   - Автопереход на форму конвертации при выборе `adapter_model.safetensors`, отображение параметров (`r`, `lora_alpha`, `base_model`), блокировка кнопки до выбора источника `config.json`, обработка ошибок.
3. **Сквозная проверка на реальном адаптере:**
   - Конвертация реальной папки `qwythos_v2_lora_final/` (`adapter_model.safetensors`) в `qwythos_v2_lora_final.gguf` за `< 20` секунд без скачивания весов `Qwythos-9B-v2` и успешное подключение результата через `TASK-043` к `llama-server.exe`.
