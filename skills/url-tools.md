---
name: url-tools
description: Shorten a link, expand a short link to see where it really goes, and check whether a link is alive — free no-key APIs only.
source: new skill written on this VM 2026-12-02 (Mini-Hermes v6.4 JUDGMENT — user catch-all order 2026-12-02 00:21: teach it whatever comes to mind). No original-box counterpart. APIs verified 2026-12-02 against their public docs: is.gd create.php?format=json (no key, 200 links/hour per IP) and TinyURL api-create.php (no key, plain text); expand/check need no API at all.
status: new-judgment
---

# URL Tools

Use when Alireza asks to shorten a link, asks where a short link really goes, or asks whether a link works.

## Tools

- Shorten: is.gd first — `GET https://is.gd/create.php?format=json&url=<encoded>` returns `{ "shorturl": "https://is.gd/…" }`. No key. Limit 200 links an hour per IP. A bad URL still answers HTTP 200 with `errorcode` in the JSON (1 bad URL, 2 alias taken, 3 rate limit, 4 other) — check the body, not just the status.
- Shorten fallback: TinyURL legacy endpoint — `GET https://tinyurl.com/api-create.php?url=<encoded>` returns the short link as plain text; a bad URL answers HTTP 400 with body `Error`. No key.
- Expand: follow the redirect chain (HEAD, `redirect: manual`, read `Location`), at most 10 hops.
- Check: HEAD (GET if the server refuses HEAD) — status, final URL after redirects, content type, size. The body is never downloaded.

## What it can do

- Shorten a long link into an is.gd (or TinyURL) link.
- Expand a short link and show every hop until the real destination.
- Check a link: alive or dead, which status code, where it redirects to.

## Rules

- Shortening is a PUBLIC write: the long URL becomes publicly resolvable. Never shorten a link that carries a token, password, session or private query parameter — refuse it and say why.
- Never invent a short link: if both providers fail, say so with the real error.
- A redirect loop (more than 10 hops) is reported as a loop, never followed forever.
- A dead link is reported dead with its real status code — never called alive.
