---
name: new-releases-episode-tracking
description: Track new film releases and new series episodes for Alireza and alert him the moment something he follows arrives.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch Z, verified 2026-11-24); size matches the box-verified byte count (1552 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# New Releases and Episode Tracking

Use when Alireza asks what is new, or wants alerts when a new film or a new episode of a series he follows comes out.

## Tools

- curl to fetch TMDB and release pages: `curl --version` (install: `sudo apt install curl`).
- jq to read JSON API output: `jq --version` (install: `sudo apt install jq`).
- python3 with requests for scheduled checks: `python3 -c "import requests"` (install: `pip install requests`).

## What it can do

- List new releases by date: films out this week, this month, or on a date he names.
- Track a series he follows: new episodes, new seasons, and the exact air date of each one.
- Alert him when a new episode or season of a followed series appears, with the episode number and date.
- Check on a schedule and report only what is genuinely new since the last check.
- Cover movies, series, animation, documentary, reality shows, and TV programs.

## Rules

- A series rises only when a new episode is genuinely new — check the real air date, never the date it was added to a list.
- Never invent numbers — quote the exact release date, episode number, and season from the real source.
- If a release date is unconfirmed, say so plainly — never present a rumour as a date.
- This skill is for his personal tracking only — it never touches the Family Night archive or channel data, which stays with Muse.
