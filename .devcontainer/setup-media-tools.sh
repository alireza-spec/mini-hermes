#!/bin/bash
# Media + v3 tools for Mini-Hermes — full install for the GitHub Codespace.
# Runs ONCE at codespace creation via devcontainer.json postCreateCommand
# — never on every start. For a manually-started codespace, run
# scripts/install-browser.sh for the browser part.
#
# v3 completeness rule (user order): whatever the v3 features need must
# actually be installed — install it, do not leave tools uninstalled.
# Disk: the old ~1 GB tools budget is superseded — see DISK_BUDGET.md
# for the honest new totals (browser ~306 MB, LibreOffice ~450 MB,
# Demucs/CPU-torch ~700 MB, the rest ~1 GB; total ~3 GB of 32 GB).
# Heavy sections (Demucs, ApiTap, pytgcalls) tolerate failure so one
# failed download never blocks the rest; each reports its status.
set -u

# postCreateCommand may run as root or as user node — use sudo when needed.
SUDO=""
if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
  SUDO="sudo"
fi

echo "=== disk before ==="
df -h / | tail -1

echo "=== core tools ==="
$SUDO apt-get update -qq || $SUDO apt-get update -qq
$SUDO apt-get install -y ffmpeg imagemagick gifsicle mediainfo poppler-utils \
  libimage-exiftool-perl sox jq fonts-noto-core fonts-dejavu-core \
  libraqm0 python3-pip espeak-ng whois
python3 -m pip install --break-system-packages -q --upgrade pillow

echo "=== optional (tolerate failure, do not abort) ==="
$SUDO apt-get install -y fonts-vazirmatn python3-opencv || echo "OPTIONAL: vazirmatn/opencv skipped"

echo "=== v3: document tools (python-docx / openpyxl / python-pptx / pypdf / matplotlib) ==="
# v6: python-pptx comes from vendor/ FIRST — the codespace egress
# proxy breaks pypi.org, so plain `pip install python-pptx` fails
# here (same root cause as Telethon; see vendor/README.md). The
# vendored wheel resolves its deps (lxml, Pillow, XlsxWriter,
# typing-extensions) from vendor/ too. Only if the wheel is missing
# (or the offline install fails) do we fall back to apt python3-lxml
# + network pip, loudly.
if ls "$(cd "$(dirname "$0")" && pwd)/../vendor/python_pptx-"*.whl >/dev/null 2>&1; then
  python3 -m pip install --break-system-packages --no-index \
    --find-links "$(cd "$(dirname "$0")" && pwd)/../vendor" python-pptx==1.0.2 \
    && echo "PYTHON-PPTX: installed from vendor/" \
    || echo "PYTHON-PPTX: vendor install failed — trying apt lxml + network pip below"
fi
if ! python3 -c "import pptx" 2>/dev/null; then
  $SUDO apt-get install -y python3-lxml 2>/dev/null || true
  python3 -m pip install --break-system-packages -q python-pptx \
    || echo "PYTHON-PPTX: pip install failed — docs.js refuses plainly without it"
fi
python3 -m pip install --break-system-packages -q python-docx openpyxl pypdf matplotlib \
  || echo "DOC-LIBS: pip install failed — docs.js refuses plainly without them"
# DISK GUARD (v6.3 charts.js): matplotlib is already in the DOC-LIBS
# line above — 0 MB NEW. Measured installed size on this VM 2026-12-01:
# matplotlib 3.6.3 = 23 MB, numpy 1.26.4 = 36 MB (pip wheels ~18 MB
# each; ~60-80 MB installed total). Fits the >= 8 GB free guard.

echo "=== v3: LibreOffice headless (docx/xlsx/pptx/pdf/html/txt conversion) ==="
$SUDO apt-get install -y --no-install-recommends libreoffice-writer libreoffice-calc libreoffice-impress \
  || echo "LIBREOFFICE: install failed — convertDoc refuses plainly without soffice"

echo "=== v3: yt-dlp (video/audio download) ==="
python3 -m pip install --break-system-packages -q yt-dlp \
  || echo "YT-DLP: pip install failed — downloadMedia refuses plainly without it"

echo "=== v3: headless browser (Playwright + Chromium headless-shell only) ==="
# Smallest viable install: headless-shell (~282 MB) + ffmpeg shim (~5 MB)
# + npm package (~19 MB) ≈ 306 MB. The full Chromium build (414 MB) is
# deliberately NOT installed. Installed into ~/.mini-hermes-tools so a
# rebuild of the repo does not wipe it; browse.js resolves it from there.
mkdir -p "$HOME/.mini-hermes-tools"
cd "$HOME/.mini-hermes-tools"
npm init -y >/dev/null 2>&1 || true
npm install --no-audit --no-fund playwright@1.65.1 \
  || echo "PLAYWRIGHT: npm install failed — browser tool refuses plainly without it"
