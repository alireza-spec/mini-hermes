---
name: subtitle-creation
description: Create Persian subtitles from scratch for a video or audio file that has none — transcribe, time, and translate to SRT.
source: draft prepared on this VM 2026-12-01 (Batch AI, subtitle and translation batch); NOT yet taught to Hermes — Altare box is down, teaching queued after recovery. Do not present it as a taught skill.
status: queued-not-taught
---

# Subtitle Creation

Use when Alireza asks to make subtitles from scratch for a video or audio file that has none.

## Tools

- ffmpeg to pull the audio out: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- ffprobe to read the duration: `ffprobe -version` (install: `sudo apt install ffmpeg`).
- python3 with pysubs2 to build the SRT: `python3 -c "import pysubs2"` (install: `pip install pysubs2`).

## What it can do

- Listen to the audio and write down every spoken line in order.
- Time each line to the exact moment it is spoken, start to end.
- Translate the lines into colloquial Persian in the style Alireza taught.
- Save the result as a clean UTF-8 SRT file named after the video.
- Check the finished file by reading it back and counting its lines.

## Persian triggers

- «براش زیرنویس بساز» — make subtitles for it.
- «زیرنویس نداره» — it has no subtitles.
- «از اول زیرنویس بنویس» — write subtitles from scratch.
- «صداشو زیرنویس کن» — subtitle its audio.

## Rules

- Match the subtitles to the exact release — same title, same year, same edition.
- Never invent numbers — quote the exact start, end, and line count from the real file.
- Never invent subtitle text — if a line cannot be heard, mark it as unheard.
- Keep the original video untouched and send the SRT file back to him.
