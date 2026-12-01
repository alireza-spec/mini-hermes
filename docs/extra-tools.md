# Mini-Hermes — extra tools (user order 2026-12-01 23:47)

> "Install every important tool that is useful for us, from GitHub or
> anywhere, so Mini-Hermes can do everything without limitation."
>
> Install script: `scripts/install-extra-tools.sh` (run AFTER
> `.devcontainer/setup-media-tools.sh`). This file is the record of
> what that script prepares, what does not fit, and what still needs
> the user. **No keys, tokens or logins are wired anywhere in this
> work** — tools that need one are installed only.
>
> Box limits used for the fit call: **32 GB disk, 8 GB RAM, 2-core**
> (GitHub Codespace; the v2 install measured **~3.4 GB used**).
> New tools add **~1.8 GB** (+ **~1.9 GB** if the Ollama model pull
> succeeds) → expected total **~5.2–7.1 GB of 32 GB**, ~25 GB free.
> (Per-format sweep 2026-12-02 added ~0.5 GB — section (10) in the
> script, section 6 in this file.)
> RAM rule: faster-whisper small (int8, ~1.5 GB) and Ollama 3B
> (~2–3 GB) each fit alone — never run both heavy jobs at once.
>
> Verification status: install commands for gallery-dl, spotdl,
> instaloader, faster-whisper, rclone, tesseract-ocr-fas, uv,
> piper-tts, FreeLLMAPI (`tashfeenahmed/freellmapi`), Gemini CLI and
> Supabase CLI were verified against their official docs / PyPI /
> GitHub on 2026-12-01. Everything else is a standard apt/PyPI/npm
> package name. **Nothing was actually installed yet** — the box is
> off, no codespace is running; the script runs at deploy time and
> reports per-tool success/failure then. The codespace egress proxy
> is known to break pypi.org for some packages (proven for
> python-pptx / Telethon — hence `vendor/`); every pip step in the
> script tolerates failure and reports it, and a failed pip package
> can be vendored as a wheel by the push worker like python-pptx.

## 1. INSTALLED-PREPARED

### Already in `.devcontainer/setup-media-tools.sh` (do NOT re-add)

| Tool | Size | Covers |
|---|---|---|
| ffmpeg + ffprobe 7.1.5 | ~100 MB | all video/audio work, RTMP streaming |
| ImageMagick 7.1.1, gifsicle, mediainfo, exiftool, sox, jq | ~150 MB | images, GIFs, metadata, audio, JSON |
| poppler-utils (`pdftotext`, `pdftoppm`) | ~20 MB | PDF text/image extraction |
| Pillow 13 + Raqm + Noto Naskh Bold + Vazirmatn + DejaVu | ~50 MB | Persian text rendering (RTL) |
| python3-opencv 4.10.0 | ~150 MB | frame work, thumbnails |
| espeak-ng, whois | ~10 MB | rough TTS, domain checks |
| python-docx / openpyxl / python-pptx 1.0.2 / pypdf / matplotlib | ~120 MB | Office docs + charts |
| LibreOffice headless (writer/calc/impress) | ~450 MB | doc conversion |
| yt-dlp | ~15 MB | YouTube/TikTok/X/SoundCloud/Facebook downloads |
| Playwright 1.65.1 + Chromium headless-shell | ~306 MB | headless browser |
| Demucs + CPU torch 2.5.1 | ~700 MB | vocal isolation |
| ApiTap CLI (@apitap/core) | ~300 MB | API capture / reverse engineering |
| Telethon + py-tgcalls (vendor/) | ~50 MB | userbot sidecar |
| wrangler, gh CLI | ~100 MB | Cloudflare / GitHub deploys |
| **Subtotal already installed** | **~3.4 GB measured (v2)** | |

### New in `scripts/install-extra-tools.sh`

#### (1) Downloaders

| Tool | Install command | ~Size | Why |
|---|---|---|---|
| gallery-dl | `pip install gallery-dl` | ~10 MB | image galleries: Instagram, Pinterest, X, pixiv, danbooru, … |
| spotdl | `pip install spotdl` | ~100 MB | Spotify tracks/playlists → audio via YouTube match + metadata |
| instaloader | `pip install instaloader` | ~3 MB | Instagram profiles, stories, reels, highlights, captions |
| streamlink | `pip install streamlink` | ~15 MB | live-stream capture (Twitch/YouTube live) for the live-stream recording skill |
| snscrape | `pip install snscrape` | ~5 MB | X/Twitter + Reddit public search without any API key (login-wall workaround) |
| aria2 | `apt install aria2` | ~5 MB | fast resumable multi-connection downloads of big film files |

