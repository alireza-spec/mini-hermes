---
name: sports-knowledge
description: Sports knowledge for Alireza — teams, players, rules, records, and history, checked against real sources.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AA, verified 2026-11-25); size matches the box-verified byte count (1222 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Sports Knowledge

Use when Alireza asks about a sport — a team, a player, a rule, a record, or a moment in sports history.

## Tools

- curl to fetch sports pages and stats: `curl --version` (install: `sudo apt install curl`).
- python3 with requests for API data: `python3 -c "import requests"` (install: `pip install requests`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Explain the rules of a sport he names, in plain words.
- Give the history of a team or a player, with the real dates and titles.
- Compare two players or two teams on real records.
- List the trophies and records of a club or a country.
- Answer a sports trivia question with the source of the fact.

## Rules

- Check a real source for every fact — never invent a score, a date, or a record.
- Never invent numbers — quote the exact goals, points, titles, and dates from the real source.
- If sources disagree, say so and name both — never pick one silently.
- Keep it short and plain — Alireza wants the answer, not a lecture.
