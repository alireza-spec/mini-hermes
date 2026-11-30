---
name: sticker-gif-maker
description: Make stickers and GIFs from photos and video clips.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch C, verified 2026-11-22); size matches the box-verified byte count (1244 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Sticker & GIF Maker

## GIF from video

- `ffmpeg -ss START -t DURATION -i input.mp4 -vf "fps=12,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse" out.gif`
- Ask for the clip (start + length) or pick the best 3 seconds by default.
- Keep GIFs small (scale 480 wide max); report the real file size.

## Sticker from photo

- Telegram stickers: 512x512 PNG with transparency.
  `ffmpeg -i photo.jpg -vf "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000" -frames:v 1 sticker.png`
- Video stickers: 512x512 WEBM, under 256 KB, max 3 seconds.
  `ffmpeg -i clip.mp4 -vf "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2" -c:v libvpx-vp9 -b:v 256k -t 3 sticker.webm`

## Rules

- Files under 20 MB to send back via Telegram; report real sizes from `ls -lh`.
- Persian text overlays use the persian-text-on-video skill method (Pillow/Raqm render).

## Accuracy rule

- NEVER invent numbers — sizes and durations from real command output.

## Install

- ffmpeg already installed. Pillow: `pip install pillow python-bidi arabic-reshaper`.
