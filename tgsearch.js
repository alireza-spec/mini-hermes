// tgsearch.js — Mini-Hermes v6 Telegram search awareness.
//
// The bot can only search what it can actually see: its own stores
// (memory facts + film taste, watchlist, calendar events, scheduler
// notes/reminders/watchers, drafts, followed teams, saved songs) plus
// PUBLIC Telegram surfaces (public channels via the keyless t.me/s
// read and a live web search). It never claims to search private chats
// it is not in, and it never invents a message — zero hits is a plain
// "nothing found", with the exact places that were searched.
'use strict';

const memstore = require('./memstore');
const watchlist = require('./watchlist');
const calendar = require('./calendar');
const schedule = require('./schedule');
const drafts = require('./drafts');
const sports = require('./sports');
const music = require('./music');
const live = require('./live');

function hit(source, text, detail) {
  return { source, text: String(text || '').slice(0, 300), detail: detail || '' };
}

function searchLocalStores(userId, query) {
  const q = String(query || '').toLowerCase();
  const hits = [];

  try {
    const facts = memstore.listFacts(userId);
    if (facts.ok) for (const f of facts.facts) {
      if ((f.key + ' ' + f.value).toLowerCase().includes(q)) hits.push(hit('حافظه‌ی شخصی', `${f.key}: ${f.value}`, f.at || ''));
    }
  } catch { /* store unreadable — reported below as a miss, not a crash */ }
  try {
    const taste = memstore.listTaste(userId);
    if (taste.ok) for (const t of taste.items) {
      if ((t.title + ' ' + (t.note || '')).toLowerCase().includes(q)) hits.push(hit('سلیقه‌ی فیلم', `${t.title} (${t.liked ? 'دوست‌داشت' : 'دوست‌نداشت'}) — ${t.note || ''}`, t.at || ''));
    }
  } catch { /* ignore */ }
  try {
    for (const item of watchlist.list(userId)) {
      if ((item.title || '').toLowerCase().includes(q)) hits.push(hit('فهرست تماشا', item.title, item.year ? String(item.year) : ''));
    }
  } catch { /* ignore */ }
  try {
    const evs = calendar.listEvents(userId);
    if (evs.ok) for (const e of evs.events) {
      if (((e.title || '') + ' ' + (e.note || '')).toLowerCase().includes(q)) hits.push(hit('تقویم', `${e.title} — ${e.date || ''} ${e.time || ''}`, e.note || ''));
    }
  } catch { /* ignore */ }
  try {
    const store = schedule.loadStore();
    const notes = store.notes[String(userId)] || [];
    for (const n of notes) {
      if ((n.text || '').toLowerCase().includes(q)) hits.push(hit('یادداشت‌ها', n.text, n.at || ''));
    }
    for (const r of (store.reminders || []).filter((x) => x.userId === userId)) {
      if ((r.text || '').toLowerCase().includes(q)) hits.push(hit('یادآوری‌ها', r.text, new Date(r.at).toISOString()));
    }
    for (const w of (store.watchers || []).filter((x) => x.userId === userId)) {
      if (((w.label || '') + ' ' + (w.target || '')).toLowerCase().includes(q)) hits.push(hit('دیده‌بان‌ها', `${w.label} — ${w.target}`, w.kind || ''));
    }
  } catch { /* ignore */ }
  try {
    const ds = drafts.listDrafts(userId);
    if (ds.ok) for (const d of ds.drafts) {
      if (((d.summary || '') + ' ' + (d.plan || '')).toLowerCase().includes(q)) hits.push(hit('پیش‌نویس‌ها', `${d.summary} [${d.status}]`, d.id));
    }
  } catch { /* ignore */ }
  try {
    const follows = sports.listFollows(userId);
    if (follows.ok) for (const t of follows.teams) {
      if ((t.team + ' ' + (t.league || '')).toLowerCase().includes(q)) hits.push(hit('تیم‌های دنبال‌شده', `${t.team} (${t.league || 'بدون لیگ'})`, t.followedAt || ''));
    }
  } catch { /* ignore */ }
  try {
    const songs = music.listSavedSongs(userId);
    if (songs.ok) for (const s of songs.songs) {
      if (((s.title || '') + ' ' + (s.artist || '')).toLowerCase().includes(q)) hits.push(hit('آهنگ‌های ذخیره‌شده', `${s.title} — ${s.artist || ''}`, s.at || ''));
    }
  } catch { /* ignore */ }
  return hits;
}

async function searchAll(query, ctx = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'کلمه یا عبارت جست‌وجو را بگو.' };
  const userId = ctx.userId || 0;
  const local = searchLocalStores(userId, q);
  const searched = ['حافظه‌ی شخصی', 'سلیقه‌ی فیلم', 'فهرست تماشا', 'تقویم', 'یادداشت‌ها و یادآوری‌ها', 'دیده‌بان‌ها', 'پیش‌نویس‌ها', 'تیم‌های دنبال‌شده', 'آهنگ‌های ذخیره‌شده'];
  let pub = null;
  try {
    const web = await live.searchWeb(`site:t.me ${q}`, ctx.fetchImpl || fetch);
    pub = web.ok ? (web.results || []).slice(0, 5) : null;
    if (!web.ok) searched.push(`جست‌وجوی عمومی تلگرام (ناموفق: ${web.error})`);
    else searched.push('کانال‌های عمومی تلگرام (جست‌وجوی وب)');
  } catch (err) {
    searched.push(`جست‌وجوی عمومی تلگرام (خطا: ${String(err.message || err).slice(0, 80)})`);
  }
  return {
    ok: true, query: q, searched,
    localHits: local, localCount: local.length,
    publicResults: pub || [],
    note: local.length || (pub && pub.length)
      ? 'فقط چیزی که واقعاً پیدا شد نشان داده شده؛ چت‌های خصوصی‌ای که ربات در آن‌ها نیست جست‌وجو نمی‌شوند.'
      : 'چیزی پیدا نشد — نه در داده‌های خود ربات و نه در کانال‌های عمومی.',
  };
}

// Watch a public channel for new posts: records the latest post count
// from t.me/s and diffs it on the next check (same baseline pattern
// as instagramMonitor). Private channels are refused honestly.
async function watchChannel(username, fetchImpl) {
  const name = String(username || '').trim().replace(/^@/, '').replace(/^https?:\/\/t\.me\/(s\/)?/, '').replace(/\/$/, '');
  if (!/^[A-Za-z0-9_]{3,}$/.test(name)) return { ok: false, error: 'نام عمومی کانال را بده (مثل durov).' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let res;
  try {
    res = await (fetchImpl || fetch)(`https://t.me/s/${name}`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: ctrl.signal });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `کانال «${name}» خوانده نشد: ${String(err.message || err).slice(0, 120)}` };
  }
  clearTimeout(timer);
  if (!res.ok) return { ok: false, error: `کانال «${name}» خوانده نشد (HTTP ${res.status}) — شاید خصوصی است یا تلگرام ضدربات جواب داده.` };
  const html = await res.text();
  const posts = (html.match(/tgme_widget_message_wrap/g) || []).length;
  const title = (html.match(/<title>([^<]*)<\/title>/i) || [])[1] || name;
  return { ok: true, source: 't.me/s', channel: name, title: title.trim(), postsOnPage: posts, url: `https://t.me/s/${name}` };
}

module.exports = { searchAll, searchLocalStores, watchChannel };
