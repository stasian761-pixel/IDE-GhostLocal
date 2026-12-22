#!/usr/bin/env python3
"""Unit tests for scripts/ocr/smart_screenshot_ocr.py."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

# Ensure scripts/ocr is importable when invoked from repo root
sys.path.insert(0, str(Path(__file__).resolve().parent))

import smart_screenshot_ocr as ocr  # noqa: E402


class TestSmartScreenshotOcr(unittest.TestCase):
    def test_fix_monospace_ocr_typos(self) -> None:
        self.assertEqual(
            ocr.fix_monospace_ocr_typos("Uncaught TypeError: Promise.al1Settled is not a function"),
            "Uncaught TypeError: Promise.allSettled is not a function",
        )
        self.assertEqual(
            ocr.fix_monospace_ocr_typos("Promise.alisettled failed in jguery.min.js"),
            "Promise.allSettled failed in jquery.min.js",
        )
        self.assertEqual(
            ocr.fix_monospace_ocr_typos(
                "at HTMLSpanE1ement.<anonymous> took 5 mi11iseconds for more detai1s wiil load"
            ),
            "at HTMLSpanElement.<anonymous> took 5 milliseconds for more details will load",
        )
        self.assertEqual(
            ocr.fix_monospace_ocr_typos("Tab1eInit: 52ms Fa1lback"),
            "TableInit: 52ms Fallback",
        )

    def test_adaptive_upscale_small_vs_large(self) -> None:
        small = Image.new("RGB", (600, 400), (255, 255, 255))
        prepared_small, scale_small = ocr.prepare_image_for_ocr(small)
        self.assertEqual(scale_small, 2.0)
        self.assertEqual(prepared_small.size, (1200, 800))

        large = Image.new("RGB", (1920, 1080), (255, 255, 255))
        prepared_large, scale_large = ocr.prepare_image_for_ocr(large)
        self.assertEqual(scale_large, 1.0)
        self.assertEqual(prepared_large.size, (1920, 1080))

    def test_group_boxes_into_rows_2d_sorting_and_source_separation(self) -> None:
        img = Image.new("RGB", (1000, 300), (255, 255, 255))
        # Out-of-order boxes across two rows, with right-column DevTools source tokens
        boxes = [
            ocr.OcrBox(700, 120, 960, 140, "gtm.js ?id=GTM-123 :645"),
            ocr.OcrBox(40, 20, 400, 40, "getSwTableHtmlTemporaryExtraction"),
            ocr.OcrBox(40, 122, 480, 142, "Uncaught TypeError: Promise.allSettled is not a function"),
            ocr.OcrBox(680, 19, 950, 39, "STM32CubeIDE-1.9.0.tar.gz:380"),
        ]

        grouped = ocr.group_boxes_into_rows(boxes)
        self.assertEqual(len(grouped), 2)
        self.assertEqual([b.text for b in grouped[0]], [
            "getSwTableHtmlTemporaryExtraction",
            "STM32CubeIDE-1.9.0.tar.gz:380",
        ])
        self.assertEqual([b.text for b in grouped[1]], [
            "Uncaught TypeError: Promise.allSettled is not a function",
            "gtm.js ?id=GTM-123 :645",
        ])

        rows = ocr.reconstruct_rows(img, boxes)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0].source, "STM32CubeIDE-1.9.0.tar.gz:380")
        self.assertIn("[source: STM32CubeIDE-1.9.0.tar.gz:380]", rows[0].render())
        self.assertEqual(rows[1].severity, "ERROR")
        self.assertEqual(rows[1].source, "gtm.js?id=GTM-123:645")
        self.assertIn("[source: gtm.js?id=GTM-123:645]", rows[1].render())

    def test_severity_color_detection_on_synthetic_png_tempfile(self) -> None:
        """Verify ERROR (red/pink), WARN (yellow/amber), INFO (white) detection on synthetic PNG."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            png_path = Path(tmp_dir) / "synthetic_devtools.png"
            img = Image.new("RGB", (900, 240), (255, 255, 255))
            draw = ImageDraw.Draw(img)

            # Row 1 (y=10..55): DevTools light ERROR pink background + red icon in left gutter
            draw.rectangle([0, 10, 900, 55], fill=(253, 237, 237))
            draw.ellipse([12, 24, 26, 38], fill=(220, 40, 40))

            # Row 2 (y=75..120): DevTools light WARN yellow background + amber triangle in left gutter
            draw.rectangle([0, 75, 900, 120], fill=(255, 250, 224))
            draw.polygon([(19, 88), (11, 104), (27, 104)], fill=(235, 175, 10))

            # Row 3 (y=140..185): DevTools light INFO white background
            draw.rectangle([0, 140, 900, 185], fill=(255, 255, 255))

            img.save(png_path, format="PNG")

            with Image.open(png_path) as loaded:
                rgb = loaded.convert("RGB")
                boxes = [
                    ocr.OcrBox(45, 22, 480, 42, "Custom failure message without error keyword"),
                    ocr.OcrBox(650, 22, 860, 42, "app.bundle.js:112"),
                    ocr.OcrBox(45, 88, 480, 108, "Custom notice without warn keyword"),
                    ocr.OcrBox(650, 88, 860, 108, "ui-modal.js:24"),
                    ocr.OcrBox(45, 152, 480, 172, "TableInit: 14.2ms"),
                ]
                rows = ocr.reconstruct_rows(rgb, boxes)

            self.assertEqual([r.severity for r in rows], ["ERROR", "WARN", "INFO"])
            self.assertEqual(rows[0].source, "app.bundle.js:112")
            self.assertEqual(rows[1].source, "ui-modal.js:24")
            self.assertIsNone(rows[2].source)

    def test_dark_theme_severity_colors(self) -> None:
        img = Image.new("RGB", (800, 180), (32, 33, 36))
        draw = ImageDraw.Draw(img)
        draw.rectangle([0, 10, 800, 50], fill=(55, 22, 22))  # dark mode ERROR maroon
        draw.rectangle([0, 65, 800, 105], fill=(62, 50, 14))  # dark mode WARN amber
        draw.rectangle([0, 120, 800, 160], fill=(32, 33, 36))  # dark mode INFO charcoal

        boxes = [
            ocr.OcrBox(40, 20, 400, 40, "Dark error row"),
            ocr.OcrBox(40, 75, 400, 95, "Dark warn row"),
            ocr.OcrBox(40, 130, 400, 150, "Dark info row"),
        ]
        rows = ocr.reconstruct_rows(img, boxes)
        self.assertEqual([r.severity for r in rows], ["ERROR", "WARN", "INFO"])

    def test_devtools_console_autodetect_and_counts(self) -> None:
        rows = [
            ocr.FormattedRow("ERROR", "Uncaught TypeError: Cannot read properties of undefined", "page.js:325"),
            ocr.FormattedRow("ERROR", "Unchecked runtime.lastError: The message port closed", "page.js:1"),
            ocr.FormattedRow("WARN", "[Intervention] Slow network is detected. Fallback font", "page.js:380"),
            ocr.FormattedRow("INFO", "TableInit: 52.5ms", "site.min.js:42092"),
        ]
        report = ocr.format_ocr_report(rows)
        self.assertIn("[ТИП СКРИНШОТА: DevTools Console | ERROR: 2 | WARN: 1 | INFO: 1]", report)
        self.assertIn("[QA-ПОДСКАЗКА ДЛЯ DEVTOOLS CONSOLE]:", report)
        self.assertIn("[source: page.js:325]", report)
        self.assertIn("3rd-party трекеры", report)

    def test_rescale_ocr_results_applies_inverse_scale_and_typo_fixes(self) -> None:
        raw = [
            (
                [[100.0, 200.0], [500.0, 200.0], [500.0, 240.0], [100.0, 240.0]],
                "Promise.al1Settled in jguery",
                0.98,
            )
        ]
        boxes = ocr.rescale_ocr_results(raw, scale=2.0)
        self.assertEqual(len(boxes), 1)
        self.assertEqual(boxes[0].x1, 50.0)
        self.assertEqual(boxes[0].y1, 100.0)
        self.assertEqual(boxes[0].x2, 250.0)
        self.assertEqual(boxes[0].y2, 120.0)
        self.assertEqual(boxes[0].text, "Promise.allSettled in jquery")


if __name__ == "__main__":
    unittest.main()
