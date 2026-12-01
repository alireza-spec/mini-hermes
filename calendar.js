// calendar.js — Mini-Hermes v5 dated events + Iranian occasions.
//
// schedule.js has minute-based reminders only, no dated events, and
// its store file is owned by the Scheduler (writing to it from here
// would clobber reminders). So events live in their own file
// (CALENDAR_FILE, default calendar.local.json), same JSON + 0600
// pattern as watchlist.js. Occasions are computed from dates.js —
// Jalali -> Gregorian, never hand-written Gregorian dates.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const dates = require('./dates');

const STORE_FILE = process.env.CALENDAR_FILE || path.join(__dirname, 'calendar.local.json');

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object' && Array.isArray(j.events)) return j;
  } catch { /* start empty */ }
  return { events: [] };
}

function save(data) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] calendar save failed:', err.message); }
}

function addEvent(userId, ev) {
  const title = String((ev && ev.title) || '').trim();
  if (!title) return { ok: false, error: 'عنوان رویداد را بگو.' };
  const d = ev.date ? new Date(ev.date) : null;
  if (!d || Number.isNaN(d.getTime())) return { ok: false, error: 'تاریخ رویداد درست نیست (مثل 2026-12-20).' };
  const data = load();
  const item = {
    id: `e${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    userId, title,
    date: d.toISOString().slice(0, 10),
    time: String(ev.time || '').slice(0, 5) || null,
    note: String(ev.note || '').slice(0, 500),
    createdAt: new Date().toISOString(),
  };
  data.events.push(item);
  save(data);
  return { ok: true, event: item };
}

function listEvents(userId, from, to) {
  const data = load();
  let arr = data.events.filter((e) => e.userId === userId);
  if (from) arr = arr.filter((e) => e.date >= from);
  if (to) arr = arr.filter((e) => e.date <= to);
  arr.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  return { ok: true, events: arr };
}

function removeEvent(userId, id) {
  const data = load();
  const i = data.events.findIndex((e) => e.id === id && e.userId === userId);
  if (i < 0) return { ok: false, error: 'رویدادی با این شناسه پیدا نشد.' };
  const [gone] = data.events.splice(i, 1);
  save(data);
  return { ok: true, removed: gone };
}

// Iranian occasions, computed from the Jalali calendar (dates.js).
// Chaharshanbe Suri = the last Tuesday before 1 Farvardin.
function upcomingOccasions(year) {
  const gy = Number(year) || new Date().getFullYear();
  const jy = gy - 621; // the Jalali year that starts in this Gregorian year
  const defs = [
    { fa: 'نوروز', jm: 1, jd: 1 },
    { fa: 'سیزده‌به‌در', jm: 1, jd: 13 },
    { fa: 'تیرگان', jm: 4, jd: 13 },
    { fa: 'مهرگان', jm: 7, jd: 16 },
    { fa: 'یلدا (شب چله)', jm: 9, jd: 30 },
    { fa: 'سده', jm: 11, jd: 10 },
  ];
  const out = defs.map((d) => {
    const g = dates.jalaliToGregorian(jy, d.jm, d.jd);
    return { name: d.fa, jalali: `${d.jd} ${dates.JALALI_MONTHS_FA[d.jm - 1]} ${jy}`, gregorian: `${g.year}-${String(g.month).padStart(2, '0')}-${String(g.day).padStart(2, '0')}` };
  });
  // Chaharshanbe Suri: last Tuesday before Nowruz day.
  const nowruz = new Date(`${out[0].gregorian}T12:00:00Z`);
  const suri = new Date(nowruz);
  suri.setUTCDate(suri.getUTCDate() - 1);
  while (suri.getUTCDay() !== 2) suri.setUTCDate(suri.getUTCDate() - 1);
  const sj = dates.gregorianToJalali(suri);
  out.push({ name: 'چهارشنبه‌سوری', jalali: `${sj.day} ${sj.monthName} ${sj.year}`, gregorian: suri.toISOString().slice(0, 10) });
  out.sort((a, b) => a.gregorian.localeCompare(b.gregorian));
  return { ok: true, year: gy, occasions: out };
}

module.exports = { addEvent, listEvents, removeEvent, upcomingOccasions, STORE_FILE };