if command -v npx >/dev/null 2>&1; then
  npx --yes playwright@1.65.1 install --only-shell chromium \
    || echo "CHROMIUM-SHELL: download failed — browser tool refuses plainly without it"
  npx --yes playwright@1.65.1 install-deps --only-shell chromium 2>/dev/null \
    || echo "CHROMIUM-DEPS: system deps install skipped (may already be present)"
fi
cd - >/dev/null 2>&1 || true

echo "=== v3: userbot sidecar deps (Telethon; pytgcalls best-effort) ==="
# v6: installed from vendor/ via scripts/install-userbot.sh — the
# codespace egress proxy breaks pypi.org, so plain `pip install
# telethon` fails here (proven 2026-12-01). The script installs the
# vendored wheels offline, is LOUD on failure, and exits 0 only when
# Telethon imports afterwards.
bash "$(cd "$(dirname "$0")" && pwd)/../scripts/install-userbot.sh" \
  || echo "USERBOT: install-userbot.sh failed — userbot sidecar refuses plainly without Telethon (py-tgcalls failure alone never fails the script)"

echo "=== v3: Demucs (AI vocal isolation; CPU torch only) ==="
# v6 assessment: NO vendored route exists for this stack — CPU torch
# alone is ~190 MB and the full demucs stack ~700 MB on disk, so it
# is not vendored into the repo. The CPU-index attempt below is the
# only route; when the proxy breaks it too, isolateVocals() refuses
# plainly (see README + install.js) — never faked.
# NEVER plain `pip install demucs` here: it pulls the full CUDA torch
# (~2.5 GB of nvidia wheels) — useless on a CPU-only 2-core codespace.
# CPU torch first (pinned: the CPU index must have torchaudio for the
# same version), then demucs (it reuses the installed torch).
# Slow on a 2-core CPU and ~700 MB on disk. Installed because the user
# ordered completeness; isolateVocals() refuses plainly if it is absent.
PIP_DEFAULT_TIMEOUT=180 PIP_RETRIES=5 python3 -m pip install --break-system-packages -q \
  --index-url https://download.pytorch.org/whl/cpu torch==2.6.0+cpu torchaudio==2.6.0+cpu \
  && echo "TORCH-CPU: installed" \
  || echo "TORCH-CPU: pip install failed — Demucs cannot run without CPU torch"
python3 -m pip install --break-system-packages -q demucs \
  && echo "DEMUCS: installed" \
  || echo "DEMUCS: pip install failed — vocal isolation refuses plainly without it (see README)"

echo "=== v3: ApiTap CLI (skill 131; large download, Playwright dep) ==="
npm install -g --no-audit --no-fund @apitap/core \
  && echo "APITAP: installed" \
  || echo "APITAP: npm install failed — apitap.js refuses plainly without it"

echo "=== v3: deploy CLIs (wrangler + gh; tokens still needed from the user) ==="
npm install -g --no-audit --no-fund wrangler \
  || echo "WRANGLER: npm install failed"
$SUDO apt-get install -y gh \
  || echo "GH-CLI: apt install failed"

echo "=== v6.3: download tools (spotdl / gallery-dl / instaloader) ==="
# Named in the original skill specs (spotify/tiktok/instagram).
# Install UNVERIFIED on this VM — deploy-time installs, each
# tolerates failure; the downloaders refuse plainly when absent.
# No wheels are vendored (binary push is not allowed without asking).
# DISK GUARD (sizes measured 2026-12-01 from PyPI, wheel only):
#   spotdl 4.6.0 wheel 0.37 MB (+deps incl. yt-dlp already installed:
#     ~10-20 MB installed) | gallery-dl 1.32.21 wheel 0.91 MB (deps
#     minimal) | instaloader 4.16.1 wheel 0.07 MB. Total ~12-22 MB.
# Codespace guard: base ~3.4 GB + prepared set ~4.7-6.6 GB = ~10 GB
# used of 32 GB, ~22 GB free — these installs fit with huge margin.
python3 -m pip install --break-system-packages -q spotdl \
  && echo "SPOTDL: installed" \
  || echo "SPOTDL: pip install failed — downloadSpotify refuses plainly without it"
python3 -m pip install --break-system-packages -q gallery-dl \
  && echo "GALLERY-DL: installed" \
  || echo "GALLERY-DL: pip install failed — downloadGallery refuses plainly without it"
python3 -m pip install --break-system-packages -q instaloader \
  && echo "INSTALOADER: installed" \
  || echo "INSTALOADER: pip install failed — Instagram logged-in downloads refuse plainly without it"

