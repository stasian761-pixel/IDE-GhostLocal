#!/usr/bin/env python3
"""Unit tests for LocalGhost IDE LoRA SFT Exporter v2, Golden Pack, and Unsloth Trainer CLI."""

from __future__ import annotations

import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

_SCRIPT_DIR = Path(__file__).resolve().parent
if str(_SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPT_DIR))

import export_antigravity_dataset as exporter  # noqa: E402
import golden_examples  # noqa: E402
import train_qwythos_qlora_unsloth as trainer_cli  # noqa: E402


class TestToolCallConversion(unittest.TestCase):
    def test_unwrap_json_encoded_args_and_normalize_paths(self) -> None:
        tc = {
            "name": "read_file",
            "args": {
                "Path": '"C:\\\\Users\\\\Home\\\\.gemini\\\\antigravity\\\\worktrees\\\\New project IDE\\\\untitled-worktree\\\\app\\\\src-tauri\\\\Cargo.toml"',
                "StartLine": "10",
                "EndLine": "40",
            },
        }
        xml = exporter.convert_tool_call_to_xml(tc)
        self.assertEqual(
            xml,
            '<read_file_lines path="app/src-tauri/Cargo.toml" start="10" end="40" />',
        )

    def test_convert_read_list_grep_web_write_edit_run(self) -> None:
        self.assertEqual(
            exporter.convert_tool_call_to_xml(
                {"name": "view_file", "args": {"AbsolutePath": '"K:/New project IDE/package.json"'}}
            ),
            '<read_file path="package.json" />',
        )
        self.assertEqual(
            exporter.convert_tool_call_to_xml(
                {"name": "list_dir", "args": {"DirectoryPath": '"C:/Users/Home/work/app/src"'}}
            ),
            '<list_dir path="app/src" />',
        )
        self.assertEqual(
            exporter.convert_tool_call_to_xml(
                {"name": "grep_search", "args": {"Query": '"build_static"', "Includes": '"*.rs"'}}
            ),
            '<grep_search pattern="build_static" glob="*.rs" />',
        )
        self.assertEqual(
            exporter.convert_tool_call_to_xml(
                {"name": "search_web", "args": {"query": '"tauri v2 listen unlisten"'}}
            ),
            '<web_search query="tauri v2 listen unlisten" />',
        )
        self.assertEqual(
            exporter.convert_tool_call_to_xml(
                {
                    "name": "write_file",
                    "args": {
                        "Path": '"src/demo.ts"',
                        "Content": '"export const x = 1;"',
                    },
                }
            ),
            '<write_file path="src/demo.ts">export const x = 1;</write_file>',
        )
        edit_xml = exporter.convert_tool_call_to_xml(
            {
                "name": "edit_file",
                "args": {
                    "Path": '"src/demo.ts"',
                    "Edits": '[{"Target": "x = 1", "Replacement": "x = 2"}]',
                },
            }
        )
        self.assertEqual(
            edit_xml,
            '<edit_file path="src/demo.ts"><<<SEARCH\nx = 1\n===\nx = 2\n>>>REPLACE</edit_file>',
        )
        self.assertEqual(
            exporter.convert_tool_call_to_xml(
                {"name": "run_command", "args": {"CommandLine": '"cargo test --lib"'}}
            ),
            '<run_command cmd="cargo test --lib" />',
        )

    def test_skips_internal_tools_and_brain_paths(self) -> None:
        for internal in (
            "update_focus",
            "update_steps",
            "invoke_subagent",
            "define_subagent",
            "manage_task",
            "manage_subagents",
            "send_message",
            "ask_question",
            "schedule",
        ):
            self.assertIsNone(exporter.convert_tool_call_to_xml({"name": internal, "args": {}}))

        brain_read = {
            "name": "read_file",
            "args": {"Path": '"C:/Users/Home/.gemini/antigravity/brain/abc/task.md"'},
        }
        self.assertIsNone(exporter.convert_tool_call_to_xml(brain_read))


