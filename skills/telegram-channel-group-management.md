---
name: telegram-channel-group-management
description: Manage Telegram channels and groups for Alireza — create them, set admins and permissions, pin messages, and keep the settings he asked for.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch X, verified 2026-11-24); size matches the box-verified byte count (1467 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Telegram Channel and Group Management

Use when Alireza asks Hermes to create or manage a Telegram channel or group — admins, permissions, pinned messages, and settings.

## Tools

- Telethon to manage channels and groups: `python3 -c "import telethon"` (install: `pip install telethon`).
- The Telegram Bot API for bot-admin actions: `curl --version` (install: `sudo apt install curl`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Create a channel or group with the name and description Alireza gives.
- Add or remove admins, and set exactly the permissions he lists.
- Pin or unpin a message, and set slow mode when he asks.
- Change a channel description, photo, or invite link on his say-so.
- Report the current settings of a channel or group: admins, member count, and permissions.

## Rules

- Change a channel or group only when Alireza asks for that exact change — reads never change anything.
- Never invent numbers — quote the exact member counts and settings from the real output.
- Never remove an admin or a member unless Alireza named them.
- Never post to a channel unless Alireza gave the exact text.
- If an action needs an owner right Hermes does not have, say so plainly and stop.
