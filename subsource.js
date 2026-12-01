// subsource.js — Mini-Hermes v6.3 SubSource subtitle search + download client.
//
// Official API — verified 2026-12-02 from the SubSource docs
// (https://subsource.net/api-docs) and the Bazarr provider notes, which
// record the live v1 contract:
//   Base:     https://api.subsource.net/api/v1
//   Auth:     X-API-Key header (an api_key query param is also accepted;
//             this client NEVER puts the key in a URL — header only)
//   GET /movies/search?searchType=text&q=... — title lookup.
//   LIVE-VERIFIED 2026-12-02 from the codespace: the API returns HTTP 400
//   "Missing searchType" without searchType=text, and it requires "q=",
//   NOT "query=" (the old param name was wrong and broke search).
//   GET /subtitles                — subtitle list (movieId, limit=100,
//                                   language, season, episode)
//   GET /subtitles/{id}/download  — ZIP archive; a TV season pack holds
//                                   one SRT per episode
//   Free key: 60 req/min, 1,800/hr, 7,200/day. 401 = key missing/invalid.
//   429 carries X-RateLimit-Reset / retryAfter / Retry-After.
//
// NOT yet verified live (no key exists on this VM — the key is PENDING
// until deploy, see skills/subtitle-search.md): the exact JSON field
// names. The client therefore parses tolerantly (several field-name
// aliases for ids, titles, languages, release names) and REFUSES rather
// than inventing a result. Param names ARE verified live (2026-12-02,
// codespace): /movies/search needs searchType=text&q=; /subtitles takes
// movieId (the movie identifier is "movieId", not "id").
//
// KEY HANDLING (hard rule): the key comes ONLY from the environment
// (SUBSOURCE_API_KEY, a Codespaces secret). It is never hardcoded, never
// written to a file, never logged, never put in a URL, and never included
// in an error message or a returned object. Without it the client says
// plainly that the key is missing and how to add it — it never fakes
// results and never falls back to invented subtitles.
//
// Node built-ins only (fetch, fs, path, zlib). ZIP extraction is a
// minimal pure-JS reader (stored + deflate entries); no unzip binary
// and no dependency is needed.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const subtitles = require('./subtitles');

const SUBSOURCE_BASE = (process.env.SUBSOURCE_API_BASE || 'https://api.subsource.net/api/v1').replace(/\/$/, '');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const JSON_TIMEOUT_MS = 20000;
const DOWNLOAD_TIMEOUT_MS = 60000;

// Free-key limits from the official docs (Pro: 300/min, 10,000/hr, 100,000/day).
const RATE_LIMITS = { free: { perMinute: 60, perHour: 1800, perDay: 7200 } };

const MISSING_KEY_ERROR = 'کلید SubSource تنظیم نشده — زیرنویس جست‌وجو نشد. کلید را در Codespaces secrets با نام SUBSOURCE_API_KEY بگذار (کلید را از Saved Messages سوما بردار؛ مقدار کلید را اینجا ننویس) و دوباره بگو.';

// Language input in any written form -> the SubSource language slug.
// Persian is the default (Alireza's use case). The exact slug SubSource
// expects for Persian ('persian') is from secondary implementations
// (amov-api, .NET wrapper use 'english'/'indonesian' style slugs);
// if a language-filtered list comes back empty, listSubtitles retries
// once unfiltered and filters client-side, so a wrong slug cannot
// silently return "nothing found".
const LANG_ALIASES = {
  fa: 'persian', farsi: 'persian', 'فارسی': 'persian', persian: 'persian',
  en: 'english', english: 'english', 'انگلیسی': 'english',
  ar: 'arabic', arabic: 'arabic', 'عربی': 'arabic',
  es: 'spanish', spanish: 'spanish', 'اسپانیایی': 'spanish',
  fr: 'french', french: 'french', 'فرانسوی': 'french',
  de: 'german', german: 'german', 'آلمانی': 'german',
  tr: 'turkish', turkish: 'turkish', 'ترکی': 'turkish',
  id: 'indonesian', indonesian: 'indonesian', 'اندونزیایی': 'indonesian',
  hi: 'hindi', hindi: 'hindi', 'هندی': 'hindi',
  ru: 'russian', russian: 'russian', 'روسی': 'russian',
  it: 'italian', italian: 'italian', 'ایتالیایی': 'italian',
  pt: 'portuguese', portuguese: 'portuguese', 'پرتغالی': 'portuguese',
  ko: 'korean', korean: 'korean', 'کره‌ای': 'korean',
  ja: 'japanese', japanese: 'japanese', 'ژاپنی': 'japanese',
  zh: 'chinese', chinese: 'chinese', 'چینی': 'chinese',
};
function normalizeLanguage(lang) {
  const raw = String(lang || 'persian').trim().toLowerCase();
  return LANG_ALIASES[raw] || raw;
}

