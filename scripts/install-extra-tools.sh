#!/bin/bash
# install-extra-tools.sh — Mini-Hermes: every remaining tool the user
# ordered 2026-12-01 23:47 ("install every important tool that is useful
# for us ... so Mini-Hermes can do everything without limitation").
#
# This script installs ONLY what .devcontainer/setup-media-tools.sh does
# NOT already install. It never edits that file and never touches bot
# code. Run it AFTER setup-media-tools.sh, in the codespace terminal:
#   bash scripts/install-extra-tools.sh
# or from scripts/install-all-tools.sh's re-check step.
#
# Rules (same as the setup script):
# - Idempotent: apt-get install -y / pip install / npm install -g are
#   safe to re-run; git clone and model downloads are guarded.
# - NEVER abort on one tool: every section ends with
#   `|| echo "<TOOL>: install failed — ..."`. A failed tool is reported
#   by name; the bot refuses plainly for it instead of faking it.
# - NO keys, tokens, logins or accounts are wired here. Tools that need
#   one are installed only; the key/account comes from the user through
#   the bot's own transient-secrets / dashboard flow (see docs/extra-tools.md).
# - NO tool is started as a service here (no FreeLLMAPI server, no
#   ollama serve left running). Starting/wiring belongs to the bot code.
# - Disk: see docs/extra-tools.md for the budget. Expected new total
#   ~1.8 GB (+ ~1.9 GB if the Ollama model pull succeeds) on top of the
#   ~3.4 GB v2 install — ~5.2-7.1 GB of 32 GB. RAM: faster-whisper small
#   (int8, ~1.5 GB) and Ollama 3B (~2-3 GB) each fit in 8 GB — run only
#   one heavy local-AI job at a time.
# - Known flakiness: the codespace egress proxy breaks pypi.org for
#   some packages (proven for python-pptx / Telethon — hence vendor/).
#   pip steps below tolerate failure; if one fails at deploy, the push
#   worker can vendor the wheel like python-pptx/Telethon.
set -u

SUDO=""
if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
  SUDO="sudo"
fi

echo "=== disk before ==="
df -h / | tail -1

echo "=== apt update (once) ==="
$SUDO apt-get update -qq || echo "APT-UPDATE: failed (continuing with cached lists)"

echo "=== (6) dev + file tools: curl wget git zip unzip p7zip sqlite3 aria2 rsync ripgrep tree htop ncdu restic ==="
# git/curl/wget/zip/unzip are usually pre-installed in the codespace
# image; installing them here is idempotent safety, not duplication.
$SUDO apt-get install -y curl wget git zip unzip p7zip-full sqlite3 \
  aria2 rsync ripgrep tree htop ncdu restic \
  || echo "DEV-FILE-APT: some package failed — see apt output above"

echo "=== (2)+(5) media + docs apt: tesseract (fas/eng) pandoc ghostscript qpdf mkvtoolnix ==="
$SUDO apt-get install -y tesseract-ocr tesseract-ocr-fas tesseract-ocr-eng \
  pandoc ghostscript qpdf mkvtoolnix \
  || echo "MEDIA-DOCS-APT: some package failed — see apt output above"

echo "=== (1) downloaders, pip: gallery-dl spotdl instaloader streamlink snscrape ==="
# yt-dlp is already in setup-media-tools.sh. spotdl needs ffmpeg (have it).
python3 -m pip install --break-system-packages -q gallery-dl spotdl instaloader streamlink snscrape \
  || echo "DOWNLOADERS-PIP: pip install failed — downloaders refuse plainly without these"

echo "=== (2) media processing, pip: faster-whisper piper-tts pysubs2 mutagen ocrmypdf ==="
# faster-whisper pulls ctranslate2 (~200 MB total). Models download on
# FIRST USE from Hugging Face (tiny 75 MB / base 145 MB / small 466 MB)
# — the tiny-model pre-download below is best-effort only.
PIP_DEFAULT_TIMEOUT=180 PIP_RETRIES=5 python3 -m pip install --break-system-packages -q \
  faster-whisper piper-tts pysubs2 mutagen ocrmypdf \
  || echo "MEDIA-PIP: pip install failed — transcription/TTS/subtitle tools refuse plainly without these"

