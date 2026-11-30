---
name: weather-data
description: Weather data for Alireza — live temperature, rain, wind, and humidity for any city, from a real source.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AD, verified 2026-11-25); size matches the box-verified byte count (1394 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Weather Data

Use when Alireza asks about the weather right now — temperature, rain, wind, or humidity for a city.

## Tools

- curl to wttr.in for instant weather: `curl --version` (install: `sudo apt install curl`).
- curl to open-meteo for structured data: same curl install.
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).
- python3 with requests for API calls: `python3 -c "import requests"` (install: `pip install requests`).

## What it can do

- Give the current weather for any city he names.
- Report temperature, feels-like, humidity, and wind speed.
- Tell the chance of rain and whether it is raining now.
- Give sunrise and sunset times.
- Compare the weather of two cities side by side.

## Persian triggers

- «هوا چطوره؟» — current weather for a city.
- «دمای هوا» — temperature now.
- «بارون میاد؟» — rain chance.
- «هوای تهران» — weather in Tehran.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact temperature, wind, and humidity from the source.
- Name the source and the time of the reading with every answer.
- If the source is unreachable, say so plainly and do not guess.
