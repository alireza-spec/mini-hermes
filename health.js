// health.js — Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01, code only).
//
// Health / fitness review (the Muse-side health-review capability,
// adapted to a Telegram bot). Tracking + summary on data the user
// provides — the bot measures nothing itself and never diagnoses.
// No new dependencies, no installs (0 MB): node built-ins only.
//
// What it does:
//   - logEntry: weight (kg), steps, sleep hours, workout (type +
//     minutes), note — one dated entry per call, stored per user
//   - listEntries: the stored entries, newest first
//   - reviewSummary: averages + min/max + first-vs-last trend for
//     each metric the user actually logged, over a day window the
//     user picks. Metrics with no data are reported as "no data",
//     never filled in.
//   - A plain disclaimer rides on every summary: this is a log
//     summary, not medical advice; anything medical goes to a doctor.
// State lives in health.local.json (gitignored, 0600), same pattern
// as watchlist.js / calendar.js. Health data is the user's own and
// never leaves the bot's store.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const STORE_FILE = process.env.HEALTH_FILE || path.join(__dirname, 'health.local.json');
const DISCLAIMER = 'این فقط خلاصه‌ی رکوردهای خودت است، نه توصیه‌ی پزشکی و نه تشخیص؛ برای هر تصمیم پزشکی با پزشک حرف بزن.';

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object' && Array.isArray(j.entries)) return j;
  } catch { /* start empty */ }
  return { entries: [] };
}

function save(data) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] health save failed:', err.message); }
}

function num(v, name, min, max) {
  if (v === undefined || v === null || v === '') return { ok: true, value: null };
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) {
    return { ok: false, error: `«${name}» باید عدد بین ${min} تا ${max} باشد.` };
  }
  return { ok: true, value: n };
}

function logEntry(userId, e) {
  const weight = num(e && e.weightKg, 'وزن (کیلوگرم)', 20, 400);
  if (!weight.ok) return weight;
  const steps = num(e && e.steps, 'قدم‌ها', 0, 200000);
  if (!steps.ok) return steps;
  const sleep = num(e && e.sleepHours, 'ساعات خواب', 0, 24);
  if (!sleep.ok) return sleep;
  const workoutMin = num(e && e.workoutMinutes, 'دقیقه‌ی ورزش', 0, 1440);
  if (!workoutMin.ok) return workoutMin;
  if (weight.value === null && steps.value === null && sleep.value === null
    && workoutMin.value === null && !String((e && e.note) || '').trim()) {
    return { ok: false, error: 'دست‌کم یک مورد بده: وزن، قدم، خواب، ورزش یا یادداشت.' };
  }
  const data = load();
  const item = {
    id: `h${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    userId,
    date: (e && e.date) ? String(e.date).slice(0, 10) : new Date().toISOString().slice(0, 10),
    weightKg: weight.value,
    steps: steps.value,
    sleepHours: sleep.value,
    workoutMinutes: workoutMin.value,
    workoutType: String((e && e.workoutType) || '').slice(0, 100),
    note: String((e && e.note) || '').slice(0, 500),
    at: new Date().toISOString(),
  };
  data.entries.push(item);
  if (data.entries.length > 1000) data.entries = data.entries.slice(-1000);
  save(data);
  return { ok: true, entry: item };
}

function listEntries(userId, opts = {}) {
  const data = load();
  let arr = data.entries.filter((x) => x.userId === userId);
  if (opts.from) arr = arr.filter((x) => x.date >= opts.from);
  if (opts.to) arr = arr.filter((x) => x.date <= opts.to);
  arr.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const limit = Number(opts.limit) || 30;
  return { ok: true, entries: arr.slice(0, limit), count: arr.length };
}

function statsFor(values) {
  const xs = values.filter((v) => v !== null && v !== undefined);
  if (!xs.length) return { count: 0, avg: null, min: null, max: null, first: null, last: null, trend: 'no-data' };
  const sum = xs.reduce((a, b) => a + b, 0);
  const avg = Math.round((sum / xs.length) * 100) / 100;
  const first = xs[0];
  const last = xs[xs.length - 1];
  const trend = last > first ? 'up' : last < first ? 'down' : 'flat';
  return { count: xs.length, avg, min: Math.min(...xs), max: Math.max(...xs), first, last, trend };
}

function reviewSummary(userId, opts = {}) {
  const days = Number(opts.days) || 30;
  const from = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const data = load();
  const arr = data.entries
    .filter((x) => x.userId === userId && x.date >= from)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const byDate = {};
  for (const e of arr) {
    if (!byDate[e.date]) byDate[e.date] = [];
    byDate[e.date].push(e);
  }
  const daysLogged = Object.keys(byDate).length;
  const workoutMinutes = arr.reduce((s, e) => s + (e.workoutMinutes || 0), 0);
  const workoutDays = new Set(arr.filter((e) => e.workoutMinutes).map((e) => e.date)).size;
  return {
    ok: true, kind: 'health-review', days, from,
    daysLogged, entries: arr.length,
    weightKg: statsFor(arr.map((e) => e.weightKg)),
    steps: statsFor(arr.map((e) => e.steps)),
    sleepHours: statsFor(arr.map((e) => e.sleepHours)),
    workout: { totalMinutes: workoutMinutes, days: workoutDays },
    disclaimer: DISCLAIMER,
    note: arr.length === 0
      ? 'در این بازه هیچ رکوردی نیست — اول چند روز وزن/قدم/خواب/ورزش را بده تا خلاصه چیزی برای گفتن داشته باشد.'
      : undefined,
  };
}

module.exports = { logEntry, listEntries, reviewSummary, DISCLAIMER, STORE_FILE };
