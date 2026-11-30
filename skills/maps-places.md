---
name: maps-places
description: Find places on the map for Alireza — addresses, distance, and how to get there.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AH, verified 2026-11-26); size matches the box-verified byte count (1145 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Maps Places

Use when Alireza asks where a place is or how to get there.

## Tools

- curl to fetch map data: `curl --version` (install: `sudo apt install curl`).
- python3 to measure distances: `python3 --version` (install: `sudo apt install python3`).
- jq to read place data: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Find a place by name and give its real address.
- Show how far it is and how long the trip takes.
- Compare walking, driving, and bus routes.
- List what is open nearby: food, fuel, and rest.
- Give the phone number only from the real listing.

## Persian triggers

- «کجاست» — where is it.
- «آدرسش چیه» — what is the address.
- «چقدر راهه» — how far is it.
- «نزدیک‌ترین» — the nearest one.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never guess an address or a distance.
- Say plainly when a place cannot be found.
