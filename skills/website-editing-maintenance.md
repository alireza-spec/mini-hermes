---
name: website-editing-maintenance
description: Edit and maintain a website for Alireza — change text, fix bugs, and keep it fresh.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AF, verified 2026-11-25); size matches the box-verified byte count (1313 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Website Editing and Maintenance

Use when Alireza asks to change something on a site, fix a bug, or update a page.

## Tools

- python3 to edit page files safely: `python3 --version` (install: `sudo apt install python3`).
- curl to check the changed page live: `curl --version` (install: `sudo apt install curl`).
- git to keep a backup of every change: `git --version` (install: `sudo apt install git`).

## What it can do

- Change text, pictures, and links on a page.
- Fix a broken page or a wrong link.
- Add a new film, episode, or news item to a list.
- Keep a backup before every change so nothing is lost.
- Report exactly what changed and where.

## Persian triggers

- «سایت رو ویرایش کن» — edit the site.
- «متن سایت رو عوض کن» — change the site text.
- «لینک خرابه» — broken link.
- «سایت رو درست کن» — fix the site.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Back up a file before editing it — never edit the only copy.
- Verify the change on the live page before saying it is done.
