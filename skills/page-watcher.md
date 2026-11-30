---
name: page-watcher
description: Watch a web page (price, new episode, new post) and report when it changes.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch D, verified 2026-11-22); WARNING: this draft is 1382 bytes but the box-verified copy was 1379 bytes, so the live box text had later edits this draft does not have.
status: verified-draft
---

# Page Watcher

Use when Alireza asks to watch a page and tell him when something changes (price drop, new episode, new post).

## Tools

- curl: `curl --version` (install: `sudo apt install curl`).
- Python 3 with requests: `pip install requests` (for pages needing headers or parsing).

## Rules

- Never invent a change: compare the fetched content against the saved snapshot; report only a real difference, quoting what changed.
- Respect the site: check at most once an hour per page unless he asks for faster.
- Store snapshots under `/root/watch/` (one file per watched page); never store passwords or keys there.
- A price is only a price if it appears in the fetched page; if the page blocks the fetch, say so plainly instead of guessing.

## Steps

1. Ask what to watch (URL + what counts as a change: price, new episode number, new post).
2. Fetch once and save the snapshot: `curl -sL -A "Mozilla/5.0" URL -o /root/watch/<name>.html`.
3. On each check, fetch again and `diff` against the snapshot; if different, extract the changed lines and tell him exactly what changed.
4. Update the snapshot after reporting.
5. Stop watching when he says stop.

## Accuracy

Never invent numbers: prices, dates, and episode numbers come from the fetched page only.
