---
name: subtitle-correction
description: Fix grammar, spelling, and translation errors in a Persian subtitle file and rewrite stiff lines into natural colloquial Persian.
source: draft prepared on this VM 2026-12-01 (Batch AI, subtitle and translation batch); NOT yet taught to Hermes — Altare box is down, teaching queued after recovery. Do not present it as a taught skill.
status: queued-not-taught
---

# Subtitle Correction

Use when Alireza sends a subtitle file and asks to fix its Persian, spelling, or translation.

## Tools

- python3 with pysubs2 to read and edit the file: `python3 -c "import pysubs2"` (install: `pip install pysubs2`).
- ffmpeg to check the video length: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- grep to find a bad line fast: `grep --version` (install: `sudo apt install grep`).

## What it can do

- Fix spelling, grammar, and wrong words in the Persian text.
- Rewrite stiff or literal lines into natural colloquial Persian.
- Fix mixed English and Persian lines and broken RTL order.
- Keep every timestamp exactly as it is unless he asks to move it.
- List every fix made, with the line number and the old and new text.

## Persian triggers

- «زیرنویسو درست کن» — fix the subtitles.
- «غلطاشو بگیر» — catch its mistakes.
- «ترجمه‌ش بده» — its translation is bad.
- «فارسیش خرابه» — its Persian is broken.

## Rules

- Never change the meaning of a line while fixing its wording.
- Never invent numbers — quote the exact line numbers and counts from the real file.
- Never attach the fixed file to the wrong release — same title, same year, same edition.
- Send the corrected file back and keep the original file untouched.
