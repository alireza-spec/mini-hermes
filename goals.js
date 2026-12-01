// goals.js — Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01, code only).
//
// Durable goals + commitments (the Muse-side goals/tracking capability,
// adapted to a Telegram bot). No new dependencies, no installs (0 MB):
// only node built-ins + one JSON store, same 0600 pattern as
// watchlist.js / calendar.js / schedule.js.
//
// What it does:
//   - addGoal / listGoals / updateGoal (progress log entries with a
//     real date + note) / completeGoal / deleteGoal
//   - addCommitment / listCommitments (a dated promise: what, to whom,
//     by when, done or not)
//   - progressSummary: per-goal percent from its own log, never guessed
// State lives in goals.local.json (gitignored, like the other
// *.local.json stores) and survives a bot restart. Timers do NOT
// survive a codespace stop — a goal never "reminds" by itself; the
// reminder leg is schedule.js (reminders-notes), which is the honest
// split: goals remember, the scheduler nudges while the bot is awake.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const approval = require('./approval');

const STORE_FILE = process.env.GOALS_FILE || path.join(__dirname, 'goals.local.json');

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object' && Array.isArray(j.goals)) {
      return { goals: j.goals, commitments: Array.isArray(j.commitments) ? j.commitments : [] };
    }
  } catch { /* start empty */ }
  return { goals: [], commitments: [] };
}

function save(data) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] goals save failed:', err.message); }
}

function nowIso() { return new Date().toISOString(); }
function newId(prefix) { return `${prefix}${Date.now()}-${Math.floor(Math.random() * 10000)}`; }

function percentOf(goal) {
  if (!goal.target || Number(goal.target) <= 0) return goal.done ? 100 : 0;
  const done = Number(goal.current || 0);
  return Math.max(0, Math.min(100, Math.round((done / Number(goal.target)) * 100)));
}

function publicGoal(g) {
  return { ...g, percent: percentOf(g) };
}

function addGoal(userId, g) {
  const title = String((g && g.title) || '').trim();
  if (!title) return { ok: false, error: 'عنوان هدف را بگو.' };
  const data = load();
  const item = {
    id: newId('g'),
    userId,
    title: title.slice(0, 200),
    detail: String(g.detail || '').slice(0, 500),
    target: g.target !== undefined && g.target !== null && g.target !== '' ? Number(g.target) : null,
    unit: String(g.unit || '').slice(0, 30),
    current: 0,
    deadline: g.deadline ? String(g.deadline).slice(0, 10) : null,
    done: false,
    log: [],
    createdAt: nowIso(),
  };
  if (item.target !== null && (!Number.isFinite(item.target) || item.target <= 0)) {
    return { ok: false, error: 'هدف عددی (target) باید عدد مثبت باشد.' };
  }
  data.goals.push(item);
  save(data);
  return { ok: true, goal: publicGoal(item) };
}

function listGoals(userId, opts = {}) {
  const data = load();
  let arr = data.goals.filter((g) => g.userId === userId);
  if (opts.onlyOpen) arr = arr.filter((g) => !g.done);
  if (opts.onlyDone) arr = arr.filter((g) => g.done);
  arr.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  return { ok: true, goals: arr.map(publicGoal), count: arr.length };
}

function findGoal(data, userId, id) {
  return data.goals.find((g) => g.id === id && g.userId === userId);
}

// Log progress: { value } sets the current number (target-based),
// { note } appends a dated note. At least one of the two is required.
// The percent is always computed from the stored numbers, never typed.
function updateGoal(userId, id, upd) {
  const data = load();
  const g = findGoal(data, userId, id);
  if (!g) return { ok: false, error: 'هدفی با این شناسه پیدا نشد.' };
  if (g.done) return { ok: false, error: 'این هدف تمام شده؛ برای ادامه‌اش یک هدف تازه بساز.' };
  const hasValue = upd && upd.value !== undefined && upd.value !== null && upd.value !== '';
  const note = String((upd && upd.note) || '').trim().slice(0, 500);
  if (!hasValue && !note) return { ok: false, error: 'مقدار تازه یا یادداشت پیشرفت را بگو.' };
  if (hasValue) {
    const v = Number(upd.value);
    if (!Number.isFinite(v) || v < 0) return { ok: false, error: 'مقدار پیشرفت باید عدد باشد.' };
    g.current = v;
  }
  g.log.push({ at: nowIso(), value: hasValue ? Number(upd.value) : g.current, note });
  if (g.log.length > 200) g.log = g.log.slice(-200);
  if (g.target && g.current >= g.target) g.done = true;
  save(data);
  return { ok: true, goal: publicGoal(g) };
}

function completeGoal(userId, id) {
  const data = load();
  const g = findGoal(data, userId, id);
  if (!g) return { ok: false, error: 'هدفی با این شناسه پیدا نشد.' };
  g.done = true;
  if (g.target) g.current = g.target;
  g.log.push({ at: nowIso(), value: g.current, note: 'تمام شد.' });
  save(data);
  return { ok: true, goal: publicGoal(g) };
}

function deleteGoal(userId, id, opts = {}) {
  const data = load();
  const i = data.goals.findIndex((g) => g.id === id && g.userId === userId);
  if (i < 0) return { ok: false, error: 'هدفی با این شناسه پیدا نشد.' };
  const g = data.goals[i];
  // APPROVAL GATE (user 2026-12-02 00:20): delete is irreversible —
  // propose first (تایید/لغو card, 5-min expiry, single use); the
  // server 'skill-confirm' executor re-runs with confirmed:true on
  // تایید, carrying confirmArgs so the action survives the re-run.
  if (!opts || opts.confirmed !== true) {
    return approval.propose('goal-delete',
      `هدف «${g.title}» حذف شود؟ این کار برگشت ندارد.`,
      { action: 'delete', id: g.id });
  }
  const [gone] = data.goals.splice(i, 1);
  save(data);
  return { ok: true, removed: publicGoal(gone) };
}

// --- Commitments (dated promises) ---------------------------------------
// A commitment is not a goal: it has a who + a by-when, and it is
// either kept or missed — no percent. The bot only records what the
// user states; it never invents a commitment.
function addCommitment(userId, c) {
  const what = String((c && c.what) || '').trim();
  if (!what) return { ok: false, error: 'تعهد را بگو (چه کاری؟).' };
  const data = load();
  const item = {
    id: newId('c'),
    userId,
    what: what.slice(0, 300),
    who: String(c.who || '').slice(0, 100),
    due: c.due ? String(c.due).slice(0, 10) : null,
    done: false,
    createdAt: nowIso(),
  };
  data.commitments.push(item);
  save(data);
  return { ok: true, commitment: item };
}

function listCommitments(userId, opts = {}) {
  const data = load();
  let arr = data.commitments.filter((c) => c.userId === userId);
  if (opts.onlyOpen) arr = arr.filter((c) => !c.done);
  if (opts.onlyDone) arr = arr.filter((c) => c.done);
  arr.sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')));
  return { ok: true, commitments: arr, count: arr.length };
}

function completeCommitment(userId, id) {
  const data = load();
  const c = data.commitments.find((x) => x.id === id && x.userId === userId);
  if (!c) return { ok: false, error: 'تعهدی با این شناسه پیدا نشد.' };
  c.done = true;
  save(data);
  return { ok: true, commitment: c };
}

module.exports = {
  addGoal, listGoals, updateGoal, completeGoal, deleteGoal,
  addCommitment, listCommitments, completeCommitment, STORE_FILE,
};
