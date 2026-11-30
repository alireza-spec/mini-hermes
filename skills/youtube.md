---
name: youtube
description: Work with YouTube for Alireza — search videos, read titles and durations, and download what he asks for.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch R, verified 2026-11-24); size matches the box-verified byte count (1231 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# YouTube

Use when Alireza asks about a YouTube video or channel — find it, check it, or download it.

## Tools

- yt-dlp to search, read info, and download: `yt-dlp --version` (install: `pip install yt-dlp`).
- ffmpeg to convert or trim a download: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- jq to read JSON info: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Search YouTube by title or topic and list the real results with durations.
- Read a video title, channel, upload date, duration, and view count.
- Download a video or just its audio in the quality Alireza asked for.
- Download a whole playlist or channel, one video at a time, and report each file.
- List a channel latest videos with their real upload dates.

## Rules

- Show the real search results before downloading anything — never guess a video.
- Download only what Alireza asked for, in the quality he asked for.
- Report the exact file path, size, and duration from the real file.
- Never invent numbers — quote the exact views, duration, and size from the real output.