echo "=== (2) faster-whisper tiny model pre-download (best-effort, ~75 MB) ==="
python3 -c "from faster_whisper import WhisperModel; WhisperModel('tiny', device='cpu', compute_type='int8'); print('whisper-tiny: ok')" 2>&1 | tail -1 \
  || echo "WHISPER-TINY: model pre-download failed — first transcription will download it then (needs HF Hub reachability)"

echo "=== (2) Piper TTS voice en_US-lessac-medium (best-effort, ~60 MB) ==="
# Piper has no verified Persian (fa_IR) voice — English voice only here.
# espeak-ng (already installed) remains the rough Persian TTS fallback.
mkdir -p "$HOME/.local/share/piper"
python3 -m piper.download_voices en_US-lessac-medium --data-dir "$HOME/.local/share/piper" 2>&1 | tail -1 \
  || echo "PIPER-VOICE: voice download failed — piper-tts still installed, voices download on first use"

echo "=== (3) scraping libs, pip: beautifulsoup4 requests lxml feedparser youtube-transcript-api ==="
python3 -m pip install --break-system-packages -q beautifulsoup4 requests lxml feedparser youtube-transcript-api \
  || echo "SCRAPE-PIP: pip install failed — scraper helpers refuse plainly without these"

echo "=== (8) social libs, pip: instagrapi praw ==="
# instagrapi needs an Instagram login (user, via transient-secrets).
# praw needs free Reddit app credentials (user creates at reddit.com/prefs/apps).
python3 -m pip install --break-system-packages -q instagrapi praw \
  || echo "SOCIAL-PIP: pip install failed — instagrapi/praw refuse plainly without these"

echo "=== (5)+(6) docs + dev, pip: uv aider-chat ==="
# uv: fast pip replacement (the original Hermes used it).
# aider-chat: AI pair programmer; runs on the user's own GEMINI_API_KEY
# supplied at runtime via the bot's transient-secrets flow — NEVER here.
python3 -m pip install --break-system-packages -q uv aider-chat \
  || echo "DEV-PIP: pip install failed — uv/aider refuse plainly without these"

echo "=== (9) rclone (Google Drive backup leg) ==="
# Official installer; skips re-download if already current.
# Config (OAuth to the Little Spring Google account) is NOT done here:
# the user opens the auth link on his phone and pastes the code.
if ! command -v rclone >/dev/null 2>&1; then
  curl -fsSL https://rclone.org/install.sh | $SUDO bash \
    || echo "RCLONE: install failed — Drive backup refuses plainly without it"
else
  echo "RCLONE: already installed ($(rclone version | head -1))"
fi

echo "=== (7) Ollama (offline local-LLM fallback lane) ==="
# Binary only (~150 MB). Model pull below is best-effort and bounded.
# No key needed. qwen2.5:3b (~1.9 GB, ~2-3 GB RAM) is the largest model
# that sensibly fits a 2-core / 8 GB box; anything 8B+ does NOT fit (see docs).
if ! command -v ollama >/dev/null 2>&1; then
  curl -fsSL https://ollama.com/install.sh | sh \
    || echo "OLLAMA: install failed — offline fallback lane unavailable"
fi
if command -v ollama >/dev/null 2>&1; then
  timeout 1200 ollama pull qwen2.5:3b 2>&1 | tail -2 \
    || echo "OLLAMA-MODEL: qwen2.5:3b pull failed or timed out — 'ollama pull qwen2.5:3b' can be retried later; ollama itself is installed"
fi

echo "=== (7) FreeLLMAPI router (code only — NOT started, NOT wired) ==="
# The original Hermes' router (tashfeenahmed/freellmapi, MIT). Docker is
# the official one-liner but Docker is NOT available in a codespace, so
# this clones the repo and installs deps with npm instead. The server is
# NOT started here and NO provider key is added: keys go in via the
# dashboard (localhost:5173) by the user, and bot wiring belongs to the
# router worker (see ROUTER.md). Original box caveat: its frontend build
# was MISSING (ENOENT client/dist/index.html) — hence the build attempt.
TOOLS_DIR="$HOME/.mini-hermes-tools"
if [ ! -d "$TOOLS_DIR/freellmapi" ]; then
  git clone --depth 1 https://github.com/tashfeenahmed/freellmapi.git "$TOOLS_DIR/freellmapi" \
    || echo "FREELLMAPI: git clone failed — router code unavailable"
