---
name: cleanup-files
description: /cleanup — list the files/videos the bot downloaded or made for you, and delete them one by one or all together, so the disk never fills (the Altare lesson).
source: new skill written on this VM 2026-12-02 (Mini-Hermes v6.4 — user order 2026-12-02 02:33: add a cleanup section). No original-box counterpart. The original Hermes died because its disk filled silently (51 GiB of 40 GiB); this section is the user-facing way to free space before the 8 GB floor is hit.
status: new
---

# Cleanup — پاک‌سازی فایل‌های دانلود/ساخته‌شده

Use when Alireza asks to clean up, free disk space, delete downloads, or see what the bot has made — or when the disk guard warns.

## What it lists

- ONLY entries in the temp dir whose name starts with `mini-hermes-` — that is where every bot-made/downloaded file lands: downloads (`mini-hermes-dl-*`), builds (`mini-hermes-builds`), games, sites, docs, images, GIFs, vocals, quote cards, browser screenshots, user files (`mini-hermes-<userId>-*`), stream/rtmp temp dirs.
- Each item shows its real size from disk (directories summed recursively) and its age; items made in the last 5 minutes are flagged "تازه" (they may still be mid-download).
- The section also shows total disk used/free and warns below 10 GB free, critical below the 8 GB floor (same thresholds as /selftest).

## What it NEVER lists or deletes

- Tools, skills, code, configs, secrets, state files (`memory.local.json`, `schedules.local.json`, `secrets.local.json`), the repo itself, `node_modules`, vendored wheels, the bot log. Those are never `mini-hermes-*` entries in the temp dir, so they cannot appear here — by design, not by a filter that could be bypassed.
- Symlinked entries are never listed, and a delete target that is a symlink out of the temp dir is refused. Path traversal (`../`, absolute paths, separators) is refused.

## How deletion works

- One by one: each item has its own delete button; "حذف همه" deletes the whole listed set.
- Every delete needs his explicit confirmation first — a تایید/لغو card (consumed once, 5-minute expiry), per the standing approval gate. Nothing is removed on the list tap alone.
- Delete-all confirms against a snapshot of the exact names listed at proposal time; files created after the snapshot are never deleted by that confirmation.
- After deletion the bot reports exactly what was removed and how many bytes were freed, verified from disk (the path is checked gone afterwards). A skipped item is reported with its reason, never as deleted.

## Rules

- Sizes and freed space are measured from disk, never guessed.
- The section is owner/allowlisted users only (the bot is owner-only by default) — the same allowlist as every other command.
- Deleting a file that is still being downloaded breaks that download; the confirm card says so for fresh items.
- The bot log and caches are NOT here — `/clean` already clears those.
