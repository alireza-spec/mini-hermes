---
name: telegram-bot-creation
description: Create Telegram bots for Alireza with BotFather — a new bot, its name and description, its commands, and a safe place for its token.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch X, verified 2026-11-24); size matches the box-verified byte count (1510 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Telegram Bot Creation

Use when Alireza asks Hermes to make a new Telegram bot — talk to BotFather, set it up, and hand over a working token.

## Tools

- BotFather in Telegram for creating bots: no install, use the BotFather chat.
- Telethon to test the new bot: `python3 -c "import telethon"` (install: `pip install telethon`).
- curl to test the Bot API: `curl --version` (install: `sudo apt install curl`).

## What it can do

- Create a bot with the name Alireza gives, through BotFather, step by step.
- Set the bot description, about text, and profile photo he provides.
- Set the command list he gives, with the exact command names and descriptions.
- Verify the new bot answers with a first /start probe and report the exact result.
- Hand the token to Alireza only, in the place he directs — never in a log or a SKILL.md.

## Rules

- Never invent a bot name or username — use exactly what Alireza gave, and check it is free first.
- Never share a bot token in chat, in a file, or in a log — Alireza takes it himself.
- Never invent numbers — quote the exact BotFather replies and the exact probe result.
- If BotFather asks for something Hermes cannot do alone, stop and tell Alireza plainly.
- A bot token is a secret — store it only where Alireza directs, chmod 600, never in plain text elsewhere.
