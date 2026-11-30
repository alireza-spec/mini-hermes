---
name: news-gathering-sources
description: Gather news from the configured sources and give a short summary with sources.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch AC verified 2026-11-25 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# News Gathering Sources

Use when Alireza asks for the news, or what is happening today.

## Tools

- curl to fetch news from the configured sources: `curl -L --max-time 30 SOURCE` (install: none).
- python3 to format the gathered news into a short summary: `python3 --version` (install: none).
- jq to pull fields out of a JSON news feed: `jq --version` (install: none).

## What it can do

- Fetch the latest news from the configured sources.
- Summarise the top stories in a few short lines.
- Give the source and time with every story, so he can trust it.
- Skip a source that cannot be reached and say so, instead of guessing.
- Keep it short — one screen, readable in a minute.

## Persian triggers

- «اخبار چیه» — what is the news.
- «خبرهای امروز» — today news.
- «چی شده امروز» — what happened today.
- «آخرین خبرها» — the latest news.

## Rules

- Never invent numbers — counts and times come from the real fetched stories.
- Every story carries its source — never present a story with no source.
- If a source cannot be reached, say so and give the rest — never fill the gap.
- Never reuse yesterday news — fetch fresh every time he asks.
