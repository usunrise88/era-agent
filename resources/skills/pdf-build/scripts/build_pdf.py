#!/usr/bin/env python3
"""Build a PDF from a small Markdown subset with an embedded Unicode font.

Why not the PDF base-14 fonts: Helvetica/Times/Courier are Latin-1 only, so
Cyrillic (and Greek, Armenian, most currency signs) either vanish or turn into
"?". DejaVu Sans is bundled next to this script and embedded into every style,
which keeps "Привет, мир" readable on any viewer, on any OS, offline.

Usage:
    uv run --with reportlab python build_pdf.py \
        --input report.md --output /abs/report.pdf --title "Отчёт"

The output path must not exist: this script creates files, it never overwrites.
"""

from __future__ import annotations

import argparse
import re
import sys

from pathlib import Path

ASSETS = Path(__file__).resolve().parent.parent / "assets"
FONT_FILES = {
    "body": ASSETS / "DejaVuSans.ttf",
    "bold": ASSETS / "DejaVuSans-Bold.ttf",
    "mono": ASSETS / "DejaVuSansMono.ttf",
}

INLINE_CODE = re.compile(r"`([^`]+)`")
BOLD = re.compile(r"\*\*([^*]+)\*\*")
ITALIC = re.compile(r"(?<!\*)\*([^*]+)\*(?!\*)")
HTML_ESCAPE = {"&": "&amp;", "<": "&lt;", ">": "&gt;"}


def escape(text: str) -> str:
    return "".join(HTML_ESCAPE.get(ch, ch) for ch in text)


def inline(text: str) -> str:
    """Markdown inline → reportlab's mini-HTML, escaping everything else."""
    text = escape(text)
    text = INLINE_CODE.sub(r'<font name="BodyMono">\1</font>', text)
    text = BOLD.sub(r"<b>\1</b>", text)
    text = ITALIC.sub(r"<i>\1</i>", text)
    return text


def wrap_long_tokens(text: str, limit: int) -> str:
    """Split runs longer than `limit` (URLs, hashes, base64) so they cannot run off the page.

    Only over-long tokens are touched; normal prose is left for reportlab to reflow.
    """
    out: list[str] = []
    for word in text.split(" "):
        if len(word) <= limit:
            out.append(word)
        else:
            out.extend(word[start : start + limit] for start in range(0, len(word), limit))
    return " ".join(out)


