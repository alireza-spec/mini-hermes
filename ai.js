// ai.js — Mini-Hermes v5 standalone AI text lane for skills use.
//
// Standalone on purpose: server.js keeps its own streaming lane
// (geminiStreamBody) untouched — this module is the small,
// non-streaming aiText() that skills.js calls. Skills use
// ctx.ai when the caller injects one, else require('./ai').aiText.
//
// Keys come ONLY from env (GEMINI_API_KEY, GEMINI_API_KEY_2).
// Lane order (v4.1 probe evidence, 2026-12-01): strongest flash
// first, lite LAST — gemini-2.5-flash is 404-dead and must never
// be a lane. 45 s first-byte timeout per attempt; every model x key
// lane is tried before failing. Keys are NEVER logged.
'use strict';

const aifallback = require('./aifallback'); // v6.4: eight keyed fallback lanes (TokenRouter/Groq/FreeModel/LiteRouter/Gonka/OpenRouter/Inception/OneAI, env keys only) + keyless BlockRun LAST (after Pollinations)

const LANES = ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite'];
const BASE_URL = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai').replace(/\/$/, '');
// Last-resort text lanes (v6.3, beyond the original): Pollinations
// text API — free, NO key, proven reachable from this VM 2026-12-01
// (GET https://text.pollinations.ai/pong -> HTTP 200). It is tried
// ONLY after every Gemini lane AND every aifallback lane exhausts,
// and only for plain text (no vision, no tools). BlockRun
// (blockrun.ai, keyless, v6.4) is tried after Pollinations — it is
// the LAST lane. CosmoX and LLM.kiwi are NOT lanes here — both were
// probed dead 2026-12-01 (CosmoX probe: no model answer; kiwi: 403
// from the codespace network).
const POLL_TEXT_BASE = (process.env.POLL_TEXT_BASE || 'https://text.pollinations.ai').replace(/\/$/, '');

