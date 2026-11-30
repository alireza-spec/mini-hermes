---
name: telegram-streaming
description: Stream movies, series and video in Telegram groups.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch A verified 2026-11-22 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# Telegram Streaming

Use when Alireza asks to stream a movie, series or video in a Telegram group.

## Tools

- ffmpeg to prepare the audio or video for streaming: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- ffprobe to check the file duration and format before streaming: `ffprobe -version` (install: `sudo apt install ffmpeg`).
- curl to fetch a video file or a live source to stream: `curl --version` (install: `sudo apt install curl`).

## What it can do

- Join a voice chat in a group Alireza names and start the stream there.
- Play a local movie, series episode or video file he points to.
- Play a live source he gives and report the exact source and start time.
- Watch the stream and restart it if it stops, and report the exact error.
- Leave the voice chat at once when Alireza says stop, and confirm it left.

## Persian triggers

- «تو گروه پخش کن» — play it in the group.
- «استریم کن» — stream it.
- «فیلمو تو گروه نشون بده» — show the film in the group.
- «قطعش کن» — stop it.

## Rules

- Stream only into a group Alireza named — never join a call uninvited.
- One stream at a time — stop the old one before starting a new one.
- Never invent numbers — quote the exact file duration, the exact start time, and the exact log lines.
- If ffmpeg gives no picture or no sound, say so plainly with the exact error — never guess.
