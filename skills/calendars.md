---
name: calendars
description: Calendars for Alireza — Jalali and Gregorian dates, conversions, holidays, and the days that matter.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AD, verified 2026-11-25); size matches the box-verified byte count (1357 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Calendars

Use when Alireza asks about a date — what day it is, a conversion, a holiday, or how far away a date is.

## Tools

- date for the current date and weekday: `date` (install: preinstalled with coreutils).
- python3 with jdatetime for Jalali conversion: `python3 -c "import jdatetime"` (install: `pip install jdatetime`).
- curl to fetch holiday lists: `curl --version` (install: `sudo apt install curl`).

## What it can do

- Convert a date between Jalali and Gregorian, both ways.
- Tell today in both calendars, with the weekday.
- List the holidays of a month or a year.
- Count the days between two dates, or from today to a date.
- Find the weekday of any date he names.

## Persian triggers

- «امروز چندمه؟» — today in both calendars.
- «تبدیل تاریخ» — convert a date.
- «تعطیلات» — holidays of a month.
- «چند روز مونده؟» — days left to a date.

## Rules

- Always compute from the real date command or jdatetime — never guess a date.
- Never invent numbers — quote the exact day, month, and year from the real output.
- Write Jalali month names in Persian.
- If a holiday is uncertain, check a real source first and say so plainly.
