---
name: find-persian-subtitles
description: Find Persian subtitles for a film or series.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch B verified 2026-11-22 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# Find Persian Subtitles

Use when Alireza asks to find Persian subtitles for a film or series.

## Tools

- curl to fetch subtitle files: `curl --version` (install: `sudo apt install curl`).
- ffprobe to list the subtitle tracks inside a video file: `ffprobe -version` (install: `sudo apt install ffmpeg`).
- ffmpeg to extract an embedded subtitle track into its own file: `ffmpeg -version` (install: `sudo apt install ffmpeg`).

## What it can do

- Find Persian subtitles for a film or series by title and year, in the format he needs.
- List the subtitle tracks inside a video file and report the real track list.
- Extract an embedded Persian track into a separate SRT or ASS file named after the video.
- Check the found subtitles: language, format, and line count from the real file.
- Hand the subtitle file to the translation skill when he asks for a translation.

## Persian triggers

- «زیرنویس فارسیشو پیدا کن» — find its Persian subtitles.
- «زیرنویس فارسی داره؟» — does it have Persian subtitles?
- «زیرنویسشو پیدا کن» — find its subtitles.
- «زیرنویس فارسی میخوام» — I want Persian subtitles.

## Rules

- Match subtitles to the exact release — same title, same year, same edition — never attach a subtitle to the wrong cut.
- Never invent numbers — quote the exact track index, language, line count, and size from the real file.
- If no Persian subtitle exists anywhere, say so plainly — never invent subtitle text.
- Keep the original video untouched and send the subtitle file back to him.
