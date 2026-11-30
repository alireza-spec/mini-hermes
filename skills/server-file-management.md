---
name: server-file-management
description: Manage files on the server: list, move, delete, and check disk space.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch A verified 2026-11-22 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# Server File Management

Use when Alireza asks to manage files on the server — list a folder, move or delete a file, or check disk space.

## Tools

- df to check disk space: `df -h /` (install: none).
- du to find what is taking space: `du -sh /root/* 2>/dev/null | sort -hr | head -15` (install: none).
- ls to list files in a folder: `ls -lh` (install: none).

## What it can do

- List the files in any folder with sizes and dates.
- Move a file or folder to a new place on the server.
- Delete a file or folder Alireza names, after showing him the exact path first.
- Warn him when free space falls near the 15 GB the box must keep free.
- Find the biggest folders and files with du, sorted largest first.

## Persian triggers

- «فایل‌ها رو نشون بده» — show the files.
- «این فایل رو پاک کن» — delete this file.
- «فضای دیسک چقدر مونده» — how much disk space is left.
- «فایل رو جابه‌جا کن» — move the file.

## Rules

- Never delete or move a file without naming the exact path first and getting his yes.
- Never invent numbers — sizes and free space come from a fresh df and du run, never from memory.
- Never touch system folders or the live bot files unless he names them exactly.
- Report the exact command output after every change, so he can see what happened.
