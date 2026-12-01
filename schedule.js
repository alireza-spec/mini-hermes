// schedule.js — Mini-Hermes v3 in-process scheduler.
// The codespace has NO cron and it SLEEPS when idle, so scheduled
// sends only fire while the bot is awake and running — that limit is
// stated in every reply that creates a schedule, never hidden.
// What it does: reminders (one-shot, by minutes), notes (per-user
// JSON, read back by date), page watcher (fetch + hash diff),
// price watcher (fetch a page, extract a number, alert on change).
// State lives in schedules.local.json (gitignored) and survives a
// bot restart; timers do not survive a codespace stop — on startup
// the scheduler re-arms every stored reminder/watcher.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const STORE_FILE = process.env.SCHEDULES_FILE
  || path.join(__dirname, 'schedules.local.json');

function loadStore() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object') return { reminders: [], watchers: [], notes: {}, reports: [], ...j };
  } catch { /* start empty */ }
  return { reminders: [], watchers: [], notes: {}, reports: [] };
}

function saveStore(s) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(s, null, 1), { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] schedules save failed:', err.message); }
}

function nowIso() { return new Date().toISOString(); }

class Scheduler {
  constructor(onFire) {
    this.onFire = onFire || (() => {});
    this.store = loadStore();
    this.timers = new Map();
  }

