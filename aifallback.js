// aifallback.js — Mini-Hermes v6.4 non-Gemini AI fallback lanes
// (API inventory pass, 2026-12-02, code only — box OFF, no push).
//
// WHY THIS EXISTS: ai.js/server.js talk to Gemini only (2 keys). When
// Gemini 429/503s — proven overloaded 2026-12-01, all flash models 503
// or 92 s — the bot has nowhere to go. The original Hermes had 8+
// lanes behind FreeLLMAPI. This module is NOT a router (ROUTER.md:
// no router process exists yet, and building one is a bigger job for
// reconcile time) — it is the fallback lanes that can be wired
// WITHOUT a router, in the same OpenAI-compat chat/completions shape
// ai.js already uses, so any caller can try Gemini first and these
// after.
//
// CHAIN ORDER (user order 2026-12-02, MegaSeek first 2026-12-05;
// providers() returns this order):
//   Gemini lanes → MegaSeek → TokenRouter → Groq → FreeModel →
//   LiteRouter → Gonka → OpenRouter → Inception mercury → OneAI
//   → Pollinations → BlockRun (LAST — keyless, after Pollinations).
//   providers() lists only the KEYED lanes; Pollinations and BlockRun
//   are keyless and are tried by the callers (ai.js aiText() and
//   server.js tryFallbackLanes) after aiTextFallback, in that order.
//   - MegaSeek: POST https://api.megaseek.dev/v1/chat/completions,
//     Bearer MEGASEEK_API_KEY, model deepseek-v4.1-flash
//     (MEGASEEK_MODEL overrides). FIRST fallback after Gemini (user
//     order 2026-12-05; chain from the main chat: Gemini → MegaSeek
//     → Groq → OpenRouter → Gonka). DeepSeek V4.1 Flash endpoint,
//     operator fully anonymous — fallback ONLY, never a main lane.
//     Live-probed healthy 2026-12-03/04 on the other bots (Persian
//     chat, coding, JSON, tools all correct). Key in Codespaces
//     secrets as MEGASEEK_API_KEY (stored 2026-12-05, from Soma's
//     Saved Messages).
//   - TokenRouter: POST https://api.tokenrouter.com/v1/chat/completions,
//     Bearer TOKENROUTER_API_KEY, model deepseek/deepseek-v4.1-flash-1017-free
//     (free DeepSeek lane; key in Codespaces secrets as TOKENROUTER_API_KEY,
//     from Soma's Saved Messages 27 Nov 2026). Wired 2026-12-02 into
//     ai.js aiText() and the server.js chat path, after every Gemini
//     lane and before the Pollinations last resort.
//   - Groq: POST https://api.groq.com/openai/v1/chat/completions,
//     Bearer GROQ_API_KEY, model openai/gpt-oss-120b (GROQ_MODEL
//     overrides). The user's Groq key (tested healthy 2026-12-02)
//     serves 11 models and NO Llama model — the old default
//     llama-3.3-70b-versatile 404s on this key, so it must never be
//     the default again. Fastest lane (~15 s).
//   - FreeModel: POST https://freemodel.in/v1/chat/completions,
//     Bearer FREEMODEL_API_KEY (spare FREEMODEL_API_KEY_2), model
//     claude-haiku-5.5 (FREEMODEL_MODEL overrides; alternate
//     deepseek-v4.1-flash-1017). Both keys tested healthy 2026-12-02.
//     Never hardcode claude-sonnet-5-5 — it 404s (no longer exists).
//   - LiteRouter: POST https://api.literouter.com/v1/chat/completions,
//     Bearer LITEROUTER_API_KEY, model deepseek-v3.2:free
//     (LITEROUTER_MODEL overrides; 1,915 models behind one key,
//     free variants use the :free suffix). Tested healthy 2026-12-02.
//   - Gonka: POST https://api.gonkarouter.io/v1/chat/completions,
//     Bearer GONKA_API_KEY (+ _2.._5 — five keys stored), model
//     deepseek-ai/DeepSeek-V4-Flash-0731 (GONKA_MODEL overrides).
//     The lane ROTATES across the five keys: on 401/403/429 it tries
//     the next key. Never use zai-org/GLM-5.3-Flash as a lane model —
//     it burns its whole token budget on reasoning and returns empty
//     replies (proven 2026-12-02).
//   - OpenRouter: POST https://openrouter.ai/api/v1/chat/completions,
//     Bearer OPENROUTER_API_KEY, model OPENROUTER_MODEL — NO hardcoded
//     default: OpenRouter model ids (incl. :free ones) rotate, so a
//     guessed default would be a lie. The lane is skipped with an
//     honest "model not set" until OPENROUTER_MODEL names one from
//     openrouter.ai/models.
//   - Inception mercury: POST https://api.inceptionlabs.ai/v1/chat/completions,
//     Bearer INCEPTION_API_KEY, model mercury-3 (INCEPTION_MODEL
//     overrides). Mercury burns reasoning tokens FIRST, so the lane
//     needs minMaxTokens 500 — a small cap returns an empty reply
//     (proven 2026-12-02). Never use mercury-decide (decision model,
//     not chat). The sign-up grant is 100M free tokens that do NOT
//     refill; mercury-3 spends the fewest reasoning tokens per call,
//     which is why it is the lane model.
//   - OneAI: POST https://api.oneaiapikey.com/v1/chat/completions,
//     Bearer ONEAI_API_KEY, model deepseek-deepseek-v4.1-flash:free
//     (ONEAI_MODEL overrides). Do NOT build on one model id: the
//     gateway auto-routes a busy/capped free model to a backup
//     (probe 2026-12-02: deepseek + kimi both routed to step-5:free;
//     gpt-6-luna returned models_busy) — whichever model answers is
//     the one. Limits (shared with the user's other agents): 100
//     req/day + 3M tokens/account, ONE concurrent request (a second
//     concurrent call → 429 free_lane_busy). A 429/models_busy from
//     OneAI is a lane failure that falls through — never a retry loop.
//   - BlockRun: POST https://blockrun.ai/api/v1/chat/completions,
//     NO key, NO wallet, NO signup — NO Authorization header at all.
//     The LAST lane, AFTER Pollinations (user order 2026-12-02).
//     The free-model list is fetched live from GET /models (input
//     AND output price 0), tried in preference order (Bolt first —
//     it answered correct Persian live 2026-12-02). A
//     FREE_MODEL_FAILED answer retries the SAME model once, then
//     moves to the next model; a 429 is a per-IP rate limit — back
//     off, no retry. A 200 whose model field differs from the
//     requested model is accepted (the gateway substitutes models).
//     Reasoning models burn tokens thinking, so max_tokens is at
//     least 1024. Free capacity exhausts often (probe 2026-12-02:
//     Ultra + Glimmer FREE_MODEL_FAILED at probe time). Free-tier
//     terms allow the host to use prompts for service improvement —
//     no sensitive data, same rule as the other free lanes.
//
// All lanes are slow from this VM (14–25 s/call) — they are fallbacks,
// not primaries. A lane that hangs must time out and fall through:
// each provider entry carries minTimeoutMs (the probe's 12 s is too
// short for these lanes) and Inception carries minMaxTokens 500.
// CosmoX + LLM.kiwi stay unwired: both probed dead 2026-12-01
// (CosmoX: no model answer; kiwi: 403). Xingchi is dead (401
// USER_INACTIVE, proven 2026-12-02) and Experiential Labs is
// payment-locked (402 card_required) — neither is wired.
//
// APPROVAL GATE (user order 2026-12-02 00:20): AI text is READ-ONLY —
// it returns text and changes nothing, so it needs NO approval. The
// gate bites on WRITES (sends, deploys, deletes, purchases, trades),
// never on a read. See docs/api-inventory.md.
// Keys come ONLY from env, are never logged, never in a URL.
// No new installs (0 MB): node built-ins + fetch only.
'use strict';

