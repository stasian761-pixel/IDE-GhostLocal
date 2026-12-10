# Подробная инструкция для новичков: как дообучить локальную модель (LoRA) на своих чатах Antigravity

> **Простыми словами: что мы вообще делаем?**
> Обычная нейросеть (`Qwythos-9B-v2` или `Qwen3-8B`) — это огромный учебник на 5–6 ГБ. Переписывать его целиком дорого и долго.
> **LoRA-адаптер** — это как тонкая «тетрадка с твоими личными правилами и примерами» (весит всего ~50–100 МБ), которая кладётся поверх учебника. Модель начинает говорить в твоём стиле, не путаться в XML-тегах `<write_file>` / `<move_file>` и писать глубоко, **не требуя дополнительной видеопамяти на RX 580**.

---

## Шаг 0. Проверь свой готовый датасет на компьютере

Датасет **уже собран** нашим скриптом и лежит у тебя на диске:
```text
C:\Users\Home\.gemini\antigravity\brain\lora_dataset\antigravity_sft.jsonl
```
*(129 диалогов, 322 хода, размер ~1.21 МБ. В GitHub он НЕ попадал — лежит только у тебя локально.)*

**Что сделать перед загрузкой в облако:**
1. Открой этот файл в любом редакторе (или LocalGhost IDE / Блокноте).
2. Пробегись глазами по 5–10 строкам. Каждая строка — это один диалог в формате JSON (`system` → `user` → `assistant`).
3. Скрипт уже автоматически заменил пароли, ключи API, внешние IP и `C:\Users\Home` на `[REDACTED_...]` / `C:/Users/Dev`, но если увидишь какой-то диалог, который не хочешь отправлять в облако — просто удали эту строку и сохрани файл.
4. Если потом накопишь ещё больше чатов в Antigravity, просто снова запусти в терминале:
   ```powershell
   python scripts/lora/export_antigravity_dataset.py
   ```

---

## ⚠️ Самое важное правило (не пропусти!)

**LoRA-адаптер работает ТОЛЬКО с той базовой моделью, на которой он обучался!**
- Если в LocalGhost IDE ты запускаешь **`Qwen3-8B-Q4_K_M.gguf`** → обучай LoRA на базе `unsloth/Qwen3-8B-unsloth-bnb-4bit`.
- Если в LocalGhost IDE ты запускаешь **`Qwythos-9B-v2.Q4_K_M.gguf`** → в `--base-model` нужно указать именно Hugging Face репозиторий исходной модели `Qwythos-9B-v2` (в формате safetensors, НЕ `.gguf`!). Если у `Qwythos-9B-v2` на Hugging Face лежат только `.gguf` без исходников `safetensors`, то проще и надёжнее обучить LoRA на официальной **`Qwen/Qwen3-8B`** и скачать к ней `Qwen3-8B-Q4_K_M.gguf` (она отлично помещается в 8 ГБ RX 580!).

---

## Шаг 1. Где обучать (почему не на RX 580)

Твоя **AMD Radeon RX 580 (8 ГБ)** отлично *запускает* 8B/9B модели, но для *обучения* нужно минимум **15–24 ГБ видеопамяти NVIDIA (CUDA)**.
У тебя есть 2 простых варианта в облаке:

- **Вариант А — Google Colab (самый простой для старта, можно попробовать БЕСПЛАТНО на GPU T4 15 ГБ):**
  - Заходишь через обычный Google-аккаунт на https://colab.research.google.com
  - На бесплатной T4 обучение 129 диалогов займёт ~25–40 минут.
- **Вариант Б — RunPod / Vast.ai (самый быстрый, ~\$0.40/час за RTX 4090 24 ГБ):**
  - Пополняешь баланс на минималку, арендуешь RTX 4090, обучение займёт **~10–15 минут** (потратишь меньше \$1), скачиваешь готовый `.gguf` и сразу выключаешь сервер.

Ниже — пошаговая инструкция клик-за-кликом для **Google Colab** (самый понятный путь для первого раза).

---

## Шаг 2. Обучение в Google Colab (клик за кликом)

### 2.1. Включаем видеокарту
1. Открой https://colab.research.google.com и нажми **«Новый блокнот» (New Notebook)**.
2. В верхнем меню нажми **Среда выполнения (Runtime) → Сменить среду выполнения (Change runtime type)**.
3. Выбери **Аппаратный ускоритель: T4 GPU** (или A100/L4, если есть Colab Pro) и нажми **Сохранить**.

### 2.2. Загружаем твой датасет `antigravity_sft.jsonl`
1. В левой панели Colab нажми на иконку **папки 📁 (Файлы)**.
2. Нажми кнопку **«Загрузить в сессионное хранилище»** (иконка листа со стрелкой вверх).
3. Выбери файл `C:\Users\Home\.gemini\antigravity\brain\lora_dataset\antigravity_sft.jsonl`.
4. Дождись, пока в списке файлов слева появится `antigravity_sft.jsonl`.

### 2.3. Ячейка 1 — Установка Unsloth (вставь и нажми ▶)
```python
!pip install -q "unsloth[colab-new] @ git+https://github.com/unslothai/unsloth.git"
!pip install -q --no-deps trl peft accelerate bitsandbytes datasets
```
*(Подожди 2–3 минуты, пока установится. Зелёная галочка слева = готово.)*

