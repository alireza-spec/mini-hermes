// alerts.js — Mini-Hermes v6 sports reminders & alerts.
//
// The reminder is DRIVEN BY THE LIVE FEED, not a fixed timer: checkAlerts()
// fetches live scores (FotMob/SofaScore/ESPN chain), matches them against
// the user's followed teams (sports.js), and diffs the score/status
// against a stored baseline (alerts.local.json, ALERTS_FILE). An alert
// fires only on a REAL change — a goal, a status change, a match
// starting — never on a schedule tick alone. scheduleAlerts() stores
// the job (team + interval); at fire time the caller re-runs
// checkAlerts() and sends whatever it returns.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const knowledge = require('./knowledge');
const sports = require('./sports');

const STORE_FILE = process.env.ALERTS_FILE || path.join(__dirname, 'alerts.local.json');

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object') return { baselines: {}, jobs: [], ...j };
  } catch { /* start empty */ }
  return { baselines: {}, jobs: [] };
}

function save(data) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] alerts save failed:', err.message); }
}

function matchKey(m) {
  return `${m.league || ''}|${m.home || ''}|${m.away || ''}`;
}

async function checkAlerts(userId, fetchImpl) {
  const follows = sports.listFollows(userId);
  const followed = (follows.ok ? follows.teams : []).map((t) => t.team);
  if (!followed.length) {
    return { ok: false, error: 'هنوز تیمی دنبال نمی‌شود — اول با مهارت sports-setup یک تیم را دنبال کن تا هشدار مسابقه معنا داشته باشد.' };
  }
  const scores = await knowledge.liveScores(fetchImpl);
  if (!scores.ok) return { ok: false, error: `نتایج زنده خوانده نشد: ${scores.error}`, source: scores.source, failed: scores.failed || [] };
  const matches = scores.matches || [];
  const mine = matches.filter((m) => followed.some((t) => {
    const tl = t.toLowerCase();
    return (m.home || '').toLowerCase().includes(tl) || (m.away || '').toLowerCase().includes(tl)
      || tl.includes((m.home || '').toLowerCase()) || tl.includes((m.away || '').toLowerCase());
  }));
  const data = load();
  const key = String(userId);
  const prev = data.baselines[key] || {};
  const alerts = [];
  const now = {};
  for (const m of mine) {
    const k = matchKey(m);
    const cur = { homeScore: m.homeScore ?? null, awayScore: m.awayScore ?? null, status: m.status || '', time: m.time || '' };
    now[k] = cur;
    const p = prev[k];
    if (!p) {
      alerts.push({ type: 'match-found', match: m, text: `مسابقه: ${m.home} ${m.homeScore ?? '-'} : ${m.awayScore ?? '-'} ${m.away} (${m.status || m.league})` });
    } else {
      if (p.homeScore !== cur.homeScore || p.awayScore !== cur.awayScore) {
        alerts.push({ type: 'score-change', match: m, from: `${p.homeScore ?? '-'}:${p.awayScore ?? '-'}`, to: `${cur.homeScore ?? '-'}:${cur.awayScore ?? '-'}`, text: `گل! ${m.home} ${cur.homeScore ?? '-'} : ${cur.awayScore ?? '-'} ${m.away} (قبلاً ${p.homeScore ?? '-'}:${p.awayScore ?? '-'})` });
      } else if (p.status !== cur.status && cur.status) {
        alerts.push({ type: 'status-change', match: m, from: p.status, to: cur.status, text: `وضعیت عوض شد: ${m.home} - ${m.away} → ${cur.status}` });
      }
    }
  }
  data.baselines[key] = now;
  save(data);
  return {
    ok: true, source: scores.source, followed, checkedMatches: mine.length,
    matches: mine.map((m) => ({ league: m.league, home: m.home, away: m.away, homeScore: m.homeScore, awayScore: m.awayScore, status: m.status })),
    alerts, alertCount: alerts.length,
    note: alerts.length ? 'هشدارها فقط از تغییر واقعی در فید زنده آمدند.' : 'تغییری نسبت به آخرین بررسی نبود؛ هشداری نیست.',
  };
}

function scheduleAlerts(scheduler, userId, chatId, intervalMinutes) {
  const interval = Number(intervalMinutes) || 30;
  if (interval < 5 || interval > 60 * 24) return { ok: false, error: 'فاصله‌ی بررسی هشدار باید بین ۵ دقیقه تا ۲۴ ساعت باشد.' };
  const data = load();
  const job = { id: `al${Date.now()}-${Math.floor(Math.random() * 10000)}`, userId, chatId, intervalMinutes: interval, createdAt: new Date().toISOString() };
  data.jobs.push(job);
  save(data);
  // The Scheduler fires the job; the caller re-runs checkAlerts() at
  // fire time and sends the alerts. The job is stored here so a
  // restart can re-arm it from this file.
  const armed = scheduler.addReport(userId, chatId, 'sports-alerts', interval, interval);
  if (!armed.ok) return armed;
  return { ok: true, job, schedulerJob: armed, note: 'هشدارها با هر بررسی از فید زنده خوانده می‌شوند، نه با تایمر ثابت.' };
}

function listAlertJobs(userId) {
  const data = load();
  return { ok: true, jobs: (data.jobs || []).filter((j) => j.userId === userId) };
}

module.exports = { STORE_FILE, checkAlerts, scheduleAlerts, listAlertJobs };
