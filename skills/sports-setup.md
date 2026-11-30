---
name: sports-setup
description: Sports setup for Alireza — his teams, his leagues, and how Hermes follows sport for him.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AA, verified 2026-11-25); size matches the box-verified byte count (1194 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Sports Setup

Use when Alireza sets up his sports preferences — his teams, his leagues, and what Hermes should follow.

## Tools

- cat to read and write the sports preferences file: `cat --version` (install: `sudo apt install coreutils`).
- grep to search the preferences file: `grep --version` (install: `sudo apt install grep`).
- date to work out match times and timezones: `date --version` (install: `sudo apt install coreutils`).

## What it can do

- Save his favourite teams and leagues so Hermes knows what he follows.
- Show his current sports setup at a glance.
- Change a favourite team or add a new league when he asks.
- Set how he wants scores reported — short updates or full detail.
- Clear the sports setup and start over when he asks.

## Rules

- Only change the setup when Alireza asks — never guess a favourite team.
- Never invent numbers — quote the exact team and league names from his own words.
- Read the setup back to him after any change, so he can check it.
- Keep his setup private — it is for him only, never shared.
