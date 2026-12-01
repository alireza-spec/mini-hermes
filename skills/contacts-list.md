---
name: contacts-list
description: The bot's own contacts list for Alireza — add, find, and remove people he names in chat. It does NOT see the phone's address book.
source: Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01), code-only; no Hermes-box original. New module contacts.js + this text.
status: wired-new
---

# Contacts List

Use when Alireza asks the bot to remember, find, or remove a contact.

## What it can do

- Add a contact: name + phone + note, in contacts.local.json.
- List contacts, search by name/phone/note, remove by name.

## Rules

- This is the bot's OWN list, entered by him in chat. It cannot read the phone's address book — device contacts live in the Muse runtime, not in this bot — and it must say so plainly whenever he asks for a phone contact it was never told.
- Never claim a contact exists that was never added here.
- Never invent a phone number.
- Approval gate (user 2026-12-02 00:20): REMOVING a contact proposes first — تایید/لغو card, 5-min expiry, single use; the removal runs only on تایید. Adding a contact needs no separate approval: the request itself is the approval.
