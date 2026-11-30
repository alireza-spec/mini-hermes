---
name: finance-currency
description: Check exchange rates and convert money for Alireza, with live rates.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AH, verified 2026-11-26); size matches the box-verified byte count (1163 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Finance Currency

Use when Alireza asks about exchange rates or converting money.

## Tools

- curl to fetch live rates: `curl --version` (install: `sudo apt install curl`).
- python3 to convert amounts: `python3 --version` (install: `sudo apt install python3`).
- jq to read rate data: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Fetch the live exchange rate he asks for.
- Convert an amount between currencies at the live rate.
- Compare today's rate with yesterday's when asked.
- Say which rate source and time the number comes from.
- Never convert from a stale or guessed rate.

## Persian triggers

- «دلار چنده» — how much is the dollar.
- «تبدیل کن» — convert it.
- «قیمت یورو» — euro price.
- «نرخ ارز» — exchange rate.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never guess a rate — check the live source first.
- Say plainly when a rate cannot be checked.
