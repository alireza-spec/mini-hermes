# Router — FreeLLMAPI-style fallback chain (NEXT STEP, not built yet)

## Current state (v5, 2026-12-01)

The bot (`server.js`) calls Gemini directly through the
OpenAI-compatible Gemini endpoint, with key rotation
(`GEMINI_API_KEY` → `GEMINI_API_KEY_2` on 401/402/403/429).
v5 adds a **startup model probe**: candidates in strength order
(gemini-3.8-flash → 3.7 → 3.6 → 3.5 → 3-flash-preview → lite),
first HTTP 200 with real choices becomes the primary; 404
blacklists a model for the boot, 429/503 retried once, re-probe
every 6 h and after an exhausted AI call; each call has a 45 s
first-byte timeout per lane. That is the whole model layer today —
there is no separate router process yet.

## The design to build next

The main Hermes did not call providers directly. It ran a local
**FreeLLMAPI** router on the box (dashboard `localhost:5173`, API
`localhost:3001/v1`, provider `custom`, `base_url http://localhost:3001/v1`,
model with ≥64k context), and the router fanned out to a fallback chain. The
Mini-Hermes version of that is:

1. Run a small local router process in the codespace (FreeLLMAPI, or a tiny
   equivalent that speaks the OpenAI-compatible `/chat/completions` API).
2. Point `server.js` at it (`GEMINI_BASE_URL=http://localhost:3001/v1` or a
   `ROUTER_BASE_URL` env var) instead of calling Gemini directly.
3. Configure the router's provider chain in priority order (from
   `hermes-new-lanes-2026-11-26.md`, verified 2026-11-26):
   - **Google AI Studio (Gemini)** — primary, 15 keys on the main Hermes
   - **Groq** — 7 keys (daily cap fell to 1,000 requests/day)
   - **Requesty** — configured on the main Hermes but its key returns 403;
     needs a fresh key before it can be a lane
   - **Kimi (NVIDIA NIM)** — works but slow (66–85 s per call)
   - **Inception Mercury** — works (100M one-time tokens)
   - **OpenRouter** — Ling not wired (404, no key)
   - **AMD Token Lab (Token Factory)** — wired
   - **Packet.ai** — wired
   - **LLM7** — free quota ended 2026-11-21, probably dead; re-probe first
   - **Mercury** (Inception mercury-3) — also the subtitle bot's default
   - Dead, do not wire: **SambaNova** (402), **Xingchi** (401 USER_INACTIVE)
4. New lanes to probe before wiring (same file): Z.AI (GLM), Kilo AI Gateway,
   Cohere, FreeInference, Inferbase, Token Harbor, Vercel AI Gateway,
   AIHubMix, OVH AI Endpoints, NovAI. All are OpenAI-compatible; probe with a
   tools-style prompt first (a plain chat prompt can hang — the Kimi lesson),
   then wire the ones that answer.

## Keys

Keys come from **Soma's Saved Messages at setup time** (labeled with provider
+ base URL + model, per the standing rule) and go into repo Codespaces
secrets — **never into any file in this repo, never in chat**. The router
reads them from the environment only.

## What is NOT done here

- The router is **not built in this change** — this file only records the
  design and the chain. Building it means: picking the router implementation,
  wiring the provider keys, and switching `server.js` to call it.
- The accuracy rule carries over: never invent numbers; probe each lane live
  before calling it healthy; a timeout or 5xx is not proof a provider is dead.
