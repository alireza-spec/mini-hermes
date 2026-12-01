// translate.js — Mini-Hermes v6.4 translation lanes (API inventory pass,
// 2026-12-02, code only — box OFF, no push).
//
// GAP IT CLOSES: `translation-general` was AI-only — without a Gemini
// key it refused outright. The chain below keeps AI first (best
// quality) and adds two real fallbacks so a translation still happens:
//
//   1. AI (Gemini via ai.js, or the injected ctx.ai) — best quality.
//   2. DeepL API Free (DEEPL_API_KEY, env only) — 500,000 chars/month
//      free; key ends `:fx` -> api-free.deepl.com, else api.deepl.com;
//      POST /v2/translate, header `Authorization: DeepL-Auth-Key <key>`,
//      response translations[0].text. Verified from DeepL docs
//      2026-12-02 (search). DeepL has NO Persian (FA) in its supported
//      target list, so fa/ar targets skip DeepL honestly instead of
//      burning quota on a 400.
//   3. MyMemory (FREE, NO KEY) — GET
//      https://api.mymemory.translated.net/get?q=...&langpair=src|tgt
//      responseData.translatedText; q capped at 500 bytes per request,
//      anonymous 5,000 chars/day (shared-IP quota — PROVEN 2026-12-02
//      from this VM: HTTP 200 body with responseStatus 429
//      "YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY", so the
//      client detects that warning text and reports the quota plainly
//      instead of delivering it as a translation).
//
// APPROVAL GATE (user order 2026-12-02 00:20): translation is READ-ONLY
// — it sends text to a translation service and returns text; it changes
// nothing, spends nothing (all three lanes are free at these volumes),
// and needs NO approval. See docs/api-inventory.md for the gate rule.
//
// HONESTY: every lane returns { ok } or { ok:false, error } naming the
// lane; the chain reports which lane answered. A quota/429 answer is
// never delivered as a translation. Keys are NEVER logged, never in a
// URL (DeepL key goes in the header only).
// No new installs (0 MB): node built-ins + fetch only.
'use strict';

const MYMEMORY_BASE = (process.env.TRANSLATE_MYMEMORY_BASE || 'https://api.mymemory.translated.net').replace(/\/$/, '');
const DEEPL_FREE_BASE = (process.env.TRANSLATE_DEEPL_FREE_BASE || 'https://api-free.deepl.com').replace(/\/$/, '');
const DEEPL_PRO_BASE = (process.env.TRANSLATE_DEEPL_PRO_BASE || 'https://api.deepl.com').replace(/\/$/, '');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// DeepL supported targets (from DeepL's published target list,
// 2026-12-02): NO Persian (FA) and NO Arabic (AR). Anything else in
// this set is attempted; anything outside it skips DeepL with a note.
const DEEPL_TARGETS = new Set([
  'BG', 'CS', 'DA', 'DE', 'EL', 'EN', 'EN-GB', 'EN-US', 'ES', 'ET', 'FI',
  'FR', 'HU', 'ID', 'IT', 'JA', 'KO', 'LT', 'LV', 'NB', 'NL', 'PL',
  'PT', 'PT-BR', 'PT-PT', 'RO', 'RU', 'SK', 'SL', 'SV', 'TR', 'UK', 'ZH',
]);

