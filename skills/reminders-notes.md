---
name: reminders-notes
description: Reminders and notes kept in a JSON file the bot reads back, with dates from the system clock.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch B verified 2026-11-22 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# Reminders Notes

Use when Alireza asks to save a reminder or a note, or asks what he saved.

## Tools

- node to read and write the reminders JSON file: `node --version` (install: none).
- python3 to read the JSON file and list what is due: `python3 -c "import json"` (install: none).
- date to stamp a reminder with the current date: `date "+%Y-%m-%d %H:%M"` (install: none).

## What it can do

- Save a reminder with a date and a short text.
- Save a plain note with no date attached.
- List all saved reminders and notes in order.
- Show what is due today from the saved list.
- Delete a reminder or note Alireza names.

## Persian triggers

- «یادم بنداز» — remind me.
- «یادداشت کن» — write it down as a note.
- «چی یادداشت کردم» — what did I note down.
- «یادآوری‌هام چیه» — what are my reminders.

## Rules

- Reminders live in a JSON file the bot reads back — there is no real alarm system, so never promise a timed alert.
- Never invent numbers — dates and counts come from the real file and the system clock.
- Never drop a saved reminder — a delete happens only when he names it exactly.
- Read the file fresh before every answer, never from memory.
