# TASK-043: Поддержка подключения одного или нескольких LoRA-адаптеров (`.gguf`) к локальной базовой модели без пересборки GGUF

> **Статус:** ✅ `DEV_VERIFIED` (Road Map 3.0 / Phase 5+ — Local Inference & Customization)  
> **Целевой релиз:** v1.1.0 (или расширение Фазы 5)  
> **Связанные экраны:** `SCR-05` (`Hardware Auto-Tuner & Управление моделями`), `SCR-11` (`Каталог локальных моделей`), `SCR-02` (Селектор активной модели в статус-баре)  
> **Зависимости:** `TASK-002` (`sidecar.rs`), `TASK-004` (`app_state.db`), `TASK-010` (`hot_swap.rs`), `TASK-037` (GGUF метаданные и VRAM-бюджет)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-043-multi-lora-adapter-attachment.md`

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя
После дообучения модели через LoRA/QLoRA (например, на личных переписках или профильном кодовом датасете в Google Colab) пользователь получает компактный адаптер (`~100–200 МБ`), а базовая модель (`empero-ai/Qwythos-9B-v2` и др., `~5–6 ГБ`) уже скачана на локальный NVMe-диск. В текущей реализации `LlamaServerConfig` (`app/src-tauri/src/inference/sidecar.rs`) поддерживает только запуск цельного `-m <model_path>` без передачи флагов `--lora` / `--lora-scaled`. Из-за этого пользователю приходится заново склеивать (merge) базовую модель с LoRA, пересобирать целый `.gguf` весом `~6 ГБ` и скачивать его повторно, а комбинировать 2 и более LoRA-наклеек на лету невозможно.

### Формула Идеального Конечного Результата (ИКР)
Пользователь выбирает в UI уже скачанную на диск базовую GGUF-модель и прикрепляет к ней один или несколько файлов LoRA-адаптеров в формате `.gguf` с настраиваемым весом влияния (`scale` от `0.0` до `2.0`, по умолчанию `1.0` или `0.5/0.5` для двух). Ядро Rust (`sidecar.rs` + `hot_swap.rs`) запускает `bin/llama-server.exe` с флагами `--lora-scaled "<path>:<scale>"` без скачивания и пересборки базовой модели, укладываясь в лимит VRAM с сохранением Hot-Swap $\le 4.0$ с.

### Пользовательский сценарий (Given / When / Then)
- **Given:** На диске уже зарегистрирована базовая модель `Qwythos-9B-v2 (Q4_K_M)` в `model_registry`, и у пользователя есть 1–2 файла адаптеров (`lora_dialogues.gguf`, `lora_tools.gguf`).
- **When:** В панели моделей (`SCR-05` / `SCR-11`) пользователь нажимает «Подключить LoRA», выбирает файлы `.gguf`, выставляет веса (например, `0.6` и `0.4`) и нажимает «Применить / Hot-Swap».
- **Then:** `ModelHotSwapDispatcher` сохраняет привязку в `app_state.db`, перезапускает `llama-server.exe` с аргументами `--lora-scaled <lora1.gguf>:0.6 --lora-scaled <lora2.gguf>:0.4`, проходит `/health` и обновляет бейдж в статус-баре `Qwythos-9B-v2 + 2 LoRA`.

---

## 2. Матрица требований

| Requirement ID | Требование | Приоритет |
| :--- | :--- | :---: |
| `REQ-LORA-001` | Хранение списка LoRA-адаптеров и их привязки к `model_registry` в `app_state.db` | Must |
| `REQ-LORA-002` | Передача одного или нескольких `--lora-scaled <path>:<scale>` в `LlamaServerConfig::build_args()` | Must |
| `REQ-LORA-003` | Валидация формата `.gguf` (магические байты `GGUF`, проверка существования файла и защита от Path Traversal) | Must |
| `REQ-LORA-004` | Учёт дополнительного расхода VRAM/RAM от LoRA ($\sim 100\text{–}300\text{ МБ}$) в калькуляторе VRAM Fit | Should |
| `REQ-LORA-005` | UI управления списком LoRA в `SCR-05` / `SCR-11`: добавление, переключение `enabled`, ползунок `scale` (`0.0..2.0`), удаление | Must |
| `REQ-LORA-006` | Информативное предупреждение, если пользователь пытается выбрать `.safetensors` вместо `.gguf` (с подсказкой конвертации через `convert_lora_to_gguf.py`) | Should |

---

## 3. Техническая архитектура и план изменений

### 3.1. SQLite схема (`app_state.db`)
Добавить миграцию таблицы `model_lora_adapters` (с `Soft Delete` по правилам проекта):

```sql
CREATE TABLE IF NOT EXISTS model_lora_adapters (
    id TEXT PRIMARY KEY,
    model_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    lora_gguf_path TEXT NOT NULL,
    scale REAL NOT NULL DEFAULT 1.0,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT DEFAULT NULL,
    FOREIGN KEY (model_id) REFERENCES model_registry(id)
);
CREATE INDEX IF NOT EXISTS idx_lora_model_id ON model_lora_adapters(model_id, deleted_at);
```

### 3.2. Rust Backend (`app/src-tauri/src/inference/`)
1. **`sidecar.rs` (`LlamaServerConfig`)**:
   - Добавить структуру:
     ```rust
     #[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
     #[serde(rename_all = "camelCase")]
     pub struct LoraAdapterConfig {
         pub path: String,
         pub scale: f32,
     }
     ```
   - Добавить в `LlamaServerConfig` поле `pub lora_adapters: Vec<LoraAdapterConfig>` (с `#[serde(default)]` для обратной совместимости!).
   - В `LlamaServerConfig::build_args(&self)` для каждого элемента `adapter` из `self.lora_adapters` добавлять:
     ```rust
     args.push("--lora-scaled".to_string());
     args.push(format!("{}:{:.2}", adapter.path, adapter.scale));
     ```
   - Добавить в `LlamaSidecarStatus` поле `pub active_loras: Vec<LoraAdapterConfig>`.
