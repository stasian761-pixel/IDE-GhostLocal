#!/usr/bin/env python3
"""100% offline smart screenshot OCR with DevTools severity detection & 2D layout reconstruction.

Uses only local PIL + rapidocr_onnxruntime (zero network calls).
"""

from __future__ import annotations

import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable, Sequence

from PIL import Image

UPSCALE_MIN_WIDTH = 1400
UPSCALE_MIN_HEIGHT = 900
UPSCALE_FACTOR = 2
SOURCE_COLUMN_X_RATIO = 0.55

_SOURCE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"^\(?(?:index|anonymous)\)?:\d+(?::\d+)?$", re.IGNORECASE),
    re.compile(r"^VM\d+:\d+(?::\d+)?$", re.IGNORECASE),
    re.compile(
        r"^[^\s]{2,140}\.(?:js|mjs|cjs|ts|tsx|jsx|html|htm|css|php|py|gz|tgz|zip|tar|wasm|json|vue|svelte)(?:\?[^\s]{0,120})?:\d+(?::\d+)?$",
        re.IGNORECASE,
    ),
    re.compile(r"^[^\s]{3,140}:\d+(?::\d+)?$"),
)

_OCR_TYPO_REPLACEMENTS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"Promise\.a[l1iI]{2}[Ss]ettled"), "Promise.allSettled"),
    (re.compile(r"\bjguery\b", re.IGNORECASE), "jquery"),
    (re.compile(r"\bHTMLSpanE[1lI]ement\b"), "HTMLSpanElement"),
    (re.compile(r"\bHTMLE[1lI]ement\b"), "HTMLElement"),
    (re.compile(r"\bmi[l1I]{2}iseconds\b", re.IGNORECASE), "milliseconds"),
    (re.compile(r"\bdetai[1I]s\b", re.IGNORECASE), "details"),
    (re.compile(r"\bwi(?:i|1)[l1]\b"), "will"),
    (re.compile(r"\bFa[1I]lback\b"), "Fallback"),
    (re.compile(r"\bfa[1I]lback\b"), "fallback"),
    (re.compile(r"\bTab1eInit\b"), "TableInit"),
)

_ERROR_TEXT_MARKERS: tuple[str, ...] = (
    "uncaught",
    "typeerror",
    "referenceerror",
    "syntaxerror",
    "rangeerror",
    "blocked script",
    "permissions policy violation",
    "runtime.lasterror",
    "failed to load resource",
    "err_blocked_by_client",
    "err_failed",
    "refused to execute",
    "refused to load",
    "cors policy",
)

_WARN_TEXT_MARKERS: tuple[str, ...] = (
    "[intervention]",
    "warning",
    "attempted to show",
    "is not included",
    "slow network is detected",
    "fallback font",
    "deprecated",
    "deprecation",
)

_DEVTOOLS_CONSOLE_MARKERS: tuple[str, ...] = (
    "console",
    "uncaught",
    "[intervention]",
    "permissions policy",
    "runtime.lasterror",
    "blocked script",
    "preserve log",
    "default levels",
    "gtm.js",
    "jquery",
    "promise.allsettled",
    "fallback font",
    "devtools",
)

_DEVTOOLS_NETWORK_MARKERS: tuple[str, ...] = (
    "waterfall",
    "initiator",
    "transferred",
    "fetch/xhr",
    "disable cache",
    "no throttling",
    "preserve log",
    "status",
)

_STACK_TRACE_MARKERS: tuple[str, ...] = (
    "traceback (most recent call last)",
    "panicked at",
    "caused by:",
    "stack backtrace",
    "exception in thread",
    "at line ",
)

DEVTOOLS_QA_HINT = (
    "[QA-ПОДСКАЗКА ДЛЯ DEVTOOLS CONSOLE]:\n"
    "1. Правая колонка `[source: ...]` — это URL/страница и строка скрипта, а НЕ скачиваемый файл.\n"
    "2. `[Intervention] Slow network... Fallback font` — подмена шрифта браузером, а НЕ обрыв загрузки.\n"
    "3. `runtime.lastError` — шум браузерных расширений, отделяй от багов сайта.\n"
    "4. `gtm.js` / `AW-` / `fbevents.js` / `company-target` / `di.js` — 3rd-party трекеры, отделяй от 1st-party багов сайта."
)


@dataclass(frozen=True)
class OcrBox:
    """OCR bounding box in original image coordinates."""

    x1: float
    y1: float
    x2: float
    y2: float
    text: str
    score: float = 1.0

    @property
    def y_center(self) -> float:
        return (self.y1 + self.y2) / 2.0

    @property
    def height(self) -> float:
        return max(1.0, self.y2 - self.y1)


