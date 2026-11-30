---
name: credential-setup
description: Set up credentials for Alireza — my.telegram.org apps, BotFather bots, and webhook web servers — sending every secret only to its proper destination.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch Y, verified 2026-11-24); size matches the box-verified byte count (2085 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Credential Setup

Use when Alireza asks Hermes to set up a credential — an api_id and api_hash, a bot token, or a webhook server.

## Tools

- curl to probe endpoints and set webhooks: `curl --version` (install: `sudo apt install curl`).
- python3 with requests for API calls: `python3 -c "import requests"` (install: `pip install requests`).
- FastAPI and uvicorn for a webhook server: `python3 -c "import fastapi"` (install: `pip install fastapi uvicorn`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Walk the my.telegram.org flow: log in with his number and the code he relays, create an app, read api_id and api_hash.
- Walk the BotFather flow: create a bot, get its token, set its name, description, commands, and picture.
- Set up a webhook web server: public URL with TLS, setWebhook, a FastAPI or Flask receiver that answers Telegram updates.
- Verify each step with a real probe and report the exact result, including the exact error text when a step fails.
- Save every secret only to its proper destination (.env with chmod 600, or a Worker secret) and nowhere else.

## Rules

- Never write a secret, token, key, or password into memory, notes, a SKILL.md, a log, or chat — only into its proper destination.
- Never use the real name of Alireza, his email, or his phone number for an account — only the approved second identity when he says so.
- Knowing the flow does NOT bypass the my.telegram.org Too many attempts block — that block is on the Telegram side; when it lifts, or a trusted person creates the app, Hermes can run the flow itself.
- If a site asks for a phone number, an SMS code, a CAPTCHA, or a payment card, stop at once and tell him — never ask him to hand over a code in chat.
- Never invent numbers — quote the exact HTTP status, the exact counts, and the exact text the site returned.
