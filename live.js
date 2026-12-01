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
// - Weather: Open-Meteo geocoding + forecast (free, no key). Geocoding
//   goes through geocodePlace(): Open-Meteo (fa, then en) -> a
//   Persian->Latin alias table for Iranian cities -> Nominatim (fa,
//   then en) -> Open-Meteo with the Latin name Nominatim returned ->
//   Nominatim's own coordinates as a last resort. The v3 defect was
//   that Open-Meteo with language=fa returns nothing for «کرج» while
//   Tehran worked; the chain exists so no inhabited place fails on a
//   name the geocoders do know. HONEST LIMIT: a place no geocoder
//   knows (a typo, a made-up name) still fails — correctly — with a
//   specific error naming everything that was tried, never a bare
//   generic error and never an invented location.
// - Dollar price (USD/IRR, Tehran market): TGJU public summary API
//   https://api.tgju.org/v1/market/indicator/summary-table-data/price_dollar_rl
//   — returns the daily history table; the first row is the latest day.
//   Columns: [open, low, high, close, change, change%, greg-date, jalali-date].
//   The bot reports the latest CLOSE ("پایانی") + its date, never a
//   live tick it did not fetch.
// - Gold price (18k gold per gram, IRR): the same TGJU summary API.
//   Probed from the build VM 2026-12-01: the working key is `geram18`
//   (NOT `price_geram18` — HTTP 500); latest close 257,853,000 ریال
//   = 25,785,300 تومان per gram, 1405/09/09. The Emami-coin keys
//   (`price_sekkeh`, `sekkeh`, `sekke`, `sekke_emami`,
//   `price_sekkeh_emami`, `sekke_bahar`, `bahar`) ALL return HTTP 500
//   from this VM, so getGoldPrice reports the gram price and says
//   plainly that the coin price did not answer — never a guessed
//   number. (Half/quarter/gram coins DO answer: `nim`, `rob`,
//   `gerami` — not wired, the user asked for gram + Emami coin.)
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
// v5: Bing RSS fallback. Probed 2026-12-01 from this VM: DDG HTML and Lite
// BOTH return HTTP 202 with zero results (bot-check) — web search was dead
// at the source level, which is why the bot answered "I don't know".
// Bing HTML returns real results (b_algo) and /search?format=rss returns
// clean RSS with real <link> URLs — no scraping of redirect links needed.
const BING_RSS_BASE = process.env.LIVE_BING_BASE || 'https://www.bing.com';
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

// Web search. Primary: DDG html; empty/broken -> DDG Lite; both failing
// -> Bing RSS (verified live 2026-12-01: DDG returns 202 with zero results
// from datacentre IPs). All three failing -> { ok:false } with the reason;
// the caller reports it, never invents.
function parseBingRss(xml) {
  const out = [];
  const items = String(xml || '').match(/<item>[\s\S]*?<\/item>/gi) || [];
  for (const it of items) {
    const t = it.match(/<title>([\s\S]*?)<\/title>/i);
    const l = it.match(/<link>([\s\S]*?)<\/link>/i);
    const d = it.match(/<description>([\s\S]*?)<\/description>/i);
    if (!t || !l) continue;
    const title = stripTags(t[1]);
    const url = stripTags(l[1]);
    if (!title || !url || !/^https?:\/\//.test(url)) continue;
    out.push({ title, url, snippet: d ? stripTags(d[1]) : '' });
    if (out.length >= 8) break;
  }
  return out;
}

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
  const bingRes = await fetchText(`${BING_RSS_BASE}/search?format=rss&q=${enc}`, fetchImpl, opts.timeoutMs);
  if (bingRes.ok) {
    const results = parseBingRss(bingRes.text);
    if (results.length) return { ok: true, results, source: 'Bing' };
  }
  const reason = (bingRes && bingRes.status)
    ? `جست‌وجو جواب نداد (HTTP ${bingRes.status})`
    : 'جست‌وجو جواب نداد (ارتباط برقرار نشد)';
  return { ok: false, error: reason, source: 'DuckDuckGo + Bing' };
}