echo "=== v6.3: Shazam fingerprint lib (shazamio, deploy-time, unverified) ==="
# Shazam itself has NO proven route from the codespace; shazamio is
# prepared here only. The WORKING song-recognition route stays AudD
# (music.js, needs AUDD_API_TOKEN) — never presented as Shazam.
# DISK GUARD: shazamio 0.9.0 wheel 0.03 MB (+aiohttp etc. ~5 MB).
python3 -m pip install --break-system-packages -q shazamio \
  && echo "SHAZAMIO: installed" \
  || echo "SHAZAMIO: pip install failed — shazamIdentify still uses AudD and says so"

echo "=== v6.3: WhatsApp client library (Baileys, deploy-time, unverified) ==="
# Login needs the user's own phone number (his, or a virtual number
# HE provides). No number is ever bought or provisioned here.
# DISK GUARD: @whiskeysockets/baileys 7.0.0 unpacked 8.07 MB (+deps
# ws/pino/protobufjs/libsignal/music-metadata: est. 40-60 MB total).
# v6.3 additions total: ~50-80 MB. Nothing in this section breaches
# the guard (keep >= 8 GB free on the 32 GB codespace disk).
mkdir -p "$HOME/.mini-hermes-tools"
cd "$HOME/.mini-hermes-tools"
npm install --no-audit --no-fund @whiskeysockets/baileys \
  && echo "BAILEYS: installed" \
  || echo "BAILEYS: npm install failed — WhatsApp reports 'tools prepared, login needs his number'"
cd - >/dev/null 2>&1 || true

echo "=== v6.3: file-ops archive tool (p7zip-full — 7z/rar extraction) ==="
# file-ops.js extractArchive: zip via python stdlib + tar via system
# tar need NO install; 7z/rar need the 7z binary. rclone is NOT added
# here — the tool-list worker prepares it (Drive file→link route).
# DISK GUARD (size measured 2026-12-02 from Debian bookworm amd64
# Packages metadata): p7zip-full 16.02+really26.01, Installed-Size
# 5561 KB ≈ 5.4 MB. v6.3 file-ops additions total: ~5.4 MB. Guard
# intact (keep >= 8 GB free on the 32 GB codespace disk).
$SUDO apt-get install -y p7zip-full \
  && echo "P7ZIP: installed" \
  || echo "P7ZIP: apt install failed — extractArchive refuses 7z/rar plainly without it (zip/tar still work)"

echo "=== v6.3: crypto tools (ccxt — exchange market data, public only, no keys) ==="
# DISK GUARD (user order 2026-12-01, Altare lesson — the box died at
# 100% disk): this section adds ONE package, ccxt (pure Python, no
# compiled deps). Its installed size is printed by the du line below
# at install time so the log itself records it; expect ~15-40 MB
# for ccxt + its deps (aiohttp/yarl/multidict) — small against the
# ~8 GB free-space floor (base ~3.4 GB used of 32 GB). Deliberately
# NOT installed: ta-lib (C library, compiler + build at install,
# heavy for what a dozen lines of JS arithmetic do — indicators in
# crypto.js are pure JS, 0 MB) and pandas_ta (unneeded — same reason).
# Chart PNGs use matplotlib, already installed by DOC-LIBS above
# (0 MB new). No exchange API key is ever installed or stored here:
# crypto-ccxt.py takes no key arguments and can only read public
# market data; trade execution stays refused (crypto.js trade()).
# PROVEN FAILURE (this VM, 2026-12-01): plain `pip install ccxt`
# FAILS with "Cannot uninstall urllib3 2.0.7, RECORD file not found.
# Hint: The package was installed by debian." — ccxt needs a newer
# urllib3 and pip cannot uninstall the Debian-packaged one. Hence
# --ignore-installed urllib3 below: the newer urllib3 lands in
# /usr/local/lib/.../dist-packages, which precedes the Debian copy
# on sys.path, and pip no longer tries the uninstall. (Same failure
# mode is expected in the Debian-based codespace; if the egress
# proxy also breaks the download, vendor the wheel like vendor/
# does for python-pptx/telethon — see vendor/README.md.)
# If the codespace egress proxy breaks this pip install the way it
# broke python-pptx/telethon, vendor the ccxt wheel like vendor/
# does for those (see vendor/README.md) — never silently skip it.
python3 -m pip install --break-system-packages -q --ignore-installed urllib3 ccxt \
  && echo "CCXT: installed" \
  || echo "CCXT: pip install failed — ccxtMarket() refuses plainly without it (see vendor/README.md for the wheel fallback)"
