// livetv.js — Mini-Hermes v6.3 live TV (user order 2026-12-01 23:53).
//
// Channel sources: public M3U/M3U8 lists, iptv-org style. The list
// is stored (livetv.local.json, 0600), refreshed on demand, and the
// user picks a channel BY NAME — never by a guessed URL.
//   - Verified 2026-12-01 from this VM: iptv-org ir.m3u HTTP 200,
//     34,631 bytes, 182 channels (#EXTINF); index.m3u HTTP 200,
//     418,368 bytes. Individual stream URLs were NOT all reachable
//     from this VM (persiana host timed out, telewebion answered
//     302) — reachability is therefore checked LIVE per channel at
//     play time, never assumed from the list.
// EPG: electronic programme guide from public XMLTV sources, matched
// to channels by tvg-id where available. HONEST STATE 2026-12-01:
// every iptv-org EPG candidate tried from this VM failed —
// ir.xml/en.xml HTTP 404, index.xml + iran.xml + all.xml timed out
// (000), epgshare IR 404. So getEpg() tries the candidate guides in
// order and reports plainly when none answers; it never invents a
// programme. A working guide URL can be added to EPG_SOURCES later
// without changing the API.
// Play path: the chosen live channel streams via the EXISTING RTMP
// push (stream.js StreamController.start — the same path the bot
// already uses for media links). This module REUSES it, never
// rebuilds streaming, and NEVER asks for a userbot login on the
// RTMP path: start() only needs the channel URL + the RTMP key the
// user already set up. If the stream controller refuses (no RTMP
// key, sidecar down), its own error is returned verbatim.
// NO new installs: live TV needs only fetch + ffmpeg/ffprobe, both
// already installed. Nothing is added to the setup script for it.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const STORE_FILE = process.env.LIVETV_FILE || path.join(__dirname, 'livetv.local.json');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// Public M3U lists (iptv-org). The Iran list is the default: the
// user's channels are mostly Iranian + Persian-language.
const DEFAULT_LISTS = {
  iran: 'https://iptv-org.github.io/iptv/countries/ir.m3u',
  all: 'https://iptv-org.github.io/iptv/index.m3u',
  news: 'https://iptv-org.github.io/iptv/categories/news.m3u',
  sports: 'https://iptv-org.github.io/iptv/categories/sports.m3u',
  movies: 'https://iptv-org.github.io/iptv/categories/movies.m3u',
};

// XMLTV guide candidates, tried in order. All failed from this VM
// on 2026-12-01 (see header) — kept so a future working guide can
// be added at the top without touching the code below.
const EPG_SOURCES = [
  'https://iptv-org.github.io/epg/guides/ir.xml',
  'https://iptv-org.github.io/epg/guides/en.xml',
  'https://iptv-org.github.io/epg/index.xml',
];

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object') return { channels: [], updatedAt: null, lists: {}, ...j };
  } catch { /* start empty */ }
  return { channels: [], updatedAt: null, lists: {} };
}

function save(data) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] livetv save failed:', err.message); }
}

// Parse an M3U playlist into channels. Tolerates missing attrs.
// #EXTINF:-1 tvg-id="X" tvg-logo="..." group-title="News",Name\nURL
function parseM3U(text) {
  const channels = [];
  const lines = String(text || '').split('\n').map((l) => l.trim());
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('#EXTINF')) continue;
    const attrs = {};
    const attrRe = /([a-z-]+)="([^"]*)"/gi;
    let m;
    while ((m = attrRe.exec(line)) !== null) attrs[m[1]] = m[2];
    const name = (line.split(',').pop() || '').trim();
    const url = (lines[i + 1] || '').trim();
    if (!name || !/^https?:\/\//.test(url)) continue;
    channels.push({
      name, url,
      tvgId: attrs['tvg-id'] || null, logo: attrs['tvg-logo'] || null,
      group: attrs['group-title'] || 'General',
    });
  }
  return channels;
}

async function fetchText(url, fetchImpl, timeoutMs) {
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 30000);
  try {
    const res = await run(url, { headers: { 'user-agent': UA }, signal: ctrl.signal });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, status: res.status, text: await res.text() };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'timeout' : String(err.message || err) };
  } finally { clearTimeout(timer); }
}

