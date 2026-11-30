---
name: transitions-intro-outro
description: Join clips with transitions, and add an intro and outro with Alireza's handle — for finished videos.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch G, verified 2026-11-24); size matches the box-verified byte count (2237 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Transitions + Intro / Outro

Use when Alireza asks to join clips with transitions, or to add an intro at the start and an outro at the end of a video.

## Tools

- ffmpeg (already installed): `ffmpeg -version`.
- ffprobe for real file info: `ffprobe -version`.
- Pillow + Raqm for Persian text on the intro/outro cards: `pip install pillow` (install: `sudo apt install libraqm0 fonts-noto-core fonts-vazirmatn`).

## How

- Normalize clips first (same size, fps, format) or xfade will fail: `ffmpeg -i in.mp4 -vf "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,fps=25,format=yuv420p" -c:a aac -ar 48000 norm.mp4`
- Transitions (xfade, one per join): fade, wipeleft, slideleft, dissolve, circleopen. Example: `ffmpeg -i a.mp4 -i b.mp4 -filter_complex "[0:v][1:v]xfade=transition=fade:duration=0.5:offset=9.5[v];[0:a][1:a]acrossfade=d=0.5[a]" -map "[v]" -map "[a]" out.mp4` — offset = first clip length minus 0.5. Chain one xfade per extra clip.
- Intro (2–3 s): a card PNG with his handle and the video title, rendered with Pillow (+ Raqm for Persian), fading in — then concat it before the video. Build the card clip: `ffmpeg -loop 1 -t 3 -i intro.png -vf "fade=t=in:st=0:d=0.5,fade=t=out:st=2.5:d=0.5,format=yuv420p" intro.mp4`, then concat intro + video with the concat demuxer (same codec/size) or xfade.
- Outro (2–3 s): same pattern at the end — handle + "follow" line, fade to black: `fade=t=out:st=2:d=1`.
- Give overlay-image inputs `-loop 1 -t <total video length>` so their timestamps advance — otherwise a `fade` on the overlay stays permanently transparent.

## Rules

- Work on copies in /root/dl/ — never overwrite the originals he sent.
- Never invent numbers — read every clip's duration, size and fps from ffprobe first and quote the exact output.
- Files from Telegram must be under 20 MB; bigger files come via link — download the link first, edit, then send back the same way (Telegram if under 20 MB, otherwise a download link).
- Send the finished video back in the chat; name it clearly (original name + intro/outro).
