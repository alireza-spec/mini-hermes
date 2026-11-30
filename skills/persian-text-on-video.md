---
name: persian-text-on-video
description: Burn Persian text or dialogue onto a video as subtitles or titles, with correct RTL shaping.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch D, verified 2026-11-22); WARNING: this draft is 1657 bytes but the box-verified copy was 1525 bytes, so the live box text had later edits this draft does not have.
status: verified-draft
---

# Persian Text on Video

Use when Alireza asks to put Persian text, dialogue, or a title onto a video.

## Tools

- Pillow with Raqm for shaping: `pip install pillow` (needs libraqm; on Ubuntu: `sudo apt install libraqm0`).
- ffmpeg for burning: `ffmpeg -version` (install: `sudo apt install ffmpeg`).

## Rules

- NEVER render Persian text with ffmpeg drawtext — it cannot shape RTL. Pre-render text as PNG with Pillow/Raqm (`direction='rtl'`, `language='fa'`, font Noto Naskh Arabic Bold), then overlay with ffmpeg.
- Noto Naskh Arabic has NO Latin glyphs: split mixed labels into Persian and Latin runs; draw Latin runs with DejaVu Sans Bold, laying runs out right-to-left in logical order.
- Overlay images need `-loop 1 -t <total>` so their timestamps advance; a plain `fade` on a single image stays transparent forever.
- Persian dialogue comes from Alireza in his colloquial style; keep his wording exactly, do not formalise it.

## Steps

1. Ask for the exact text and where it goes (bottom subtitle, title card, timing).
2. Render each line to PNG with Pillow/Raqm, transparent background.
3. `ffmpeg -i video.mp4 -loop 1 -t <dur> -i text.png -filter_complex "[0:v][1:v]overlay=(W-w)/2:H-h-40" -c:a copy out.mp4`
4. For timed dialogue, build one PNG per line and use `enable='between(t,start,end)'`.
5. Send the finished file back (Telegram bot limit 20 MB; larger files go by link).

## Accuracy

Never invent numbers: report real durations, sizes, and file sizes from `ffprobe` / `ls -l` output only.
