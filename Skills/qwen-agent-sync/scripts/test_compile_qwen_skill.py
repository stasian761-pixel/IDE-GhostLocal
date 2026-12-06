#!/usr/bin/env python3
"""Unit tests for compile_qwen_skill.py (Zero Untested Code invariant)."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from compile_qwen_skill import compile_skill, estimate_tokens, main, parse_frontmatter


class TestCompileQwenSkill(unittest.TestCase):
    def test_parse_frontmatter_extracts_name_and_description(self) -> None:
        raw = "---\nname: demo-skill\ndescription: Demo trigger.\n---\n# Title\nBody"
        meta, body = parse_frontmatter(raw)
        self.assertEqual(meta["name"], "demo-skill")
        self.assertEqual(meta["description"], "Demo trigger.")
        self.assertIn("# Title", body)

    def test_compile_valid_skill_within_7b_budget(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skill_file = Path(tmp) / "SKILL.md"
            skill_file.write_text(
                "---\nname: tiny-skill\ndescription: Short trigger.\n---\n\n# Tiny\n1. Inspect.\n2. Verify.\n",
                encoding="utf-8",
            )
            profile, report = compile_skill(skill_file, "7b")
            self.assertEqual(report.errors, [])
            self.assertTrue(report.within_budget)
            self.assertEqual(report.skill_name, "tiny-skill")
            self.assertIn("# SKILL: tiny-skill", profile)
            self.assertEqual(len(report.prefix_sha256), 64)

    def test_compile_detects_missing_frontmatter_and_unbalanced_fence(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skill_file = Path(tmp) / "SKILL.md"
            skill_file.write_text("# No Frontmatter\n```python\nprint(1)\n", encoding="utf-8")
            _, report = compile_skill(skill_file, "7b")
            self.assertGreaterEqual(len(report.errors), 2)
            self.assertTrue(any("Unbalanced Markdown code fence" in e for e in report.errors))

    def test_compile_truncates_oversized_7b_skill_and_warns(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skill_file = Path(tmp) / "SKILL.md"
            long_body = "\n".join(f"- Rule {i}: keep this invariant strictly verified." for i in range(150))
            skill_file.write_text(
                f"---\nname: huge-skill\ndescription: Big skill.\n---\n\n{long_body}\n",
                encoding="utf-8",
            )
            profile, report = compile_skill(skill_file, "7b")
            self.assertEqual(report.errors, [])
            self.assertTrue(report.within_budget)
            self.assertIn("[TRUNCATED_FOR_QWEN_BUDGET", profile)
            self.assertTrue(any("truncated" in w for w in report.warnings))

    def test_cli_outputs_valid_json_and_writes_profile(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skill_file = Path(tmp) / "SKILL.md"
            out_file = Path(tmp) / "qwen-profile.md"
            skill_file.write_text(
                "---\nname: cli-skill\ndescription: CLI test.\n---\n\n## Steps\n1. Run.\n",
                encoding="utf-8",
            )
            code = main(["--skill", str(skill_file), "--target", "7b", "--out", str(out_file), "--json-report"])
            self.assertEqual(code, 0)
            self.assertTrue(out_file.is_file())
            self.assertGreater(estimate_tokens(out_file.read_text(encoding="utf-8")), 0)

    def test_cli_returns_2_on_missing_file(self) -> None:
        code = main(["--skill", "nonexistent_path_12345/SKILL.md", "--target", "7b"])
        self.assertEqual(code, 2)


if __name__ == "__main__":
    unittest.main()
