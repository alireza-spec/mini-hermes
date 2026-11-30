---
name: join-clips-speed
description: Join video clips into one file and change playback speed (slow/fast motion).
source: draft prepared on this VM and taught to Hermes on the Altare box (batch D, verified 2026-11-22); WARNING: this draft is 1309 bytes but the box-verified copy was 1596 bytes, so the live box text had later edits this draft does not have.
status: verified-draft
---

# Join Clips and Speed

Use when Alireza asks to join clips together, or to slow down / speed up a video.

## Tools

- ffmpeg: `ffmpeg -version` (install: `sudo apt install ffmpeg`).

## Rules

- Join only clips with the same codec, resolution, and fps with the concat demuxer (no re-encode); otherwise re-encode to a common format first.
- Speed change alters audio pitch unless `atempo` is used; for silent slow-mo, video-only is fine.
- Never delete the original clips until Alireza confirms the result.

## Steps

1. Join: write a list file (`file 'a.mp4'` per line), then `ffmpeg -f concat -safe 0 -i list.txt -c copy joined.mp4`.
2. Re-encode join if formats differ: `ffmpeg -i a.mp4 -c:v libx264 -c:a aac a2.mp4` first, then concat.
3. Speed: `ffmpeg -i in.mp4 -filter_complex "[0:v]setpts=0.5*PTS[v];[0:a]atempo=2.0[a]" -map "[v]" -map "[a]" fast.mp4` (0.5 = 2x fast; 2.0 = half speed with `atempo=0.5`).
4. Check the result with `ffprobe` (duration, resolution) and report real values.
5. Send the finished file back (Telegram bot limit 20 MB; larger files go by link).

## Accuracy

Never invent numbers: durations, sizes, and speeds come from `ffprobe` / `ls -l` output only.
