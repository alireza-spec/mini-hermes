---
name: time-timezones
description: Time and timezones for Alireza — the time anywhere in the world, conversions, and meeting times across zones.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AD, verified 2026-11-25); size matches the box-verified byte count (1377 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Time and Timezones

Use when Alireza asks what time it is somewhere, or needs a time converted between zones.

## Tools

- date with TZ for any zone: `TZ=Asia/Tehran date` (install: preinstalled with coreutils).
- python3 with zoneinfo for zone math: `python3 -c "import zoneinfo"` (install: preinstalled).
- curl to worldtimeapi.org for live zone data: `curl --version` (install: `sudo apt install curl`).

## What it can do

- Give the current time in any city or zone he names.
- Convert a time from one zone to another.
- Find a meeting time that works in two zones at once.
- Compare Tehran time with any other city.
- Count down to an exact time on a given day.

## Persian triggers

- «ساعت چنده؟» — the time now.
- «ساعت تهران» — Tehran time against another city.
- «تبدیل ساعت» — convert a time between zones.
- «اختلاف ساعت» — the difference between two zones.

## Rules

- Always read the real clock — never guess a time.
- Never invent numbers — quote the exact hour and minute from the real output.
- Name the zone with every time given, so Tehran and the other city never mix.
- If a zone name is unclear, ask which city he means before converting.
