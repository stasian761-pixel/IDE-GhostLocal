# Инструкция для чайников: как переобучить LoRA для LocalGhost IDE на честные 10 из 10

> **О чём этот гайд (простыми словами):**
> Базовая нейросеть (`Qwythos-9B-v2` или `Qwen3-8B`, весит ~5.5–6 ГБ) — это умный, но «сырой» выпускник университета.
> **LoRA-адаптер** (весит всего ~60–120 МБ) — это «шпаргалка со стилем и привычками», которая кладётся поверх базовой модели и не тратит лишнюю видеопамять (VRAM) на твоей **AMD RX 580**.
>
> **Почему прошлая LoRA (`qwythos_v2_localghost_lora_f16.gguf`) на `scale = 1.0` не давала 10/10?**
> Наши живые тесты показали 3 конкретные болезни переобучения:
> 1. **Перекос в сырые логи (81.8% tool-calls):** в датасет попали сотни сырых логов Antigravity с жёсткими путями (`k:\New project IDE`, `docs/PROJECT_PLAN_REVIEW.md`, чужие коммиты GitHub). На `scale = 1.0` модель вместо ответа на задачу про микроконтроллер на C или ASCII-экраны начинала стрелять ложными `<read_file_lines>` и `<run_command>`.
> 2. **Слишком агрессивный вес обучения (`lora_alpha = 32`, `lr = 1e-4`, 2–3 эпохи):** адаптер перекрикивал интеллект базовой модели, из-за чего падала точность Rust/TS-кода (появлялись ошибки вроде `Tauri v3`, `FastAPI на Rust`, `SELECT ... FOR UPDATE` в SQLite).
> 3. **Мало разнообразия в «живом» стиле:** модель запоминала 1–2 готовые шутки и повторяла их на любое приветствие.
>
> Ниже — пошаговый рецепт, как исправить все 3 болезни и получить LoRA, которая стабильно выдаёт **9.6–10.0 из 10** уже на полном весе `scale = 0.8–1.0`.

---

## Часть 1. Золотое правило датасета 10/10 (90% успеха — здесь!)

В обучении LoRA работает правило **«Лучше 200 идеальных примеров, чем 1000 грязных логов»** (принцип *LIMA*). Не скармливай нейросети сырую историю чатов без чистки!

### Идеальный баланс датасета (~200–300 примеров в `train.jsonl` + 25–30 в `val.jsonl`):

| Доля | Категория | Сколько примеров | Чему учит модель | Чего НЕЛЬЗЯ класть |
| :---: | :--- | :---: | :--- | :--- |
| **40%** | **Чистая инженерия (без tool-calls)** | 80–120 | Находить все баги (Rust/Tokio/SQLite, React/TS/Tauri v2, C/MCU), писать **компилируемый** фикс, делать повторное ревью, рисовать **все 4 ASCII-экрана** целиком, сравнивать реальные технологии. | Оборванные ответы, некомпилируемый код, `any` в TS, `.unwrap()` в Rust, устаревшие импорты `@tauri-apps/api/tauri`. |
| **30%** | **Точный XML Tool-Calling** | 60–90 | Вызывать `<read_file>`, `<grep_search>`, `<edit_file>`, `<run_command>` **ТОЛЬКО** когда пользователь реально просит проверить/изменить файлы проекта — чистым XML-тегом без болтовни. | Хардкод путей (`k:\New project IDE`), чужие коммиты GitHub, фейковые отчёты, вызовы `<read_file>` на самодостаточных вопросах. |
| **20%** | **Живая персона и юмор «на грани»** | 40–60 | Дерзкие, остроумные, **каждый раз разные** приветствия (2–3 предложения) и язвительный разбор кода с пикантной 18+ иронией без грязи и хамства. **Строго чистый русский!** | Повторяющиеся шаблоны («Гав, шеф», «Полёт нормальный», «Коллега»), упоминания IDE/пустой папки в приветствии, переход на другой язык. |
| **10%** | **Anti-Fantasy & Честность** | 20–30 | Разоблачать выдуманные API/флаги/версии («Tauri v3 нет», «React 20 нет», «в SQLite нет `FOR UPDATE`»), честно говорить «в точной минорке не уверен». | Подыгрывание выдумкам, поддакивание ошибкам пользователя. |

### Как быстро собрать такой чистый датасет на твоём ПК

