---
name: watermark
description: Add Alireza's handle as a watermark on a video or photo.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch D, verified 2026-11-22); WARNING: this draft is 1440 bytes but the box-verified copy was 1485 bytes, so the live box text had later edits this draft does not have.
status: verified-draft
---

# Watermark

Use when Alireza asks to put his handle on a video or photo.

## Tools

- ffmpeg: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- Pillow for image watermarks: `pip install pillow` (Persian text needs libraqm: `sudo apt install libraqm0`).
- ImageMagick as fallback: `sudo apt install imagemagick`.

## Rules

- The watermark is his handle (@HashtagAlireza) unless he says otherwise — never invent a different handle.
- Keep it small, bottom-right, semi-transparent; never cover faces or main action.
- Persian handle text must be pre-rendered with Pillow/Raqm (ffmpeg drawtext cannot shape RTL); Latin handle can use drawtext directly.
- Never re-encode more than needed: video uses `-c:a copy`, photo keeps quality.

## Steps

1. Confirm the handle text and position (default: bottom-right, small, 60% opacity).
2. Video: `ffmpeg -i in.mp4 -vf "drawtext=text='@HashtagAlireza':fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:fontsize=28:fontcolor=white@0.6:x=w-tw-20:y=h-th-20" -c:a copy out.mp4`
3. Photo: `ffmpeg -i in.jpg -vf "drawtext=..." out.jpg` or Pillow overlay for Persian text.
4. Report the real output size (`ls -l`) and send the file back (Telegram bot limit 20 MB; larger files go by link).

## Accuracy

Never invent numbers: quote only real file sizes and dimensions from command output.