#### (2) Media processing — what's missing vs the original box

| Tool | Install command | ~Size | Why |
|---|---|---|---|
| faster-whisper | `pip install faster-whisper` | ~200 MB pkg; models on first use (tiny 75 MB / base 145 MB / small 466 MB) | **Unlocks subtitle-creation + subtitle-sync**: transcription from audio, which the bot currently honestly refuses (Whisper not installed). CPU int8; small model ~1.5 GB RAM on 2 cores. Script pre-downloads the tiny model best-effort. |
| Piper TTS | `pip install piper-tts` + `python3 -m piper.download_voices en_US-lessac-medium` | ~40 MB + ~60 MB voice | offline neural TTS (the Batch P audio skill ordered it; never installed). English voice only — see caveat below. |
| pysubs2 | `pip install pysubs2` | ~1 MB | subtitle parsing/editing — the original box had it; mini was missing it |
| mkvtoolnix (`mkvmerge`/`mkvextract`) | `apt install mkvtoolnix` | ~35 MB | the proper tool for muxed-subtitle extraction (extract-embedded-subtitles skill) |
| tesseract-ocr + `tesseract-ocr-fas` + `-eng` | `apt install tesseract-ocr tesseract-ocr-fas tesseract-ocr-eng` | ~20 MB | Persian + English OCR for screenshots / scanned docs (ordered on the original box, never landed) |
| mutagen | `pip install mutagen` | ~5 MB | audio metadata tagging (spotdl dep; also standalone) |
| ocrmypdf | `pip install ocrmypdf` | ~10 MB | OCR layer for scanned PDFs (needs tesseract + ghostscript above) |

#### (3) Scraping / monitoring

| Tool | Install command | ~Size | Why |
|---|---|---|---|
| beautifulsoup4 + requests + lxml | `pip install beautifulsoup4 requests lxml` | ~15 MB | web-extraction-scraper + page-watcher parsing |
| feedparser | `pip install feedparser` | ~1 MB | RSS monitoring for news / page-watcher / new-episode tracking |
| youtube-transcript-api | `pip install youtube-transcript-api` | ~1 MB | YouTube transcript summaries without downloading the video |
| curl / wget | `apt install curl wget` (safety; usually pre-installed) | ~10 MB | fetch, health checks, link checks |

#### (4) Headless browser

Nothing new — **already installed**: Playwright 1.65.1 + Chromium
headless-shell (~306 MB) in `setup-media-tools.sh`. Full Chromium
(414 MB) is deliberately NOT installed; see Does-Not-Fit.

#### (5) Office / docs — missing pieces

| Tool | Install command | ~Size | Why |
|---|---|---|---|
| pandoc | `apt install pandoc` | ~40 MB | md ↔ docx/html/pdf conversion for file-summarization + docs skills |
| ghostscript | `apt install ghostscript` | ~20 MB | PDF compress/merge/convert (ocrmypdf dep) |
| qpdf | `apt install qpdf` | ~5 MB | PDF repair / decrypt / split |

LibreOffice, poppler-utils, python-docx/openpyxl/python-pptx/pypdf
are already installed (see table above).

#### (6) Dev tools

| Tool | Install command | ~Size | Why |
|---|---|---|---|
| uv | `pip install uv` | ~25 MB | fast pip replacement; the original Hermes used it (`uv sync`, `uv tool install`) |
| git | `apt install git` (safety; usually pre-installed) | ~10 MB | clone/commit/push for the github skill |
| sqlite3 CLI | `apt install sqlite3` | ~2 MB | the original box lacked it (python module only); direct DB reads |
| zip / unzip / p7zip-full | `apt install zip unzip p7zip-full` | ~5 MB | archives (ordered on the original box, outcome was unverified) |
| rsync | `apt install rsync` | ~2 MB | sync / backup transfers |
| ripgrep (`rg`) | `apt install ripgrep` | ~5 MB | fast code search for build-apps / dev skills |
| tree / htop / ncdu | `apt install tree htop ncdu` | ~3 MB | file trees, live process view, disk-use browser (the box died of disk — ncdu matters) |
| restic | `apt install restic` | ~30 MB | encrypted dedup backups for server-rebuild-backup (pairs with rclone) |
| supabase CLI | `npm install -g supabase` | ~80 MB | migrations, edge-function deploy, Postgres backups for the supabase skill |
| aider-chat | `pip install aider-chat` | ~60 MB | AI pair programmer for build-apps-bots-scripts; runs on the user's own Gemini key at runtime (see Needs-Account) |

