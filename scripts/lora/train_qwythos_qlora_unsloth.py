#!/usr/bin/env python3
"""
LocalGhost IDE — Unsloth QLoRA Fine-Tuning Script for Qwythos-9B-v2 / Qwen3-8B / Qwen3.5-9B.

Run this on a CUDA GPU with >= 16-24 GB VRAM (e.g., RunPod RTX 4090, A100, or Colab Pro):
    pip install "unsloth[colab-new] @ git+https://github.com/unslothai/unsloth.git"
    pip install --no-deps trl peft accelerate bitsandbytes datasets

    python train_qwythos_qlora_unsloth.py \
        --base-model "Qwen/Qwen3-8B" \
        --dataset localghost_lora_train.jsonl \
        --val-dataset localghost_lora_val.jsonl \
        --output-dir ./qwythos-lora-out

Then convert the resulting LoRA adapter to GGUF for llama-server (`--lora`):
    python llama.cpp/convert_lora_to_gguf.py ./qwythos-lora-out/lora_adapter \
        --base ./base_hf_model \
        --outfile ./qwythos-antigravity-lora-f16.gguf
"""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Fine-tune a QLoRA adapter with Unsloth.")
    parser.add_argument(
        "--base-model",
        type=str,
        default="unsloth/Qwen3-8B-unsloth-bnb-4bit",
        help="HuggingFace base model ID (matching your target GGUF architecture)",
    )
    parser.add_argument(
        "--dataset",
        type=Path,
        required=True,
        help="Path to ChatML train JSONL dataset",
    )
    parser.add_argument(
        "--val-dataset",
        type=Path,
        default=None,
        help="Optional path to ChatML validation JSONL dataset",
    )
    parser.add_argument("--output-dir", type=Path, default=Path("./qwythos-lora-out"))
    parser.add_argument("--max-seq-length", type=int, default=4096)
    parser.add_argument("--epochs", type=int, default=2)
    parser.add_argument("--lora-r", type=int, default=16)
    parser.add_argument("--lr", type=float, default=1e-4)
    return parser


def main() -> None:
    args = build_arg_parser().parse_args()

    # Lazy imports so the script can be syntax-checked locally without CUDA/Unsloth installed
    from datasets import load_dataset
    from trl import SFTConfig, SFTTrainer
    from unsloth import FastLanguageModel
    from unsloth.chat_templates import train_on_responses_only

    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=args.base_model,
        max_seq_length=args.max_seq_length,
        dtype=None,
        load_in_4bit=True,
    )

    model = FastLanguageModel.get_peft_model(
        model,
        r=args.lora_r,
        target_modules=[
            "q_proj",
            "k_proj",
            "v_proj",
            "o_proj",
            "gate_proj",
            "up_proj",
            "down_proj",
        ],
        lora_alpha=args.lora_r * 2,
        lora_dropout=0.05,
        bias="none",
        use_gradient_checkpointing="unsloth",
        random_state=42,
    )

    def format_chatml(batch: dict[str, Any]) -> dict[str, Any]:
        texts = [
            tokenizer.apply_chat_template(
                msgs, tokenize=False, add_generation_prompt=False
            )
            for msgs in batch["messages"]
        ]
        return {"text": texts}

    raw_train = load_dataset("json", data_files=str(args.dataset), split="train")
    train_dataset = raw_train.map(format_chatml, batched=True)

    eval_dataset = None
    if args.val_dataset is not None and args.val_dataset.is_file():
        raw_val = load_dataset("json", data_files=str(args.val_dataset), split="train")
        eval_dataset = raw_val.map(format_chatml, batched=True)

    sft_config = SFTConfig(
        output_dir=str(args.output_dir),
        per_device_train_batch_size=2,
        gradient_accumulation_steps=4,
        warmup_steps=20,
        num_train_epochs=args.epochs,
        learning_rate=args.lr,
        bf16=True,
        logging_steps=10,
        optim="adamw_8bit",
        weight_decay=0.01,
        lr_scheduler_type="cosine",
        seed=42,
        save_strategy="epoch",
        eval_strategy="epoch" if eval_dataset is not None else "no",
    )

    trainer = SFTTrainer(
        model=model,
        tokenizer=tokenizer,
        train_dataset=train_dataset,
        eval_dataset=eval_dataset,
        dataset_text_field="text",
        max_seq_length=args.max_seq_length,
        packing=False,
        args=sft_config,
    )

    # Mask loss on system & user turns so LoRA learns strictly on assistant completions
    trainer = train_on_responses_only(
        trainer,
        instruction_part="<|im_start|>user\n",
        response_part="<|im_start|>assistant\n",
    )

    trainer.train()

    adapter_dir = args.output_dir / "lora_adapter"
    model.save_pretrained(str(adapter_dir))
    tokenizer.save_pretrained(str(adapter_dir))
    print(f"Saved LoRA adapter to: {adapter_dir}")


if __name__ == "__main__":
    main()
