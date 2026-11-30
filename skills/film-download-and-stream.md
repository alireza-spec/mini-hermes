---
name: film-download-and-stream
description: Find download links for a film or series for Alireza, download it in the quality he wants, and prepare it for streaming.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch Z, verified 2026-11-24); size matches the box-verified byte count (1657 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Film Download and Stream

Use when Alireza asks Hermes to find or download a film or series and get it ready to watch.

## Tools

- curl to fetch pages and files: `curl --version` (install: `sudo apt install curl`).
- yt-dlp for video downloads: `yt-dlp --version` (install: `pip install yt-dlp`).
- ffmpeg to inspect and prepare files: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- aria2c for fast multi-connection downloads: `aria2c --version` (install: `sudo apt install aria2`).

## What it can do

- Find download links for a film or series from the public sources Alireza uses, in the quality and format he asks for.
- Download the file and verify it: real size, duration, and format from ffprobe, never a guess.
- Prepare it for streaming: remux or convert to a stream-ready format, check the audio and video tracks.
- Report the exact link, size, quality, and format — and say plainly when no link exists.
- Hand the prepared file to the telegram-streaming skill when he asks to stream it.

## Rules

- Format comes from the filename, never guessed — mkv stays mkv, mp4 stays mp4.
- Never invent numbers — quote the exact size, duration, bitrate, and speed from the real output.
- If a link is dead or a download fails, quote the exact error and try the next source — never claim a file exists that was not downloaded.
- This skill is for his personal downloads only — it never touches the Family Night archive or channel data, which stays with Muse.
