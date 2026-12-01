# Mini-Hermes disk budget — v5 (completeness ordered over the old budget)

The Altare box died because its disk filled up (~51 GB used of a 40 GB limit,
about 9 GB of it the `~/.hermes` memory directory plus media tools and film
files). This repo is built so that cannot happen again.

## v5 totals (honest, measured where possible)

v5 changes vs v3: the startup model probe and the Bing RSS search fallback
need no disk at all (a few KB of code); `ai.js` (skills AI helper) is a few
KB; the 261 MB `.demucs-probe` pip junk from the v3 probe was deleted from
the tree in v5. The totals below are unchanged from v3.

The v3 completeness order supersedes the old "~1 GB max for all tools"
budget: the features the user ordered need the tools installed. New
expected total is **~3–3.5 GB of the 32 GB codespace disk** — still
an order of magnitude under the limit, with room for working files.

| Item | Size | Why / status |
|---|---|---|
| Repo (code, README, skills, docs) | < 2 MB | Text only. 139 skill files (reference). |
| Media tools v2 (ffmpeg, ImageMagick, gifsicle, mediainfo, exiftool, sox, jq, Pillow + Raqm + Noto/Vazirmatn fonts, opencv, poppler-utils) | ~1 GB max | System packages installed once at codespace creation. No model downloads, no datasets. |
| Headless browser (Playwright npm 19 MB + Chromium headless-shell 282 MB + ffmpeg shim 5 MB) | ~306 MB | Measured 2026-12-01 (full Chromium 414 MB deliberately NOT installed). `~/.mini-hermes-tools` + `~/.cache/ms-playwright`. |
| LibreOffice headless (writer/calc/impress, --no-install-recommends) | ~450 MB | For docx/xlsx/pptx/pdf conversion. Estimate — verify after install. |
| Python doc libs + matplotlib (python-docx, openpyxl, python-pptx, pypdf, matplotlib) | ~120 MB | pip. Estimate. |
| yt-dlp | ~15 MB | pip. |
| Demucs + CPU torch | ~700 MB | pip (CPU index only — plain pip pulls ~2.5 GB of CUDA wheels, never do that). torch CPU wheel ~175 MB + torchaudio + demucs deps + models ~300 MB. Installed because vocal isolation was ordered; if the install fails, isolateVocals refuses plainly. **Not verified on this VM yet** (CPU-torch probe install in progress). |
| ApiTap CLI (@apitap/core, global npm) | ~300 MB | Large download, Playwright dep. Best-effort install. |
| Telethon + py-tgcalls (userbot sidecar) | ~50 MB | pip. py-tgcalls best-effort. |
| wrangler + gh CLIs | ~100 MB | npm/apt. Tokens still needed from the user. |
| Bot log (`mini-hermes.log`) | KBs | One rolling log file; the bot writes a few lines per start. |
| Per-speaker memory (RAM) | 0 on disk | Last 30 turns per speaker in RAM, max 500 speakers. Gone when the codespace stops — by design. |
| Persistent memory (`memory.local.json`) | max 256 KB | Capped: oldest summaries drop first, then oldest facts. Gitignored, never pushed. |
| Secrets (`secrets.local.json`) | KBs | Labels + values only, `chmod 600`, gitignored, never pushed, never logged. |
| Browser sessions (`browser-sessions.local.json`) | KBs | Cookies + storage state only — NEVER credentials. `chmod 600`, gitignored. |
| Schedules + watchlist (`schedules.local.json`, `watchlist.local.json`) | KBs | Gitignored. |
| Working files (`/tmp/mini-hermes-*`) | < 20 MB each | One current file per user (the DM working file). Replaced when a new file arrives (old one deleted), cleared by `/new`. Generated outputs deleted right after sending. |
| **Total expected** | **~3–3.5 GB of the 32 GB codespace disk** | |

## What is deliberately NOT here

- **No `~/.hermes`-style memory directory.** The main Hermes kept ~9 GB of
  memory, skills state and history on disk. Mini-Hermes keeps memory in RAM
  only. If long-term memory is ever wanted, it belongs in a small file in the
  repo (kilobytes) or an external store — never a multi-GB directory.
- **No film files, no downloads kept.** Anything downloaded for a job goes to
  `/tmp` and is deleted after delivery. The bot never stores media.
- **No local model weights** (except Demucs' separation model, ~300 MB,
  needed for vocal isolation). The bot calls the Gemini API. No local LLM.
- **No datasets.** No IMDb dumps, no trailer indexes, no archives.

## Rules

1. Anything that would grow the disk (a download, a render, a conversion)
   goes to `/tmp` and is deleted right after it is delivered — except the
   one current working file per user, which is deleted when replaced or
   on `/new`.
2. Nothing is written to the repo at runtime except the log file, the
   persistent memory file (capped at 256 KB) and the secrets file
   (`chmod 600`). All three are gitignored and never pushed.
3. If disk use ever passes 5 GB (v3 rule, was 2 GB), stop and report —
   something is keeping files it should not keep.
4. The setup script (`.devcontainer/setup-media-tools.sh`) is the only thing
   that installs packages, and it runs once at codespace creation — never on
   every start, so it cannot re-download on each boot.
