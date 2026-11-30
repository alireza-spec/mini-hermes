---
name: subtitle-formats-styling
description: Convert Persian subtitles between SRT, ASS, and VTT, style their font and look, fix Persian shaping, and burn them in.
source: draft prepared on this VM 2026-12-01 (Batch AI, subtitle and translation batch); NOT yet taught to Hermes — Altare box is down, teaching queued after recovery. Do not present it as a taught skill.
status: queued-not-taught
---

# Subtitle Formats and Styling

Use when Alireza asks to change a subtitle format, style its look, or burn it into a video.

## Tools

- ffmpeg to convert and burn subtitles: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- ffprobe to read the subtitle streams: `ffprobe -version` (install: `sudo apt install ffmpeg`).
- python3 with pysubs2 to convert the format: `python3 -c "import pysubs2"` (install: `pip install pysubs2`).

## What it can do

- Convert between SRT, ASS, and VTT without losing a line or a timestamp.
- Style Persian subtitles with a clear font, size, and screen position.
- Fix Persian shaping and RTL order so the text reads right on screen.
- Burn the subtitles into a copy of the video when he asks for hardsubs.
- Report the exact format, font, and file size of the finished file.

## Persian triggers

- «فرمتشو عوض کن» — change its format.
- «زیرنویسو بچسبون» — burn the subtitles in.
- «فونتشو درست کن» — fix its font.
- «SRT بده» — give me SRT.

## Rules

- Never lose a line or a timestamp in a format change — verify by counting.
- Never invent numbers — quote the exact line count, duration, and file size from the real file.
- Never attach the finished file to the wrong release — same title, same year, same edition.
- Keep the original video and subtitle files untouched and work on a copy.