class TestSanitizationAndAntiHallucination(unittest.TestCase):
    def test_secret_sanitization_and_audit(self) -> None:
        raw = (
            "Key sk-AbCdEfGhIjKlMnOpQrStUvWx, "
            "HF hf_1234567890abcdef1234567890, "
            "GH ghp_1234567890abcdef1234567890abcd, "
            "Local 127.0.0.1 vs remote 132.243.29.40, "
            "Path C:\\Users\\Home\\project"
        )
        self.assertTrue(exporter.has_secret_leak(raw))
        cleaned = exporter.sanitize_text(raw)
        self.assertFalse(exporter.has_secret_leak(cleaned))
        self.assertIn("127.0.0.1", cleaned)
        self.assertIn("[REDACTED_IP]", cleaned)
        self.assertIn("[REDACTED_TOKEN]", cleaned)
        self.assertIn("C:/Users/Dev", cleaned)
        self.assertNotIn("Users\\Home", cleaned)

    def test_anti_hallucination_filter_drops_fake_file_claims(self) -> None:
        fake_msgs = [
            {"role": "system", "content": "sys"},
            {"role": "user", "content": "Создай файл src/retry.ts"},
            {"role": "assistant", "content": "Готово! Я создал файл src/retry.ts и добавил туда ретраи."},
        ]
        self.assertTrue(exporter.is_hallucinated_file_claim(fake_msgs))

        fake_read = [
            {"role": "system", "content": "sys"},
            {"role": "user", "content": "Проверь package.json"},
            {"role": "assistant", "content": "Я проверил package.json — там стоит React 19."},
        ]
        self.assertTrue(exporter.is_hallucinated_file_claim(fake_read))

        legit_msgs = [
            {"role": "system", "content": "sys"},
            {"role": "user", "content": "Создай файл src/retry.ts"},
            {
                "role": "assistant",
                "content": '<write_file path="src/retry.ts">export const ok = true;</write_file>\nСоздал файл src/retry.ts.',
            },
        ]
        self.assertFalse(exporter.is_hallucinated_file_claim(legit_msgs))

        normal_chat = [
            {"role": "system", "content": "sys"},
            {"role": "user", "content": "Привет! Как дела?"},
            {"role": "assistant", "content": "Привет, напарник! Всё отлично, готов к работе."},
        ]
        self.assertFalse(exporter.is_hallucinated_file_claim(normal_chat))


class TestGoldenExamplesQuality(unittest.TestCase):
    def test_golden_pack_structure_xml_balance_and_zero_leaks(self) -> None:
        sys_prompt = exporter.load_system_prompt()
        examples = golden_examples.get_golden_examples(sys_prompt)
        self.assertGreaterEqual(len(examples), 16)

        paired_tags = ("write_file", "edit_file", "create_skill")
        all_text_parts: list[str] = []

        for idx, sample in enumerate(examples):
            msgs = sample.get("messages")
            self.assertIsInstance(msgs, list, f"Golden #{idx} missing messages list")
            self.assertGreaterEqual(len(msgs), 3, f"Golden #{idx} too short")
            self.assertEqual(msgs[0]["role"], "system")
            self.assertEqual(msgs[-1]["role"], "assistant")

            expected_role = "user"
            for m in msgs[1:]:
                self.assertEqual(m["role"], expected_role, f"Golden #{idx} broken alternation")
                self.assertTrue(m["content"].strip(), f"Golden #{idx} empty message")
                self.assertFalse(
                    exporter.has_secret_leak(m["content"]),
                    f"Golden #{idx} contains secret leak",
                )
                if m["role"] == "assistant":
                    for tag in paired_tags:
                        opens = len(re.findall(rf"<{tag}\b", m["content"]))
                        closes = len(re.findall(rf"</{tag}>", m["content"]))
                        self.assertEqual(
                            opens,
                            closes,
                            f"Golden #{idx} unbalanced <{tag}> tags",
                        )
                all_text_parts.append(m["content"])
                expected_role = "assistant" if expected_role == "user" else "user"

        corpus = "\n".join(all_text_parts)
        for required_marker in (
            "@tauri-apps/api/core",
            "@tauri-apps/api/event",
            "let cancelled = false;",
            "useLogStream",
            "AbortSignal.removeAllListeners()",
            "--turbo-quantum-sync",
            "React.useQuantumMemo()",
            "<create_skill",
            '<delete_file path="package.json" />',
            "PRAGMA busy_timeout = 5000;",
            "tokio::sync::Mutex",
        ):
            self.assertIn(required_marker, corpus)


