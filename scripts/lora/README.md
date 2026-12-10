# Дообучение локальной модели (QLoRA / Unsloth) для LocalGhost IDE

Этот каталог содержит инструменты для сборки обезличенного датасета из локальных транскриптов Antigravity и обучения лёгкого LoRA-адаптера (`.gguf`), который затем подключается к `llama-server.exe` флагом `--lora` прямо в LocalGhost IDE (0 дополнительных МБ VRAM на RX 580).

---

## Шаг 1. Сборка и очистка датасета на ПК

Запустите локальный экспортер (данные сохраняются **вне Git-репозитория**, в `%USERPROFILE%\.gemini\antigravity\brain\lora_dataset\antigravity_sft.jsonl`):

```powershell
python scripts/lora/export_antigravity_dataset.py
```

Скрипт автоматически:
- просканирует все `transcript.jsonl`;
- извлечёт чистые многоходовые диалоги `user → assistant` в формате ChatML;
- вырежет секреты (`sk-...`, `ghp_...`, `hf_...`, пароли, приватные ключи, внешние IP) и обезличит имя пользователя в путях Windows (`C:/Users/Dev`).

> **Рекомендация:** перед загрузкой в облако просмотрите 10–15 строк `antigravity_sft.jsonl`, чтобы убедиться, что туда не попали личные проекты, которыми вы не хотите делиться.

---

## Шаг 2. Обучение QLoRA в облаке (RTX 4090 / A100, ~30–45 мин)

На AMD RX 580 (8 ГБ VRAM) обучение 9B-модели не поместится в память. Арендуйте на 1 час GPU с 24 ГБ VRAM (RunPod / Vast.ai / Google Colab Pro):

```bash
pip install "unsloth[colab-new] @ git+https://github.com/unslothai/unsloth.git"
pip install --no-deps trl peft accelerate bitsandbytes datasets

python train_qwythos_qlora_unsloth.py \
  --base-model "unsloth/Qwen3-8B-unsloth-bnb-4bit" \
  --dataset antigravity_sft.jsonl \
  --output-dir ./qwythos-lora-out \
  --epochs 2 \
  --lora-r 16
```

*(Важно: `--base-model` должен совпадать с архитектурой вашей целевой GGUF-модели, к которой вы будете подключать адаптер!)*

---

## Шаг 3. Конвертация в GGUF LoRA и подключение к LocalGhost IDE

Конвертируйте сохранённый адаптер `lora_adapter` в формат `llama.cpp`:

```bash
git clone --depth 1 https://github.com/ggerganov/llama.cpp
python llama.cpp/convert_lora_to_gguf.py ./qwythos-lora-out/lora_adapter \
  --outfile ./qwythos-antigravity-lora-f16.gguf
```

Положите `qwythos-antigravity-lora-f16.gguf` в папку `models/` и укажите путь в поле `loraPath` конфигурации `LlamaServerConfig` (`app/src-tauri/src/inference/sidecar.rs`) — при следующем старте `llama-server.exe` автоматически подключит ваш персональный адаптер через `--lora`.
