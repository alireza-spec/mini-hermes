---
name: link-health-check
description: Check whether download and stream links are alive, and report the dead ones.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch B verified 2026-11-22 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# Link Health Check

Use when Alireza asks to check whether download and stream links are alive.

## Tools

- curl to fetch only the status code of a link: `curl -s -o /dev/null -w "%{http_code}" <url>` (install: none).
- python3 to check a list of links and count the results: `python3 -c "import json"` (install: none).
- jq to read JSON output from a check: `jq --version` (install: none).

## What it can do

- Fetch the HTTP status code of one link without downloading the file.
- Check a whole list of links and count how many are alive and how many are dead.
- Tell a dead link from a slow one: a timeout is not a dead link.
- Report each dead link with its exact status code or error.
- Keep the original list untouched and report only the results.

## Persian triggers

- «این لینک سالمه» — is this link alive.
- «لینک‌ها رو چک کن» — check the links.
- «لینک خرابه» — the link is broken.
- «دانلود کار نمی‌کنه» — the download is not working.

## Rules

- Never invent numbers — status codes come from a fresh curl run for each link.
- Never call a link dead from one slow reply — retry once before reporting it dead.
- Never download the file itself — status check only, no full fetch.
- Report dead links by their exact address, never by a shortened name.
