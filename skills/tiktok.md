---
name: tiktok
description: Work with TikTok for Alireza — search videos and accounts, read profiles, and download videos he asks for.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch W, verified 2026-11-24); size matches the box-verified byte count (1252 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# TikTok

Use when Alireza asks about TikTok — find a video or account, read a profile, or download a video.

## Tools

- yt-dlp to search TikTok and download videos: `yt-dlp --version` (install: `pip install yt-dlp`).
- ffmpeg to convert or trim a download: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Search TikTok by keyword or hashtag and show the real matching videos.
- Read a video: caption, author, upload date, likes, and view count.
- Read a profile: bio, follower count, and recent videos with real dates.
- Download a TikTok video with or without its sound, as Alireza asked.
- Download a whole account feed or hashtag, one video at a time, and report each file.

## Rules

- Show the real search results before downloading anything — never guess a video.
- Download only what Alireza asked for, in the quality he asked for.
- Report the exact file path, size, and duration from the real file.
- Never invent numbers — quote the exact likes, views, and dates from the real output.
