#!/bin/bash
# install-userbot.sh — install the userbot stack in an ALREADY-RUNNING
# codespace (or on this VM, best-effort). The devcontainer setup script
# only runs at container creation, so a running box never got Telethon /
# py-tgcalls — this script is the manual equivalent for a live box.
#
#   bash scripts/install-userbot.sh [--dry-run]
#
# Installs:
#   telethon   (REQUIRED — login + all MTProto actions)
#   py-tgcalls (BEST-EFFORT — group-call video; if it fails, group-call
#               video is unavailable and the bot offers file delivery
#               instead — never a faked stream)
# Verifies:
#   telethon / py-tgcalls imports, ffmpeg on PATH.
#
# DIAGNOSIS (v6 — why the old script failed, 2026-12-01):
#   The codespace egress proxy breaks pypi.org (ReadTimeoutError /
#   SSLEOFError — the same failure that blocked python-pptx in the v5
#   box session). The old script ran plain `pip install telethon` from
#   that broken index, so pip failed every time — and the failure was
#   INVISIBLE because every pip call was silenced (`--quiet`,
#   `2>/dev/null`). The script then exited 1 (Telethon still missing),
#   which the bot surfaced as `Command failed: bash
#   /workspaces/mini-hermes/scripts/install-userbot.sh`.
#   The fix: install from VENDORED wheels in vendor/ (downloaded on a
#   machine where PyPI works; see vendor/README.md) with
#   `pip install --no-index --find-links vendor/` — no network at all
#   for these packages. Network pip is only a fallback when a wheel is
#   missing, and NOTHING is silenced any more: a failing step prints
#   the exact pip error.
#
# Idempotent: safe to run again. Exits 0 only when Telethon is
# importable afterwards, 1 otherwise. py-tgcalls failure never fails
# the script on its own. --dry-run prints the plan (wheels found,
# exact commands) without installing anything.
set -u

# This VM sets PYTHONNOUSERSITE=1, which hides ~/.local site-packages
# from sys.path — a `pip install --user` then "succeeds" while the
# import still fails. Re-enable the user site for everything this
# script (and its verify step) runs. The codespace does not set the
# variable, so this is a no-op there.
export PYTHONNOUSERSITE=0

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Tests override the wheel source: INSTALL_USERBOT_VENDOR_DIR.
VENDOR_DIR="${INSTALL_USERBOT_VENDOR_DIR:-$ROOT/vendor}"

DRY_RUN=0
if [ "${1:-}" = "--dry-run" ]; then DRY_RUN=1; fi

echo "=== userbot install (Telethon + py-tgcalls) ==="
echo "repo: $ROOT"
echo "vendor dir: $VENDOR_DIR"

vendor_has() {
  # $1 = wheel glob, e.g. "telethon-*.whl". True when >=1 file matches.
  ls "$VENDOR_DIR"/$1 >/dev/null 2>&1
}

echo "--- vendor wheels ---"
for w in "telethon-*.whl" "py_tgcalls-*.whl" "ntgcalls-*.whl" "rsa-*.whl" "pyaes-*.whl"; do
  if vendor_has "$w"; then echo "  ok - $w ($(ls "$VENDOR_DIR"/$w | head -1 | xargs basename))";
  else echo "  MISSING - $w"; fi
done

# Resolve a pip that works: prefer `python3 -m pip`; fall back to pip3.
PIP_OK=0
PIP_CMD="python3 -m pip"
if python3 -m pip --version >/dev/null 2>&1; then
  PIP_OK=1
elif command -v pip3 >/dev/null 2>&1; then
  PIP_CMD="pip3"
  PIP_OK=0
else
  echo "pip: MISSING (no python3 -m pip and no pip3) — cannot install anything"
fi

