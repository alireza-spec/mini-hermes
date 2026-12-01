#!/bin/bash
# install-browser.sh — install the headless browser in an ALREADY-RUNNING
# codespace (the devcontainer postCreateCommand runs setup-media-tools.sh
# at creation; this script is the manual equivalent for a live box).
# Installs Playwright + Chromium headless-shell only (~306 MB total:
# shell 282 MB + ffmpeg shim 5 MB + npm package 19 MB). The full
# Chromium build (414 MB) is deliberately NOT installed.
# Usage: bash scripts/install-browser.sh
set -u

echo "=== headless browser (Playwright + Chromium headless-shell only) ==="
mkdir -p "$HOME/.mini-hermes-tools"
cd "$HOME/.mini-hermes-tools"
npm init -y >/dev/null 2>&1 || true
npm install --no-audit --no-fund playwright@1.65.1 \
  || { echo "PLAYWRIGHT: npm install failed"; exit 1; }
npx --yes playwright@1.65.1 install --only-shell chromium \
  || { echo "CHROMIUM-SHELL: download failed"; exit 1; }
npx --yes playwright@1.65.1 install-deps --only-shell chromium 2>/dev/null \
  || echo "CHROMIUM-DEPS: system deps install skipped (may already be present)"
cd - >/dev/null 2>&1 || true

echo "=== verify ==="
ls "$HOME/.mini-hermes-tools/node_modules/playwright" >/dev/null 2>&1 && echo "playwright: ok" || echo "playwright: MISSING"
ls "$HOME/.cache/ms-playwright" 2>/dev/null | grep -i headless_shell | head -1 || echo "chromium headless-shell: MISSING"
node -e "const b = require(process.env.HOME + '/.mini-hermes-tools/node_modules/playwright'); console.log('chromium launcher:', typeof b.chromium.launch);" 2>&1 | tail -1
echo "=== DONE ==="
echo "The bot picks it up automatically (browse.js resolves ~/.mini-hermes-tools/node_modules/playwright)."
echo "Restart the bot (or wait for the next poll cycle — the tool check runs at startup)."
