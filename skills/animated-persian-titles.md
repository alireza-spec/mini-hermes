---
name: animated-persian-titles
description: Put animated Persian titles on a video — fade, slide, or slow zoom — with correct RTL shaping, and send the video back.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch G, verified 2026-11-23); size matches the box-verified byte count (4140 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Animated Persian Titles

Use when Alireza asks for a title on a video — a Persian title at the start, a name, or a lower-third — animated, not static.

## Triggers

- «عنوان بزن» / «تیتر بزن» / «عنوان متحرک» / «متن روی ویدیو» / «نوشته روی ویدیو» / «اسمم رو روی ویدیو بنویس»
- "add a title", "put text on the video", "title card"

## Tools

- ffmpeg (already installed): `ffmpeg -version`.
- Pillow + Raqm for Persian text: `pip install pillow` and `sudo apt install -y libraqm0 fonts-noto-core fonts-vazirmatn fonts-dejavu-core`.
- Fallback if Raqm is missing: `pip install --break-system-packages arabic-reshaper python-bidi` and render with reshaper + bidi instead.

## How

- NEVER use ffmpeg drawtext for Persian — it cannot shape RTL. Pre-render the title as a PNG with Pillow + Raqm (Noto Naskh Arabic Bold, direction='rtl', language='fa', transparent background), then overlay the PNG with ffmpeg.
- Noto Naskh Arabic has NO Latin glyphs: split the label into Persian vs Latin runs and draw Latin runs with DejaVu Sans Bold, laying runs out right-to-left in logical order.
- Give overlay-image inputs `-loop 1 -t <total video length>` so their timestamps advance — without it, a `fade` on the overlay stays permanently transparent (proven trap).
- Render the PNG first: `python3 render_title.py "متن عنوان" title.png` — draws the text centred on a transparent 1600x220 canvas with Noto Naskh Arabic Bold at 96 pt, Raqm RTL shaping; check the size with `python3 -c "from PIL import Image; print(Image.open('title.png').size)"`.
- Fade in/out (title seconds 1–6, centred near the bottom):
  `ffmpeg -i in.mp4 -loop 1 -t 30 -i title.png -filter_complex "[1:v]format=rgba,fade=t=in:st=1:d=0.5,fade=t=out:st=6:d=0.5[title];[0:v][title]overlay=(W-w)/2:H-h-80:enable='between(t,1,6.5)'" -map 0:a -c:v libx264 -crf 20 -preset veryfast -c:a copy out.mp4`
- Slide up: replace the fade with an animated y, e.g. `overlay=(W-w)/2:'if(lt(t,1),H,H-h-80-60*min(1,(t-1)))':enable='between(t,1,6.5)'`.
- Slow zoom on the title: `zoompan=z='min(zoom+0.0015,1.15)':d=125:s=1280x720` on the PNG before overlay.
- Title card (full-screen, 3 s at the start): render the PNG at the video resolution, then `ffmpeg -loop 1 -t 3 -i card.png -i in.mp4 -filter_complex "[0:v]fade=t=out:st=2:d=1[card];[1:v][card]overlay" -c:a copy out.mp4`.

## Rules

- Keep titles short — one line, or two at most. Confirm the exact words, position (start / end / lower-third) and timing before rendering; never guess the wording.
- Work on a copy in /root/dl/ — never overwrite the original he sent.
- Before you start, run ffprobe and quote its exact output for duration, size and resolution — never guess them. After rendering, ffprobe the output the same way.
- Files from Telegram must be under 20 MB; bigger files come via link — download the link first, edit, then send back the same way (Telegram if under 20 MB, otherwise a download link). If the output is over 20 MB, compress it (see video-convert-trim-compress) before sending.
- Send the finished video back in the chat; name it clearly (original name + title). Keep PNGs in /root/.hermes/tmp/ for reuse.

## If something goes wrong

- Letters disconnected or reversed: rendered without shaping (or drawtext was used) — re-render with Raqm (or the reshaper fallback).
- Boxes or blank rectangles: the Persian font is missing — install fonts-noto-core and check `fc-list | grep -i naskh`.
- Title invisible: the PNG input was not looped — add `-loop 1 -t <duration>` (see the trap above).
- Title too big or small: change the font size and re-render — never stretch the PNG in ffmpeg.

## Accuracy rule

Never invent numbers. For any number — duration, resolution, file size, timestamps — run the real command (ffprobe, ls -l) and quote its exact output. If you cannot check a number, say so plainly and never guess.
