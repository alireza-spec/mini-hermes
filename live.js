// Live data tools — Mini-Hermes v3.
//
// REAL tools, no keys: the bot answers live questions from these, never
// from the model's training memory. Every answer carries its source and
// its Tehran fetch time (freshness rule, user 2026-12-01): a stale number
// presented as current is a lie, so a failed fetch is reported as a
// failure, never papered over with an invented number.
//
// Sources (all probed from the build VM, 2026-12-01 — see README):
// - Web search: DuckDuckGo HTML (primary) + Lite (fallback). Both
//   answer without a key. The html endpoint sometimes returns a bare
//   page, so an empty parse falls through to Lite automatically.
// - Weather: Open-Meteo geocoding + forecast (free, no key).
// - Dollar price (USD/IRR, Tehran market): TGJU public summary API
//   https://api.tgju.org/v1/market/indicator/summary-table-data/price_dollar_rl
//   — returns the daily history table; the first row is the latest day.
//   Columns: [open, low, high, close, change, change%, greg-date, jalali-date].
//   The bot reports the latest CLOSE ("پایانی") + its date, never a
//   live tick it did not fetch.
// - News: the same web search, with a news-flavoured query.
//
// Every function takes an injectable fetch (default: global fetch) and
// base-URL env overrides, so the test suite can point them at a stub.
// A function NEVER throws for a bad response: it returns
// { ok: false, error: '<plain Persian reason>', source } and the caller
// says that plainly to the user.
'use strict';

const DEFAULT_TIMEOUT_MS = 15000;