#### (7) AI CLIs — free / no-key only, or a key the user already has

| Tool | Install command | ~Size | Why |
|---|---|---|---|
| Ollama | `curl -fsSL https://ollama.com/install.sh \| sh` + `ollama pull qwen2.5:3b` (best-effort, 15-min cap) | ~150 MB binary + ~1.9 GB model | **offline fallback brain**: when Gemini 429/503s (proven overloaded 2026-12-01) the bot has somewhere to go without any key. qwen2.5:3b is the largest model that fits 8 GB RAM; see Does-Not-Fit for 8B+. |
| FreeLLMAPI router (code only) | `git clone --depth 1 https://github.com/tashfeenahmed/freellmapi.git` + `npm ci` + `npm run build` (all best-effort) | ~300 MB est. | the original Hermes' multi-lane router (87 free providers behind one `/v1`). **NOT started, NOT wired, NO keys added** — starting/wiring is the router worker's job (`ROUTER.md`); keys go in via the dashboard by the user. Note: the original box's frontend build was MISSING (`ENOENT client/dist/index.html`) — the script attempts the build. |
| aider-chat | (see dev tools above) | ~60 MB | uses the user's existing Gemini API key at runtime, never stored here |

**Deliberately NOT installed — Gemini CLI:** `@google/gemini-cli`
was considered and rejected. Verified 2026-12-01: since 2026-06-18
free individual access and Google AI Pro/Ultra moved to Antigravity
CLI, and `@google/gemini-cli` is now enterprise Gemini Code Assist
only. Installing it would give the user a tool he cannot log into
for free. Antigravity CLI's install was NOT verified — do not install
blind; a follow-up may verify it. aider-chat covers the terminal-AI
use with a key he already has.

#### (8) Social CLIs

| Tool | Install command | ~Size | Why |
|---|---|---|---|
| instaloader | (see downloaders) | ~3 MB | Instagram downloads |
| gallery-dl | (see downloaders) | ~10 MB | Instagram / Pinterest / X galleries |
| snscrape | (see downloaders) | ~5 MB | X / Reddit public search, no key |
| instagrapi | `pip install instagrapi` | ~15 MB | Instagram private API: posting, DMs, stories (needs login — see Needs-Account) |
| praw | `pip install praw` | ~5 MB | Reddit API (needs free app credentials — see Needs-Account) |
| youtube-transcript-api | (see scraping) | ~1 MB | YouTube transcripts |

yt-dlp (already installed) covers TikTok / X / SoundCloud /
Facebook / YouTube downloads. Telethon (already installed) covers
Telegram userbot work.

#### (9) File tools

