---
name: office-files
description: Make, edit, convert, compress, extract, and summarize Office files — Word, Excel, PowerPoint, PDF — with every file verified on disk before delivery.
source: Mini-Hermes v6.3 SILCO-PARITY port, OFFICE section (2026-12-01), code-only. New module office.js + docstool.py extract/compress + this text.
status: wired-new
---

# Office Files

Use when Alireza wants any Office file made, changed, converted, compressed, or summarized — Word, Excel, PowerPoint, PDF, and the rest.

## What it can do

- Create docx/xlsx/pptx/pdf from scratch (title + lines).
- Edit: append/replace text (docx), set/append cells (xlsx), add a slide (pptx).
- Convert with LibreOffice headless (e.g. docx/xlsx/pptx -> PDF).
- Compress docx/xlsx/pptx (re-zip, then re-open to prove the file still works).
- Extract full text; summarize with the AI brain, or extractively without it.

## Rules — the honesty rule, no exceptions

- Never say a file was made/edited/converted/compressed until it really ran AND the output was verified on disk (file exists, real counts re-read: paragraphs/rows/slides/pages/bytes). The verification evidence is part of the reply.
- A failure returns the real error, never a success claim.
- PDF compression needs Ghostscript (not installed) — refuse plainly, never fake it.
- LibreOffice is installed by .devcontainer/setup-media-tools.sh (~450 MB) and was verified present (soffice 24.2.7.2); conversion is real headless soffice, not a rename.
- Live status (umbrella bar): converts/compresses/summaries are long tasks — they report phases (Working) through onProgress, updated in place on the same message with a Stop button, by the presentation layer. No fixed button grid, no dead buttons; buttons under the answer are contextual (from buttons.js) and do their real function.