const TOKENROUTER_BASE = (process.env.AIFALLBACK_TOKENROUTER_BASE || 'https://api.tokenrouter.com/v1').replace(/\/$/, '');
const TOKENROUTER_MODEL = process.env.TOKENROUTER_MODEL || 'deepseek/deepseek-v4.1-flash-1017-free';
const GROQ_BASE = (process.env.AIFALLBACK_GROQ_BASE || 'https://api.groq.com/openai/v1').replace(/\/$/, '');
const OPENROUTER_BASE = (process.env.AIFALLBACK_OPENROUTER_BASE || 'https://openrouter.ai/api/v1').replace(/\/$/, '');
const FREEMODEL_BASE = (process.env.AIFALLBACK_FREEMODEL_BASE || 'https://freemodel.in/v1').replace(/\/$/, '');
const LITEROUTER_BASE = (process.env.AIFALLBACK_LITEROUTER_BASE || 'https://api.literouter.com/v1').replace(/\/$/, '');
const GONKA_BASE = (process.env.AIFALLBACK_GONKA_BASE || 'https://api.gonkarouter.io/v1').replace(/\/$/, '');
const INCEPTION_BASE = (process.env.AIFALLBACK_INCEPTION_BASE || 'https://api.inceptionlabs.ai/v1').replace(/\/$/, '');
const ONEAI_BASE = (process.env.AIFALLBACK_ONEAI_BASE || 'https://api.oneaiapikey.com/v1').replace(/\/$/, '');
const MEGASEEK_BASE = (process.env.AIFALLBACK_MEGASEEK_BASE || 'https://api.megaseek.dev/v1').replace(/\/$/, '');
const BLOCKRUN_BASE = (process.env.AIFALLBACK_BLOCKRUN_BASE || 'https://blockrun.ai/api/v1').replace(/\/$/, '');
// BlockRun preference order (user order 2026-12-02, live probe):
// Bolt answered correct Persian live; Nano Omni + Ultra are
// reasoning models (they need the big max_tokens below). This list
// is the PREFERENCE used to sort the live free list from GET
// /models, and the FALLBACK when that fetch fails — it is not a
// hardcoded catalog: the /models list is fetched live first.
// Never hardcode one model id as "the" model — the free lineup
// changes and capacity moves between models.
const BLOCKRUN_PREFERENCE = [
  'nvidia/nemotron-3.5-bolt',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  'nvidia/nemotron-3-ultra-550b',
  'nvidia/muse-glimmer-30b',
  'nvidia/minimax-m3.1-flash',
  'nvidia/nemotron-3.5-lightning',
  'nvidia/nemotron-3-super-120b',
];
// Reasoning models burn tokens thinking before answering — a small
// cap returns an empty reply (probe 2026-12-02: Nano Omni ate a
// 20-token budget and came back empty). 1024 leaves room for
// thinking + answer.
const BLOCKRUN_MAX_TOKENS = 1024;
const BLOCKRUN_MODELS_TTL_MS = 10 * 60 * 1000;
// Groq default (2026-12-02): openai/gpt-oss-120b — proven on the
// user's key, fastest lane. llama-3.3-70b-versatile is NOT served by
// this key (404) and must never be the default again.
const GROQ_DEFAULT_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const FREEMODEL_DEFAULT_MODEL = process.env.FREEMODEL_MODEL || 'claude-haiku-5.5';
const LITEROUTER_DEFAULT_MODEL = process.env.LITEROUTER_MODEL || 'deepseek-v3.2:free';
const GONKA_DEFAULT_MODEL = process.env.GONKA_MODEL || 'deepseek-ai/DeepSeek-V4-Flash-0731';
const INCEPTION_DEFAULT_MODEL = process.env.INCEPTION_MODEL || 'mercury-3';
// OneAI default is a suggestion, not a promise: the gateway
// auto-routes a busy/capped free model to a backup (see header).
const ONEAI_DEFAULT_MODEL = process.env.ONEAI_MODEL || 'deepseek-deepseek-v4.1-flash:free';
// MegaSeek default (2026-12-05): deepseek-v4.1-flash — the model the
// user named in the main-chat chain spec; MEGASEEK_MODEL overrides.
const MEGASEEK_DEFAULT_MODEL = process.env.MEGASEEK_MODEL || 'deepseek-v4.1-flash';

