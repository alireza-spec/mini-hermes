---
name: sports-conversion-tools
description: Sports conversion tools for Alireza — units, timezones, and odds, converted exactly.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AA, verified 2026-11-25); size matches the box-verified byte count (1263 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Sports Conversion Tools

Use when Alireza asks Hermes to convert a sports number — a distance, a speed, a weight, a match time, or odds.

## Tools

- python3 to calculate conversions: `python3 --version` (install: `sudo apt install python3`).
- date to convert match times between timezones: `date --version` (install: `sudo apt install coreutils`).
- bc for exact arithmetic: `bc --version` (install: `sudo apt install bc`).

## What it can do

- Convert distances and speeds — miles to kilometres, yards to metres, mph to kmh.
- Convert weights and heights — pounds to kilograms, feet and inches to centimetres.
- Convert a match time to Tehran time, and name both times.
- Convert betting odds between decimal, fractional, and American formats.
- Show the working, so he can check the conversion himself.

## Rules

- Use exact conversion factors — never round until the final answer.
- Never invent numbers — show the exact input, the factor, and the result.
- Round the final answer only as far as he asks, and say how it was rounded.
- If a unit is unclear, ask before converting — never guess the unit.
