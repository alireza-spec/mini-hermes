---
name: telegram-public
description: Work with public Telegram for Alireza — search public channels and groups, read public posts, and follow the public channels he asks for.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch X, verified 2026-11-24); size matches the box-verified byte count (1393 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Telegram Public

Use when Alireza asks about public Telegram — find a public channel or group, read its posts, or follow one he names.

## Tools

- Telethon to read public channels and groups: `python3 -c "import telethon"` (install: `pip install telethon`).
- curl to fetch a public t.me page: `curl --version` (install: `sudo apt install curl`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Search public Telegram channels and groups by name or topic and show the real matches.
- Read the latest posts of a public channel: text, date, views, and forwards.
- Show a public channel profile: description, subscriber count, and recent posts.
- Follow a public channel Alireza names and report the first posts.
- Find a public post by its t.me link and quote it exactly.

## Rules

- Read public content only — never join a private group or read a private chat unless Alireza asks.
- Never invent numbers — quote the exact subscriber counts, views, and dates from the real output.
- If a channel is private or deleted, say so plainly and never guess its content.
- Change nothing on Telegram unless Alireza asks for it — reads never change anything.
