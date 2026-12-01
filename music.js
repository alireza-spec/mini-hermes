// music.js — Mini-Hermes v6 song identification.
//
// Two real routes, no guessing:
// 1. Audio file -> AudD (https://api.audd.io, multipart upload). Needs
//    AUDD_API_TOKEN (free key from audd.io). Without it the failure
//    names the token, never a made-up song.
// 2. Lyrics / title / artist -> MusicBrainz (keyless) + iTunes 30 s
//    preview (keyless). Returns real matches with artist, album and a
//    preview link — never a full copyrighted file (the repo's hard rule).
// Identifications the user confirms can be saved to a small list
// (music.local.json, MUSIC_FILE) — name, artist, album only.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const knowledge = require('./knowledge');

const STORE_FILE = process.env.MUSIC_FILE || path.join(__dirname, 'music.local.json');
const AUDD_URL = 'https://api.audd.io/';

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object' && Array.isArray(j.saved)) return j;
  } catch { /* start empty */ }
  return { saved: [] };
}

function save(data) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] music save failed:', err.message); }
}

// AudD file recognition. Node's global FormData + Blob are used so no
// extra dependency is needed. The token is never logged.
async function identifyByFile(file, fetchImpl, opts = {}) {
  if (!file || !fs.existsSync(file)) return { ok: false, error: `فایل صوتی پیدا نشد: ${file || '(خالی)'}` };
  const token = process.env.AUDD_API_TOKEN || '';
  if (!token) {
    return { ok: false, error: 'تشخیص آهنگ از روی فایل به AUDD_API_TOKEN نیاز دارد (کلید رایگان از audd.io)؛ بدون آن فقط از روی متن ترانه یا نام آهنگ می‌توانم جست‌وجو کنم.' };
  }
  const run = fetchImpl || fetch;
  const buf = fs.readFileSync(file);
  if (buf.length > 20 * 1024 * 1024) return { ok: false, error: 'فایل صوتی بیشتر از ۲۰ مگابایت است؛ یک برش کوتاه (۱۰–۲۰ ثانیه) بفرست.' };
  const form = new FormData();
  form.append('api_token', token);
  form.append('file', new Blob([buf]), path.basename(file));
  form.append('return', 'apple_music,spotify');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 30000);
  let res;
  try {
    res = await run(AUDD_URL, { method: 'POST', body: form, signal: ctrl.signal });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `ارتباط با AudD برقرار نشد: ${String(err.message || err).slice(0, 120)}` };
  }
  clearTimeout(timer);
  let j = {};
  try { j = await res.json(); } catch { j = {}; }
  if (!res.ok || j.status !== 'success') {
    const msg = (j.error && j.error.error_message) || `HTTP ${res.status}`;
    return { ok: false, error: `AudD رد کرد: ${String(msg).slice(0, 200)}` };
  }
  const r = j.result || null;
  if (!r || !r.title) return { ok: false, error: 'AudD آهنگی در این فایل تشخیص نداد — شاید برش کوتاه یا بی‌صداست؛ یک برش واضح‌تر (قسمت معروف آهنگ) بفرست.' };
  return {
    ok: true, source: 'AudD', method: 'audio-fingerprint',
    title: r.title, artist: r.artist || '', album: r.album || '', releaseDate: r.release_date || null,
    songLink: (r.song_link || r.spotify && r.spotify.external_urls && r.spotify.external_urls.spotify) || null,
    score: r.score ?? null,
  };
}

async function identifyByText(query, fetchImpl, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'متن ترانه، نام آهنگ یا نام خواننده را بگو.' };
  const [mb, it] = await Promise.all([
    knowledge.searchMusicBrainz(q, 'recording', fetchImpl, { limit: 5 }),
    knowledge.itunesSearch(q, 'song', fetchImpl, { limit: 5 }),
  ]);
  if (!mb.ok && !it.ok) {
    return { ok: false, error: `«${q}» در MusicBrainz و iTunes پیدا نشد.`, source: 'MusicBrainz + iTunes' };
  }
  return {
    ok: true, source: 'MusicBrainz + iTunes', method: 'text-search', query: q,
    recordings: (mb.ok && mb.items) || [],
    previews: (it.ok && it.items) || [],
    note: 'این جست‌وجو از روی متن است، نه اثر انگشت صوتی؛ برای تشخیص قطعی، برش صوتی بفرست (نیاز به AUDD_API_TOKEN).',
  };
}

async function identifySong(args, fetchImpl) {
  const file = (args && (args.file || args.audioFile)) || '';
  if (file) return identifyByFile(file, fetchImpl);
  const q = (args && (args.lyrics || args.title || args.query || args.text)) || '';
  if (q) return identifyByText(q, fetchImpl);
  return { ok: false, error: 'برای تشخیص آهنگ یا فایل صوتی (برش کوتاه) را بده یا متن ترانه/نام آهنگ را بنویس.' };
}

function saveSong(userId, song) {
  const title = String((song && song.title) || '').trim();
  if (!title) return { ok: false, error: 'نام آهنگ را بده.' };
  const data = load();
  const key = String(userId);
  if (!data.saved[key]) data.saved[key] = [];
  const entry = { title, artist: String((song && song.artist) || '').slice(0, 200), album: String((song && song.album) || '').slice(0, 200), at: new Date().toISOString() };
  if (data.saved[key].some((s) => s.title.toLowerCase() === title.toLowerCase())) return { ok: false, error: `«${title}» از قبل ذخیره شده.` };
  data.saved[key].push(entry);
  save(data);
  return { ok: true, entry, count: data.saved[key].length };
}

function listSavedSongs(userId) {
  const data = load();
  return { ok: true, songs: data.saved[String(userId)] || [] };
}

module.exports = { STORE_FILE, identifyByFile, identifyByText, identifySong, saveSong, listSavedSongs };
