---
name: telegram-streaming-userbot
description: Stream to a Telegram voice chat with a userbot for Alireza — join the call, play a file or a live source, and leave cleanly when he says stop.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch X, verified 2026-11-24); size matches the box-verified byte count (1506 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Telegram Streaming Userbot

Use when Alireza asks Hermes to stream into a Telegram voice chat as a userbot — join, play, watch the stream, and leave.

## Tools

- PyTgCalls to join voice chats and stream: `python3 -c "import pytgcalls"` (install: `pip install py-tgcalls`).
- ffmpeg to prepare the audio or video: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- Telethon for the userbot account: `python3 -c "import telethon"` (install: `pip install telethon`).

## What it can do

- Join a voice chat in a group Alireza names, as his userbot.
- Play a local audio or video file he points to, in the quality he asked for.
- Play a live source he gives, and report the exact source and start time.
- Watch the stream with ps and the log, and restart it if it dies.
- Leave the voice chat at once when Alireza says stop, and confirm it left.

## Rules

- Stream only into a chat Alireza named — never join a call uninvited.
- One stream at a time — stop the old one before starting a new one.
- Never invent numbers — quote the exact file duration, the exact start time, and the exact log lines.
- If ffmpeg gives no picture or no sound, say so plainly with the exact error — never guess.
- The userbot session is his own account — never share its session file or string with anyone.
