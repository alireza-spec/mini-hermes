---
name: vertical-video-blurred-bg
description: Turn a horizontal video into a 9:16 vertical one for stories and reels — blurred background, original video centered.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch G, verified 2026-11-24); size matches the box-verified byte count (1839 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Vertical Video with Blurred Background

Use when Alireza sends a horizontal video and asks for a story/reel version — vertical 9:16, with the video in the middle and a blurred copy behind it.

## Tools

- ffmpeg (already installed): `ffmpeg -version`.
- ffprobe for real file info: `ffprobe -version`.

## How

- Output 1080x1920 (9:16), audio copied, video re-encoded once:
  `ffmpeg -i in.mp4 -filter_complex "[0:v]split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=20:5[bg];[b]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2" -c:a copy -c:v libx264 -pix_fmt yuv420p out.mp4`
- If the source is already vertical, say so and just resize to 1080x1920 instead.
- If he wants text on top (a title or his handle), render it as a PNG with Pillow + Raqm first and add it as a second overlay — NEVER ffmpeg drawtext for Persian.
- For a photo instead of a video: same trick with one frame — `ffmpeg -loop 1 -i in.jpg -filter_complex "[0:v]split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=20:5[bg];[b]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2" -t 5 out.mp4` — or keep it a still image with ImageMagick.

## Rules

- Work on a copy in /root/dl/ — never overwrite the original he sent.
- Never invent numbers — read duration, size and resolution from ffprobe first and quote the exact output.
- Files from Telegram must be under 20 MB; bigger files come via link — download the link first, edit, then send back the same way (Telegram if under 20 MB, otherwise a download link).
- Send the finished video back in the chat; name it clearly (original name + vertical).