### 2.4. Ячейка 2 — Загрузка модели и запуск обучения (вставь и нажми ▶)
```python
from datasets import load_dataset
from trl import SFTConfig, SFTTrainer
from unsloth import FastLanguageModel

# ВАЖНО: эта модель должна совпадать с твоим GGUF-файлом в LocalGhost IDE!
BASE_MODEL = "unsloth/Qwen3-8B-unsloth-bnb-4bit"

model, tokenizer = FastLanguageModel.from_pretrained(
    model_name=BASE_MODEL,
    max_seq_length=2048,  # Для T4 15GB лучше 2048; на RTX 4090/A100 можно 4096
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

raw_ds = load_dataset("json", data_files="antigravity_sft.jsonl", split="train")

def format_chatml(batch):
    texts = [
        tokenizer.apply_chat_template(msgs, tokenize=False, add_generation_prompt=False)
        for msgs in batch["messages"]
    ]
    return {"text": texts}

dataset = raw_ds.map(format_chatml, batched=True)

trainer = SFTTrainer(
    model=model,
    tokenizer=tokenizer,
    train_dataset=dataset,
    dataset_text_field="text",
    max_seq_length=2048,
    packing=True,
    args=SFTConfig(
        output_dir="./lora_out",
        per_device_train_batch_size=1,
        gradient_accumulation_steps=4,
        warmup_steps=10,
        num_train_epochs=2,
        learning_rate=2e-4,
        fp16=True,
        logging_steps=5,
        optim="adamw_8bit",
        lr_scheduler_type="cosine",
        seed=42,
    ),
)

trainer.train()

model.save_pretrained("./lora_adapter")
tokenizer.save_pretrained("./lora_adapter")
print("ГОТОВО! Адаптер сохранён в ./lora_adapter")
```

**На что смотреть во время обучения:**
- В таблице логов будет падать число **`Training Loss`** (например, с `1.8` до `0.8–1.0`).
- Если `Loss` упал ниже `0.3` — модель начала «зазубривать» ответы (переобучение), лучше снизить `num_train_epochs` с `2` до `1`.

---

## Шаг 3. Конвертация в `.gguf` LoRA (прямо в Colab!)

Чтобы наш `llama-server.exe` понял адаптер, превратим папку `./lora_adapter` в один файл `my_antigravity_lora.gguf`.

### Ячейка 3 — Конвертация в GGUF (вставь и нажми ▶)
```python
!git clone --depth 1 https://github.com/ggerganov/llama.cpp
!pip install -q gguf sentencepiece protobuf
!python llama.cpp/convert_lora_to_gguf.py ./lora_adapter \
  --base "Qwen/Qwen3-8B" \
  --outfile ./my_antigravity_lora.gguf
!ls -lh ./my_antigravity_lora.gguf
```
*(Если всё прошло успешно, увидишь файл `my_antigravity_lora.gguf` размером ~80–160 МБ.)*

### Ячейка 4 — Скачиваем файл себе на компьютер (вставь и нажми ▶)
```python
from google.colab import files
files.download("./my_antigravity_lora.gguf")
```
Браузер начнёт скачивание `my_antigravity_lora.gguf` в папку `Загрузки`.

---

## Шаг 4. Подключаем адаптер в LocalGhost IDE

1. Перемести скачанный файл `my_antigravity_lora.gguf` в папку с твоими моделями (например `K:\Models\my_antigravity_lora.gguf` или `models\my_antigravity_lora.gguf`).
2. Проверь вручную в терминале (опционально, для уверенности), что `llama-server.exe` подхватывает адаптер:
   ```powershell
   .\app\src-tauri\bin\llama-server.exe -m "ПУТЬ\К\Qwen3-8B-Q4_K_M.gguf" --lora "ПУТЬ\К\my_antigravity_lora.gguf" -ngl 99 -c 8192
   ```
   В логах старта должна появиться строка `loaded meta data ... lora` без ошибок!
3. В LocalGhost IDE поддержка `loraPath` уже встроена в `LlamaServerConfig` (`app/src-tauri/src/inference/sidecar.rs`) — когда будешь готов, мы можем добавить поле выбора `.gguf` LoRA-адаптера прямо в UI «Менеджера моделей»!

---

## Частые ошибки новичков и быстрые решения

| Ошибка | Почему случилась | Как исправить |
| :--- | :--- | :--- |
| `CUDA out of memory` в Colab | На бесплатной T4 (15 ГБ) не хватило памяти под длинный диалог | Уменьши `max_seq_length=1024` и оставь `per_device_train_batch_size=1` |
| `llama-server: tensor ... not found` при старте с `--lora` | Адаптер обучен на одной модели (например `Qwen3-8B`), а запускаешь с другой (`Qwythos-9B`) | Базовая модель в Colab (`BASE_MODEL`) и `.gguf` модель в LocalGhost IDE должны быть **одной и той же моделью** |
| Модель после LoRA начинает повторять фразы или галлюцинировать | Слишком много эпох на маленьком датасете (переобучение) | Поставь `num_train_epochs=1` и `learning_rate=1e-4`, либо добавь больше разнообразных диалогов в датасет |
| Colab отключился посередине | Бесплатный Colab обрывает сессию при долгом бездействии | Держи вкладку открытой или используй RunPod (RTX 4090 обучает всё за 10 минут) |
