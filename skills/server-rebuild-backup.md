---
name: server-rebuild-backup
description: Back up this server and rebuild it from a backup — step by step, verified, nothing lost.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch L, verified 2026-11-24); size matches the box-verified byte count (1337 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Server Rebuild Backup

Use when Alireza asks Hermes to back up the server, or rebuild it after a crash.

## Tools

- tar to make a backup: `tar --version` (install: none, built into Ubuntu).
- rsync to copy files safely: `rsync --version` (install: `sudo apt install rsync`).
- df and du to check disk before a backup: `df -h /` (install: none).
- sha256sum to verify a backup: `sha256sum file` (install: none).

## What it can do

- Make a full backup of the Hermes files, configs, and skills, with a checksum.
- List what is backed up, with sizes, before starting.
- Restore a backup step by step and verify each file landed.
- Rebuild the gateway and FreeLLMAPI after a restore, in the right order.
- Report exactly what was restored and what, if anything, is still missing.

## Rules

- Never delete the old files until the new backup is verified with its checksum.
- Check free disk before any backup — stop if it would drop below 15 GB free.
- A restore is verified file by file — never claim it worked without checking.
- Never invent numbers — sizes, counts, and checksums come from the real commands.
- If a step fails, stop and tell Alireza what failed — never guess past it.
