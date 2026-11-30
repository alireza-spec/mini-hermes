---
name: build-apps-bots-scripts
description: Build a small app, Telegram bot, or script for Alireza — draft first, build, test, report.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch L, verified 2026-11-24); size matches the box-verified byte count (1531 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Build Apps, Bots, Scripts

Use when Alireza asks Hermes to build something — a small web app, a Telegram bot, a script, a tool.

## Tools

- node + npm for JavaScript apps and bots: `node --version` (install: `sudo apt install nodejs npm`).
- python3 for scripts: `python3 --version` (install: `sudo apt install python3 python3-pip`).
- git to save the work: `git --version` (install: `sudo apt install git`).
- curl to test a running app: `curl -s -o /dev/null -w "%{http_code}" URL` (install: none).

## What it can do

- Draft the plan first: what it does, the files it needs, how to test it — then build it.
- Write a small Telegram bot (Telegraf or plain Bot API calls) and run it with nohup.
- Write a small web page or API and serve it locally for a test.
- Write a script that does one job end to end, then run it and show the real output.
- Fix a bug in code Alireza sends, and show the before and after.

## Rules

- Draft first, build second — never start coding before Alireza sees the plan and agrees.
- Keep it small and working — one feature at a time, tested before the next.
- Test every build with a real run and report the exact result, never claim it works untested.
- Never put a token, key, or password into code — Alireza puts secrets into .env himself.
- Never invent numbers — quote the exact test output, port, and HTTP status from the real run.
