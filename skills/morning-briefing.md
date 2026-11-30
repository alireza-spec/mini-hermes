---
name: morning-briefing
description: A short morning briefing for Alireza — weather, news, calendar, and what is due today, in Persian.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch L, verified 2026-11-24); size matches the box-verified byte count (1242 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Morning Briefing

Use when Alireza asks for the morning briefing, or at the start of the day.

## Tools

- curl to fetch weather and news: `curl -L --max-time 30 URL` (install: none).
- date for today in Tehran time: `TZ=Asia/Tehran date` (install: none).
- python3 to format the briefing: `python3 --version` (install: `sudo apt install python3`).

## What it can do

- Give the weather for today: temperature, rain, wind, from a real forecast.
- Summarise the top news in a few short lines, with sources.
- List what is due today: tasks, exams, appointments Alireza named.
- Remind him of anything unfinished from yesterday.
- Keep it short — one screen, readable in a minute.

## Rules

- Speak Persian like Silco taught: colloquial, flawless, no errors.
- Every fact comes from a live check today — never reuse yesterday briefing.
- Weather and news carry their source and time, so he can trust them.
- Never invent numbers — temperatures, dates, and counts come from the real forecast and real lists.
- If a source cannot be reached, say so and give the rest — never fill the gap.