// Slow lanes (14–25 s/call from this VM): the startup probe's 12 s
// would report them dead even when healthy. A lane's minTimeoutMs is
// a FLOOR on every call (chat path passes 45 s, so it only bites the
// probe). Inception also needs minMaxTokens 500 — Mercury burns
// reasoning tokens first and a small cap returns an empty reply.
const SLOW_TIMEOUT_MS = 30000;

function envKeys(...names) {
  return names.map((n) => String(process.env[n] || '').trim()).filter(Boolean);
}

function providers() {
  const list = [];
  // MegaSeek first after Gemini — the user's picked first fallback
  // (2026-12-05; chain from the main chat). Slow lane like the
  // others (14–25 s/call from this VM), so it carries the 30 s floor.
  const msKeys = envKeys('MEGASEEK_API_KEY');
  if (msKeys.length) {
    list.push({ name: 'megaseek', base: MEGASEEK_BASE, key: msKeys[0], keys: msKeys, model: MEGASEEK_DEFAULT_MODEL, minTimeoutMs: SLOW_TIMEOUT_MS });
  }
  // TokenRouter — the user's picked fallback lane (2026-12-02).
  const trKeys = envKeys('TOKENROUTER_API_KEY');
  if (trKeys.length) {
    list.push({ name: 'tokenrouter', base: TOKENROUTER_BASE, key: trKeys[0], keys: trKeys, model: TOKENROUTER_MODEL });
  }
  const groqKeys = envKeys('GROQ_API_KEY');
  if (groqKeys.length) {
    list.push({ name: 'groq', base: GROQ_BASE, key: groqKeys[0], keys: groqKeys, model: GROQ_DEFAULT_MODEL, minTimeoutMs: 20000 });
  }
  const fmKeys = envKeys('FREEMODEL_API_KEY', 'FREEMODEL_API_KEY_2');
  if (fmKeys.length) {
    list.push({ name: 'freemodel', base: FREEMODEL_BASE, key: fmKeys[0], keys: fmKeys, model: FREEMODEL_DEFAULT_MODEL, minTimeoutMs: SLOW_TIMEOUT_MS });
  }
  const lrKeys = envKeys('LITEROUTER_API_KEY');
  if (lrKeys.length) {
    list.push({ name: 'literouter', base: LITEROUTER_BASE, key: lrKeys[0], keys: lrKeys, model: LITEROUTER_DEFAULT_MODEL, minTimeoutMs: SLOW_TIMEOUT_MS });
  }
  const gonkaKeys = envKeys('GONKA_API_KEY', 'GONKA_API_KEY_2', 'GONKA_API_KEY_3', 'GONKA_API_KEY_4', 'GONKA_API_KEY_5');
  if (gonkaKeys.length) {
    list.push({ name: 'gonka', base: GONKA_BASE, key: gonkaKeys[0], keys: gonkaKeys, model: GONKA_DEFAULT_MODEL, minTimeoutMs: SLOW_TIMEOUT_MS });
  }
  const orKey = String(process.env.OPENROUTER_API_KEY || '').trim();
  const orModel = String(process.env.OPENROUTER_MODEL || '').trim();
  if (orKey && orModel) {
    list.push({ name: 'openrouter', base: OPENROUTER_BASE, key: orKey, keys: [orKey], model: orModel });
  }
  const inKeys = envKeys('INCEPTION_API_KEY');
  if (inKeys.length) {
    list.push({ name: 'inception', base: INCEPTION_BASE, key: inKeys[0], keys: inKeys, model: INCEPTION_DEFAULT_MODEL, minTimeoutMs: SLOW_TIMEOUT_MS, minMaxTokens: 500 });
  }
  const oneKeys = envKeys('ONEAI_API_KEY');
  if (oneKeys.length) {
    list.push({ name: 'oneai', base: ONEAI_BASE, key: oneKeys[0], keys: oneKeys, model: ONEAI_DEFAULT_MODEL, minTimeoutMs: SLOW_TIMEOUT_MS });
  }
  return list;
}

