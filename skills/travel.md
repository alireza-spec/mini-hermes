---
name: travel
description: Plan trips and check travel details for Alireza — places, times, and costs.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AH, verified 2026-11-26); size matches the box-verified byte count (1153 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Travel

Use when Alireza asks about a trip or travel plans.

## Tools

- curl to fetch travel pages: `curl --version` (install: `sudo apt install curl`).
- python3 to add up trip costs: `python3 --version` (install: `sudo apt install python3`).
- date to check dates and times: `date --version` (install: `sudo apt install coreutils`).

## What it can do

- Look up a place he wants to visit and what is there.
- Check travel times and the best way to get there.
- Add up the trip cost: tickets, stay, and food.
- List what to pack and what to book first.
- Warn about visa, weather, or closed seasons.

## Persian triggers

- «سفر بریم» — let's travel.
- «کجا بریم» — where should we go.
- «بلیط چنده» — how much is the ticket.
- «هزینه سفر» — trip cost.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never guess a price, time, or visa rule.
- Say plainly when a detail cannot be checked.
