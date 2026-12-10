#!/usr/bin/env python3
"""
LocalGhost IDE — Antigravity Transcript -> Unsloth ChatML JSONL Dataset Exporter.

Reads local Antigravity `transcript.jsonl` logs, extracts clean multi-turn
(user -> assistant) dialogues, redacts secrets/PII/local user paths, and writes
a ready-to-train ChatML JSONL file OUTSIDE the Git repository by default.

Usage:
    python scripts/lora/export_antigravity_dataset.py
    python scripts/lora/export_antigravity_dataset.py --min-assistant-chars 80 --max-turns 8
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
from pathlib import Path
from typing import Any

DEFAULT_SYSTEM_PROMPT = (
    "Ты — зрелый Senior-инженер и агентный AI-партнёр в LocalGhost IDE. "
    "Отвечай на живом, структурированном русском языке: спокойно, глубоко, по делу, "
    "без воды и заглушек. При работе с файлами используй XML-теги "
    "(<write_file>, <edit_file>, <move_file>, <delete_file>, <create_skill>)."
)

# Secret & PII redaction patterns (strict Air-Gapped / Privacy shield)
REDACTION_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----"), "[REDACTED_PRIVATE_KEY]"),
    (re.compile(r"\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,})\b"), "[REDACTED_TOKEN]"),
    (re.compile(r"(?i)(authorization\s*:\s*bearer\s+)[^\s\"']+"), r"\1[REDACTED_TOKEN]"),
    (re.compile(r"(?i)((?:password|passwd|secret|api_key|apikey|token)\s*[:=]\s*[\"']?)[^\s\"',;]{6,}"), r"\1[REDACTED_SECRET]"),
    (re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b"), lambda m: m.group(0) if m.group(0).startswith(("127.", "0.", "192.168.")) else "[REDACTED_IP]"),  # type: ignore[arg-type]
    (re.compile(r"(?i)C:[\\/]Users[\\/][^\\/\s\"']+"), r"C:/Users/Dev"),
    (re.compile(r"(?i)file:///C:/Users/[^/\s\"')]+"), "file:///C:/Users/Dev"),
]

USER_REQ_RE = re.compile(r"<USER_REQUEST>\s*([\s\S]*?)\s*</USER_REQUEST>", re.IGNORECASE)
FILE_LINK_RE = re.compile(r"\[([^\]]+)\]\(file:///[^)]+\)")


def sanitize_text(text: str) -> str:
    """Removes secrets, private IPs, local username paths, and cleans file:// URIs."""
    cleaned = FILE_LINK_RE.sub(r"`\1`", text)
    for pattern, repl in REDACTION_PATTERNS:
        cleaned = pattern.sub(repl, cleaned)  # type: ignore[arg-type]
    return cleaned.strip()


def extract_user_text(raw_content: str) -> str:
    """Extracts the clean user prompt from `<USER_REQUEST>...</USER_REQUEST>`."""
    if not raw_content:
        return ""
    m = USER_REQ_RE.search(raw_content)
    text = m.group(1) if m else raw_content
    # Skip system/internal notification injections
    if "<SYSTEM_MESSAGE>" in text or "<CONTEXT_SUMMARY>" in text:
        return ""
    # Remove noisy inline slash-command boilerplate while keeping user intent
    text = re.sub(r"@\[Quote\]\s*", "", text)
    text = sanitize_text(text)
    return text


def extract_assistant_text(step: dict[str, Any]) -> str:
    """Extracts the final visible assistant response from a PLANNER_RESPONSE step."""
    # Antigravity transcripts store visible assistant text in `response` or `content`
    # when the step is a final reply (no pending tool_calls, or alongside final text).
    if step.get("tool_calls"):
        return ""
    raw = step.get("response") or step.get("content") or ""
    if not isinstance(raw, str):
        return ""
    text = sanitize_text(raw)
    # Filter out short interim status updates like "Running tests in the background..."
    if text.startswith(("Running ", "Waiting ", "Fixed ", "I am running ", "Applied ")):
        if len(text) < 220:
            return ""
    return text


