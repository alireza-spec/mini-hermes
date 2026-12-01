// holidays.js — Mini-Hermes v6.4 public holidays (API inventory pass,
// 2026-12-02, code only — box OFF, no push).
//
// GAP IT CLOSES: `occasions-events` knew only six hardcoded Iranian
// occasions computed from the Jalali calendar. Any other country's
// public holidays had no source at all. Nager.Date fills that:
//
//   GET https://date.nager.at/api/v3/PublicHolidays/{year}/{countryCode}
//   GET https://date.nager.at/api/v3/NextPublicHolidays/{countryCode}
//   GET https://date.nager.at/api/v3/IsPublicHoliday/{countryCode}/{date}
//   GET https://date.nager.at/api/v3/AvailableCountries
// Free, no key, 100+ countries. Holiday objects carry date, localName,
// name (English), countryCode, fixed, global, counties, types —
// verified live from this VM 2026-12-02 (US 2026: HTTP 200, real
// entries; AvailableCountries: HTTP 200).
//
// IRAN LIMIT, PROVEN LIVE 2026-12-02: PublicHolidays/2026/IR returns
// HTTP 204 EMPTY — Nager.Date lists NO holidays for Iran. Iranian
// holidays stay on the Jalali-computed occasions in calendar.js (the
// correct source — Iranian holidays are Jalali-based); Nager is for
// every OTHER country. getHolidays('IR') therefore returns ok:true
// with an empty list + a plain note, never a fabricated list.
//
// APPROVAL GATE (user order 2026-12-02 00:20): READ-ONLY — fetching
// holiday lists changes nothing, needs NO approval. See
// docs/api-inventory.md.
// No new installs (0 MB): node built-ins + fetch only.
'use strict';

const NAGER_BASE = (process.env.HOLIDAYS_NAGER_BASE || 'https://date.nager.at/api/v3').replace(/\/$/, '');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function validCountry(code) {
  const c = String(code || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : null;
}

function validYear(year) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 1900 || y > 2099) return null;
  return y;
}

async function fetchJson(url, fetchImpl, timeoutMs) {
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 20000);
  try {
    const res = await run(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: ctrl.signal });
    if (res.status === 204) return { ok: true, status: 204, json: [] };
    if (!res.ok) return { ok: false, status: res.status };
    try { return { ok: true, json: await res.json() }; }
    catch { return { ok: false, error: 'پاسخ خوانا نبود.' }; }
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'timeout' : String(err.message || err) };
  } finally { clearTimeout(timer); }
}

