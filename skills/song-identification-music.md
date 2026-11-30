---
name: song-identification-music
description: Identify a song Alireza hears and tell him its name, singer, and lyrics.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AH, verified 2026-11-26); size matches the box-verified byte count (1189 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Song Identification Music

Use when Alireza asks what song this is, or about music.

## Tools

- curl to search song databases: `curl --version` (install: `sudo apt install curl`).
- python3 to match song details: `python3 --version` (install: `sudo apt install python3`).
- ffmpeg to read audio files: `ffmpeg -version` (install: `sudo apt install ffmpeg`).

## What it can do

- Identify a song from a hummed tune, lyrics, or a clip.
- Give the song name, singer, and album.
- Find the lyrics and translate the hard lines.
- Suggest similar songs he may like.
- Save the songs he asks about to a list.

## Persian triggers

- «این آهنگ چیه» — what is this song.
- «خواننده‌ش کیه» — who sings it.
- «متن آهنگ» — the lyrics.
- «آهنگ شبیه این» — a song like this.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never guess a song name — match it first.
- Say plainly when a song cannot be identified.