fi
if [ -d "$TOOLS_DIR/freellmapi" ]; then
  cd "$TOOLS_DIR/freellmapi" || echo "FREELLMAPI: cd failed"
  npm ci --no-audit --no-fund 2>/dev/null || npm install --no-audit --no-fund \
    || echo "FREELLMAPI: npm install failed — router code present but deps incomplete"
  npm run build 2>/dev/null \
    || echo "FREELLMAPI: frontend build failed (same failure the original box had) — API may still run; dashboard may not serve"
  cd - >/dev/null 2>&1 || true
fi

echo "=== (6)+(8) npm CLIs: supabase ==="
# supabase login (access token from the Supabase dashboard) is NOT done
# here — the user supplies it through the bot when a Supabase task runs.
# NOTE: @google/gemini-cli is deliberately NOT installed: since 2026-06-18
# free personal / Google AI Pro access moved to Antigravity CLI and
# gemini-cli is enterprise Code Assist only. aider-chat (above) covers
# the terminal-AI use with the user's own Gemini key.
npm install -g --no-audit --no-fund supabase \
  || echo "SUPABASE-CLI: npm install failed — supabase skill uses API only"

echo "=== verify: presence of every new tool ==="
echo "=== (10) per-format sweep 2026-12-02 ==="
# User catch-all 2026-12-02 00:02: whatever free tool exists for any
# format, the bot must know it, install it, have access to it. Swept
# per format — see docs/extra-tools.md section 10. Whole sweep adds
# ~0.5 GB: base ~3.4 GB + ~1.3 GB (sections 1-9) + ~0.5 GB = ~5.2 GB
# (+ ~1.9 GB if the Ollama model pull succeeds) of 32 GB. Guard holds.
# Piper fa_IR voice VERIFIED 2026-12-02: rhasspy/piper-voices ships
# fa_IR-amir/ganji/ganji_adabi/gyro/reza_ibrahim/magnoliasis (medium,
# ~63 MB each); amir is CC0, best-documented. Caveat: ezafe is never
# voiced; still far better than espeak-ng fa, which stays fallback.
# NOTE 2026-12-02 (bug-sweep): gpac (MP4Box) is NOT in this line anymore.
# Debian 13 trixie has no gpac package ("no installation candidate"),
# and GPAC's own Ubuntu 24.04 .deb cannot install on trixie either: it
# needs libavcodec60/libavformat60/libavutil58 (FFmpeg 6) while trixie
# ships FFmpeg 7.1 (libavcodec61/59-series). The only remaining route
# is building GPAC from source (~20 min, dev libs) for a tool NO code
# uses — every MP4 operation the bot performs (trim/crop/convert/
# compress) is already wired through ffmpeg in transform.js. So MP4Box
# stays unwired and the verify loop below reports ffmpeg as the MP4
# path instead of flagging MP4Box MISSING on every run.
$SUDO apt-get install -y tesseract-ocr-ara potrace pngquant jpegoptim webp \
  librsvg2-bin dcraw qrencode zbar-tools djvulibre-bin zstd lz4 \
  xorriso graphviz nmap shellcheck yq \
  || echo "FORMAT-APT: some package failed — see apt output above"
# assimp-utils / megatools: own guarded lines (names verified
# against upstream docs; a bad name must not kill the main apt line).
$SUDO apt-get install -y assimp-utils \
  || echo "ASSIMP: install failed - FBX/40-format 3D import refuses plainly without it (trimesh below still covers STL/OBJ/PLY/GLTF)"
$SUDO apt-get install -y megatools \
  || echo "MEGATOOLS: install failed"

echo "=== (10) per-format sweep, pip: pdf/ebook/font/data docs ==="
# ebooklib: EPUB read/write (light ebook route; Calibre ~300 MB Qt
# still does NOT fit — see docs). fonttools[woff]: TTF/OTF/WOFF
# inspect/convert/subset, woff2 via brotli. pandas: CSV/XLSX analysis
# (numpy already present via opencv). xlrd: legacy .xls (openpyxl
# cannot read it). odfpy: .odt/.ods direct. mammoth: docx -> HTML.
python3 -m pip install --break-system-packages -q pymupdf pdf2docx camelot-py \
  ebooklib "fonttools[woff]" pandas xlrd odfpy mammoth \
  || echo "FORMAT-PIP-DOCS: pip install failed — PDF/ebook/font/data tools refuse plainly without these"

