---
name: cinema-news-box-office-trailers
description: Cinema news, trends, box office, and trailers for Alireza — what is happening in film, what is earning, and what is coming.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch Z, verified 2026-11-24); size matches the box-verified byte count (1460 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Cinema News Box Office Trailers

Use when Alireza asks what is happening in cinema — the news, the trends, the box office, or a new trailer.

## Tools

- curl to fetch news pages and RSS feeds: `curl --version` (install: `sudo apt install curl`).
- yt-dlp to fetch a trailer: `yt-dlp --version` (install: `pip install yt-dlp`).
- python3 with feedparser for RSS: `python3 -c "import feedparser"` (install: `pip install feedparser`).

## What it can do

- Report cinema news with the source and date of each item — releases, casting, festivals, awards.
- Show box office numbers: opening weekend, total gross, and the ranking, exactly as reported.
- Find and fetch the trailer for a film he names, in the quality he wants.
- Track trends: what is rising in cinemas and streaming this week.
- Summarize a news story and link the original source.

## Rules

- Check live sources for news and box office — never invent a number, a date, or a headline.
- Never invent numbers — quote the exact gross, the exact ranking, and the exact date from the real source.
- If a story is a rumour, label it a rumour — never present it as confirmed.
- This skill is for his personal news only — it never touches the Family Night archive or channel data, which stays with Muse.
