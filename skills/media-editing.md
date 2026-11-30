---
name: media-editing
description: Edit a video, photo or file the user sends and send it back — trim, crop, resize, convert, watermark, text overlay, compress, extract audio, merge.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch F, verified 2026-11-23); size matches the box-verified byte count (1956 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Media Editing

User sends a file in Telegram; edit it as asked and send the edited file back.

## Limits

- Programmatic edits ONLY — no AI-style creative edits (no image model on this box).
- Files via Telegram must be under 20 MB (Telegram bot limit). Bigger files: ask for a link instead.
- One edit at a time; keep the original file until the user confirms the result.

## Tools (install if missing)

```bash
sudo apt-get update && sudo apt-get install -y ffmpeg imagemagick
pip install pillow
```

## Video (ffmpeg)

- Trim: `ffmpeg -ss START -to END -i in.mp4 -c copy out.mp4`
- Crop: `ffmpeg -i in.mp4 -vf crop=W:H:X:Y -c:a copy out.mp4`
- Resize: `ffmpeg -i in.mp4 -vf scale=1280:-2 out.mp4`
- Convert: `ffmpeg -i in.mp4 out.mkv`
- Compress: `ffmpeg -i in.mp4 -vcodec libx264 -crf 28 -preset veryfast out.mp4`
- Extract audio: `ffmpeg -i in.mp4 -vn -c:a mp3 out.mp3`
- Merge clips: `ffmpeg -f concat -safe 0 -i list.txt -c copy out.mp4`
- Watermark: `ffmpeg -i in.mp4 -i logo.png -filter_complex "overlay=10:10" out.mp4`
- Text overlay (Persian): render text to PNG first with Pillow/Raqm, then overlay as an image — ffmpeg drawtext cannot shape RTL Persian.

## Photo (ImageMagick / Pillow)

- Resize: `convert in.jpg -resize 1280x out.jpg`
- Crop: `convert in.jpg -crop WxH+X+Y out.jpg`
- Convert: `convert in.png out.jpg`
- Compress: `convert in.jpg -quality 80 out.jpg`

## Accuracy rule

NEVER invent numbers — for any size, duration or quality figure, run the real command (`ffprobe`, `identify`, `ls -lh`) and quote its exact output. If it cannot be checked, say so plainly and never guess.

## Persian triggers

«برش بزن»، «کوچیکش کن»، «صداشو جدا کن»، «متن روش بزن»، «واترمارک بزن»