def read_source(path: Path) -> str:
    """Decode as UTF-8; a cp1251 fallback keeps legacy Windows files usable."""
    raw = path.read_bytes()
    for encoding in ("utf-8-sig", "utf-8", "cp1251"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise SystemExit(f"cannot decode {path} as UTF-8 or cp1251")


def parse_blocks(text: str, wrap: int) -> list[tuple[str, object]]:
    """Line-oriented parser for the supported subset; everything else is a paragraph."""
    blocks: list[tuple[str, object]] = []
    paragraph: list[str] = []
    code: list[str] | None = None
    table: list[list[str]] | None = None

    def flush_paragraph() -> None:
        if paragraph:
            blocks.append(("p", wrap_long_tokens(" ".join(paragraph), wrap)))
            paragraph.clear()

    def flush_table() -> None:
        if table:
            # Copy: the list is cleared below and a reference would empty the block.
            blocks.append(("table", [row[:] for row in table]))
            table.clear()

    for raw_line in text.splitlines():
        line = raw_line.rstrip()
        stripped = line.strip()

        if stripped.startswith("```"):
            if code is None:
                flush_paragraph()
                flush_table()
                code = []
            else:
                blocks.append(("code", "\n".join(code)))
                code = None
            continue
        if code is not None:
            code.append(raw_line)
            continue

        if not stripped:
            flush_paragraph()
            flush_table()
            continue

        if stripped.startswith("|") and stripped.endswith("|"):
            flush_paragraph()
            cells = [cell.strip() for cell in stripped.strip("|").split("|")]
            if all(re.fullmatch(r":?-{2,}:?", cell) for cell in cells):
                continue
            table = table or []
            table.append(cells)
            continue

        flush_table()

        heading = re.match(r"^(#{1,6})\s+(.*)$", stripped)
        if heading:
            flush_paragraph()
            blocks.append((f"h{len(heading.group(1))}", heading.group(2)))
            continue

        if stripped.startswith(">"):
            flush_paragraph()
            blocks.append(("quote", stripped.lstrip("> ").strip()))
            continue

        bullet = re.match(r"^[-*+]\s+(.*)$", stripped)
        if bullet:
            flush_paragraph()
            blocks.append(("li", bullet.group(1)))
            continue

        numbered = re.match(r"^\d+[.)]\s+(.*)$", stripped)
        if numbered:
            flush_paragraph()
            blocks.append(("li", numbered.group(1)))
            continue

        paragraph.append(stripped)

    flush_paragraph()
    flush_table()
    if code is not None:
        blocks.append(("code", "\n".join(code)))
    return blocks


def build(args: argparse.Namespace) -> int:
    try:
        from reportlab.lib import colors
        from reportlab.lib.enums import TA_LEFT
        from reportlab.lib.pagesizes import A4, letter
        from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
        from reportlab.lib.units import mm
        from reportlab.pdfbase import pdfmetrics
        from reportlab.pdfbase.ttfonts import TTFont
        from reportlab.platypus import (
            ListFlowable,
            ListItem,
            PageBreak,
            Paragraph,
            Preformatted,
            SimpleDocTemplate,
            Spacer,
            Table,
            TableStyle,
        )
    except ImportError:
        print("reportlab is required — run via `uv run --with reportlab python ...`", file=sys.stderr)
        return 2

    missing = [str(path) for path in FONT_FILES.values() if not path.is_file()]
    if missing:
        print(f"bundled fonts are missing: {', '.join(missing)}", file=sys.stderr)
        return 2

    pdfmetrics.registerFont(TTFont("BodySans", str(FONT_FILES["body"])))
    pdfmetrics.registerFont(TTFont("BodySans-Bold", str(FONT_FILES["bold"])))
    pdfmetrics.registerFont(TTFont("BodyMono", str(FONT_FILES["mono"])))

    source = Path(args.input)
    output = Path(args.output)
    if not source.is_file():
        print(f"input not found: {source}", file=sys.stderr)
        return 2
    if output.exists():
        print(f"refusing to overwrite: {output}", file=sys.stderr)
        return 2

    base = getSampleStyleSheet()["BodyText"]
    body = ParagraphStyle(
        "Body", parent=base, fontName="BodySans", fontSize=11, leading=16, spaceAfter=6, alignment=TA_LEFT
    )
    styles = {
        "h1": ParagraphStyle("H1", parent=body, fontName="BodySans-Bold", fontSize=20, leading=26, spaceAfter=10),
        "h2": ParagraphStyle("H2", parent=body, fontName="BodySans-Bold", fontSize=16, leading=21, spaceAfter=8),
        "h3": ParagraphStyle("H3", parent=body, fontName="BodySans-Bold", fontSize=13, leading=18, spaceAfter=6),
        "h4": ParagraphStyle("H4", parent=body, fontName="BodySans-Bold", fontSize=12, leading=16, spaceAfter=4),
        "quote": ParagraphStyle(
            "Quote",
            parent=body,
            leftIndent=10 * mm,
            textColor=colors.HexColor("#57606a"),
            borderPadding=(0, 0, 0, 6),
        ),
        "cell": ParagraphStyle("Cell", parent=body, fontSize=9.5, leading=13, spaceAfter=0),
        "title": ParagraphStyle("Title", parent=body, fontName="BodySans-Bold", fontSize=24, leading=30, spaceAfter=16),
        "code": ParagraphStyle(
            "Code", parent=body, fontName="BodyMono", fontSize=8.5, leading=12, backColor=colors.HexColor("#f6f8fa")
        ),
    }
    styles["h5"], styles["h6"] = styles["h4"], styles["h4"]

    story: list[object] = []
    if args.title:
        story.append(Paragraph(inline(args.title), styles["title"]))

    page_size = letter if args.page_size == "letter" else A4
    for kind, value in parse_blocks(read_source(source), args.wrap):
        if kind == "p":
            story.append(Paragraph(inline(str(value)), body))
        elif kind in styles and kind.startswith("h"):
            story.append(Paragraph(inline(str(value)), styles[kind]))
        elif kind == "quote":
            story.append(Paragraph(inline(str(value)), styles["quote"]))
        elif kind == "li":
            story.append(ListFlowable([ListItem(Paragraph(inline(str(value)), body), leftIndent=12)], bulletType="bullet"))
        elif kind == "code":
            story.append(Preformatted(str(value), styles["code"]))
            story.append(Spacer(1, 4))
        elif kind == "table":
            rows = value
            width = max(len(row) for row in rows)
            data = [
                [Paragraph(inline(cell), styles["cell"]) for cell in row] + [""] * (width - len(row)) for row in rows
            ]
            table = Table(data, repeatRows=1, hAlign="LEFT")
            table.setStyle(
                TableStyle(
                    [
                        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#d8dee4")),
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f6f8fa")),
                        ("FONTNAME", (0, 0), (-1, 0), "BodySans-Bold"),
                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ]
                )
            )
            story.append(table)
            story.append(Spacer(1, 6))

    if not story:
        story.append(Paragraph("(empty document)", body))

    doc = SimpleDocTemplate(
        str(output),
        pagesize=(page_size[1], page_size[0]) if args.landscape else page_size,
        leftMargin=20 * mm,
        rightMargin=20 * mm,
        topMargin=20 * mm,
        bottomMargin=20 * mm,
        title=args.title or source.stem,
        author="Era Agent",
    )
    doc.build(story)

    pages = getattr(doc, "page", 0)
    print(f"wrote {output} ({pages or '?'} pages, fonts: DejaVu Sans regular/bold/mono embedded)")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Build a Cyrillic-safe PDF from Markdown.")
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--title", default="")
    parser.add_argument("--page-size", choices=("a4", "letter"), default="a4")
    parser.add_argument("--landscape", action="store_true")
    parser.add_argument("--wrap", type=int, default=96, help="wrap long unbreakable tokens at this many chars")
    return build(parser.parse_args())


if __name__ == "__main__":
    raise SystemExit(main())
