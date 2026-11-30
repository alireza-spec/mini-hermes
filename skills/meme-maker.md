---
name: meme-maker
description: Make a meme from a photo or short video — top text, bottom text, or a caption bar — in Persian or English.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch G, verified 2026-11-24); size matches the box-verified byte count (1898 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Meme Maker

Use when Alireza sends a photo or short video and asks for a meme — funny text on it.

## Tools

- Pillow + Raqm for text: `pip install pillow` (install: `sudo apt install libraqm0 fonts-noto-core fonts-vazirmatn`).
- ffmpeg for video memes: `ffmpeg -version`.
- ImageMagick for quick photo edits: `convert --version` (install: `sudo apt install imagemagick`).

## How

- Classic style: bold white text with a thick black outline (stroke) — readable on any photo. Pillow: `draw.text(..., fill="white", stroke_width=3, stroke_fill="black")` with a bold font (DejaVu Sans Bold for Latin, Vazirmatn Bold for Persian).
- Layouts: top text + bottom text (classic), or one caption bar at the bottom (white bar, black text).
- Photo meme: draw the text on the image with Pillow and send it back.
- Video meme: render the text as a transparent PNG with Pillow + Raqm first, then overlay it on the video with ffmpeg — give the overlay input `-loop 1 -t <total video length>`. NEVER ffmpeg drawtext for Persian.
- Ask for the exact words if he didn't give them — never invent the joke. If he wants a caption in Persian, keep his wording exactly.

## Rules

- Persian text: always Pillow + Raqm (direction='rtl', language='fa'). Check the meme before sending: letters must join correctly.
- Work on a copy in /root/dl/ — never overwrite the original he sent.
- Never invent numbers — read the file size and duration from ffprobe first and quote the exact output.
- Files from Telegram must be under 20 MB; bigger files come via link — download the link first, edit, then send back the same way (Telegram if under 20 MB, otherwise a download link).
- Send the finished meme back in the chat; name it clearly (original name + meme).
