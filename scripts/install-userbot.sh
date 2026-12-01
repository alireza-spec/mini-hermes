#!/bin/bash
# install-userbot.sh — install the userbot stack in an ALREADY-RUNNING
# codespace (or on this VM, best-effort). The devcontainer setup script
# only runs at container creation, so a running box never got Telethon /
# py-tgcalls — this script is the manual equivalent for a live box.
#
#   bash scripts/install-userbot.sh
#
# Installs:
#   telethon   (REQUIRED — login + all MTProto actions)
#   py-tgcalls (BEST-EFFORT — group-call video; if it fails, group-call
#               video is unavailable and the bot offers file delivery
#               instead — never a faked stream)
# Verifies:
#   telethon / py-tgcalls imports, ffmpeg on PATH.
#
# Idempotent: safe to run again. Every step tolerates failure and
# reports it plainly; the script exits 0 only when Telethon is
# importable afterwards, 1 otherwise. py-tgcalls failure never fails
# the script on its own.
set -u

# This VM sets PYTHONNOUSERSITE=1, which hides ~/.local site-packages
# from sys.path — a `pip install --user` then "succeeds" while the
# import still fails. Re-enable the user site for everything this
# script (and its verify step) runs. The codespace does not set the
# variable, so this is a no-op there.
export PYTHONNOUSERSITE=0

echo "=== userbot install (Telethon + py-tgcalls) ==="

# Resolve a pip that works: prefer `python3 -m pip`; fall back to pip3.
PIP_OK=0
if python3 -m pip --version >/dev/null 2>&1; then
  PIP_OK=1
elif command -v pip3 >/dev/null 2>&1; then
  PIP_OK=0
else
  echo "pip: MISSING (no python3 -m pip and no pip3) — cannot install anything"
fi

pip_install() {
  # $1 = package spec. Tries user install, then with the system-packages
  # break flag (Debian/Ubuntu externally-managed environments).
  if [ "$PIP_OK" = 1 ]; then
    python3 -m pip install --user --quiet "$1" 2>/dev/null && return 0
    PIP_BREAK_SYSTEM_PACKAGES=1 python3 -m pip install --user --quiet "$1" 2>/dev/null && return 0
  else
    pip3 install --user --quiet "$1" 2>/dev/null && return 0
    PIP_BREAK_SYSTEM_PACKAGES=1 pip3 install --user --quiet "$1" 2>/dev/null && return 0
  fi
  return 1
}

echo "--- telethon (required) ---"
if python3 -c "import telethon" 2>/dev/null; then
  echo "telethon: already installed"
else
  if pip_install "telethon==1.45.0"; then
    echo "telethon: installed"
  else
    echo "telethon: INSTALL FAILED — check network / pip and retry"
  fi
fi

echo "--- py-tgcalls (best-effort; group-call video only) ---"
if python3 -c "import pytgcalls" 2>/dev/null; then
  echo "pytgcalls: already installed"
else
  if pip_install "py-tgcalls>=2.1"; then
    echo "pytgcalls: installed"
  else
    echo "pytgcalls: INSTALL FAILED (best-effort) — group-call VIDEO will be unavailable; audio/file delivery still works"
  fi
fi

echo "=== verify ==="
python3 -c "import telethon; print('telethon:', telethon.__version__)" 2>/dev/null \
  || echo "telethon: MISSING"
python3 -c "import pytgcalls; print('pytgcalls: ok')" 2>/dev/null \
  || echo "pytgcalls: MISSING"
command -v ffmpeg >/dev/null 2>&1 && echo "ffmpeg: ok ($(command -v ffmpeg))" || echo "ffmpeg: MISSING"
echo "=== DONE ==="

if python3 -c "import telethon" 2>/dev/null; then
  echo "Userbot login is ready: run /userbot in the bot chat to log in."
  exit 0
else
  echo "Userbot is NOT ready: Telethon is missing. Fix pip/network and re-run this script."
  exit 1
fi