2. **`hot_swap.rs` (`ModelHotSwapDispatcher`)**:
   - Добавить методы: `list_model_loras(model_id)`, `attach_lora_adapter(...)` (с проверкой GGUF заголовка `b"GGUF"` и существования файла), `update_lora_adapter(id, scale, is_enabled)`, `remove_lora_adapter(id)`.
   - В `execute_hot_swap`: вычитывать все активные (`is_enabled = 1 AND deleted_at IS NULL`) LoRA-адаптеры для `target_model_id`, проверять, что файлы существуют на диске, и прокидывать их в `LlamaServerConfig.lora_adapters`.
   - Защита: при `scale < 0.0 || scale > 2.0` возвращать явную ошибку валидации без скрытого сброса.
3. **Tauri IPC команды (`commands/`)**:
   - `list_model_loras`, `attach_lora_adapter`, `update_lora_adapter`, `remove_lora_adapter`, `apply_lora_hot_swap`.
   - Зарегистрировать команды в `lib.rs` (`tauri::generate_handler!`) и разрешения в `capabilities/`.

### 3.3. Frontend UI (`React 19 + Tailwind + Lucide`)
- В карточке модели (`SCR-05` / `SCR-11`):
  - Секция **«Подключённые LoRA-адаптеры (.gguf)»**: список прикреплённых наклеек с тумблером Вкл/Выкл, слайдером веса `scale` (`0.0–2.0`), размером файла в МБ и кнопкой удаления.
  - Кнопка **«+ Прикрепить LoRA (.gguf)»** через нативный диалог выбора файла (`@tauri-apps/plugin-dialog`). Если выбран `.safetensors` — показать понятное сообщение, что `llama-server` принимает `.gguf` (и как за 10 секунд сконвертировать его через `convert_lora_to_gguf.py`).
  - Кнопка **«Применить (Hot-Swap)»**, запускающая перезапуск sidecar с новыми `--lora-scaled` флагами.
- В статус-баре (`SCR-02`): показывать индикатор `+N LoRA` рядом с названием активной модели.

---

## 4. Критерии приёмки и обязательные тесты (Zero Untested Code)

1. **Rust unit-тесты (`cargo test`):**
   - `LlamaServerConfig::build_args()` корректно формирует `--lora-scaled <path>:<scale>` для 0, 1 и 2+ адаптеров.
   - Валидатор GGUF отклоняет несуществующие файлы, директории и не-GGUF файлы (`.safetensors`, `.txt`).
   - Валидатор `scale` отклоняет значения вне `[0.0, 2.0]` и `NaN`.
   - `ModelHotSwapDispatcher` (в `tempfile` БД) сохраняет, отключает и подхватывает LoRA при `execute_hot_swap`.
2. **Frontend тесты (`vitest run`):**
   - Рендеринг списка LoRA-адаптеров, изменение `scale`, переключение чекбокса и обработка ошибки `.safetensors`.
3. **Ручная проверка на реальном `llama-server.exe`:**
   - Запуск базовой `Qwythos-9B-v2` + 2 файлов `lora1.gguf` и `lora2.gguf` через IDE подтверждает успешный `/health` и изменение стиля ответа модели в чате.
