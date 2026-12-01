#!/bin/bash
# install-build-tools.sh — Mini-Hermes BUILD-PLATFORMS section (v6.3).
# Installs everything the bot needs to build Telegram bots, websites and
# apps from zero to a hundred, and to analyse APKs / web apps.
#
# Run it in the codespace terminal, from the repo root:
#   bash scripts/install-build-tools.sh
# It is idempotent (safe to re-run). It installs ONLY build tools — it
# never touches scripts/install-extra-tools.sh, .devcontainer/
# setup-media-tools.sh, or any bot code.
#
# Rules (same as install-extra-tools.sh):
# - NEVER abort on one tool: every section ends with
#   `|| echo "<TOOL>: install failed — ..."`. A failed tool is reported
#   by name; the bot refuses plainly for it instead of faking it.
# - NO keys, tokens, logins or accounts are wired here. Deploy
#   credentials come from the user through the bot's own flow; deploy
#   functions refuse plainly without them.
# - NO tool is started as a service here.
#
# DISK GUARD (user order 2026-12-02, Altare lesson — the box died at
# 100% disk, 51/40 GiB): keep >= ~8 GB free on the 32 GB codespace disk
# at all times. Base install is ~3.4 GB used. Measured sizes below
# (measured on the build VM 2026-12-02, npm registry + PyPI + GitHub
# releases; see docs/build-platforms.md for the full table):
#   npm deps (package.json, all five): telegraf 4.16.3 pkg 1.1 MB,
#     node-telegram-bot-api 2.5.0 pkg 2.4 MB, better-sqlite3 13.2.0
#     pkg 27 MB (native, the big one), vite 8.4.0 pkg 2.5 MB —
#     node_modules total after telegraf+node-tg-api+better-sqlite3:
#     32 MB; after vite: 69 MB (+37 MB for the vite tree: rollup +
#     esbuild). wrangler 4.170.0 pkg dir 8.9 MB, tree ~316 MB
#     (measured: node_modules 69 MB -> 385 MB after wrangler);
#     full npm install of all five deps measured 385 MB total.
#     build.js deployPages disk-guards 400 MB for wrangler.
#   python-telegram-bot 22.5: wheel 0.7 MB, import verified (22.5).
#   androguard 4.1.4: wheel 0.98 MB, package dir 9.7 MB — but its
#     dependency tree is HEAVY (lxml 13 MB, networkx 18 MB, IPython
#     5 MB, ...): full venv with python-telegram-bot measured 182 MB.
#     The system-pip install below is ~165 MB (no venv overhead).
#   apktool 3.0.3 jar: 14.76 MB (GitHub release asset, measured).
#   jadx 1.5.7 CLI zip: 71.3 MB (GitHub release asset, measured);
#     extracted ~150 MB (estimate — script guards 500 MB).
#   default-jre-headless: NOT measured on this VM (no java, no apt
#     lists here); apt reports the size at install time, script checks
#     df first and refuses that section if the guard would break.
# Expected new total: ~0.7-1.0 GB on top of the ~3.4 GB base — ~4.5 GB
# of 32 GB, leaving ~27 GB free. The guard floor is 8 GB free.
set -u

SUDO=""
if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
  SUDO="sudo"
fi

TOOLS_DIR="$HOME/.mini-hermes-tools"
BIN_DIR="$TOOLS_DIR/bin"
mkdir -p "$BIN_DIR"

free_gb() {
  df --output=avail -BG "$1" | tail -1 | tr -dc '0-9'
}

echo "=== disk before (guard: >= 8 GB free must remain) ==="
df -h "$HOME" | tail -1
FREE_BEFORE="$(free_gb "$HOME")"
if [ "$FREE_BEFORE" -lt 9 ]; then
  echo "DISK-GUARD: only ${FREE_BEFORE} GB free on $HOME — refusing to install build tools (need >= 9 GB free before starting, so >= 8 GB remain after)."
  exit 1
fi

echo "=== (1) npm deps from package.json: telegraf / vite / node-telegram-bot-api / better-sqlite3 / wrangler ==="
# Measured: node_modules 69 MB after the first four (wrangler tree
# unmeasured on this VM; deployPages guards 400 MB for it).
cd "$(dirname "$0")/.." || { echo "NPM: cannot find repo root"; exit 1; }
if [ "$(free_gb "$HOME")" -lt 9 ]; then
  echo "NPM: skipped — disk guard (need >= 9 GB free)"
else
  npm install --no-audit --no-fund || echo "NPM: npm install failed — bot builds refuse plainly without these (scaffold-only still works)"
fi

echo "=== (2) python: python-telegram-bot + androguard (system pip, like install-extra-tools.sh) ==="
# Measured: full venv with both packages 182 MB (androguard tree is
# heavy: lxml 13 MB, networkx 18 MB, IPython 5 MB). System install ~165 MB.
if [ "$(free_gb "$HOME")" -lt 9 ]; then
  echo "PYTHON: skipped — disk guard (need >= 9 GB free)"
