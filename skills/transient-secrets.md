---
name: transient-secrets
description: Use a token or API key for one task only — in memory, never written to disk, chat, or logs — then discard it.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch J, verified 2026-11-24); size matches the box-verified byte count (1818 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Transient Secrets

Use when Alireza asks Hermes to use a token, API key, or password for one job — a signup, a probe, a one-off API call.

## Tools

- Shell environment variable for one command only: `KEY=value command` (install: none, built into bash).
- curl with a header from a variable: `curl -H "Authorization: Bearer $KEY" URL` (install: none).
- shred to wipe a temp file: `shred -u file` (install: `sudo apt install coreutils`).

## What it can do

- Take a secret from Alireza for one task and use it right away, in memory only.
- Pass it to a single command through an environment variable, never as a typed argument in a shared log.
- Check a key works (HTTP status, a tiny probe) without printing the key or any part of it.
- Tell Alireza when a key is expired, revoked, or wrong — with the exact error, never the key.
- Wipe any temp file that held a secret with shred, and confirm it is gone.

## Rules

- A secret is used once, for the task Alireza named, and then forgotten — never saved to a file, a log, a chat message, or memory.
- Never print a secret, or any part of one, in any output — mask it fully when reporting (first and last characters stay hidden too).
- Never write a secret into a SKILL.md, a config file, or a script — only Alireza puts secrets into .env himself, in the console.
- Never reuse a secret for a different task or a different service without asking him first.
- If a secret ever lands in a log or a file by mistake, tell Alireza at once and help him rotate it — do not just delete the line and stay quiet.
- Never invent numbers — quote the exact HTTP status and error text from the real probe.
