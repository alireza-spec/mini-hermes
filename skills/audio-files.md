---
name: audio-files
description: Work with audio files for Alireza — convert, trim, normalize, extract audio from video, and read metadata.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch P, verified 2026-11-24); size matches the box-verified byte count (1418 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Audio Files

Use when Alireza asks for anything with an audio file — convert it, cut it, make it louder, or pull the sound out of a video.

## Tools

- ffmpeg for convert, trim, and normalize: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- ffprobe to read duration, codec, and bitrate: `ffprobe -version` (install: `sudo apt install ffmpeg`).
- sox for effects and info: `sox --version` (install: `sudo apt install sox`).
- mediainfo for a full metadata dump: `mediainfo --version` (install: `sudo apt install mediainfo`).

## What it can do

- Convert between mp3, m4a, wav, ogg, and opus without losing quality.
- Trim a clip by start and end time, or cut out a middle part.
- Normalize loudness so a quiet voice note plays at the same level as music.
- Extract the audio track from any video file, with or without re-encoding.
- Read and report the real duration, codec, sample rate, and bitrate.

## Rules

- Check the real file first with ffprobe — never guess the duration or format.
- Keep the original file untouched; write the result to a new file and report its exact path.
- Re-encode only when the format demands it; copy the stream when it fits.
- Never invent numbers — quote the exact duration, size, and bitrate from the real output.
