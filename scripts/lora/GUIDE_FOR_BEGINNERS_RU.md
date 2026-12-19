# Подробная инструкция для новичков: как дообучить локальную модель (LoRA v2) для LocalGhost IDE в Google Colab

> **Простыми словами: что мы делаем?**
> Обычная нейросеть (`Qwen3-8B` или `Qwythos-9B-v2`) — это огромный учебник на 5–6 ГБ. Переписывать его целиком дорого и долго.
> **LoRA-адаптер** — это тонкая «тетрадка с твоими правилами, стилем и XML-инструментами» (весит всего ~80–160 МБ), которая кладётся поверх базовой модели. Модель начинает безошибочно вызывать `<read_file>`, `<grep_search>`, `<write_file>`, `<edit_file>`, `<run_command>`, не выдумывать файлы и говорить в твоём стиле — **без единого лишнего мегабайта VRAM на RX 580**.

---

## Шаг 0. Проверь готовый LoRA-датасет v2 на компьютере

Экспортер v2 (`scripts/lora/export_antigravity_dataset.py`) уже собирает готовый **train/val сплит** с XML tool-calling траекториями, anti-hallucination фильтром и Curated Golden Pack (`golden_examples.py`):

```text
C:\Users\Home\.gemini\antigravity\brain\lora_dataset\localghost_lora_train.jsonl
C:\Users\Home\.gemini\antigravity\brain\lora_dataset\localghost_lora_val.jsonl
C:\Users\Home\.gemini\antigravity\brain\lora_dataset\dataset_report.json
```

**Ключевые показатели датасета v2:**
- **426** обучающих диалогов (`localghost_lora_train.jsonl`) + **20** валидационных диалогов (`localghost_lora_val.jsonl`)
- **81.84%** примеров содержат реальный многоходовый **XML tool-calling** (`<read_file>`, `<list_dir>`, `<grep_search>`, `<write_file>`, `<edit_file>`, `<run_command>`, `<web_search>`, `<create_skill>`)
- **0 утечек секретов** (автоматическая очистка токенов, паролей, IP и путей Windows + post-export аудит)
- В GitHub датасет **НЕ попадает** — файлы лежат строго локально на твоём диске.

**Как пересобрать датасет, когда накопятся новые чаты Antigravity:**
```powershell
python scripts/lora/export_antigravity_dataset.py
```
Перед загрузкой в облако открой `dataset_report.json` и убедись, что `"secret_leaks_detected": 0`.

---

## ⚠️ Самое важное правило (не пропусти!)

**LoRA-адаптер работает ТОЛЬКО с той базовой моделью, на которой он обучался!**
- Если в LocalGhost IDE ты запускаешь **`Qwen3-8B-Q4_K_M.gguf`** → обучай LoRA на базе `unsloth/Qwen3-8B-unsloth-bnb-4bit` (и при конвертации в GGUF указывай `--base "Qwen/Qwen3-8B"`).
- Если ты используешь **`Qwythos-9B-v2.Q4_K_M.gguf`** → укажи в `BASE_MODEL` исходный Hugging Face репозиторий `Qwythos-9B-v2` в формате `safetensors` (НЕ `.gguf`). Если у модели на HF нет исходников `safetensors`, надёжнее обучить адаптер на официальной **`Qwen/Qwen3-8B`** и скачать к ней `Qwen3-8B-Q4_K_M.gguf` (отлично помещается в 8 ГБ AMD RX 580).

---

## Шаг 1. Выбор GPU в Google Colab (T4 / L4 / A100)

Твоя **AMD Radeon RX 580 (8 ГБ)** отлично *запускает* 8B/9B модели, но для *обучения* нужна NVIDIA CUDA с 15–40 ГБ VRAM:

| GPU в Google Colab | VRAM | Рекомендуемый `MAX_SEQ_LEN` | `bf16` / `fp16` | Примерное время (426 train, 2 эпохи) |
| :--- | :---: | :---: | :---: | :---: |
| **T4** (бесплатный) | 15 ГБ | `2048` | `fp16=True` | ~30–45 минут |
| **L4** (Colab Pro) | 24 ГБ | `4096` | `bf16=True` | ~15–20 минут |
| **A100** (Colab Pro+) | 40 / 80 ГБ | `4096` | `bf16=True` | ~7–10 минут |

*(Ниже в Ячейке 2 выбор `bf16` vs `fp16` и `MAX_SEQ_LEN` подстраивается автоматически под твою видеокарту!)*

---

## Шаг 2. Обучение в Google Colab (клик за кликом)

### 2.1. Включаем видеокарту
1. Открой https://colab.research.google.com и нажми **«Новый блокнот» (New Notebook)**.
2. В верхнем меню: **Среда выполнения (Runtime) → Сменить среду выполнения (Change runtime type)**.
3. Выбери **T4 GPU** (или **L4** / **A100**, если есть Colab Pro) и нажми **Сохранить**.

