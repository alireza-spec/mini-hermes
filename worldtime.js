// worldtime.js — Mini-Hermes v6.4 live world clock (API inventory pass,
// 2026-12-02, code only — box OFF, no push).
//
// GAP IT CLOSES: `time-timezones` computed times with Intl only —
// correct arithmetic, but never verified against a live clock, and a
// zone name the user types (a city, not an IANA id) had no live
// resolution. This module fetches the live time per IANA zone:
//
//   PRIMARY: timeapi.io — GET
//     https://timeapi.io/api/time/current/zone?timeZone=Asia/Tehran
//     -> { dateTime, timeZone, dayOfWeek, dstActive, utcOffset }.
//     Free, no key, fastest of the keyless time APIs in benchmarks.
//   FALLBACK: WorldTimeAPI — GET
//     https://worldtimeapi.org/api/timezone/Asia/Tehran
//     -> { datetime, utc_offset, dst, day_of_week, timezone }.
//     Free, no key, 1 req/sec.
// Both shapes are from their published docs (verified 2026-12-02).
// LIVE PROBE 2026-12-02 from this VM: BOTH timed out after 20 s with
// 0 bytes — the VM egress path to these hosts is dead/slow right now,
// so the live lane is UNVERIFIED from here and may work from the
// codespace (same caveat as FotMob/SofaScore in knowledge.js). The
// client therefore keeps a 10 s timeout per lane and ALWAYS falls back
// to the Intl result in skills.js — a timeout is reported as
// "live clock did not answer", never as a guessed time.
//
// APPROVAL GATE (user order 2026-12-02 00:20): READ-ONLY — fetching
// the time changes nothing, needs NO approval. See
// docs/api-inventory.md.
// No new installs (0 MB): node built-ins + fetch only.
'use strict';

const TIMEAPI_BASE = (process.env.WORLDTIME_TIMEAPI_BASE || 'https://timeapi.io/api').replace(/\/$/, '');
const WORLDTIMEAPI_BASE = (process.env.WORLDTIME_WTA_BASE || 'https://worldtimeapi.org/api').replace(/\/$/, '');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// City / common name -> IANA zone. Intl in dates.js already knows the
// zones; this table is only the NAME resolution (what the user types).
const CITY_ZONES = {
  'تهران': 'Asia/Tehran', tehran: 'Asia/Tehran',
  'لندن': 'Europe/London', london: 'Europe/London',
  'پاریس': 'Europe/Paris', paris: 'Europe/Paris',
  'برلین': 'Europe/Berlin', berlin: 'Europe/Berlin',
  'مسکو': 'Europe/Moscow', moscow: 'Europe/Moscow',
  'استانبول': 'Europe/Istanbul', istanbul: 'Europe/Istanbul',
  'دبی': 'Asia/Dubai', dubai: 'Asia/Dubai',
  'دوحه': 'Asia/Qatar', doha: 'Asia/Qatar',
  'دهلی': 'Asia/Kolkata', delhi: 'Asia/Kolkata', 'دهلی نو': 'Asia/Kolkata',
  'توکیو': 'Asia/Tokyo', tokyo: 'Asia/Tokyo',
  'پکن': 'Asia/Shanghai', beijing: 'Asia/Shanghai',
  'شانگهای': 'Asia/Shanghai', shanghai: 'Asia/Shanghai',
  'سئول': 'Asia/Seoul', seoul: 'Asia/Seoul',
  'سیدنی': 'Australia/Sydney', sydney: 'Australia/Sydney',
  'نیویورک': 'America/New_York', 'new york': 'America/New_York', newyork: 'America/New_York',
  'لس آنجلس': 'America/Los_Angeles', 'los angeles': 'America/Los_Angeles',
  'شیکاگو': 'America/Chicago', chicago: 'America/Chicago',
  'تورنتو': 'America/Toronto', toronto: 'America/Toronto',
  'سائو پائولو': 'America/Sao_Paulo', 'sao paulo': 'America/Sao_Paulo',
  'مکزیکوسیتی': 'America/Mexico_City', 'mexico city': 'America/Mexico_City',
  'قاهره': 'Africa/Cairo', cairo: 'Africa/Cairo',
  'لاگوس': 'Africa/Lagos', lagos: 'Africa/Lagos',
  'ژوهانسبورگ': 'Africa/Johannesburg', johannesburg: 'Africa/Johannesburg',
  'کراچی': 'Asia/Karachi', karachi: 'Asia/Karachi',
  'بمبئی': 'Asia/Kolkata', mumbai: 'Asia/Kolkata',
  'بانکوک': 'Asia/Bangkok', bangkok: 'Asia/Bangkok',
  'جاکارتا': 'Asia/Jakarta', jakarta: 'Asia/Jakarta',
  'سنگاپور': 'Asia/Singapore', singapore: 'Asia/Singapore',
  'هنگ کنگ': 'Asia/Hong_Kong', 'hong kong': 'Asia/Hong_Kong',
  'ریاض': 'Asia/Riyadh', riyadh: 'Asia/Riyadh',
  'بغداد': 'Asia/Baghdad', baghdad: 'Asia/Baghdad',
  'کابل': 'Asia/Kabul', kabul: 'Asia/Kabul',
  'ایروان': 'Asia/Yerevan', yerevan: 'Asia/Yerevan',
  'تفلیس': 'Asia/Tbilisi', tbilisi: 'Asia/Tbilisi',
  'باکو': 'Asia/Baku', baku: 'Asia/Baku',
  'مادرید': 'Europe/Madrid', madrid: 'Europe/Madrid',
  'رم': 'Europe/Rome', rome: 'Europe/Rome',
  'آمستردام': 'Europe/Amsterdam', amsterdam: 'Europe/Amsterdam',
  'وین': 'Europe/Vienna', vienna: 'Europe/Vienna',
  'استکهلم': 'Europe/Stockholm', stockholm: 'Europe/Stockholm',
  'اسلو': 'Europe/Oslo', oslo: 'Europe/Oslo',
  'هلسینکی': 'Europe/Helsinki', helsinki: 'Europe/Helsinki',
  'آتن': 'Europe/Athens', athens: 'Europe/Athens',
  'دوبلین': 'Europe/Dublin', dublin: 'Europe/Dublin',
  'لیسبون': 'Europe/Lisbon', lisbon: 'Europe/Lisbon',
  'ورشو': 'Europe/Warsaw', warsaw: 'Europe/Warsaw',
  'کیف': 'Europe/Kyiv', kyiv: 'Europe/Kyiv', kiev: 'Europe/Kyiv',
};