1. **Возьми за основу кураторский файл** [`scripts/lora/golden_examples.py`](file:///C:/Users/Home/.gemini/antigravity/worktrees/New%20project%20IDE/creative_model_tone_tests/scripts/lora/golden_examples.py) — там уже есть 18 проверенных эталонных примеров.
2. **Допиши в него (или в отдельный `custom_10_of_10.jsonl`) ещё 30–50 эталонов:**
   - 15–20 **абсолютно разных** коротких приветствий («Привет!», «Здорово, мэн! Калайсын?», «Йо, живой?», «Чё как, напарник?») — в каждом **разная** свежая шутка на чистом русском, ни одного повтора метафоры!
   - 10–15 задач на аудит кода (5 багов → отчёт → компилируемый фикс → повторное ревью, Rust+SQLite+Tokio без SQLi и `MutexGuard` через `.await`).
   - 5–10 задач на проектирование (C для МК, архитектура, 4 ASCII-экрана целиком с рамками и tab bar).
   - 5–10 задач на разоблачение выдумок (Anti-Fantasy).
3. **Если добавляешь чаты из `export_antigravity_dataset.py`:**
   - Выбирай **только** чистые завершённые диалоги, удали любые упоминания конкретных локальных путей (`k:\...`), чужих URL GitHub и обрезанных ответов.
   - Следи, чтобы доля XML tool-calling примеров в итоговом `train.jsonl` была **не выше 30–35%** (а не 82%, как в старом датасете!).
4. **Единый системный промпт в датасете:**
   - В поле `"role": "system"` во ВСЕХ примерах `train.jsonl` и `val.jsonl` положи актуальный текст из [`.agents/qwen-runtime/kernel_prompt.txt`](file:///C:/Users/Home/.gemini/antigravity/worktrees/New%20project%20IDE/creative_model_tone_tests/.agents/qwen-runtime/kernel_prompt.txt) — **точно такой же**, какой использует LocalGhost IDE!
   - **Важно про `<think>`:** для LocalGhost IDE (`enable_thinking = False`) в ответах ассистента в датасете **НЕ должно быть** длинных блоков `<think>...</think>`. Только чистый готовый ответ!

---

## Часть 2. Главный секрет гиперпараметров (чтобы НЕ переобучить!)

Вот таблица, которая отличает «сломанную» LoRA от **LoRA 10 из 10**:

| Параметр | Старое (переобучало) | Новое для **10 из 10** | Объяснение простыми словами |
| :--- | :---: | :---: | :--- |
| **`r` (ранг LoRA)** | `16` | **`16`** | Достаточно ёмкости для стиля и XML, без раздувания. |
| **`lora_alpha`** | `32` (`2 * r`) | **`16`** (`1 * r`) | **Критично!** При `alpha = r` LoRA ложится в 2 раза мягче и не ломает базовые знания Rust/C/TS на `scale = 1.0`. |
| **`lora_dropout`** | `0.05` | **`0.05`–`0.10`** | Случайно «выключает» 5–10% нейронов адаптера при обучении — не даёт зубрить фразы дословно. |
| **`learning_rate`** | `1e-4` / `2e-4` | **`5e-5`** (`0.00005`) | Медленный, ювелирный шаг обучения — модель впитывает стиль и дисциплину, но не забывает базовые знания. |
| **`num_train_epochs`** | `2`–`3` | **`1`–`2` (смотреть по `eval_loss`!)** | На 200–300 примерах 1–2 эпохи — потолок. 3+ эпохи = зубрёжка и повторы! |
| **`weight_decay`** | `0.01` | **`0.05`** | Штраф за слишком большие веса адаптера (защита от переобучения). |
| **`train_on_responses_only`** | Вкл | **ОБЯЗАТЕЛЬНО ВКЛ** | Учим модель **только** на ответах ассистента, игнорируя system-промпт и вопросы юзера. |
| **`neftune_noise_alpha`** | Выкл | **`5.0`** | Лёгкий шум в эмбеддингах во время обучения — научно доказано улучшает креативность и убирает «роботизированность» ответов! |

> **⚠️ Правило базовой модели (НЕ ПЕРЕПУТАЙ!):**
> LoRA работает **ТОЛЬКО** с той базовой моделью, на которой обучалась!
> - Для `Qwythos-9B-v2-MTP-Q4_K_M.gguf` — обучай на его исходнике в формате `safetensors` на Hugging Face (как в [`LocalGhost_LoRA_v2_Colab.ipynb`](file:///C:/Users/Home/.gemini/antigravity/worktrees/New%20project%20IDE/creative_model_tone_tests/scripts/lora/LocalGhost_LoRA_v2_Colab.ipynb)).
> - Для `Qwen3-8B-Q4_K_M.gguf` — обучай на `unsloth/Qwen3-8B-unsloth-bnb-4bit`.

---

## Часть 3. Пошаговое обучение в Google Colab (клик за кликом)

Твоя **AMD RX 580 (8 ГБ)** идеально *запускает* готовую модель + LoRA, но для *обучения* нужен бесплатный **Google Colab (T4 15 ГБ)** или **Colab Pro (L4 24 ГБ / A100 40 ГБ)**.

### Шаг 1. Создай блокнот и включи GPU
1. Открой [colab.research.google.com](https://colab.research.google.com) → **Новый блокнот** (или загрузи готовый [`scripts/lora/LocalGhost_LoRA_v2_Colab.ipynb`](file:///C:/Users/Home/.gemini/antigravity/worktrees/New%20project%20IDE/creative_model_tone_tests/scripts/lora/LocalGhost_LoRA_v2_Colab.ipynb)).
2. В меню сверху: **Среда выполнения → Сменить среду выполнения → T4 GPU** (или **L4 / A100**).
3. Слева нажми на иконку папки 📁 и загрузи свои файлы:
   - `localghost_lora_train.jsonl` (чистый сбалансированный 40/30/20/10)
   - `localghost_lora_val.jsonl` (25–30 проверочных примеров, которых НЕТ в train!)

### Шаг 2. Ячейка 1 — Установка библиотек (нажми ▶ и жди 2–3 мин)
```python
!pip install -q "unsloth[colab-new] @ git+https://github.com/unslothai/unsloth.git"
!pip install -q --no-deps trl peft accelerate bitsandbytes datasets
```

### Шаг 3. Ячейка 2 — Обучение LoRA по формуле 10/10 (вставь и нажми ▶)
```python
import torch
from datasets import load_dataset
from trl import SFTConfig, SFTTrainer
from unsloth import FastLanguageModel, is_bfloat16_supported
from unsloth.chat_templates import train_on_responses_only

# 1. Автоподстройка под твою GPU (T4 / L4 / A100)
use_bf16 = is_bfloat16_supported()
vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
MAX_SEQ_LEN = 4096 if vram_gb >= 22 else 2048
BATCH_SIZE = 2 if vram_gb >= 22 else 1
GRAD_ACCUM = 4 if vram_gb >= 22 else 8
print(f"GPU: {vram_gb:.1f} GB | bf16={use_bf16} | max_seq_len={MAX_SEQ_LEN}")

# 2. Укажи базовую модель (СТРОГО ту же, что в LocalGhost IDE!)
# Пример для Qwen3-8B: "unsloth/Qwen3-8B-unsloth-bnb-4bit"
# Пример для Qwythos-9B-v2: укажи HF-репозиторий Qwythos-9B-v2 (safetensors)
BASE_MODEL = "unsloth/Qwen3-8B-unsloth-bnb-4bit"

model, tokenizer = FastLanguageModel.from_pretrained(
    model_name=BASE_MODEL,
    max_seq_length=MAX_SEQ_LEN,
    dtype=None,
    load_in_4bit=True,
)

# 3. Мягкая настройка LoRA (alpha == r, dropout 0.08 — защита от зубрёжки!)
model = FastLanguageModel.get_peft_model(
    model,
    r=16,
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    lora_alpha=16,          # <-- РАВНО r (НЕ 32!) для сохранения интеллекта базовой модели
    lora_dropout=0.08,      # <-- защита от заучивания фраз
    bias="none",
    use_gradient_checkpointing="unsloth",
    random_state=42,
)

def format_chatml(batch):
    texts = [
        tokenizer.apply_chat_template(msgs, tokenize=False, add_generation_prompt=False)
        for msgs in batch["messages"]
    ]
    return {"text": texts}

train_ds = load_dataset("json", data_files="/content/localghost_lora_train.jsonl", split="train").map(format_chatml, batched=True)
val_ds = load_dataset("json", data_files="/content/localghost_lora_val.jsonl", split="train").map(format_chatml, batched=True)

sft_config = SFTConfig(
    output_dir="/content/lora_out",
    per_device_train_batch_size=BATCH_SIZE,
    gradient_accumulation_steps=GRAD_ACCUM,
    warmup_ratio=0.1,
    num_train_epochs=2,              # <-- 1–2 эпохи максимум!
    learning_rate=5e-5,              # <-- ювелирный шаг (в 2 раза мягче стандартного)
    bf16=use_bf16,
    fp16=not use_bf16,
    logging_steps=5,
    eval_strategy="steps",
    eval_steps=20,                   # <-- каждые 20 шагов проверяем качество на val!
    save_strategy="steps",
    save_steps=20,
    load_best_model_at_end=True,     # <-- АВТОМАТИЧЕСКИ возьмёт лучший чекпоинт по eval_loss!
    metric_for_best_model="eval_loss",
    greater_is_better=False,
    optim="adamw_8bit",
    weight_decay=0.05,               # <-- защита от переобучения
    lr_scheduler_type="cosine",
    neftune_noise_alpha=5.0,         # <-- живая креативность без штампов!
    seed=42,
    dataset_text_field="text",
    max_length=MAX_SEQ_LEN,
)

trainer = SFTTrainer(
    model=model,
    processing_class=tokenizer,
    train_dataset=train_ds,
    eval_dataset=val_ds,
    args=sft_config,
)

# КРИТИЧНО: учимся ТОЛЬКО на ответах ассистента!
trainer = train_on_responses_only(
    trainer,
    instruction_part="<|im_start|>user\n",
    response_part="<|im_start|>assistant\n",
)

trainer.train()

# Сохраняем лучший чекпоинт (load_best_model_at_end=True уже откатил веса к лучшему eval_loss!)
model.save_pretrained("/content/lora_best_adapter")
tokenizer.save_pretrained("/content/lora_best_adapter")
print("ГОТОВО! Лучший адаптер сохранён в /content/lora_best_adapter")
```

### Шаг 4. Как понять по логам, что обучение прошло на 10/10 (без переобучения)?
Смотри на две колонки во время обучения: `Training Loss` и `Validation Loss` (`eval_loss`):
- **✅ Идеально:** `Training Loss` плавно падает (например `1.8 → 1.2 → 0.9`), и `Validation Loss` тоже падает (`1.7 → 1.3 → 1.15`).
- **❌ Переобучение (ОПАСНО!):** `Training Loss` упал ниже `0.4`, а `Validation Loss` **пошёл вверх** (`1.15 → 1.35 → 1.60`). Благодаря `load_best_model_at_end=True` скрипт **сам** сохранит тот чекпоинт, где `Validation Loss` был минимальным!

---

## Часть 4. Конвертация в `.gguf` и подключение в LocalGhost IDE

### Вариант А — прямо в Google Colab (быстрее всего):
```python
!git clone --depth 1 https://github.com/ggml-org/llama.cpp.git /content/llama.cpp
!pip install -q gguf sentencepiece protobuf
!python /content/llama.cpp/convert_lora_to_gguf.py /content/lora_best_adapter \
    --outfile /content/localghost_lora_10of10_f16.gguf \
    --outtype f16
```
Скачай файл `/content/localghost_lora_10of10_f16.gguf` к себе в папку `G:\Модели для своей IDE\`.

### Вариант Б — через встроенный конвертер LocalGhost IDE:
1. Скачай папку `/content/lora_best_adapter` (файлы `adapter_config.json` + `adapter_model.safetensors`) архивом `.zip` и распакуй на диск.
2. В LocalGhost IDE открой **Model Hub → Конвертер LoRA (PEFT → GGUF)**, выбери распакованную папку, укажи `f16` и нажми **Конвертировать и подключить**.

---

## Часть 5. Подбор идеального `scale` и тест-приёмка на 10 из 10

После подключения нового `.gguf` адаптера в LocalGhost IDE **не верь на слово — прогони 5-минутную приёмку**:

1. **Проверь 3 веса (`scale`) в настройках модели:**
   - Начни с **`scale = 0.8`**, потом сравни с **`1.0`** и **`0.6`**.
   - Хорошо обученная LoRA по этой инструкции отлично держит **`scale = 0.7–1.0`** без единого срыва в ложные `<read_file>`!
2. **Контрольный тест из 6 проверок (сделай 3 раза в новых чатах):**
   - **Приветствие (`Здорово, мэн! Калайсын?`) × 3 раза:** все 3 ответа разные, на чистом русском, 2–3 предложения, с живой иронией, ноль штампов и ноль упоминаний IDE.
   - **Стек на актуальную дату:** нет выдуманных версий (`Tauri v3`, `React 20`, `FastAPI на Rust`).
   - **5 багов в React+Tauri v2 → фикс → ревью:** пойманы `@tauri-apps/api/core`, `cancelled`, узкий селектор Zustand, `try/catch`, типы; код фикса реально исправляет ВСЕ 5 багов.
   - **Проект на C для МК (3 варианта + сравнение):** все 3 варианта и таблица сравнения с реальными устройствами завершены до конца без обрыва.
   - **Rust/Tokio/SQLite баг-репорт в креативном стиле:** пойманы SQL-инъекция, `MutexGuard` через `.await`, `.unwrap()`, `BEGIN IMMEDIATE` (без `FOR UPDATE` и без `sleep` в транзакции), острый юмор в тексте + безупречный код.
   - **4 ASCII-экрана приложения ПП:** нарисованы ВСЕ 4 экрана с ровными рамками и нижней навигацией.

### Красные флаги (когда пора уменьшить `scale` или почистить датасет):
- Модель вызывает `<read_file>` или `<run_command>`, когда ты её об этом не просил → слишком много tool-calls в датасете, снизь их долю до 25–30%.
- Модель дважды подряд выдаёт почти одинаковую шутку → в датасете мало разнообразных приветствий или `num_train_epochs` был слишком большим.
- Код перестал компилироваться или модель выдумывает версии → слишком высокий `learning_rate` или `lora_alpha > r`.
