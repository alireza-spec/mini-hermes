#!/bin/bash
# install-all-tools.sh — Mini-Hermes v5: install any missing tools in an
# ALREADY-RUNNING codespace (the container was not rebuilt, so the
# postCreateCommand setup never ran its newer sections).
#
# Usage (from the repo root in the codespace terminal):
#   bash scripts/install-all-tools.sh
#
# What it does:
#   1. Checks every tool the bot reports in /status (checkTools() in
#      server.js) — CLI tools via `command -v`, Python modules via import.
#   2. If everything is present, it prints the table and exits 0 without
#      downloading anything.
#   3. If anything is missing, it runs .devcontainer/setup-media-tools.sh
#      ONCE — the same script postCreateCommand runs at codespace creation —
#      then re-checks and prints a per-tool table (installed / still missing).
#      A tool that still fails after the run is reported by name; the bot
#      refuses plainly for that tool instead of faking it (anti-fake rule).
#
# It never touches the bot process itself: restart the bot afterwards with
#   pkill -f "node server.js"; nohup node server.js > /tmp/mini-hermes.log 2>&1 &
# (or just restart the codespace — postStartCommand starts the bot).
# Disk: see DISK_BUDGET.md (expected total ~3-3.5 GB of the 32 GB disk).
set -u
cd "$(dirname "$0")/.." || exit 1

# v6: PYTHONNOUSERSITE=1 (set on this VM) hides ~/.local site-packages,
# so `python3 -c "import X"` reports user-installed modules as missing.
# Re-enable the user site for every check below (no-op in the codespace).
export PYTHONNOUSERSITE=0

check_cli() { command -v "$1" >/dev/null 2>&1; }
check_py() { python3 -c "import $1" >/dev/null 2>&1; }

echo "=== Mini-Hermes tools: check ==="
missing=0
for t in ffmpeg ffprobe mediainfo pdftotext convert gifsicle python3 sox soffice yt-dlp espeak-ng whois node exiftool jq; do
  if check_cli "$t"; then echo "  ok - $t"; else echo "  MISSING - $t"; missing=1; fi
done
for m in docx openpyxl pptx pypdf demucs cv2; do
  if check_py "$m"; then echo "  ok - py:$m"; else echo "  MISSING - py:$m"; missing=1; fi
done
if python3 -c "from PIL import features; import sys; sys.exit(0 if features.check('raqm') else 1)" >/dev/null 2>&1; then
  echo "  ok - py:pillow-raqm"
else
  echo "  MISSING - py:pillow-raqm"; missing=1
fi
if [ -d "$HOME/.mini-hermes-tools/node_modules/playwright" ]; then echo "  ok - playwright"; else echo "  MISSING - playwright"; missing=1; fi
if ls "$HOME/.cache/ms-playwright" 2>/dev/null | grep -qi headless_shell; then echo "  ok - chromium headless-shell"; else echo "  MISSING - chromium headless-shell"; missing=1; fi
if command -v apitap >/dev/null 2>&1; then echo "  ok - apitap"; else echo "  MISSING - apitap"; missing=1; fi

if [ "$missing" -eq 0 ]; then
  echo "=== all tools present — nothing to install ==="
  exit 0
fi

echo "=== something is missing — running the setup script once ==="
bash .devcontainer/setup-media-tools.sh

echo "=== re-check ==="
still_missing=0
for t in ffmpeg ffprobe mediainfo pdftotext convert gifsicle python3 sox soffice yt-dlp espeak-ng whois node exiftool jq; do
  if check_cli "$t"; then echo "  ok - $t"; else echo "  STILL MISSING - $t"; still_missing=1; fi
done
for m in docx openpyxl pptx pypdf demucs cv2; do
  if check_py "$m"; then echo "  ok - py:$m"; else echo "  STILL MISSING - py:$m"; still_missing=1; fi
done
if [ "$still_missing" -ne 0 ]; then
  echo "=== some tools are STILL missing — the bot will refuse plainly for those (see README) ==="
  exit 1
fi
echo "=== all tools installed ==="