@dataclass(frozen=True)
class FormattedRow:
    """Reconstructed logical row with severity and optional DevTools source column."""

    severity: str
    text: str
    source: str | None = None

    def render(self) -> str:
        if self.source:
            return f"[{self.severity}] {self.text}  [source: {self.source}]"
        return f"[{self.severity}] {self.text}"


def fix_monospace_ocr_typos(text: str) -> str:
    """Fix frequent monospace OCR confusions (1/l/I, g/q) in DevTools screenshots."""
    result = text
    for pattern, replacement in _OCR_TYPO_REPLACEMENTS:
        result = pattern.sub(replacement, result)
    return result


def _normalize_source_candidate(text: str) -> str:
    """Collapse OCR-inserted spaces around '?' and ':' in DevTools source references."""
    normalized = text.strip()
    normalized = re.sub(r"\s+\?", "?", normalized)
    normalized = re.sub(r"\s*:\s*(?=\d+(?:\s*:\s*\d+)?$)", ":", normalized)
    return normalized


def is_devtools_source_token(text: str) -> bool:
    """Return True if token looks like DevTools right-column source reference (file:line)."""
    token = _normalize_source_candidate(text)
    if len(token) < 4 or " " in token:
        return False
    # Exclude timestamps like 12:34:56, pure ratios like 16:9, or URLs like https://...
    if re.fullmatch(r"\d{1,2}:\d{2}(?::\d{2})?", token):
        return False
    if "://" in token or token.startswith("(") and token.endswith(")"):
        return False
    return any(pattern.match(token) for pattern in _SOURCE_PATTERNS)


def _split_trailing_source_token(text: str) -> tuple[str, str | None]:
    """If RapidOCR merged the right-aligned DevTools file:line into the main box, split it off."""
    stripped = text.strip()
    if not stripped or " " not in stripped:
        return stripped, None
    # Do not split stack frame lines like `at HTMLSpanElement.<anonymous> (file.js:325:67)`
    if stripped.endswith(")"):
        return stripped, None
    parts = stripped.rsplit(" ", 1)
    if len(parts) != 2:
        return stripped, None
    left, right = parts[0].strip(), _normalize_source_candidate(parts[1])
    if left and is_devtools_source_token(right):
        return left, right
    return stripped, None


def prepare_image_for_ocr(image: Image.Image) -> tuple[Image.Image, float]:
    """Upscale small screenshots 2x with LANCZOS for crisp monospace OCR."""
    rgb = image.convert("RGB")
    width, height = rgb.size
    if width < UPSCALE_MIN_WIDTH or height < UPSCALE_MIN_HEIGHT:
        resampling = getattr(Image, "Resampling", Image).LANCZOS
        upscaled = rgb.resize(
            (width * UPSCALE_FACTOR, height * UPSCALE_FACTOR),
            resampling,
        )
        return upscaled, float(UPSCALE_FACTOR)
    return rgb, 1.0


def rescale_ocr_results(
    raw_results: Sequence[tuple[Sequence[Sequence[float]], str, float]] | None,
    scale: float,
) -> list[OcrBox]:
    """Convert RapidOCR polygon results back into original image coordinates."""
    if not raw_results:
        return []
    inv = 1.0 / scale if scale > 0 else 1.0
    boxes: list[OcrBox] = []
    for item in raw_results:
        if len(item) < 2:
            continue
        poly = item[0]
        raw_text = str(item[1]).strip()
        score = float(item[2]) if len(item) >= 3 and item[2] is not None else 1.0
        if not raw_text or not poly:
            continue
        xs = [float(pt[0]) * inv for pt in poly]
        ys = [float(pt[1]) * inv for pt in poly]
        cleaned = fix_monospace_ocr_typos(raw_text)
        boxes.append(
            OcrBox(
                x1=min(xs),
                y1=min(ys),
                x2=max(xs),
                y2=max(ys),
                text=cleaned,
                score=score,
            )
        )
    return boxes


def group_boxes_into_rows(boxes: Sequence[OcrBox]) -> list[list[OcrBox]]:
    """Group OCR boxes with similar Y-centers into logical rows sorted top-to-bottom, left-to-right."""
    if not boxes:
        return []

    sorted_boxes = sorted(boxes, key=lambda b: (b.y_center, b.x1))
    rows: list[list[OcrBox]] = []

    for box in sorted_boxes:
        placed = False
        for row in reversed(rows):
            avg_y = sum(b.y_center for b in row) / len(row)
            avg_h = sum(b.height for b in row) / len(row)
            tolerance = max(6.0, max(avg_h, box.height) * 0.65)
            if abs(box.y_center - avg_y) <= tolerance:
                row.append(box)
                placed = True
                break
        if not placed:
            rows.append([box])

    for row in rows:
        row.sort(key=lambda b: b.x1)
    rows.sort(key=lambda r: sum(b.y_center for b in r) / len(r))
    return rows


