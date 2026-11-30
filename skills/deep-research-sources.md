---
name: deep-research-sources
description: Research a topic deeply from several real sources — cross-check, cite, and say what is still unknown.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch L, verified 2026-11-24); size matches the box-verified byte count (1407 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Deep Research Sources

Use when Alireza asks Hermes to research something properly — a person, a product, a service, a how-to.

## Tools

- curl to fetch pages: `curl -L --max-time 30 URL` (install: none).
- python3 + requests to fetch and parse: `python3 -c "import requests"` (install: `pip install requests`).
- grep to search saved pages: `grep -i "term" file` (install: none).
- jq to read JSON APIs: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Search the web for a topic and read the actual pages, not just snippets.
- Cross-check every important claim in at least two independent sources.
- Compare options side by side with real prices, dates, and limits.
- Save the sources found, so Alireza can check them himself.
- Say plainly what could not be found, instead of filling the gap.

## Rules

- Every claim carries its source — a claim with no source is marked as unverified.
- Two sources that disagree are both shown, with the difference named.
- Dates, prices, and limits come from the source page itself, never from memory.
- Never invent numbers — quote the exact figure from the page, with the page it came from.
- If a page cannot be fetched, say so and try another source — never fake the content.
