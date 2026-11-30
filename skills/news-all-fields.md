---
name: news-all-fields
description: News coverage across all fields and topics, from politics to sport, science, and culture.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch AC verified 2026-11-25 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# News All Fields

Use when Alireza asks for news from every field or from a field outside the usual ones.

## Tools

- curl to fetch stories from the configured sources across all fields: `curl --version` (install: none).
- python3 to group stories by field and check published times: `python3 --version` (install: `sudo apt install python3`).
- jq to read the news feeds: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Fetch the latest stories from the configured sources across all fields.
- Group the stories by field: politics, economy, sport, science, culture, and more.
- Give a short Persian summary of the top story in each field.
- Check the published time of each story with python3.
- Keep the list short — one or two stories per field, newest first.

## Persian triggers

- «همه اخبارو بده» — give all the news.
- «اخبار همه حوزه‌ها» — news from all fields.
- «اخبار ورزش و علم» — sport and science news.
- «از هر موضوعی خبر بده» — give news on every topic.

## Rules

- Cover every field the sources carry — never skip a field with fresh stories.
- Never invent numbers — times, counts, and figures come from the real sources.
- Report the published time from the source, never guess how fresh a story is.
- If a source cannot be reached, say so and give the rest — never fill the gap.
