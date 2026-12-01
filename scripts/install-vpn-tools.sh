#!/bin/bash
# install-vpn-tools.sh — install the VPN / proxy / networking tools for the
# Mini-Hermes v6.3 VPN section (vpn.js + skills vpn-proxy, v2ray-configs,
# subscription-management). Runs in an ALREADY-RUNNING codespace (like
# scripts/install-browser.sh). Does NOT touch setup-media-tools.sh or any
# other install script — this file is owned by the VPN section only.
#
# DISK GUARD: every line below carries its measured size. Total prepared:
#   Xray zip 16.0 MB (extracted: binary 35.4 MB + geoip.dat 2.8 MB +
#   geosite.dat 7.4 MB = ~45.6 MB) + sing-box tar.gz 30.5 MB
#   (binary 81.9 MB extracted) + apt tools ~2 MB = ~130 MB on disk.
# Base ~3.4 GB used, total prepared installs ~4.7-6.6 GB, ~25 GB free on
# the 32 GB codespace — this section stays far inside the guard.
# Sizes measured 2026-12-01 from the GitHub release APIs + local downloads:
#   Xray-core v26.11.9 Xray-linux-64.zip = 16,754,078 bytes
#   sing-box v1.14.7 sing-box-1.14.7-linux-amd64.tar.gz = 32,006,206 bytes
#   (xray --version and sing-box version both verified on this VM).
#
# Usage: bash scripts/install-vpn-tools.sh
set -u

TOOLS_DIR="$HOME/.mini-hermes-tools"
BIN_DIR="$TOOLS_DIR/bin"
mkdir -p "$BIN_DIR"
cd "$TOOLS_DIR" || exit 1

# download_checked <url> <out> <kind> — download with --fail, up to 3
# tries, then verify the file is really the archive it claims to be
# (zip/gzip magic + sane size). Added 2026-12-02: the sing-box
# download failed silently — curl -sL without --fail saved a 9-byte
# "Not Found" body as sing-box.tar.gz and tar died on it, while the
# identical manual curl worked (mechanism never explained). A bad
# download must fail LOUDLY here, never reach tar/unzip.
download_checked() {
  local url="$1" out="$2" kind="$3" try=0 magic want size
  case "$kind" in
    zip)  want="504b" ;;   # "PK"
    gzip) want="1f8b" ;;   # gzip magic
    *) echo "DOWNLOAD: unknown kind '$kind'"; return 1 ;;
  esac
  while [ "$try" -lt 3 ]; do
    try=$((try + 1))
    rm -f "$out"
    if curl -fsSL --retry 0 -o "$out" "$url"; then
      magic=$(head -c 2 "$out" | od -An -tx1 | tr -d ' \n')
      size=$(stat -c%s "$out" 2>/dev/null || echo 0)
      if [ "$magic" = "$want" ] && [ "$size" -gt 1000000 ]; then
        return 0
      fi
      echo "DOWNLOAD: $out is not a valid $kind file (try $try/3) — magic '$magic', ${size} bytes, head: $(head -c 40 "$out" 2>/dev/null | tr -d '\n' | head -c 40)"
    else
      echo "DOWNLOAD: curl failed for $url (try $try/3)"
    fi
    sleep 2
  done
  echo "DOWNLOAD: giving up on $url after 3 tries"
  return 1
}

echo "=== Xray-core (zip 16.0 MB, extracted ~45.6 MB: binary 35.4 + geoip.dat 2.8 + geosite.dat 7.4) ==="
if [ -x "$BIN_DIR/xray" ]; then
  echo "xray: already installed, skipping download"
else
  XRAY_TAG="${XRAY_TAG:-v26.11.9}"
  download_checked "https://github.com/XTLS/Xray-core/releases/download/${XRAY_TAG}/Xray-linux-64.zip" \
    xray-linux-64.zip zip \
    || { echo "XRAY: download failed"; exit 1; }
  unzip -o -q xray-linux-64.zip xray geoip.dat geosite.dat \
    || { echo "XRAY: unzip failed"; exit 1; }
  chmod +x xray
  mv xray geoip.dat geosite.dat "$BIN_DIR/"
  rm -f xray-linux-64.zip
fi

echo "=== sing-box (tar.gz 30.5 MB, binary ~82 MB) ==="
if [ -x "$BIN_DIR/sing-box" ]; then
  echo "sing-box: already installed, skipping download"
else
  SINGBOX_TAG="${SINGBOX_TAG:-v1.14.7}"
  download_checked "https://github.com/SagerNet/sing-box/releases/download/${SINGBOX_TAG}/sing-box-${SINGBOX_TAG}-linux-amd64.tar.gz" \
    sing-box.tar.gz gzip \
    || { echo "SING-BOX: download failed"; exit 1; }
  tar xzf sing-box.tar.gz \
    || { echo "SING-BOX: extract failed"; exit 1; }
  chmod +x "sing-box-${SINGBOX_TAG}-linux-amd64/sing-box"
  mv "sing-box-${SINGBOX_TAG}-linux-amd64/sing-box" "$BIN_DIR/sing-box"
  rm -rf "sing-box-${SINGBOX_TAG}-linux-amd64" sing-box.tar.gz
fi

echo "=== apt tools (~2 MB total) ==="
# iputils-ping ~0.1 MB (ping binary) — dnsutils ~0.3 MB (dig, nslookup)
# proxychains4 ~0.1 MB (run any command through a SOCKS proxy)
# curl ~0.5 MB + unzip ~0.2 MB are usually already present; install is a no-op then.
sudo apt-get update -qq 2>/dev/null || echo "APT-UPDATE: failed (continuing — tools may already be present)"
sudo apt-get install -y -qq iputils-ping dnsutils proxychains4 curl unzip 2>/dev/null \
  || echo "APT: some tools failed to install (check the list below)"

cd - >/dev/null 2>&1 || true

echo "=== verify ==="
"$BIN_DIR/xray" version 2>&1 | head -1 || echo "xray: MISSING"
"$BIN_DIR/sing-box" version 2>&1 | head -1 || echo "sing-box: MISSING"
command -v ping >/dev/null && echo "ping: ok ($(ping -V 2>&1 | head -1))" || echo "ping: MISSING"
command -v dig >/dev/null && echo "dig: ok" || echo "dig: MISSING"
command -v curl >/dev/null && echo "curl: ok ($(curl --version 2>/dev/null | head -1))" || echo "curl: MISSING"
command -v proxychains4 >/dev/null && echo "proxychains4: ok" || echo "proxychains4: MISSING"
command -v jq >/dev/null && echo "jq: ok" || echo "jq: MISSING"
du -sh "$BIN_DIR" 2>/dev/null
echo "=== DONE ==="
echo "The bot picks the binaries up automatically (vpn.js resolves ~/.mini-hermes-tools/bin/xray and sing-box)."
echo "Check with: node -e \"console.log(require('./vpn').toolStatus())\""
