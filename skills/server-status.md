---
name: server-status
description: Check the Altare box health — CPU, RAM, disk, gateway, FreeLLMAPI — and offer cache cleaning.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch A, verified 2026-11-22); size matches the box-verified byte count (1987 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Server Status

## Live checks (run the real commands, quote exact output)

- Uptime/load: `uptime`
- CPU/RAM: `free -h` and `top -b -n1 | head -15`
- Gateway: `ps aux | grep hermes | grep -v grep` — alive? which PID, since when?
- Gateway log: `tail -20 /tmp/hermes.log`
- FreeLLMAPI: `curl -s -o /dev/null -w "%{http_code}" http://localhost:3001/v1/models -H "Authorization: Bearer $FREELLMAPI_API_KEY"` — key from ~/.hermes/.env, never shown.
- Disk: see below.

## Disk stats (live, with details)

- `df -h /` — total, used, free. The box is 40 GB; ~15 GB must stay FREE.
- Breakdown: `du -sh /root/* 2>/dev/null | sort -hr | head -15`
- Biggest dirs: `du -sh /root/.hermes/* /root/hermes-agent/* 2>/dev/null | sort -hr | head -10`
- Biggest files: `find /root -type f -size +100M -exec ls -lh {} \; 2>/dev/null`
- Report: used/free GB, top directories with sizes, what grew since last check.

## /disk command

- The bot menu has a /disk command. Tapping it shows the live disk stats above —
  no need to ask in chat. Run the commands fresh each time it is tapped.

## Cache cleaning (only when the user asks)

- NEVER clean on your own. Only when the user asks:
  1. Show the cache sizes first: `du -sh ~/.cache/uv ~/.cache/pnpm /root/.npm /root/.cache/pip 2>/dev/null`
  2. Ask him to confirm.
  3. Clean: `uv cache clean`, `pnpm store prune`, `npm cache clean --force`, `pip cache purge`
  4. Report the freed space from a fresh `df -h /` — real numbers only.
- Cache cleaning is safe: caches are regenerable downloads; installed programs and files are untouched.

## Accuracy rule

- NEVER invent numbers. Disk, RAM, counts, dates — run the real command first and quote
  the exact output. If a check cannot run, say so plainly and never guess.

## Install

- No extra tools. Uses df/du/find/ps/curl, all present on the box.
