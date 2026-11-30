---
name: telegram-search-awareness
description: Search Telegram for Alireza — find a message, a file, or a post across his chats and channels, and keep track of what is new.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch X, verified 2026-11-24); size matches the box-verified byte count (1465 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Telegram Search Awareness

Use when Alireza asks Hermes to find something on Telegram — a message, a file, a post — or to watch for what is new.

## Tools

- Telethon to search chats and channels: `python3 -c "import telethon"` (install: `pip install telethon`).
- grep to search saved message exports: `grep --version` (install: `sudo apt install grep`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Search his chats and channels for a word or phrase and show the real matching messages.
- Find a file or a photo by name or date, and report its exact chat and date.
- Search Saved Messages for a link, a key, or a note he saved.
- Watch a channel he names for new posts and report each one exactly.
- Keep a short list of what is new so Alireza can catch up at a glance.

## Rules

- Search only the chats and channels Alireza can already see — never a private chat he is not in.
- Never invent numbers — quote the exact dates, message counts, and chat names from the real output.
- If nothing matches, say so plainly — never guess a message or invent one.
- Quote a found message exactly, with its real date and sender — never paraphrase it.
- Never share search results from his private chats with anyone but him.
