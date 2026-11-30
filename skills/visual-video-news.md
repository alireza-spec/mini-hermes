---
name: visual-video-news
description: Turn the news into video and visuals, with titles on screen and a steady 1280:720 frame.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch AC verified 2026-11-25 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# Visual Video News

Use when Alireza asks for the news as a video or with visuals.

## Tools

- ffmpeg to build the video with drawtext and scale 1280:720: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- python3 with Pillow and Raqm to render Persian text as images: `python3 -c "import PIL"` (install: none).
- ImageMagick to prepare and check still images: `convert --version` (install: `sudo apt install imagemagick`).

## What it can do

- Take the latest news stories from the configured sources.
- Render Persian titles as images with Pillow and Raqm, so the text shapes correctly.
- Place the titles on screen with ffmpeg and scale the video to 1280:720.
- Prepare still images for the visuals with ImageMagick.
- Send the finished video back as one file, short and clear.

## Persian triggers

- «خبر تصویری بده» — give visual news.
- «اخبارو ویدیو کن» — make the news into video.
- «خبر ویدیویی می‌خوام» — I want video news.
- «برای خبر عکس و ویدیو بساز» — make images and video for the news.

## Rules

- Use only the stories the sources actually carry — never add a story from memory.
- Never invent numbers — dates, counts, and figures come from the real sources.
- Keep the titles short, in colloquial Persian, matching the story they label.
- If a visual cannot be made for a story, say so and give the rest — never fill the gap.
