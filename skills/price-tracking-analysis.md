---
name: price-tracking-analysis
description: Track a product's price over time and tell Alireza whether it is a good time to buy.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AG, verified 2026-11-26); size matches the box-verified byte count (1240 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Price Tracking Analysis

Use when Alireza asks whether a price went up or down, or when to buy.

## Tools

- curl to fetch the price page: `curl --version` (install: `sudo apt install curl`).
- python3 to record prices: `python3 --version` (install: `sudo apt install python3`).
- date to stamp each check: `date --version` (install: `sudo apt install coreutils`).

## What it can do

- Check the live price of a product he names.
- Record each check with the date, so changes show up.
- Compare today's price with the last check.
- Say whether the price rose, fell, or stayed the same.
- Suggest waiting when the price just jumped.

## Persian triggers

- «قیمتش چقدر شده» — what is the price now.
- «ارزون شده» — did it get cheaper.
- «کی بخرم» — when should I buy.
- «قیمت رو چک کن» — check the price.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never claim a price history that was not recorded.
- Say plainly when a shop cannot be checked.
