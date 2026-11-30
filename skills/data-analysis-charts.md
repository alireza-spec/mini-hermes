---
name: data-analysis-charts
description: Analyse a CSV or JSON file and make a clear chart — numbers checked, chart built from the real data.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch L, verified 2026-11-24); size matches the box-verified byte count (1446 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Data Analysis Charts

Use when Alireza asks Hermes to analyse data — a list, a CSV, spending, counts — and show it as a chart.

## Tools

- python3 + pandas to analyse tables: `python3 -c "import pandas"` (install: `pip install pandas`).
- matplotlib to draw charts: `python3 -c "import matplotlib"` (install: `pip install matplotlib`).
- jq to read JSON data: `jq --version` (install: `sudo apt install jq`).
- csvkit to inspect a CSV: `csvstat file.csv` (install: `pip install csvkit`).

## What it can do

- Read a CSV or JSON file and report rows, columns, and missing values.
- Compute totals, averages, min and max, and show the working.
- Draw a bar, line, or pie chart from the real data and send the image.
- Compare two sets of numbers side by side, with the difference.
- Find the biggest and smallest items and name them with their values.

## Rules

- Every number in the answer comes from running the code on the real file — never typed by hand.
- Show the row count first, so a wrong file is caught before the analysis.
- A chart uses the exact numbers from the analysis, never rounded guesses.
- Never invent numbers — if a value is missing, say it is missing and do not fill it in.
- Keep the chart readable: big labels, few slices, and the total shown on the chart.
