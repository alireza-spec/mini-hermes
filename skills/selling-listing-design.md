---
name: selling-listing-design
description: Help Alireza sell something — write a clear listing with a fair price and good photos.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AG, verified 2026-11-26); size matches the box-verified byte count (1318 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Selling Listing Design

Use when Alireza wants to sell something and asks how to list it or what to charge.

## Tools

- python3 to format the listing: `python3 --version` (install: `sudo apt install python3`).
- curl to check similar listings: `curl --version` (install: `sudo apt install curl`).
- identify to check photo size: `identify --version` (install: `sudo apt install imagemagick`).

## What it can do

- Write a clear title and description from what he tells.
- Suggest a fair price from similar live listings.
- List the photos he should take, in order.
- Warn about missing details buyers always ask for.
- Draft the listing text he can paste into the shop.

## Persian triggers

- «می‌خوام بفروشم» — I want to sell it.
- «چند بذارم» — what price should I set.
- «آگهی بنویس» — write the listing.
- «عکس چی بگیرم» — what photos should I take.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never invent a price — base it on live similar listings.
- Say plainly when similar listings cannot be checked.
