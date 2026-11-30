---
name: temp-email-accounts
description: Create throwaway email accounts for signups that allow them, and report the credentials to Alireza.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch E, verified 2026-11-23); size matches the box-verified byte count (1537 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Temp Email Accounts

Use when Alireza asks for a throwaway email to sign up somewhere — never for his real accounts.

## Tools

- curl: `curl --version` (install: `sudo apt install curl`).
- Python 3 with requests: `pip install requests` (install: `sudo apt install python3-pip`).
- Browser-based signup as fallback when no API exists.

## Rules

- Throwaway accounts ONLY — never use Alireza's real email, and never create an account in his name without him asking.
- Try services that allow programmatic creation first (e.g. Guerrilla Mail, temp-mail APIs); if the site blocks temp mail, needs a phone number, or shows a CAPTCHA/network check, say so plainly and stop — do not fake a success.
- Report the created email AND password to Alireza in his Hermes DM so he can use them; never post credentials in a group or channel.
- Note the expiry: most temp inboxes die after minutes to hours — tell him the lifetime.
- If a signup needs a verification code from the inbox, read it from the temp inbox and pass it to him; never complete a signup that asks for payment or identity documents.
- Keep a local note of which throwaway was used where (`/root/.hermes/temp-accounts.json`) so he can ask later — passwords stored only there, never in chat history beyond the DM report.
- Never invent numbers: quote the exact inbox address, expiry and code from the service's response.
