'use strict';
// movies.js — Mini-Hermes v6.1: pure movie-search helpers.
//
// The /movie flow is conversational, not one-shot (user phone test
// 2026-12-01 23:31): after the bot shows results for «گزارش», the
// user refines them in chat — «فیلم ایرانیه»، «مال سال ۱۳۵۶»، «اون» —
// and the bot must refine the STORED results, never start a fresh
// search for the literal words (which answered ««ایرانیه» در TMDB
// پیدا نشد»). It must also never answer the bare give-up line
// («نمی‌فهمم منظورت چیه») while a context is active — it asks a
// SPECIFIC question naming the context instead.
//
// Pure functions only: no Telegram, no network, no state. server.js
// owns the last-search map and the TMDB calls; knowledge.js owns the
// fetch (tmdbSearchMovie applies filterRank there).

const dates = require('./dates');

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function faDigitsToEn(s) {
  return String(s || '')
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
}

// ZWNJ-insensitive, punctuation-tolerant normalization for matching
// user phrases ("می‌کنم" == "میکنم", trailing ؟ ! . ، ignored).
function normalizeFa(s) {
  return String(s || '').replace(/[\u200c\u200d]/g, '').replace(/[؟?!.،,;:\s]+$/g, '').trim();
}

// Title normalization for matching/dedup: lowercased, digits unified,
// punctuation collapsed to spaces.
function normalizeTitle(s) {
  return faDigitsToEn(String(s || '')).toLowerCase()
    .replace(/[\u200c\u200d]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Jalali year -> Gregorian year of Farvardin 1 of that year
// (1356 -> 1977, via dates.js — the same algorithm the bot uses for
// every other Jalali conversion; NOT a bare +621 guess on a date).
function jalaliYearToGregorian(jy) {
  return dates.jalaliToGregorian(Number(jy), 1, 1).year;
}

// Parse a 4-digit year out of free text.
// 1300–1499 -> Jalali (converted to Gregorian); 1900–2100 -> as-is.
// Returns { year, jalali } (jalali null for Gregorian input) or null.
function parseYear(text) {
  const t = faDigitsToEn(text || '');
  const m = t.match(/(1[3-4]\d{2}|19\d{2}|20\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  if (y >= 1300 && y <= 1499) return { year: jalaliYearToGregorian(y), jalali: y };
  return { year: y, jalali: null };
}

// Words that are never a director/person name: greetings, thanks,
// approvals, questions, common verbs. A bare-name refinement must
// not swallow them while a movie context is active.
const NOT_A_NAME = new Set([
  'سلام', 'درود', 'ممنون', 'مرسی', 'تشکر', 'خوبه', 'خوب', 'باشه', 'آره', 'بله', 'نه', 'خیر',
  'اوکی', 'حله', 'قبوله', 'انجام بده', 'بساز', 'بفرست', 'چی', 'چیه', 'چیه؟', 'کجاست', 'کیه',
  'چطوره', 'چند', 'چنده', 'بیشتر', 'کمتر', 'دوباره', 'بعدی', 'قبلی', 'اول', 'آخر',
  'فیلم', 'سریال', 'فیلمش', 'سریالش',
]);

// Parse a follow-up refinement out of free text (only called when a
// movie context exists — the caller gates on that).
//   { kind: 'iranian' }
//   { kind: 'year', year, jalali }
//   { kind: 'pick', index }            ("اون" / "همون" / "اولی" / "دومی" / ...)
//   { kind: 'director', name }         ("کارگردانش کیارستمیه" / bare name)
// or null when the text is not a refinement at all.
function parseRefinement(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const t = normalizeFa(raw);

  // Year: "مال سال ۱۳۵۶", "سال 1977", bare "۱۳۵۶".
  if (/(سال|مال)/.test(t) || /^\d{4}$/.test(faDigitsToEn(t))) {
    const y = parseYear(t);
    if (y) return { kind: 'year', year: y.year, jalali: y.jalali };
  }

  // Iranian: "فیلم ایرانیه", "ایرانیه", "ایرانی".
  if (/ایران(ی|یه)?$/.test(t) || /^فیلم ایران(ی|یه)?$/.test(t)) return { kind: 'iranian' };

  // Pick the previously shown item: "اون", "همون", "اولی", "دومی", ...
  const pickMatch = t.match(/^(همون|اون|همین)?\s*(اولی|اولین|دومی|دومین|سومی|سومین|چهارمی|چهارمین|پنجمی|پنجمین)?\s*(فیلم)?$/);
  if (pickMatch && (pickMatch[1] || pickMatch[2])) {
    const ord = pickMatch[2] || '';
    const index = /دوم/.test(ord) ? 1 : /سوم/.test(ord) ? 2 : /چهار/.test(ord) ? 3 : /پنج/.test(ord) ? 4 : 0;
    return { kind: 'pick', index };
  }
  if (/^(اون|همون|همین)$/.test(t)) return { kind: 'pick', index: 0 };

  // Director, explicit: "کارگردانش کیارستمیه", "کارگردان کیارستمی".
  const dirMatch = t.match(/کارگردان(ش|ه|ی|ش؟)?\s+(.+)/);
  if (dirMatch) {
    const name = normalizeFa(dirMatch[2]).replace(/\s+(است|هست|بود|می‌شه|میشه)$/, '').trim();
    if (name && name.length >= 2) return { kind: 'director', name };
  }

  // Director, bare name: 1–3 words, no digits, not a stopword, not a
  // question/verb. Only reached with an active context (caller-gated).
  // NOTE: the first-word check is an exact-word set — a prefix test
  // would swallow real names ("کیارستمی" starts with "کی").
  const words = t.split(/\s+/).filter(Boolean);
  const VERB_FIRST = new Set(['چی', 'چرا', 'چطور', 'کجا', 'کی', 'چه', 'بگو', 'بده', 'بفرست', 'بساز', 'انجام']);
  if (words.length >= 1 && words.length <= 3
    && !/\d/.test(faDigitsToEn(t))
    && !VERB_FIRST.has(words[0])
    && !words.some((w) => NOT_A_NAME.has(w))
    && words.every((w) => w.length >= 2)) {
    return { kind: 'director', name: t };
  }
  return null;
}

// Clean + rank raw TMDB search results for one query:
//  - drop empty entries (votes == 0 AND rating == 0 — the "گزارش
//    (2025) ★ 0 (0 رای)" junk the user saw next to real films),
//  - dedupe by (normalized title + year), keeping the highest votes,
//  - rank exact title matches first (title or originalTitle), then
//    votes desc. Returns a NEW array; the input is untouched.
function filterRank(results, query) {
  const q = normalizeTitle(query || '');
  const list = (results || []).filter((m) => {
    const votes = Number(m.votes || 0);
    const rating = Number(m.rating || 0);
    if (votes === 0 && rating === 0) return false;
    return true;
  });
  const byKey = new Map();
  for (const m of list) {
    const key = `${normalizeTitle(m.title || m.originalTitle || '')}|${m.year || ''}`;
    const prev = byKey.get(key);
    if (!prev || Number(m.votes || 0) > Number(prev.votes || 0)) byKey.set(key, m);
  }
  const deduped = [...byKey.values()];
  const exact = (m) => q && (normalizeTitle(m.title || '') === q || normalizeTitle(m.originalTitle || '') === q);
  deduped.sort((a, b) => {
    const ea = exact(a) ? 1 : 0;
    const eb = exact(b) ? 1 : 0;
    if (ea !== eb) return eb - ea;
    return Number(b.votes || 0) - Number(a.votes || 0);
  });
  return deduped;
}

// Does a tmdbDetails result match a director name? Normalized
// substring match against the directors list (fa/en tolerant).
// The user writes "کیارستمیه" ("it IS Kiarostami") — a trailing "ه"
// / "یه" is the Persian "is", not part of the name, so variants with
// the suffix stripped are tried too.
function matchDirector(details, name) {
  const n = normalizeTitle(name || '');
  if (!n) return false;
  const variants = [n];
  if (n.endsWith('یه')) variants.push(n.slice(0, -2));
  else if (n.endsWith('ه')) variants.push(n.slice(0, -1));
  const dirs = (details && details.directors) || [];
  return dirs.some((d) => {
    const dn = normalizeTitle(d || '');
    if (!dn) return false;
    return variants.some((v) => v && (dn.includes(v) || v.includes(dn)));
  });
}

// The bare give-up answer ("I don't understand") — the model says it
// when a short follow-up does not look like a question to it. While
// a context is active this must NEVER reach the user as-is.
const GIVE_UP_RES = [
  /نمی‌فهمم/,
  /نمیفهمم/,
  /نمی‌دونم منظورت/,
  /نمی‌دونم چی می‌گی/,
  /نمی‌دونم چی میگی/,
  /واضح‌تر بگو/,
  /واضح تر بگو/,
  /منظورت چیه/,
  /منظورت چیست/,
  /متوجه نشدم/,
  /نمی‌تونم بفهمم/,
  /سوالت رو واضح‌تر/,
];

function isGiveUpAnswer(text) {
  const t = String(text || '');
  if (!t) return false;
  return GIVE_UP_RES.some((re) => re.test(t));
}

// The SPECIFIC question that replaces a give-up: it names the active
// context and the user's own words, so the user can answer in one tap.
// ctx: { kind: 'movie', label: <query> } | { kind: 'file', label: <name> }.
function specificQuestion(userText, ctx) {
  const u = String(userText || '').trim();
  if (!u || !ctx || !ctx.label) return null;
  if (ctx.kind === 'movie') {
    return `«${u}» رو درباره‌ی فیلم «${ctx.label}» می‌گی؟ اگه آره، بگو دقیقاً چی می‌خوای: سالش، کارگردانش، یا همون فیلم؟`;
  }
  if (ctx.kind === 'file') {
    return `«${u}» رو درباره‌ی فایل «${ctx.label}» می‌گی؟ اگه آره، بگو دقیقاً چی کارش کنم.`;
  }
  return null;
}

module.exports = {
  faDigitsToEn,
  normalizeFa,
  normalizeTitle,
  jalaliYearToGregorian,
  parseYear,
  parseRefinement,
  filterRank,
  matchDirector,
  isGiveUpAnswer,
  specificQuestion,
};
