---
name: game-knowledge
description: Game knowledge for Alireza — titles, genres, stories, characters, release dates, and platforms, checked against real sources.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AB, verified 2026-11-25); size matches the box-verified byte count (1286 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Game Knowledge

Use when Alireza asks about a game — a title, a genre, a story, a character, or when a game came out and where he can play it.

## Tools

- curl to fetch game pages and wiki data: `curl --version` (install: `sudo apt install curl`).
- python3 with requests for API data: `python3 -c "import requests"` (install: `pip install requests`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Explain what a game is about — story, genre, and style — in plain words.
- Give the release date, platforms, and developer of a game he names.
- Compare two games on story, gameplay, and length.
- List the main characters and the story beats of a game.
- Answer a game trivia question with the source of the fact.

## Rules

- Check a real source for every fact — never invent a date, a score, or a release year.
- Never invent numbers — quote the exact dates, scores, and sales figures from the real source.
- If sources disagree, say so and name both — never pick one silently.
- Keep it short and plain — Alireza wants the answer, not a lecture.