// The key, from the environment only. Returns '' when absent — the
// caller reports it plainly (never a fake key, never a fallback).
function getApiKey() {
  return String(process.env.SUBSOURCE_API_KEY || '').trim();
}

function keyStatus() {
  const configured = getApiKey().length > 0;
  return {
    ok: true, kind: 'key-status', source: 'SubSource', configured,
    envVar: 'SUBSOURCE_API_KEY',
    hint: configured
      ? 'کلید SubSource تنظیم شده است.'
      : 'کلید SubSource تنظیم نشده — آن را در Codespaces secrets با نام SUBSOURCE_API_KEY بگذار.',
  };
}

function requireKey() {
  if (!getApiKey()) return { ok: false, missingKey: true, error: MISSING_KEY_ERROR, source: 'SubSource' };
  return null;
}

// One HTTP call with the key header. Returns { ok, status, json|buf }
// or { ok:false, error } — the key is never in the URL or the error.
async function callApi(url, fetchImpl, { timeoutMs = JSON_TIMEOUT_MS, wantJson = true } = {}) {
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await run(url, {
      headers: { 'user-agent': UA, accept: 'application/json,*/*', 'X-API-Key': getApiKey() },
      signal: ctrl.signal,
    });
    if (res.status === 401) {
      return { ok: false, status: 401, error: 'کلید SubSource درست نیست (خطای ۴۰۱) — کلید را در Codespaces secrets با نام SUBSOURCE_API_KEY دوباره چک کن؛ مقدار کلید را اینجا ننویس.', source: 'SubSource' };
    }
    if (res.status === 429) {
      const retryAfter = Number(res.headers && typeof res.headers.get === 'function' ? res.headers.get('retry-after') : NaN)
        || Number(res.headers && typeof res.headers.get === 'function' ? res.headers.get('x-ratelimit-reset') : NaN);
      let body = null;
      try { body = await res.json(); } catch { body = null; }
      const waitSec = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.ceil(retryAfter > 1000000000 ? retryAfter - Date.now() / 1000 : retryAfter)
        : (body && Number(body.retryAfter) > 0 ? Math.ceil(Number(body.retryAfter)) : null);
      return {
        ok: false, status: 429, rateLimited: true, retryAfterSec: waitSec,
        error: waitSec
          ? `سقف درخواست SubSource رد شد (۴۲۹) — ${waitSec} ثانیه صبر کن و دوباره بگو. سقف کلید رایگان: ۶۰ در دقیقه، ۱۸۰۰ در ساعت، ۷۲۰۰ در روز.`
          : 'سقف درخواست SubSource رد شد (۴۲۹) — چند دقیقه صبر کن و دوباره بگو. سقف کلید رایگان: ۶۰ در دقیقه، ۱۸۰۰ در ساعت، ۷۲۰۰ در روز.',
        source: 'SubSource',
      };
    }
    if (!res.ok) {
      return { ok: false, status: res.status, error: `SubSource جواب نداد (HTTP ${res.status}).`, source: 'SubSource' };
    }
    if (wantJson) {
      let json;
      try { json = await res.json(); } catch { return { ok: false, error: 'جواب SubSource خوانا نبود (JSON خراب).', source: 'SubSource' }; }
      return { ok: true, status: res.status, json };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { ok: true, status: res.status, buf };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'SubSource timeout شد.' : `SubSource جواب نداد: ${String(err.message || err).slice(0, 120)}`, source: 'SubSource' };
  } finally {
    clearTimeout(timer);
  }
}