// Refresh the channel lists from their public URLs and store them.
// Dedupe by stream URL. Returns the real counts per list.
async function refreshLists(fetchImpl, lists) {
  const wanted = lists || DEFAULT_LISTS;
  const data = load();
  const all = [];
  const perList = {};
  for (const [key, url] of Object.entries(wanted)) {
    const r = await fetchText(url, fetchImpl);
    if (!r.ok) {
      perList[key] = { ok: false, error: r.status ? `HTTP ${r.status}` : (r.error || 'fetch failed') };
      continue;
    }
    const parsed = parseM3U(r.text);
    perList[key] = { ok: true, channels: parsed.length, url };
    for (const ch of parsed) all.push({ ...ch, list: key });
  }
  const seen = new Set();
  data.channels = all.filter((ch) => { if (seen.has(ch.url)) return false; seen.add(ch.url); return true; });
  data.updatedAt = new Date().toISOString();
  data.lists = perList;
  save(data);
  const okLists = Object.values(perList).filter((p) => p.ok).length;
  if (!okLists) return { ok: false, error: 'هیچ فهرست کانالی خوانده نشد — همه‌ی منابع عمومی جواب ندادند؛ بعداً دوباره بگو.', perList };
  return { ok: true, channels: data.channels.length, updatedAt: data.updatedAt, perList };
}

function listChannels(query, opts = {}) {
  const data = load();
  let out = data.channels;
  if (opts.group) out = out.filter((c) => c.group.toLowerCase() === String(opts.group).toLowerCase());
  if (opts.list) out = out.filter((c) => c.list === opts.list);
  if (query) {
    const q = String(query).trim().toLowerCase();
    out = out.filter((c) => c.name.toLowerCase().includes(q) || (c.tvgId || '').toLowerCase().includes(q));
  }
  return { ok: true, count: out.length, total: data.channels.length, updatedAt: data.updatedAt, channels: out.slice(0, Math.max(1, Math.min(50, Number(opts.limit) || 20))) };
}

// Pick a channel by name. Exact match wins; one partial match wins;
// several partial matches are listed so the user can disambiguate —
// never guessed.
function findChannel(name) {
  const q = String(name || '').trim().toLowerCase();
  if (!q) return { ok: false, error: 'نام شبکه را بگو.' };
  const data = load();
  if (!data.channels.length) return { ok: false, error: 'فهرست کانال‌ها خالی است؛ اول فهرست را تازه کن (refresh).' };
  const exact = data.channels.find((c) => c.name.toLowerCase() === q);
  if (exact) return { ok: true, channel: exact };
  const partial = data.channels.filter((c) => c.name.toLowerCase().includes(q));
  if (partial.length === 1) return { ok: true, channel: partial[0] };
  if (!partial.length) return { ok: false, error: `شبکه‌ای با نام «${name}» در فهرست نیست.` };
  return { ok: false, ambiguous: true, error: `چند شبکه با «${name}» جور است؛ کدام را بگو.`, matches: partial.slice(0, 10).map((c) => ({ name: c.name, group: c.group })) };
}

// Check whether a channel's stream URL actually responds right now.
// A playlist that answers 200 with #EXTM3U content is reachable;
// anything else (timeout, 404, redirect loop) is reported honestly.
async function checkChannel(channel, fetchImpl) {
  const ch = typeof channel === 'string' ? findChannel(channel) : { ok: true, channel };
  if (!ch.ok) return ch;
  const url = ch.channel.url;
  const r = await fetchText(url, fetchImpl, 15000);
  if (!r.ok) {
    return { ok: false, channel: ch.channel, reachable: false, error: `شبکه‌ی «${ch.channel.name}» الان جواب نمی‌دهد${r.status ? ` (HTTP ${r.status})` : ` (${r.error || 'ارتباط برقرار نشد'})`} — فهرست عمومی عوض می‌شود و کانال‌ها می‌آیند و می‌روند.` };
  }
  const isPlaylist = /#EXTM3U|#EXT-X-VERSION|#EXTINF/i.test(r.text.slice(0, 2000));
  return { ok: true, channel: ch.channel, reachable: true, isPlaylist, note: isPlaylist ? 'پخش زنده جواب داد (لیست پخش m3u8).' : 'سرور جواب داد ولی محتوایش لیست پخش نبود؛ ممکن است پخش نشود.' };
}

