# CosmoX probe — status: NOT DONE (blocked, no key)

## Outcome

The live probe was **not run**. No provider API key is available in this
environment, and the probe needs one: the user order (2026-12-01 03:00) is
to prove **Gemini + at least one fallback actually answer through CosmoX**
before the bot depends on it, and Gemini needs a key.

## What was checked (no keys involved)

- **Key search (presence only — no value was read or printed):** env vars
  `GEMINI_API_KEY`, `GEMINI_API_KEY_2`, `GROQ_API_KEY`,
  `OPENROUTER_API_KEY`, `COSMOX_API_KEY`, `COSMOX_KEY`, `ROUTER_API_KEY`,
  `TELEGRAM_BOT_TOKEN` — **all unset** in this VM. No `secrets.local.json`
  in the repo. `.env.example` holds placeholders only.
- **Repo verified read-only:** `git ls-remote` confirms
  `github.com/cosmoxorigin/cosmox-multi-llm` HEAD
  `c9e25f2f46ccaace338d0276de4fef15b22cbf1e`, and the README was fetched
  2026-12-01: public, MIT, created 2026-12-01, 0 stars, 9 commits,
  0 releases. Unproven one-day-old experiment — hence probe-first.

## What CosmoX is (from its README)

- Self-hosted OpenAI-compatible gateway: one `/v1/chat/completions`
  endpoint (`http://localhost:3001/v1`), dashboard on `:5173`.
- 15 providers, 103 models; `model: "auto"` lets the router pick, or pin
  one (e.g. `"gemini-3.5-flash"`). One unified key (`cosmox-...`).
- Automatic fallover on 429/5xx/timeout, up to 20 attempts per request;
  every response carries `X-Routed-Via: <platform>/<model>` and, on
  fallover, `X-Fallback-Attempts: N`. Per-key RPM/RPD/TPM/TPD tracking.
- Gemini lane: 10 models incl. Gemini 3.5 Flash. Four providers need no
  key at all: Kilo, LLM7, OVHcloud AI, Pollinations.
- The "~1B tokens/month" claim is a paper sum of all free tiers — the
  README itself says the usable total is far lower. Never promise it.
- Run: Node 20+, `npm install`, `cp .env.example .env` + an
  `ENCRYPTION_KEY` (random 32 bytes), `npm run dev` (or `npm run build`
  + `node server/dist/index.js`).

## What key is needed, from where

- **Primary lane:** a Gemini API key (`GEMINI_API_KEY`, plus
  `GEMINI_API_KEY_2` if available) — from **Soma's Saved Messages** into
  **Codespaces secrets** (repo Settings → Secrets and variables →
  Codespaces). Never into a file, never in chat.
- **At least one fallback key:** any of Groq / OpenRouter / LLM.kiwi /
  Token Harbor, same route (Soma's Saved Messages → Codespaces secret).
  Note: a fresh LLM.kiwi key (`LLM_KIWI_API_KEY`, base
  `https://api.llm.kiwi/v1`, model `auto`) was stored in Soma's Saved
  Messages 2026-12-01 15:41 — a candidate fallback lane, to be probed
  before wiring, not a primary (its `auto` model identity is unknown).
  A Token Harbor key also exists as a lane on the other bots.
- The no-key providers (Kilo/LLM7/OVH/Pollinations) could answer without
  a key, but they do **not** satisfy the probe: the order is Gemini +
  a fallback, so the probe stays blocked until a Gemini key lands.

## Exact probe steps (run in a codespace, bot OFF)

1. Open a codespace on the mini-hermes repo. Do **not** start the bot.
2. Add the Codespaces secrets above; confirm they resolve in the
   codespace env (presence only — never print a value).
3. Clone CosmoX **outside** the repo (never into it):
   `git clone https://github.com/cosmoxorigin/cosmox-multi-llm.git /tmp/cosmox-probe`
   then `cd /tmp/cosmox-probe && npm install`.
4. `cp .env.example .env` and append a fresh key:
   `node -e "console.log('ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex'))" >> .env`
5. `npm run dev`; confirm `:3001` answers and the dashboard `:5173` loads.
6. Add the provider keys on the dashboard Keys page; set the fallback
   chain order: **Gemini first, fallback second**.
7. **Probe 1 — primary:** `curl http://localhost:3001/v1/chat/completions`
   with `model: "gemini-3.5-flash"`, prompt `Say 'probe-ok' and nothing
   else.` Record: HTTP status, latency, `X-Routed-Via`, body.
8. **Probe 2 — fallback:** same call with the primary key disabled (or
   the model pinned to the fallback provider). It must answer through
   the fallback. Record the same four values.
9. **Probe 3 — failover:** break the primary (wrong key) and call with
   `model: "auto"`. It must fall over automatically. Record
   `X-Fallback-Attempts`.
10. **Pass criteria:** probe 1 answers via Gemini; probe 2 answers via
    the fallback; probe 3 falls over with no 5xx to the caller. Any
    failure → report provider, HTTP status, latency; do **not** wire
    the bot to CosmoX.
11. Only after all three pass: point `server.js` at the router as the
    **fallback chain behind direct Gemini** — direct Gemini stays the
    primary lane (user order).

## Current router state (unchanged)

`server.js` still calls Gemini directly (`gemini-3.5-flash-lite`,
OpenAI-compatible Gemini endpoint, key rotation
`GEMINI_API_KEY` → `GEMINI_API_KEY_2`). See `ROUTER.md`. Nothing about
the model layer was changed by this v4 work.
