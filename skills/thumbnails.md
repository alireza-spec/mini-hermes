---
name: thumbnails
description: Make video thumbnails and posters for Alireza — grab a frame, add a Persian title, and size it right.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch Q, verified 2026-11-24); size matches the box-verified byte count (1313 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Thumbnails

Use when Alireza asks for a thumbnail, poster, or cover image for a video or a channel post.

## Tools

- ffmpeg to grab frames: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- ImageMagick to resize and compose: `convert --version` (install: `sudo apt install imagemagick`).
- python3 + Pillow to draw Persian text: `python3 -c "import PIL"` (install: `pip install pillow`).
- ffprobe to find the video length first: `ffprobe -version` (install: `sudo apt install ffmpeg`).

## What it can do

- Grab a sharp frame from any second of a video, or pick the best-looking one.
- Resize and crop the frame to 1280x720 or any size Alireza asked for.
- Add a Persian title on the image, right-to-left, with a readable stroke.
- Blur or darken the background so the title stays readable.
- Report the exact file path, size, and dimensions from the real file.

## Rules

- Use a real frame from the real video — never draw a fake thumbnail.
- Check the video length with ffprobe before picking a frame time.
- Keep the title short and readable on a phone screen.
- Never invent numbers — quote the exact dimensions and file size from the real output.
