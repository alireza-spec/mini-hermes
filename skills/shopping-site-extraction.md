---
name: shopping-site-extraction
description: Pull product details, prices, and stock from a shop page Alireza sends, and show them cleanly.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AG, verified 2026-11-26); size matches the box-verified byte count (1288 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Shopping Site Extraction

Use when Alireza sends a shop link and asks what it costs, whether it is in stock, or what it includes.

## Tools

- curl to fetch the page: `curl --version` (install: `sudo apt install curl`).
- python3 to pull out details: `python3 --version` (install: `sudo apt install python3`).
- grep to find price and stock: `grep --version` (install: `sudo apt install grep`).

## What it can do

- Open the shop link he sends and read the live page.
- Pull out the name, price, stock, and delivery note.
- Spot a fake discount or a changed price.
- Say when the page blocks reading or needs sign-in.
- Keep the answer short — the facts, then the link.

## Persian triggers

- «این لینک چیه» — what is this link.
- «قیمتش رو بگو» — tell me its price.
- «موجوده» — is it in stock.
- «اینو چک کن» — check this one.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never guess a price or stock state — read the live page first.
- Say plainly when a page cannot be read.
