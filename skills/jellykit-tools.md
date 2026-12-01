---
name: jellykit-tools
description: Use JellyKit's 617 free local tools through the bot — image convert/compress/resize, PDF merge/split/compress/text, base64, hash, JSON/YAML, regex, QR, palette, unit converters, text tools. Native first where the bot already does the job for real; the real JellyKit page in the headless browser for the long tail.
source: jellykit.site registry snapshot 2026-12-01 (444 tools) + curated native implementations in jellykit.js. Skill added 2026-12-01 (v6.2, user order: wire JellyKit into Mini-Hermes).
status: wired
---

# JellyKit Tools

Use when Alireza asks for a tool job JellyKit does — converting an image, merging or splitting a PDF, base64/hash/JSON/regex/UUID, a QR code, a colour palette, a unit conversion, or any of the 617 JellyKit tools.

## How it works

`jellykit.js` has three tiers, in order:

1. **Native** — the bot already does the job for real: pure Node (base64, hash, UUID, JSON, case, URL, HTML entities, word count, find-replace, regex, password, CSV, units, JWT), ImageMagick/ffmpeg (image convert/resize/compress), pypdf (PDF merge/split), pdftotext/pdftoppm (PDF to text/images), Pillow (images to PDF). Same result as the JellyKit page, verified on disk, no browser round-trip.
2. **Browser** — the long tail the bot lacks (PDF compress/rotate, QR, palette, colour extract, text/markdown to PDF, image filters, favicon): the headless browser opens the real JellyKit tool page, fills the input, runs it, and returns the real result (text or downloaded file). If the page cannot be driven, the error says so plainly — never a fake result.
3. **Registry** — `jellykit-registry.json` (444 tools from the site's own registry). Any registered id can be attempted through the generic browser driver; unmapped tools are NOT claimed wired.

## Rules

- A tool counts as WIRED only if its output is verified (file exists + size > 0, or text non-empty and format-valid where checkable).
- Interactive multi-step editors (photo-editor, pdf-editor, pdf-studio, markdown-editor), camera tools (webcam-photo) and password-gated tools (encrypt-file, decrypt-file — the password must come through the secure flow, never chat) are NOT wired; the catalog says so plainly.
- If jellykit.site is unreachable from the box, the browser leg fails honestly and the native leg keeps working.
- Files never leave the box for JellyKit: the tools run client-side in the headless browser on the codespace; nothing is uploaded to jellykit.site's servers.
- Smart routing: `parseJellykitRequest()` matches imperative requests only ("عکس رو به webp تبدیل کن", "هش sha256 این متن رو بده", "۵ کیلومتر به متر چنده؟"). Bare statements and complaints ("هش کار نمی‌کنه") must fall through to the AI, never match.
- Commands: `/jellykit` lists categories and the wired tools; `/jellykit <tool>` runs one; `/skill jellykit-tools <text>` runs it through the skill dispatcher.
