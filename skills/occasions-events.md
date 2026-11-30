---
name: occasions-events
description: Occasions and events for Alireza — birthdays, anniversaries, and reminders for the people who matter.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AD, verified 2026-11-25); size matches the box-verified byte count (1437 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Occasions and Events

Use when Alireza asks about a birthday, an anniversary, or any occasion he wants to remember.

## Tools

- date for today and date math: `date` (install: preinstalled with coreutils).
- A plain text file for the occasions list: `/root/.hermes/occasions.txt` (create with `touch`).
- python3 for days-left math: `python3 --version` (install: preinstalled).
- Telegram reminders through the bot itself — no extra tool needed.

## What it can do

- Keep a list of birthdays, anniversaries, and other occasions.
- Warn a few days ahead so nothing is missed.
- Count the days left to any occasion.
- Suggest a short message or a gift idea for the occasion.
- Record a new occasion when he asks, with the exact date.

## Persian triggers

- «تولد کیه؟» — whose birthday is coming.
- «چند روز مونده به تولد» — days left to a birthday.
- «یادآوری» — set a reminder for an occasion.
- «مناسبت» — list the occasions of a month.

## Rules

- Never invent a date — only use the occasions list or a date he gave.
- Never invent numbers — quote the exact days left from the real calculation.
- Confirm the date with him before adding a new occasion.
- Keep the list file tidy — one occasion per line, name and date.