echo "=== (10) per-format sweep, pip: audio/midi/scene/3d/subs ==="
# pydub: audio slice/concat over ffmpeg. ffmpeg-normalize: EBU R128
# loudness normalize. mido: MIDI info/edit. scenedetect: scene
# detection for thumbnails (opencv already installed).
# trimesh: 3D STL/OBJ/PLY/GLTF/3MF info/convert — the light 3D route
# (Blender ~300 MB CPU-impractical still does NOT fit — see docs).
# ffsubsync: subtitle auto-sync to video audio (VAD+FFT; pulls numpy/
# scipy/webrtcvad — webrtcvad needs a C compiler, best-effort).
# subliminal: subtitle search/download, fa/en (providers vary; some
# need accounts — the handler reports that plainly per provider).
python3 -m pip install --break-system-packages -q pydub ffmpeg-normalize mido \
  "scenedetect[opencv]" trimesh ffsubsync subliminal \
  || echo "FORMAT-PIP-MEDIA: pip install failed — audio/MIDI/scene/3D/subtitle tools refuse plainly without these"

echo "=== pydub on Python 3.13+: audioop shim (offline, from this repo) ==="
# Python 3.13 removed the stdlib `audioop` module. pydub 0.25.1 falls
# back to the *standalone* `pyaudioop` package — which does NOT exist on
# PyPI ("No matching distribution found", verified 2026-12-02) and PyPI
# is unreachable from the codespace anyway — so `import pydub` fails on
# 3.13 even though pydub itself installs. pydub vendors its own pure-
# Python pyaudioop.py, but it is a Python 2 port (buffer(), true
# division) and broken on Python 3. This repo ships a fixed Python 3
# port at scripts/pyaudioop.py: copy it into site-packages when the
# import fails, so `import pydub` works offline. Verified 2026-12-02 on
# Python 3.12 with stdlib audioop blocked (simulates 3.13): slice/
# concat/fade/overlay/mono/stereo/resample/wav-roundtrip/rms/dBFS/max
# all pass. If the copy fails, scripted audio edits fall back to
# ffmpeg (skills/game-audio-tools.md) and the verify loop below says so.
if python3 -c "import pydub" >/dev/null 2>&1; then
  echo "PYDUB: import pydub ok"
else
  PYLIB=$(python3 -c "import sysconfig; print(sysconfig.get_paths()['purelib'])" 2>/dev/null)
  USERLIB=$(python3 -c "import site; print(site.getusersitepackages())" 2>/dev/null)
  SHIM="$(cd "$(dirname "$0")" && pwd)/pyaudioop.py"
  SHIM_OK=""
  if [ -f "$SHIM" ]; then
    for dest in "$PYLIB" "$USERLIB"; do
      if [ -n "$dest" ] && cp "$SHIM" "$dest/pyaudioop.py" 2>/dev/null \
        && python3 -c "import pydub" >/dev/null 2>&1; then
        SHIM_OK="$dest"; break
      fi
    done
  fi
  if [ -n "$SHIM_OK" ]; then
    echo "PYDUB: shim installed to $SHIM_OK, import pydub ok"
  else
    echo "PYDUB: shim install failed — scripted audio edits use ffmpeg instead"
  fi
fi

echo "=== (10) per-format sweep, pip: code/image/data/misc/apk ==="
# ruff: Python lint+format (binary wheel). rembg: background removal
# (onnxruntime + deps ~50 MB; the u2net model ~170 MB downloads on
# FIRST USE from GitHub releases — NOT pre-downloaded here, so the
# install stays small; the handler refuses plainly until the model
# lands). weasyprint: HTML/CSS -> PDF. duckdb: SQL over CSV/Parquet
# (no pyarrow needed). gdown: public Google Drive downloads, no
# config. sherlock-project: public username search across sites
# (public profiles only). androguard: APK parse (package, version,
# permissions, manifest) — the light APK route; Android SDK / aapt
# (multi-GB) does NOT fit, apktool needs Java (not installed).
python3 -m pip install --break-system-packages -q ruff rembg weasyprint duckdb \
  gdown sherlock-project androguard \
  || echo "FORMAT-PIP-MISC: pip install failed — lint/bg-remove/html-pdf/sql/download/APK tools refuse plainly without these"

