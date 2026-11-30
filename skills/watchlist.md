---
name: watchlist
description: Keep the user's film/series watchlist — add, list, remove, mark watched.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch C, verified 2026-11-22); size matches the box-verified byte count (918 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Watchlist

## Storage

- File: `/root/.hermes/watchlist.json` — list of {title, year, tmdb_id, added, watched}.
- Never store it in chat or memory notes; the file is the source of truth.

## Commands

- Add: `add <title>` — verify the title live (TMDB) first, then append with year + tmdb_id.
- List: show unwatched first, with year; count from the real file.
- Mark watched: set watched=true with today's date; remove on request.
- Suggest next: pick from unwatched, prefer his taste (film-recommendations skill).

## Rules

- Titles verified against TMDB before adding — never add a guessed or wrong title.
- Counts come from the file, never guessed.

## Accuracy rule

- NEVER invent numbers — counts and dates come from the real file.

## Install

- No extra tools. Python json module only.
