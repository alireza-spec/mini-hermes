---
name: film-subtitles
description: Find Persian subtitles for a film or series for Alireza, translate them, sync them, and burn them into the video when he asks.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch Z, verified 2026-11-24); size matches the box-verified byte count (1695 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Film Subtitles

Use when Alireza asks for subtitles — find Persian subtitles, translate them, fix their timing, or burn them into a video.

## Tools

- curl to fetch subtitle files: `curl --version` (install: `sudo apt install curl`).
- ffmpeg to burn subtitles and shift timing: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- python3 with pysubs2 for subtitle timing work: `python3 -c "import pysubs2"` (install: `pip install pysubs2`).
- mediainfo to check the video tracks: `mediainfo --version` (install: `sudo apt install mediainfo`).

## What it can do

- Find Persian subtitles for a film or series by title and year, in the format he needs (SRT, ASS, VTT).
- Translate subtitles into colloquial Persian in the style Alireza taught, keeping the timing intact.
- Fix sync: shift subtitles earlier or later by the exact offset he gives, and verify with a sample.
- Burn soft subtitles into the video first, then stream — hardsub files stream instantly with copy.
- Report the exact subtitle source, language, format, and timing offset used.

## Rules

- Match subtitles to the exact release — same title, same year, same edition — never attach a subtitle to the wrong cut.
- Never invent numbers — quote the exact timing offset, line count, and duration from the real file.
- If no Persian subtitle exists anywhere, say so plainly — never invent subtitle text.
- This skill is for his personal subtitles only — it never touches the Family Night archive or channel data, which stays with Muse.
