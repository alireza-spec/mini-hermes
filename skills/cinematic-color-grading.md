---
name: cinematic-color-grading
description: Give a video or photo a cinematic, vintage, or black-and-white look — programmatic color grading with ffmpeg and ImageMagick.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch G, verified 2026-11-23); WARNING: this draft is 2144 bytes but the box-verified copy was 2867 bytes, so the live box text had later edits this draft does not have.
status: verified-draft
---

# Cinematic Color Grading

Use when Alireza sends a video or photo and asks for a look — cinematic, vintage, black-and-white — or "make it look like a film".

## Tools

- ffmpeg (already installed): `ffmpeg -version`.
- ffprobe for real file info: `ffprobe -version`.
- ImageMagick for photos: `convert --version` (install: `sudo apt install imagemagick`).

## The three looks

- **Cinematic**: warm highlights, cool shadows, a little more contrast and saturation, slight vignette. Video: `ffmpeg -i in.mp4 -vf "eq=contrast=1.08:saturation=1.15:brightness=0.01,colorbalance=rs=0.06:gs=0.01:bs=-0.08,vignette=PI/5" -c:a copy out.mp4`
- **Vintage**: lifted blacks, warm faded tones, light grain. Video: `ffmpeg -i in.mp4 -vf "eq=contrast=0.92:brightness=0.04:saturation=0.75,colorbalance=rs=0.10:gs=0.02:bs=-0.05,noise=alls=6:allf=t" -c:a copy out.mp4`
- **Black & white**: strong contrast, clean greys. Video: `ffmpeg -i in.mp4 -vf "hue=s=0,eq=contrast=1.12:brightness=0.01" -c:a copy out.mp4`
- Photos: same grades with ImageMagick, e.g. B&W `convert in.jpg -colorspace Gray -contrast-stretch 2%x2% out.jpg`; cinematic `convert in.jpg -modulate 100,115,100 -sigmoidal-contrast 3,50% out.jpg`.

## Rules

- Programmatic grades only — no AI look transfer; there is no image model on this box. If he names a film's exact look, get as close as the three looks allow and say so.
- Work on a copy in /root/dl/ — never overwrite the original he sent.
- Before grading a long video, grade the first 10 seconds and show him a frame so he can pick the look; then do the whole file.
- Never invent numbers — read duration, size and resolution from ffprobe first and quote the exact output.
- Files from Telegram must be under 20 MB; bigger files come via link — download the link first, grade, then send back the same way (Telegram if under 20 MB, otherwise a download link).
- Send the finished file back in the chat; name it clearly (original name + the look).