if [ "$DRY_RUN" = 1 ]; then
  echo "--- DRY-RUN: no install, only the plan ---"
  echo "would run (vendor route):"
  echo "  $PIP_CMD install --user --break-system-packages --no-index --find-links \"$VENDOR_DIR\" telethon==1.45.0"
  echo "  $PIP_CMD install --user --break-system-packages --no-index --find-links \"$VENDOR_DIR\" py-tgcalls==2.3.3"
  echo "would run (network fallback, only if a wheel above is MISSING):"
  echo "  PIP_DEFAULT_TIMEOUT=120 PIP_RETRIES=3 $PIP_CMD install --user --break-system-packages telethon==1.45.0 py-tgcalls==2.3.3"
  echo "would verify: python3 -c \"import telethon\" ; python3 -c \"import pytgcalls\" ; command -v ffmpeg"
  if vendor_has "telethon-*.whl" && vendor_has "py_tgcalls-*.whl"; then
    echo "DRY-RUN: plan is complete (vendor wheels present)"
    exit 0
  fi
  echo "DRY-RUN: plan is INCOMPLETE — vendor wheels missing, network fallback would be needed"
  exit 1
fi

# Install ONE package spec. Vendor wheels first (no network); if the
# wheel is absent, fall back to network pip. Output is LOUD on purpose:
# a failing step must print the exact pip error (v6 fix — the old
# script silenced it and the bot could only report "Command failed").
# $1 = package spec (e.g. telethon==1.45.0); $2 = wheel glob for it.
pip_install() {
  local spec="$1" glob="$2"
  if vendor_has "$glob"; then
    echo "installing $spec from vendor/ (offline, --no-index)..."
    # shellcheck disable=SC2086
    $PIP_CMD install --user --break-system-packages --no-index --find-links "$VENDOR_DIR" "$spec"
    local rc=$?
    if [ "$rc" -eq 0 ]; then echo "$spec: installed from vendor/"; return 0; fi
    echo "$spec: VENDOR INSTALL FAILED (exit $rc) — pip error is printed above; trying network pip as a fallback..."
  else
    echo "$spec: no vendor wheel ($glob) — trying network pip..."
  fi
  echo "installing $spec from PyPI (network fallback; the codespace proxy often breaks this)..."
  # shellcheck disable=SC2086
  PIP_DEFAULT_TIMEOUT=120 PIP_RETRIES=3 $PIP_CMD install --user --break-system-packages "$spec"
  rc=$?
  if [ "$rc" -eq 0 ]; then echo "$spec: installed from PyPI"; return 0; fi
  echo "$spec: NETWORK INSTALL FAILED TOO (exit $rc) — pip error is printed above"
  return 1
}

py_import_ok() {
  # $1 = module name. Loud on failure: prints the import error.
  python3 -c "import $1" 2>&1
}

echo "--- telethon (required) ---"
if py_import_ok telethon >/dev/null 2>&1; then
  echo "telethon: already installed"
else
  if pip_install "telethon==1.45.0" "telethon-*.whl"; then
    echo "telethon: installed"
  else
    echo "telethon: INSTALL FAILED — see the pip error above (usually the codespace proxy blocking pypi.org; vendor/ wheels are the fix — check they are present)"
  fi
fi

echo "--- py-tgcalls (best-effort; group-call video only) ---"
if py_import_ok pytgcalls >/dev/null 2>&1; then
  echo "pytgcalls: already installed"
else
  if pip_install "py-tgcalls==2.3.3" "py_tgcalls-*.whl"; then
    echo "pytgcalls: installed"
  else
    echo "pytgcalls: INSTALL FAILED (best-effort) — group-call VIDEO will be unavailable; audio/file delivery still works"
  fi
fi

echo "=== verify ==="
# LOUD verify: the version lines (or the import error) are printed.
python3 -c "import telethon; print('telethon:', telethon.__version__)" 2>&1 \
  || echo "telethon: MISSING"
python3 -c "import pytgcalls; print('pytgcalls:', pytgcalls.__version__)" 2>&1 \
  || echo "pytgcalls: MISSING"
command -v ffmpeg >/dev/null 2>&1 && echo "ffmpeg: ok ($(command -v ffmpeg))" || echo "ffmpeg: MISSING"
echo "=== DONE ==="

if py_import_ok telethon >/dev/null 2>&1; then
  echo "Userbot login is ready: run /userbot in the bot chat to log in."
  exit 0
else
  echo "Userbot is NOT ready: Telethon is missing. The pip error above is the cause — if it is a proxy/pypi error, make sure vendor/ wheels are present and re-run this script."
  exit 1
fi
