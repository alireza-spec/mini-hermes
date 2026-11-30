---
name: scheduled-reports
description: Send the user scheduled reports — daily briefings, reminders, watched-page updates.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch C, verified 2026-11-22); size matches the box-verified byte count (1070 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Scheduled Reports

## How it works

- Keep a schedule file: `/root/.hermes/schedules.json` — list of {name, time, kind, target}.
- A small cron on the box runs the check and sends the report via the bot.
  Example cron line: `0 8 * * * cd /root/.hermes && ./.venv/bin/python report.py morning >> /tmp/reports.log 2>&1`
- Report kinds: morning briefing (news/weather/calendar), page-watcher hits, new episodes,
  reminders/notes due.

## Rules

- Only send what the user asked for, at the time he asked — never spam.
- Every number in a report comes from a live check at send time, never from memory.
- If a check fails, say so in the report instead of sending stale data.
- The user can stop any report by asking; remove it from schedules.json.

## Accuracy rule

- NEVER invent numbers — every figure in a report is freshly checked and quoted exactly.

## Install

- No extra tools. Uses the box cron + the existing bot gateway.
