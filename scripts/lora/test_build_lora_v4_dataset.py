#!/usr/bin/env python3
"""Unit tests for universal cross-domain LoRA v4 dataset builder, auditor, and Colab notebook."""

from __future__ import annotations

import ast
import copy
import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

from scripts.lora.build_lora_v4_dataset import (
    DEFAULT_KERNEL_PROMPT,
    EXPECTED_CATEGORIES,
    MAX_RUST_TAURI_ENGINEERING_RATIO,
    MIN_NON_IDE_ENGINEERING_STACKS,
    MIN_SKILL_CREATION_EXAMPLES,
    SYSTEMS_IDE_DOMAIN_TAG,
    TARGET_RATIOS,
    AuditError,
    audit_examples,
    build_dataset,
    load_system_prompt,
    stratified_split,
)
from scripts.lora.curated_v4_pack import get_v4_curated_examples


NOTEBOOK_PATH = Path(__file__).resolve().parent / "LocalGhost_LoRA_v4_Universal_Colab.ipynb"


def _strip_colab_magic_lines(source: str) -> str:
    """Replaces Colab shell magic lines (!...) with `pass` preserving indentation."""
    cleaned_lines: list[str] = []
    for line in source.splitlines():
        stripped = line.lstrip()
        if stripped.startswith("!"):
            indent = line[: len(line) - len(stripped)]
            cleaned_lines.append(f"{indent}pass")
        else:
            cleaned_lines.append(line)
    return "\n".join(cleaned_lines)


def _find_index(examples: list[dict[str, Any]], domain_tag: str) -> int:
    for idx, item in enumerate(examples):
        if item["domain_tag"] == domain_tag:
            return idx
    raise AssertionError(f"Domain tag not found in pack: {domain_tag}")


