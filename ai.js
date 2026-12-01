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

const LANES = ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite'];
const BASE_URL = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai').replace(/\/$/, '');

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
  return { ok: false, error: `هوش مصنوعی جواب نداد: ${lastErr}` };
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

module.exports = { aiText, aiAvailable, LANES, aiVisionImage };
