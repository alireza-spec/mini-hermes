---
name: film-info-lookup
description: Look up a film info (title, year, cast, ratings) from TMDB, IMDb and OMDb.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch B verified 2026-11-22 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# Film Info Lookup

Use when Alireza asks for the info of a film — title, year, cast, or ratings.

## Tools

- curl to fetch lookups from TMDB, IMDb and OMDb: `curl --version` (install: `sudo apt install curl`).
- jq to read the fields out of a JSON reply: `jq --version` (install: `sudo apt install jq`).
- python3 to compare the three replies and write the result: `python3 --version` (install: `sudo apt install python3`).

## What it can do

- Look up a film by title and year in TMDB, IMDb and OMDb.
- Report the title, year, cast, and ratings from the three sources.
- Compare the three replies and report where they agree and where they differ.
- Report the exact title, year, and codes found, with the source of each.
- Say plainly when a film is not found in a source, with the exact search used.

## Persian triggers

- «اطلاعات این فیلمو بده» — give me the info of this film.
- «این فیلم کی ساخته شده؟» — when was this film made?
- «بازیگراش کین؟» — who are its actors?
- «امتیازش چنده؟» — what is its rating?

## Rules

- All three sources must agree before reporting — TMDB, IMDb and OMDb must match on title and year.
- Never invent numbers — quote the exact year, votes, and ratings from the real replies.
- Never backfill a missing code — if a source has no code for the film, report it as missing.
- If the sources disagree, say so plainly and report each one — never pick one in silence.