const DDG_HTML_BASE = process.env.LIVE_DDG_BASE || 'https://html.duckduckgo.com';
const DDG_LITE_BASE = process.env.LIVE_DDG_LITE_BASE || 'https://lite.duckduckgo.com';
const GEO_BASE = process.env.LIVE_GEOCODING_BASE || 'https://geocoding-api.open-meteo.com';
const METEO_BASE = process.env.LIVE_OPENMETEO_BASE || 'https://api.open-meteo.com';
const TGJU_BASE = process.env.LIVE_TGJU_BASE || 'https://api.tgju.org';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// Tehran clock, one place: every live answer is stamped with this.
function tehranNow(date = new Date()) {
  return new Intl.DateTimeFormat('fa-IR', {
    timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

function tehranDate(date = new Date()) {
  return new Intl.DateTimeFormat('fa-IR', {
    timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

function sourceStamp(source, date = new Date()) {
  return `منبع: ${source} — ساعت ${tehranNow(date)} تهران`;
}

async function fetchText(url, fetchImpl, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      headers: { 'user-agent': UA, accept: 'text/html,application/json,*/*' },
      signal: ctrl.signal,
    });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, status: res.status, text: await res.text() };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'timeout' : String(err.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

function stripTags(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

// DuckDuckGo Lite result links carry the real URL in the uddg parameter
// (the visible href is a duckduckgo.com/l/ redirect).
function unwrapDdgLink(href) {
  try {
    const u = new URL(href, 'https://duckduckgo.com');
    const real = u.searchParams.get('uddg');
    if (real) return decodeURIComponent(real);
    return u.href;
  } catch {
    return href;
  }
}

function parseDdgLite(html) {
  const out = [];
  const re = /<a[^>]*class=['"]result-link['"][^>]*href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null && out.length < 8) {
    const title = stripTags(m[2]);
    if (!title) continue;
    const url = unwrapDdgLink(m[1]);
    const after = html.slice(m.index, m.index + 2000);
    const sn = after.match(/class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/i);
    out.push({ title, url, snippet: sn ? stripTags(sn[1]) : '' });
  }
  return out;
}

function parseDdgHtml(html) {
  const out = [];
  const re = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null && out.length < 8) {
    const title = stripTags(m[2]);
    if (!title) continue;
    const url = unwrapDdgLink(m[1]);
    const after = html.slice(m.index, m.index + 2000);
    const sn = after.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i);
    out.push({ title, url, snippet: sn ? stripTags(sn[1]) : '' });
  }
  return out;
}

// Web search. Primary: DDG html; empty/broken -> DDG Lite. Both failing
// -> { ok:false } with the reason; the caller reports it, never invents.
async function searchWeb(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'جست‌وجو خالی است.', source: 'DuckDuckGo' };
  const enc = encodeURIComponent(q);
  const htmlRes = await fetchText(`${DDG_HTML_BASE}/html/?q=${enc}`, fetchImpl, opts.timeoutMs);
  if (htmlRes.ok) {
    const results = parseDdgHtml(htmlRes.text);
    if (results.length) return { ok: true, results, source: 'DuckDuckGo' };
  }
  const liteRes = await fetchText(`${DDG_LITE_BASE}/lite/?q=${enc}`, fetchImpl, opts.timeoutMs);
  if (liteRes.ok) {
    const results = parseDdgLite(liteRes.text);
    if (results.length) return { ok: true, results, source: 'DuckDuckGo Lite' };
  }
  const reason = (liteRes && liteRes.status)
    ? `جست‌وجو جواب نداد (HTTP ${liteRes.status})`
    : 'جست‌وجو جواب نداد (ارتباط برقرار نشد)';
  return { ok: false, error: reason, source: 'DuckDuckGo' };
}

// News = web search with a news-flavoured query; the caller adds the
// topic. Kept separate so the router can name the source honestly.
async function searchNews(topic, fetchImpl = fetch, opts = {}) {
  return searchWeb(`${topic} اخبار`, fetchImpl, opts);
}

// WMO weather codes -> short Persian descriptions.
const WMO_FA = {
  0: 'آسمان صاف', 1: 'تقریباً صاف', 2: 'نیمه‌ابری', 3: 'ابری',
  45: 'مه', 48: 'مه یخ‌زده',
  51: 'نم‌نم باران خفیف', 53: 'نم‌نم باران', 55: 'نم‌نم باران شدید',
  56: 'نم‌نم باران یخ‌زده خفیف', 57: 'نم‌نم باران یخ‌زده شدید',
  61: 'باران خفیف', 63: 'باران', 65: 'باران شدید',
  66: 'باران یخ‌زده خفیف', 67: 'باران یخ‌زده شدید',
  71: 'برف خفیف', 73: 'برف', 75: 'برف شدید', 77: 'دانه‌های برف',
  80: 'رگبار خفیف', 81: 'رگبار', 82: 'رگبار شدید',
  85: 'رگبار برف خفیف', 86: 'رگبار برف شدید',
  95: 'رعد و برق', 96: 'رعد و برق با تگرگ خفیف', 99: 'رعد و برق با تگرگ شدید',
};

function wmoFa(code) {
  return WMO_FA[code] || 'نامشخص';
}

async function fetchJson(url, fetchImpl, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const r = await fetchText(url, fetchImpl, timeoutMs);
  if (!r.ok) return { ok: false, status: r.status, error: r.error || `HTTP ${r.status}` };
  try {
    return { ok: true, json: JSON.parse(r.text) };
  } catch {
    return { ok: false, error: 'پاسخ سرور خوانده نشد.' };
  }
}

// Weather for a city name (Persian or English). Geocoding first, then
// the current-conditions call. Returns real measured values only.
async function getWeather(city, fetchImpl = fetch, opts = {}) {
  const name = String(city || '').trim();
  if (!name) return { ok: false, error: 'نام شهر را بگو.', source: 'Open-Meteo' };
  const geo = await fetchJson(
    `${GEO_BASE}/v1/search?name=${encodeURIComponent(name)}&count=1&language=fa&format=json`,
    fetchImpl, opts.timeoutMs,
  );
  if (!geo.ok || !geo.json.results || !geo.json.results.length) {
    return { ok: false, error: `شهر «${name}» پیدا نشد یا سرویس آب‌وهوا جواب نداد.`, source: 'Open-Meteo' };
  }
  const place = geo.json.results[0];
  const fc = await fetchJson(
    `${METEO_BASE}/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}`
    + '&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=Asia%2FTehran',
    fetchImpl, opts.timeoutMs,
  );
  if (!fc.ok || !fc.json.current) {
    return { ok: false, error: 'سرویس آب‌وهوا جواب نداد.', source: 'Open-Meteo' };
  }
  const c = fc.json.current;
  return {
    ok: true,
    source: 'Open-Meteo',
    city: place.name,
    country: place.country || '',
    temperature: c.temperature_2m,
    humidity: c.relative_humidity_2m,
    windKmh: c.wind_speed_10m,
    code: c.weather_code,
    description: wmoFa(c.weather_code),
    time: c.time,
  };
}

// Dollar price (USD/IRR, Tehran free market) from TGJU's public summary
// API. The API returns the daily history table; the first row is the
// latest day. Columns: [open, low, high, close, change, change%,
// greg-date, jalali-date]. We report the latest CLOSE + its date —
// never a live tick we did not fetch.
async function getDollarPrice(fetchImpl = fetch, opts = {}) {
  const r = await fetchJson(
    `${TGJU_BASE}/v1/market/indicator/summary-table-data/price_dollar_rl`,
    fetchImpl, opts.timeoutMs,
  );
  if (!r.ok || !r.json.data || !r.json.data.length) {
    return { ok: false, error: 'قیمت دلار از منبع خوانده نشد.', source: 'TGJU' };
  }
  const row = r.json.data[0];
  const num = (s) => Number(String(s || '').replace(/,/g, '').replace(/<[^>]+>/g, ''));
  const close = num(row[3]);
  const open = num(row[0]);
  const low = num(row[1]);
  const high = num(row[2]);
  if (!Number.isFinite(close) || close <= 0) {
    return { ok: false, error: 'قیمت دلار از منبع خوانده نشد.', source: 'TGJU' };
  }
  return {
    ok: true,
    source: 'TGJU',
    priceRial: close,
    priceToman: Math.round(close / 10),
    openRial: open, lowRial: low, highRial: high,
    changeRial: num(row[4]),
    changePct: stripTags(row[5]),
    dateGregorian: row[6],
    dateJalali: row[7],
  };
}

// --- Intent detection: what live tool (if any) does this question need? --

const DOLLAR_RE = /دلار|نرخ ارز|قیمت ارز|usd|\b dollar\b/i;
const WEATHER_RE = /هوا|آب و هوا|دما|باران|برف|هوای/;
const NEWS_RE = /اخبار|خبر/;
const LIVE_HINT_RE = /امروز|الان|جدید|آخرین|تازه|قیمت|چنده|چقدره|2026|۲۰۲۶|2025|۲۰۲۵/;

// A city name after "هوای" / "آب و هوای" / "هوا در" — "هوای تهران",
// "آب و هوای امروز تهران", "هوای مشهد چطوره؟".
function extractCity(text) {
  const t = String(text || '');
  const m = t.match(/(?:آب و هوای|هوای|هوا در|هوا)\s+(?:امروز\s+)?([آ-ی\u200C\s]{2,30}?)(?:\s+(?:چطوره|چگونه|چند|امروز|فردا|هست|است|؟|\?|$))/);
  if (m) return m[1].trim();
  const m2 = t.match(/(?:آب و هوای|هوای)\s+([آ-ی\u200C]+)/);
  return m2 ? m2[1].trim() : '';
}

// Returns { kind: 'dollar' } | { kind: 'weather', city } |
// { kind: 'search', query } | { kind: 'news', topic } | null.
// Conservative on purpose: only questions with a live marker go to
// search; everything else stays a plain chat question.
function classifyLiveIntent(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (DOLLAR_RE.test(t)) return { kind: 'dollar' };
  if (WEATHER_RE.test(t)) {
    const city = extractCity(t);
    if (city) return { kind: 'weather', city };
    return { kind: 'weather', city: 'تهران' };
  }
  if (NEWS_RE.test(t)) {
    const topic = t.replace(/اخبار|خبر/g, '').replace(/[؟?]/g, '').trim();
    return { kind: 'news', topic: topic || 'ایران' };
  }
  if (LIVE_HINT_RE.test(t) && /[؟?]|^(چی|چه|کی|کجا|چند|آیا|بگو|خبر)/.test(t)) {
    return { kind: 'search', query: t.replace(/[؟?]/g, '').trim() };
  }
  return null;
}

// --- Places (Nominatim / OpenStreetMap, free, no key) ---------------------
// Address search + reverse geocoding. Directions/routing are NOT
// wired (no routing API) — the bot says so plainly when asked.

async function searchPlaces(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام مکان را بگو.', source: 'Nominatim' };
  const base = (opts.base || process.env.LIVE_NOMINATIM_BASE || 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
  const params = new URLSearchParams({ q, format: 'jsonv2', limit: String(opts.limit || 5), 'accept-language': 'fa' });
  const r = await fetchJson(`${base}/search?${params.toString()}`, fetchImpl, opts.timeoutMs);
  if (!r.ok || !Array.isArray(r.json) || !r.json.length) {
    return { ok: false, error: `«${q}» پیدا نشد.`, source: 'Nominatim' };
  }
  return {
    ok: true,
    source: 'Nominatim',
    places: r.json.map((p) => ({
      name: p.display_name, lat: p.lat, lon: p.lon,
      type: p.type || '', category: p.category || '',
    })),
  };
}

module.exports = {
  tehranNow,
  tehranDate,
  sourceStamp,
  searchWeb,
  searchNews,
  parseDdgLite,
  parseDdgHtml,
  unwrapDdgLink,
  getWeather,
  wmoFa,
  getDollarPrice,
  classifyLiveIntent,
  extractCity,
  searchPlaces,
};