### 2.2. Загружаем ОБА файла датасета v2
1. В левой панели Colab нажми иконку **папки 📁 (Файлы)**.
2. Нажми **«Загрузить в сессионное хранилище»** и выбери сразу оба файла из `C:\Users\Home\.gemini\antigravity\brain\lora_dataset\`:
   - `localghost_lora_train.jsonl` (426 примеров)
   - `localghost_lora_val.jsonl` (20 примеров)
3. Убедись, что оба файла появились в корне `/content/` слева.

### 2.3. Ячейка 1 — Установка Unsloth (вставь и нажми ▶)
```python
!pip install -q "unsloth[colab-new] @ git+https://github.com/unslothai/unsloth.git"
!pip install -q --no-deps trl peft accelerate bitsandbytes datasets
```
*(Подожди 2–3 минуты до зелёной галочки слева.)*

### 2.4. Ячейка 2 — Обучение QLoRA v2 с `train_on_responses_only` (вставь и нажми ▶)

> **Почему здесь `train_on_responses_only` и `--lr 1e-4`?**
> Мы маскируем loss на `system` и `user` сообщениях — модель учится **исключительно на ответах ассистента и XML-тегах**, не тратя ёмкость адаптера на зазубривание длинного системного промпта. А `lr=1e-4`, `epochs=2`, `lora_r=16` и `eval_dataset` защищают от переобучения.

```python
import torch
from datasets import load_dataset
from trl import SFTConfig, SFTTrainer
from unsloth import FastLanguageModel, is_bfloat16_supported
from unsloth.chat_templates import train_on_responses_only

# 1. Автоподстройка под T4 (15 GB) / L4 (24 GB) / A100 (40+ GB)
use_bf16 = is_bfloat16_supported()
vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
MAX_SEQ_LEN = 4096 if vram_gb >= 22 else 2048
BATCH_SIZE = 2 if vram_gb >= 22 else 1
GRAD_ACCUM = 4 if vram_gb >= 22 else 8
print(f"GPU VRAM: {vram_gb:.1f} GB | bf16={use_bf16} | max_seq_len={MAX_SEQ_LEN}")

# 2. Базовая модель (должна совпадать с GGUF в LocalGhost IDE!)
BASE_MODEL = "unsloth/Qwen3-8B-unsloth-bnb-4bit"

model, tokenizer = FastLanguageModel.from_pretrained(
    model_name=BASE_MODEL,
    max_seq_length=MAX_SEQ_LEN,
    dtype=None,
    load_in_4bit=True,
)

model = FastLanguageModel.get_peft_model(
    model,
    r=16,
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    lora_alpha=32,
    lora_dropout=0.05,
    bias="none",
    use_gradient_checkpointing="unsloth",
    random_state=42,
)

# 3. Загрузка train (426) и val (20) датасетов
def format_chatml(batch):
    texts = [
        tokenizer.apply_chat_template(msgs, tokenize=False, add_generation_prompt=False)
        for msgs in batch["messages"]
    ]
    return {"text": texts}

train_ds = load_dataset("json", data_files="localghost_lora_train.jsonl", split="train").map(
    format_chatml, batched=True
)
val_ds = load_dataset("json", data_files="localghost_lora_val.jsonl", split="train").map(
    format_chatml, batched=True
)

# 4. Конфигурация SFT (эквивалент --lr 1e-4 --epochs 2 --lora-r 16)
trainer = SFTTrainer(
    model=model,
    tokenizer=tokenizer,
    train_dataset=train_ds,
    eval_dataset=val_ds,
    dataset_text_field="text",
    max_seq_length=MAX_SEQ_LEN,
    packing=False,
    args=SFTConfig(
        output_dir="./qwythos-lora-out",
        per_device_train_batch_size=BATCH_SIZE,
        gradient_accumulation_steps=GRAD_ACCUM,
        warmup_steps=20,
        num_train_epochs=2,
        learning_rate=1e-4,
        fp16=not use_bf16,
        bf16=use_bf16,
        logging_steps=10,
        optim="adamw_8bit",
        weight_decay=0.01,
        lr_scheduler_type="cosine",
        seed=42,
        save_strategy="epoch",
        eval_strategy="epoch",
    ),
)

# 5. Обучаем loss СТРОГО на ответах ассистента (assistant completions)
trainer = train_on_responses_only(
    trainer,
    instruction_part="<|im_start|>user\n",
    response_part="<|im_start|>assistant\n",
)

trainer.train()

