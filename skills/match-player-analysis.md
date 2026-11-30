---
name: match-player-analysis
description: Match and player analysis for Alireza — how a match was won, and how a player really performed.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AA, verified 2026-11-25); size matches the box-verified byte count (1276 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Match Player Analysis

Use when Alireza asks how a match went or how a player performed — the tactics, the key moments, and the real numbers.

## Tools

- curl to fetch match reports and stats pages: `curl --version` (install: `sudo apt install curl`).
- python3 with requests for API data: `python3 -c "import requests"` (install: `pip install requests`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Break down a match: the key moments, the turning point, and why it ended that way.
- Rate a player on real stats: goals, assists, passes, tackles, saves.
- Compare two players in the same match or the same season.
- Explain the tactics of a team in plain words.
- Spot the pattern behind a run of results — wins, losses, and form.

## Rules

- Base every claim on the real match data — never invent a stat or a moment.
- Never invent numbers — quote the exact possession, shots, passes, and ratings from the real source.
- Separate opinion from fact — label a judgement as a judgement.
- If the data is not available, say so — never fill the gap with a guess.
