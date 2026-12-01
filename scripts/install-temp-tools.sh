#!/usr/bin/env bash
# install-temp-tools.sh — Mini-Hermes v6.4 TEMP-EMAIL + TEMP-NUMBER.
# NOTHING TO INSTALL: temp-email.js and temp-number.js use Node
# built-ins only (global fetch, URLSearchParams, AbortController).
# Total install size: 0 B (no npm packages, no apt packages, no
# downloads). This script only VERIFIES the prerequisites and the
# disk guard, so the deploy step can prove the section is ready
# without spending disk or quota.
#
# Paid providers (sms-activate, 5sim, quackr) need API keys. Keys are
# NEVER put in this script, in chat, or in a file — Alireza sets them
# in Codespaces secrets (SMS_ACTIVATE_API_KEY, FIVESIM_API_KEY,
# QUACKR_API_KEY). Without a key the balance check refuses honestly
# and no money can move.
set -euo pipefail

# --- prerequisite: Node >= 18 (global fetch) — size: 0 B (already installed) ---
if ! command -v node >/dev/null 2>&1; then
  echo "FAIL: node is not installed; temp-email.js / temp-number.js need Node >= 18 (global fetch)." >&2
  exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "FAIL: node $NODE_MAJOR < 18; global fetch is unavailable." >&2
  exit 1
fi
echo "OK: node $(node --version) (>= 18, global fetch present) — 0 B to install"

# --- prerequisite: module files present — size: 0 B (repo files) ---
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
for f in temp-email.js temp-number.js temp-approval.js skills/temp-email.md skills/temp-numbers.md; do
  if [ ! -f "$ROOT/$f" ]; then echo "FAIL: missing $f" >&2; exit 1; fi
  echo "OK: $f present ($(stat -c%s "$ROOT/$f") bytes)"
done

# --- syntax check — size: 0 B ---
node --check "$ROOT/temp-email.js"
node --check "$ROOT/temp-number.js"
node --check "$ROOT/temp-approval.js"
node --check "$ROOT/skills.js"
echo "OK: node --check passes for temp-email.js, temp-number.js, temp-approval.js, skills.js"

# --- DISK GUARD: keep >= 8 GB free on the 32 GB codespace disk ---
# This section installs 0 B, so the guard is a pre-flight measurement:
# if the disk is already below 8 GB free, the deploy must stop and
# free space first instead of piling on more tools.
FREE_KB="$(df -k "$ROOT" | awk 'NR==2 {print $4}')"
FREE_GB="$(awk -v kb="$FREE_KB" 'BEGIN {printf "%.2f", kb/1024/1024}')"
echo "Disk free at $ROOT: ${FREE_GB} GB"
if [ "$FREE_KB" -lt 8388608 ]; then
  echo "GUARD: only ${FREE_GB} GB free (< 8 GB) — free space before deploying more tools. (On the 7.5 GB Muse VM this trips by design; the 32 GB codespace passes.)" >&2
  exit 2
fi
echo "OK: disk guard passed (>= 8 GB free)"

# --- unit tests for the section — size: 0 B (stub fetch, no network) ---
node "$ROOT/test/test-temp-tools.js"
echo "OK: temp-email + temp-number ready (0 B installed)"