// Resolve what the user typed to an IANA zone id: a bare IANA id
// passes through (validated by Intl), a known city maps via the table,
// anything else is unresolved — never guessed.
function resolveZone(raw) {
  const t = String(raw || '').trim();
  if (!t) return null;
  if (/^[A-Za-z]+\/[A-Za-z_+-]+$/.test(t)) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: t }); return t; } catch { return null; }
  }
  const key = t.toLowerCase().replace(/\s+/g, ' ');
  if (CITY_ZONES[key]) return CITY_ZONES[key];
  const squashed = key.replace(/[\s_-]+/g, '');
  for (const [k, v] of Object.entries(CITY_ZONES)) {
    if (k.replace(/[\s_-]+/g, '') === squashed) return v;
  }
  return null;
}

async function fetchJson(url, fetchImpl, timeoutMs) {
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 10000);
  try {
    const res = await run(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) return { ok: false, status: res.status };
    try { return { ok: true, json: await res.json() }; }
    catch { return { ok: false, error: 'پاسخ خوانا نبود.' }; }
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'timeout' : String(err.message || err) };
  } finally { clearTimeout(timer); }
}

// Live time for one zone (or city name). timeapi.io first, WorldTimeAPI
// second. Returns a normalised object or { ok:false, error } naming
// both lanes when neither answers.
async function getWorldTime(zoneOrCity, fetchImpl, opts = {}) {
  const zone = resolveZone(zoneOrCity);
  if (!zone) {
    return { ok: false, error: `منطقه‌ی زمانی «${String(zoneOrCity || '').trim()}» شناخته نشد — نام شهر (مثل تهران، لندن) یا شناسه‌ی IANA (مثل Asia/Tehran) را بگو.`, source: 'timeapi.io + WorldTimeAPI' };
  }
  const timeoutMs = opts.timeoutMs || 10000;

  const ta = await fetchJson(`${TIMEAPI_BASE}/time/current/zone?timeZone=${encodeURIComponent(zone)}`, fetchImpl, timeoutMs);
  if (ta.ok && ta.json && ta.json.dateTime) {
    const dt = String(ta.json.dateTime);
    return {
      ok: true, kind: 'world-time', source: 'timeapi.io', zone,
      datetime: dt, date: dt.slice(0, 10), time: dt.slice(11, 19),
      utcOffset: ta.json.utcOffset || null, dst: !!ta.json.dstActive,
      dayOfWeek: ta.json.dayOfWeek || null,
    };
  }
  const taErr = ta.status ? `HTTP ${ta.status}` : (ta.error || 'ارتباط برقرار نشد');

  const wt = await fetchJson(`${WORLDTIMEAPI_BASE}/timezone/${encodeURIComponent(zone)}`, fetchImpl, timeoutMs);
  if (wt.ok && wt.json && wt.json.datetime) {
    const dt = String(wt.json.datetime);
    return {
      ok: true, kind: 'world-time', source: 'WorldTimeAPI', zone,
      datetime: dt, date: dt.slice(0, 10), time: dt.slice(11, 19),
      utcOffset: wt.json.utc_offset || null, dst: !!wt.json.dst,
      dayOfWeek: wt.json.day_of_week ?? null,
    };
  }
  const wtErr = wt.status ? `HTTP ${wt.status}` : (wt.error || 'ارتباط برقرار نشد');
  return {
    ok: false, zone,
    error: `ساعت زنده‌ی «${zone}» خوانده نشد (timeapi.io: ${taErr}؛ WorldTimeAPI: ${wtErr}) — ساعت محلی با Intl حساب شده و جداگانه برگشته است.`,
    source: 'timeapi.io + WorldTimeAPI',
  };
}

module.exports = { CITY_ZONES, resolveZone, getWorldTime, TIMEAPI_BASE, WORLDTIMEAPI_BASE };
