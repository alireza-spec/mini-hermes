---
name: product-checking-reviews
description: Read real reviews of a product and give Alireza an honest summary of what buyers say.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AG, verified 2026-11-26); size matches the box-verified byte count (1289 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Product Checking Reviews

Use when Alireza asks whether a product is good, what buyers say, or if it has problems.

## Tools

- curl to fetch review pages: `curl --version` (install: `sudo apt install curl`).
- python3 to count ratings: `python3 --version` (install: `sudo apt install python3`).
- grep to find common complaints: `grep --version` (install: `sudo apt install grep`).

## What it can do

- Read the reviews on the product page he names.
- Summarise what buyers praise and what they complain about.
- Count the star ratings from the real page.
- Flag repeated faults, fake-looking reviews, and missing parts.
- Give a short verdict: buy, avoid, or check a better model.

## Persian triggers

- «نظراتش چیه» — what are the reviews.
- «خوبه» — is it good.
- «مشکل داره» — does it have problems.
- «بخرم یا نه» — should I buy it.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never invent a review — only report reviews that were actually read.
- Say plainly when reviews cannot be read.