  addReminder(userId, chatId, text, minutes) {
    const mins = Number(minutes);
    if (!mins || mins <= 0 || mins > 60 * 24 * 7) {
      return { ok: false, error: 'زمان یادآوری باید بین ۱ دقیقه تا ۷ روز باشد.' };
    }
    const id = `r${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const item = { id, userId, chatId, text: String(text || '').slice(0, 500), at: Date.now() + mins * 60000, createdAt: nowIso() };
    this.store.reminders.push(item);
    saveStore(this.store);
    this._armReminder(item);
    return { ok: true, id, at: item.at, minutes: mins };
  }

  listReminders(userId) {
    return this.store.reminders.filter((r) => r.userId === userId && r.at > Date.now());
  }

  cancelReminder(userId, id) {
    const i = this.store.reminders.findIndex((r) => r.id === id && r.userId === userId);
    if (i < 0) return { ok: false, error: 'یادآوری پیدا نشد.' };
    const [item] = this.store.reminders.splice(i, 1);
    saveStore(this.store);
    const t = this.timers.get(id);
    if (t) { clearTimeout(t); this.timers.delete(id); }
    return { ok: true, removed: item };
  }

  _armReminder(item) {
    const delay = Math.max(0, item.at - Date.now());
    const t = setTimeout(() => {
      this.timers.delete(item.id);
      this.store.reminders = this.store.reminders.filter((r) => r.id !== item.id);
      saveStore(this.store);
      this.onFire({ type: 'reminder', userId: item.userId, chatId: item.chatId, text: item.text });
    }, delay);
    if (typeof t.unref === 'function') t.unref();
    this.timers.set(item.id, t);
  }

  addNote(userId, text) {
    const key = String(userId);
    if (!this.store.notes[key]) this.store.notes[key] = [];
    const note = { text: String(text || '').slice(0, 1000), at: nowIso() };
    this.store.notes[key].push(note);
    saveStore(this.store);
    return { ok: true, note };
  }

  listNotes(userId) {
    return this.store.notes[String(userId)] || [];
  }

  // v6.4 JUDGMENT: find notes back — case-insensitive substring over
  // the user's own notes (Persian + Latin). Read-only, no approval.
  searchNotes(userId, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return { ok: false, error: 'کلمه‌ی جست‌وجو را بگو.' };
    const notes = this.listNotes(userId);
    const hits = notes.filter((n) => String(n.text || '').toLowerCase().includes(q));
    return { ok: true, query: String(query || '').trim(), count: hits.length, total: notes.length, notes: hits };
  }

  addWatcher(userId, chatId, kind, target, label) {
    if (!['page', 'price'].includes(kind)) return { ok: false, error: 'نوع دیده‌بان باید page یا price باشد.' };
    if (!/^https?:\/\//.test(target || '')) return { ok: false, error: 'آدرس درست نیست.' };
    const id = `w${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const item = { id, userId, chatId, kind, target, label: label || target, lastHash: '', lastValue: '', createdAt: nowIso() };
    this.store.watchers.push(item);
    saveStore(this.store);
    this._armWatcher(item);
    return { ok: true, id, kind, target };
  }

  listWatchers(userId) {
    return this.store.watchers.filter((w) => w.userId === userId);
  }

  removeWatcher(userId, id) {
    const i = this.store.watchers.findIndex((w) => w.id === id && w.userId === userId);
    if (i < 0) return { ok: false, error: 'دیده‌بان پیدا نشد.' };
    const [item] = this.store.watchers.splice(i, 1);
    saveStore(this.store);
    const t = this.timers.get(id);
    if (t) { clearInterval(t); this.timers.delete(id); }
    return { ok: true, removed: item };
  }

  _armWatcher(item) {
    // Check every 30 minutes while awake. A watcher only fires on a
    // REAL change (hash/value differs from the stored one).
    const t = setInterval(async () => {
      try {
        const res = await fetch(item.target, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20000) });
        if (!res.ok) return;
        const text = await res.text();
        if (item.kind === 'page') {
          const hash = require('node:crypto').createHash('sha1').update(text).digest('hex').slice(0, 12);
          if (item.lastHash && item.lastHash !== hash) {
            item.lastHash = hash;
            saveStore(this.store);
            this.onFire({ type: 'watcher', userId: item.userId, chatId: item.chatId, text: `صفحه‌ی «${item.label}» عوض شد: ${item.target}` });
          } else if (!item.lastHash) {
            item.lastHash = hash;
            saveStore(this.store);
          }
        } else {
          const m = text.match(/[\d,]+(?:\.\d+)?/);
          const val = m ? m[0] : '';
          if (item.lastValue && val && item.lastValue !== val) {
            item.lastValue = val;
            saveStore(this.store);
            this.onFire({ type: 'watcher', userId: item.userId, chatId: item.chatId, text: `قیمت «${item.label}» عوض شد: ${item.lastValue} ← ${val}` });
          } else if (!item.lastValue) {
            item.lastValue = val;
            saveStore(this.store);
          }
        }
      } catch { /* watcher failure is silent — next tick retries */ }
    }, 30 * 60 * 1000);
    if (typeof t.unref === 'function') t.unref();
    this.timers.set(item.id, t);
  }

  // --- Reports (v6) -------------------------------------------------------
  // A scheduled report is a job, not a reminder: at fire time the
  // caller (server.js) rebuilds the content LIVE (reports.buildReport)
  // and sends it — the stored job carries only kind + timing, never
  // stale content. One-shot (minutes) or recurring (intervalMinutes).
  addReport(userId, chatId, kind, minutes, intervalMinutes) {
    const mins = Number(minutes);
    if (!mins || mins <= 0 || mins > 60 * 24 * 7) {
      return { ok: false, error: 'زمان اولین گزارش باید بین ۱ دقیقه تا ۷ روز باشد.' };
    }
    const interval = Number(intervalMinutes) || 0;
    if (interval && (interval < 5 || interval > 60 * 24 * 7)) {
      return { ok: false, error: 'فاصله‌ی تکرار گزارش باید دست‌کم ۵ دقیقه باشد.' };
    }
    const id = `rep${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const item = { id, userId, chatId, kind: String(kind || 'morning'), at: Date.now() + mins * 60000, intervalMinutes: interval || null, createdAt: nowIso() };
    if (!Array.isArray(this.store.reports)) this.store.reports = [];
    this.store.reports.push(item);
    saveStore(this.store);
    this._armReport(item);
    return { ok: true, id, kind: item.kind, at: item.at, minutes: mins, intervalMinutes: item.intervalMinutes };
  }

  listReports(userId) {
    return (this.store.reports || []).filter((r) => r.userId === userId);
  }

  cancelReport(userId, id) {
    const i = (this.store.reports || []).findIndex((r) => r.id === id && r.userId === userId);
    if (i < 0) return { ok: false, error: 'گزارش زمان‌بندی‌شده پیدا نشد.' };
    const [item] = this.store.reports.splice(i, 1);
    saveStore(this.store);
    const t = this.timers.get(id);
    if (t) { clearTimeout(t); clearInterval(t); this.timers.delete(id); }
    return { ok: true, removed: item };
  }

  _armReport(item) {
    const fire = () => {
      this.onFire({ type: 'report', userId: item.userId, chatId: item.chatId, kind: item.kind, reportId: item.id });
      if (item.intervalMinutes) {
        item.at = Date.now() + item.intervalMinutes * 60000;
        saveStore(this.store);
      } else {
        this.store.reports = (this.store.reports || []).filter((r) => r.id !== item.id);
        saveStore(this.store);
        this.timers.delete(item.id);
      }
    };
    if (item.intervalMinutes) {
      // First fire after `at`, then every interval while awake.
      const delay = Math.max(0, item.at - Date.now());
      const t0 = setTimeout(() => {
        fire();
        if ((this.store.reports || []).some((r) => r.id === item.id)) {
          const t = setInterval(fire, item.intervalMinutes * 60000);
          if (typeof t.unref === 'function') t.unref();
          this.timers.set(item.id, t);
        }
      }, delay);
      if (typeof t0.unref === 'function') t0.unref();
      this.timers.set(item.id, t0);
    } else {
      const delay = Math.max(0, item.at - Date.now());
      const t = setTimeout(fire, delay);
      if (typeof t.unref === 'function') t.unref();
      this.timers.set(item.id, t);
    }
  }

  // Re-arm everything stored (called on bot startup).
  rearmAll() {
    for (const r of this.store.reminders) {
      if (r.at > Date.now()) this._armReminder(r);
      else {
        this.store.reminders = this.store.reminders.filter((x) => x.id !== r.id);
        this.onFire({ type: 'reminder', userId: r.userId, chatId: r.chatId, text: r.text });
      }
    }
    for (const w of this.store.watchers) this._armWatcher(w);
    for (const rep of (this.store.reports || [])) {
      if (rep.intervalMinutes || rep.at > Date.now()) this._armReport(rep);
      else {
        this.store.reports = this.store.reports.filter((x) => x.id !== rep.id);
        this.onFire({ type: 'report', userId: rep.userId, chatId: rep.chatId, kind: rep.kind, reportId: rep.id });
      }
    }
    saveStore(this.store);
    return { reminders: this.store.reminders.length, watchers: this.store.watchers.length, reports: (this.store.reports || []).length };
  }
}

module.exports = { Scheduler, loadStore, saveStore };