// --- EPG (XMLTV, best effort) ---------------------------------------------

function parseXmltvDate(s) {
  const m = String(s || '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
}

// Minimal XMLTV parser (regex-based, no new dependency): programmes
// for one channel id, with title/desc/start/stop.
function parseEpg(xml, channelId) {
  const programmes = [];
  const progRe = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/gi;
  let m;
  while ((m = progRe.exec(xml)) !== null) {
    const attrs = m[1];
    const body = m[2];
    const ch = /channel="([^"]*)"/.exec(attrs);
    if (!ch || (channelId && ch[1] !== channelId)) continue;
    const start = /start="([^"]*)"/.exec(attrs);
    const stop = /stop="([^"]*)"/.exec(attrs);
    const title = /<title[^>]*>([^<]*)<\/title>/i.exec(body);
    const desc = /<desc[^>]*>([^<]*)<\/desc>/i.exec(body);
    programmes.push({
      channel: ch[1], start: start ? parseXmltvDate(start[1]) : null,
      stop: stop ? parseXmltvDate(stop[1]) : null,
      title: title ? title[1].trim() : '', desc: desc ? desc[1].trim() : '',
    });
  }
  programmes.sort((a, b) => (a.start || 0) - (b.start || 0));
  return programmes;
}

async function getEpg(channelId, fetchImpl, opts = {}) {
  const id = String(channelId || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی شبکه (tvg-id) را بده.' };
  const sources = opts.sources || EPG_SOURCES;
  const tried = [];
  for (const url of sources) {
    const r = await fetchText(url, fetchImpl, 30000);
    tried.push({ url, ok: r.ok, status: r.status || null, error: r.error || null });
    if (!r.ok) continue;
    const programmes = parseEpg(r.text, id);
    const now = new Date();
    const current = programmes.find((p) => p.start && p.stop && p.start <= now && now < p.stop) || null;
    const next = programmes.find((p) => p.start && p.start > now) || null;
    return { ok: true, channel: id, source: url, programmes: programmes.slice(0, 20), current, next, note: programmes.length ? undefined : 'راهنما خوانده شد ولی برای این شبکه برنامه‌ای نداشت.' };
  }
  return { ok: false, error: 'راهنمای برنامه‌ها (EPG) الان در دسترس نیست — همه‌ی منابع عمومی جواب ندادند؛ کانال‌ها بدون راهنما پخش می‌شوند.', tried };
}

// --- Play (reuse stream.js RTMP push — never rebuild, never userbot) ------

async function playChannel(name, chatId, opts = {}) {
  const found = findChannel(name);
  if (!found.ok) return found;
  const check = await checkChannel(found.channel, opts.fetchImpl);
  if (!check.ok || !check.reachable) {
    return { ...check, ok: false, error: check.error || `شبکه‌ی «${found.channel.name}» الان در دسترس نیست.` };
  }
  const controller = opts.stream || new (require('./stream').StreamController)();
  // RTMP path only: StreamController.start(chatId, url, title).
  // It needs the RTMP key/URL the user already set up; it never
  // asks for a userbot login.
  const started = await controller.start(chatId, found.channel.url, found.channel.name, { audioOnly: false });
  if (!started || started.ok === false) {
    return { ok: false, channel: found.channel, error: `پخش شروع نشد: ${(started && started.error) || 'کنترل‌کننده‌ی پخش جواب نداد'} — کلید RTMP را بررسی کن.` };
  }
  return { ok: true, channel: found.channel, playing: true, stream: started };
}

module.exports = {
  STORE_FILE, DEFAULT_LISTS, EPG_SOURCES, load, save,
  parseM3U, refreshLists, listChannels, findChannel, checkChannel,
  parseEpg, getEpg, playChannel,
};
