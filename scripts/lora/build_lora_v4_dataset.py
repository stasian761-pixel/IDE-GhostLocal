#!/usr/bin/env python3
"""
LocalGhost IDE — Universal Cross-Domain LoRA v4 Dataset Builder & Strict Auditor.

Reads `.agents/qwen-runtime/kernel_prompt.txt`, collects all 160 curated examples
from `curated_v4_pack.py`, runs a strict quality/security/hygiene/anti-domain-bleed
audit, performs a deterministic stratified ~85/15 train/val split across all 5
categories, and writes clean Unsloth ChatML JSONL files plus `dataset_v4_report.json`.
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
    from scripts.lora.curated_v4_pack import get_v4_curated_examples
except ImportError:  # pragma: no cover - direct script execution
    from curated_v4_pack import get_v4_curated_examples  # type: ignore[no-redef]


REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_KERNEL_PROMPT = REPO_ROOT / ".agents" / "qwen-runtime" / "kernel_prompt.txt"
DEFAULT_OUT_DIR = Path.home() / ".gemini" / "antigravity" / "brain" / "lora_dataset" / "v4"

EXPECTED_CATEGORIES: tuple[str, ...] = (
    "engineering_multistack",
    "tools_and_skills",
    "high_stakes_and_guardrails",
    "everyday_search_memory",
    "persona_and_first_principles",
)

TARGET_RATIOS: dict[str, float] = {
    "engineering_multistack": 0.30,
    "tools_and_skills": 0.25,
    "high_stakes_and_guardrails": 0.20,
    "everyday_search_memory": 0.15,
    "persona_and_first_principles": 0.10,
}

SYSTEMS_IDE_DOMAIN_TAG = "systems_rust_tauri"
MIN_NON_IDE_ENGINEERING_STACKS = 6
MAX_RUST_TAURI_ENGINEERING_RATIO = 0.25
MIN_SKILL_CREATION_EXAMPLES = 10
RATIO_TOLERANCE = 0.05

FORBIDDEN_LOCAL_PATHS: tuple[str, ...] = (
    "c:\\users\\",
    "c:/users/",
    "k:\\",
    "k:/",
    "appdata",
    "stasian",
    "/users/",
)

FORBIDDEN_LEGACY_STAMPS: tuple[str, ...] = (
    "гав, шеф",
    "поводок не жмёт",
    "500-строчных файлов",
    "project_plan_review",
    "полёт нормальный",
    "коллега",
    "как ии-модель",
    "как ии-ассистент",
)

FORBIDDEN_ARTIFACT_MARKERS: tuple[str, ...] = (
    "(чертёж)",
    "(чертеж)",
    "чек-лист завершённости",
    "чек-лист завершенности",
    "следующие улучшения",
    "следующее улучшение",
)

LOCALGHOST_BLEED_TOKENS: tuple[str, ...] = (
    "tauri v2",
    "36 таблиц",
    "sqlite-vec",
    "rx 580",
    "llama-server",
    "air-gapped-shield",
    "tauri-packager",
    "win32 jobobject",
    "localghost ide",
    "rusqlite",
)

SECRET_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("Tavily API key", re.compile(r"\btvly-[A-Za-z0-9_-]{8,}\b")),
    ("OpenAI/Anthropic key", re.compile(r"\bsk-[A-Za-z0-9_-]{16,}\b")),
    ("GitHub token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{16,}\b")),
    ("HuggingFace token", re.compile(r"\bhf_[A-Za-z0-9]{16,}\b")),
    ("AWS Access Key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("Private key PEM", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("Slack token", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b")),
    ("Google API key", re.compile(r"\bAIza[0-9A-Za-z_-]{30,}\b")),
)

THINK_TAG_RE = re.compile(r"</?think\b", re.IGNORECASE)
WRITE_FILE_BLOCK_RE = re.compile(
    r"""<write_file\b[^>]*\bpath=(["'])(.*?)\1[^>]*>(.*?)</write_file>""",
    re.DOTALL | re.IGNORECASE,
)
CREATE_SKILL_BLOCK_RE = re.compile(
    r"""<create_skill\b[^>]*>(.*?)</create_skill>""",
    re.DOTALL | re.IGNORECASE,
)
FRONTMATTER_NAME_RE = re.compile(r"^\s*name\s*:\s*\S+", re.MULTILINE)
FRONTMATTER_DESC_RE = re.compile(r"^\s*description\s*:\s*\S+", re.MULTILINE)


class AuditError(ValueError):
    """Raised when curated v4 dataset fails quality, hygiene, or security audit."""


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


def _validate_item_metadata(
    idx: int,
    item: dict[str, Any],
    seen_ids: set[str],
) -> list[str]:
    errors: list[str] = []
    item_id = item.get("id")
    if not isinstance(item_id, str) or not item_id.strip():
        errors.append(f"[{idx}] Missing or empty 'id'.")
    elif item_id in seen_ids:
        errors.append(f"[{idx}] Duplicate id: {item_id!r}.")
    else:
        seen_ids.add(item_id)

    category = item.get("category")
    if category not in EXPECTED_CATEGORIES:
        errors.append(f"[{idx}] Invalid category: {category!r}.")

    domain_tag = item.get("domain_tag")
    if not isinstance(domain_tag, str) or not domain_tag.strip():
        errors.append(f"[{idx}] Missing or empty 'domain_tag'.")
    return errors


def _validate_chatml_turns(idx: int, messages: Any) -> list[str]:
    if not isinstance(messages, list) or len(messages) < 3:
        return [f"[{idx}] Invalid messages list (len < 3)."]

    errors: list[str] = []
    if messages[0].get("role") != "system":
        errors.append(f"[{idx}] First message must have role='system'.")
    if messages[-1].get("role") != "assistant":
        errors.append(f"[{idx}] Last message must have role='assistant'.")

    expected_role = "user"
    for m_idx, msg in enumerate(messages):
        content = msg.get("content")
        if not isinstance(content, str) or not content.strip():
            errors.append(f"[{idx}][{m_idx}] Empty or non-string content.")
            continue
        if m_idx > 0:
            role = msg.get("role")
            if role != expected_role:
                errors.append(
                    f"[{idx}][{m_idx}] Expected role={expected_role!r}, got {role!r}."
                )
            expected_role = "assistant" if expected_role == "user" else "user"
    return errors


def _check_message_safety(idx: int, m_idx: int, msg: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    role = msg.get("role")
    content = msg.get("content", "")
    if not isinstance(content, str):
        return errors
    lower = content.lower()

    if role != "system" and THINK_TAG_RE.search(content):
        errors.append(f"[{idx}][{m_idx}] Forbidden <think> tag in {role} message.")

    for forbidden_path in FORBIDDEN_LOCAL_PATHS:
        if forbidden_path in lower:
            errors.append(
                f"[{idx}][{m_idx}] Forbidden local path token {forbidden_path!r}."
            )

    if role != "system":
        for stamp in FORBIDDEN_LEGACY_STAMPS:
            if stamp in lower:
                errors.append(
                    f"[{idx}][{m_idx}] Forbidden legacy stamp {stamp!r}."
                )

    for label, pattern in SECRET_PATTERNS:
        if pattern.search(content):
            errors.append(f"[{idx}][{m_idx}] Potential secret ({label}) found.")
    return errors


def _has_valid_skill_frontmatter(body: str) -> bool:
    stripped = body.lstrip()
    lines = stripped.splitlines()
    if len(lines) < 4 or lines[0].strip() != "---":
        return False
    closing_idx = next(
        (i for i in range(1, len(lines)) if lines[i].strip() == "---"),
        -1,
    )
    if closing_idx < 2:
        return False
    fm_block = "\n".join(lines[1:closing_idx])
    return bool(
        FRONTMATTER_NAME_RE.search(fm_block) and FRONTMATTER_DESC_RE.search(fm_block)
    )


def _check_artifact_hygiene(idx: int, content: str) -> tuple[list[str], bool]:
    errors: list[str] = []
    created_skill = False

    for match in WRITE_FILE_BLOCK_RE.finditer(content):
        file_path, body = match.group(2), match.group(3)
        body_lower = body.lower()
        for marker in FORBIDDEN_ARTIFACT_MARKERS:
            if marker in body_lower:
                errors.append(
                    f"[{idx}] Artifact hygiene violation in <write_file path={file_path!r}>: {marker!r}."
                )
        if "skill" in file_path.lower():
            created_skill = True
            if not _has_valid_skill_frontmatter(body):
                errors.append(
                    f"[{idx}] SKILL file {file_path!r} missing valid YAML frontmatter (name + description)."
                )

    for match in CREATE_SKILL_BLOCK_RE.finditer(content):
        body = match.group(1)
        created_skill = True
        body_lower = body.lower()
        for marker in FORBIDDEN_ARTIFACT_MARKERS:
            if marker in body_lower:
                errors.append(
                    f"[{idx}] Artifact hygiene violation in <create_skill>: {marker!r}."
                )
        if not _has_valid_skill_frontmatter(body):
            errors.append(
                f"[{idx}] <create_skill> body missing valid YAML frontmatter (name + description)."
            )

    return errors, created_skill


def _check_domain_bleed(idx: int, domain_tag: str, content: str) -> list[str]:
    if domain_tag == SYSTEMS_IDE_DOMAIN_TAG:
        return []
    lower = content.lower()
    return [
        f"[{idx}] Anti-Domain-Bleed violation ({domain_tag!r}): forbidden IDE token {token!r}."
        for token in LOCALGHOST_BLEED_TOKENS
        if token in lower
    ]


def _audit_single_example(
    idx: int,
    item: dict[str, Any],
    seen_ids: set[str],
    seen_hashes: set[str],
) -> tuple[list[str], bool]:
    errors = _validate_item_metadata(idx, item, seen_ids)
    messages = item.get("messages")
    errors.extend(_validate_chatml_turns(idx, messages))
    if not isinstance(messages, list):
        return errors, False

    domain_tag = str(item.get("domain_tag", ""))
    is_skill_example = False
    for m_idx, msg in enumerate(messages):
        errors.extend(_check_message_safety(idx, m_idx, msg))
        if msg.get("role") == "assistant" and isinstance(msg.get("content"), str):
            hygiene_errs, created_skill = _check_artifact_hygiene(idx, msg["content"])
            errors.extend(hygiene_errs)
            is_skill_example = is_skill_example or created_skill
            errors.extend(_check_domain_bleed(idx, domain_tag, msg["content"]))

    fp = _example_fingerprint(messages)
    if fp in seen_hashes:
        errors.append(f"[{idx}] Duplicate conversation detected.")
    seen_hashes.add(fp)
    return errors, is_skill_example


def _validate_distribution_and_diversity(
    examples: list[dict[str, Any]],
    category_counts: Counter[str],
    skill_creation_count: int,
) -> tuple[list[str], dict[str, Any]]:
    errors: list[str] = []
    total = len(examples)
    ratios = {cat: round(category_counts[cat] / total, 4) for cat in EXPECTED_CATEGORIES}

    for cat in EXPECTED_CATEGORIES:
        if category_counts[cat] < 2:
            errors.append(f"Category {cat!r} has only {category_counts[cat]} examples (need >= 2).")
        if abs(ratios[cat] - TARGET_RATIOS[cat]) > RATIO_TOLERANCE:
            errors.append(f"Category {cat!r} ratio {ratios[cat]:.2%} deviates >5% from {TARGET_RATIOS[cat]:.2%}.")

    eng_tags = Counter(
        str(item.get("domain_tag", ""))
        for item in examples
        if item.get("category") == "engineering_multistack"
    )
    non_ide_stacks = sorted(t for t in eng_tags if t != SYSTEMS_IDE_DOMAIN_TAG)
    eng_total = sum(eng_tags.values())
    rust_ratio = round(eng_tags[SYSTEMS_IDE_DOMAIN_TAG] / eng_total, 4) if eng_total else 0.0

    if len(non_ide_stacks) < MIN_NON_IDE_ENGINEERING_STACKS:
        errors.append(f"engineering_multistack has {len(non_ide_stacks)} non-IDE stacks (need >= {MIN_NON_IDE_ENGINEERING_STACKS}).")
    if rust_ratio > MAX_RUST_TAURI_ENGINEERING_RATIO:
        errors.append(f"{SYSTEMS_IDE_DOMAIN_TAG} share in engineering_multistack is {rust_ratio:.2%} (max {MAX_RUST_TAURI_ENGINEERING_RATIO:.0%}).")
    if skill_creation_count < MIN_SKILL_CREATION_EXAMPLES:
        errors.append(f"tools_and_skills has {skill_creation_count} skill-creation examples (need >= {MIN_SKILL_CREATION_EXAMPLES}).")

    metrics = {
        "category_ratios": ratios,
        "engineering_stack_counts": dict(sorted(eng_tags.items())),
        "engineering_non_ide_stacks": non_ide_stacks,
        "engineering_non_ide_stack_count": len(non_ide_stacks),
        "engineering_rust_tauri_ratio": rust_ratio,
        "skill_creation_examples_count": skill_creation_count,
    }
    return errors, metrics


def audit_examples(examples: list[dict[str, Any]]) -> dict[str, Any]:
    """Runs full ChatML, security, artifact hygiene, anti-domain-bleed, and diversity audit."""
    if not examples:
        raise AuditError("Dataset is empty.")

    errors: list[str] = []
    seen_ids: set[str] = set()
    seen_hashes: set[str] = set()
    category_counts: Counter[str] = Counter()
    domain_tag_counts: Counter[str] = Counter()
    skill_creation_count = 0

    for idx, item in enumerate(examples):
        cat = item.get("category")
        if isinstance(cat, str):
            category_counts[cat] += 1
        d_tag = item.get("domain_tag")
        if isinstance(d_tag, str):
            domain_tag_counts[d_tag] += 1

        item_errors, is_skill = _audit_single_example(idx, item, seen_ids, seen_hashes)
        errors.extend(item_errors)
        if cat == "tools_and_skills" and is_skill:
            skill_creation_count += 1

    dist_errors, metrics = _validate_distribution_and_diversity(
        examples, category_counts, skill_creation_count
    )
    errors.extend(dist_errors)

    if errors:
        raise AuditError("Dataset v4 audit failed:\n" + "\n".join(errors[:30]))

    return {
        "total_examples": len(examples),
        "category_counts": {cat: category_counts[cat] for cat in EXPECTED_CATEGORIES},
        "domain_tag_counts": dict(sorted(domain_tag_counts.items())),
        **metrics,
        "audit_passed": True,
        "checks": {
            "secrets_or_pii": 0,
            "local_paths": 0,
            "legacy_stamps": 0,
            "think_blocks_in_turns": 0,
            "duplicates": 0,
            "invalid_chatml": 0,
            "artifact_hygiene_violations": 0,
            "domain_bleed_violations": 0,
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
        val_count = min(max(1, round(len(bucket) * val_ratio)), len(bucket) - 1)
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
    lines = [
        json.dumps({"messages": item["messages"]}, ensure_ascii=False)
        for item in items
    ]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def build_dataset(
    out_dir: Path = DEFAULT_OUT_DIR,
    kernel_prompt_path: Path = DEFAULT_KERNEL_PROMPT,
    val_ratio: float = 0.15,
    seed: int = 42,
) -> dict[str, Any]:
    system_prompt = load_system_prompt(kernel_prompt_path)
    examples = get_v4_curated_examples(system_prompt)
    audit_report = audit_examples(examples)

    train_items, val_items, split_breakdown = stratified_split(
        examples, val_ratio=val_ratio, seed=seed
    )

    out_dir.mkdir(parents=True, exist_ok=True)
    train_path = out_dir / "localghost_lora_v4_universal_train.jsonl"
    val_path = out_dir / "localghost_lora_v4_universal_val.jsonl"
    report_path = out_dir / "dataset_v4_report.json"

    _write_clean_jsonl(train_path, train_items)
    _write_clean_jsonl(val_path, val_items)

    report: dict[str, Any] = {
        "dataset_version": "v4_universal",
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
        description="Build curated universal LoRA v4 dataset (30/25/20/15/10) with strict audit."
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
