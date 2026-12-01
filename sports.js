// sports.js — Mini-Hermes v5 sports follows (watchlist.js pattern)
// + sports unit conversions and match-time conversion.
//
// Follows live in their own JSON store (SPORTS_FILE, default
// sports.local.json), same load/save + 0600 pattern as watchlist.js.
// Conversions are pure arithmetic + Intl timezones — no model math.
// Jalali match dates come from dates.js.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const dates = require('./dates');

const STORE_FILE = process.env.SPORTS_FILE || path.join(__dirname, 'sports.local.json');

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object') return j;
  } catch { /* start empty */ }
  return {};
}

function save(data) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] sports save failed:', err.message); }
}

function followTeam(userId, team, league) {
  const t = String(team || '').trim();
  if (!t) return { ok: false, error: 'نام تیم را بگو.' };
  const data = load();
  const key = String(userId);
  if (!data[key]) data[key] = [];
  if (data[key].some((f) => f.team.toLowerCase() === t.toLowerCase())) {
    return { ok: false, error: `«${t}» از قبل دنبال می‌شود.` };
  }
  const entry = { team: t, league: String(league || '').slice(0, 100) || null, followedAt: new Date().toISOString() };
  data[key].push(entry);
  save(data);
  return { ok: true, entry, count: data[key].length };
}

function listFollows(userId) {
  const data = load();
  return { ok: true, teams: data[String(userId)] || [] };
}

function unfollowTeam(userId, team) {
  const data = load();
  const key = String(userId);
  const arr = data[key] || [];
  const i = arr.findIndex((f) => f.team.toLowerCase() === String(team || '').trim().toLowerCase());
  if (i < 0) return { ok: false, error: `«${team}» دنبال نمی‌شود.` };
  const [gone] = arr.splice(i, 1);
  save(data);
  return { ok: true, removed: gone, count: arr.length };
}

const UNITS = {
  'km/h->mph': (v) => v * 0.621371,
  'mph->km/h': (v) => v * 1.60934,
  'm->ft': (v) => v * 3.28084,
  'ft->m': (v) => v * 0.3048,
  'km->mile': (v) => v * 0.621371,
  'mile->km': (v) => v * 1.60934,
  'kg->lb': (v) => v * 2.20462,
  'lb->kg': (v) => v * 0.453592,
  'cm->in': (v) => v * 0.393701,
  'in->cm': (v) => v * 2.54,
};

function convert(value, from, to) {
  const v = Number(value);
  if (!Number.isFinite(v)) return { ok: false, error: 'عدد تبدیل درست نیست.' };
  const key = `${String(from).trim()}->${String(to).trim()}`;
  const fn = UNITS[key];
  if (!fn) return { ok: false, error: `تبدیل «${from} به ${to}» پشتیبانی نمی‌شود. تبدیل‌های موجود: ${Object.keys(UNITS).join('، ')}` };
  return { ok: true, value: v, from, to, result: +fn(v).toFixed(2) };
}

// Match time in a timezone + the Jalali date (dates.js).
function matchTime(isoDate, timeZone) {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return { ok: false, error: 'زمان مسابقه درست نیست.' };
  const tz = timeZone || 'Asia/Tehran';
  let local;
  try {
    local = new Intl.DateTimeFormat('fa-IR', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' }).format(d);
  } catch {
    return { ok: false, error: `منطقه‌ی زمانی «${tz}» درست نیست.` };
  }
  return { ok: true, utc: d.toISOString(), timeZone: tz, local, jalali: dates.formatJalali(d) };
}

module.exports = { followTeam, listFollows, unfollowTeam, convert, matchTime, UNITS, STORE_FILE };
