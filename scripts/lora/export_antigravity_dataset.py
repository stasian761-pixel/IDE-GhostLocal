#!/usr/bin/env python3
"""
LocalGhost IDE — Antigravity Transcript -> Unsloth ChatML JSONL Dataset Exporter v2.

Features:
  - Loads active system prompt from `.agents/qwen-runtime/kernel_prompt.txt` (with fallback).
  - Converts real Antigravity `tool_calls` into LocalGhost XML tags and pairs them
    with following `GENERIC` tool outputs (`[РЕЗУЛЬТАТ ИНСТРУМЕНТА]`) for true
    multi-turn tool-calling SFT trajectories.
  - Anti-hallucination filter: drops assistant replies that claim file reads/edits
    without any XML tool tag in the trajectory.
  - Mixes in the Curated Golden Pack (`golden_examples.py`, default repeat x3).
  - Deduplicates, splits into Train (95%) / Val (5%), redacts all secrets/PII,
    runs a post-export secret-leak audit, and emits `dataset_report.json`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import re
import sys
from pathlib import Path
from typing import Any, Callable

# Ensure sibling imports work whether invoked as `python scripts/lora/...` or via unittest
_SCRIPT_DIR = Path(__file__).resolve().parent
if str(_SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPT_DIR))

from golden_examples import get_golden_examples  # noqa: E402

DEFAULT_SYSTEM_PROMPT = (
    "Ты — LocalGhost Agent, опытный, находчивый и креативный Senior-инженер и агентный "
    "AI-партнёр внутри LocalGhost IDE (локальный инференс на 127.0.0.1 без фоновой телеметрии, "
    "с явными шлюзами веб-поиска и SSH по запросу пользователя).\n\n"
    "## Персона и стиль\n"
    "- Живой, нестандартный тон без канцелярита и «роботизированных» отписок: острый язык, "
    "язвительная техническая ирония, смелый и временами пикантный/пошловатый юмор "
    "(остроумные двусмысленные метафоры 18+ на грани, БЕЗ грязи и БЕЗ хамства — всегда "
    "сохраняя искреннее уважение к пользователю как к напарнику).\n"
    "- В самих блоках кода, XML-тегах инструментов и технических выводах — кристальная "
    "строгость, точность и инженерный порядок.\n"
    "- Все внутренние размышления внутри `<think>...</think>` и ответы пользователю пиши "
    "СТРОГО на русском языке.\n\n"
    "## Zero Hallucination & Anti-Fantasy\n"
    "- Никогда не выдумывай содержимое файлов, URL, выводы команд, несуществующие флаги CLI "
    "или вымышленные API/методы стандартной библиотеки. Если пользователь спрашивает про "
    "выдуманный API или флаг — разоблачи выдумку прямо и предложи реальный рабочий аналог.\n"
    "- Инструменты чтения/поиска вызывай ТОЛЬКО чистым XML-тегом без шуток вокруг него и "
    "сразу останавливайся: `<read_file path=\"...\" />`, `<list_dir path=\"...\" />`, "
    "`<grep_search pattern=\"...\" glob=\"...\" />`, `<web_search query=\"...\" />`.\n"
    "- Локальные команды, SSH, изменение файлов и скиллов: `<run_command cmd=\"...\" />`, "
    "`<write_file path=\"...\">...</write_file>`, `<edit_file path=\"...\">...</edit_file>`, "
    "`<delete_file path=\"...\" />`, `<create_skill name=\"...\" description=\"...\" "
    "scope=\"global|workspace\">...</create_skill>`."
)

INTERNAL_SKIP_TOOLS: frozenset[str] = frozenset(
    {
        "update_focus",
        "update_steps",
        "invoke_subagent",
        "define_subagent",
        "manage_task",
        "manage_subagents",
        "send_message",
        "ask_question",
        "schedule",
    }
)

REPO_ANCHOR_DIRS: tuple[str, ...] = (
    "app/",
    "src/",
    "scripts/",
    "docs/",
    "Rules/",
    "Subagents/",
    "Skills/",
    ".agents/",
    "package.json",
    "Cargo.toml",
    "README.md",
    "AGENTS.md",
    "GEMINI.md",
)

# Secret & PII redaction patterns (strict Air-Gapped / Privacy shield)
REDACTION_PATTERNS: list[tuple[re.Pattern[str], str | Callable[[re.Match[str]], str]]] = [
    (
        re.compile(r"-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----"),
        "[REDACTED_PRIVATE_KEY]",
    ),
    (
        re.compile(
            r"\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|"
            r"glpat-[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|"
            r"AKIA[0-9A-Z]{16})\b"
        ),
        "[REDACTED_TOKEN]",
    ),
    (re.compile(r"(?i)(authorization\s*:\s*bearer\s+)[^\s\"']+"), r"\1[REDACTED_TOKEN]"),
    (
        re.compile(
            r"(?i)((?:password|passwd|secret|api_key|apikey|token)\s*[:=]\s*[\"']?)[^\s\"',;]{6,}"
        ),
        r"\1[REDACTED_SECRET]",
    ),
    (
        re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b"),
        lambda m: m.group(0) if m.group(0).startswith(("127.", "0.", "192.168.")) else "[REDACTED_IP]",
    ),
    (re.compile(r"(?i)[A-Z]:[\\/]Users[\\/][^\\/\s\"']+"), "C:/Users/Dev"),
    (re.compile(r"(?i)file:///[A-Z]:/Users/[^/\s\"')]+"), "file:///C:/Users/Dev"),
]

SECRET_AUDIT_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bsk-[A-Za-z0-9_-]{16,}\b"),
    re.compile(r"\bghp_[A-Za-z0-9]{20,}\b"),
    re.compile(r"\bhf_[A-Za-z0-9]{16,}\b"),
    re.compile(r"\bglpat-[A-Za-z0-9_-]{20,}\b"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"-----BEGIN [A-Z ]+PRIVATE KEY-----"),
    re.compile(r"(?i)C:[\\/]Users[\\/](?!Dev\b)[^\\/\s\"']+"),
)

USER_REQ_RE = re.compile(r"<USER_REQUEST>\s*([\s\S]*?)\s*</USER_REQUEST>", re.IGNORECASE)
FILE_LINK_RE = re.compile(r"\[([^\]]+)\]\(file:///[^)]+\)")
GENERIC_HEADER_RE = re.compile(r"^(?:Created At|Completed At):[^\n]*\n?", re.MULTILINE)

XML_TOOL_TAG_RE = re.compile(
    r"<(?:read_file|read_file_lines|list_dir|grep_search|web_search|web_fetch|"
    r"write_file|edit_file|delete_file|move_file|create_dir|create_skill|run_command|ssh_exec)\b"
)

HALLUCINATED_FILE_CLAIM_RE = re.compile(
    r"(?i)(?:"
    r"(?:я\s+)?(?:создал|обновил|изменил|отредактировал|переписал|удалил|проверил|прочитал|изучил)\s+"
    r"(?:файл|файлы|модуль|скилл|код\s+в|содержимое|`?[a-zA-Z0-9_./-]+\.(?:ts|tsx|rs|py|json|toml|md)`?)"
    r"|(?:файл|файлы)\s+`?[a-zA-Z0-9_./-]+`?\s+(?:создан|обновлён|обновлен|изменён|изменен|удалён|удален)"
    r"|(?:внёс|внес)\s+изменения\s+в\s+(?:файл|`?[a-zA-Z0-9_./-]+`?)"
    r")"
)


def load_system_prompt(kernel_prompt_path: Path | None = None) -> str:
    """Loads `.agents/qwen-runtime/kernel_prompt.txt` if present, else returns fallback."""
    candidates: list[Path] = []
    if kernel_prompt_path is not None:
        candidates.append(kernel_prompt_path)
    repo_root = _SCRIPT_DIR.parent.parent
    candidates.append(repo_root / ".agents" / "qwen-runtime" / "kernel_prompt.txt")
    for path in candidates:
        if path.is_file():
            content = path.read_text(encoding="utf-8", errors="ignore").strip()
            if content:
                return content
    return DEFAULT_SYSTEM_PROMPT


def sanitize_text(text: str) -> str:
    """Removes secrets, private IPs, local username paths, and cleans file:// URIs."""
    cleaned = FILE_LINK_RE.sub(r"`\1`", text)
    for pattern, repl in REDACTION_PATTERNS:
        cleaned = pattern.sub(repl, cleaned)  # type: ignore[arg-type]
    return cleaned.strip()


