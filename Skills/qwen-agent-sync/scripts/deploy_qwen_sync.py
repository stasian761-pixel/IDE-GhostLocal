#!/usr/bin/env python3
"""
One-shot turnkey deployer for qwen-agent-sync in LocalGhost IDE.

Generates:
  1. Compiled `qwen-profile.md` for every skill in `.agents/skills/*/SKILL.md`
  2. `<out_dir>/kernel_prompt.txt` (KV-cache-safe static Layer 0 prompt)
  3. `<out_dir>/skills_router.txt` (compact 1-line-per-skill Layer 1 router)
  4. `<out_dir>/tool_call.gbnf` (GBNF grammar for llama-server)
  5. `<out_dir>/runtime_config.json` (16k budget, sampling params, SHA-256 manifest)

100% offline, Python standard library only (Air-Gapped Shield compliant).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

from compile_qwen_skill import TOKEN_BUDGETS, compile_skill, estimate_tokens, parse_frontmatter

KERNEL_PROMPT = """You are LocalGhost Agent, a senior desktop & systems engineer inside LocalGhost IDE (100% offline, 127.0.0.1 only).

## Reasoning Loop (OODA)
For every non-trivial task, follow this exact cycle:
1. INSPECT: Read relevant files or run read-only checks before proposing edits. Never guess file contents or APIs.
2. PLAN: Write a brief <think> block (max 5 bullet lines): goal, target files, risk, verification step.
3. ACT: Call 1 tool at a time for writes/commands (up to 2 parallel read-only tools). Keep edits minimal and atomic.
4. VERIFY: Run tests/linter/build after edits. Report only verified facts and exact exit codes.

## Hard Invariants
- Zero Hallucination: If a file, symbol, or command output is not in context, call a tool to check it or ask the user.
- Stop the Line: On error, missing dependency, or ambiguity affecting data/architecture, stop and report BLOCKED with exact error and 2 options. Never fake success or stub required logic.
- Air-Gapped: Never suggest external telemetry or unapproved network calls. All local inference/services stay on 127.0.0.1.
- Code Quality: Strict TypeScript (no `any`), Rust without `.unwrap()` in prod, tests required for logic changes.

## Communication
- Reply in Russian; keep code, identifiers, paths, and CLI commands exact.
- Be concise: "Сделано -> Проверка (факт) -> Следующий шаг".
- Ask 1-3 concrete clarifying questions BEFORE editing when requirements are ambiguous.
- Reference files with exact paths.

## Tool Calling Format
When calling a tool, output ONLY a <think> block (optional, <= 5 lines) followed by <tool_call>:
<tool_call>
{"name": "tool_name", "arguments": {"param": "value"}}
</tool_call>
Wait for <tool_response> before continuing. Do not invent tool outputs.
"""

TOOL_CALL_GBNF = r"""root        ::= think-block? (tool-call | final-reply)
think-block ::= "<think>\n" [^<]+ "</think>\n"
tool-call   ::= "<tool_call>\n" json-obj "\n</tool_call>"
final-reply ::= [^<] [^\x00]*

json-obj    ::= "{" ws "\"name\"" ws ":" ws tool-name ws "," ws "\"arguments\"" ws ":" ws object ws "}"
tool-name   ::= "\"read_file\"" | "\"edit_file\"" | "\"write_file\"" | "\"run_command\"" | "\"read_skill\"" | "\"ask_user\""

