---
name: v2ray-configs
description: Parse, build, edit and test vmess/vless/trojan/shadowsocks configs — share links, Xray JSON, sing-box JSON — with real latency tests.
source: built on this VM 2026-12-01 (Mini-Hermes v6.3 VPN section); user order 2026-12-01 23:55 — "تغییر انکود و هرچیزی مربوط به کانفیگ سابسکریپشن base 64 تست پینگ همه ابنا باید بلد باشه ... وی تو ری ان جی و... بلد باشه درست کنه". No original Hermes draft existed for this skill.
status: new-draft
---

# V2Ray Configs (vmess / vless / trojan / shadowsocks)

## The rule first

- A config is a **share link** (`vmess://…`, `vless://…`, `trojan://…`, `ss://…`) OR a **JSON file** (Xray / sing-box). The bot converts between the two — it never invents a server.
- **Never** show, log, or paste a real UUID/password/subscription in chat, in a file, or in a report. When a config must be shown, mask it: `id: ***`, `password: ***`.
- Every example below uses **synthetic placeholder values only** — `203.0.113.10` (TEST-NET, not a real server), UUID `11111111-2222-3333-4444-555555555555`, password `REPLACE-ME`. They are for teaching the format, never for connecting.

## Share-link formats (what each piece means)

### vmess — base64(JSON)
```
vmess://<base64 of this JSON>
{
  "v": "2", "ps": "My Server",        // ps = display name
  "add": "203.0.113.10", "port": "443",
  "id": "11111111-2222-3333-4444-555555555555",   // UUID
  "aid": "0", "scy": "auto",          // scy = security: auto | aes-128-gcm | chacha20-poly1305 | none
  "net": "ws", "type": "none",        // net = tcp | ws | grpc | kcp | h2 | quic
  "host": "cdn.example.com", "path": "/ws-path",
  "tls": "tls", "sni": "cdn.example.com",
  "alpn": "h2,http/1.1", "fp": "chrome"
}
```
- `net: tcp` + `tls: ""` = plain TCP. `net: ws` needs `path` (+ `host` header when the server is behind a CDN).
- `aid` is always `0` on modern servers; anything else is a stale config.

### vless — `vless://uuid@host:port?params#name`
```
vless://11111111-2222-3333-4444-555555555555@203.0.113.10:443?encryption=none&security=tls&sni=cdn.example.com&type=ws&host=cdn.example.com&path=%2Fws-path#My%20Server
```
- Query keys: `security` (tls | reality | none), `type` (tcp | ws | grpc | …), `sni`, `host`, `path`, `flow` (e.g. `xtls-rprx-vision`, TCP+TLS only), `fp` (chrome | firefox | safari), `alpn`.
- `encryption=none` is mandatory for vless — it is not a setting to change.

### trojan — `trojan://password@host:port?params#name`
```
trojan://REPLACE-ME@203.0.113.10:443?sni=cdn.example.com&alpn=h2%2Chttp%2F1.1#My%20Server
```
- Trojan is **always TLS** — there is no plain-trojan mode. `sni` must match the server certificate.

### shadowsocks — `ss://base64(method:password)@host:port#name`
```
ss://YWVzLTI1Ni1nY206UkVQTEFDRS1NRQ==@203.0.113.10:8388#My%20Server
```
- The userinfo part is base64url of `method:password` — e.g. `aes-256-gcm:REPLACE-ME`. Common methods: `aes-256-gcm`, `aes-128-gcm`, `chacha20-ietf-poly1305`, `2022-blake3-aes-128-gcm`.
- Old plain form `ss://method:password@host:port` also parses; always build the base64 form.
- `?plugin=v2ray-plugin%3Btls%3Bhost%3Dcdn.example.com` adds a plugin (v2ray-plugin / simple-obfs).

## What the bot can do (vpn.js — real code, not text)

| Ask | Function | What it really does |
|---|---|---|
| Parse one link | `parseShareLink(link)` | Returns the canonical config object (protocol, address, port, id/password, network, tls, sni, host, path, …). Bad link → honest error, secret never echoed. |
| Build a link | `buildShareLink(config)` | vmess/vless/trojan/ss, v2rayNG-compatible. Round-trips: parse(build(x)) == x. |
| Edit a config | `editConfig(config, patch)` | Only allowlisted fields change (name, address, port, id, password, method, security, network, tls, sni, host, path, alpn, fingerprint, flow, plugin). Port is validated 1–65535. |
| Xray JSON | `buildXrayConfig(config)` | Full config: SOCKS inbound 127.0.0.1:1080 + HTTP 1081, the config as outbound, direct for private IPs. |
| sing-box JSON | `buildSingBoxConfig(config)` | Same shape for sing-box (mixed inbound 1080). |
| Validate JSON | `xrayTestConfig(file)` / `singBoxTestConfig(file)` | Runs `xray -test -c` / `sing-box check -c`. A config is only "valid" when the binary says so. |
| Test a config end-to-end | `testConfigViaXray(config)` | Writes a temp config to /tmp, starts Xray, curls a URL through its SOCKS inbound, kills Xray, deletes the temp file. Returns real ms + HTTP status, or the real failure. |

## Build flow (the order that works)

1. Parse the link the user pasted → canonical config.
2. If the user wants a change: `editConfig` → rebuild the link with `buildShareLink` → show the **new link** (masked note: the link itself contains the secret, so send it only to the user, never to a group/channel).
3. If the user wants a JSON file: `buildXrayConfig` (or sing-box) → write `/tmp/<name>.json` → validate with `xrayTestConfig` → only then hand the file over.
4. If the user wants to know whether it works: `testConfigViaXray` — TCP ping alone is NOT enough (a port can answer TCP while the proxy auth fails).

## v2rayNG notes (what the user actually uses on his phone)

- v2rayNG imports: a single share link (paste / QR), a base64 subscription (see `subscription-management`), or a JSON config file.
- v2rayNG shows per-config latency from its own test — the bot's `testConfigViaXray` is the codespace equivalent, not a replacement for the phone test. The phone is the decider.
- Routing in v2rayNG: the app has its own routing settings; the bot does not rewrite them. If a config works in the bot test but not on the phone, the first suspects are: wrong `sni`/`host` (CDN), expired subscription, or the phone's own network — never "fix" it by guessing a different UUID.

## Mistakes that must not happen

- Never "fix" a dead config by changing its UUID/password — those come from the server owner, not from guessing.
- Never decode a vmess link by hand and re-encode it with different field names — `add`/`port`/`id`/`net`/`tls` are the canonical keys; `address`/`server` are not.
- Never claim a config works because its TCP port answers — only the Xray test (or the phone) proves it.
- Never store a user's real config in the repo, memory file, or a log. Temp files go to /tmp and are deleted after the test.