def _is_error_rgb(r: float, g: float, b: float) -> bool:
    """Detect light/dark DevTools error row background (pink/red/maroon, not yellow/amber)."""
    return (r - g) >= 12.0 and (r - b) >= 12.0 and (g - b) < 12.0


def _is_warn_rgb(r: float, g: float, b: float) -> bool:
    """Detect light/dark DevTools warning row background (yellow/amber)."""
    light_warn = r >= 180.0 and g >= 160.0 and (r - b) >= 22.0 and (g - b) >= 15.0
    dark_warn = (
        40.0 <= r < 180.0
        and g >= 30.0
        and (r - b) >= 18.0
        and (g - b) >= 12.0
        and abs(r - g) <= 35.0
    )
    return light_warn or dark_warn


def _sample_region_pixels(
    img_rgb: Image.Image,
    x1: int,
    y1: int,
    x2: int,
    y2: int,
) -> list[tuple[int, int, int]]:
    width, height = img_rgb.size
    cx1 = max(0, min(width - 1, x1))
    cy1 = max(0, min(height - 1, y1))
    cx2 = max(cx1 + 1, min(width, x2))
    cy2 = max(cy1 + 1, min(height, y2))
    crop = img_rgb.crop((cx1, cy1, cx2, cy2))
    # Subsample large crops for speed while preserving color accuracy
    cw, ch = crop.size
    step_x = max(1, cw // 48)
    step_y = max(1, ch // 12)
    pixels: list[tuple[int, int, int]] = []
    px = crop.load()
    if px is None:
        return pixels
    for y in range(0, ch, step_y):
        for x in range(0, cw, step_x):
            val = px[x, y]
            pixels.append((int(val[0]), int(val[1]), int(val[2])))
    return pixels


def _median_rgb(pixels: Sequence[tuple[int, int, int]]) -> tuple[float, float, float]:
    """Per-channel median isolates row background RGB from dark text glyphs."""
    if not pixels:
        return (255.0, 255.0, 255.0)
    mid = len(pixels) // 2
    rs = sorted(p[0] for p in pixels)
    gs = sorted(p[1] for p in pixels)
    bs = sorted(p[2] for p in pixels)
    return (float(rs[mid]), float(gs[mid]), float(bs[mid]))


def _detect_gutter_icon_severity(
    img_rgb: Image.Image,
    min_x: float,
    min_y: float,
    max_y: float,
) -> str | None:
    """Inspect left gutter of a row for red error circles or yellow warning triangles."""
    gutter_x2 = int(min_x)
    if gutter_x2 <= 2:
        return None
    gutter_x1 = max(0, gutter_x2 - 44)
    pixels = _sample_region_pixels(img_rgb, gutter_x1, int(min_y) - 2, gutter_x2, int(max_y) + 2)
    if not pixels:
        return None

    red_hits = 0
    yellow_hits = 0
    for r, g, b in pixels:
        if r >= 170 and g >= 110 and (r - b) >= 60 and (g - b) >= 45:
            yellow_hits += 1
        elif r >= 150 and (r - g) >= 50 and (r - b) >= 50 and (g - b) < 40:
            red_hits += 1

    threshold = max(3, int(len(pixels) * 0.015))
    if red_hits >= threshold and red_hits >= yellow_hits:
        return "ERROR"
    if yellow_hits >= threshold:
        return "WARN"
    return None


def detect_row_severity(
    img_rgb: Image.Image,
    row_boxes: Sequence[OcrBox],
    row_text: str,
) -> str:
    """Determine row severity (ERROR / WARN / INFO) using text markers, row RGB and gutter icon."""
    lower = row_text.lower()
    if any(marker in lower for marker in _ERROR_TEXT_MARKERS):
        return "ERROR"

    if row_boxes:
        min_x = min(b.x1 for b in row_boxes)
        max_x = max(b.x2 for b in row_boxes)
        min_y = min(b.y1 for b in row_boxes)
        max_y = max(b.y2 for b in row_boxes)

        # Sample full row background strip (median eliminates dark text glyph noise)
        bg_pixels = _sample_region_pixels(
            img_rgb,
            max(0, int(min_x) - 16),
            max(0, int(min_y) - 3),
            int(max_x) + 16,
            int(max_y) + 3,
        )
        bg_r, bg_g, bg_b = _median_rgb(bg_pixels)
        if _is_warn_rgb(bg_r, bg_g, bg_b):
            return "WARN"
        if _is_error_rgb(bg_r, bg_g, bg_b):
            return "ERROR"

        gutter_sev = _detect_gutter_icon_severity(img_rgb, min_x, min_y, max_y)
        if gutter_sev == "ERROR":
            return "ERROR"

        if any(marker in lower for marker in _WARN_TEXT_MARKERS):
            return "WARN"

        if gutter_sev == "WARN":
            return "WARN"
    elif any(marker in lower for marker in _WARN_TEXT_MARKERS):
        return "WARN"

    return "INFO"


def reconstruct_rows(
    img_rgb: Image.Image,
    boxes: Sequence[OcrBox],
) -> list[FormattedRow]:
    """Reconstruct logical rows with severity tags and separated DevTools source column."""
    orig_w, _ = img_rgb.size
    grouped = group_boxes_into_rows(boxes)
    formatted: list[FormattedRow] = []

    for row_boxes in grouped:
        main_parts: list[str] = []
        source_parts: list[str] = []
        for idx, box in enumerate(row_boxes):
            is_right_col = box.x1 > SOURCE_COLUMN_X_RATIO * orig_w or (
                box.x1 > 0.40 * orig_w and box.x2 > 0.85 * orig_w
            )
            is_right_source = (
                is_right_col
                and is_devtools_source_token(box.text)
                and (len(row_boxes) > 1 or idx > 0)
            )
            if is_right_source:
                source_parts.append(_normalize_source_candidate(box.text))
            else:
                main_parts.append(box.text)

        if not main_parts and source_parts:
            main_parts = source_parts
            source_parts = []

        main_text = " ".join(main_parts).strip()
        source_text = " ".join(source_parts).strip() or None
        if not main_text:
            continue

        if source_text is None:
            main_text, source_text = _split_trailing_source_token(main_text)

        full_text_for_check = f"{main_text} {source_text or ''}".strip()
        severity = detect_row_severity(img_rgb, row_boxes, full_text_for_check)
        formatted.append(FormattedRow(severity=severity, text=main_text, source=source_text))

    return formatted


def detect_screenshot_type(rows: Iterable[FormattedRow]) -> str:
    """Auto-classify screenshot as DevTools Console, DevTools Network, Stack Trace / Logs, or UI / General."""
    row_list = list(rows)
    joined = "\n".join(r.render() for r in row_list).lower()
    has_source_col = any(r.source is not None for r in row_list)
    err_warn_count = sum(1 for r in row_list if r.severity in ("ERROR", "WARN"))

    network_hits = sum(1 for m in _DEVTOOLS_NETWORK_MARKERS if m in joined)
    if network_hits >= 3 and "console" not in joined:
        return "DevTools Network"

    console_hits = sum(1 for m in _DEVTOOLS_CONSOLE_MARKERS if m in joined)
    if console_hits >= 2 or (has_source_col and (console_hits >= 1 or err_warn_count >= 1)):
        return "DevTools Console"

    if any(m in joined for m in _STACK_TRACE_MARKERS):
        return "Stack Trace / Logs"

    return "UI / General"


def format_ocr_report(rows: Sequence[FormattedRow]) -> str:
    """Build final structured OCR output with header, optional QA triage hint, and tagged rows."""
    if not rows:
        return ""
    screen_type = detect_screenshot_type(rows)
    err_count = sum(1 for r in rows if r.severity == "ERROR")
    warn_count = sum(1 for r in rows if r.severity == "WARN")
    info_count = sum(1 for r in rows if r.severity == "INFO")

    lines = [
        f"[ТИП СКРИНШОТА: {screen_type} | ERROR: {err_count} | WARN: {warn_count} | INFO: {info_count}]"
    ]
    if screen_type == "DevTools Console":
        lines.append(DEVTOOLS_QA_HINT)
    lines.extend(r.render() for r in rows)
    return "\n".join(lines)


def run_smart_ocr(image_path: Path) -> str:
    """Execute full offline OCR pipeline on an image file."""
    import numpy as np  # local import to keep pure helpers lightweight for unit tests
    from rapidocr_onnxruntime import RapidOCR

    with Image.open(image_path) as raw_img:
        orig_rgb = raw_img.convert("RGB")
        prepared_img, scale = prepare_image_for_ocr(orig_rgb)
        engine = RapidOCR()
        raw_results, _ = engine(np.array(prepared_img))
        boxes = rescale_ocr_results(raw_results, scale)
        rows = reconstruct_rows(orig_rgb, boxes)
        return format_ocr_report(rows)


def main(argv: Sequence[str]) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    if len(argv) < 2 or not argv[1].strip():
        print("Usage: smart_screenshot_ocr.py <image_path>", file=sys.stderr)
        return 2

    image_path = Path(argv[1])
    if not image_path.is_file():
        print(f"Image file not found: {image_path}", file=sys.stderr)
        return 1

    try:
        report = run_smart_ocr(image_path)
    except Exception as exc:  # noqa: BLE001
        print(f"Smart OCR failed: {exc}", file=sys.stderr)
        return 1

    if report:
        print(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
