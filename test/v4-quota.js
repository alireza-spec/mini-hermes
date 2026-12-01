// v4 quota tests — standalone, offline. Run: node test/v4-quota.js
// (exit 0 = all pass). Covers: day/month bucket math, Tehran day
// boundary, heartbeat accumulation, snapshot remaining math,
// persistence round-trip (usage.json in /tmp), and the v4 load()
// hardening (corrupt day values must not poison snapshots with NaN).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const quota = require('../quota');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
}

const approx = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// --- 1. Tehran calendar parts + midnight boundary ---------------------------
// 2026-11-30 20:29 UTC = 2026-11-30 23:59 Tehran (UTC+3:30).
// 2026-11-30 20:30 UTC = 2026-12-01 00:00 Tehran.
check('tehranParts: 20:29 UTC is still Nov 30 in Tehran',
  quota.dayKey(quota.tehranParts(new Date(Date.UTC(2026, 10, 30, 20, 29)))) === '2026-11-30');
check('tehranParts: 20:30 UTC is already Dec 1 in Tehran',
  quota.dayKey(quota.tehranParts(new Date(Date.UTC(2026, 10, 30, 20, 30)))) === '2026-12-01');
check('monthKey: Dec 1 -> 2026-12',
  quota.monthKey(quota.tehranParts(new Date(Date.UTC(2026, 11, 1, 12, 0)))) === '2026-12');

// --- 2. daysInMonth / daysLeftInMonth ---------------------------------------
check('daysInMonth: Dec 2026 has 31 days', quota.daysInMonth(2026, 12) === 31);
check('daysInMonth: Feb 2026 (non-leap) has 28 days', quota.daysInMonth(2026, 2) === 28);
check('daysInMonth: Feb 2024 (leap) has 29 days', quota.daysInMonth(2024, 2) === 29);
check('daysLeftInMonth: Dec 1 -> 31 (today included)',
  quota.daysLeftInMonth(new Date(Date.UTC(2026, 11, 1, 12, 0))) === 31);
check('daysLeftInMonth: Dec 31 -> 1',
  quota.daysLeftInMonth(new Date(Date.UTC(2026, 11, 31, 12, 0))) === 1);

// --- 3. computeSnapshot: day/month bucket math ------------------------------
// Noon UTC Dec 1 = 15:30 Tehran Dec 1. 30 min used today, 45 min
// yesterday (Nov 30, must NOT count toward December).
const snap = quota.computeSnapshot({
  days: { '2026-12-01': 30, '2026-11-30': 45, '2026-11-15': 120 },
  now: Date.UTC(2026, 11, 1, 12, 0),
  sessionStart: null, lastFlush: null,
  monthlyBudgetMin: 3600, dailyBudgetMin: 120,
});
check('snapshot: dayUsed counts today only (30)', approx(snap.dayUsed, 30), `dayUsed=${snap.dayUsed}`);
check('snapshot: monthUsed excludes last month (30, not 195)', approx(snap.monthUsed, 30), `monthUsed=${snap.monthUsed}`);
check('snapshot: dayRemaining = 120 - 30', approx(snap.dayRemaining, 90), `dayRemaining=${snap.dayRemaining}`);
check('snapshot: monthRemaining = 3600 - 30', approx(snap.monthRemaining, 3570), `monthRemaining=${snap.monthRemaining}`);
check('snapshot: daysLeft = 31 on Dec 1', snap.daysLeft === 31, `daysLeft=${snap.daysLeft}`);
check('snapshot: pace = monthRemaining / daysLeft', approx(snap.paceMinPerDay, 3570 / 31), `pace=${snap.paceMinPerDay}`);
check('snapshot: no warnings when plenty remains', snap.dayWarn === false && snap.monthWarn === false);

// Unflushed session minutes belong to today and are counted once.
const snap2 = quota.computeSnapshot({
  days: { '2026-12-01': 30 },
  now: Date.UTC(2026, 11, 1, 12, 0),
  sessionStart: Date.UTC(2026, 11, 1, 11, 0),
  lastFlush: Date.UTC(2026, 11, 1, 11, 50),
  monthlyBudgetMin: 3600, dailyBudgetMin: 120,
});
check('snapshot: unflushed 10 min added to today once (40)',
  approx(snap2.dayUsed, 40) && approx(snap2.monthUsed, 40), `day=${snap2.dayUsed} month=${snap2.monthUsed}`);
check('snapshot: sessionMin = 60', approx(snap2.sessionMin, 60), `sessionMin=${snap2.sessionMin}`);

// Over-budget clamps at zero, warnings fire.
const snap3 = quota.computeSnapshot({
  days: { '2026-12-01': 200 },
  now: Date.UTC(2026, 11, 1, 12, 0),
  sessionStart: null, lastFlush: null,
  monthlyBudgetMin: 60, dailyBudgetMin: 120,
});
check('snapshot: remaining clamps at 0, never negative',
  snap3.dayRemaining === 0 && snap3.monthRemaining === 0, `day=${snap3.dayRemaining} month=${snap3.monthRemaining}`);
check('snapshot: dayWarn + monthWarn fire when low',
  snap3.dayWarn === true && snap3.monthWarn === true);

