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
  --index-url https://download.pytorch.org/whl/cpu torch==2.5.1+cpu torchaudio==2.5.1+cpu \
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
echo "=== DONE: v3 tools installed (see lines above for any FAILED section) ==="
