---
name: dm-credentials
description: The ONE shared DM credential intake — every token/key/password the owner hands the bot in its own DM comes through here (Cloudflare, GitHub, SubSource, exchange keys, anything else). DM-only, allowlisted, approval-gated, labels only.
source: built on this VM 2026-12-02 (Mini-Hermes v6.5); shares the secrets.local.json store server.js has used since 2026-12-01 02:02.
status: wired
---

# DM Credentials (shared intake)

Use when Alireza hands the bot a credential in its own DM — a token, an API key, an account id, or a password. This is the ONLY intake: never build a per-service one, never take a credential from a group, never take one from Muse chat.

## Flow

- `/addkey <label> [kind]` in the bot's DM starts a guided intake (kind: token, api_key, password, id, other). The bot asks for the value; the next DM IS the value.
- Or he just sends it free-form: `ذخیره <label>: <value>` / `کلید <label>: <value>` / `توکن <label>: <value>`.
- Get one back: `/secret <label>` or `کلید <label> رو بده` — DM-only, allowlisted only, the value goes only to him in that DM.
- List: `/secrets` — labels only, never values.

## Rules (non-negotiable)

- DM-ONLY. A credential in a group is refused with one plain line («کلیدها فقط در چت خصوصی پذیرفته می‌شوند.») — never stored, never repeated.
- ALLOWLISTED users only. Anyone else is ignored silently.
- APPROVAL GATE (user order 2026-12-02 00:20): pasting a credential only PROPOSES the store. Nothing is stored until he taps تایید (or says it). لغو or 5 minutes drops it. One approval = one store.
- LABELS ONLY in every confirmation, list, log and error: «توکن کلادفلر ذخیره شد» — the value is never echoed, never shown, never logged, never repeated in chat history.
- TOKENS/KEYS/IDS are stored durably in secrets.local.json, chmod 600, gitignored. Clients read them by label (env first, then this store) — e.g. cloudflare.js reads `cloudflare-token` / `cloudflare-account-id`.
- PASSWORDS are NEVER stored on disk: transient in-memory only (one read, max 10 minutes) for a single login, then gone.
- Known labels: `cloudflare-token`, `cloudflare-account-id`, `github-token`, `subsource-key`, `telegram-bot-token`, `gemini-api-key`. Any other label works too — the intake is generic.
- A secret sent in Telegram stays in that chat's history — Soma's Saved Messages stays the safest route for the most sensitive ones.
- The skill never returns a value: `get` through the skill is refused and points to `/secret <label>` in the DM.
