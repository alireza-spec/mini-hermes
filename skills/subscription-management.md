---
name: subscription-management
description: Base64 subscription lists — decode, parse, test every config, rebuild, and convert to v2rayNG-ready subscriptions.
source: built on this VM 2026-12-01 (Mini-Hermes v6.3 VPN section); user order 2026-12-01 23:55 — "تغییر انکود و هرچیزی مربوط به کانفیگ سابسکریپشن base 64 تست پینگ همه ابنا باید بلد باشه". No original Hermes draft existed for this skill.
status: new-draft
---

# Subscription Management (base64 subscriptions)

## What a subscription is

- A subscription is a **list of share links, one per line**, usually delivered as **one base64 blob** (no line breaks) so a URL can carry it. v2rayNG fetches it from a URL and decodes it.
- Plain form (what the base64 decodes to):
  ```
  vmess://<base64-json>
  vless://11111111-2222-3333-4444-555555555555@203.0.113.10:443?security=tls&type=ws&path=%2Fws#Server%201
  trojan://REPLACE-ME@203.0.113.11:443?sni=cdn.example.com#Server%202
  ss://YWVzLTI1Ni1nY206UkVQTEFDRS1NRQ==@203.0.113.12:8388#Server%203
  ```
  All values above are synthetic placeholders (TEST-NET IPs, fake UUID/password) — never real servers.
- The same list can also arrive as **plain text** (links separated by newlines, not base64). The bot accepts both; it detects base64 by "one long token, no `://` in it".

## Base64 — the encoding rules (this is where most mistakes happen)

- Standard base64 alphabet: `A–Z a–z 0–9 + /` with `=` padding. URL-safe base64 uses `-` and `_` instead of `+` and `/`, usually **without** padding. Both appear in the wild — the bot's `b64decode` accepts both and tolerates missing padding.
- A vmess link is base64(JSON). A subscription is base64(links). **Double encoding is a bug**: if decoding once still looks like base64 (only base64 characters, no `://`), decode again — some providers double-encode.
- Never "fix" a subscription by re-encoding it with the wrong alphabet: v2rayNG accepts both alphabets, but a `+` inside a URL query must be percent-encoded (`%2B`), or the server turns it into a space and the base64 breaks.
- Helpers in `vpn.js`: `b64encode`, `b64decode`, `b64urlEncode` (URL-safe, no padding — for ss userinfo and subscription bodies).

## What the bot can do (vpn.js — real code)

| Ask | Function | What it really does |
|---|---|---|
| Decode/encode base64 | `b64decode(text)` / `b64encode(text)` | Padding-tolerant, both alphabets. Invalid input → honest error, not a guessed decode. |
| Parse a subscription | `parseSubscription(body)` | Accepts a base64 blob or plain lines. Returns `{ configs, errors, total, parsed }` — every bad line is reported with its (truncated) text, never silently dropped. Lines starting with `#` are comments and skipped. |
| Rebuild a subscription | `buildSubscription(configs)` | Builds the links (`buildShareLink` each) and returns the base64 body + count. This is the v2rayNG-importable form. |
| Test the whole list | `testSubscription(configs, { full })` | Step 1: TCP ping every config's host:port (fast, always works). Step 2 (optional `full: true`): full Xray test for the fastest 3 (max 5) — real traffic through the proxy. Returns alive/dead counts, per-config ms, sorted fastest-first. |
| Test one config fully | `testConfigViaXray(config)` | Temp Xray config in /tmp → start → curl through SOCKS → kill → delete temp file. See `v2ray-configs`. |

## Flows

### Decode + list a subscription
1. `parseSubscription(body)` — report: `parsed N of total M`, list names + protocol + address (mask secrets: never print UUID/password).
2. If `parsed == 0`: say so plainly and show the first error — do not invent configs.
3. If some lines failed: list them (first 5) — the user can see which lines are stale.

### Test a subscription and pick the fastest
1. `testSubscription(configs)` — TCP round first. Dead = TCP refused/timeout (3 s each).
2. If the user asked for a real test: `testSubscription(configs, { full: true })` — full Xray test on the fastest 3 TCP-alive configs.
3. Report: fastest first with ms, then the dead ones with their reason. Recommend the fastest **fully-tested** one, not the fastest TCP-only one — TCP alive does not mean the proxy auth works.

### Edit + rebuild a subscription
1. Parse → `editConfig` on the one config that needs changing (see `v2ray-configs` for the allowlisted fields) → `buildSubscription(allConfigs)` → hand back the new base64 body.
2. The rebuilt body is a **new subscription** — the user pastes it into v2rayNG as a new subscription or replaces the old one. The bot never overwrites the provider's subscription URL.

### Change encoding (the literal user order: "تغییر انکود")
- base64 → plain text: `b64decode(body)` then split lines.
- plain text → base64: `b64encode(lines.join('\n'))`.
- base64 standard ↔ base64url: decode, then `b64urlEncode` (or `b64encode`).
- Always verify after converting: `parseSubscription(converted)` must return the same `parsed` count as before. If the count drops, the conversion broke something — say so and keep the original.

## Rules

- A subscription URL is a **credential**: never paste it in a group, a log, a file in the repo, or a report. The bot reads it from the user's DM only, and only the parsed configs (masked) are ever shown back.
- Never "refresh" a subscription by re-fetching it on a schedule unless the user asked for a watcher — subscriptions rotate and a stale cached copy is worse than no copy.
- Never merge two subscriptions by concatenating base64 blobs — decode both, merge the **link lists**, de-duplicate by (protocol, address, port, id), then re-encode.
- Counts matter: always report `parsed/total` and `alive/dead`. A subscription with 50 lines and 3 alive configs is a fact, not a failure to hide.