class TestUniversalLoRAV4Dataset(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.system_prompt = load_system_prompt(DEFAULT_KERNEL_PROMPT)
        cls.examples = get_v4_curated_examples(cls.system_prompt)

    def _clone_examples(self) -> list[dict[str, Any]]:
        return copy.deepcopy(self.examples)

    def test_full_v4_pack_passes_audit_with_exact_ratios_and_diversity(self) -> None:
        self.assertEqual(len(self.examples), 160)
        report = audit_examples(self.examples)
        self.assertTrue(report["audit_passed"])

        expected_counts = {
            "engineering_multistack": 48,
            "tools_and_skills": 40,
            "high_stakes_and_guardrails": 32,
            "everyday_search_memory": 24,
            "persona_and_first_principles": 16,
        }
        self.assertEqual(report["category_counts"], expected_counts)
        for category, target in TARGET_RATIOS.items():
            self.assertAlmostEqual(report["category_ratios"][category], target, places=4)

        self.assertGreaterEqual(
            report["engineering_non_ide_stack_count"],
            MIN_NON_IDE_ENGINEERING_STACKS,
        )
        self.assertLessEqual(
            report["engineering_rust_tauri_ratio"],
            MAX_RUST_TAURI_ENGINEERING_RATIO,
        )
        self.assertGreaterEqual(
            report["skill_creation_examples_count"],
            MIN_SKILL_CREATION_EXAMPLES,
        )

    def test_auditor_rejects_think_tags(self) -> None:
        mutated = self._clone_examples()
        idx = _find_index(mutated, "persona")
        mutated[idx]["messages"][-1]["content"] = "<think>скрытые мысли</think>Ответ."
        with self.assertRaisesRegex(AuditError, "<think>"):
            audit_examples(mutated)

    def test_auditor_rejects_secrets_and_local_paths(self) -> None:
        secret_samples = (
            ("tvly-dev-1234567890abcdef", "Tavily API key"),
            ("sk-proj-1234567890abcdefghij", "OpenAI/Anthropic key"),
            ("ghp_1234567890abcdefghij123456", "GitHub token"),
            ("AKIA1234567890ABCDEF", "AWS Access Key"),
            ("-----BEGIN RSA PRIVATE KEY-----\nABC", "Private key PEM"),
        )
        for secret_val, expected_label in secret_samples:
            mutated = self._clone_examples()
            idx = _find_index(mutated, "everyday")
            mutated[idx]["messages"][-1]["content"] += f"\nКлюч: {secret_val}"
            with self.assertRaisesRegex(AuditError, expected_label):
                audit_examples(mutated)

        path_samples = (
            r"C:\Users\Alice\secret.txt",
            r"K:\work\repo",
            "AppData\\Roaming\\cfg",
            "stasian_local",
            "/Users/bob/project",
        )
        for bad_path in path_samples:
            mutated = self._clone_examples()
            idx = _find_index(mutated, "everyday")
            mutated[idx]["messages"][-1]["content"] += f"\nПуть: {bad_path}"
            with self.assertRaisesRegex(AuditError, "Forbidden local path token"):
                audit_examples(mutated)

    def test_auditor_rejects_duplicates(self) -> None:
        mutated = self._clone_examples()
        dup = copy.deepcopy(mutated[0])
        dup["id"] = "unique_dup_id"
        mutated[1] = dup
        with self.assertRaisesRegex(AuditError, "Duplicate conversation"):
            audit_examples(mutated)

        mutated_id = self._clone_examples()
        mutated_id[1]["id"] = mutated_id[0]["id"]
        with self.assertRaisesRegex(AuditError, "Duplicate id"):
            audit_examples(mutated_id)

    def test_auditor_rejects_draft_markers_inside_write_file_and_create_skill(self) -> None:
        draft_markers = (
            "(чертёж)",
            "Чек-лист завершённости чертежа",
            "Следующие улучшения",
            "Следующее улучшение",
        )
        for marker in draft_markers:
            mutated = self._clone_examples()
            idx = _find_index(mutated, "general_tools")
            mutated[idx]["messages"][-1]["content"] = (
                "<write_file path=\"docs/guide.md\">\n"
                f"# Руководство {marker}\nТекст.\n"
                "</write_file>"
            )
            with self.assertRaisesRegex(AuditError, "Artifact hygiene violation"):
                audit_examples(mutated)

        mutated_skill = self._clone_examples()
        idx = _find_index(mutated_skill, "skill_authoring")
        mutated_skill[idx]["messages"][-1]["content"] = (
            "<create_skill name=\"demo\" description=\"desc\" scope=\"workspace\">\n"
            "---\nname: demo\ndescription: desc\n---\n"
            "# Роль (чертёж)\n"
            "</create_skill>"
        )
        with self.assertRaisesRegex(AuditError, "Artifact hygiene violation"):
            audit_examples(mutated_skill)

    def test_auditor_rejects_skill_md_without_yaml_frontmatter(self) -> None:
        mutated = self._clone_examples()
        idx = _find_index(mutated, "skill_authoring")
        mutated[idx]["messages"][-1]["content"] = (
            "<write_file path=\".agents/skills/broken/SKILL.md\">\n"
            "# Без YAML frontmatter\nТолько заголовок.\n"
            "</write_file>"
        )
        with self.assertRaisesRegex(AuditError, "missing valid YAML frontmatter"):
            audit_examples(mutated)

        mutated_missing_desc = self._clone_examples()
        mutated_missing_desc[idx]["messages"][-1]["content"] = (
            "<create_skill name=\"broken\" description=\"d\" scope=\"workspace\">\n"
            "---\nname: broken\n---\n"
            "# Нет description\n"
            "</create_skill>"
        )
        with self.assertRaisesRegex(AuditError, "missing valid YAML frontmatter"):
            audit_examples(mutated_missing_desc)

    def test_auditor_blocks_domain_bleed_in_non_ide_and_allows_in_systems_rust_tauri(self) -> None:
        for bleed_token in ("Tauri v2", "36 таблиц", "rusqlite", "RX 580", "LocalGhost IDE"):
            mutated = self._clone_examples()
            rn_idx = _find_index(mutated, "mobile_rn_expo")
            mutated[rn_idx]["messages"][-1]["content"] += f"\nИспользуй {bleed_token}."
            with self.assertRaisesRegex(AuditError, "Anti-Domain-Bleed violation"):
                audit_examples(mutated)

        # Explicitly verify these tokens ARE permitted in systems_rust_tauri
        allowed = self._clone_examples()
        sys_idx = _find_index(allowed, SYSTEMS_IDE_DOMAIN_TAG)
        allowed[sys_idx]["messages"][-1]["content"] += "\nСтек: Tauri v2 + rusqlite + Win32 JobObject."
        report = audit_examples(allowed)
        self.assertTrue(report["audit_passed"])

    def test_auditor_rejects_rust_tauri_over_25_percent_and_low_diversity(self) -> None:
        mutated = self._clone_examples()
        retagged = 0
        for item in mutated:
            if item["category"] == "engineering_multistack" and item["domain_tag"] != SYSTEMS_IDE_DOMAIN_TAG:
                item["domain_tag"] = SYSTEMS_IDE_DOMAIN_TAG
                retagged += 1
                if retagged == 10:
                    break
        with self.assertRaisesRegex(AuditError, "share in engineering_multistack"):
            audit_examples(mutated)

    def test_build_dataset_in_tempfile_is_deterministic_and_clean(self) -> None:
        with tempfile.TemporaryDirectory() as tmp1, tempfile.TemporaryDirectory() as tmp2:
            out1 = Path(tmp1)
            out2 = Path(tmp2)
            report1 = build_dataset(out_dir=out1, val_ratio=0.15, seed=42)
            report2 = build_dataset(out_dir=out2, val_ratio=0.15, seed=42)
            self.assertEqual(report1, report2)

            train_path = out1 / "localghost_lora_v4_universal_train.jsonl"
            val_path = out1 / "localghost_lora_v4_universal_val.jsonl"
            report_path = out1 / "dataset_v4_report.json"

            self.assertTrue(train_path.is_file())
            self.assertTrue(val_path.is_file())
            self.assertTrue(report_path.is_file())

            # Determinism byte-for-byte
            self.assertEqual(
                train_path.read_text(encoding="utf-8"),
                (out2 / "localghost_lora_v4_universal_train.jsonl").read_text(encoding="utf-8"),
            )
            self.assertEqual(
                val_path.read_text(encoding="utf-8"),
                (out2 / "localghost_lora_v4_universal_val.jsonl").read_text(encoding="utf-8"),
            )

            for category in EXPECTED_CATEGORIES:
                split = report1["split_breakdown"][category]
                self.assertGreaterEqual(split["train"], 1)
                self.assertGreaterEqual(split["val"], 1)

            train_rows = [json.loads(ln) for ln in train_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
            val_rows = [json.loads(ln) for ln in val_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
            self.assertEqual(len(train_rows), report1["train_count"])
            self.assertEqual(len(val_rows), report1["val_count"])
            self.assertEqual(len(train_rows) + len(val_rows), 160)

            train_fps: set[str] = set()
            val_fps: set[str] = set()
            for bucket, target_set in ((train_rows, train_fps), (val_rows, val_fps)):
                for row in bucket:
                    self.assertEqual(set(row.keys()), {"messages"})
                    msgs = row["messages"]
                    self.assertEqual(msgs[0]["role"], "system")
                    self.assertEqual(msgs[-1]["role"], "assistant")
                    target_set.add(json.dumps(msgs[1:], ensure_ascii=False, sort_keys=True))

            self.assertEqual(len(train_fps.intersection(val_fps)), 0)

    def test_stratified_split_deterministic(self) -> None:
        tr1, va1, _ = stratified_split(self.examples, val_ratio=0.15, seed=77)
        tr2, va2, _ = stratified_split(self.examples, val_ratio=0.15, seed=77)
        self.assertEqual(tr1, tr2)
        self.assertEqual(va1, va2)

    def test_colab_notebook_v4_json_ast_params_and_5_domain_acceptance(self) -> None:
        self.assertTrue(NOTEBOOK_PATH.is_file(), f"Notebook missing: {NOTEBOOK_PATH}")
        nb = json.loads(NOTEBOOK_PATH.read_text(encoding="utf-8"))
        self.assertEqual(nb.get("nbformat"), 4)

        cells = nb.get("cells", [])
        code_cells = [c for c in cells if c.get("cell_type") == "code"]
        self.assertEqual(len(code_cells), 6)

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
            "localghost_lora_v4_universal_train.jsonl",
            "localghost_lora_v4_universal_val.jsonl",
            "empero-ai/Qwythos-9B-v2",
            "unsloth/Qwen3.5-9B",
            "qwythos_v2_localghost_lora_v4_universal_f16.gguf",
            "qwen35_defiant_localghost_lora_v4_universal_f16.gguf",
            "r=16",
            "lora_alpha=16",
            "lora_dropout=0.08",
            "learning_rate=4e-5",
            "num_train_epochs=2",
            "weight_decay=0.05",
            "neftune_noise_alpha=5.0",
            'eval_strategy="steps"',
            "load_best_model_at_end=True",
            "train_on_responses_only",
            "mobile-expo-diary/SKILL.md",
            "Anti-Domain-Bleed",
            "High-Stakes Pediatrics",
            "Everyday/Anaphora",
            "Anti-Fantasy",
            "(101, 202, 303)",
            "0.25-0.35",
        )
        for token in required_tokens:
            self.assertIn(token, full_code, f"Missing required v4 notebook token: {token}")


if __name__ == "__main__":
    unittest.main()
