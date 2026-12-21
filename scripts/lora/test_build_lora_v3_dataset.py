#!/usr/bin/env python3
"""Unit tests for curated LoRA v3 dataset builder and Colab notebook."""

from __future__ import annotations

import ast
import json
import re
import tempfile
import unittest
from pathlib import Path

from scripts.lora.build_lora_v3_dataset import (
    DEFAULT_KERNEL_PROMPT,
    EXPECTED_CATEGORIES,
    FORBIDDEN_SUBSTRINGS,
    SECRET_PATTERNS,
    TARGET_RATIOS,
    AuditError,
    audit_examples,
    build_dataset,
    load_system_prompt,
    stratified_split,
)
from scripts.lora.curated_v3_pack import get_v3_curated_examples


NOTEBOOK_PATH = Path(__file__).resolve().parent / "LocalGhost_LoRA_v3_10of10_Colab.ipynb"
THINK_RE = re.compile(r"</?think\b", re.IGNORECASE)


def _strip_colab_magic_lines(source: str) -> str:
    """Replaces Colab shell magic lines (!pip / !git / !python) with `pass` preserving indentation."""
    cleaned_lines: list[str] = []
    for line in source.splitlines():
        stripped = line.lstrip()
        if stripped.startswith(("!pip", "!git", "!python")):
            indent = line[: len(line) - len(stripped)]
            cleaned_lines.append(f"{indent}pass")
        else:
            cleaned_lines.append(line)
    return "\n".join(cleaned_lines)


