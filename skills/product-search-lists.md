---
name: product-search-lists
description: Search for a product Alireza wants and show him a short list of real options with prices and links.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AG, verified 2026-11-26); size matches the box-verified byte count (1203 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Product Search Lists

Use when Alireza asks to find a product to buy, compare options, or see what is available.

## Tools

- curl to fetch shop pages: `curl --version` (install: `sudo apt install curl`).
- python3 to compare prices: `python3 --version` (install: `sudo apt install python3`).
- jq to read shop data: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Search shops for the exact product he names.
- Show a short list: name, price, shop, and link.
- Compare the same product across shops.
- Skip listings with no price or no stock.
- Keep the list short — best few, not everything.

## Persian triggers

- «قیمت این چنده» — how much is this.
- «پیدا کن» — find it.
- «خرید» — buy.
- «کدوم بهتره» — which is better.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never guess a price or a link — check the shop page first.
- Say plainly when a shop cannot be checked.
