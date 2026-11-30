---
name: news-updates-sources
description: Send news updates from the sources, short and fresh, as stories come in.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch AC verified 2026-11-25 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# News Updates Sources

Use when Alireza asks for the latest news or for updates from the sources.

## Tools

- curl to fetch the latest stories from the configured sources: `curl --version` (install: none).
- python3 to sort stories by time, newest first: `python3 --version` (install: `sudo apt install python3`).
- jq to read the news feeds: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Fetch the latest stories from the configured sources.
- Send each update in one or two short lines, in Persian.
- Name the source and time of each update.
- Skip stories already sent, so nothing repeats.
- Keep the list short — only the newest stories, newest first.

## Persian triggers

- «آخرین اخبار چیه» — what is the latest news.
- «خبر جدید چی اومده» — what new news has come in.
- «آپدیت خبر بده» — give a news update.
- «از منابع خبر بده» — give news from the sources.

## Rules

- Every update comes from a live check of the configured sources.
- Send only stories from the configured sources — never add a story from memory.
- Never invent numbers — times, counts, and figures come from the real sources.
- If a source cannot be reached, say so and give the rest — never fill the gap.