def parse_transcript_file(
    transcript_path: Path,
    min_user_chars: int,
    min_assistant_chars: int,
    max_assistant_chars: int,
    max_turns_per_example: int,
) -> list[dict[str, Any]]:
    """Parses one transcript.jsonl into 1 or more clean multi-turn ChatML training samples."""
    turns: list[tuple[str, str]] = []
    current_user: str | None = None
    last_assistant_for_turn: str | None = None

    try:
        with transcript_path.open("r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    step = json.loads(line)
                except json.JSONDecodeError:
                    continue

                step_type = step.get("type", "")
                source = step.get("source", "")

                if step_type == "USER_INPUT" and source == "USER_EXPLICIT":
                    if current_user and last_assistant_for_turn:
                        turns.append((current_user, last_assistant_for_turn))
                    u_text = extract_user_text(str(step.get("content", "")))
                    current_user = u_text if len(u_text) >= min_user_chars else None
                    last_assistant_for_turn = None
                elif step_type == "PLANNER_RESPONSE" and current_user:
                    a_text = extract_assistant_text(step)
                    if len(a_text) >= min_assistant_chars:
                        if len(a_text) > max_assistant_chars:
                            a_text = a_text[:max_assistant_chars].rstrip() + "\n..."
                        last_assistant_for_turn = a_text
    except OSError:
        return []

    if current_user and last_assistant_for_turn:
        turns.append((current_user, last_assistant_for_turn))

    if not turns:
        return []

    # Slice long conversations into bounded multi-turn windows (fits 4096-token QLoRA cleanly)
    samples: list[dict[str, Any]] = []
    for i in range(0, len(turns), max_turns_per_example):
        chunk = turns[i : i + max_turns_per_example]
        messages = [{"role": "system", "content": DEFAULT_SYSTEM_PROMPT}]
        for u, a in chunk:
            messages.append({"role": "user", "content": u})
            messages.append({"role": "assistant", "content": a})
        samples.append({"messages": messages})
    return samples


def main() -> None:
    user_home = Path(os.environ.get("USERPROFILE", str(Path.home())))
    default_input = user_home / ".gemini" / "antigravity" / "brain"
    default_output = user_home / ".gemini" / "antigravity" / "brain" / "lora_dataset" / "antigravity_sft.jsonl"

    parser = argparse.ArgumentParser(description="Export sanitized Antigravity transcripts to ChatML JSONL.")
    parser.add_argument("--input-dir", type=Path, default=default_input, help="Root folder containing brain/<id>/.../transcript.jsonl")
    parser.add_argument("--output", type=Path, default=default_output, help="Output JSONL path (kept outside Git by default)")
    parser.add_argument("--min-user-chars", type=int, default=8, help="Minimum user prompt length")
    parser.add_argument("--min-assistant-chars", type=int, default=100, help="Minimum assistant reply length")
    parser.add_argument("--max-assistant-chars", type=int, default=6000, help="Maximum assistant reply length")
    parser.add_argument("--max-turns", type=int, default=4, help="Max user/assistant turn pairs per training sample")
    args = parser.parse_args()

    if not args.input_dir.is_dir():
        raise SystemExit(f"Input directory not found: {args.input_dir}")

    transcript_files = sorted(args.input_dir.rglob("transcript.jsonl"))
    seen_hashes: set[str] = set()
    all_samples: list[dict[str, Any]] = []
    total_turns = 0

    for tf in transcript_files:
        samples = parse_transcript_file(
            tf,
            min_user_chars=args.min_user_chars,
            min_assistant_chars=args.min_assistant_chars,
            max_assistant_chars=args.max_assistant_chars,
            max_turns_per_example=args.max_turns,
        )
        for sample in samples:
            digest = hashlib.sha256(
                json.dumps(sample["messages"], ensure_ascii=False, sort_keys=True).encode("utf-8")
            ).hexdigest()
            if digest in seen_hashes:
                continue
            seen_hashes.add(digest)
            total_turns += (len(sample["messages"]) - 1) // 2
            all_samples.append(sample)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8") as out_f:
        for sample in all_samples:
            out_f.write(json.dumps(sample, ensure_ascii=False) + "\n")

    size_mb = args.output.stat().st_size / (1024 * 1024)
    print(f"Scanned transcripts : {len(transcript_files)}")
    print(f"Exported samples    : {len(all_samples)}")
    print(f"Total dialogue turns: {total_turns}")
    print(f"Output file         : {args.output} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
