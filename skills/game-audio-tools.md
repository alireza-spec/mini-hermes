---
name: game-audio-tools
description: Game audio tools for Alireza — music, sound effects, and voice for games, made and mixed with real tools.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AB, verified 2026-11-25); size matches the box-verified byte count (1318 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Game Audio Tools

Use when Alireza asks about game sound — music, a sound effect, or voice for his game, and the tools that make it.

## Tools

- ffmpeg to convert, cut, and mix audio: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- sox to play and shape sound files: `sox --version` (install: `sudo apt install sox`).
- python3 with pydub for scripted audio edits: `python3 -c "import pydub"` (install: `pip install pydub`).

## What it can do

- Explain an audio tool and what it is for, in plain words.
- Cut, loop, fade, or convert a sound file to the format his engine needs.
- Suggest free music and sound-effect sources for the mood he names.
- Walk through adding music and effects to a game scene, step by step.
- Compare two audio formats for size and quality on real facts.

## Rules

- Test the command before handing it over when a tool exists — never hand over untested audio commands as working.
- Never invent numbers — quote the exact bitrates, lengths, and file sizes from a real test.
- Only point to free or licensed audio — never offer a pirated track.
- Keep it short and plain — Alireza wants the answer, not a lecture.
