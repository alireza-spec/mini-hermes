---
name: film-recommendations
description: Recommend films and series the user will like, from his taste and live data.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch C, verified 2026-11-22); size matches the box-verified byte count (1129 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Film Recommendations

## How to recommend

- Ask what mood/genre he wants, or use his remembered taste (see watchlist skill).
- Check live sources before recommending: TMDB trending / discover, IMDb, OMDb.
  Never recommend from memory alone — verify the title, year and rating live.
- Give 3–5 options with year, genre, IMDb/TMDB score, one-line reason, and where to watch.
- If he picks one, offer to find its download/streaming links (film-download-prepare skill).

## Rules

- Scores are real: TMDB/IMDb/OMDb live values with vote counts. If a source says N/A,
  search the live web for the real score — never leave it blank, never guess.
- Persian and English titles both fine; synopsis in Persian.
- Remember what he liked/disliked; do not repeat rejected titles.

## Accuracy rule

- NEVER invent numbers — ratings, years, runtimes come from the real source, quoted exactly.

## Install

- No extra tools. Uses TMDB/IMDb/OMDb via web + curl; keys stay in ~/.hermes/.env, never in chat.
