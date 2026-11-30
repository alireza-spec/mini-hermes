---
name: website-analysis
description: Analyse a website for Alireza — speed, errors, and what can be better.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AF, verified 2026-11-25); size matches the box-verified byte count (1237 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Website Analysis

Use when Alireza asks how good a site is, why it is slow, or what is wrong with it.

## Tools

- curl to measure load time and status: `curl --version` (install: `sudo apt install curl`).
- python3 to parse page data: `python3 --version` (install: `sudo apt install python3`).
- jq to read JSON reports: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Measure how fast a page loads and what slows it down.
- Find broken links and missing pictures on a site.
- Count pages, links, and files on the site.
- Compare a site with another one side by side.
- List the fixes in order of importance.

## Persian triggers

- «سایت رو بررسی کن» — check the site.
- «سایت کنده» — the site is slow.
- «سایت چرا خرابه؟» — why is the site broken?
- «تحلیل سایت» — site analysis.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Name the source and the time of every measurement.
- If a check fails, say so plainly and do not guess.
