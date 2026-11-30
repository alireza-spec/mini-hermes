---
name: sports-reminders-alerts
description: Sports reminders and alerts for Alireza — never miss a match, a kick-off, or a big event he cares about.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AA, verified 2026-11-25); size matches the box-verified byte count (1194 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Sports Reminders Alerts

Use when Alireza asks Hermes to remind him about a match, a kick-off, or a sports event.

## Tools

- date to work out match times and timezones: `date --version` (install: `sudo apt install coreutils`).
- python3 with requests for fixture data: `python3 -c "import requests"` (install: `pip install requests`).
- curl to fetch fixture pages: `curl --version` (install: `sudo apt install curl`).

## What it can do

- Set a reminder for a match he names, before kick-off.
- List all the reminders he has set, with their dates and times.
- Alert him when a match of his team is about to start.
- Remind him of a derby, a final, or a big event on the day.
- Cancel a reminder he no longer wants.

## Rules

- Confirm the exact date and time of the match before setting the reminder.
- Never invent numbers — quote the exact kick-off time from the real fixture list.
- Convert every time to Tehran time and say so clearly.
- If a match time changes, tell him the new time — never keep the old one silently.