function keyStatus() {
  const has = (n) => !!String(process.env[n] || '').trim();
  const ms = has('MEGASEEK_API_KEY');
  const tr = has('TOKENROUTER_API_KEY');
  const groq = has('GROQ_API_KEY');
  const fm = has('FREEMODEL_API_KEY') || has('FREEMODEL_API_KEY_2');
  const lr = has('LITEROUTER_API_KEY');
  const gonka = ['GONKA_API_KEY', 'GONKA_API_KEY_2', 'GONKA_API_KEY_3', 'GONKA_API_KEY_4', 'GONKA_API_KEY_5'].some(has);
  const orKey = has('OPENROUTER_API_KEY');
  const orModel = has('OPENROUTER_MODEL');
  const inception = has('INCEPTION_API_KEY');
  const oneai = has('ONEAI_API_KEY');
  return {
    ok: true, kind: 'key-status',
    lanes: [
      {
        provider: 'MegaSeek', envVar: 'MEGASEEK_API_KEY', configured: ms,
        model: MEGASEEK_DEFAULT_MODEL, modelEnvVar: 'MEGASEEK_MODEL',
        hint: ms
          ? 'کلید MegaSeek تنظیم شده است.'
          : 'کلید MegaSeek تنظیم نشده — کلید را در Codespaces secrets با نام MEGASEEK_API_KEY بگذار.',
      },
      {
        provider: 'TokenRouter', envVar: 'TOKENROUTER_API_KEY', configured: tr,
        model: TOKENROUTER_MODEL, modelEnvVar: 'TOKENROUTER_MODEL',
        hint: tr
          ? 'کلید TokenRouter تنظیم شده است.'
          : 'کلید TokenRouter تنظیم نشده — کلید را در Codespaces secrets با نام TOKENROUTER_API_KEY بگذار.',
      },
      {
        provider: 'Groq', envVar: 'GROQ_API_KEY', configured: groq,
        model: GROQ_DEFAULT_MODEL, modelEnvVar: 'GROQ_MODEL',
        hint: groq
          ? 'کلید Groq تنظیم شده است.'
          : 'کلید Groq تنظیم نشده — کلید رایگان را از console.groq.com/keys بگیر و در Codespaces secrets با نام GROQ_API_KEY بگذار.',
      },
      {
        provider: 'FreeModel', envVar: 'FREEMODEL_API_KEY', configured: fm,
        model: FREEMODEL_DEFAULT_MODEL, modelEnvVar: 'FREEMODEL_MODEL',
        hint: fm
          ? 'کلید FreeModel تنظیم شده است.'
          : 'کلید FreeModel تنظیم نشده — کلید را در Codespaces secrets با نام FREEMODEL_API_KEY بگذار (کلید دوم: FREEMODEL_API_KEY_2).',
      },
      {
        provider: 'LiteRouter', envVar: 'LITEROUTER_API_KEY', configured: lr,
        model: LITEROUTER_DEFAULT_MODEL, modelEnvVar: 'LITEROUTER_MODEL',
        hint: lr
          ? 'کلید LiteRouter تنظیم شده است.'
          : 'کلید LiteRouter تنظیم نشده — کلید را در Codespaces secrets با نام LITEROUTER_API_KEY بگذار.',
      },
      {
        provider: 'Gonka', envVar: 'GONKA_API_KEY', configured: gonka,
        model: GONKA_DEFAULT_MODEL, modelEnvVar: 'GONKA_MODEL',
        hint: gonka
          ? 'کلید Gonka تنظیم شده است.'
          : 'کلید Gonka تنظیم نشده — کلیدها را در Codespaces secrets با نام‌های GONKA_API_KEY تا GONKA_API_KEY_5 بگذار.',
      },
      {
        provider: 'OpenRouter', envVar: 'OPENROUTER_API_KEY', configured: orKey && orModel,
        model: orModel ? String(process.env.OPENROUTER_MODEL || '').trim() : null, modelEnvVar: 'OPENROUTER_MODEL',
        hint: !orKey
          ? 'کلید OpenRouter تنظیم نشده — کلید را از openrouter.ai/keys بگیر و با نام OPENROUTER_API_KEY بگذار.'
          : !orModel
            ? 'کلید OpenRouter هست ولی مدل تنظیم نشده — یک مدل از openrouter.ai/models را در OPENROUTER_MODEL بگذار (مدل‌های :free رایگان‌اند).'
            : 'کلید و مدل OpenRouter تنظیم شده‌اند.',
      },
      {
        provider: 'Inception', envVar: 'INCEPTION_API_KEY', configured: inception,
        model: INCEPTION_DEFAULT_MODEL, modelEnvVar: 'INCEPTION_MODEL',
        hint: inception
          ? 'کلید Inception تنظیم شده است.'
          : 'کلید Inception تنظیم نشده — کلید mercury را در Codespaces secrets با نام INCEPTION_API_KEY بگذار.',
      },
      {
        provider: 'OneAI', envVar: 'ONEAI_API_KEY', configured: oneai,
        model: ONEAI_DEFAULT_MODEL, modelEnvVar: 'ONEAI_MODEL',
        hint: oneai
          ? 'کلید OneAI تنظیم شده است.'
          : 'کلید OneAI تنظیم نشده — کلید را در Codespaces secrets با نام ONEAI_API_KEY بگذار.',
      },
      {
        // BlockRun: keyless — no env var at all, configured always.
        // envVar/modelEnvVar are null on purpose: there is nothing
        // to set, and missing-keys reporting must never name a
        // BlockRun env var.
        provider: 'BlockRun', envVar: null, configured: true,
        model: 'auto — free list from /models', modelEnvVar: null,
        hint: 'BlockRun بدون کلید است — همیشه فعال؛ مدل‌های رایگان از blockrun.ai/api/v1/models خوانده می‌شوند.',
      },
    ],
  };
}

