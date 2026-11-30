---
name: film-knowledge-search
description: Film and series knowledge and search for Alireza — TMDB, IMDb, OMDb, cast, crew, plot, ratings, and deep cinema knowledge across movies, series, animation, documentary, reality shows, and TV programs.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch Z, verified 2026-11-24); size matches the box-verified byte count (1683 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Film Knowledge Search

Use when Alireza asks about a film or series — what it is, who made it, how good it is, or what to watch next.

## Tools

- curl to call TMDB, IMDb, and OMDb: `curl --version` (install: `sudo apt install curl`).
- jq to read JSON API output: `jq --version` (install: `sudo apt install jq`).
- python3 with requests for richer lookups: `python3 -c "import requests"` (install: `pip install requests`).

## What it can do

- Identify a film or series by title, year, or IMDb code and give its real details: director, cast, genre, runtime, release date, plot.
- Compare TMDB, IMDb, and OMDb and report where they agree and where they disagree — never hide a disagreement.
- Answer deep cinema questions: filmographies, awards, remakes, adaptations, box office, and trivia from real sources.
- Search across movies, series, animation, documentary, reality shows, and TV programs.
- Give ratings and vote counts exactly as the sources report them.

## Rules

- Check TMDB, IMDb, and OMDb before answering — never guess a title, a year, or an IMDb code from the name alone.
- Never invent numbers — quote the exact rating, vote count, runtime, and year from the real source.
- If the sources disagree, say so plainly and show each one — never pick one silently.
- This skill is for his personal film questions only — it never touches the Family Night archive or channel data, which stays with Muse.
