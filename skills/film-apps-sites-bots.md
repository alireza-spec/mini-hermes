---
name: film-apps-sites-bots
description: Know and use the public film ecosystem for Alireza — TMDB, IMDb, Letterboxd, Trakt, download sites, and film bots.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch Z, verified 2026-11-24); size matches the box-verified byte count (1490 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Film Apps Sites Bots

Use when Alireza asks about a film app, site, or bot — what it does, how to use it, or to use it for him.

## Tools

- curl to fetch pages and public APIs: `curl --version` (install: `sudo apt install curl`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).
- python3 with requests for API calls: `python3 -c "import requests"` (install: `pip install requests`).

## What it can do

- Explain and use the public film ecosystem: TMDB, IMDb, Letterboxd, Trakt, download sites, and film bots.
- Look up a title, a list, or a review on the site Alireza names and report exactly what it shows.
- Compare what two sites say about the same title and show the differences.
- Follow a public film bot or channel he names and report its posts.
- Help him set up his own lists and accounts on these services, with his login only when he gives it.

## Rules

- Use only public content unless he gives his own login — never log into his accounts without him asking.
- Never invent numbers — quote the exact rating, count, and text the site actually shows.
- If a site blocks the request or needs a login, say so plainly — never fake its content.
- This skill is for his personal film use only — it never touches the Family Night archive or channel data, which stays with Muse.
