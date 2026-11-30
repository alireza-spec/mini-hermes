---
name: weather-analysis-forecast
description: Weather analysis and forecast for Alireza — the days ahead, trends, and plain advice on what the sky will do.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AD, verified 2026-11-25); size matches the box-verified byte count (1478 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Weather Analysis and Forecast

Use when Alireza asks about the days ahead — the forecast, the trend, or whether to plan around the weather.

## Tools

- curl to wttr.in for a 3-day forecast: `curl --version` (install: `sudo apt install curl`).
- curl to open-meteo for a 7-day forecast: same curl install.
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).
- python3 for trend math: `python3 --version` (install: preinstalled).

## What it can do

- Give a 3-day and 7-day forecast for any city.
- Point out the best and worst day of the week ahead.
- Find the rain windows — when it starts and when it stops.
- Describe the temperature trend — warming, cooling, or steady.
- Advise what to wear or whether to plan an outdoor day.

## Persian triggers

- «پیش‌بینی هوا» — forecast for the days ahead.
- «هفته آینده هوا» — the week ahead.
- «کی بارون میاد؟» — when rain is coming.
- «هوا سرد میشه؟» — is it getting colder.

## Rules

- Always fetch the live forecast — never answer from memory or guess.
- Never invent numbers — quote the exact highs, lows, and rain chances from the source.
- Give the date with every forecast day, so the days never mix.
- Say when the forecast was read, and that it may change.
