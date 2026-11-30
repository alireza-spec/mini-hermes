---
name: video-download-yt-dlp
description: Download videos and audio from links (YouTube and other sites) with yt-dlp.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch C, verified 2026-11-22); size matches the box-verified byte count (1148 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Video Download (yt-dlp)

## Download

- `yt-dlp -f "bestvideo[height<=720]+bestaudio/best" -o "/root/dl/%(title)s.%(ext)s" URL`
- Audio only: `yt-dlp -x --audio-format mp3 -o "/root/dl/%(title)s.%(ext)s" URL`
- Ask the user which quality first if it matters (360p/480p/720p/1080p/best); default 720p.
- Show real progress: run yt-dlp and report its actual output (size, speed, ETA). Never invent numbers.

## After download

- Report the real file: `ls -lh` the file, `ffprobe` for duration/resolution.
- Send the file back if under 20 MB (Telegram bot limit); bigger files go via link, never split silently.
- Clean up the /root/dl file only after the user confirms he has it.

## Limits

- Some sites region/age-restrict or rate-limit; say so plainly, never fake a download.
- Respect the site's rules; no bypassing.

## Accuracy rule

- NEVER invent numbers — sizes, durations, qualities come from the real command output.

## Install

- `pip install yt-dlp` (or `uv pip install yt-dlp`); ffmpeg already installed.
