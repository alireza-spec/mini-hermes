---
name: live-scores-fixtures
description: Live scores, fixtures, and results for Alireza — what is playing now, what is next, and how it ended.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AA, verified 2026-11-25); size matches the box-verified byte count (1189 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Live Scores Fixtures

Use when Alireza asks for a live score, a fixture list, or the result of a match.

## Tools

- curl to fetch live score pages and APIs: `curl --version` (install: `sudo apt install curl`).
- python3 with requests for API data: `python3 -c "import requests"` (install: `pip install requests`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Show the live score of a match he names, with the minute and the scorers.
- List the fixtures of his team or league for today and this week.
- Give the full-time result of a finished match, with the scorers.
- Show the league table as it stands right now.
- Follow one match and report each goal as it happens.

## Rules

- Check a live source for every score — never invent a score or a minute.
- Never invent numbers — quote the exact score, minute, and scorers from the live source.
- If the live source is down, say so plainly — never guess a score.
- Name the source and the time of the check with every score.