// Tolerant field readers — the exact v1 field names are unverified
// until the first live run, so every shape below is accepted.
function pick(obj, keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}
function pickList(json) {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== 'object') return [];
  for (const k of ['found', 'results', 'movies', 'subs', 'subtitles', 'data', 'items']) {
    if (Array.isArray(json[k])) return json[k];
  }
  return [];
}
function normYear(v) {
  if (v === undefined || v === null || v === '') return null;
  const m = String(v).match(/(\d{4})/);
  return m ? Number(m[1]) : null;
}
function normMovie(m) {
  const id = pick(m, ['movieId', 'movie_id', 'id']);
  return {
    id: id === undefined ? null : id,
    title: pick(m, ['title', 'name']) || '',
    originalTitle: pick(m, ['originalTitle', 'original_title']) || '',
    year: normYear(pick(m, ['year', 'releaseYear', 'release_year', 'releaseDate', 'release_date', 'firstAirDate'])),
    type: pick(m, ['type', 'mediaType', 'media_type']) || '',
    raw: m,
  };
}
function normSubtitle(s) {
  const id = pick(s, ['id', 'subId', 'subtitleId', 'sub_id']);
  return {
    id: id === undefined ? null : id,
    language: pick(s, ['language', 'lang', 'languageName']) || '',
    releaseName: pick(s, ['releaseName', 'release', 'release_name', 'fileName', 'filename', 'name', 'title']) || '',
    downloads: Number(pick(s, ['downloads', 'downloadCount', 'download_count']) || 0),
    uploader: pick(s, ['uploader', 'uploadedBy', 'author']) || '',
    hearingImpaired: !!pick(s, ['hi', 'hearingImpaired', 'hearing_impaired']),
    forced: !!pick(s, ['forced']),
    season: pick(s, ['season']) !== undefined ? Number(pick(s, ['season'])) : null,
    episode: pick(s, ['episode']) !== undefined ? Number(pick(s, ['episode'])) : null,
    raw: s,
  };
}

// GET /movies/search?searchType=text&q=... — title lookup. Returns candidates;
// the caller picks the exact release (title + year).
async function searchMovies(query, opts = {}) {
  const noKey = requireKey();
  if (noKey) return noKey;
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام فیلم یا سریال را بگو.', source: 'SubSource' };
  const params = new URLSearchParams({ searchType: 'text', q });
  if (opts.imdbId) params.set('imdbId', String(opts.imdbId));
  const r = await callApi(`${SUBSOURCE_BASE}/movies/search?${params.toString()}`, opts.fetchImpl);
  if (!r.ok) return r;
  const results = pickList(r.json).map(normMovie).filter((m) => m.title || m.id !== null);
  if (!results.length) {
    return { ok: false, error: `«${q}» در SubSource پیدا نشد — عنوان یا سال را چک کن.`, source: 'SubSource', query: q };
  }
  return { ok: true, results, source: 'SubSource', query: q };
}

// GET /subtitles?movieId=...&language=...&limit=100[&season=&episode=]
// One request per language. If the language-filtered list is empty,
// retry once unfiltered and filter client-side — a wrong language slug
// must never silently become "nothing found".
async function listSubtitles(movieId, opts = {}) {
  const noKey = requireKey();
  if (noKey) return noKey;
  if (movieId === undefined || movieId === null || String(movieId).trim() === '') {
    return { ok: false, error: 'شناسه‌ی فیلم (movieId) را بده.', source: 'SubSource' };
  }
  const language = normalizeLanguage(opts.language || 'persian');
  const limit = Math.max(1, Math.min(100, Number(opts.limit) || 100));
  const base = new URLSearchParams({ movieId: String(movieId), language, limit: String(limit) });
  if (opts.season !== undefined && opts.season !== null && opts.season !== '') base.set('season', String(opts.season));
  if (opts.episode !== undefined && opts.episode !== null && opts.episode !== '') base.set('episode', String(opts.episode));
  const r = await callApi(`${SUBSOURCE_BASE}/subtitles?${base.toString()}`, opts.fetchImpl);
  if (!r.ok) return r;
  let list = pickList(r.json).map(normSubtitle).filter((s) => s.id !== null);
  if (!list.length) {
    // Language slug may be wrong — one unfiltered retry, filter here.
    const unfiltered = new URLSearchParams({ movieId: String(movieId), limit: String(limit) });
    if (opts.season !== undefined && opts.season !== null && opts.season !== '') unfiltered.set('season', String(opts.season));
    if (opts.episode !== undefined && opts.episode !== null && opts.episode !== '') unfiltered.set('episode', String(opts.episode));
    const r2 = await callApi(`${SUBSOURCE_BASE}/subtitles?${unfiltered.toString()}`, opts.fetchImpl);
    if (r2.ok) {
      const all = pickList(r2.json).map(normSubtitle).filter((s) => s.id !== null);
      const want = language.toLowerCase();
      list = all.filter((s) => String(s.language || '').toLowerCase().includes(want)
        || ['fa', 'farsi', 'persian', 'فارسی'].some((a) => String(s.language || '').toLowerCase().includes(a) && want === 'persian'));
      if (!list.length && all.length) {
        return {
          ok: false, error: `برای این فیلم زیرنویس «${language}» در SubSource نیست — ${all.length} زیرنویس به زبان‌های دیگر هست (${[...new Set(all.map((s) => s.language).filter(Boolean))].slice(0, 8).join('، ') || 'نامشخص'}).`, source: 'SubSource', movieId,
          otherLanguages: [...new Set(all.map((s) => s.language).filter(Boolean))],
        };
      }
    }
  }
  if (!list.length) {
    return { ok: false, error: `برای این فیلم زیرنویس «${language}» در SubSource پیدا نشد.`, source: 'SubSource', movieId, language };
  }
  // Most-downloaded first; the release name is what the user picks by.
  list.sort((a, b) => (b.downloads || 0) - (a.downloads || 0));
  return { ok: true, results: list, source: 'SubSource', movieId, language };
}

