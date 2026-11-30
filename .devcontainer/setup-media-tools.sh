#!/bin/bash
# Media tools for Mini-Hermes — lean install for the GitHub Codespace.
# Adapted from the Altare box's media-tools-install.sh (same packages, same
# versions where Debian bookworm provides them). Runs ONCE at codespace
# creation via devcontainer.json postCreateCommand — never on every start.
# Disk: system packages only, ~1 GB max. No model downloads, no film files,
# no datasets. Test artefacts go to /tmp and are deleted at the end.
# Safe: installs named packages only; no dist-upgrade, never deletes user files.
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
  libraqm0 python3-pip
python3 -m pip install --break-system-packages -q --upgrade pillow

echo "=== optional (tolerate failure, do not abort) ==="
$SUDO apt-get install -y fonts-vazirmatn python3-opencv || echo "OPTIONAL: vazirmatn/opencv skipped"

echo "=== verify versions ==="
ffmpeg -version | head -1
convert --version | head -1
gifsicle --version | head -1
mediainfo --version | head -1
exiftool -ver
sox --version | head -1
jq --version
pdftotext -v 2>&1 | head -1
fc-list | grep -i vazirmatn | head -2 || echo "Vazirmatn font: not found (GIF text falls back to Noto Naskh)"
python3 -c "from PIL import features; print('raqm:', features.check('raqm'))"
python3 -c "from PIL import ImageFont; print('Noto Naskh:', ImageFont.truetype('/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf', 20) is not None)"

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

echo "=== cleanup (test artefacts only) ==="
rm -rf /tmp/mt
echo "=== disk after ==="
df -h / | tail -1
echo "=== DONE: media tools installed ==="
