#!/bin/bash
# install-userbot.sh — install the userbot stack in an ALREADY-RUNNING
# codespace (or on this VM, best-effort). The devcontainer setup script
# only runs at container creation, so a running box never got Telethon /
# py-tgcalls — this script is the manual equivalent for a live box.
#
#   bash scripts/install-userbot.sh [all|telethon|pytgcalls]
#
# Installs:
#   telethon   (REQUIRED — login + all MTProto actions)
#   py-tgcalls (BEST-EFFORT — group-call video; if it fails, group-call
#               video is unavailable and the bot offers file delivery
#               instead — never a faked stream)
# Verifies:
#   telethon / py-tgcalls imports, ffmpeg on PATH.
#
# v6 fixes (the user's phone test: "Command failed" after a few minutes,
# Telethon + py-tgcalls both still missing):
#   1. The old script sent ALL pip output to /dev/null, so the real
#      failure was invisible — the bot could only repeat the generic
#      "Command failed: bash ...". Every pip run now logs to
#      $USERBOT_INSTALL_LOG (default /tmp/mini-hermes-userbot-install.log)
#      and the script prints the failing command + the log tail.
#   2. The old script ran both installs in ONE bash process under the
#      bot's 300 s execFile timeout; the slow py-tgcalls step (a ~50 MB
#      native wheel + 14 deps, ~30-60 s on a fast link, minutes on a
#      slow one) could get the whole run killed AFTER telethon had
#      already installed — and the kill reported total failure. Steps
#      are now separate modes (telethon / pytgcalls) so the bot runs
#      them as two calls with their own timeouts; a py-tgcalls timeout
#      can never take the telethon result down with it.
#   3. Each pip install is retried once (transient network), and the
#      Debian externally-managed-environment case is tried FIRST with
#      the explicit --break-system-packages flag (more reliable than
#      the PIP_BREAK_SYSTEM_PACKAGES env var on old pip).
#
# Idempotent: safe to run again. Exit codes: 0 = Telethon importable
# (py-tgcalls may still be missing — best-effort); 2 = Telethon missing
# after install; 1 = usage error. py-tgcalls failure never fails the
# script on its own.
set -u

# This VM sets PYTHONNOUSERSITE=1, which hides ~/.local site-packages
# from sys.path — a `pip install --user` then "succeeds" while the
# import still fails. Re-enable the user site for everything this
# script (and its verify step) runs. The codespace does not set the
# variable, so this is a no-op there.
export PYTHONNOUSERSITE=0

LOG="${USERBOT_INSTALL_LOG:-/tmp/mini-hermes-userbot-install.log}"
MODE="${1:-all}"
case "$MODE" in
  all|telethon|pytgcalls) ;;
  *) echo "usage: bash scripts/install-userbot.sh [all|telethon|pytgcalls]" >&2; exit 1 ;;
esac

: > "$LOG" 2>/dev/null || LOG="/tmp/mini-hermes-userbot-install.$$.log"
log() { echo "$*" | tee -a "$LOG"; }

echo "=== userbot install (mode: $MODE; log: $LOG) ===" | tee -a "$LOG"

# Resolve a pip that works: prefer `python3 -m pip`; fall back to pip3.
PIP=()
if python3 -m pip --version >/dev/null 2>&1; then
  PIP=(python3 -m pip)
elif command -v pip3 >/dev/null 2>&1; then
  PIP=(pip3)
else
  log "pip: MISSING (no python3 -m pip and no pip3) — cannot install anything"
  echo "FAILED: pip is missing — no python3 -m pip and no pip3 (see $LOG)"
  exit 2
fi

pip_install() {
  # $1 = package spec. Tries, in order, with the full output logged:
  #   1. --break-system-packages (Debian/Ubuntu PEP 668, explicit flag)
  #   2. plain --user (venv / non-Debian)
  #   3. PIP_BREAK_SYSTEM_PACKAGES=1 (old-pip fallback)
  # Each variant is attempted twice (transient network). Returns 0 on
  # the first success; on total failure the log holds the last output.
  local spec="$1"
  local attempt variant
  for attempt in 1 2; do
    for variant in break plain envvar; do
      echo "+ ${PIP[*]} install --user [$variant] $spec (attempt $attempt)" >> "$LOG"
      if [ "$variant" = break ]; then
        "${PIP[@]}" install --user --break-system-packages "$spec" >>"$LOG" 2>&1 && return 0
      elif [ "$variant" = plain ]; then
        "${PIP[@]}" install --user "$spec" >>"$LOG" 2>&1 && return 0
      else
        PIP_BREAK_SYSTEM_PACKAGES=1 "${PIP[@]}" install --user "$spec" >>"$LOG" 2>&1 && return 0
      fi
      # A full disk cannot be retried away — fail fast and say so
      # plainly instead of burning minutes on doomed attempts.
      if tail -5 "$LOG" | grep -q "No space left on device"; then
        log "DISK FULL: pip cannot write (No space left on device) — free disk space and re-run; not retrying."
        return 1
      fi
    done
    sleep 2
  done
  return 1
}

install_telethon() {
  log "--- telethon (required) ---"
  if python3 -c "import telethon" 2>/dev/null; then
    log "telethon: already installed"
    return 0
  fi
  if pip_install "telethon==1.45.0"; then
    log "telethon: installed"
    return 0
  fi
  log "telethon: INSTALL FAILED — last pip output:"
  tail -5 "$LOG"
  return 1
}

install_pytgcalls() {
  log "--- py-tgcalls (best-effort; group-call video only) ---"
  if python3 -c "import pytgcalls" 2>/dev/null; then
    log "pytgcalls: already installed"
    return 0
  fi
  if pip_install "py-tgcalls>=2.1"; then
    log "pytgcalls: installed"
    return 0
  fi
  log "pytgcalls: INSTALL FAILED (best-effort) — group-call VIDEO will be unavailable; audio/file delivery still works. Last pip output:"
  tail -5 "$LOG"
  return 1
}

TELETHON_FAILED=0
case "$MODE" in
  all)
    install_telethon || TELETHON_FAILED=1
    install_pytgcalls || true
    ;;
  telethon)
    install_telethon || TELETHON_FAILED=1
    ;;
  pytgcalls)
    install_pytgcalls || true
    ;;
esac

log "=== verify ==="
if python3 -c "import telethon" 2>/dev/null; then
  python3 -c "import telethon; print('telethon:', telethon.__version__)" | tee -a "$LOG"
else
  log "telethon: MISSING"
fi
if python3 -c "import pytgcalls" 2>/dev/null; then
  log "pytgcalls: ok"
else
  log "pytgcalls: MISSING"
fi
command -v ffmpeg >/dev/null 2>&1 && log "ffmpeg: ok ($(command -v ffmpeg))" || log "ffmpeg: MISSING"
log "=== DONE (log: $LOG) ==="

if python3 -c "import telethon" 2>/dev/null; then
  log "Userbot login is ready: run /userbot in the bot chat to log in."
  exit 0
fi
# v6.1 (review catch): in pytgcalls-only mode, success means pytgcalls
# is importable — exiting 2 for a missing telethon misreported the step
# that was actually asked for.
if [ "$MODE" = pytgcalls ] && python3 -c "import pytgcalls" 2>/dev/null; then
  log "pytgcalls is ready (telethon was not asked for in this mode)."
  exit 0
fi
log "Userbot is NOT ready: Telethon is missing (step failed: telethon; see $LOG)."
echo "FAILED: telethon install failed — see $LOG (last lines):"
tail -5 "$LOG"
exit 2