// Composite: title (+year) -> best movie -> subtitle list.
// Best movie = same year first, then title containing the query.
async function searchSubtitles(opts = {}) {
  const noKey = requireKey();
  if (noKey) return noKey;
  const title = String(opts.title || opts.query || '').trim();
  if (!title) return { ok: false, error: 'نام فیلم یا سریال را بگو.', source: 'SubSource' };
  const year = normYear(opts.year);
  const movies = await searchMovies(title, { imdbId: opts.imdbId, fetchImpl: opts.fetchImpl });
  if (!movies.ok) return movies;
  let best = movies.results[0];
  const sameYear = movies.results.filter((m) => year && m.year === year);
  if (sameYear.length) best = sameYear[0];
  else {
    const exact = movies.results.find((m) => m.title.toLowerCase() === title.toLowerCase());
    if (exact) best = exact;
  }
  const subs = await listSubtitles(best.id, {
    language: opts.language || 'persian',
    season: opts.season, episode: opts.episode, limit: opts.limit, fetchImpl: opts.fetchImpl,
  });
  if (!subs.ok) return { ...subs, movie: best, movies: movies.results.slice(0, 5) };
  return { ok: true, movie: best, movies: movies.results.slice(0, 5), results: subs.results, source: 'SubSource', language: subs.language };
}

// --- Minimal ZIP reader (stored + deflate, central directory) ------------
function extractZipEntries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    return { ok: false, error: 'فایل دانلودشده ZIP نیست.' };
  }
  // Find End Of Central Directory (scan the last 64 KB + 22 bytes).
  let eocd = -1;
  const scanStart = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= scanStart; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return { ok: false, error: 'فایل ZIP خراب است (پایان آرشیو پیدا نشد).' };
  const cdCount = buf.readUInt16LE(eocd + 10);
  let cdOff = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let n = 0; n < cdCount; n++) {
    if (cdOff + 46 > buf.length || buf.readUInt32LE(cdOff) !== 0x02014b50) {
      return { ok: false, error: 'فایل ZIP خراب است (فهرست مرکزی خوانا نیست).' };
    }
    const flags = buf.readUInt16LE(cdOff + 8);
    const method = buf.readUInt16LE(cdOff + 10);
    const compSize = buf.readUInt32LE(cdOff + 20);
    const nameLen = buf.readUInt16LE(cdOff + 28);
    const extraLen = buf.readUInt16LE(cdOff + 30);
    const commentLen = buf.readUInt16LE(cdOff + 32);
    const localOff = buf.readUInt32LE(cdOff + 42);
    const name = buf.toString('utf8', cdOff + 46, cdOff + 46 + nameLen);
    cdOff += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue; // directory
    if (flags & 0x1) return { ok: false, error: `فایل «${name}» در ZIP رمزدار است — دانلود رمزدار پشتیبانی نمی‌شود.` };
    if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50) {
      return { ok: false, error: 'فایل ZIP خراب است (سربرگ فایل خوانا نیست).' };
    }
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataOff = localOff + 30 + lNameLen + lExtraLen;
    if (dataOff + compSize > buf.length) return { ok: false, error: 'فایل ZIP ناقص دانلود شده است.' };
    const comp = buf.subarray(dataOff, dataOff + compSize);
    let data;
    if (method === 0) data = Buffer.from(comp);
    else if (method === 8) {
      try { data = zlib.inflateRawSync(comp); } catch { return { ok: false, error: `بازکردن «${name}» از ZIP نشد.` }; }
    } else {
      return { ok: false, error: `فایل «${name}» با روش فشرده‌سازی ${method} ذخیره شده — پشتیبانی نمی‌شود.` };
    }
    entries.push({ name, data });
  }
  return { ok: true, entries };
}

