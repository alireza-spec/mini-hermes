---
name: subtitle-quality-audit
description: Check a subtitle file for Alireza and find every defect — missing lines, overlaps, bad timing, encoding, and RTL faults.
source: draft prepared on this VM 2026-12-01 (Batch AI, subtitle and translation batch); NOT yet taught to Hermes — Altare box is down, teaching queued after recovery. Do not present it as a taught skill.
status: queued-not-taught
---

# Subtitle Quality Audit

Use when Alireza asks to check a subtitle file and find everything wrong with it.

## Tools

- python3 with pysubs2 to read every line: `python3 -c "import pysubs2"` (install: `pip install pysubs2`).
- ffmpeg to check the video length: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- mediainfo to check the video tracks: `mediainfo --version` (install: `sudo apt install mediainfo`).

## What it can do

- List every missing, empty, or untranslated line with its number and time.
- Find overlaps, lines that are too long, and lines that flash by too fast.
- Find broken encoding, bad RTL order, and wrong Persian letters.
- Check the timing against the video length and flag lines past the end.
- Give a clean defect list and a pass or fail verdict for the file.

## Persian triggers

- «زیرنویسو چک کن» — check the subtitles.
- «ایراداشو بگو» — tell me its flaws.
- «چیش خرابه» — what is wrong with it.
- «کیفیت زیرنویس چطوره» — how good are the subtitles.

## Rules

- Report only defects found in the real file — never invent a defect.
- Never invent numbers — quote the exact line numbers, times, and counts from the real file.
- Never attach the audit to the wrong release — same title, same year, same edition.
- If the file is clean, say so plainly instead of hunting for faults.
