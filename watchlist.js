// watchlist.js — Mini-Hermes v3 film/series watchlist.
// A per-user JSON store (watchlist.local.json, gitignored): add, list,
// remove, mark watched. Titles are verified against TMDB by the
// caller (knowledge.js) before they are added — the store itself never
// invents a title.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const STORE_FILE = process.env.WATCHLIST_FILE
  || path.join(__dirname, 'watchlist.local.json');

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
  } catch (err) { console.log('[mini-hermes] watchlist save failed:', err.message); }
}

function add(userId, item) {
  const data = load();
  const key = String(userId);
  if (!data[key]) data[key] = [];
  const title = String(item.title || '').trim();
  if (!title) return { ok: false, error: 'نام فیلم یا سریال را بگو.' };
  if (data[key].some((w) => w.title.toLowerCase() === title.toLowerCase())) {
    return { ok: false, error: `«${title}» از قبل در فهرست تماشا هست.` };
  }
  const entry = {
    title, tmdbId: item.tmdbId || null, year: item.year || null,
    kind: item.kind || 'movie', watched: false, addedAt: new Date().toISOString(),
  };
  data[key].push(entry);
  save(data);
  return { ok: true, entry, count: data[key].length };
}

function list(userId) {
  const data = load();
  return data[String(userId)] || [];
}

function remove(userId, title) {
  const data = load();
  const key = String(userId);
  const arr = data[key] || [];
  const i = arr.findIndex((w) => w.title.toLowerCase() === String(title).trim().toLowerCase());
  if (i < 0) return { ok: false, error: `«${title}» در فهرست تماشا نیست.` };
  const [gone] = arr.splice(i, 1);
  save(data);
  return { ok: true, removed: gone, count: arr.length };
}

function markWatched(userId, title, watched = true) {
  const data = load();
  const key = String(userId);
  const arr = data[key] || [];
  const item = arr.find((w) => w.title.toLowerCase() === String(title).trim().toLowerCase());
  if (!item) return { ok: false, error: `«${title}» در فهرست تماشا نیست.` };
  item.watched = !!watched;
  item.watchedAt = watched ? new Date().toISOString() : undefined;
  save(data);
  return { ok: true, entry: item };
}

module.exports = { add, list, remove, markWatched, load, save };
