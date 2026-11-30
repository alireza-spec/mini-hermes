# Mini-Hermes disk budget — lean by design

The Altare box died because its disk filled up (~51 GB used of a 40 GB limit,
about 9 GB of it the `~/.hermes` memory directory plus media tools and film
files). This repo is built so that cannot happen again.

## What lives on disk

| Item | Size | Why it stays small |
|---|---|---|
| Repo (code, README, skills, docs) | < 1 MB | Text only. 139 skill files. |
| Media tools (ffmpeg, ImageMagick, gifsicle, mediainfo, exiftool, sox, jq, Pillow + Raqm + Noto/Vazirmatn fonts, opencv, poppler-utils) | ~1 GB max | System packages installed once at codespace creation. No model downloads, no datasets. |
| Bot log (`mini-hermes.log`) | KBs | One rolling log file; the bot writes a few lines per start. |
| Per-speaker memory (RAM) | 0 on disk | Last 30 turns per speaker in RAM, max 500 speakers. Gone when the codespace stops — by design. |
| Persistent memory (`memory.local.json`) | max 256 KB | Capped: oldest summaries drop first, then oldest facts. Gitignored, never pushed. |
| Secrets (`secrets.local.json`) | KBs | Labels + values only, `chmod 600`, gitignored, never pushed, never logged. |
| Working files (`/tmp/mini-hermes-*`) | < 20 MB each | One current file per user (the DM working file). Replaced when a new file arrives (old one deleted), cleared by `/new`. Generated outputs deleted right after sending. |
| **Total expected** | **~1 GB of the 32 GB codespace disk** | |

## What is deliberately NOT here

- **No `~/.hermes`-style memory directory.** The main Hermes kept ~9 GB of
  memory, skills state and history on disk. Mini-Hermes keeps memory in RAM
  only. If long-term memory is ever wanted, it belongs in a small file in the
  repo (kilobytes) or an external store — never a multi-GB directory.
- **No film files, no downloads kept.** Anything downloaded for a job goes to
  `/tmp` and is deleted after delivery. The bot never stores media.
- **No model downloads.** The bot calls the Gemini API (and later the router's
  lanes). No local model weights, no Playwright browser downloads (ApiTap's
  Chromium install is queued and must be weighed when it lands — it is
  hundreds of MB; install only if the skill is actually used).
- **No datasets.** No IMDb dumps, no trailer indexes, no archives.

## Rules

1. Anything that would grow the disk (a download, a render, a conversion)
   goes to `/tmp` and is deleted right after it is delivered — except the
   one current working file per user, which is deleted when replaced or
   on `/new`.
2. Nothing is written to the repo at runtime except the log file, the
   persistent memory file (capped at 256 KB) and the secrets file
   (`chmod 600`). All three are gitignored and never pushed.
3. If disk use ever passes 2 GB, stop and report — something is keeping files
   it should not keep.
4. The setup script (`.devcontainer/setup-media-tools.sh`) is the only thing
   that installs packages, and it runs once at codespace creation — never on
   every start, so it cannot re-download on each boot.