// One OpenAI-compat chat/completions attempt with a single key.
// Returns { ok, text, model, provider } or { ok:false, error, status,
// provider } — never throws. The key value is never logged or put in
// a URL.
async function callOnce(p, key, messages, opts) {
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs || 45000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${p.base}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: p.model, messages, stream: false, max_tokens: opts.maxTokens || 2000 }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      return { ok: false, error: `${p.name} جواب نداد (HTTP ${res.status})`, status: res.status, provider: p.name };
    }
    let j = {};
    try { j = await res.json(); } catch { return { ok: false, error: `جواب ${p.name} خوانا نبود.`, provider: p.name }; }
    const text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
    if (!String(text).trim()) return { ok: false, error: `${p.name} جواب خالی داد.`, provider: p.name };
    return { ok: true, text: String(text).trim(), model: p.model, provider: p.name };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? `${p.name} timeout شد (${Math.round(timeoutMs / 1000)}s)` : `${p.name} جواب نداد: ${String(err.message || err).slice(0, 120)}`, provider: p.name };
  } finally { clearTimeout(timer); }
}

// One OpenAI-compat chat/completions call on a lane. Tries the lane's
// keys in order — but ONLY when the failure is per-key (401/403/429:
// bad, revoked, or throttled key); a 500, timeout, or empty reply is
// the lane's own failure and does not burn the next key. Returns
// { ok, text, model, provider, keyIndex } or { ok:false, error,
// status, provider } — never throws.
async function callProvider(p, messages, opts = {}) {
  // Floors: a slow lane needs at least minTimeoutMs to answer (the
  // startup probe passes 12 s), and Mercury needs at least
  // minMaxTokens completion tokens to return a visible reply.
  const timeoutMs = Math.max(opts.timeoutMs || 45000, p.minTimeoutMs || 0);
  const maxTokens = Math.max(opts.maxTokens || 0, p.minMaxTokens || 0) || 2000;
  const keys = (p.keys && p.keys.length ? p.keys : [p.key]).filter(Boolean);
  let lastErr = null;
  let keysTried = 0;
  for (let ki = 0; ki < keys.length; ki++) {
    keysTried = ki + 1;
    const r = await callOnce(p, keys[ki], messages, { fetchImpl: opts.fetchImpl, timeoutMs, maxTokens });
    if (r.ok) return { ...r, keyIndex: ki + 1 };
    lastErr = r;
    const rotatable = r.status === 401 || r.status === 403 || r.status === 429;
    if (!rotatable || ki === keys.length - 1) break;
  }
  // Name it honestly: the "every key tried" note appears ONLY when
  // rotation actually exhausted the keys (a 500 tries just the first).
  if (keysTried > 1 && lastErr) {
    lastErr = { ...lastErr, error: `${lastErr.error} — هر ${keysTried} کلید امتحان شد` };
  }
  return lastErr;
}