async function pollinationsText(messages, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const prompt = (messages || [])
    .map((m) => (m && m.role === 'system' ? `System: ${m.content}` : String((m && m.content) || '')))
    .join('\n\n').trim();
  if (!prompt) return { ok: false, error: 'پیامی برای Pollinations نیست.' };
  const timeoutMs = opts.timeoutMs || 60000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${POLL_TEXT_BASE}/${encodeURIComponent(prompt)}`, {
      headers: { 'user-agent': 'Mozilla/5.0' },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, error: `Pollinations جواب نداد (HTTP ${res.status})` };
    const text = String(await res.text()).trim();
    if (!text) return { ok: false, error: 'Pollinations جواب خالی داد.' };
    return { ok: true, text, model: 'pollinations-text', lane: 'pollinations' };
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: err && err.name === 'AbortError' ? `Pollinations timeout شد (${Math.round(timeoutMs / 1000)}s)` : String((err && err.message) || err) };
  }
}

// Lane-health probe entry for the last-resort lane: { lane, ok, ms,
// detail }. Used by readiness.js and by the test suite; it sends the
// same 'pong' probe that verified the lane live on 2026-12-01.
async function probePollinationsText(fetchImpl = fetch) {
  const started = Date.now();
  const r = await pollinationsText([{ role: 'user', content: 'pong' }], { fetchImpl, timeoutMs: 30000 });
  return { lane: 'pollinations-text', ok: r.ok, ms: Date.now() - started, detail: r.ok ? String(r.text).slice(0, 80) : r.error };
}

function keys() {
  return [process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEY_2].filter(Boolean);
}

function aiAvailable() {
  return keys().length > 0;
}

// messages: [{ role: 'user'|'system', content: '...' }]
// opts: { fetchImpl, model, maxTokens, timeoutMs }
// Returns { ok:true, text, model, keyIndex } or { ok:false, error }.
async function aiText(messages, opts = {}) {
  const ks = keys();
  if (!ks.length) {
    return { ok: false, error: 'کلید هوش مصنوعی تنظیم نشده (GEMINI_API_KEY)؛ ترجمه/خلاصه با AI ممکن نیست.' };
  }
  const fetchImpl = opts.fetchImpl || fetch;
  const models = opts.model ? [opts.model] : LANES;
  const timeoutMs = opts.timeoutMs || 45000;
  let lastErr = '';
  for (const model of models) {
    for (let ki = 0; ki < ks.length; ki++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetchImpl(`${BASE_URL}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${ks[ki]}` },
          body: JSON.stringify({ model, messages, stream: false, max_tokens: opts.maxTokens || 2000 }),
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (!res.ok) { lastErr = `HTTP ${res.status} (${model})`; continue; }
        const j = await res.json();
        const text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
        if (!String(text).trim()) { lastErr = `جواب خالی (${model})`; continue; }
        return { ok: true, text: String(text).trim(), model, keyIndex: ki + 1 };
      } catch (err) {
        clearTimeout(timer);
        lastErr = err && err.name === 'AbortError' ? `timeout ${Math.round(timeoutMs / 1000)}s (${model})` : String((err && err.message) || err);
      }
    }
  }
  // v6.4: non-Gemini fallback lanes (MegaSeek first — the user's
  // picked first fallback — then TokenRouter, Groq, FreeModel,
  // LiteRouter, Gonka, OpenRouter, Inception, OneAI) — only after
  // every Gemini lane exhausts. A real MegaSeek answer beats the weak
  // Pollinations last resort.
  const fb = await aifallback.aiTextFallback(messages, { fetchImpl, timeoutMs });
  if (fb.ok) {
    return { ok: true, text: fb.text, model: fb.model, keyIndex: 0, lane: fb.provider, fallback: true };
  }
  const fbErr = fb.error || '';
  // Pollinations text (no key) — only after every Gemini lane AND
  // every fallback lane exhausted. A short, honest answer beats
  // silence. BlockRun (keyless) is tried after it — it is the LAST lane.
  const poll = await pollinationsText(messages, { fetchImpl, timeoutMs: Math.min(timeoutMs, 60000) });
  if (poll.ok) {
    return { ok: true, text: poll.text, model: 'pollinations-text', keyIndex: 0, lane: 'pollinations', fallback: true };
  }
  const br = await aifallback.blockrunText(messages, { fetchImpl, timeoutMs });
  if (br.ok) {
    return { ok: true, text: br.text, model: br.model, keyIndex: 0, lane: 'blockrun', fallback: true };
  }
  return { ok: false, error: `هوش مصنوعی جواب نداد: ${lastErr} — همه‌ی مسیرها خاموش‌اند (Gemini جواب نداد؛ مسیرهای جایگزین هم نشد: ${fbErr}؛ Pollinations هم نشد: ${poll.error}؛ BlockRun هم نشد: ${br.error}).` };
}

// Vision lane (v6): one image + one question through the same Gemini
// lanes as aiText (OpenAI-compat chat completions with an image_url
// part). Keys come ONLY from env, same as aiText. The image is read
// from disk by the caller and passed as base64; nothing is logged.
// Returns { ok:true, text, model } or { ok:false, error }.
async function aiVisionImage(imageBase64, prompt, opts = {}) {
  const ks = keys();
  if (!ks.length) {
    return { ok: false, error: 'کلید هوش مصنوعی تنظیم نشده (GEMINI_API_KEY)؛ تشخیص از روی عکس ممکن نیست.' };
  }
  const b64 = String(imageBase64 || '').trim();
  if (!b64) return { ok: false, error: 'عکس را بده (فایل خوانده نشد).' };
  const mime = String(opts.mime || 'image/jpeg');
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs || 45000;
  const models = opts.model ? [opts.model] : LANES;
  let lastErr = '';
  for (const model of models) {
    for (let ki = 0; ki < ks.length; ki++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetchImpl(`${BASE_URL}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${ks[ki]}` },
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: [
              { type: 'text', text: String(prompt || 'این عکس را توصیف کن.') },
              { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } },
            ] }],
            stream: false, max_tokens: opts.maxTokens || 1500,
          }),
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (!res.ok) { lastErr = `HTTP ${res.status} (${model})`; continue; }
        const j = await res.json();
        const text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
        if (!String(text).trim()) { lastErr = `جواب خالی (${model})`; continue; }
        return { ok: true, text: String(text).trim(), model, keyIndex: ki + 1 };
      } catch (err) {
        clearTimeout(timer);
        lastErr = err && err.name === 'AbortError' ? `timeout ${Math.round(timeoutMs / 1000)}s (${model})` : String((err && err.message) || err);
      }
    }
  }
  return { ok: false, error: `تشخیص از روی عکس جواب نداد: ${lastErr}` };
}

module.exports = { aiText, aiAvailable, LANES, aiVisionImage, pollinationsText, probePollinationsText, POLL_TEXT_BASE };
