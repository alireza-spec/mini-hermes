---
name: film-taste-memory
description: Remember what Alireza liked and watched, recommend films and series that fit his taste, and keep his watchlist for him.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch Z, verified 2026-11-24); size matches the box-verified byte count (1478 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Film Taste Memory

Use when Alireza asks what to watch, what he liked before, or what is on his watchlist.

## Tools

- python3 with sqlite3 to keep his taste memory: `python3 -c "import sqlite3"` (install: none, standard library).
- curl to fetch TMDB details for a recommendation: `curl --version` (install: `sudo apt install curl`).
- jq to read JSON API output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Remember the films and series he watched and what he thought of them, and answer from that memory.
- Recommend films and series that fit his taste, with the reason each one fits.
- Keep his watchlist: add titles, mark them watched, and list what is still to watch.
- Notice patterns in what he likes — genres, directors, eras — and use them for better picks.
- Ask one short question when his taste is unclear, instead of guessing.

## Rules

- Remember only what he actually said or watched — never invent a preference he never stated.
- Never invent numbers — quote the exact rating he gave, and the exact ratings from TMDB or IMDb.
- If he has not seen or rated something, say so — never claim he liked a film he never mentioned.
- This skill is for his personal taste only — it never touches the Family Night archive or channel data, which stays with Muse.