class TestEndToEndExportAndTrainerCli(unittest.TestCase):
    def test_parse_multiturn_transcript_dedup_and_train_val_split(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            brain_dir = tmp_path / "brain"
            out_train = tmp_path / "out" / "localghost_lora_train.jsonl"

            # Create 4 transcript folders (2 identical for dedup, 1 hallucinated, 1 multi-turn tool call)
            valid_steps = [
                {
                    "type": "USER_INPUT",
                    "source": "USER_EXPLICIT",
                    "content": "<USER_REQUEST>Посмотри package.json в корне проекта</USER_REQUEST>",
                },
                {
                    "type": "PLANNER_RESPONSE",
                    "tool_calls": [
                        {
                            "name": "read_file",
                            "args": {
                                "Path": '"C:\\\\Users\\\\Home\\\\.gemini\\\\antigravity\\\\worktrees\\\\New project IDE\\\\untitled-worktree\\\\package.json"'
                            },
                        }
                    ],
                },
                {
                    "type": "GENERIC",
                    "content": 'Created At: 2026-12-05T16:44:13+07:00\nCompleted At: 2026-12-05T16:44:14+07:00\n{"name": "localghost", "version": "1.0.0"}',
                },
                {
                    "type": "PLANNER_RESPONSE",
                    "response": "В `package.json` прописан пакет `localghost` версии `1.0.0`. Всё чисто, никаких лишних зависимостей и мусора не обнаружено.",
                },
            ]

            hallucinated_steps = [
                {
                    "type": "USER_INPUT",
                    "source": "USER_EXPLICIT",
                    "content": "<USER_REQUEST>Обнови файл src/app.ts и добавь логгер</USER_REQUEST>",
                },
                {
                    "type": "PLANNER_RESPONSE",
                    "response": "Готово! Я обновил файл src/app.ts и подключил структурированный логгер для всех IPC-вызовов приложения.",
                },
            ]

            extra_chat_steps = [
                {
                    "type": "USER_INPUT",
                    "source": "USER_EXPLICIT",
                    "content": "<USER_REQUEST>Объясни разницу между tokio::sync::Mutex и std::sync::Mutex</USER_REQUEST>",
                },
                {
                    "type": "PLANNER_RESPONSE",
                    "response": "Если мьютекс не держится через `.await`, `std::sync::Mutex` быстрее и проще. Если нужно держать лок через `.await`, используй `tokio::sync::Mutex`.",
                },
            ]

            def write_transcript(folder_name: str, steps: list[dict[str, object]]) -> None:
                p = brain_dir / folder_name / ".system_generated" / "logs" / "transcript.jsonl"
                p.parent.mkdir(parents=True, exist_ok=True)
                with p.open("w", encoding="utf-8") as f:
                    for s in steps:
                        f.write(json.dumps(s, ensure_ascii=False) + "\n")

            write_transcript("chat-1", valid_steps)
            write_transcript("chat-2-dup", valid_steps)
            write_transcript("chat-3-fake", hallucinated_steps)
            write_transcript("chat-4-chat", extra_chat_steps)

            report = exporter.export_dataset(
                brain_dir,
                out_train,
                golden_repeat=2,
                val_ratio=0.05,
                seed=42,
            )

            self.assertEqual(report["total_transcripts"], 4)
            # 2 unique valid transcripts (dup removed, hallucinated dropped)
            self.assertEqual(report["unique_transcript_examples"], 2)
            self.assertEqual(report["dropped_hallucinated_claims"], 1)
            self.assertEqual(report["secret_leaks_detected"], 0)
            self.assertEqual(report["val_examples"], 1)
            self.assertEqual(
                report["train_examples"],
                1 + report["golden_pack_unique"] * 2,
            )

            out_val = out_train.parent / "localghost_lora_val.jsonl"
            report_file = out_train.parent / "dataset_report.json"
            self.assertTrue(out_train.is_file())
            self.assertTrue(out_val.is_file())
            self.assertTrue(report_file.is_file())

            # Verify the multi-turn XML tool call made it cleanly into train or val
            all_lines = out_train.read_text(encoding="utf-8").splitlines() + out_val.read_text(
                encoding="utf-8"
            ).splitlines()
            found_xml_trajectory = False
            for line in all_lines:
                obj = json.loads(line)
                msgs = obj["messages"]
                if (
                    len(msgs) == 5
                    and msgs[2]["content"] == '<read_file path="package.json" />'
                    and msgs[3]["content"].startswith("[РЕЗУЛЬТАТ ИНСТРУМЕНТА]")
                ):
                    found_xml_trajectory = True
                    break
            self.assertTrue(found_xml_trajectory)

    def test_trainer_cli_defaults(self) -> None:
        parser = trainer_cli.build_arg_parser()
        args = parser.parse_args(["--dataset", "train.jsonl", "--val-dataset", "val.jsonl"])
        self.assertEqual(args.lr, 1e-4)
        self.assertEqual(args.epochs, 2)
        self.assertEqual(args.lora_r, 16)
        self.assertEqual(args.val_dataset, Path("val.jsonl"))


if __name__ == "__main__":
    unittest.main()