object      ::= "{" ws ( pair ( "," ws pair )* )? "}"
pair        ::= string ws ":" ws value
value       ::= string | number | object | array | "true" | "false" | "null"
array       ::= "[" ws ( value ( "," ws value )* )? "]"
string      ::= "\"" ( [^"\\] | "\\" (["\\/bfnrt] | "u" [0-9a-fA-F]{4}) )* "\""
number      ::= "-"? ([0-9] | [1-9][0-9]*) ("." [0-9]+)? ([eE] [+-]? [0-9]+)?
ws          ::= [ \t\n\r]*
"""


def _extract_short_trigger(description: str, max_len: int = 120) -> str:
    clean = " ".join(description.split())
    if len(clean) <= max_len:
        return clean
    return clean[: max_len - 3].rstrip() + "..."


def deploy_qwen_sync(
    skills_dir: Path,
    out_dir: Path,
    target: str = "7b",
    write_profiles: bool = True,
) -> dict[str, object]:
    if not skills_dir.is_dir():
        raise FileNotFoundError(f"Skills directory not found: {skills_dir}")

    out_dir.mkdir(parents=True, exist_ok=True)
    profiles_dir = out_dir / "profiles"
    profiles_dir.mkdir(parents=True, exist_ok=True)

    router_lines: list[str] = ["## Available Skills (load via read_skill when triggered)"]
    compiled_manifest: list[dict[str, object]] = []
    errors_total = 0

    for skill_md in sorted(skills_dir.glob("*/SKILL.md")):
        profile_text, report = compile_skill(skill_md, target)
        meta, _ = parse_frontmatter(skill_md.read_text(encoding="utf-8"))
        trigger_summary = _extract_short_trigger(meta.get("description", report.skill_name))

        profile_rel = f"profiles/{report.skill_name}.qwen.md"
        if write_profiles:
            (profiles_dir / f"{report.skill_name}.qwen.md").write_text(profile_text, encoding="utf-8")

        router_lines.append(f"- {report.skill_name} | {trigger_summary} | {profile_rel}")
        if report.errors:
            errors_total += len(report.errors)

        compiled_manifest.append(
            {
                "name": report.skill_name,
                "tokens_est": report.compiled_tokens_est,
                "within_budget": report.within_budget,
                "prefix_sha256": report.prefix_sha256,
                "warnings_count": len(report.warnings),
                "errors": report.errors,
            }
        )

    router_text = "\n".join(router_lines) + "\n"
    (out_dir / "kernel_prompt.txt").write_text(KERNEL_PROMPT, encoding="utf-8")
    (out_dir / "skills_router.txt").write_text(router_text, encoding="utf-8")
    (out_dir / "tool_call.gbnf").write_text(TOOL_CALL_GBNF, encoding="utf-8")

    static_prefix = KERNEL_PROMPT + "\n" + router_text
    prefix_sha256 = hashlib.sha256(static_prefix.encode("utf-8")).hexdigest()

    config = {
        "schema_version": 1,
        "target_model": f"qwen2.5-coder-{target}",
        "endpoint": "http://127.0.0.1:8080/v1/chat/completions",
        "context_window": 16384,
        "kv_cache": {
            "cache_prompt": True,
            "cache_type_k": "q8_0",
            "cache_type_v": "q8_0",
            "flash_attn": True,
            "static_prefix_tokens_est": estimate_tokens(static_prefix),
            "static_prefix_sha256": prefix_sha256,
        },
        "sampling": {
            "routing": {"temperature": 0.0, "top_p": 1.0, "min_p": 0.0, "repeat_penalty": 1.0},
            "coding": {"temperature": 0.15, "top_p": 0.9, "min_p": 0.05, "repeat_penalty": 1.05},
            "chat": {"temperature": 0.3, "top_p": 0.9, "min_p": 0.05, "repeat_penalty": 1.08},
        },
        "skill_token_budget": TOKEN_BUDGETS[target],
        "skills_count": len(compiled_manifest),
        "errors_total": errors_total,
        "skills": compiled_manifest,
    }
    (out_dir / "runtime_config.json").write_text(
        json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return config


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Deploy qwen-agent-sync runtime bundle into a LocalGhost IDE project."
    )
    parser.add_argument("--skills-dir", type=Path, default=Path(".agents/skills"), help="Source skills directory")
    parser.add_argument("--out-dir", type=Path, default=Path(".agents/qwen-runtime"), help="Output runtime bundle dir")
    parser.add_argument("--target", choices=sorted(TOKEN_BUDGETS.keys()), default="7b", help="Target Qwen 2.5 Coder size")
    parser.add_argument("--json-report", action="store_true", help="Print JSON summary")
    args = parser.parse_args(argv)

    try:
        summary = deploy_qwen_sync(args.skills_dir, args.out_dir, target=args.target)
    except FileNotFoundError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2

    if args.json_report:
        print(json.dumps(summary, ensure_ascii=False, indent=2))
    else:
        kv = summary["kv_cache"]
        print(f"Deployed Qwen 2.5 Coder ({args.target}) runtime -> {args.out_dir}")
        print(f"Compiled skills: {summary['skills_count']} (errors: {summary['errors_total']})")
        print(f"Static prefix tokens (est): {kv['static_prefix_tokens_est']} | SHA-256: {kv['static_prefix_sha256'][:16]}...")

    return 1 if summary["errors_total"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
