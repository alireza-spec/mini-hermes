---
name: account-creation
description: Create a new account on a website or service for Alireza — signup, verification, and the first login — using only the second identity he approved, never his own details.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch V, verified 2026-11-24); size matches the box-verified byte count (1951 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Account Creation

Use when Alireza asks Hermes to make him a new account somewhere — a free tier, a trial, a developer key, a mailbox.

## Tools

- curl for signup and login probes: `curl -s -o /dev/null -w "%{http_code}" URL` (install: none).
- A browser session only when a site blocks curl (install: none — use the cloud browser via Silco, never a headless hack).
- temp-email-accounts skill for a throwaway inbox when the site needs an email.

## What it can do

- Walk a signup form end to end: email, username, password, and the verification step.
- Use the approved second identity only: silcoagent@atomicmail.io, name Alex Morgan, born 01/01/1990, United Kingdom.
- Report exactly what the site asked for at each step, and stop the moment it asks for something not approved.
- Save the new login in the right place (Soma Saved Messages or .env, as Alireza directs) — never in a SKILL.md or a log.
- Verify the account works with a first login probe and report the exact result.

## Rules

- Never use the real name of Alireza, his email, phone number, or any personal detail for an account — only the approved second identity above.
- Never invent a password for him — Alireza sets every password himself, in the console or on his phone.
- If a site asks for a phone number, an SMS code, or a payment card, stop at once and tell him — do not ask him to hand over a code in chat.
- If a site asks for a CAPTCHA, a Turnstile, or a human check, stop and tell him — Hermes never solves a human check for him.
- If signup fails, quote the exact error text from the site — never guess why it failed.
- Never invent numbers — quote the exact HTTP status, the exact counts, and the exact text the site returned.
