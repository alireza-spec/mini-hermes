---
name: video-convert-trim-compress
description: Convert, trim and compress video files.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch B verified 2026-11-22 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# Video Convert Trim Compress

Use when Alireza asks to convert, trim or compress a video file.

## Tools

- ffmpeg to convert, trim and compress video: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- ffprobe to read the duration, size and format before and after: `ffprobe -version` (install: `sudo apt install ffmpeg`).
- mediainfo to check the video and audio tracks: `mediainfo --version` (install: `sudo apt install mediainfo`).

## What it can do

- Convert a video from one format to another, for example mkv to mp4.
- Trim a video to the exact start and end time he gives.
- Compress a video to a smaller size while keeping the quality he asks for.
- Check the result with ffprobe and report the exact new size, duration and format.
- Keep the audio and video in sync and report the exact track list of the result.

## Persian triggers

- «تبدیلش کن» — convert it.
- «کوتاهش کن» — trim it short.
- «حجمشو کم کن» — make its size smaller.
- «به mp4 تبدیل کن» — convert it to mp4.

## Rules

- Format comes from the filename, never guessed — mkv stays mkv, mp4 stays mp4.
- Never invent numbers — quote the exact start, end, size, and duration from the real output.
- Keep the original video untouched and send the new file back to him.
- If the result loses sound or picture, say so plainly with the exact error — never guess.