// Try every configured fallback lane in order (MegaSeek first —
// the user's picked first fallback — then TokenRouter, Groq,
// FreeModel, LiteRouter, Gonka, OpenRouter, Inception, OneAI, and
// Pollinations is tried by the caller, never here). No lane
// configured -> { ok:false, missingKeys:true } naming exactly which
// env vars are missing. A lane that fails is named in `tried`.
// v6.4 speed fix (Hermes slow-fix playbook): opts.budgetMs caps the
// WHOLE serial walk — without it, nine hanging lanes x 30 s each
// stretch one user message past 4 minutes before an honest error.
// When the budget is spent, no NEW lane is started (the lane already
// in flight may overrun by one timeout); the caller still gets the
// full tried list. Default: no budget (callers that need one pass it).
async function aiTextFallback(messages, opts = {}) {
  const startedAt = Date.now();
  const budgetMs = typeof opts.budgetMs === 'number' && opts.budgetMs > 0 ? opts.budgetMs : Infinity;
  const lanes = providers();
  if (!lanes.length) {
    const missing = [];
    if (!String(process.env.MEGASEEK_API_KEY || '').trim()) missing.push('MEGASEEK_API_KEY');
    if (!String(process.env.TOKENROUTER_API_KEY || '').trim()) missing.push('TOKENROUTER_API_KEY');
    if (!String(process.env.GROQ_API_KEY || '').trim()) missing.push('GROQ_API_KEY');
    if (!String(process.env.FREEMODEL_API_KEY || '').trim()) missing.push('FREEMODEL_API_KEY');
    if (!String(process.env.LITEROUTER_API_KEY || '').trim()) missing.push('LITEROUTER_API_KEY');
    if (!String(process.env.GONKA_API_KEY || '').trim()) missing.push('GONKA_API_KEY');
    if (String(process.env.OPENROUTER_API_KEY || '').trim() && !String(process.env.OPENROUTER_MODEL || '').trim()) missing.push('OPENROUTER_MODEL');
    if (!String(process.env.OPENROUTER_API_KEY || '').trim()) missing.push('OPENROUTER_API_KEY');
    if (!String(process.env.INCEPTION_API_KEY || '').trim()) missing.push('INCEPTION_API_KEY');
    if (!String(process.env.ONEAI_API_KEY || '').trim()) missing.push('ONEAI_API_KEY');
    return {
      ok: false, missingKeys: true,
      error: `هیچ مسیر جایگزین هوش مصنوعی‌ای تنظیم نشده — ${missing.join('، ')} خالی است. کلید را در Codespaces secrets بگذار (MegaSeek/TokenRouter از سیو مسیج سوما؛ Groq رایگان از console.groq.com/keys؛ FreeModel/LiteRouter/Gonka/Inception/OneAI از سیو مسیج سوما؛ OpenRouter از openrouter.ai/keys).`,
      missing,
    };
  }
  const tried = [];
  for (const p of lanes) {
    // v6.4 speed fix: never START a new lane once the walk budget is
    // spent — a hanging lane already ate its share.
    if (Date.now() - startedAt >= budgetMs) {
      tried.push('بودجه‌ی زمانی مسیرهای جایگزین تمام شد — بقیه‌ی مسیرها امتحان نشدند');
      break;
    }
    const r = await callProvider(p, messages, opts);
    if (r.ok) return { ...r, tried };
    tried.push(r.error);
  }
  return { ok: false, error: `مسیرهای جایگزین هوش مصنوعی جواب ندادند: ${tried.join('؛ ')}`, tried };
}