python3 -c "import ccxt; print('ccxt:', ccxt.__version__)" 2>&1 | tail -1
du -sh /usr/local/lib/python3*/dist-packages/ccxt /usr/lib/python3/dist-packages/ccxt 2>/dev/null | head -2 || echo "CCXT: size not measurable (not installed)"

echo "=== verify versions ==="
ffmpeg -version | head -1
convert --version | head -1
gifsicle --version | head -1
mediainfo --version | head -1
exiftool -ver
sox --version | head -1
jq --version
pdftotext -v 2>&1 | head -1
espeak-ng --version | head -1 || echo "espeak-ng: missing"
yt-dlp --version 2>&1 | head -1 || echo "yt-dlp: missing"
spotdl --version 2>&1 | head -1 || echo "spotdl: missing"
gallery-dl --version 2>&1 | head -1 || echo "gallery-dl: missing"
instaloader --version 2>&1 | head -1 || echo "instaloader: missing"
python3 -c "import shazamio; print('shazamio: ok')" 2>&1 | tail -1
ls "$HOME/.mini-hermes-tools/node_modules/@whiskeysockets/baileys" >/dev/null 2>&1 && echo "baileys: ok" || echo "baileys: missing"
soffice --version 2>&1 | head -1 || echo "soffice: missing"
fc-list | grep -i vazirmatn | head -2 || echo "Vazirmatn font: not found (GIF text falls back to Noto Naskh)"
python3 -c "from PIL import features; print('raqm:', features.check('raqm'))"
python3 -c "from PIL import ImageFont; print('Noto Naskh:', ImageFont.truetype('/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf', 20) is not None)"
python3 -c "import docx, openpyxl, pptx, pypdf; print('doc libs: ok')" 2>&1 | tail -1
python3 -c "import demucs; print('demucs: ok')" 2>&1 | tail -1
python3 -c "import telethon; print('telethon: ok')" 2>&1 | tail -1
python3 -c "import pytgcalls; print('pytgcalls: ok')" 2>&1 | tail -1
ls "$HOME/.mini-hermes-tools/node_modules/playwright" >/dev/null 2>&1 && echo "playwright: ok" || echo "playwright: missing"
ls "$HOME/.cache/ms-playwright" 2>/dev/null | grep -i headless_shell | head -1 || echo "chromium headless-shell: missing"
which apitap wrangler gh 2>&1 | head -3

echo "=== real test 1: clean GIF (palettegen + gifsicle) ==="
mkdir -p /tmp/mt && cd /tmp/mt
ffmpeg -y -v error -f lavfi -i color=c=black:s=640x360:d=2 -vf "drawbox=x=0:y=0:w=640:h=360:color=red:t=4" test.mp4
ffmpeg -y -v error -i test.mp4 -vf "fps=10,scale=320:-1:flags=lanczos,palettegen" pal.png
ffmpeg -y -v error -i test.mp4 -i pal.png -lavfi "fps=10,scale=320:-1:flags=lanczos[x];[x][1:v]paletteuse" test.gif
gifsicle -O3 test.gif -o test-opt.gif
ls -lh test.mp4 test.gif test-opt.gif

echo "=== real test 2: Persian text PNG via Pillow/Raqm ==="
python3 - <<'EOF'
from PIL import Image, ImageDraw, ImageFont
f = ImageFont.truetype('/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf', 48)
im = Image.new('RGBA', (600, 120), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
d.text((590, 10), 'سلام دنیا', font=f, fill=(255, 255, 255, 255), direction='rtl', language='fa')
im.save('/tmp/mt/persian.png')
print('persian.png OK')
EOF
ls -lh /tmp/mt/persian.png

echo "=== real test 3: docx + pdf round-trip (docstool) ==="
cd /tmp/mt
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
python3 "$SCRIPT_DIR/../docstool.py" create docx t.docx --title "Test" --lines "hello" \
  || echo "docstool test skipped (docstool.py not next to .devcontainer)"
ls -lh t.docx 2>/dev/null || true

echo "=== cleanup (test artefacts only) ==="
rm -rf /tmp/mt
echo "=== disk after ==="
df -h / | tail -1
echo "=== disk guard (hard limit: keep >= 8 GB free on the 32 GB codespace) ==="
FREE_GB=$(df --output=avail -BG / | tail -1 | tr -dc '0-9')
echo "free disk: ${FREE_GB} GB"
if [ "${FREE_GB:-0}" -lt 8 ]; then
  echo "DISK-GUARD WARNING: less than 8 GB free — do NOT add more tools; clean caches/logs before installing anything else (a full disk kills the bot, Altare lesson)."
fi
echo "=== DONE: v3 tools installed (see lines above for any FAILED section) ==="
