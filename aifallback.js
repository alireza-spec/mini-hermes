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
// LANES (TokenRouter first — the user's picked fallback, 2026-12-02):
//   - TokenRouter: POST https://api.tokenrouter.com/v1/chat/completions,
//     Bearer TOKENROUTER_API_KEY, model deepseek/deepseek-v4.1-flash-1017-free
//     (free DeepSeek lane; key in Codespaces secrets as TOKENROUTER_API_KEY,
//     from Soma's Saved Messages 27 Nov 2026). Wired 2026-12-02 into
//     ai.js aiText() and the server.js chat path, after every Gemini
//     lane and before the Pollinations last resort.
//   - Groq: POST https://api.groq.com/openai/v1/chat/completions,
//     Bearer GROQ_API_KEY, model GROQ_MODEL (default
//     llama-3.3-70b-versatile — quality pick; llama-3.1-8b-instant is
//     the fast pick). Free tier, no card (console.groq.com/keys).
//   - OpenRouter: POST https://openrouter.ai/api/v1/chat/completions,
//     Bearer OPENROUTER_API_KEY, model OPENROUTER_MODEL — NO hardcoded
//     default: OpenRouter model ids (incl. :free ones) rotate, so a
//     guessed default would be a lie. The lane is skipped with an
//     honest "model not set" until OPENROUTER_MODEL names one from
//     openrouter.ai/models.
//
// NOT WIRED HERE (recorded in docs/api-inventory.md, pending):
// Inception/Mercury and Kimi/NVIDIA NIM — both worked on the original
// box, but their current base URL + model id were NOT verifiable from
// this VM, so no client was guessed. CosmoX + LLM.kiwi stay unwired:
// both probed dead 2026-12-01 (CosmoX: no model answer; kiwi: 403).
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
const GROQ_DEFAULT_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';

function providers() {
  const list = [];
  // TokenRouter first — the user's picked fallback lane (2026-12-02).
  const trKey = String(process.env.TOKENROUTER_API_KEY || '').trim();
  if (trKey) {
    list.push({ name: 'tokenrouter', base: TOKENROUTER_BASE, key: trKey, model: TOKENROUTER_MODEL });
  }
  const groqKey = String(process.env.GROQ_API_KEY || '').trim();
  if (groqKey) {
    list.push({ name: 'groq', base: GROQ_BASE, key: groqKey, model: GROQ_DEFAULT_MODEL });
  }
  const orKey = String(process.env.OPENROUTER_API_KEY || '').trim();
  const orModel = String(process.env.OPENROUTER_MODEL || '').trim();
  if (orKey && orModel) {
    list.push({ name: 'openrouter', base: OPENROUTER_BASE, key: orKey, model: orModel });
  }
  return list;
}

function keyStatus() {
  const tr = !!String(process.env.TOKENROUTER_API_KEY || '').trim();
  const groq = !!String(process.env.GROQ_API_KEY || '').trim();
  const orKey = !!String(process.env.OPENROUTER_API_KEY || '').trim();
  const orModel = !!String(process.env.OPENROUTER_MODEL || '').trim();
  return {
    ok: true, kind: 'key-status',
    lanes: [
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
        provider: 'OpenRouter', envVar: 'OPENROUTER_API_KEY', configured: orKey && orModel,
        model: orModel || null, modelEnvVar: 'OPENROUTER_MODEL',
        hint: !orKey
          ? 'کلید OpenRouter تنظیم نشده — کلید را از openrouter.ai/keys بگیر و با نام OPENROUTER_API_KEY بگذار.'
          : !orModel
            ? 'کلید OpenRouter هست ولی مدل تنظیم نشده — یک مدل از openrouter.ai/models را در OPENROUTER_MODEL بگذار (مدل‌های :free رایگان‌اند).'
            : 'کلید و مدل OpenRouter تنظیم شده‌اند.',
      },
    ],
  };
}

// One OpenAI-compat chat/completions call. Returns { ok, text, model,
// provider } or { ok:false, error } — never throws.
async function callProvider(p, messages, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs || 45000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${p.base}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${p.key}` },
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

// Try every configured fallback lane in order (TokenRouter first —
// the user's picked fallback — then Groq, then OpenRouter).
// No lane configured -> { ok:false, missingKeys:true } naming exactly
// which env vars are missing. A lane that fails is named in `tried`.
async function aiTextFallback(messages, opts = {}) {
  const lanes = providers();
  if (!lanes.length) {
    const missing = [];
    if (!String(process.env.TOKENROUTER_API_KEY || '').trim()) missing.push('TOKENROUTER_API_KEY');
    if (!String(process.env.GROQ_API_KEY || '').trim()) missing.push('GROQ_API_KEY');
    if (!String(process.env.OPENROUTER_API_KEY || '').trim()) missing.push('OPENROUTER_API_KEY');
    if (String(process.env.OPENROUTER_API_KEY || '').trim() && !String(process.env.OPENROUTER_MODEL || '').trim()) missing.push('OPENROUTER_MODEL');
    return {
      ok: false, missingKeys: true,
      error: `هیچ مسیر جایگزین هوش مصنوعی‌ای تنظیم نشده — ${missing.join('، ')} خالی است. کلید را در Codespaces secrets بگذار (TokenRouter از سیو مسیج سوما؛ Groq رایگان از console.groq.com/keys؛ OpenRouter از openrouter.ai/keys).`,
      missing,
    };
  }
  const tried = [];
  for (const p of lanes) {
    const r = await callProvider(p, messages, opts);
    if (r.ok) return { ...r, tried };
    tried.push(r.error);
  }
  return { ok: false, error: `مسیرهای جایگزین هوش مصنوعی جواب ندادند: ${tried.join('؛ ')}`, tried };
}

module.exports = { providers, keyStatus, callProvider, aiTextFallback, TOKENROUTER_BASE, TOKENROUTER_MODEL, GROQ_BASE, OPENROUTER_BASE, GROQ_DEFAULT_MODEL };