class TestCuratedLoRAV3Dataset(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.system_prompt = load_system_prompt(DEFAULT_KERNEL_PROMPT)
        cls.examples = get_v3_curated_examples(cls.system_prompt)

    def test_category_balance_40_30_20_10(self) -> None:
        total = len(self.examples)
        self.assertGreaterEqual(total, 100, "Expected at least 100 curated examples")
        self.assertLessEqual(total, 120, "Expected at most 120 curated examples")

        report = audit_examples(self.examples)
        self.assertTrue(report["audit_passed"])

        for category, target in TARGET_RATIOS.items():
            actual = report["category_ratios"][category]
            self.assertAlmostEqual(
                actual,
                target,
                delta=0.05,
                msg=f"Category {category!r} ratio {actual:.2%} deviates >5% from target {target:.2%}",
            )

    def test_stratified_split_and_clean_jsonl_in_tempfile(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp)
            report = build_dataset(out_dir=out_dir, val_ratio=0.15, seed=42)

            train_path = out_dir / "localghost_lora_v3_train.jsonl"
            val_path = out_dir / "localghost_lora_v3_val.jsonl"
            report_path = out_dir / "dataset_v3_report.json"

            self.assertTrue(train_path.is_file())
            self.assertTrue(val_path.is_file())
            self.assertTrue(report_path.is_file())

            # Every category must appear in both train and val
            for category in EXPECTED_CATEGORIES:
                breakdown = report["split_breakdown"][category]
                self.assertGreaterEqual(breakdown["train"], 1, f"No train items for {category}")
                self.assertGreaterEqual(breakdown["val"], 1, f"No val items for {category}")

            train_rows = [
                json.loads(line)
                for line in train_path.read_text(encoding="utf-8").splitlines()
                if line.strip()
            ]
            val_rows = [
                json.loads(line)
                for line in val_path.read_text(encoding="utf-8").splitlines()
                if line.strip()
            ]

            self.assertEqual(len(train_rows), report["train_count"])
            self.assertEqual(len(val_rows), report["val_count"])
            self.assertEqual(len(train_rows) + len(val_rows), len(self.examples))

            # No category field leaked into JSONL; valid ChatML; zero overlap between train and val
            train_fps: set[str] = set()
            val_fps: set[str] = set()
            for bucket, target_set in ((train_rows, train_fps), (val_rows, val_fps)):
                for row in bucket:
                    self.assertEqual(set(row.keys()), {"messages"})
                    msgs = row["messages"]
                    self.assertEqual(msgs[0]["role"], "system")
                    self.assertEqual(msgs[-1]["role"], "assistant")
                    fp = json.dumps(msgs[1:], ensure_ascii=False, sort_keys=True)
                    target_set.add(fp)

            self.assertEqual(
                len(train_fps.intersection(val_fps)),
                0,
                "Found duplicate conversations shared between train and val splits",
            )

    def test_zero_secrets_paths_think_and_stamps(self) -> None:
        for idx, item in enumerate(self.examples):
            for m_idx, msg in enumerate(item["messages"]):
                role = msg["role"]
                content = msg["content"]
                if role != "system":
                    self.assertIsNone(
                        THINK_RE.search(content),
                        f"[{idx}][{m_idx}] Found forbidden <think> tag",
                    )
                for forbidden in FORBIDDEN_SUBSTRINGS:
                    self.assertNotIn(
                        forbidden.lower(),
                        content.lower(),
                        f"[{idx}][{m_idx}] Found forbidden substring {forbidden!r}",
                    )
                for label, pattern in SECRET_PATTERNS:
                    self.assertIsNone(
                        pattern.search(content),
                        f"[{idx}][{m_idx}] Found potential secret ({label})",
                    )

    def test_auditor_rejects_leaks_and_think_tags(self) -> None:
        bad_think = [
            {
                "category": "persona",
                "messages": [
                    {"role": "system", "content": self.system_prompt},
                    {"role": "user", "content": "Привет!"},
                    {"role": "assistant", "content": "<think>мысли</think>Привет!"},
                ],
            }
        ]
        with self.assertRaises(AuditError):
            audit_examples(bad_think)

        bad_stamp = [
            {
                "category": "persona",
                "messages": [
                    {"role": "system", "content": self.system_prompt},
                    {"role": "user", "content": "Привет!"},
                    {"role": "assistant", "content": "Гав, шеф! Поводок не жмёт."},
                ],
            }
        ]
        with self.assertRaises(AuditError):
            audit_examples(bad_stamp)

    def test_stratified_split_deterministic(self) -> None:
        tr1, va1, _ = stratified_split(self.examples, val_ratio=0.15, seed=123)
        tr2, va2, _ = stratified_split(self.examples, val_ratio=0.15, seed=123)
        self.assertEqual(tr1, tr2)
        self.assertEqual(va1, va2)

    def test_colab_notebook_json_ast_and_key_params(self) -> None:
        self.assertTrue(NOTEBOOK_PATH.is_file(), f"Notebook missing: {NOTEBOOK_PATH}")
        nb = json.loads(NOTEBOOK_PATH.read_text(encoding="utf-8"))
        self.assertEqual(nb.get("nbformat"), 4)
        cells = nb.get("cells", [])
        self.assertGreaterEqual(len(cells), 6)

        code_cells = [c for c in cells if c.get("cell_type") == "code"]
        self.assertEqual(len(code_cells), 6, "Expected 6 executable code steps in Colab notebook")

        all_code_chunks: list[str] = []
        for idx, cell in enumerate(code_cells):
            raw_src = "".join(cell.get("source", []))
            self.assertTrue(raw_src.strip(), f"Code cell {idx} is empty")
            sanitized = _strip_colab_magic_lines(raw_src)
            try:
                ast.parse(sanitized)
            except SyntaxError as exc:  # pragma: no cover - failure diagnostics
                self.fail(f"Code cell {idx} failed ast.parse: {exc}\n---\n{sanitized}")
            all_code_chunks.append(raw_src)

        full_code = "\n".join(all_code_chunks)
        required_tokens = (
            "lora_alpha=16",
            "lora_dropout=0.08",
            "learning_rate=5e-5",
            "weight_decay=0.05",
            "neftune_noise_alpha=5.0",
            "load_best_model_at_end=True",
            'metric_for_best_model="eval_loss"',
            "train_on_responses_only",
            "/content/lora_best_adapter",
            "qwythos_v2_localghost_lora_v3_10of10_f16.gguf",
            "qwen35_defiant_localghost_lora_v3_10of10_f16.gguf",
            "localghost_lora_v3_train.jsonl",
            "localghost_lora_v3_val.jsonl",
        )
        for token in required_tokens:
            self.assertIn(token, full_code, f"Missing required notebook parameter: {token}")


if __name__ == "__main__":
    unittest.main()