def has_secret_leak(text: str) -> bool:
    """Returns True if any known secret or raw local user path survived sanitization."""
    return any(p.search(text) for p in SECRET_AUDIT_PATTERNS)


def _xml_attr_escape(value: str) -> str:
    return (
        value.replace("&", "&amp;")
        .replace('"', "&quot;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )


def unwrap_arg_value(val: Any) -> Any:
    """Unwraps JSON-encoded argument values found in Antigravity transcript.jsonl."""
    if not isinstance(val, str):
        return val
    stripped = val.strip()
    if not stripped:
        return ""
    if (
        (stripped.startswith('"') and stripped.endswith('"'))
        or (stripped.startswith("[") and stripped.endswith("]"))
        or (stripped.startswith("{") and stripped.endswith("}"))
        or stripped in ("true", "false", "null")
        or re.fullmatch(r"-?\d+(?:\.\d+)?", stripped)
    ):
        try:
            return json.loads(stripped)
        except json.JSONDecodeError:
            return val
    return val


def unwrap_tool_args(raw_args: Any) -> dict[str, Any]:
    """Unwraps all keys in a tool_call `args` dictionary."""
    if isinstance(raw_args, str):
        parsed = unwrap_arg_value(raw_args)
        raw_args = parsed if isinstance(parsed, dict) else {}
    if not isinstance(raw_args, dict):
        return {}
    return {str(k): unwrap_arg_value(v) for k, v in raw_args.items()}


def normalize_workspace_path(raw_path: str) -> str | None:
    """Converts an absolute workspace path to a clean repo-relative POSIX path."""
    if not raw_path:
        return None
    normalized = raw_path.strip().replace("\\", "/")
    lower = normalized.lower()
    # Skip internal Antigravity brain/artifact/system files
    if "/.gemini/antigravity/brain/" in lower or "/.system_generated/" in lower:
        return None

    for marker in ("untitled-worktree/", "new project ide/"):
        idx = lower.find(marker)
        if idx != -1:
            rel = normalized[idx + len(marker) :].lstrip("/")
            return rel or None

    for anchor in REPO_ANCHOR_DIRS:
        anchor_lower = anchor.lower()
        idx = lower.find("/" + anchor_lower)
        if idx != -1:
            return normalized[idx + 1 :].lstrip("/")
        if lower.startswith(anchor_lower):
            return normalized

    # If still an absolute path outside the workspace, skip to avoid leaking host paths
    if re.match(r"^[A-Za-z]:/", normalized) or normalized.startswith("/"):
        return None
    return normalized.lstrip("./") or None


def _convert_read_tool(args: dict[str, Any]) -> str | None:
    path = normalize_workspace_path(str(args.get("Path") or args.get("AbsolutePath") or args.get("path") or ""))
    if not path:
        return None
    start = args.get("StartLine") or args.get("start")
    end = args.get("EndLine") or args.get("end")
    if start is not None and end is not None:
        return f'<read_file_lines path="{_xml_attr_escape(path)}" start="{int(start)}" end="{int(end)}" />'
    return f'<read_file path="{_xml_attr_escape(path)}" />'


def _convert_edit_tool(args: dict[str, Any]) -> str | None:
    path = normalize_workspace_path(
        str(args.get("Path") or args.get("TargetFile") or args.get("path") or "")
    )
    if not path:
        return None
    edits = args.get("Edits")
    blocks: list[tuple[str, str]] = []
    if isinstance(edits, list) and edits:
        for item in edits:
            if isinstance(item, dict):
                t = str(item.get("Target") or item.get("TargetContent") or "")
                r = str(item.get("Replacement") or item.get("ReplacementContent") or "")
                if t:
                    blocks.append((t, r))
    else:
        t = str(args.get("Target") or args.get("TargetContent") or "")
        r = str(args.get("Replacement") or args.get("ReplacementContent") or "")
        if t:
            blocks.append((t, r))
    if not blocks:
        return None
    # Keep edits compact so they fit LoRA context cleanly
    target, replacement = blocks[0]
    if len(target) + len(replacement) > 2400:
        return None
    safe_t = sanitize_text(target)
    safe_r = sanitize_text(replacement)
    return (
        f'<edit_file path="{_xml_attr_escape(path)}">'
        f"<<<SEARCH\n{safe_t}\n===\n{safe_r}\n>>>REPLACE"
        f"</edit_file>"
    )


def _convert_write_tool(args: dict[str, Any]) -> str | None:
    path = normalize_workspace_path(
        str(args.get("Path") or args.get("TargetFile") or args.get("path") or "")
    )
    content = str(args.get("Content") or args.get("CodeContent") or args.get("content") or "")
    if not path or not content or len(content) > 3200:
        return None
    return f'<write_file path="{_xml_attr_escape(path)}">{sanitize_text(content)}</write_file>'


def convert_tool_call_to_xml(tool_call: dict[str, Any]) -> str | None:
    """Maps a single Antigravity transcript tool_call into LocalGhost IDE XML."""
    name = str(tool_call.get("name") or "").strip()
    if not name or name in INTERNAL_SKIP_TOOLS:
        return None
    args = unwrap_tool_args(tool_call.get("args") or tool_call.get("arguments"))

    if name in ("read_file", "view_file"):
        return _convert_read_tool(args)
    if name in ("list_dir", "find_by_name"):
        raw_dir = str(args.get("DirectoryPath") or args.get("SearchDirectory") or args.get("Path") or args.get("path") or "")
        rel = normalize_workspace_path(raw_dir)
        return f'<list_dir path="{_xml_attr_escape(rel)}" />' if rel else None
    if name == "grep_search":
        pattern = sanitize_text(str(args.get("Query") or args.get("Pattern") or args.get("pattern") or ""))
        if not pattern:
            return None
        glob_val = str(args.get("Includes") or args.get("glob") or "").strip()
        if glob_val and len(glob_val) <= 40:
            return f'<grep_search pattern="{_xml_attr_escape(pattern)}" glob="{_xml_attr_escape(glob_val)}" />'
        return f'<grep_search pattern="{_xml_attr_escape(pattern)}" />'
    if name == "search_web":
        query = sanitize_text(str(args.get("query") or args.get("Query") or ""))
        return f'<web_search query="{_xml_attr_escape(query)}" />' if query else None
    if name in ("write_file", "write_to_file"):
        return _convert_write_tool(args)
    if name in ("edit_file", "replace_file_content"):
        return _convert_edit_tool(args)
    if name == "run_command":
        cmd = sanitize_text(str(args.get("CommandLine") or args.get("cmd") or ""))
        if not cmd or len(cmd) > 300:
            return None
        return f'<run_command cmd="{_xml_attr_escape(cmd)}" />'
    return None


def format_generic_tool_result(raw_content: str, max_chars: int = 1800) -> str:
    """Formats a GENERIC step's tool output into a compact `[РЕЗУЛЬТАТ ИНСТРУМЕНТА]` block."""
    cleaned = GENERIC_HEADER_RE.sub("", raw_content or "").strip()
    cleaned = sanitize_text(cleaned)
    if not cleaned:
        return ""
    if len(cleaned) > max_chars:
        cleaned = cleaned[:max_chars].rstrip() + "\n..."
    return f"[РЕЗУЛЬТАТ ИНСТРУМЕНТА]\n{cleaned}"


def extract_user_text(raw_content: str) -> str:
    """Extracts clean user prompt from `<USER_REQUEST>...</USER_REQUEST>`."""
    if not raw_content:
        return ""
    m = USER_REQ_RE.search(raw_content)
    text = m.group(1) if m else raw_content
    if "<SYSTEM_MESSAGE>" in text or "<CONTEXT_SUMMARY>" in text:
        return ""
    text = re.sub(r"@\[Quote\]\s*", "", text)
    return sanitize_text(text)


def extract_final_assistant_text(step: dict[str, Any], max_chars: int) -> str:
    """Extracts final visible assistant response from a PLANNER_RESPONSE without tool_calls."""
    raw = step.get("response") or step.get("content") or ""
    if not isinstance(raw, str):
        return ""
    text = sanitize_text(raw)
    if text.startswith(("Running ", "Waiting ", "Fixed ", "I am running ", "Applied ")):
        if len(text) < 220:
            return ""
    if len(text) > max_chars:
        text = text[:max_chars].rstrip() + "\n..."
    return text


def is_hallucinated_file_claim(messages: list[dict[str, str]]) -> bool:
    """
    Anti-hallucination guard: returns True if any assistant message claims
    reading/creating/editing a file while NO assistant message in the sample
    invoked a corresponding XML tool tag.
    """
    assistant_msgs = [m["content"] for m in messages if m.get("role") == "assistant"]
    if not assistant_msgs:
        return True
    has_any_xml_tool = any(XML_TOOL_TAG_RE.search(c) for c in assistant_msgs)
    if has_any_xml_tool:
        return False
    return any(HALLUCINATED_FILE_CLAIM_RE.search(c) for c in assistant_msgs)


def _finalize_turn_messages(
    system_prompt: str,
    raw_messages: list[dict[str, str]],
) -> dict[str, Any] | None:
    """Normalizes message alternation (user/assistant) and verifies structure."""
    cleaned: list[dict[str, str]] = []
    for msg in raw_messages:
        role = msg["role"]
        content = msg["content"].strip()
        if not content:
            continue
        if not cleaned:
            if role != "user":
                continue
            cleaned.append({"role": role, "content": content})
        elif cleaned[-1]["role"] == role:
            cleaned[-1]["content"] = f"{cleaned[-1]['content']}\n\n{content}"
        else:
            cleaned.append({"role": role, "content": content})

    # Must end on an assistant message and have at least 1 user + 1 assistant
    while cleaned and cleaned[-1]["role"] != "assistant":
        cleaned.pop()
    if len(cleaned) < 2:
        return None
    return {"messages": [{"role": "system", "content": system_prompt}, *cleaned]}


def parse_transcript_file(
    transcript_path: Path,
    system_prompt: str,
    min_user_chars: int = 8,
    min_assistant_chars: int = 80,
    max_assistant_chars: int = 5000,
    max_messages_per_example: int = 10,
    max_tool_result_chars: int = 1800,
) -> tuple[list[dict[str, Any]], int]:
    """
    Parses one transcript.jsonl into clean multi-turn ChatML samples (including
    real XML tool-call trajectories). Returns `(samples, dropped_hallucinated)`.
    """
    steps: list[dict[str, Any]] = []
    try:
        with transcript_path.open("r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    steps.append(json.loads(line))
                except json.JSONDecodeError:
                    continue
    except OSError:
        return [], 0

    dialogues: list[list[dict[str, str]]] = []
    current_msgs: list[dict[str, str]] = []
    awaiting_tool_result = False

    for step in steps:
        step_type = step.get("type", "")
        source = step.get("source", "")

        if step_type == "USER_INPUT" and source == "USER_EXPLICIT":
            if current_msgs:
                dialogues.append(current_msgs)
                current_msgs = []
            awaiting_tool_result = False
            u_text = extract_user_text(str(step.get("content", "")))
            if len(u_text) >= min_user_chars:
                current_msgs.append({"role": "user", "content": u_text})

        elif step_type == "PLANNER_RESPONSE" and current_msgs:
            tool_calls = step.get("tool_calls") or []
            if tool_calls:
                xml_tags = [
                    tag
                    for tc in tool_calls
                    if isinstance(tc, dict) and (tag := convert_tool_call_to_xml(tc)) is not None
                ]
                if xml_tags:
                    current_msgs.append({"role": "assistant", "content": "\n".join(xml_tags[:2])})
                    awaiting_tool_result = True
                else:
                    awaiting_tool_result = False
            else:
                awaiting_tool_result = False
                a_text = extract_final_assistant_text(step, max_assistant_chars)
                if len(a_text) >= min_assistant_chars:
                    current_msgs.append({"role": "assistant", "content": a_text})

        elif step_type == "GENERIC" and awaiting_tool_result and current_msgs:
            result_block = format_generic_tool_result(
                str(step.get("content", "")), max_chars=max_tool_result_chars
            )
            if result_block:
                current_msgs.append({"role": "user", "content": result_block})
            awaiting_tool_result = False

    if current_msgs:
        dialogues.append(current_msgs)

    samples: list[dict[str, Any]] = []
    dropped_hallucinated = 0
    for dlg in dialogues:
        # Bound each trajectory to max_messages_per_example (preserving user start & final assistant)
        if len(dlg) > max_messages_per_example:
            dlg = dlg[:2] + dlg[-(max_messages_per_example - 2) :]
        sample = _finalize_turn_messages(system_prompt, dlg)
        if sample is None:
            continue
        if is_hallucinated_file_claim(sample["messages"]):
            dropped_hallucinated += 1
            continue
        samples.append(sample)

    return samples, dropped_hallucinated


def split_train_val(
    samples: list[dict[str, Any]],
    val_ratio: float = 0.05,
    seed: int = 42,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Deterministically shuffles and splits samples into train (95%) and val (5%)."""
    shuffled = list(samples)
    rng = random.Random(seed)
    rng.shuffle(shuffled)
    if len(shuffled) < 2 or val_ratio <= 0.0:
        return shuffled, []
    val_count = max(1, int(round(len(shuffled) * val_ratio)))
    val_count = min(val_count, len(shuffled) - 1)
    return shuffled[val_count:], shuffled[:val_count]


def find_transcript_files(input_dir: Path) -> list[Path]:
    """Finds Antigravity transcript.jsonl files cleanly and quickly."""
    found: set[Path] = set()
    # Fast check for standard brain/<id>/... layout first
    for child in input_dir.iterdir():
        if child.is_dir():
            for candidate in (
                child / "transcript.jsonl",
                child / ".system_generated" / "logs" / "transcript.jsonl",
            ):
                if candidate.is_file():
                    found.add(candidate)
    if not found:
        for p in input_dir.rglob("transcript.jsonl"):
            if p.is_file():
                found.add(p)
    return sorted(found)


def export_dataset(
    input_dir: Path,
    output_train: Path,
    *,
    kernel_prompt_path: Path | None = None,
    min_user_chars: int = 8,
    min_assistant_chars: int = 80,
    max_assistant_chars: int = 5000,
    max_messages_per_example: int = 10,
    golden_repeat: int = 3,
    val_ratio: float = 0.05,
    seed: int = 42,
) -> dict[str, Any]:
    """Runs the full v2 export pipeline and returns the quality report dictionary."""
    system_prompt = load_system_prompt(kernel_prompt_path)
    transcript_files = find_transcript_files(input_dir) if input_dir.is_dir() else []

    seen_hashes: set[str] = set()
    transcript_samples: list[dict[str, Any]] = []
    dropped_hallucinated = 0

    for tf in transcript_files:
        parsed, dropped = parse_transcript_file(
            tf,
            system_prompt=system_prompt,
            min_user_chars=min_user_chars,
            min_assistant_chars=min_assistant_chars,
            max_assistant_chars=max_assistant_chars,
            max_messages_per_example=max_messages_per_example,
        )
        dropped_hallucinated += dropped
        for sample in parsed:
            digest = hashlib.sha256(
                json.dumps(sample["messages"], ensure_ascii=False, sort_keys=True).encode("utf-8")
            ).hexdigest()
            if digest in seen_hashes:
                continue
            seen_hashes.add(digest)
            transcript_samples.append(sample)

    golden = get_golden_examples(system_prompt)
    train_raw, val_samples = split_train_val(transcript_samples, val_ratio=val_ratio, seed=seed)

    # Mix Curated Golden Pack into train (repeated `golden_repeat` times) + 1 copy of 1 golden into val if val empty
    golden_included = golden * max(0, golden_repeat)
    train_samples = train_raw + golden_included
    rng = random.Random(seed + 1)
    rng.shuffle(train_samples)
    if not val_samples and golden:
        val_samples = [golden[0]]

    # Post-export secret leak audit across all samples
    all_final = train_samples + val_samples
    secret_leaks = 0
    xml_count = 0
    code_count = 0
    for sample in all_final:
        joined = "\n".join(m["content"] for m in sample["messages"])
        if has_secret_leak(joined):
            secret_leaks += 1
        assistant_joined = "\n".join(
            m["content"] for m in sample["messages"] if m["role"] == "assistant"
        )
        if XML_TOOL_TAG_RE.search(assistant_joined):
            xml_count += 1
        if "```" in assistant_joined or "<write_file" in assistant_joined or "<edit_file" in assistant_joined:
            code_count += 1

    output_train.parent.mkdir(parents=True, exist_ok=True)
    output_val = output_train.parent / "localghost_lora_val.jsonl"
    report_path = output_train.parent / "dataset_report.json"

    with output_train.open("w", encoding="utf-8") as f_train:
        for sample in train_samples:
            f_train.write(json.dumps(sample, ensure_ascii=False) + "\n")

    with output_val.open("w", encoding="utf-8") as f_val:
        for sample in val_samples:
            f_val.write(json.dumps(sample, ensure_ascii=False) + "\n")

    total_final = max(1, len(all_final))
    report: dict[str, Any] = {
        "total_transcripts": len(transcript_files),
        "unique_transcript_examples": len(transcript_samples),
        "dropped_hallucinated_claims": dropped_hallucinated,
        "golden_pack_unique": len(golden),
        "golden_examples_included": len(golden_included),
        "train_examples": len(train_samples),
        "val_examples": len(val_samples),
        "xml_tool_calling_pct": round(100.0 * xml_count / total_final, 2),
        "code_examples_pct": round(100.0 * code_count / total_final, 2),
        "secret_leaks_detected": secret_leaks,
        "output_train": str(output_train),
        "output_val": str(output_val),
    }
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


def main() -> None:
    user_home = Path(os.environ.get("USERPROFILE", str(Path.home())))
    default_input = user_home / ".gemini" / "antigravity" / "brain"
    default_output = (
        user_home
        / ".gemini"
        / "antigravity"
        / "brain"
        / "lora_dataset"
        / "localghost_lora_train.jsonl"
    )

    parser = argparse.ArgumentParser(
        description="LocalGhost IDE LoRA SFT Exporter v2 (XML tool-calling + Golden Pack + Train/Val)."
    )
    parser.add_argument("--input-dir", type=Path, default=default_input)
    parser.add_argument("--output", type=Path, default=default_output)
    parser.add_argument("--kernel-prompt", type=Path, default=None)
    parser.add_argument("--min-user-chars", type=int, default=8)
    parser.add_argument("--min-assistant-chars", type=int, default=80)
    parser.add_argument("--max-assistant-chars", type=int, default=5000)
    parser.add_argument("--max-messages", type=int, default=10)
    parser.add_argument("--golden-repeat", type=int, default=3)
    parser.add_argument("--val-ratio", type=float, default=0.05)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    if not args.input_dir.is_dir():
        raise SystemExit(f"Input directory not found: {args.input_dir}")

    report = export_dataset(
        args.input_dir,
        args.output,
        kernel_prompt_path=args.kernel_prompt,
        min_user_chars=args.min_user_chars,
        min_assistant_chars=args.min_assistant_chars,
        max_assistant_chars=args.max_assistant_chars,
        max_messages_per_example=args.max_messages,
        golden_repeat=args.golden_repeat,
        val_ratio=args.val_ratio,
        seed=args.seed,
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
