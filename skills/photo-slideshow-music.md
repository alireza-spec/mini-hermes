---
name: photo-slideshow-music
description: Turn photos into a video slideshow with music and slow zoom — Ken Burns style — and send the video back.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch G, verified 2026-11-24); size matches the box-verified byte count (1941 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Photo Slideshow with Music

Use when Alireza sends several photos (and optionally a music file) and asks for a slideshow video.

## Tools

- ffmpeg (already installed): `ffmpeg -version`.
- ffprobe for real file info: `ffprobe -version`.

## How

- Default: 4 seconds per photo, slow zoom in, 0.5 s crossfade, 1080p, music underneath, audio fades out at the end.
- Per photo, make a 4 s clip with a slow zoom (Ken Burns): `ffmpeg -loop 1 -t 4 -i photo1.jpg -vf "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,zoompan=z='min(zoom+0.0008,1.12)':d=100:s=1920x1080:fps=25" -c:v libx264 -pix_fmt yuv420p clip1.mp4`
- Join the clips with crossfades (xfade): `ffmpeg -i clip1.mp4 -i clip2.mp4 -filter_complex "[0:v][1:v]xfade=transition=fade:duration=0.5:offset=3.5[v]" -map "[v]" -c:v libx264 -pix_fmt yuv420p joined.mp4` — chain one xfade per extra clip, offset = total length so far minus 0.5.
- Add the music: `ffmpeg -i joined.mp4 -i music.mp3 -filter_complex "[1:a]afade=t=out:st=28:d=2[a]" -map 0:v -map "[a]" -c:v copy -c:a aac -shortest out.mp4` (adjust the fade-out start to the slideshow length).
- If he sends no music, ask which track — or make it silent and say so.
- Order: the order he sent them, unless he says otherwise. Number the photos if the order matters.

## Rules

- Work on copies in /root/dl/ — never overwrite the originals he sent.
- Never invent numbers — read the photo count, sizes and the music duration from ffprobe first and quote the exact output.
- Files from Telegram must be under 20 MB; bigger files come via link — download the link first, edit, then send back the same way (Telegram if under 20 MB, otherwise a download link).
- Send the finished video back in the chat; name it clearly (slideshow + photo count).
