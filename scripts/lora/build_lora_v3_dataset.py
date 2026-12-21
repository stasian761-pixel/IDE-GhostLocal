#!/usr/bin/env python3
"""
LocalGhost IDE — Curated LoRA v3 Dataset Builder & Quality Auditor.

Reads `.agents/qwen-runtime/kernel_prompt.txt`, collects all curated examples
from `curated_v3_pack.py`, runs a strict quality/security audit, performs a
deterministic stratified ~85/15 train/val split across all 4 categories, and
writes clean Unsloth ChatML JSONL files plus `dataset_v3_report.json`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

try:
    from scripts.lora.curated_v3_pack import get_v3_curated_examples
except ImportError:  # pragma: no cover - direct script execution
    from curated_v3_pack import get_v3_curated_examples  # type: ignore[no-redef]


REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_KERNEL_PROMPT = REPO_ROOT / ".agents" / "qwen-runtime" / "kernel_prompt.txt"
DEFAULT_OUT_DIR = Path(r"C:\Users\Home\.gemini\antigravity\brain\lora_dataset\v3")

EXPECTED_CATEGORIES = ("engineering", "tools", "persona", "anti_fantasy")
TARGET_RATIOS: dict[str, float] = {
    "engineering": 0.40,
    "tools": 0.30,
    "persona": 0.20,
    "anti_fantasy": 0.10,
}

FORBIDDEN_SUBSTRINGS: tuple[str, ...] = (
    "C:\\Users\\Home",
    "C:/Users/Home",
    "k:\\New project IDE",
    "K:\\New project IDE",
    "k:/New project IDE",
    "K:/New project IDE",
    "Гав, шеф",
    "Поводок не жмёт",
    "500-строчных файлов",
    "PROJECT_PLAN_REVIEW",
    "Полёт нормальный",
    "Коллега",
)

SECRET_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("OpenAI/Anthropic key", re.compile(r"\bsk-[A-Za-z0-9_-]{20,}\b")),
    ("GitHub token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b")),
    ("HuggingFace token", re.compile(r"\bhf_[A-Za-z0-9]{20,}\b")),
    ("AWS Access Key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("Private key PEM", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
)

THINK_TAG_RE = re.compile(r"</?think\b", re.IGNORECASE)


class AuditError(ValueError):
    """Raised when curated dataset fails quality or security audit."""


def load_system_prompt(path: Path = DEFAULT_KERNEL_PROMPT) -> str:
    if not path.is_file():
        raise FileNotFoundError(f"Kernel prompt not found: {path}")
    text = path.read_text(encoding="utf-8").strip()
    if not text:
        raise ValueError(f"Kernel prompt is empty: {path}")
    return text


def _example_fingerprint(messages: list[dict[str, str]]) -> str:
    non_system = [m for m in messages if m.get("role") != "system"]
    payload = json.dumps(non_system, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def audit_examples(examples: list[dict[str, Any]]) -> dict[str, Any]:
    """Validates ChatML structure, zero leaks/secrets, zero <think>, zero stamps, uniqueness."""
    if not examples:
        raise AuditError("Dataset is empty.")

    errors: list[str] = []
    seen_hashes: set[str] = set()
    category_counts: Counter[str] = Counter()

    for idx, item in enumerate(examples):
        cat = item.get("category")
        if cat not in EXPECTED_CATEGORIES:
            errors.append(f"[{idx}] Invalid category: {cat!r}")
            continue
        category_counts[cat] += 1

        messages = item.get("messages")
        if not isinstance(messages, list) or len(messages) < 3:
            errors.append(f"[{idx}] Invalid messages list (len < 3).")
            continue

        if messages[0].get("role") != "system":
            errors.append(f"[{idx}] First message must have role='system'.")

        if messages[-1].get("role") != "assistant":
            errors.append(f"[{idx}] Last message must have role='assistant'.")

        expected_role = "user"
        for m_idx, msg in enumerate(messages):
            role = msg.get("role")
            content = msg.get("content")
            if not isinstance(content, str) or not content.strip():
                errors.append(f"[{idx}][{m_idx}] Empty or non-string content.")
                continue

            if m_idx > 0:
                if role != expected_role:
                    errors.append(
                        f"[{idx}][{m_idx}] Expected role={expected_role!r}, got {role!r}."
                    )
                expected_role = "assistant" if expected_role == "user" else "user"

            # Check <think> tags in user/assistant turns
            if role != "system" and THINK_TAG_RE.search(content):
                errors.append(f"[{idx}][{m_idx}] Forbidden <think> tag in {role} message.")

            # Check forbidden substrings (paths & legacy stamps)
            for forbidden in FORBIDDEN_SUBSTRINGS:
                if forbidden.lower() in content.lower():
                    errors.append(
                        f"[{idx}][{m_idx}] Forbidden substring {forbidden!r} found."
                    )

            # Check secret patterns
            for label, pattern in SECRET_PATTERNS:
                if pattern.search(content):
                    errors.append(f"[{idx}][{m_idx}] Potential secret ({label}) found.")

        fp = _example_fingerprint(messages)
        if fp in seen_hashes:
            errors.append(f"[{idx}] Duplicate conversation detected.")
        seen_hashes.add(fp)

    for cat in EXPECTED_CATEGORIES:
        if category_counts[cat] < 2:
            errors.append(
                f"Category {cat!r} has only {category_counts[cat]} examples (need >= 2 for stratified split)."
            )

    if errors:
        raise AuditError("Dataset audit failed:\n" + "\n".join(errors[:25]))

    total = len(examples)
    ratios = {cat: round(category_counts[cat] / total, 4) for cat in EXPECTED_CATEGORIES}
    return {
        "total_examples": total,
        "category_counts": {cat: category_counts[cat] for cat in EXPECTED_CATEGORIES},
        "category_ratios": ratios,
        "audit_passed": True,
        "checks": {
            "secrets_or_pii": 0,
            "local_paths": 0,
            "legacy_stamps": 0,
            "think_blocks_in_turns": 0,
            "duplicates": 0,
            "invalid_chatml": 0,
        },
    }


def stratified_split(
    examples: list[dict[str, Any]],
    val_ratio: float = 0.15,
    seed: int = 42,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, dict[str, int]]]:
    """Deterministic stratified split guaranteeing every category appears in both train and val."""
    if not (0.05 <= val_ratio <= 0.4):
        raise ValueError(f"val_ratio must be in [0.05, 0.4], got {val_ratio}")

    rng = random.Random(seed)
    by_cat: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in examples:
        by_cat[item["category"]].append(item)

    train_items: list[dict[str, Any]] = []
    val_items: list[dict[str, Any]] = []
    split_breakdown: dict[str, dict[str, int]] = {}

    for cat in EXPECTED_CATEGORIES:
        bucket = list(by_cat[cat])
        rng.shuffle(bucket)
        val_count = max(1, round(len(bucket) * val_ratio))
        if val_count >= len(bucket):
            val_count = len(bucket) - 1
        val_part = bucket[:val_count]
        train_part = bucket[val_count:]
        val_items.extend(val_part)
        train_items.extend(train_part)
        split_breakdown[cat] = {
            "total": len(bucket),
            "train": len(train_part),
            "val": len(val_part),
        }

    rng.shuffle(train_items)
    rng.shuffle(val_items)
    return train_items, val_items, split_breakdown


def _write_clean_jsonl(path: Path, items: list[dict[str, Any]]) -> None:
    lines: list[str] = []
    for item in items:
        clean_record = {"messages": item["messages"]}
        lines.append(json.dumps(clean_record, ensure_ascii=False))
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def build_dataset(
    out_dir: Path = DEFAULT_OUT_DIR,
    kernel_prompt_path: Path = DEFAULT_KERNEL_PROMPT,
    val_ratio: float = 0.15,
    seed: int = 42,
) -> dict[str, Any]:
    system_prompt = load_system_prompt(kernel_prompt_path)
    examples = get_v3_curated_examples(system_prompt)
    audit_report = audit_examples(examples)

    train_items, val_items, split_breakdown = stratified_split(
        examples, val_ratio=val_ratio, seed=seed
    )

    out_dir.mkdir(parents=True, exist_ok=True)
    train_path = out_dir / "localghost_lora_v3_train.jsonl"
    val_path = out_dir / "localghost_lora_v3_val.jsonl"
    report_path = out_dir / "dataset_v3_report.json"

    _write_clean_jsonl(train_path, train_items)
    _write_clean_jsonl(val_path, val_items)

    report: dict[str, Any] = {
        "dataset_version": "v3",
        "seed": seed,
        "val_ratio_requested": val_ratio,
        "train_count": len(train_items),
        "val_count": len(val_items),
        "train_ratio_actual": round(len(train_items) / len(examples), 4),
        "val_ratio_actual": round(len(val_items) / len(examples), 4),
        "target_ratios": TARGET_RATIOS,
        "split_breakdown": split_breakdown,
        "files": {
            "train": train_path.name,
            "val": val_path.name,
            "report": report_path.name,
        },
        **audit_report,
    }
    report_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return report


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Build curated LoRA v3 dataset (40/30/20/10) with strict audit."
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=DEFAULT_OUT_DIR,
        help=f"Output directory (default: {DEFAULT_OUT_DIR})",
    )
    parser.add_argument(
        "--kernel-prompt",
        type=Path,
        default=DEFAULT_KERNEL_PROMPT,
        help=f"Path to kernel_prompt.txt (default: {DEFAULT_KERNEL_PROMPT})",
    )
    parser.add_argument("--val-ratio", type=float, default=0.15)
    parser.add_argument("--seed", type=int, default=42)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    report = build_dataset(
        out_dir=args.out_dir,
        kernel_prompt_path=args.kernel_prompt,
        val_ratio=args.val_ratio,
        seed=args.seed,
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