echo "=== (10) Piper Persian voice fa_IR-amir-medium (best-effort, ~63 MB) ==="
# VERIFIED 2026-12-02 against rhasspy/piper-voices + Piper docs:
# `python3 -m piper.download_voices fa_IR-amir-medium` is the
# documented command. Closes the old "no verified fa_IR voice" caveat.
python3 -m piper.download_voices fa_IR-amir-medium --data-dir "$HOME/.local/share/piper" 2>&1 | tail -1 \
  || echo "PIPER-FA: fa_IR-amir-medium download failed — piper-tts still installed, English voice only until the Persian voice lands"

echo "=== (10) per-format sweep, npm: prettier svgo gltf-transform ==="
# prettier: JS/JSON/Markdown formatter (code skills). svgo: SVG
# optimizer. @gltf-transform/cli: glTF inspect/optimize/convert
# (verified 2026-12-02 against the glTF-Transform README: `gltf-transform
# optimize/inspect/import/export/draco/meshopt/webp`).
npm install -g --no-audit --no-fund prettier svgo @gltf-transform/cli \
  || echo "FORMAT-NPM: npm install failed — prettier/svgo/gltf-transform refuse plainly without these"

echo "=== (10) torrent inspect: transmission-cli (best-effort, ~10 MB) ==="
# transmission-show reads .torrent metadata (name, files, trackers)
# without downloading anything. No torrent client is started.
$SUDO apt-get install -y transmission-cli \
  || echo "TRANSMISSION: install failed — .torrent inspection refuses plainly without it"
for t in gallery-dl spotdl instaloader streamlink snscrape aria2 tesseract pandoc qpdf mkvmerge mkvextract sqlite3 rg ncdu restic rclone ollama uv aider supabase qrencode zbarimg potrace pngquant jpegoptim cwebp rsvg-convert dcraw djvutxt zstd lz4 xorriso megadl dot nmap shellcheck yq assimp transmission-show prettier svgo gltf-transform ruff ffsubsync sherlock; do
  if command -v "$t" >/dev/null 2>&1; then echo "  ok - $t"; else echo "  MISSING - $t"; fi
done
# MP4Box (gpac) is intentionally NOT in the list above: it has no
# install route on Debian 13 trixie (see the FORMAT-APT note) and no
# code uses it — ffmpeg is the wired MP4 path (transform.js).
if command -v ffmpeg >/dev/null 2>&1; then echo "  ok - MP4 via ffmpeg (MP4Box/gpac unavailable on Debian 13, not needed)"; else echo "  MISSING - ffmpeg"; fi
for m in faster_whisper piper pysubs2 bs4 feedparser youtube_transcript_api instagrapi praw mutagen ocrmypdf fitz pdf2docx camelot ebooklib fontTools pandas xlrd odf mammoth pydub ffmpeg_normalize mido scenedetect trimesh subliminal rembg weasyprint duckdb gdown androguard; do
  if python3 -c "import $m" >/dev/null 2>&1; then echo "  ok - py:$m"; else echo "  MISSING - py:$m"; fi
done
[ -d "$HOME/.mini-hermes-tools/freellmapi" ] && echo "  ok - freellmapi (code)" || echo "  MISSING - freellmapi (code)"
ollama list 2>/dev/null | grep -q qwen2.5:3b && echo "  ok - ollama model qwen2.5:3b" || echo "  NOTE - ollama model qwen2.5:3b not pulled (best-effort)"
tesseract --list-langs 2>/dev/null | grep -q fas && echo "  ok - tesseract fas (Persian)" || echo "  MISSING - tesseract fas"
ls "$HOME/.local/share/piper" 2>/dev/null | grep -qi lessac && echo "  ok - piper voice en_US-lessac-medium" || echo "  NOTE - piper voice not downloaded (best-effort)"
ls "$HOME/.local/share/piper" 2>/dev/null | grep -qi amir && echo "  ok - piper voice fa_IR-amir-medium" || echo "  NOTE - piper fa voice not downloaded (best-effort)"

echo "=== cleanup (apt cache only — keeps disk honest) ==="
$SUDO apt-get clean 2>/dev/null || true
echo "=== disk after ==="
df -h / | tail -1
echo "=== DONE: extra tools install attempted (see MISSING/NOTE lines above for anything that failed) ==="
