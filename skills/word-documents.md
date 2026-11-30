---
name: word-documents
description: Create, edit, and convert Word documents — text, tables, headings — with Persian RTL care, using python-docx and LibreOffice.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch I, verified 2026-11-24); size matches the box-verified byte count (1850 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Word Documents

Use when Alireza asks for a Word document — write one, edit one he sends, or convert it to another format.

## Tools

- python-docx: `python3 -c "import docx"` (install: `pip install python-docx`).
- LibreOffice headless for conversion: `soffice --version` (install: `sudo apt install libreoffice-writer`).
- pandoc for format conversion: `pandoc --version` (install: `sudo apt install pandoc`).

## What it can do

- Create a .docx: headings, paragraphs, tables, bullet lists, bold/italic.
- Edit a .docx he sends: change text, add a section, fix a table, replace a paragraph.
- Convert: .docx to PDF (`soffice --headless --convert-to pdf file.docx`), PDF to .docx via pandoc where it works, .docx to plain text.
- Extract: text, tables, and images out of a .docx he sends.
- Compress a large .docx (downscale embedded images) when he asks.

## Rules

- There is no real MS Office on this Linux box — work goes through libraries (python-docx + LibreOffice). Text, tables and data come out precise, but fancy complex formatting may not survive perfectly — say so when it matters.
- Persian RTL needs care: set right-to-left paragraph properties for Persian text, and check the output before sending.
- Work on a copy in /root/dl/ — never overwrite the original he sent.
- Never invent numbers — read the real content (page count, table rows, word count) from the file first and quote the exact output.
- Files from Telegram must be under 20 MB; bigger files come via link — download the link first, edit, then send back the same way (Telegram if under 20 MB, otherwise a download link).
- Send the finished file back in the chat; name it clearly.
