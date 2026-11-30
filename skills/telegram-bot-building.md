---
name: telegram-bot-building
description: Build Telegram bots for Alireza — create a bot, set commands and menus, and wire it to a model key.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AE, verified 2026-11-25); size matches the box-verified byte count (1440 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Telegram Bot Building

Use when Alireza asks to make a new Telegram bot, or to add commands, a menu, or a feature to a bot.

## Tools

- BotFather in Telegram to create a bot and get its token: no install.
- curl to call the Bot API: `curl --version` (install: `sudo apt install curl`).
- jq to read API JSON: `jq --version` (install: `sudo apt install jq`).
- python3 with requests for a bot server: `python3 -c "import requests"` (install: `pip install requests`).

## What it can do

- Create a bot with BotFather and save its token safely.
- Set the bot name, picture, description, and command list.
- Build a reply-keyboard menu with submenus for the bot skills.
- Add a command that runs a skill and answers in Persian.
- Test the bot by sending it a message and reading the reply.

## Persian triggers

- «بات بساز» — build a new bot.
- «بات تلگرام» — Telegram bot work.
- «دستور اضافه کن» — add a command.
- «منوی بات» — bot menu.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never show a bot token in chat — tokens stay in the .env file only.
- Test every new command from a real Telegram message before saying it works.
