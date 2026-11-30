---
name: persian-subtitle-translation
description: Translate subtitle files into Persian.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch A verified 2026-11-22 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# Persian Subtitle Translation

Use when Alireza asks to translate a subtitle file into Persian.

## Tools

- python3 to read and write subtitle files: `python3 --version` (install: `sudo apt install python3`).
- curl to fetch a subtitle file: `curl --version` (install: `sudo apt install curl`).
- mediainfo to check the video the subtitles belong to: `mediainfo --version` (install: `sudo apt install mediainfo`).

## What it can do

- Translate a whole subtitle file into colloquial Persian in the style Alireza taught.
- Keep the timing of every line exactly as it is in the original file.
- Keep names, numbers, dates, and links exactly as they are.
- Translate a subtitle file from any language he names into Persian.
- Save the result as a clean UTF-8 SRT file named after the video and count its lines.

## Persian triggers

- «زیرنویسو ترجمه کن» — translate the subtitles.
- «زیرنویس فارسیش کن» — make its subtitles Persian.
- «به فارسی ترجمه کن» — translate it into Persian.
- «زیرنویسشو فارسی کن» — turn its subtitles into Persian.

## Rules

- Match the translation to the exact release — same title, same year, same edition.
- Never invent numbers — quote the exact line count and timing from the real file.
- Never invent subtitle text — if a line is unclear, say so plainly and leave it marked.
- Keep the original subtitle file untouched and send the translated file back to him.
