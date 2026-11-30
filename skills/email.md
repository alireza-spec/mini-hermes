---
name: email
description: Read, draft, and send email for Alireza from his own mailbox.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AH, verified 2026-11-26); size matches the box-verified byte count (1179 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Email

Use when Alireza asks to read, send, or reply to email.

## Tools

- curl to reach the mail service: `curl --version` (install: `sudo apt install curl`).
- python3 to format messages: `python3 --version` (install: `sudo apt install python3`).
- grep to search the inbox: `grep --version` (install: `sudo apt install grep`).

## What it can do

- Read his newest mail and summarise it in Persian.
- Find a message by sender, subject, or words inside it.
- Draft a reply in his tone and show it before sending.
- Send only after he approves the exact text.
- Never open attachments from unknown senders.

## Persian triggers

- «ایمیلامو بخون» — read my email.
- «ایمیل بفرست» — send an email.
- «جواب بده» — reply to it.
- «ایمیل جدید هست» — is there new mail.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never send mail without his approval of the exact text.
- Never share his mailbox contents with anyone else.