// Persian / English names + ISO codes -> MyMemory/DeepL codes.
// MyMemory wants lowercase ISO (fa, en); DeepL wants UPPERCASE.
const LANG_ALIASES = {
  fa: 'fa', farsi: 'fa', 'فارسی': 'fa', persian: 'fa', 'پرشین': 'fa',
  en: 'en', english: 'en', 'انگلیسی': 'en',
  ar: 'ar', arabic: 'ar', 'عربی': 'ar',
  fr: 'fr', french: 'fr', 'فرانسوی': 'fr',
  de: 'de', german: 'de', 'آلمانی': 'de',
  es: 'es', spanish: 'es', 'اسپانیایی': 'es',
  it: 'it', italian: 'it', 'ایتالیایی': 'it',
  ru: 'ru', russian: 'ru', 'روسی': 'ru',
  tr: 'tr', turkish: 'tr', 'ترکی': 'tr',
  zh: 'zh', chinese: 'zh', 'چینی': 'zh',
  ja: 'ja', japanese: 'ja', 'ژاپنی': 'ja',
  ko: 'ko', korean: 'ko', 'کره‌ای': 'ko',
  hi: 'hi', hindi: 'hi', 'هندی': 'hi',
  pt: 'pt', portuguese: 'pt', 'پرتغالی': 'pt',
  nl: 'nl', dutch: 'nl', 'هلندی': 'nl',
  sv: 'sv', swedish: 'sv', 'سوئدی': 'sv',
  uk: 'uk', ukrainian: 'uk', 'اوکراینی': 'uk',
  pl: 'pl', polish: 'pl', 'لهستانی': 'pl',
};

function resolveLang(raw, fallback) {
  const t = String(raw || '').trim().toLowerCase();
  if (!t) return fallback || 'fa';
  if (LANG_ALIASES[t]) return LANG_ALIASES[t];
  if (/^[a-z]{2}(-[a-z]{2})?$/.test(t)) return t.slice(0, 2);
  return fallback || 'fa';
}

function deeplKey() {
  return String(process.env.DEEPL_API_KEY || '').trim();
}

function deeplBaseFor(key) {
  return key.endsWith(':fx') ? DEEPL_FREE_BASE : DEEPL_PRO_BASE;
}

// --- MyMemory (free, no key) ---------------------------------------------
// One GET per chunk (q <= 500 bytes). responseStatus 200 + a real
// translatedText wins; responseStatus 429 (or the quota warning text
// inside translatedText) is a quota refusal, never a translation.
async function mymemoryChunk(text, source, target, fetchImpl, timeoutMs) {
  const run = fetchImpl || fetch;
  const params = new URLSearchParams({ q: text, langpair: `${source}|${target}` });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 20000);
  try {
    const res = await run(`${MYMEMORY_BASE}/get?${params.toString()}`, {
      headers: { 'user-agent': UA, accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (!res.ok) return { ok: false, error: `MyMemory جواب نداد (HTTP ${res.status}).`, status: res.status };
    let j = {};
    try { j = await res.json(); } catch { return { ok: false, error: 'جواب MyMemory خوانا نبود.', source: 'MyMemory' }; }
    const translated = j.responseData && j.responseData.translatedText;
    if (j.responseStatus === 429 || /USED ALL AVAILABLE FREE TRANSLATIONS/i.test(String(translated || ''))) {
      return { ok: false, quota: true, error: 'سهمیه‌ی رایگان روزانه‌ی MyMemory برای این IP تمام شده (۵٬۰۰۰ حرف در روز)؛ فردا دوباره بگو یا کلید DeepL را بگذار.', source: 'MyMemory' };
    }
    if (j.responseStatus !== 200 || !translated || !String(translated).trim()) {
      return { ok: false, error: `MyMemory ترجمه‌ای برنگرداند (وضعیت ${j.responseStatus || 'نامشخص'}).`, source: 'MyMemory' };
    }
    return { ok: true, text: String(translated).trim(), source: 'MyMemory' };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'MyMemory timeout شد.' : `MyMemory جواب نداد: ${String(err.message || err).slice(0, 120)}`, source: 'MyMemory' };
  } finally { clearTimeout(timer); }
}

// Split into <= 450-byte chunks at a sentence/space boundary so no
// request exceeds MyMemory's 500-byte q limit. Persian chars are
// 2 bytes in UTF-8, so the byte count — not the char count — is the
// limit that matters.
function splitChunks(text, maxBytes = 450) {
  const chunks = [];
  let rest = String(text || '');
  while (rest.length) {
    if (Buffer.byteLength(rest, 'utf8') <= maxBytes) { chunks.push(rest); break; }
    let cut = rest.slice(0, Math.floor(maxBytes / 2));
    const boundary = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('؟ '), cut.lastIndexOf('! '), cut.lastIndexOf(' '));
    if (boundary > 20) cut = cut.slice(0, boundary + 1);
    chunks.push(cut.trim());
    rest = rest.slice(cut.length).trim();
    if (!cut.trim()) { chunks.push(rest.slice(0, 100)); rest = rest.slice(100); }
  }
  return chunks.filter(Boolean);
}