function normHoliday(h) {
  if (!h || typeof h !== 'object') return null;
  const date = String(h.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return {
    date,
    localName: String(h.localName || '').slice(0, 200),
    name: String(h.name || '').slice(0, 200),
    countryCode: String(h.countryCode || '').toUpperCase(),
    global: h.global !== false,
    fixed: !!h.fixed,
    types: Array.isArray(h.types) ? h.types.slice(0, 5) : [],
  };
}

function normList(json) {
  if (!Array.isArray(json)) return [];
  return json.map(normHoliday).filter(Boolean).sort((a, b) => (a.date < b.date ? -1 : 1));
}

// Public holidays for a country + year. IR returns an empty list with
// a plain note (Nager has no Iran data — proven live, HTTP 204).
async function getHolidays(year, countryCode, fetchImpl, opts = {}) {
  const y = validYear(year === undefined || year === null || year === '' ? new Date().getFullYear() : year);
  if (!y) return { ok: false, error: `سال «${year}» درست نیست (۱۹۰۰ تا ۲۰۹۹).`, source: 'Nager.Date' };
  const cc = validCountry(countryCode);
  if (!cc) return { ok: false, error: `کد کشور «${countryCode}» درست نیست — کد دوحرفی ISO بده (مثل US، DE، TR).`, source: 'Nager.Date' };
  const r = await fetchJson(`${NAGER_BASE}/PublicHolidays/${y}/${cc}`, fetchImpl, opts.timeoutMs);
  if (!r.ok) {
    if (r.status === 404) return { ok: false, error: `کشور «${cc}» در Nager.Date نیست (۴۰۴) — کد را چک کن یا فهرست کشورها را بگو تا بدهم.`, source: 'Nager.Date' };
    return { ok: false, error: `تعطیلات «${cc}» خوانده نشد${r.status ? ` (HTTP ${r.status})` : ` (${r.error || 'ارتباط برقرار نشد'})`}.`, source: 'Nager.Date' };
  }
  const holidays = normList(r.json);
  const out = { ok: true, kind: 'holidays', source: 'Nager.Date', countryCode: cc, year: y, count: holidays.length, holidays };
  if (!holidays.length && cc === 'IR') {
    out.note = 'Nager.Date برای ایران تعطیلی ندارد (HTTP 204)؛ تعطیلات ایران جلالی‌اند و از مناسبت‌های ایرانی (تقویم جلالی) می‌آیند، نه از این منبع.';
  } else if (!holidays.length) {
    out.note = `برای «${cc}» در سال ${y} تعطیلی ثبت نشده است.`;
  }
  return out;
}

// Next public holidays worldwide or for one country.
async function nextHolidays(countryCode, fetchImpl, opts = {}) {
  const cc = countryCode ? validCountry(countryCode) : null;
  if (countryCode && !cc) return { ok: false, error: `کد کشور «${countryCode}» درست نیست — کد دوحرفی ISO بده.`, source: 'Nager.Date' };
  const url = cc ? `${NAGER_BASE}/NextPublicHolidays/${cc}` : `${NAGER_BASE}/NextPublicHolidaysWorldwide`;
  const r = await fetchJson(url, fetchImpl, opts.timeoutMs);
  if (!r.ok) {
    return { ok: false, error: `تعطیلات آینده خوانده نشد${r.status ? ` (HTTP ${r.status})` : ` (${r.error || 'ارتباط برقرار نشد'})`}.`, source: 'Nager.Date' };
  }
  const holidays = normList(r.json);
  return { ok: true, kind: 'holidays-next', source: 'Nager.Date', countryCode: cc, count: holidays.length, holidays: holidays.slice(0, 20) };
}

// Is a given date a public holiday in a country? date: YYYY-MM-DD.
async function isPublicHoliday(countryCode, date, fetchImpl, opts = {}) {
  const cc = validCountry(countryCode);
  if (!cc) return { ok: false, error: `کد کشور «${countryCode}» درست نیست — کد دوحرفی ISO بده.`, source: 'Nager.Date' };
  const d = String(date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { ok: false, error: `تاریخ «${date}» درست نیست — به شکل YYYY-MM-DD بده (مثل 2026-12-25).`, source: 'Nager.Date' };
  const r = await fetchJson(`${NAGER_BASE}/IsPublicHoliday/${cc}/${d}`, fetchImpl, opts.timeoutMs);
  if (!r.ok) {
    return { ok: false, error: `بررسی تعطیلی «${d}» نشد${r.status ? ` (HTTP ${r.status})` : ` (${r.error || 'ارتباط برقرار نشد'})`}.`, source: 'Nager.Date' };
  }
  return { ok: true, kind: 'is-holiday', source: 'Nager.Date', countryCode: cc, date: d, isHoliday: r.json === true };
}

async function listCountries(fetchImpl, opts = {}) {
  const r = await fetchJson(`${NAGER_BASE}/AvailableCountries`, fetchImpl, opts.timeoutMs);
  if (!r.ok || !Array.isArray(r.json)) {
    return { ok: false, error: `فهرست کشورها خوانده نشد${r.status ? ` (HTTP ${r.status})` : ` (${r.error || 'ارتباط برقرار نشد'})`}.`, source: 'Nager.Date' };
  }
  return {
    ok: true, kind: 'countries', source: 'Nager.Date',
    countries: r.json.map((c) => ({ code: c.countryCode, name: c.name })).filter((c) => c.code && c.name),
  };
}

module.exports = { NAGER_BASE, validCountry, validYear, getHolidays, nextHolidays, isPublicHoliday, listCountries, normHoliday };
