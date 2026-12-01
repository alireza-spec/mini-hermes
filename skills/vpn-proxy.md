---
name: vpn-proxy
description: VPN/proxy/networking — ping and latency, TCP/HTTP timing, DNS, IP info, CDN detection, HTTP/SOCKS5 proxy setup and testing, Xray/sing-box tools.
source: built on this VM 2026-12-01 (Mini-Hermes v6.3 VPN section); user order 2026-12-01 23:55 — "ایپی هاست سی دی ان سایفون هرچیزی که مربوط به اتصالات به اینترنت یا فیلترشکن و ویپی انه پروکسی ساخت ادیت تست و...همه چی بلد باشه ابزارشو نصب". No original Hermes draft existed for this skill.
status: new-draft
---

# VPN / Proxy / Networking

## The rule first

- Every network claim must come from a **real measurement made just now** — never from memory, never guessed. A number without a fresh test is a lie.
- Tests run in this order of strength: **TCP ping** (port answers?) → **HTTP timing** (the site answers?) → **proxy test** (traffic really flows through the proxy?) → **Xray config test** (the whole config works end-to-end?). A pass at a weaker level never proves a stronger one.
- Secrets (proxy passwords, config UUIDs) are never logged, never in a file in the repo, never in a report. Temp configs live in /tmp and are deleted after the test.

## Ping and latency (vpn.js)

### ICMP ping — `pingHost(host, count)`
- Runs the system `ping` binary (`-c 3 -W 2`). Returns min/avg/max ms + packet loss.
- **Honest failure:** on sandboxed VMs raw sockets can be denied (`Operation not permitted`) — the bot says that plainly and falls back to TCP ping. It never fakes a ping number.
- Example (synthetic host): `pingHost('203.0.113.10')` → `{ ok, avgMs, lossPct }` or the honest error above.

### TCP ping — `tcpPing(host, port, timeoutMs)`
- Opens a TCP connection and measures the handshake. Works everywhere ping does not. This is a **lower bound** on real latency (no data is sent).
- Use it for: "is this server port alive?" — the first test for every config in a subscription.
- Example: `tcpPing('203.0.113.10', 443)` → `{ ok: true, ms: 87 }` or `{ ok: false, error: '…' }`.

### HTTP timing — `httpTiming(url)`
- `fetch` with a timer. Returns HTTP status + total ms. Direct connection, no proxy.
- Use it for: "does this site answer, and how fast, without any VPN?"

## DNS, IP, CDN

### DNS lookup — `dnsLookup(host)`
- `dns.lookup` (all families) + A + AAAA + CNAME. Returns addresses, IPv4/IPv6 lists, CNAMEs. A host that does not resolve is reported as such — never answered from a cached guess.
- Example: `dnsLookup('example.com')`.

### IP info — `ipInfo(ipOrHost)`
- Resolves a hostname first, then asks `ip-api.com` (free, no key, 45 req/min): country, region, city, ISP, org, AS. Returns the looked-up IP, never a stored one.
- Example: `ipInfo('203.0.113.10')` → country/ISP/ASN. (TEST-NET addresses return no real data — that is expected, not a bug.)

### CDN detection — `detectCdn(host)`
- Only **observed** signals are reported: CNAME records pointing at a CDN, and response headers (`cf-ray` → Cloudflare, `x-cache: CloudFront`, `x-served-by: cache-*` → Fastly, Akamai headers). IP ranges are **not** guessed — a CDN is only claimed when a signal is seen.
- Returns `{ cdn: true/false, signals: [...] }`. No signal = "no CDN detected", not "no CDN".

## Proxies — build, test, use

### Proxy URL format
- HTTP: `http://[user:pass@]host:port` — SOCKS5: `socks5://[user:pass@]host:port` (use `socks5h://` when DNS must also go through the proxy).
- Build one: `buildProxyUrl('socks5', '203.0.113.10', 1080)` → `{ ok: true, proxyUrl }`. The password is never included in any error message.

### Test a proxy — `testProxy(proxyUrl, testUrl)`
- Runs `curl -x <proxy> <testUrl>` and returns HTTP status + total ms. Default test URL is `https://www.google.com/generate_204` (empty 204 — fast, no content).
- A proxy "works" only when the curl returns 2xx/3xx **through it**. A connection error names the failure (refused / timeout / auth) — the proxy URL itself is never echoed in the error.

### The local proxy a config creates
- Every Xray config the bot builds (`buildXrayConfig`) opens **SOCKS 127.0.0.1:1080** and **HTTP 127.0.0.1:1081** on the codespace. Apps point at those to use the config: `curl -x socks5://127.0.0.1:1080 https://example.com`.
- sing-box (`buildSingBoxConfig`) opens a **mixed inbound 127.0.0.1:1080** (HTTP + SOCKS on one port).

### Full config test — `testConfigViaXray(config)`
- Temp config in /tmp → `xray -test -c` validates it → Xray starts → curl through its SOCKS inbound → Xray killed → temp file deleted. Returns real ms + HTTP status, or the real failure. See `v2ray-configs` for the full flow.

## Installed tools (scripts/install-vpn-tools.sh)

- **Xray-core** (latest release, linux-64 zip **16.0 MB**, extracted ~45.6 MB: binary 35.4 MB + geoip.dat 2.8 MB + geosite.dat 7.4 MB) → `~/.mini-hermes-tools/bin/xray`. The engine that runs vmess/vless/trojan/shadowsocks configs.
- **sing-box** (latest release, linux-amd64 tar.gz **30.5 MB**, binary ~82 MB) → `~/.mini-hermes-tools/bin/sing-box`. Second engine, same protocols + more (hysteria2, tuic — see below).
- **apt tools** (small, a few MB total): `iputils-ping` (ping), `dnsutils` (dig/nslookup), `curl` (proxy tests), `proxychains4` (run any command through a SOCKS proxy: `proxychains4 curl …`), `jq` (already present — JSON checks).
- Total prepared installs: **~130 MB** (binaries + apt tools). Disk guard: base ~3.4 GB used, total prepared ~4.7–6.6 GB, ~25 GB free on the 32 GB codespace — this section stays far inside it.
- `toolStatus()` reports what is actually present right now (`xray`, `singBox` paths or null). Every function that needs a binary refuses honestly when it is missing — install hint included.

## What is NOT here (honest limits)

- **Psiphon (سایفون)**: no official Linux CLI binary is published for the codespace — the user runs it on his phone. The bot knows what it is (a VPN with its own protocol, not vmess/vless) and says plainly it cannot install or run it here; it does not fake a Psiphon test.
- **Hysteria2 / TUIC / WireGuard / OpenVPN**: sing-box supports hysteria2 and tuic as protocols, but no skill or builder exists for them yet — a config in those protocols parses as "unsupported protocol" until a builder is added. WireGuard/OpenVPN need kernel/tun access the codespace does not give; the bot does not pretend to run them.
- **A VPN that "makes the phone faster"**: the bot measures what it can measure (latency to a host, through a proxy) and reports it. It never promises a config will be fast on the user's phone — the phone test decides.
- **Geo-unblocking claims**: "this config opens X" is only true after a real fetch through it returns the page. A TCP-alive config proves nothing about content.
