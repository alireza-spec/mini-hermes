---
name: soundcloud
description: Work with SoundCloud for Alireza — search tracks and artists, read profiles, and download audio he asks for.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch W, verified 2026-11-24); size matches the box-verified byte count (1261 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# SoundCloud

Use when Alireza asks about SoundCloud — find a track or artist, read a profile, or download audio.

## Tools

- yt-dlp to search SoundCloud and download audio: `yt-dlp --version` (install: `pip install yt-dlp`).
- ffmpeg to convert or trim audio: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Search SoundCloud by track or artist and show the real matching results.
- Read a track: title, artist, upload date, duration, and play count.
- Read a profile: bio, follower count, and recent tracks with real dates.
- Download a track or playlist as audio, one file at a time, and report each file.
- List an artist latest uploads with their real upload dates.

## Rules

- Show the real search results before downloading anything — never guess a track.
- Download only what Alireza asked for, in the quality he asked for.
- Report the exact file path, size, and duration from the real file.
- Never invent numbers — quote the exact play counts, durations, and dates from the real output.