// News = web search with a news-flavoured query; the caller adds the
// topic. Kept separate so the router can name the source honestly.
async function searchNews(topic, fetchImpl = fetch, opts = {}) {
  return searchWeb(`${topic} اخبار`, fetchImpl, opts);
}

// Per-skill news queries (v6.3): the five news skills used to call
// the identical searchNews() with the same query, so they were five
// names for one search. Each skill now appends its own filter, and
// the returned object names the skill + the exact query sent, so a
// caller can tell the five apart. 'news-all-fields' keeps the plain
// query (all fields, no filter); the others narrow it.
const NEWS_SKILL_QUERIES = {
  'news-all-fields': '',
  'news-gathering-sources': 'منابع خبری',
  'news-updates-sources': 'آخرین خبر',
  'news-understanding-topics': 'تحلیل موضوع',
  'visual-video-news': 'ویدیو',
};

async function searchNewsBySkill(skill, topic, fetchImpl = fetch, opts = {}) {
  const t = String(topic || '').trim() || 'ایران';
  const suffix = NEWS_SKILL_QUERIES[String(skill || '').trim()] ?? '';
  const query = suffix ? `${t} ${suffix} اخبار` : `${t} اخبار`;
  const r = await searchWeb(query, fetchImpl, opts);
  return { ...r, skill: String(skill || ''), query };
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

// --- Geocoding chain (v4) -------------------------------------------------
// Normalise a Persian place name for alias lookup: drop ZWNJ/ZWJ and
// spaces, unify Arabic ي/ك with Persian ی/ک. So «خرم‌آباد»، «خرم آباد»
// and «خرماباد» all hit the same key.
function normalizeFaName(s) {
  return String(s || '').trim()
    .replace(/[\u200C\u200D]/g, '')
    .replace(/ي/g, 'ی').replace(/ك/g, 'ک')
    .replace(/\s+/g, '');
}

// Persian -> Latin alias table for Iranian cities. Open-Meteo's
// geocoder with language=fa misses common Persian names (کرج was the
// reported failure), so these Latin names are tried against Open-Meteo
// directly before falling back to Nominatim.
const FA_CITY_ALIASES_RAW = [
  ['تهران', 'Tehran'], ['کرج', 'Karaj'], ['مشهد', 'Mashhad'],
  ['اصفهان', 'Isfahan'], ['شیراز', 'Shiraz'], ['تبریز', 'Tabriz'],
  ['قم', 'Qom'], ['اهواز', 'Ahvaz'], ['کرمانشاه', 'Kermanshah'],
  ['ارومیه', 'Urmia'], ['رشت', 'Rasht'], ['زاهدان', 'Zahedan'],
  ['همدان', 'Hamadan'], ['یزد', 'Yazd'], ['اردبیل', 'Ardabil'],
  ['بندرعباس', 'Bandar Abbas'], ['زنجان', 'Zanjan'], ['قزوین', 'Qazvin'],
  ['ساری', 'Sari'], ['بابل', 'Babol'], ['آمل', 'Amol'],
  ['خرم‌آباد', 'Khorramabad'], ['سنندج', 'Sanandaj'], ['ایلام', 'Ilam'],
  ['بوشهر', 'Bushehr'], ['کیش', 'Kish'], ['کرمان', 'Kerman'],
  ['سمنان', 'Semnan'], ['بیرجند', 'Birjand'], ['شهرکرد', 'Shahrekord'],
  ['یاسوج', 'Yasuj'], ['خرمشهر', 'Khorramshahr'], ['آبادان', 'Abadan'],
  ['دزفول', 'Dezful'], ['نیشابور', 'Neyshabur'], ['سبزوار', 'Sabzevar'],
  ['مراغه', 'Maragheh'], ['میانه', 'Miyaneh'], ['گرگان', 'Gorgan'],
  ['کاشان', 'Kashan'], ['اراک', 'Arak'], ['خوی', 'Khoy'],
  ['مهاباد', 'Mahabad'], ['سقز', 'Saqqez'], ['بروجرد', 'Borujerd'],
  ['ملایر', 'Malayer'], ['نهاوند', 'Nahavand'],
  ['تربت حیدریه', 'Torbat-e Heydarieh'], ['بجنورد', 'Bojnord'],
  ['گنبد کاووس', 'Gonbad-e Kavus'], ['شاهرود', 'Shahroud'],
  ['دامغان', 'Damghan'], ['مرند', 'Marand'], ['جلفا', 'Jolfa'],
  ['ماکو', 'Maku'], ['سلماس', 'Salmas'], ['نقده', 'Naqadeh'],
  ['پیرانشهر', 'Piranshahr'], ['سردشت', 'Sardasht'], ['بانه', 'Baneh'],
  ['مریوان', 'Marivan'], ['قروه', 'Qorveh'], ['بیجار', 'Bijar'],
  ['دهگلان', 'Dehgolan'], ['کامیاران', 'Kamyaran'],
  ['اسلام‌آباد غرب', 'Islamabad-e Gharb'],
  ['بندر انزلی', 'Bandar-e Anzali'], ['لاهیجان', 'Lahijan'],
  ['تنکابن', 'Tonekabon'], ['چالوس', 'Chalus'], ['نوشهر', 'Nowshahr'],
  ['قائم‌شهر', 'Qaem Shahr'], ['بهشهر', 'Behshahr'], ['نکا', 'Neka'],
  ['گنبد', 'Gonbad-e Kavus'], ['علی‌آباد کتول', 'Aliabad-e Katul'],
  ['بندر ترکمن', 'Bandar Torkaman'], ['کردکوی', 'Kordkuy'],
  ['آق‌قلا', 'Aqqala'], ['مینودشت', 'Minudasht'], ['کلاله', 'Kalaleh'],
  ['رامیان', 'Ramian'], ['آزادشهر', 'Azadshahr'],
];
const FA_CITY_ALIASES = {};
for (const [fa, en] of FA_CITY_ALIASES_RAW) {
  const key = normalizeFaName(fa);
  if (key && !FA_CITY_ALIASES[key]) FA_CITY_ALIASES[key] = en;
}

// Reverse lookup: lowercased Latin spelling -> canonical Persian
// name, so 'Karaj', 'karaj' and 'KARAJ' all resolve to «کرج».
const LATIN_CITY_ALIASES = {};
for (const [fa, en] of FA_CITY_ALIASES_RAW) {
  const key = String(en).trim().toLowerCase();
  if (key && !LATIN_CITY_ALIASES[key]) LATIN_CITY_ALIASES[key] = fa;
}

// Resolve a place name to coordinates through the chain:
// (a) Open-Meteo as-is (language=fa, then en);
// (b) the Persian->Latin alias table, then Open-Meteo with the Latin name;
// (c) Nominatim (accept-language fa, then en);
// (d) Open-Meteo with the Latin name Nominatim returned;
// (e) Nominatim's own coordinates, if Open-Meteo does not know the name.
// Returns { ok:true, lat, lon, name, country, source } or
// { ok:false, error } where error names everything that was tried.
async function geocodePlace(name, fetchImpl = fetch, opts = {}) {
  const raw = String(name || '').trim();
  if (!raw) return { ok: false, error: 'نام مکان را بگو.', source: 'Open-Meteo' };
  const tried = [];
  let netFail = 0;
  let emptyResult = 0;

  async function omSearch(q, language) {
    const r = await fetchJson(
      `${GEO_BASE}/v1/search?name=${encodeURIComponent(q)}&count=1&language=${language}&format=json`,
      fetchImpl, opts.timeoutMs,
    );
    if (r.ok && r.json && r.json.results && r.json.results.length) {
      const p = r.json.results[0];
      const lat = Number(p.latitude);
      const lon = Number(p.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        return { ok: true, lat, lon, name: p.name, country: p.country || '', source: 'Open-Meteo' };
      }
    }
    if (!r.ok) netFail += 1;
    else emptyResult += 1;
    return null;
  }

  // (a) Open-Meteo as-is.
  tried.push('Open-Meteo با نام فارسی');
  let hit = await omSearch(raw, 'fa');
  if (hit) return hit;
  tried.push('Open-Meteo با نام لاتین');
  hit = await omSearch(raw, 'en');
  if (hit) return hit;

  // (b) Persian -> Latin alias table, then Open-Meteo with the Latin name.
  const alias = FA_CITY_ALIASES[normalizeFaName(raw)];
  if (alias) {
    tried.push(`جدول نام‌های ایرانی («${raw}» → ${alias})`);
    hit = await omSearch(alias, 'en');
    if (hit) return hit;
  }

  // (c) Nominatim, fa then en.
  tried.push('Nominatim با نام فارسی');
  let nom = await searchPlaces(raw, fetchImpl, { ...opts, lang: 'fa' });
  let place = nom.ok && nom.places.length ? nom.places[0] : null;
  if (!place) {
    tried.push('Nominatim با نام انگلیسی');
    nom = await searchPlaces(raw, fetchImpl, { ...opts, lang: 'en' });
    place = nom.ok && nom.places.length ? nom.places[0] : null;
  }
  if (place) {
    const latin = (place.shortName || '').trim()
      || String(place.name || '').split(',')[0].trim();
    // (d) Open-Meteo with the Latin name Nominatim returned.
    if (latin) {
      tried.push(`Open-Meteo با نام لاتین Nominatim («${latin}»)`);
      hit = await omSearch(latin, 'en');
      if (hit) return hit;
    }
    // (e) Nominatim's own coordinates — real, just not in Open-Meteo.
    const lat = Number(place.lat);
    const lon = Number(place.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      return { ok: true, lat, lon, name: latin || raw, country: '', source: 'Nominatim' };
    }
  }

  if (netFail > 0 && emptyResult === 0) {
    return {
      ok: false,
      error: `سرویس‌های مکان‌یابی جواب ندادند (ارتباط با Open-Meteo و Nominatim برقرار نشد)؛ «${raw}» بررسی نشد. کمی بعد دوباره بگو.`,
      source: 'Open-Meteo',
    };
  }
  return {
    ok: false,
    error: `«${raw}» پیدا نشد. جست‌وجو در ${tried.join('، ')} نتیجه‌ای نداد؛ اگر نام را اشتباه تایپ کرده‌ای، نام کامل و دقیق مکان را بگو.`,
    source: 'Open-Meteo',
  };
}

// Weather for a city name (Persian or English). Geocoding first (the
// v4 chain), then the current-conditions call. Returns real measured
// values only.
async function getWeather(city, fetchImpl = fetch, opts = {}) {
  const name = String(city || '').trim();
  if (!name) return { ok: false, error: 'نام شهر را بگو.', source: 'Open-Meteo' };
  const geo = await geocodePlace(name, fetchImpl, opts);
  if (!geo.ok) return { ok: false, error: geo.error, source: 'Open-Meteo' };
  const fc = await fetchJson(
    `${METEO_BASE}/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}`
    + '&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=Asia%2FTehran',
    fetchImpl, opts.timeoutMs,
  );
  if (!fc.ok || !fc.json.current) {
    return { ok: false, error: `مکان «${geo.name}» پیدا شد ولی سرویس آب‌وهوا جواب نداد.`, source: 'Open-Meteo' };
  }
  const c = fc.json.current;
  return {
    ok: true,
    source: 'Open-Meteo',
    geoSource: geo.source,
    city: geo.name,
    country: geo.country || '',
    temperature: c.temperature_2m,
    humidity: c.relative_humidity_2m,
    windKmh: c.wind_speed_10m,
    code: c.weather_code,
    description: wmoFa(c.weather_code),
    time: c.time,
  };
}

// 7-day daily forecast (v6.3 — weather-analysis-forecast used to
// return current weather only, despite the name). Same geocoding
// chain as getWeather, then one Open-Meteo daily call: max/min
// temperature, precipitation probability and weather code per day.
// Dates are Gregorian ISO (the caller formats Jalali via dates.js).
async function getWeatherForecast(city, fetchImpl = fetch, opts = {}) {
  const name = String(city || '').trim();
  if (!name) return { ok: false, error: 'نام شهر را بگو.', source: 'Open-Meteo' };
  const geo = await geocodePlace(name, fetchImpl, opts);
  if (!geo.ok) return { ok: false, error: geo.error, source: 'Open-Meteo' };
  const days = opts.days && Number(opts.days) >= 1 && Number(opts.days) <= 16 ? Math.floor(Number(opts.days)) : 7;
  const fc = await fetchJson(
    `${METEO_BASE}/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}`
    + `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&forecast_days=${days}&timezone=Asia%2FTehran`,
    fetchImpl, opts.timeoutMs,
  );
  if (!fc.ok || !fc.json.daily || !Array.isArray(fc.json.daily.time)) {
    return { ok: false, error: `مکان «${geo.name}» پیدا شد ولی پیش‌بینی آب‌وهوا جواب نداد.`, source: 'Open-Meteo' };
  }
  const d = fc.json.daily;
  const out = (d.time || []).map((date, i) => ({
    date,
    max: d.temperature_2m_max ? d.temperature_2m_max[i] : null,
    min: d.temperature_2m_min ? d.temperature_2m_min[i] : null,
    precipProb: d.precipitation_probability_max ? d.precipitation_probability_max[i] : null,
    code: d.weather_code ? d.weather_code[i] : null,
    description: d.weather_code ? wmoFa(d.weather_code[i]) : 'نامشخص',
  }));
  if (!out.length) return { ok: false, error: 'پیش‌بینی آب‌وهوا خالی برگشت.', source: 'Open-Meteo' };
  return { ok: true, source: 'Open-Meteo', geoSource: geo.source, city: geo.name, country: geo.country || '', days: out };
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

// Gold price (18k gold per gram, Tehran market) from TGJU's public
// summary API — same pattern as getDollarPrice: daily history table,
// first row is the latest day, report the latest CLOSE + its date.
// The working key is `geram18` (`price_geram18` returns HTTP 500).
// The Emami coin is attempted with TGJU's `sekke` key; every coin key
// probed 2026-12-01 returned HTTP 500 from this VM, so when it does
// not answer the field is omitted and `sekkehError` says so plainly —
// the gram price is still returned, never a guessed coin price.
async function getGoldPrice(fetchImpl = fetch, opts = {}) {
  const num = (s) => Number(String(s || '').replace(/,/g, '').replace(/<[^>]+>/g, ''));
  const gram = await fetchJson(
    `${TGJU_BASE}/v1/market/indicator/summary-table-data/geram18`,
    fetchImpl, opts.timeoutMs,
  );
  if (!gram.ok || !gram.json.data || !gram.json.data.length) {
    return { ok: false, error: 'قیمت طلا از منبع خوانده نشد.', source: 'TGJU' };
  }
  const row = gram.json.data[0];
  const close = num(row[3]);
  if (!Number.isFinite(close) || close <= 0) {
    return { ok: false, error: 'قیمت طلا از منبع خوانده نشد.', source: 'TGJU' };
  }
  const out = {
    ok: true,
    source: 'TGJU',
    gram18Rial: close,
    gram18Toman: Math.round(close / 10),
    openRial: num(row[0]), lowRial: num(row[1]), highRial: num(row[2]),
    changeRial: num(row[4]),
    changePct: stripTags(row[5]),
    dateGregorian: row[6],
    dateJalali: row[7],
  };
  const sek = await fetchJson(
    `${TGJU_BASE}/v1/market/indicator/summary-table-data/sekke`,
    fetchImpl, opts.timeoutMs,
  );
  if (sek.ok && sek.json.data && sek.json.data.length) {
    const sClose = num(sek.json.data[0][3]);
    if (Number.isFinite(sClose) && sClose > 0) {
      out.sekkehRial = sClose;
      out.sekkehToman = Math.round(sClose / 10);
    }
  }
  if (out.sekkehToman === undefined) {
    out.sekkehError = 'قیمت سکه امامی از منبع خوانده نشد.';
  }
  return out;
}

// --- Intent detection: what live tool (if any) does this question need? --

const DOLLAR_RE = /دلار|نرخ ارز|قیمت ارز|usd|\b dollar\b/i;
const GOLD_RE = /طلا|سکه|گرم طلا|قیمت طلا/;
const WEATHER_RE = /هوا|آب و هوا|دما|باران|برف|هوای/;
const NEWS_RE = /اخبار|خبر/;
const LIVE_HINT_RE = /امروز|الان|جدید|آخرین|تازه|قیمت|چنده|چقدره|2026|۲۰۲۶|2025|۲۰۲۵/;

// City-name normalisation (v4.1): trim, collapse internal whitespace,
// lowercase Latin input, and map a known Latin spelling back to its
// canonical Persian name — so 'Karaj', 'karaj', 'KARAJ' and ' کرج '
// all resolve to «کرج». Persian names pass through unchanged apart
// from whitespace cleanup; unknown Latin names come back lowercased.
function normalizeCityName(text) {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  if (!t) return '';
  const latin = t.toLowerCase();
  return LATIN_CITY_ALIASES[latin] || latin;
}

// A city name after "هوای" / "آب و هوای" / "هوا در" — "هوای تهران",
// "آب و هوای امروز تهران", "هوای مشهد چطوره؟", "هوای Karaj".
// Persian behaviour is unchanged; the result is normalised so Latin
// spellings in any case resolve to the same city as the Persian name.
function extractCity(text) {
  const t = String(text || '');
  const m = t.match(/(?:آب و هوای|هوای|هوا در|هوا)\s+(?:امروز\s+)?([آ-ی\u200C\s]{2,30}?)(?:\s+(?:چطوره|چگونه|چند|امروز|فردا|هست|است|؟|\?|$))/);
  if (m) return normalizeCityName(m[1]);
  const m2 = t.match(/(?:آب و هوای|هوای)\s+([آ-ی\u200C]+)/);
  if (m2) return normalizeCityName(m2[1]);
  const m3 = t.match(/(?:آب و هوای|هوای|هوا در|هوا)\s+(?:امروز\s+)?([A-Za-z][A-Za-z\s\-']{1,29}?)(?:\s+(?:چطوره|چگونه|چند|امروز|فردا|هست|است|؟|\?|$))/i);
  if (m3) return normalizeCityName(m3[1]);
  const m4 = t.match(/(?:آب و هوای|هوای)\s+([A-Za-z][A-Za-z\s\-']+)/i);
  return m4 ? normalizeCityName(m4[1]) : '';
}

// Returns { kind: 'dollar' } | { kind: 'gold' } | { kind: 'weather', city } |
// { kind: 'search', query } | { kind: 'news', topic } | null.
// Conservative on purpose: only questions with a live marker go to
// search; everything else stays a plain chat question.
function classifyLiveIntent(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (DOLLAR_RE.test(t)) return { kind: 'dollar' };
  // Gold BEFORE the generic search branch: «طلا چنده» contains
  // «قیمت»/«چنده», which would otherwise fall through to search.
  if (GOLD_RE.test(t)) return { kind: 'gold' };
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
  const params = new URLSearchParams({ q, format: 'jsonv2', limit: String(opts.limit || 5), 'accept-language': opts.lang || 'fa' });
  const r = await fetchJson(`${base}/search?${params.toString()}`, fetchImpl, opts.timeoutMs);
  if (!r.ok || !Array.isArray(r.json) || !r.json.length) {
    return { ok: false, error: `«${q}» پیدا نشد.`, source: 'Nominatim' };
  }
  return {
    ok: true,
    source: 'Nominatim',
    places: r.json.map((p) => ({
      name: p.display_name, shortName: p.name || '', lat: p.lat, lon: p.lon,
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
  searchNewsBySkill,
  NEWS_SKILL_QUERIES,
  parseDdgLite,
  parseDdgHtml,
  parseBingRss,
  unwrapDdgLink,
  getWeather,
  getWeatherForecast,
  geocodePlace,
  normalizeFaName,
  FA_CITY_ALIASES,
  fetchJson,
  wmoFa,
  getDollarPrice,
  getGoldPrice,
  classifyLiveIntent,
  extractCity,
  normalizeCityName,
  searchPlaces,
};