// ---------- BlockRun (keyless LAST lane, after Pollinations) ----------

// A /models entry is free only when its input AND output pricing are
// both 0. The shape is read tolerantly (pricing.prompt/completion,
// pricing.input/output, top-level input_price/output_price, or a
// flat price) — an entry with no pricing info at all is NOT free:
// only confirmed-free models are tried, and an empty free list
// falls back to the preference list below.
function blockrunIsFree(m) {
  if (!m || typeof m !== 'object') return false;
  const num = (v) => (typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN));
  const p = m.pricing;
  if (typeof p === 'number') return p === 0;
  if (p && typeof p === 'object') {
    const prompt = num(p.prompt ?? p.input ?? p.input_price);
    const completion = num(p.completion ?? p.output ?? p.output_price);
    if (!Number.isNaN(prompt) && !Number.isNaN(completion)) return prompt === 0 && completion === 0;
  }
  const ip = num(m.input_price ?? m.inputPrice);
  const op = num(m.output_price ?? m.outputPrice);
  if (!Number.isNaN(ip) && !Number.isNaN(op)) return ip === 0 && op === 0;
  if (typeof m.price === 'number') return m.price === 0;
  return false;
}

// Sort free model ids by the preference order; models outside the
// preference list go after it, in /models order (stable sort keeps
// their relative order).
function sortBlockrunModels(ids) {
  const rank = (id) => { const i = BLOCKRUN_PREFERENCE.indexOf(id); return i === -1 ? BLOCKRUN_PREFERENCE.length : i; };
  return [...ids].sort((a, b) => rank(a) - rank(b));
}

// The /models list is cached for 10 minutes: every fallthrough
// re-fetching it would add a round trip per call. opts.models
// overrides the list (tests). On any fetch failure, or when the
// live list holds no free model, the preference list is used as-is.
let blockrunModelCache = { at: 0, models: null };
function resetBlockrunModelCache() { blockrunModelCache = { at: 0, models: null }; }
async function blockrunModels(fetchImpl, opts = {}) {
  if (opts.models && opts.models.length) return sortBlockrunModels(opts.models);
  const now = Date.now();
  if (blockrunModelCache.models && now - blockrunModelCache.at < BLOCKRUN_MODELS_TTL_MS) return blockrunModelCache.models;
  try {
    const impl = fetchImpl || fetch;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.modelsTimeoutMs || 30000);
    let res;
    try { res = await impl(`${BLOCKRUN_BASE}/models`, { signal: ctrl.signal }); }
    finally { clearTimeout(timer); }
    if (res && res.ok) {
      const j = await res.json();
      const list = Array.isArray(j && j.data) ? j.data : [];
      const free = list.filter(blockrunIsFree).map((m) => String((m && m.id) || '')).filter(Boolean);
      if (free.length) {
        const sorted = sortBlockrunModels(free);
        blockrunModelCache = { at: now, models: sorted };
        return sorted;
      }
    }
  } catch { /* fall through to the preference list */ }
  return [...BLOCKRUN_PREFERENCE];
}