// --- 4. fmtDuration ----------------------------------------------------------
check('fmtDuration: 45 -> "45 دقیقه"', quota.fmtDuration(45) === '45 دقیقه');
check('fmtDuration: 60 -> "1 ساعت"', quota.fmtDuration(60) === '1 ساعت');
check('fmtDuration: 150 -> "2 ساعت و 30 دقیقه"', quota.fmtDuration(150) === '2 ساعت و 30 دقیقه');
check('fmtDuration: negative clamps to 0', quota.fmtDuration(-5) === '0 دقیقه');

// --- 5. Heartbeat accumulation + persistence round-trip ---------------------
const tmpFile = path.join(os.tmpdir(), `mini-hermes-v4-quota-${Date.now()}.json`);
const t0 = Date.UTC(2026, 11, 2, 9, 0); // Dec 2, 12:30 Tehran
const tr1 = quota.createTracker({ file: tmpFile, monthlyBudgetMin: 3600, dailyBudgetMin: 120 });
tr1.startSession(t0);
tr1.heartbeat(t0 + 90 * 1000);   // +1.5 min
tr1.heartbeat(t0 + 150 * 1000);  // +1.0 min -> 2.5 total
const s1 = tr1.snapshot(t0 + 150 * 1000);
check('heartbeat: 2.5 min accumulated into today bucket',
  approx(s1.dayUsed, 2.5), `dayUsed=${s1.dayUsed}`);
check('heartbeat: usage.json written to disk', fs.existsSync(tmpFile));
const stored = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
check('heartbeat: stored day total is 2.5',
  approx(stored.days['2026-12-02'], 2.5), JSON.stringify(stored.days));

// New tracker loads the same file: same snapshot.
const tr2 = quota.createTracker({ file: tmpFile, monthlyBudgetMin: 3600, dailyBudgetMin: 120 });
tr2.startSession(t0 + 150 * 1000);
const s2 = tr2.snapshot(t0 + 150 * 1000);
check('persistence: reloaded tracker sees the same 2.5 min',
  approx(s2.dayUsed, 2.5), `dayUsed=${s2.dayUsed}`);

// closeSession flushes the tail and stops accumulation.
tr2.heartbeat(t0 + 210 * 1000); // +1.0 min -> 3.5 total
tr2.closeSession(t0 + 240 * 1000); // +0.5 min flushed on close -> 4.0
const s3 = tr2.snapshot(t0 + 600 * 1000); // 6 min later, session closed
check('closeSession: tail flushed (4.0 min) and no further accumulation',
  approx(s3.dayUsed, 4.0), `dayUsed=${s3.dayUsed}`);
check('closeSession: sessionMin is 0 after close', approx(s3.sessionMin, 0), `sessionMin=${s3.sessionMin}`);

// Heartbeat before startSession is a no-op, never crashes.
const tr3 = quota.createTracker({ file: path.join(os.tmpdir(), `mini-hermes-v4-quota-never-${Date.now()}.json`) });
let threw = false;
try { tr3.heartbeat(Date.now()); tr3.closeSession(Date.now()); } catch { threw = true; }
check('heartbeat/close before start: no-op, no crash', !threw);
check('snapshot before start: zero usage, zero session',
  approx(tr3.snapshot().dayUsed, 0) && approx(tr3.snapshot().sessionMin, 0));

// --- 6. v4 hardening: corrupt day values must not poison snapshots --------
const badFile = path.join(os.tmpdir(), `mini-hermes-v4-quota-bad-${Date.now()}.json`);
fs.writeFileSync(badFile, JSON.stringify({
  version: 1,
  days: { '2026-12-02': 10, '2026-12-03': 'oops', 'junk-key': 99, '2026-12-04': -5, '2026-12-05': null },
}));
const trBad = quota.createTracker({ file: badFile, monthlyBudgetMin: 3600, dailyBudgetMin: 120 });
trBad.startSession(Date.UTC(2026, 11, 2, 9, 0));
const sBad = trBad.snapshot(Date.UTC(2026, 11, 2, 9, 0));
check('corrupt load: good bucket kept (10 min on Dec 2)',
  approx(sBad.dayUsed, 10), `dayUsed=${sBad.dayUsed}`);
check('corrupt load: snapshot is finite (no NaN from bad values)',
  Number.isFinite(sBad.dayUsed) && Number.isFinite(sBad.monthUsed) && Number.isFinite(sBad.dayRemaining));
check('corrupt load: bad keys dropped from stored days',
  Object.keys(trBad.days).join(',') === '2026-12-02', JSON.stringify(trBad.days));

// Corrupt JSON file entirely -> starts from zero, never crashes.
const badJson = path.join(os.tmpdir(), `mini-hermes-v4-quota-badjson-${Date.now()}.json`);
fs.writeFileSync(badJson, '{not json');
const trBadJson = quota.createTracker({ file: badJson });
trBadJson.startSession(Date.now());
check('corrupt JSON file: starts from zero, no crash',
  approx(trBadJson.snapshot().dayUsed, 0));

// --- cleanup + verdict -------------------------------------------------------
for (const f of [tmpFile, badFile, badJson]) { try { fs.unlinkSync(f); } catch { /* ignore */ } }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) process.exitCode = 1;
