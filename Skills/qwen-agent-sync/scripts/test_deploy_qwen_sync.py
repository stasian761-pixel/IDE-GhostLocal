#!/usr/bin/env python3
"""Unit tests for deploy_qwen_sync.py (Zero Untested Code invariant)."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from deploy_qwen_sync import deploy_qwen_sync, main


class TestDeployQwenSync(unittest.TestCase):
    def test_deploy_generates_full_runtime_bundle(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            skills_dir = root / "skills"
            out_dir = root / "qwen-runtime"

            (skills_dir / "alpha").mkdir(parents=True)
            (skills_dir / "alpha" / "SKILL.md").write_text(
                "---\nname: alpha\ndescription: Handles alpha workflow.\n---\n\n# Alpha\n1. Inspect.\n2. Verify.\n",
                encoding="utf-8",
            )
            (skills_dir / "beta").mkdir(parents=True)
            (skills_dir / "beta" / "SKILL.md").write_text(
                "---\nname: beta\ndescription: Handles beta workflow.\n---\n\n# Beta\n1. Check.\n",
                encoding="utf-8",
            )

            summary = deploy_qwen_sync(skills_dir, out_dir, target="7b")
            self.assertEqual(summary["skills_count"], 2)
            self.assertEqual(summary["errors_total"], 0)
            self.assertTrue((out_dir / "kernel_prompt.txt").is_file())
            self.assertTrue((out_dir / "skills_router.txt").is_file())
            self.assertTrue((out_dir / "tool_call.gbnf").is_file())
            self.assertTrue((out_dir / "runtime_config.json").is_file())
            self.assertTrue((out_dir / "profiles" / "alpha.qwen.md").is_file())
            self.assertTrue((out_dir / "profiles" / "beta.qwen.md").is_file())

            config = json.loads((out_dir / "runtime_config.json").read_text(encoding="utf-8"))
            self.assertEqual(config["endpoint"], "http://127.0.0.1:8080/v1/chat/completions")
            self.assertTrue(config["kv_cache"]["cache_prompt"])
            self.assertEqual(len(config["kv_cache"]["static_prefix_sha256"]), 64)

    def test_cli_returns_2_on_missing_skills_dir(self) -> None:
        code = main(["--skills-dir", "does_not_exist_99999", "--out-dir", "tmp_out"])
        self.assertEqual(code, 2)


if __name__ == "__main__":
    unittest.main()
