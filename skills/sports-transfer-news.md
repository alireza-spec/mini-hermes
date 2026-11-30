---
name: sports-transfer-news
description: Transfer news for Alireza — who is moving, who is staying, and what is rumour and what is done.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AA, verified 2026-11-25); size matches the box-verified byte count (1202 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Sports Transfer News

Use when Alireza asks about transfers — a player moving clubs, a fee, or the latest rumour.

## Tools

- curl to fetch transfer news pages and RSS feeds: `curl --version` (install: `sudo apt install curl`).
- python3 with feedparser for RSS: `python3 -c "import feedparser"` (install: `pip install feedparser`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Report the latest transfers of his team or league, with the fee and the source.
- Check whether a transfer rumour is confirmed or still a rumour.
- List the done deals of a transfer window so far.
- Follow one player and report every new link or bid.
- Summarize a transfer story and link the original source.

## Rules

- Check live sources for every transfer — never invent a fee or a deal.
- Never invent numbers — quote the exact fee, contract length, and date from the real source.
- Label every rumour as a rumour — never present it as done.
- Name the source of each story, so he can judge how solid it is.