model.save_pretrained("./qwythos-lora-out/lora_adapter")
tokenizer.save_pretrained("./qwythos-lora-out/lora_adapter")
print("ГОТОВО! Адаптер сохранён в ./qwythos-lora-out/lora_adapter")
```

> **Альтернатива для RunPod / Vast.ai (CLI):**
> Если обучаешь не в Colab, а через терминал на арендованной RTX 4090 / A100, просто запусти готовый скрипт из репозитория:
> ```bash
> python scripts/lora/train_qwythos_qlora_unsloth.py \
>   --base-model "unsloth/Qwen3-8B-unsloth-bnb-4bit" \
>   --dataset localghost_lora_train.jsonl \
>   --val-dataset localghost_lora_val.jsonl \
>   --output-dir ./qwythos-lora-out \
>   --lr 1e-4 --epochs 2 --lora-r 16
> ```

**На что смотреть в таблице логов:**
- `Training Loss` должен плавно падать (примерно с `1.5–1.8` до `0.6–0.9`).
- `Validation Loss` (в конце каждой эпохи) должен снижаться вслед за `Training Loss`. Если на 2-й эпохе `Validation Loss` вырос выше 1-й эпохи — возьми чекпоинт после 1-й эпохи (`checkpoint-...` в `./qwythos-lora-out`).

---

## Шаг 3. Конвертация LoRA в `.gguf` (прямо в Colab!)

Чтобы `llama-server.exe` внутри LocalGhost IDE подхватил адаптер, конвертируем `./qwythos-lora-out/lora_adapter` в один файл `localghost_lora_v2.gguf`:

### Ячейка 3 — Конвертация в GGUF (вставь и нажми ▶)
```python
!git clone --depth 1 https://github.com/ggerganov/llama.cpp
!pip install -q gguf sentencepiece protobuf
!python llama.cpp/convert_lora_to_gguf.py ./qwythos-lora-out/lora_adapter \
  --base "Qwen/Qwen3-8B" \
  --outfile ./localghost_lora_v2.gguf
!ls -lh ./localghost_lora_v2.gguf
```
*(Успешный результат: файл `localghost_lora_v2.gguf` размером ~80–160 МБ.)*

### Ячейка 4 — Скачиваем готовый адаптер на компьютер (вставь и нажми ▶)
```python
from google.colab import files
files.download("./localghost_lora_v2.gguf")
```

---

## Шаг 4. Подключаем адаптер в LocalGhost IDE (экран SCR-05)

1. Перемести скачанный файл `localghost_lora_v2.gguf` в папку с твоими моделями (например, `K:\Models\localghost_lora_v2.gguf` или `models\localghost_lora_v2.gguf`).
2. Открой **LocalGhost IDE**:
   - В левой панели нажми **«Авто-тюнер / Hot-Swap»** (или кликни на индикатор модели в нижней строке статуса) — откроется экран **SCR-05: Менеджер моделей и Авто-тюнер**.
   - Выбери базовую `.gguf` модель (ту же архитектуру, на которой обучался адаптер, например `Qwen3-8B-Q4_K_M.gguf`).
   - В блоке **LoRA-адаптер (`.gguf`)** укажи путь к `localghost_lora_v2.gguf` (передаётся в `LlamaServerConfig.loraPath` и запускает `llama-server.exe` с флагом `--lora`).
   - Нажми **«Применить и перезапустить» (Hot-Swap)**.
3. *(Опционально — быстрая проверка в PowerShell)*:
   ```powershell
   .\app\src-tauri\bin\llama-server.exe -m "ПУТЬ\К\Qwen3-8B-Q4_K_M.gguf" --lora "ПУТЬ\К\localghost_lora_v2.gguf" -ngl 99 -c 8192
   ```
   В логах старта должна появиться строка `loaded meta data ... lora` без ошибок.

---

## Частые ошибки новичков и быстрые решения

| Ошибка | Почему случилась | Как исправить |
| :--- | :--- | :--- |
| `CUDA out of memory` в Colab | На бесплатной T4 (15 ГБ) длинный пример не влез в память | Уменьши `MAX_SEQ_LEN = 1536` или `1024`, оставь `BATCH_SIZE = 1`, `GRAD_ACCUM = 8` |
| `llama-server: tensor ... not found` при старте с `--lora` | Адаптер обучен на одной модели (например `Qwen3-8B`), а запускаешь с другой (`Qwythos-9B`) | `BASE_MODEL` в Colab и `.gguf` в LocalGhost IDE должны быть **одной и той же базовой моделью** |
| `Validation Loss` растёт на 2-й эпохе | Началось переобучение | Поставь `num_train_epochs = 1` или снизь `learning_rate = 5e-5` |
| Colab оборвал сессию | Бесплатный Colab закрывает вкладку при простое | Держи вкладку активной или используй L4/A100 в Colab Pro / RunPod RTX 4090 (~10 минут) |
