// Codespaces quota tracker — measured run time of THIS bot only.
//
// HONEST LIMIT, read before trusting the numbers: the bot cannot read
// GitHub's remaining free quota from inside the codespace (no token
// with that scope exists), so these counters are the bot's own measured
// run time — minutes the bot process itself was alive, bucketed by
// calendar day and month in the Asia/Tehran timezone (the user's day
// boundary, not UTC). If the codespace is used for other work, or the
// bot is restarted outside this process, the real remaining quota is
// LOWER than what /limits shows. Never present these figures as
// GitHub's official remaining quota.
//
// Budgets (env, defaults = the free plan on a 2-core box):
//   CODESPACE_MONTHLY_HOURS=60  (60 h x 2 cores = 120 core-hours,
//   the same 120 the static QUOTA block in server.js quotes)
//   CODESPACE_DAILY_HOURS=2
// Persistence: usage.json in the repo root, minute counters only, no
// secrets — gitignored, never committed. Heartbeat persists every 60 s
// so a hard kill / codespace auto-stop loses at most ~1 minute; the
// session is also flushed on SIGTERM / SIGINT (server.js shutdown).
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const TIMEZONE = 'Asia/Tehran';
const MONTHLY_BUDGET_MIN = Number(process.env.CODESPACE_MONTHLY_HOURS || 60) * 60;
const DAILY_BUDGET_MIN = Number(process.env.CODESPACE_DAILY_HOURS || 2) * 60;
const USAGE_FILE = process.env.USAGE_FILE_PATH || path.join(__dirname, 'usage.json');
const HEARTBEAT_MS = 60 * 1000;

// Tehran calendar parts (Gregorian calendar, Asia/Tehran offset).
function tehranParts(date) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const parts = fmt.formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t).value;
  return { year: Number(get('year')), month: Number(get('month')), day: Number(get('day')) };
}

function dayKey(p) {
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function monthKey(p) {
  return `${p.year}-${String(p.month).padStart(2, '0')}`;
}

function daysInMonth(year, month) {
  // month is 1-based; day 0 of the next month = last day of this one.
  return new Date(Date.UTC(year, month, 0)).getDate();
}

function daysLeftInMonth(date) {
  const p = tehranParts(date);
  return daysInMonth(p.year, p.month) - p.day + 1; // including today
}

// Short human duration: "45 دقیقه" / "2 ساعت و 30 دقیقه" / "3 ساعت".
function fmtDuration(min) {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} دقیقه`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r === 0 ? `${h} ساعت` : `${h} ساعت و ${r} دقیقه`;
}

// Pure snapshot math — no file, no clock reads inside; everything the
// caller needs is passed in, so tests can freeze time.
function computeSnapshot({ days, now, sessionStart, lastFlush, monthlyBudgetMin, dailyBudgetMin }) {
  const date = new Date(now);
  const p = tehranParts(date);
  const dk = dayKey(p);
  const mk = monthKey(p);
  // Unflushed minutes of the running session belong to today. The
  // heartbeat flushes every 60 s, so at most ~1 minute can land on the
  // wrong side of a midnight rollover — negligible for a quota tracker.
  const unflushed = (sessionStart && lastFlush)
    ? Math.max(0, (now - lastFlush) / 60000) : 0;
  const dayUsed = (days[dk] || 0) + unflushed;
  let monthUsed = unflushed;
  for (const [k, v] of Object.entries(days)) {
    if (k.startsWith(mk)) monthUsed += v;
  }
  const dayRemaining = Math.max(0, dailyBudgetMin - dayUsed);
  const monthRemaining = Math.max(0, monthlyBudgetMin - monthUsed);
  const daysLeft = daysLeftInMonth(date);
  return {
    dayUsed,
    dayRemaining,
    monthUsed,
    monthRemaining,
    sessionMin: sessionStart ? Math.max(0, (now - sessionStart) / 60000) : 0,
    daysLeft,
    paceMinPerDay: daysLeft > 0 ? monthRemaining / daysLeft : monthRemaining,
    dayWarn: dayRemaining < 15,
    monthWarn: monthRemaining < 5 * 60,
    dailyBudgetMin,
    monthlyBudgetMin,
  };
}

function emptyData() {
  return { version: 1, days: {} };
}

function createTracker({ file = USAGE_FILE, monthlyBudgetMin = MONTHLY_BUDGET_MIN, dailyBudgetMin = DAILY_BUDGET_MIN } = {}) {
  let data = emptyData();
  let sessionStart = null;
  let lastFlush = null;

  function load() {
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (j && typeof j === 'object' && j.days && typeof j.days === 'object') {
        // Hardening (v4): a corrupt or hand-edited usage.json (bad key
        // or non-numeric value) used to poison every snapshot with NaN,
        // so /limits showed NaN. Keep only well-formed day buckets;
        // drop the rest instead of trusting the file.
        const clean = {};
        for (const [k, v] of Object.entries(j.days)) {
          if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
            clean[k] = v;
          }
        }
        data = { version: 1, days: clean };
      }
    } catch { /* missing or corrupt: start from zero, never crash the bot */ }
  }

  function save() {
    try {
      fs.writeFileSync(file, JSON.stringify(data, null, 1));
    } catch (err) {
      console.log('[mini-hermes] quota save failed:', err.message);
    }
  }

  // Move minutes since the last flush into today's Tehran bucket.
  function flush(now) {
    if (!sessionStart || !lastFlush) return;
    const mins = (now - lastFlush) / 60000;
    if (mins <= 0) return;
    const key = dayKey(tehranParts(new Date(now)));
    data.days[key] = Math.round(((data.days[key] || 0) + mins) * 10) / 10;
    lastFlush = now;
    save();
  }

  function startSession(now = Date.now()) {
    load();
    sessionStart = now;
    lastFlush = now;
  }

  function heartbeat(now = Date.now()) {
    flush(now);
  }

  function closeSession(now = Date.now()) {
    flush(now);
    sessionStart = null;
    lastFlush = null;
  }

  function snapshot(now = Date.now()) {
    return computeSnapshot({
      days: data.days,
      now,
      sessionStart,
      lastFlush,
      monthlyBudgetMin,
      dailyBudgetMin,
    });
  }

  return {
    load, save, startSession, heartbeat, closeSession, snapshot, flush,
    get file() { return file; },
    get days() { return data.days; },
    get monthlyBudgetMin() { return monthlyBudgetMin; },
    get dailyBudgetMin() { return dailyBudgetMin; },
  };
}

// Default singleton: the one server.js uses (env paths + budgets).
const tracker = createTracker();

module.exports = {
  createTracker,
  computeSnapshot,
  tehranParts,
  dayKey,
  monthKey,
  daysInMonth,
  daysLeftInMonth,
  fmtDuration,
  HEARTBEAT_MS,
  TIMEZONE,
  startSession: (now) => tracker.startSession(now),
  heartbeat: (now) => tracker.heartbeat(now),
  closeSession: (now) => tracker.closeSession(now),
  snapshot: (now) => tracker.snapshot(now),
};
