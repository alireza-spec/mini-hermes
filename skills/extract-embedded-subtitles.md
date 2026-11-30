---
name: extract-embedded-subtitles
description: Extract embedded subtitle tracks from a video file (mkv/mp4) into .srt/.ass files.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch D, verified 2026-11-22); WARNING: this draft is 1231 bytes but the box-verified copy was 1369 bytes, so the live box text had later edits this draft does not have.
status: verified-draft
---

# Extract Embedded Subtitles

Use when Alireza asks to pull subtitles out of a video file.

## Tools

- ffmpeg: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- mkvtoolnix for mkv inspection: `sudo apt install mkvtoolnix`.

## Rules

- List tracks first — never guess which track is Persian; report the real track list and let him pick if several exist.
- Persian subtitles are usually track `srt`/`ass` with language `per`/`fas`; extract to a file named after the video.
- Keep the original video untouched.

## Steps

1. List streams: `ffprobe -v error -show_streams -select_streams s in.mkv` (or `mkvinfo in.mkv`).
2. Extract one track: `ffmpeg -i in.mkv -map 0:s:0 -c:s srt out.fa.srt` (use the right `:N` index from the list; for .ass keep `-c:s ass`).
3. Extract all subtitle tracks: loop over indices, one file per track.
4. Verify with `head` / `wc -l` and report real line counts and file sizes.
5. Send the .srt/.ass file back (small files go directly in Telegram).

## Accuracy

Never invent numbers: track indexes, languages, and counts come from `ffprobe` output only.