| Tool | Install command | ~Size | Why |
|---|---|---|---|
| rclone | `curl -fsSL https://rclone.org/install.sh \| sudo bash` | ~50 MB | **Google Drive backup leg** (the 2026-11-24 backup plan: periodic sync of the bot's state). OAuth NOT done here — see Needs-Account. |
| p7zip-full / zip / unzip | (see dev tools) | ~5 MB | 7z/zip archives |
| rsync / restic | (see dev tools) | ~32 MB | sync + encrypted backups |
| ncdu | (see dev tools) | ~1 MB | find what is eating disk before it kills the box again |

## 2. DOES-NOT-FIT

Fits = disk AND RAM AND 2-core CPU AND the box's purpose. Each entry
names the size, the blocking limit, and the lighter alternative that
is already in place.

| Tool | Size | Why it does not fit | Lighter alternative (in place) |
|---|---|---|---|
| Stable Diffusion / ComfyUI + models | 5–15 GB disk, needs GPU | no GPU; a 2-core CPU renders one image in many minutes; model downloads alone would eat a third of the disk | Pollinations free image API (already wired in `media.js`) |
| Local LLM 8B+ (e.g. llama3.1:8B) | ~4.9 GB disk, ~6 GB+ RAM | 8 GB RAM box: model + bot + OS leaves no headroom; inference ~1 tok/s on 2 cores | Ollama qwen2.5:3b (~1.9 GB, ~2–3 GB RAM) — prepared above; Gemini API for anything serious |
| Whisper large-v3 model | ~3 GB disk, 3–5 GB RAM, slowest tier | RAM + speed on 2 cores; transcription would take longer than the audio | faster-whisper tiny/base/small models (75–466 MB) — prepared above |
| Full CUDA torch stack | ~2.5 GB of NVIDIA wheels | no GPU; pure dead weight (proven trap in setup script) | CPU torch 2.5.1 + Demucs — already installed |
| Full Chromium (not headless-shell) | 414 MB vs 282 MB shell | no benefit on a headless bot; the shell is the deliberate choice | Chromium headless-shell — already installed |
| Blender | ~300 MB + libs, CPU renders | render times on 2 cores are impractical; no skill needs 3D rendering | Three.js / HTML renders + Pillow (already the approach for games/posters) |
| Godot + export templates | ~600 MB | export templates + editor weight for a box that builds HTML5 games by code | HTML5 games via code (`games.js` / `gamedev.js`) |
| GIMP | ~300 MB with deps | GUI app; nothing on a headless bot can drive its UI | ImageMagick + Pillow — already installed |
| Calibre | ~300 MB Qt deps | e-book conversion is marginal for his work; heavy for one format | LibreOffice + pandoc — prepared above |
| Docker engine | n/a | not available inside a GitHub Codespace | nothing needs it (FreeLLMAPI installed via npm clone instead) |
| Android SDK / emulator | multi-GB | no APK builds happen on the box; emulator cannot run in a codespace | none — out of scope for the bot |
| OBS Studio | GBs, GUI | GUI streaming app; the bot streams with ffmpeg | ffmpeg RTMP push — already installed + proven |
| open-webui | ~1 GB+ | a whole web UI server for one local model; the bot itself is the interface | Ollama CLI + the Telegram bot |
| Miniconda | ~500 MB | duplicates system Python + pip + uv for no gain | system python3 + pip + uv — prepared above |

## 3. NEEDS-ACCOUNT

Tool installed; the key / login / account is **NOT wired** and must
come from the user through the bot's own flow (transient-secrets for
one-task keys, the tool's own dashboard/OAuth for the rest). Nothing
below is a blocker for installing the tool.

| Tool | What the user must provide | Where / how |
|---|---|---|
| rclone | Google Drive access — Little Spring Google account (the 2026-11-24 backup plan) | `rclone config` on the box: user opens the auth link on his phone and pastes the code into the console. Then a remote (e.g. `gdrive:`) exists for the backup job. |
| FreeLLMAPI router | provider keys (Gemini, Groq, …) + the unified key into the bot | user adds keys in the router dashboard (`localhost:5173`); bot wiring is the router worker's job. The router is NOT started by the install script. |
| Ollama | nothing — no account, no key | model `qwen2.5:3b` pulls best-effort at install; retry with `ollama pull qwen2.5:3b` if it fails. |
| instagrapi | his Instagram username + password | supplied per-task via the bot's transient-secrets flow (memory-only, never stored). Public data needs no login. |
| instaloader | Instagram login | only for private profiles / stories / saved media; public profiles work without it. Same transient-secrets flow. |
| praw | free Reddit app credentials (`client_id` + `client_secret`) | user creates once at reddit.com/prefs/apps (free, no payment); supplied via the bot when a Reddit task runs. |
| supabase CLI | Supabase access token + project ref | `supabase login` (token from the Supabase dashboard) then `supabase link --project-ref <ref>`; supplied via the bot when a Supabase task runs. |
| aider-chat | Gemini API key (he already has Gemini keys) | `GEMINI_API_KEY` in the environment at runtime, supplied via the bot's transient-secrets flow — never written into any script or file by this work. |
| spotdl | nothing for public tracks; optional Spotify `client_id`/`client_secret` | only for some playlist features; free Spotify developer app if ever needed. |
| gallery-dl | logins only for private galleries | per-site, via transient-secrets when a private gallery is requested. |

## 4. Considered and excluded (not filler, not a fit problem)

| Tool | Why not included |
|---|---|
| rembg (background removal) | needs onnxruntime (~100 MB) + u2net model (~170 MB) downloaded on first use from a host the codespace proxy may not reach; Pillow/ImageMagick cover the bot's real thumbnail work. Reconsider if background removal becomes a repeated ask. |
| TikTokApi | needs a session `ms_token`, flaky, frequently broken by TikTok changes; yt-dlp already downloads TikTok videos. |
| tweepy (X API) | X API is paid; snscrape covers public X search for free. |
| n8n | visual automation server (~300 MB+); the bot's own `schedule.js` + skills already do his scheduling. Duplication, not a gap. |
| `llm` (simonw) / shell-gpt / tgpt | the bot itself is the LLM interface; aider covers the terminal-AI case. Extra CLIs add key-management surface for no new capability. |
| streamlink alternatives (streamrip etc.) | streamlink covers live capture; music ripping is spotdl's job. |
| antiword / catdoc | obsolete; LibreOffice + python-docx cover legacy docs. |
| borgbackup | restic covers encrypted dedup backups; one tool, not two. |
| pyrogram | Telethon already covers MTProto userbot work. |
| whisper.cpp | faster-whisper is the Python-friendly CPU path and is prepared above; a second Whisper adds build time (C++ compile on 2 cores) for nothing. |

## 5. Caveats / not verified

- **Nothing installed yet.** The box is off and no codespace is
  running; the script's per-tool results will only exist after the
  deploy run. The `verify` section at the end of the script prints
  `ok` / `MISSING` per tool — that output is the deploy-time proof.
- **Piper Persian voice VERIFIED 2026-12-02.** rhasspy/piper-voices
  ships `fa_IR-amir-medium` (CC0, ~63 MB, best-documented) plus
  ganji, ganji_adabi, gyro, reza_ibrahim, magnoliasis; the script
  downloads it best-effort (`python3 -m piper.download_voices
  fa_IR-amir-medium`) and `formats.speakPersian` uses it, falling
  back to espeak-ng only when the voice is absent. Caveats: ezafe
  is never voiced and stress errors occur — still far better than
  espeak-ng fa.
- **faster-whisper model downloads need Hugging Face reachability**
  from the codespace at first use; the tiny-model pre-download is
  best-effort for exactly this reason.
- **Sizes are approximate** (apt/pip/npm published sizes and the
  v2 measured totals); the deploy run's `df -h` before/after lines
  are the ground truth.
- **FreeLLMAPI npm route not proven end-to-end.** The clone +
  `npm ci` + `npm run build` path is the documented non-Docker route,
  but no live run exists yet (the original box ran it from an older
  install whose frontend build was already broken). The script
  reports build failure plainly; starting the router and pointing
  the bot at it is separate work.
- **Ollama model pull is time-boxed (15 min).** On a slow network
  it may time out; the binary stays installed and the pull can be
  retried with `ollama pull qwen2.5:3b`.

## 6. Per-format sweep (2026-12-02)

User order: "whatever free tool exists for making, editing, and doing
anything with any format, the bot must know it, install it, and have
access to it." Plus universal file I/O (00:07): the bot accepts and
understands file input of EVERY kind and produces file output; plus
the honesty rule (00:08) and the approval gate (00:20) — see below.

Code: `formats.js` (47 format functions) + `formatstool.py` (Python
library ops) + `fileintake.js` (universal identify + parse) +
`gate.js` (approval-gate classification). Wired into `skills.js`
(14 skills, 160/160 wired after `gen-skills-coverage.js`).
Installs: `scripts/install-extra-tools.sh` section (10), ~0.5 GB.

Per-format table — input = can the bot read/understand an incoming
file; output = can it produce/deliver a file of that kind; gap = what
is still missing and why. "Prepared" means the install is in the
script; "verified" means proven locally on 2026-12-02 (see status).

### Documents / ebooks / office

| Format | Tools prepared (size) | Input understood | Output deliverable | Gap |
|---|---|---|---|---|
| PDF | pymupdf (~70 MB wheel), pdf2docx, camelot-py, qpdf + ghostscript (already) | yes — text + tables (pymupdf; scanned pages need OCR, not wired) | yes — PDF from HTML (weasyprint); PDF→docx (pdf2docx) | scanned-PDF OCR path (ocrmypdf) not wired |
| EPUB | ebooklib | yes — text + chapters | no (no EPUB writer prepared) | EPUB write: no light tool chosen |
| MOBI / AZW3 | none | no | no | Calibre only (~300 MB Qt) — does-not-fit |
| CHM | none | no | no | no light free tool found |
| DjVu | djvulibre-bin (`djvutxt`) | yes — text | no | — |
| DOCX | mammoth, pandoc (already), soffice (already) | yes — HTML via mammoth, txt fallback via soffice | yes — create (python-docx, already) | — |
| XLSX | openpyxl (already); parse via zip/sharedStrings (stdlib) | yes — sharedStrings text | yes — create (already) | full cell-level read needs openpyxl in formatstool (not added; stdlib path covers text) |
| XLS (legacy) | xlrd | yes — first 50 rows/sheet | no | — |
| PPTX | parse via zip/slide XML (stdlib) | yes — slide text | no (create via python-pptx already, separate skill) | — |
| DOC / PPT (legacy) | soffice (already installed) | yes — txt via `soffice --headless --convert-to txt` | no | — |
| ODT / ODS / ODP | odfpy | yes — text | no | — |
| TXT / MD / CSV / JSON / code (py/js/c/cpp/go/rs/…/yaml/toml/sh/sql) | stdlib read | yes — head + line count | yes — files the bot builds | — |
| HTML | weasyprint, mammoth out | yes — as text | yes — HTML from docx; PDF from HTML | — |

### Media / subtitles

| Format | Tools prepared (size) | Input understood | Output deliverable | Gap |
|---|---|---|---|---|
| Image (jpg/png/webp/gif/bmp/tiff/svg/heic/avif) | tesseract-ocr (+fas/eng/ara), potrace, pngquant, jpegoptim, webp (`cwebp`), librsvg2-bin, dcraw (RAW), rembg (+onnxruntime ~100 MB, u2net ~170 MB on first use) | yes — OCR text; format/size via ffprobe/ImageMagick | yes — optimize, trace→SVG, SVG→PNG, SVG optimize (svgo), RAW convert, bg removal | rembg u2net model downloads on FIRST USE, not pre-downloaded |
| Audio (mp3/wav/flac/ogg/opus/m4a/aac) | ffmpeg-normalize, pydub, ffmpeg (already), sox (already) | yes — ffprobe info; transcribe via faster-whisper | yes — normalize (EBU R128), cut/convert/speed (already), Piper fa TTS out | librosa (~150 MB) skipped — no skill needs it |
| MIDI | mido | yes — tracks/notes/length | no | — |
| Video (mp4/mkv/webm/mov/avi/…) | ffmpeg (already), scenedetect | yes — ffprobe streams/duration/subs; scene list | yes — trim/crop/convert/compress (already in transform.js via ffmpeg) | MP4Box/gpac: NO install route on Debian 13 trixie (no Debian package; GPAC's Ubuntu 24.04 .deb needs FFmpeg 6 libs, trixie ships FFmpeg 7) — ffmpeg is the wired MP4 path, nothing uses MP4Box (bug-sweep 2026-12-02) |
| Subtitles (srt/vtt/ass) | faster-whisper (already), ffsubsync, subliminal | yes — cues counted, text read | yes — SRT built from text/segments, transcribed from audio, auto-synced (ffsubsync), downloaded (subliminal) | word-level sync needs Whisper (small model only) |

### 3D / font / archive / system

| Format | Tools prepared (size) | Input understood | Output deliverable | Gap |
|---|---|---|---|---|
| 3D (gltf/glb/obj/stl/fbx/dae/ply) | trimesh (755 kB wheel), assimp-utils (`assimp`), @gltf-transform/cli (~npm) | yes — meshes/vertices/faces/bounds (trimesh); FBX read via assimp | yes — convert via trimesh; glTF optimize (webp textures) | FBX write needs proprietary SDK; Blender (~300 MB) does-not-fit |
| Font (ttf/otf/woff/woff2) | fonttools (`fonttools[woff]`, ~7 MB wheel) | yes — family/glyphs/tables | yes — subset by text | — |
| Archive (zip/7z/rar/tar/gz/zst/lz4) | 7z/unzip/tar (system), zstd, lz4 | yes — listing | no (no create branch wired; compress is a recorded gap) | create-archive branch not wired (server-file-management) |
| APK | androguard | yes — package/version/SDKs/permissions/activities | no | APK build needs Android SDK (multi-GB) — out of scope |
| ISO | xorriso | yes — listing | no | — |
| Torrent | transmission-cli (`transmission-show`) | yes — info | no | — |
| SQLite / DB | sqlite3 (stdlib) | yes — tables + row counts (read-only) | no | — |
| CSV / data | duckdb, pandas | yes — SQL query (100 rows cap) | yes — charts (already) | — |
| QR | qrencode, zbar-tools | yes — read | yes — make | — |
| Diagram (dot) | graphviz (`dot`) | n/a | yes — render | — |
| Drive / Mega links | gdown, megadl (guarded apt line; name not re-verified) | n/a (download) | yes — file downloaded + verified on disk | megadl package name NOT re-verified (search failed twice); guarded line fails safe |
| Code lint/format | ruff, prettier, shellcheck, yq | yes — lint results | yes — prettier --write on a COPY (never in place) | Go/Rust toolchains not added (formats, not languages) |

### Does-not-fit additions (this sweep)

| Tool | Size | Why | Lighter alternative |
|---|---|---|---|
| Calibre (MOBI/AZW3) | ~300 MB Qt | heavy for one format | ebooklib read for EPUB; MOBI stays unreadable (honest refusal) |
| librosa | ~150 MB | no skill needs its analysis | pydub + ffprobe |
| open3d / pyvista | heavy | 3D viz on a headless bot | trimesh + assimp + gltf-transform |
| FBX write (proprietary SDK) | n/a | no free writer | trimesh/assimp read; glTF for output |
| dmg2img (.dmg) | small | marginal format for his work | not added; honest refusal |
| GIMP / Inkscape | ~300 MB GUI | headless bot cannot drive UI | ImageMagick + Pillow + potrace/svgo |
| rembg — REVERSED from section 4: background removal became a repeated ask (collage remove-bg), so rembg + onnxruntime are now prepared; the u2net model (~170 MB) still downloads on first use. |

### Verification status (2026-12-02, this VM)

- **Verified locally:** fontTools 4.69.1 — wheel downloaded
  (6,740,113 bytes), installed, smoke-tested: DejaVuSans.ttf
  (6,253 glyphs) subset to "ABCabc0123" → 15,524-byte valid TTF;
  fontInfo end-to-end returns real data (DejaVu Sans, 11 glyphs).
  soffice route — valid docx → txt ("Hello valid docx world").
  fileintake smoke tests: txt (3 lines), srt (2 cues), zip (unzip,
  7 entries), .c (fixed: was unknown), xlsx (sharedStrings "Hello
  World"), ttf, docx via soffice fallback, honest refusals for
  .zzz / docx-without-mammoth / epub-without-ebooklib (all with
  `missing:true` + tool name). skills.js runSkill smoke: 6 wired
  branches run and refuse honestly (faster-whisper / mido / xlrd /
  ffmpeg-normalize / pdf2docx missing; file-summarization parses
  then honestly reports no GEMINI_API_KEY). `node --check` passes
  for formats.js, fileintake.js, gate.js, skills.js; `bash -n`
  passes for the install script; `py_compile` passes for
  formatstool.py; coverage regenerates 160/160 wired.
- **Prepared, deploy-verify pending:** every other sweep tool —
  the script's verify section reports per-tool ok/MISSING at
  deploy time; that output is the proof. Nothing else was
  installed on this VM.
- **PyPI flakiness (honest evidence):** a `pip install` of 11
  wheels ran 280 s and produced NOTHING (ReadTimeoutError on
  pypi.org); a `pip download` of the same 11 ran the full 480 s
  timeout, showed trimesh (755 kB) + pymupdf (69.0 MB) starting,
  but `/tmp/wheels2` ended EMPTY. Only the fonttools wheel is
  verified. The codespace egress proxy is the known cause; the
  install script tolerates pip failure per package and reports it.

### Universal file I/O

`fileintake.js` — `identifyFile` (extension + `file --mime-type` +
size) and `parseFile` (dispatch per family). It never answers a bare
"unsupported": it identifies the file, parses what can be parsed,
and returns honest `{ ok:false, reason, gap }` with the cause when a
family has no light tool (MOBI/AZW3/CHM/DMG/unknown). Delivery: every
output goes through `work.verifyFile` before the bot sends it as a
document — a "built" claim without a delivered file is a failure
(the ring_game.html rule, generalized to all files). `server.js`
`analyseFile` still rejects unhandled formats today — wiring its
fallback to `fileintake.parseFile` is a recorded gap below.

### Honesty rule (user order 2026-12-02 00:08)

Every tool listed as "prepared" has its install verified or is
honestly marked unverified (see status above). Every "done" claim in
the wired handlers needs a real execution AND verification (file on
disk, tool output, live check) before it is said — `work.js`
`verifyFile` + `createReceipt` enforce this; `formats.js` returns
`{ ok:false, missing:true, tool }` when a tool is absent instead of
faking a result, and raw tracebacks are never surfaced (transcribe
maps a missing faster-whisper to a clean message).

### Approval gate (user order 2026-12-02 00:20)

Nothing consequential happens without his explicit approval:
delete / install / sending on his behalf propose first with تایید /
لغو and run only on his tap; approval is consumed once; read-only
checks and conversions of files he sent need no approval. The v2
pending-action design lives in `server.js` (`pendingActions` +
`registerPendingAction`, 5-minute expiry, `createConfirm`); skills
signal it with `{ ok:false, needsConfirm:true }` — today server.js
renders that card only for kind `file-delete`. `gate.js` is the
single source of truth for this sweep: all 52 exports of
formats.js + fileintake.js are classified (read-only / conversion /
consequential); ZERO need approval today; unknown functions fail
closed as consequential. Installs are consequential and run at
deploy time from `scripts/install-extra-tools.sh` — the deploy gate
is: the deployer proposes the install list (tool + size) and runs
the script only after his تایید.

### Wiring gaps (exact module + function — for reconcile)

- `server.js` `makeSubtitlesFromVideo` — still assumes Whisper
  absent → call `formats.transcribe`.
- `server.js` `analyseFile` fallback — still "قالب X را نمی‌توانم
  بخوانم" → call `fileintake.parseFile` before the fallback.
- `transform.js` (owned) — scenedetect→thumbnail branch. (The old
  "mp4box (gpac) branch" gap is closed, not by wiring it but by
  proving it unnecessary: MP4Box has no install route on Debian 13
  trixie and no code uses it — ffmpeg already covers every MP4 op.
  Bug-sweep 2026-12-02.)
- `media.js` (owned) — film-download-prepare / video-download-yt-dlp
  Drive/Mega routing is in skills.js; the media.js download path
  itself is untouched. rembg alternative to the create.js sticker
  path.
- `backup.js` `checkSecurity` — nmap port-scan branch not added.
- `platforms.js` — sherlock username search not wired.
- `dev.js` / `build.js` — prettier/svgo/ruff/shellcheck lint
  branches for github/website skills.
- `audio.js` `speakText` — Piper fa voice not wired in (espeak-ng
  only); `formats.speakPersian` exists and is wired via skills.js
  `audio-news` (Piper first, espeak fallback).
- `server-file-management` — compress/archive-create branch not
  added (conversion, no gate needed).
- `telegram-bot-creation` — QR for the bot link not added (needs the
  bot-link shape from `buildBot`).
- `server.js` skill-result gate — `needsConfirm` renders a card
  only for `file-delete` today; other consequential kinds need
  that branch extended in server.js.

### Files changed (this sweep)

- `scripts/install-extra-tools.sh` — section (10) + verify loops +
  budget + Piper check (251 lines).
- `formatstool.py` — NEW, 402 lines (pdf/epub/font/3d/xls/odf/
  docx/midi/djvu/torrent/apk/iso/sqlite/html-pdf/csv-query ops).
- `formats.js` — NEW, 520 lines (47 format functions + OP_TOOL
  missing/tool propagation).
- `fileintake.js` — NEW, ~300 lines (identify + parse any file;
  soffice fallback for docx + legacy office).
- `gate.js` — NEW, ~80 lines (approval-gate classification).
- `skills.js` — 14 entries wired (subtitle-creation,
  subtitle-sync-timing, find-persian-subtitles, word-documents,
  excel-spreadsheets, data-analysis-charts, file-summarization,
  game-graphics-tools, audio-files, game-audio-tools,
  collage-quote-cards, audio-news, video-download-yt-dlp,
  film-download-prepare) + formats/fileintake requires.
- `SKILLS_COVERAGE.md` — regenerated: 160 total, 160 wired,
  0 missing.
