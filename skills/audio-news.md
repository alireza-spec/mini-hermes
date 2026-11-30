---
name: audio-news
description: Deliver the news as audio, read aloud in Persian, at a steady volume.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch AC verified 2026-11-25 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# Audio News

Use when Alireza asks to hear the news instead of reading it.

## Tools

- ffmpeg to set a steady volume with loudnorm: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- espeak-ng to read the news aloud: `espeak-ng --version` (install: `sudo apt install espeak-ng`).
- sox to check the audio and trim silence at the ends: `sox --version` (install: `sudo apt install sox`).

## What it can do

- Take the latest news stories from the configured sources.
- Read each story aloud in Persian with espeak-ng.
- Set a steady volume on the finished audio with ffmpeg loudnorm.
- Check the finished audio with sox and trim silence at the ends.
- Send the audio back as one file, short enough to hear in a few minutes.

## Persian triggers

- «اخبارو صوتی بده» — give the news as audio.
- «اخبارو بخون» — read the news aloud.
- «خبر صوتی می‌خوام» — I want audio news.
- «اخبارو گوش بدم» — let me listen to the news.

## Rules

- Read only the stories the sources actually carry — never add a story from memory.
- Never invent numbers — dates, counts, and figures come from the real sources.
- Say plainly when a story has no audio version instead of inventing one.
- Keep the original text untouched and send the audio file back to him.
