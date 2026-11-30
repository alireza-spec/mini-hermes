---
name: subtitle-sync-timing
description: Shift, stretch, and sync Persian subtitles to the voices in a video, fix drift, and verify the timing with a sample.
source: draft prepared on this VM 2026-12-01 (Batch AI, subtitle and translation batch); NOT yet taught to Hermes — Altare box is down, teaching queued after recovery. Do not present it as a taught skill.
status: queued-not-taught
---

# Subtitle Sync and Timing

Use when Alireza says the subtitles are early, late, or drift away from the voices.

## Tools

- ffmpeg to shift subtitle timing: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- ffprobe to read the video duration: `ffprobe -version` (install: `sudo apt install ffmpeg`).
- python3 with pysubs2 to shift and stretch times: `python3 -c "import pysubs2"` (install: `pip install pysubs2`).

## What it can do

- Measure the exact offset between the voices and the subtitle lines.
- Shift the whole file earlier or later by the exact offset he gives.
- Stretch or squeeze the timing when the drift grows through the film.
- Check the fix on a sample at the start, middle, and end.
- Report the exact offset used and the first and last line checked.

## Persian triggers

- «زیرنویس عقبه» — the subtitles lag behind.
- «زیرنویس جلوئه» — the subtitles run ahead.
- «هماهنگ نیست» — it is not in sync.
- «تاخیر داره» — it has a delay.

## Rules

- Never guess the offset — measure it from the real audio and the real file.
- Never invent numbers — quote the exact offset, duration, and line count from the real file.
- Never attach the synced file to the wrong release — same title, same year, same edition.
- Keep the Persian text untouched unless he also asks for a wording fix.