async function mymemoryTranslate(text, source, target, fetchImpl, opts = {}) {
  const t = String(text || '').trim();
  if (!t) return { ok: false, error: 'متنی برای ترجمه نیست.', source: 'MyMemory' };
  if (Buffer.byteLength(t, 'utf8') > 4000) {
    return { ok: false, error: 'متن بیشتر از ۴٬۰۰۰ بایت است؛ ترجمه‌ی رایگان MyMemory برای متن‌های کوتاه است — متن را کوتاه‌تر بفرست.', source: 'MyMemory' };
  }
  const src = source === 'auto' ? 'auto' : resolveLang(source, 'auto');
  const tgt = resolveLang(target, 'fa');
  const parts = [];
  for (const chunk of splitChunks(t)) {
    const r = await mymemoryChunk(chunk, src, tgt, fetchImpl, opts.timeoutMs);
    if (!r.ok) return r;
    parts.push(r.text);
  }
  return { ok: true, kind: 'translation', translation: parts.join(' '), source: 'MyMemory', target: tgt, chunks: parts.length };
}

// --- DeepL (keyed, free tier 500k chars/month) ---------------------------
// POST JSON { text: [..], target_lang } with the DeepL-Auth-Key header
// (never a query param — DeepL rejects auth_key in query/body with 403
// since 2025-11-01). 403 = key/host mismatch (a :fx key sent to the Pro
// host, or vice versa); 456 = monthly quota exceeded.
async function deeplTranslate(text, source, target, fetchImpl, opts = {}) {
  const key = deeplKey();
  if (!key) {
    return { ok: false, missingKey: true, error: 'کلید DeepL تنظیم نشده (DEEPL_API_KEY)؛ ترجمه با DeepL ممکن نیست — کلید رایگان را از developers.deepl.com بگیر (۵۰۰٬۰۰۰ حرف در ماه، رایگان) و در Codespaces secrets با نام DEEPL_API_KEY بگذار.', source: 'DeepL' };
  }
  const t = String(text || '').trim();
  if (!t) return { ok: false, error: 'متنی برای ترجمه نیست.', source: 'DeepL' };
  const tgtUpper = resolveLang(target, 'fa').toUpperCase();
  if (!DEEPL_TARGETS.has(tgtUpper) && tgtUpper !== 'EN') {
    return { ok: false, unsupported: true, error: `DeepL زبان «${tgtUpper}» را پشتیبانی نمی‌کند (فارسی و عربی در فهرست DeepL نیستند)؛ برای این زبان از هوش مصنوعی یا MyMemory استفاده می‌شود.`, source: 'DeepL' };
  }
  const targetLang = tgtUpper === 'EN' ? 'EN-US' : tgtUpper;
  const run = fetchImpl || fetch;
  const body = { text: [t], target_lang: targetLang };
  const src = source && source !== 'auto' ? resolveLang(source, '').toUpperCase() : '';
  if (src && DEEPL_TARGETS.has(src)) body.source_lang = src;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 30000);
  try {
    const res = await run(`${deeplBaseFor(key)}/v2/translate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `DeepL-Auth-Key ${key}`, 'user-agent': UA },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (res.status === 403) {
      return { ok: false, error: 'DeepL کلید را رد کرد (۴۰۳) — کلید با هاست نمی‌خواند: کلید رایگان (پایان‌یافته با :fx) باید به api-free.deepl.com برود؛ کلید را چک کن.', source: 'DeepL' };
    }
    if (res.status === 456) {
      return { ok: false, quota: true, error: 'سهمیه‌ی ماهانه‌ی DeepL تمام شده (۴۵۶)؛ ماه بعد دوباره بگو یا از MyMemory استفاده کن.', source: 'DeepL' };
    }
    if (!res.ok) return { ok: false, error: `DeepL جواب نداد (HTTP ${res.status}).`, source: 'DeepL' };
    let j = {};
    try { j = await res.json(); } catch { return { ok: false, error: 'جواب DeepL خوانا نبود.', source: 'DeepL' }; }
    const out = j.translations && j.translations[0] && j.translations[0].text;
    if (!out || !String(out).trim()) return { ok: false, error: 'DeepL ترجمه‌ای برنگرداند.', source: 'DeepL' };
    return { ok: true, kind: 'translation', translation: String(out).trim(), source: 'DeepL', target: tgtUpper };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'DeepL timeout شد.' : `DeepL جواب نداد: ${String(err.message || err).slice(0, 120)}`, source: 'DeepL' };
  } finally { clearTimeout(timer); }
}

function deeplStatus() {
  const configured = deeplKey().length > 0;
  return {
    ok: true, kind: 'key-status', source: 'DeepL', configured,
    envVar: 'DEEPL_API_KEY',
    hint: configured
      ? 'کلید DeepL تنظیم شده است (۵۰۰٬۰۰۰ حرف در ماه، رایگان).'
      : 'کلید DeepL تنظیم نشده — آن را در Codespaces secrets با نام DEEPL_API_KEY بگذار (کلید رایگان از developers.deepl.com، پایان‌یافته با :fx).',
  };
}

// --- Full chain: AI -> DeepL (keyed) -> MyMemory (no key) ----------------
// aiFn: (messages, opts) => { ok, text } — the injected ctx.ai or
// ai.js aiText. When every lane fails, the error names each lane that
// was tried and why, never a guessed translation.
async function translateText(text, opts = {}) {
  const t = String(text || '').trim();
  if (!t) return { ok: false, error: 'متن ترجمه را بگو.' };
  const target = resolveLang(opts.target || opts.lang || 'fa', 'fa');
  const targetFa = opts.targetFa || (target === 'fa' ? 'فارسی' : target === 'en' ? 'انگلیسی' : target);
  const source = opts.source || 'auto';
  const fetchImpl = opts.fetchImpl || fetch;
  const tried = [];

  if (opts.aiFn) {
    const r = await opts.aiFn(
      [{ role: 'user', content: `این متن را به ${targetFa} ترجمه کن؛ فقط ترجمه را برگردان، بدون توضیح اضافه:\n\n${t}` }],
      { maxTokens: 2000, timeoutMs: opts.timeoutMs },
    );
    if (r.ok && String(r.text || '').trim()) {
      return { ok: true, kind: 'translation', translation: String(r.text).trim(), source: 'AI', model: r.model || null, target };
    }
    tried.push(`AI: ${r.error || 'جواب نداد'}`);
  } else {
    tried.push('AI: کلید هوش مصنوعی نیست');
  }

  const dl = await deeplTranslate(t, source, target, fetchImpl, opts);
  if (dl.ok) return { ...dl, tried };
  tried.push(`DeepL: ${dl.error || 'جواب نداد'}`);

  const mm = await mymemoryTranslate(t, source, target, fetchImpl, opts);
  if (mm.ok) return { ...mm, tried };
  tried.push(`MyMemory: ${mm.error || 'جواب نداد'}`);

  return {
    ok: false,
    error: `ترجمه نشد — ${tried.join('؛ ')}`,
    source: 'AI + DeepL + MyMemory',
    tried,
  };
}

module.exports = {
  MYMEMORY_BASE, DEEPL_FREE_BASE, DEEPL_PRO_BASE, DEEPL_TARGETS,
  resolveLang, deeplKey, deeplStatus,
  mymemoryTranslate, deeplTranslate, translateText, splitChunks,
};
