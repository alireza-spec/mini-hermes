---
name: news-understanding-topics
description: Understand and explain news topics in plain words, with the background that makes them clear.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch AC verified 2026-11-25 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# News Understanding Topics

Use when Alireza asks what a news topic means or wants the background behind a story.

## Tools

- curl to fetch news from the configured sources: `curl --version` (install: none).
- python3 to sort stories by topic: `python3 --version` (install: `sudo apt install python3`).
- jq to read the news feeds: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Explain a news topic in plain Persian, without jargon.
- Give the background: how the story started and what led to it.
- Name the people and places involved, with one line each.
- Explain the words and terms the news uses.
- Link the topic to the latest story about it, with the source named.

## Persian triggers

- «این موضوع چیه» — what is this topic.
- «پس‌زمینه این خبر چیه» — what is the background of this news.
- «اینو ساده توضیح بده» — explain this in simple words.
- «این خبر درباره چیه» — what is this news about.

## Rules

- Explain only what the sources actually say — never add background from memory.
- Keep it short and plain, in colloquial Persian.
- Never invent numbers — dates, counts, and figures come from the real sources.
- If the background is unclear in the sources, say so plainly.
