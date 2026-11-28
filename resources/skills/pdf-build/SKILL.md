---
name: pdf-build
description: 'Build a PDF from Markdown or plain text as a new file, with embedded fonts that render Cyrillic, Greek and CJK correctly. Use when the user wants a PDF out (report, letter, summary, contract) rather than just reading one.'
version: 1.0.0
---

# PDF Build

Turn Markdown/text the user approved into a PDF **file**. This skill writes new files only —
it never edits or overwrites the source.

## Two paths, pick the first that fits

1. **The app's own exporter** — when the PDF is "this conversation / this document, as PDF".
   Call the `print.export_pdf` route with `{title, markdown}`. Chromium renders it, so fonts are
   the system's: Segoe UI has Cyrillic on Windows, Noto/DejaVu on Linux. The user picks the path
   in the save dialog. Do not hand-roll HTML for this case.
2. **This skill's script** — when you need a file at a known path, custom layout, or a build that
   must not depend on system fonts. It embeds `assets/DejaVuSans.ttf` into the PDF, so Cyrillic,
   Greek, Armenian and the common currency/typographic range render on any machine.

```bash
uv run --with reportlab python scripts/build_pdf.py \
  --input /abs/report.md --output /abs/report.pdf --title "Отчёт за ноябрь"
```

`--output` must not exist yet (exit code 2 otherwise) — a rerun with a stale path is a mistake,
not a request to overwrite.

## Cyrillic — the part that actually breaks

Most broken Cyrillic in generated PDFs comes from the built-in PDF base-14 fonts
(`Helvetica`, `Times-Roman`, `Courier`). They are Latin-1 only: a Cyrillic string set in them
either disappears, comes out as `?`, or produces a PDF that looks right in one viewer and empty
in another. Rules:

- **Never** use a base-14 font for non-Latin text. Always embed a TTF with the glyphs.
- Embed with a Unicode-capable writer (`reportlab.pdfbase.ttfonts.TTFont` +
  `pdfmetrics.registerFont`), and set it as every style's `fontName` — body, bold, headings, table
  cells, footers. One unregistered style is enough to lose a word.
- Bold must be a real **bold file**, not the same TTF passed twice: `DejaVuSans-Bold.ttf` is
  bundled next to the regular one. A missing bold face silently downshifts to regular.
- Do not transliterate («Ж» → «Zh») unless the user asked. Do not "fix" characters with
  `errors='replace'`; a `?` in the output is data loss.
- Mixed scripts in one line are fine — DejaVu covers Cyrillic + Latin + Greek. CJK is **not**
  covered: for Chinese/Japanese/Korean output use path 1 (Chromium with the system CJK font).

## Verify before you claim success

Extraction is the cheap proof that glyphs are really there:

```bash
uv run --with pypdf python -c "
import sys
from pypdf import PdfReader
text = ''.join((p.extract_text() or '') for p in PdfReader(sys.argv[1]).pages)
print(len(text), 'chars')
print(text[:400])
" /abs/report.pdf
```

Check three things: the text is non-empty, the Cyrillic comes back as readable words, and the
count is in the ballpark of the input. Empty text with a plausible-looking page means the glyphs
were drawn without an encoding map — rebuild with the embedded font.

## Layout notes

- A4, 20 mm margins, 11 pt body, 1.45 line height by default; `--page-size a4|letter`,
  `--landscape` when a wide table needs it.
- Markdown support is deliberate and small: `#`/`##`/`###`, paragraphs, `-` bullets, `1.`
  numbered lists, `>` quotes, fenced code blocks, `**bold**`, `*italic*`, `` `code` ``, and pipe
  tables. Anything else stays literal text — say so rather than pretending it rendered.
- Long unbreakable strings (URLs, hashes, base64) must wrap: the script wraps at `--wrap` chars
  (default 96) rather than letting them run off the page.
- Headings keep with the next block; tables do not split across pages when they fit on one.

## Report back

Give the absolute output path, page count, and the font actually embedded
(`pdffonts file.pdf` or the script's own summary). If the input had characters outside the
bundled font's coverage, list them — do not let them become `?` silently.
