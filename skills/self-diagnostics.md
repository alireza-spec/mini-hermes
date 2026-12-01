---
name: self-diagnostics
description: /selftest — run the bot's own health checks and report pass/fail honestly; plus the live disk guard that warns before the disk fills (the Altare lesson).
source: new skill written on this VM 2026-12-02 (Mini-Hermes v6.4 JUDGMENT — user catch-all order 2026-12-02 00:21: teach it whatever comes to mind). No original-box counterpart. The original Hermes died because its disk filled silently; the guard floor is 8 GB free on the 32 GB codespace disk (warn below 10 GB).
status: new-judgment
---

# Self-Diagnostics + Live Disk Guard

Use when Alireza asks "سالم‌ای؟" / "چک کن ببین چی خرابه" — or any time the bot should prove it is healthy instead of claiming it.

## Tools

- Node built-ins only (`fs.statfsSync` for the disk, `which` for tools, `python3 -c "import …"` for libraries). No installs, no keys.

## What it can do

- `/selftest`: runtime, disk vs the 8 GB floor, Gemini key presence (present/absent only — never the value), core tools (ffmpeg, yt-dlp, jq), judgment tools (tesseract, qrencode, zbarimg, qpdf, pandoc, ocrmypdf, mkvmerge), Python libraries (faster-whisper, pypdf, Pillow, pandas), tesseract Persian data, Playwright, state-file sizes. Every check reports pass/fail with the real reason and the fix.
- Disk guard: free space below 10 GB warns, below the 8 GB floor is critical. The live monitor ticks hourly and warns him once when the level gets worse (ok → warn → critical) — it never spams.

## Rules

- Never fake a pass: a missing tool, a missing key or a dead lane is reported as failed, with the exact install or fix command.
- Keys are never printed — only "هست / نیست".
- The disk floor is a hard rule, not a suggestion: below 8 GB free the bot says so in plain words and stops taking on big downloads until space is freed.
- The monitor warns; it never deletes his files by itself. Deleting is his call (or the approval flow).
