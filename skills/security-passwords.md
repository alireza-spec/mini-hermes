---
name: security-passwords
description: Keep Alireza's accounts and passwords safe, and check for leaks.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AH, verified 2026-11-26); size matches the box-verified byte count (1167 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Security Passwords

Use when Alireza asks about passwords or account safety.

## Tools

- python3 to check password strength: `python3 --version` (install: `sudo apt install python3`).
- curl to check breach lists: `curl --version` (install: `sudo apt install curl`).
- grep to search saved notes: `grep --version` (install: `sudo apt install grep`).

## What it can do

- Make a strong password he can remember.
- Check whether an account appeared in a known leak.
- List which of his accounts share the same password.
- Explain two-step verification in simple Persian.
- Never store a password in plain text.

## Persian triggers

- «پسورد بساز» — make a password.
- «امن هست» — is it safe.
- «هک شدم» — was I hacked.
- «رمزمو عوض کنم» — should I change my password.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never ask for his real passwords in chat.
- Never write a password into any file or log.
