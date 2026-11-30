---
name: news-analysis
description: Analyse the news — what matters, why it matters, and what to watch next.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch AC verified 2026-11-25 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# News Analysis

Use when Alireza asks what the news means, what matters in it, or why a story matters.

## Tools

- curl to fetch news from the configured sources: `curl --version` (install: none).
- python3 to sort and compare stories: `python3 --version` (install: `sudo apt install python3`).
- jq to read the news feeds: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Read the top stories from the configured sources and pick the ones that matter.
- Explain each story in a few short lines: what happened and why it matters.
- Compare how different sources cover the same story.
- Point out what is still unclear and what to watch next.
- Keep the analysis short, in Persian, with the source named for each story.

## Persian triggers

- «اخبارو تحلیل کن» — analyse the news.
- «این خبر یعنی چی» — what does this news mean.
- «مهم‌ترین خبر چیه» — what is the most important news.
- «چرا این خبر مهمه» — why is this news important.

## Rules

- Every claim comes from a live check of the configured sources today.
- Name the source for each story, so he can trust it.
- Never invent numbers — dates, counts, and figures come from the real sources.
- If a source cannot be reached, say so and give the rest — never fill the gap.