// Pick the SRT out of a ZIP: for a season pack, the member matching
// S<season>E<episode> (also 1x02 / E02 forms); otherwise the first .srt.
function pickSrtFromZip(entries, { season, episode } = {}) {
  const srts = entries.filter((e) => /\.srt$/i.test(e.name));
  if (!srts.length) {
    return { ok: false, error: `در فایل دانلودشده زیرنویس SRT نیست — ${entries.length} فایل هست: ${entries.map((e) => e.name).slice(0, 6).join('، ')}.` };
  }
  if (season !== undefined && season !== null && season !== '' && episode !== undefined && episode !== null && episode !== '') {
    const s = String(season).padStart(2, '0');
    const e = String(episode).padStart(2, '0');
    const rx = new RegExp(`(?:s${s}e${e}|${Number(season)}x${e}|e${e})`, 'i');
    const hit = srts.find((x) => rx.test(x.name));
    if (hit) return { ok: true, entry: hit, pickedBy: 'episode' };
    return {
      ok: false,
      error: `پک فصل دانلود شد ولی قسمت S${s}E${e} در آن نیست — قسمت‌های موجود: ${srts.map((x) => x.name).slice(0, 8).join('، ')}.`,
      entries: srts.map((x) => x.name),
    };
  }
  return { ok: true, entry: srts[0], pickedBy: srts.length > 1 ? 'first-of-pack' : 'only' };
}

function extractZipSrt(buf, opts = {}) {
  const z = extractZipEntries(buf);
  if (!z.ok) return z;
  const picked = pickSrtFromZip(z.entries, opts);
  if (!picked.ok) return picked;
  return { ok: true, name: picked.entry.name, pickedBy: picked.pickedBy, text: picked.entry.data.toString('utf8'), entries: z.entries.map((e) => e.name) };
}

// GET /subtitles/{id}/download -> ZIP (or a raw SRT) -> verified .srt on disk.
// Verifies with subtitles.parseSrt before writing: a bad file is refused,
// never delivered. Returns the disk-verified file, never just a promise.
async function downloadSubtitle(subtitleId, opts = {}) {
  const noKey = requireKey();
  if (noKey) return noKey;
  if (subtitleId === undefined || subtitleId === null || String(subtitleId).trim() === '') {
    return { ok: false, error: 'شناسه‌ی زیرنویس (subtitleId) را بده — اول جست‌وجو کن و یکی را انتخاب کن.', source: 'SubSource' };
  }
  const outFile = String(opts.outFile || '').trim();
  if (!outFile) return { ok: false, error: 'مسیر فایل خروجی را بده.', source: 'SubSource' };
  const r = await callApi(
    `${SUBSOURCE_BASE}/subtitles/${encodeURIComponent(String(subtitleId))}/download`,
    opts.fetchImpl, { timeoutMs: DOWNLOAD_TIMEOUT_MS, wantJson: false },
  );
  if (!r.ok) return r;
  let srtText;
  let zipName = null;
  let pickedBy = 'direct';
  const buf = r.buf;
  if (buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b) {
    const unz = extractZipSrt(buf, { season: opts.season, episode: opts.episode });
    if (!unz.ok) return { ...unz, source: 'SubSource', subtitleId };
    srtText = unz.text;
    zipName = unz.name;
    pickedBy = unz.pickedBy;
  } else {
    srtText = buf.toString('utf8');
  }
  const parsed = subtitles.parseSrt(srtText);
  if (!parsed.ok) {
    return { ok: false, error: `فایل دانلودشده زیرنویس معتبر نیست: ${parsed.error} — چیزی تحویل داده نشد.`, source: 'SubSource', subtitleId };
  }
  const audit = subtitles.auditSrt(srtText);
  try {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, srtText, 'utf8');
    const st = fs.statSync(outFile);
    if (st.size !== Buffer.byteLength(srtText, 'utf8')) {
      return { ok: false, error: 'فایل زیرنویس روی دیسک کامل نوشته نشد.', source: 'SubSource', subtitleId };
    }
    return {
      ok: true, kind: 'srt', source: 'SubSource', subtitleId, out: outFile,
      zipName, pickedBy, cues: parsed.cues.length,
      auditIssues: audit.ok ? audit.issueCount : null,
      verified: { lines: srtText.split('\n').length, bytes: st.size },
    };
  } catch (err) {
    return { ok: false, error: `نوشتن فایل زیرنویس نشد: ${err.message}`, source: 'SubSource', subtitleId };
  }
}

module.exports = {
  SUBSOURCE_BASE, RATE_LIMITS, MISSING_KEY_ERROR,
  getApiKey, keyStatus, normalizeLanguage,
  searchMovies, listSubtitles, searchSubtitles, downloadSubtitle,
  extractZipSrt, pickSrtFromZip,
};
