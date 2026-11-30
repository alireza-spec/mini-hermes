---
name: excel-spreadsheets
description: Create, edit, and convert Excel spreadsheets — values, formulas, tables — with exact numbers, using openpyxl and LibreOffice.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch I, verified 2026-11-24); size matches the box-verified byte count (1852 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Excel Spreadsheets

Use when Alireza asks for a spreadsheet — make one, edit one he sends, or convert it to another format.

## Tools

- openpyxl: `python3 -c "import openpyxl"` (install: `pip install openpyxl`).
- LibreOffice headless for conversion: `soffice --version` (install: `sudo apt install libreoffice-calc`).
- pandoc/csv tools for plain-text conversion: `pandoc --version`.

## What it can do

- Create a .xlsx: sheets, headers, rows, formulas (SUM, AVERAGE, counts), bold headers, column widths.
- Edit a .xlsx he sends: add rows, fix values, add a formula, add a sheet, sort or filter.
- Convert: .xlsx to CSV (one file per sheet), .xlsx to PDF (`soffice --headless --convert-to pdf file.xlsx`), CSV to .xlsx.
- Read a spreadsheet back to him: the exact values, row by row — never a summary that invents totals.
- Check a sheet: row counts, totals, and any formula errors, and report the exact numbers.

## Rules

- There is no real MS Office on this Linux box — work goes through libraries (openpyxl + LibreOffice). Values and formulas stay exact, but fancy complex formatting may not survive perfectly — say so when it matters.
- Never invent numbers — every total, count, and value must come from the real file. Recompute totals from the cells, never guess.
- Persian headers need RTL care — check the output before sending.
- Work on a copy in /root/dl/ — never overwrite the original he sent.
- Files from Telegram must be under 20 MB; bigger files come via link — download the link first, edit, then send back the same way (Telegram if under 20 MB, otherwise a download link).
- Send the finished file back in the chat; name it clearly.