function bodyHasFreeModelFailed(j) {
  try { return JSON.stringify(j || '').includes('FREE_MODEL_FAILED'); } catch { return false; }
}

// One BlockRun chat/completions attempt with one model. NO
// Authorization header — the lane is keyless. Returns { ok, text,
// model, provider } (model is the ACTUAL model that answered — the
// gateway may substitute another one) or { ok:false, error,
// provider } with freeModelFailed / rateLimited flags the caller
// acts on. Never throws.
async function blockrunCallOnce(model, messages, opts) {
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs || 45000;
  const maxTokens = Math.max(opts.maxTokens || 0, BLOCKRUN_MAX_TOKENS);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${BLOCKRUN_BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: false, max_tokens: maxTokens }),
      signal: ctrl.signal,
    });
    let j = {};
    try { j = await res.json(); } catch { j = {}; }
    if (bodyHasFreeModelFailed(j)) {
      return { ok: false, freeModelFailed: true, error: `BlockRun ظرفیت رایگان مدل ${model} فعلاً تمام شده است.`, provider: 'blockrun', status: res.status };
    }
    if (res.status === 429) {
      return { ok: false, rateLimited: true, error: 'BlockRun محدودیت نرخ (429) — چند دقیقه صبر کن.', provider: 'blockrun', status: 429 };
    }
    if (!res.ok) {
      return { ok: false, error: `BlockRun جواب نداد (HTTP ${res.status})`, provider: 'blockrun', status: res.status };
    }
    const text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
    if (!String(text).trim()) return { ok: false, error: `BlockRun جواب خالی داد (${model}).`, provider: 'blockrun' };
    return { ok: true, text: String(text).trim(), model: (j && j.model) || model, requestedModel: model, provider: 'blockrun' };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? `BlockRun timeout شد (${Math.round(timeoutMs / 1000)}s)` : `BlockRun جواب نداد: ${String(err.message || err).slice(0, 120)}`, provider: 'blockrun' };
  } finally { clearTimeout(timer); }
}

// BlockRun — the LAST fallback lane (after Pollinations). Keyless:
// no key, no env var, no secret. Tries the live free-model list in
// preference order. A FREE_MODEL_FAILED answer retries the SAME
// model once, then moves to the next model. A 429 is a per-IP rate
// limit — back off immediately: no retry, no next model. Other
// failures move to the next model. In probe mode (opts.probe) only
// the first model is tried once, so a flaky free capacity cannot
// stretch the startup probe. Returns { ok, text, model, provider }
// or { ok:false, error, provider } — never throws.
async function blockrunText(messages, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.probe ? (opts.timeoutMs || 12000) : Math.max(opts.timeoutMs || 45000, SLOW_TIMEOUT_MS);
  const models = await blockrunModels(fetchImpl, opts);
  const tried = opts.probe ? models.slice(0, 1) : models.slice(0, opts.maxModels || models.length);
  let lastErr = null;
  for (const model of tried) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await blockrunCallOnce(model, messages, { fetchImpl, timeoutMs, maxTokens: opts.maxTokens });
      if (r.ok) return { ...r, triedModels: tried };
      lastErr = r;
      if (r.rateLimited) return { ...r, triedModels: tried };
      if (r.freeModelFailed && attempt === 0 && !opts.probe) continue;
      break;
    }
  }
  return { ok: false, error: lastErr ? lastErr.error : 'BlockRun جواب نداد.', provider: 'blockrun', triedModels: tried };
}

module.exports = {
  providers, keyStatus, callProvider, aiTextFallback,
  blockrunText, blockrunModels, resetBlockrunModelCache,
  TOKENROUTER_BASE, TOKENROUTER_MODEL, GROQ_BASE, OPENROUTER_BASE, GROQ_DEFAULT_MODEL,
  FREEMODEL_BASE, FREEMODEL_DEFAULT_MODEL, LITEROUTER_BASE, LITEROUTER_DEFAULT_MODEL,
  GONKA_BASE, GONKA_DEFAULT_MODEL, INCEPTION_BASE, INCEPTION_DEFAULT_MODEL,
  ONEAI_BASE, ONEAI_DEFAULT_MODEL, MEGASEEK_BASE, MEGASEEK_DEFAULT_MODEL, BLOCKRUN_BASE, BLOCKRUN_PREFERENCE, BLOCKRUN_MAX_TOKENS,
};