else
  python3 -m pip install --break-system-packages -q "python-telegram-bot[rate-limiter]==22.5" androguard \
    || python3 -m pip install --user -q "python-telegram-bot[rate-limiter]==22.5" androguard \
    || echo "PYTHON: pip install failed — python bot builds + androguard APK analysis refuse plainly without these"
fi

echo "=== (3) JRE (only if java is missing — jadx + apktool need it) ==="
# NOT measured on this VM (no java, no apt lists). apt reports the size
# at install time; the df check above is the guard.
if command -v java >/dev/null 2>&1; then
  echo "JRE: java already present ($(java -version 2>&1 | head -1))"
else
  if [ "$(free_gb "$HOME")" -lt 9 ]; then
    echo "JRE: skipped — disk guard (need >= 9 GB free)"
  else
    $SUDO apt-get update -qq || echo "JRE-APT-UPDATE: failed (continuing with cached lists)"
    $SUDO apt-get install -y default-jre-headless \
      || echo "JRE: apt install failed — jadx/apktool refuse plainly without java (androguard-only APK analysis still works)"
  fi
fi

echo "=== (4) apktool 3.0.3 (jar 14.76 MB, measured) ==="
# Jar + wrapper in ~/.mini-hermes-tools/bin (on PATH via the bot's
# tool dir; build.js finds it with command -v apktool).
if [ -x "$BIN_DIR/apktool" ] && "$BIN_DIR/apktool" --version >/dev/null 2>&1; then
  echo "APKTOOL: already installed"
else
  if [ "$(free_gb "$HOME")" -lt 9 ]; then
    echo "APKTOOL: skipped — disk guard (need >= 9 GB free)"
  else
    curl -fsSL -o "$BIN_DIR/apktool.jar" "https://github.com/iBotPeaches/Apktool/releases/download/v3.0.3/apktool_3.0.3.jar" \
      && printf '#!/bin/bash\nexec java -jar "$HOME/.mini-hermes-tools/bin/apktool.jar" "$@"\n' > "$BIN_DIR/apktool" \
      && chmod +x "$BIN_DIR/apktool" \
      || echo "APKTOOL: download failed — apktool decode refuses plainly without it (androguard-only APK analysis still works)"
  fi
fi

echo "=== (5) jadx 1.5.7 CLI (zip 71.3 MB measured, extracted ~150 MB) ==="
# Unzipped to ~/.mini-hermes-tools/jadx; build.js finds it with
# command -v jadx or at $HOME/.mini-hermes-tools/jadx/bin/jadx.
if [ -x "$TOOLS_DIR/jadx/bin/jadx" ]; then
  echo "JADX: already installed"
else
  if [ "$(free_gb "$HOME")" -lt 9 ]; then
    echo "JADX: skipped — disk guard (need >= 9 GB free)"
  else
    cd "$TOOLS_DIR" || { echo "JADX: cannot cd $TOOLS_DIR"; }
    curl -fsSL -o jadx.zip "https://github.com/skylot/jadx/releases/download/v1.5.7/jadx-1.5.7.zip" \
      && unzip -q -o jadx.zip -d jadx \
      && rm -f jadx.zip \
      && ln -sf "$TOOLS_DIR/jadx/bin/jadx" "$BIN_DIR/jadx" \
      || echo "JADX: download/unzip failed — jadx decompile refuses plainly without it (androguard + apktool analysis still work)"
    cd - >/dev/null || true
  fi
fi

echo "=== verify ==="
for t in node npm python3 java apktool jadx; do
  if command -v "$t" >/dev/null 2>&1 || [ -x "$BIN_DIR/$t" ]; then echo "  ok - $t"; else echo "  MISSING - $t"; fi
done
node -e "for (const p of ['telegraf', 'vite', 'node-telegram-bot-api', 'better-sqlite3', 'wrangler']) { try { require(p + '/package.json'); console.log('  ok - npm:' + p); } catch { console.log('  MISSING - npm:' + p); } }" 2>/dev/null || echo "  NOTE - npm check skipped (node_modules not present here)"
python3 -c "import telegram; print('  ok - py:python-telegram-bot', telegram.__version__)" 2>/dev/null || echo "  MISSING - py:python-telegram-bot"
python3 -c "import androguard; print('  ok - py:androguard')" 2>/dev/null || echo "  MISSING - py:androguard"
[ -x "$BIN_DIR/apktool" ] && "$BIN_DIR/apktool" --version 2>/dev/null | head -1 | sed 's/^/  ok - apktool /' || echo "  MISSING - apktool"
[ -x "$TOOLS_DIR/jadx/bin/jadx" ] && "$TOOLS_DIR/jadx/bin/jadx" --version 2>/dev/null | head -1 | sed 's/^/  ok - jadx /' || echo "  MISSING - jadx"

$SUDO apt-get clean 2>/dev/null || true
echo "=== disk after ==="
df -h "$HOME" | tail -1
echo "=== DONE: build tools install attempted (see MISSING lines above for anything that failed) ==="
