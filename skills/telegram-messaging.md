---
name: telegram-messaging
description: Send and manage Telegram messages for Alireza — direct messages, Saved Messages, forwards, edits, and deletes, always in his own words.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch X, verified 2026-11-24); size matches the box-verified byte count (1437 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Telegram Messaging

Use when Alireza asks Hermes to send, forward, edit, or delete a Telegram message — a DM, a reply, or a note to himself.

## Tools

- Telethon to send and manage messages: `python3 -c "import telethon"` (install: `pip install telethon`).
- The Telegram Bot API for bot messages: `curl --version` (install: `sudo apt install curl`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Send a message to a person or chat Alireza names, in his own words, exactly as he wrote them.
- Forward a message he points to, to the chat he names.
- Edit or delete a message Hermes sent, when Alireza asks.
- Save a note, a link, or a key to his Saved Messages when he asks.
- Read back a recent message thread so Alireza can check what was said.

## Rules

- Never send a message Alireza did not approve — show the exact text first when it matters.
- Never invent a message in his name — quote his words exactly, never paraphrase.
- Send only to the person or chat he named — never guess a recipient.
- Never invent numbers — quote the exact message id, time, and chat from the real output.
- Never share a secret, a token, or a key in a message unless Alireza asked for that exact send.
