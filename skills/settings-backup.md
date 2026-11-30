---
name: settings-backup
description: Back up settings and config files into a dated archive, and restore from it.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch B verified 2026-11-22 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# Settings Backup

Use when Alireza asks to back up settings and config, or restore them from a backup.

## Tools

- tar to pack settings into one archive file: `tar --version` (install: none).
- cp to copy a config file before changing it: `cp --version` (install: none).
- date to stamp the backup filename: `date +%F` (install: none).

## What it can do

- Copy a config file to a safe backup copy before any change.
- Pack settings and config files into one tar archive.
- Name each backup with the date in $(date +%F) form, so backups sort by day.
- List the backups on disk with their dates and sizes.
- Restore settings from a named backup archive.

## Persian triggers

- «از تنظیمات بکاپ بگیر» — back up the settings.
- «بکاپ بگیر» — take a backup.
- «تنظیمات رو برگردون» — restore the settings.
- «بکاپ‌ها کجان» — where are the backups.

## Rules

- Never invent numbers — sizes and dates come from the real backup files on disk.
- Never overwrite a backup — a new backup gets a new dated name.
- Never restore without naming the exact backup file first and getting his yes.
- Keep the original config untouched until the backup archive is listed and confirmed on disk.
