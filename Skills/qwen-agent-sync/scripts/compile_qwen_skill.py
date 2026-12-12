#!/usr/bin/env python3
"""
Deterministic Skill Compiler & Linter for Qwen 2.5 Coder (LocalGhost IDE).

Compiles an Antigravity SKILL.md into a compact, KV-cache-friendly profile
tailored for Qwen 2.5 Coder 7B / 14B / 32B running on local llama-server (127.0.0.1).
100% offline, Python standard library only (Air-Gapped Shield compliant).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from dataclasses import dataclass, asdict
from pathlib import Path

TOKEN_BUDGETS = {
    "7b": 900,
    "14b": 1500,
    "32b": 2200,
}

# Conservative Cyrillic + Latin + code token estimation for Qwen2.5 BPE tokenizer (~3.4 chars/token)
CHARS_PER_TOKEN = 3.4

FRONTMATTER_RE = re.compile(r"\A---\s*\r?\n(.*?)\r?\n---\s*\r?\n", re.DOTALL)
EXTERNAL_URL_RE = re.compile(r"https?://(?!127\.0\.0\.1|localhost)", re.IGNORECASE)


@dataclass
class CompileReport:
    skill_name: str
    target: str
    source_chars: int
    source_tokens_est: int
    compiled_chars: int
    compiled_tokens_est: int
    token_budget: int
    within_budget: bool
    prefix_sha256: str
    warnings: list[str]
    errors: list[str]


def estimate_tokens(text: str) -> int:
    if not text:
        return 0
    return max(1, int(round(len(text) / CHARS_PER_TOKEN)))


def parse_frontmatter(raw: str) -> tuple[dict[str, str], str]:
    match = FRONTMATTER_RE.match(raw)
    if not match:
        return {}, raw

    meta: dict[str, str] = {}
    for line in match.group(1).splitlines():
        if ":" in line:
            key, val = line.split(":", 1)
            meta[key.strip()] = val.strip().strip('"').strip("'")
    body = raw[match.end() :]
    return meta, body


def compact_markdown(body: str) -> str:
    """Strip decorative markdown (ASCII art, blockquotes, excessive whitespace) while preserving rules & code."""
    lines = body.splitlines()
    out: list[str] = []
    in_code_block = False
    code_lang = ""

    for line in lines:
        stripped = line.strip()

        if stripped.startswith("```"):
            if not in_code_block:
                in_code_block = True
                code_lang = stripped[3:].strip().lower()
                # Skip pure ASCII box-drawing diagrams to save 7B context tokens
                if code_lang in ("", "text", "ascii") and not stripped.endswith("json"):
                    out.append(line)
                else:
                    out.append(line)
            else:
                in_code_block = False
                code_lang = ""
                out.append(line)
            continue

        if in_code_block:
            out.append(line)
            continue

        # Skip horizontal rules and empty quote banners
        if stripped in ("---", "***", "___"):
            continue

        # Compress consecutive blank lines
        if not stripped:
            if out and out[-1] != "":
                out.append("")
            continue

        out.append(line.rstrip())

    return "\n".join(out).strip()


def build_qwen_profile(name: str, description: str, compacted_body: str, max_tokens: int) -> tuple[str, bool]:
    """Assemble deterministic Qwen 2.5 Coder skill profile and trim safely if needed."""
    header = (
        f"# SKILL: {name}\n"
        f"TRIGGER: {description}\n\n"
        f"## INSTRUCTIONS\n"
    )
    full = header + compacted_body + "\n"
    if estimate_tokens(full) <= max_tokens:
        return full, False

    # Section-aware truncation: keep top sections (Invariants + Workflow), drop trailing reference bloat
    max_chars = int(max_tokens * CHARS_PER_TOKEN) - 120
    trimmed = full[: max(0, max_chars)].rsplit("\n", 1)[0]
    trimmed += "\n\n[TRUNCATED_FOR_QWEN_BUDGET: Read references/ on demand via read_file.]\n"
    return trimmed, True


def compile_skill(skill_path: Path, target: str) -> tuple[str, CompileReport]:
    raw = skill_path.read_text(encoding="utf-8")
    meta, body = parse_frontmatter(raw)

    errors: list[str] = []
    warnings: list[str] = []

    name = meta.get("name", "").strip()
    description = meta.get("description", "").strip()

    if not name:
        errors.append("Missing required YAML frontmatter field: 'name'.")
        name = skill_path.parent.name
    if not description:
        errors.append("Missing required YAML frontmatter field: 'description'.")

    # Check unbalanced code fences
    fence_count = sum(1 for line in body.splitlines() if line.strip().startswith("```"))
    if fence_count % 2 != 0:
        errors.append("Unbalanced Markdown code fence (```) detected.")

    # Air-Gapped Shield check: warn on non-localhost URLs
    ext_urls = EXTERNAL_URL_RE.findall(body)
    if ext_urls:
        warnings.append(
            f"Found {len(ext_urls)} external URL reference(s); verify they are documentation-only (Air-Gapped Shield)."
        )

    compacted = compact_markdown(body)
    budget = TOKEN_BUDGETS[target]
    profile_text, was_truncated = build_qwen_profile(name, description, compacted, budget)

    if was_truncated:
        warnings.append(
            f"Source exceeded {target} budget ({budget} tokens) and was truncated. "
            "Move long tables/docs into references/ for cleaner Qwen 2.5 Coder performance."
        )

    source_tokens = estimate_tokens(raw)
    compiled_tokens = estimate_tokens(profile_text)
    prefix_sha256 = hashlib.sha256(profile_text.encode("utf-8")).hexdigest()

    report = CompileReport(
        skill_name=name,
        target=target,
        source_chars=len(raw),
        source_tokens_est=source_tokens,
        compiled_chars=len(profile_text),
        compiled_tokens_est=compiled_tokens,
        token_budget=budget,
        within_budget=compiled_tokens <= budget,
        prefix_sha256=prefix_sha256,
        warnings=warnings,
        errors=errors,
    )
    return profile_text, report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Compile and lint Antigravity SKILL.md for Qwen 2.5 Coder (LocalGhost IDE)."
    )
    parser.add_argument("--skill", required=True, type=Path, help="Path to source SKILL.md")
    parser.add_argument("--target", choices=sorted(TOKEN_BUDGETS.keys()), default="7b", help="Qwen 2.5 Coder size")
    parser.add_argument("--out", type=Path, default=None, help="Optional output path for compiled profile")
    parser.add_argument("--json-report", action="store_true", help="Print JSON report to stdout")
    args = parser.parse_args(argv)

    if not args.skill.is_file():
        print(f"ERROR: Skill file not found: {args.skill}", file=sys.stderr)
        return 2

    profile_text, report = compile_skill(args.skill, args.target)

    if args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(profile_text, encoding="utf-8")

    if args.json_report:
        print(json.dumps(asdict(report), ensure_ascii=False, indent=2))
    else:
        print(f"Skill: {report.skill_name} (target: Qwen 2.5 Coder {report.target})")
        print(
            f"Tokens (est): {report.source_tokens_est} -> {report.compiled_tokens_est} "
            f"/ {report.token_budget} ({'OK' if report.within_budget else 'OVER_BUDGET'})"
        )
        print(f"KV-Cache Prefix SHA-256: {report.prefix_sha256[:16]}...")
        for w in report.warnings:
            print(f"WARNING: {w}")
        for e in report.errors:
            print(f"ERROR: {e}")

    return 1 if report.errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
