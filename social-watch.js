// social-watch.js — Mini-Hermes v6.3 social search / explore /
// scrape / monitor (watch).
//
// Search + explore any social media / app / site:
//   - public profiles via social.js (Instagram/TikTok/X/Pinterest/
//     SoundCloud/Spotify, keyless public endpoints, honest failures);
//   - Threads + Spotify via the connected platform CLIs
//     (social-actions.js) as the user's own accounts;
//   - any public page via the headless browser (browse.js openPage).
// Scrape public pages only: robots.txt is checked first, requests
// are one at a time with a 1–2 s pause (web-extraction-scraper
// skill rules), JS-rendered pages go through the browser, and a
// blocked page is reported honestly — never guessed. Login-gated
// pages are NOT scraped with the user's accounts unless he
// explicitly asks and supplies the session himself.
// WATCH: poll a URL/profile for changes and report diffs. Baselines
// live in social-watch.local.json (0600, same pattern as
// watchlist.js / social.js). Checks run at most once an hour per
// target unless he asks for faster (page-watcher skill rule).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const social = require('./social');
const browse = require('./browse');
const actions = require('./social-actions');

const STORE_FILE = process.env.SOCIAL_WATCH_FILE || path.join(__dirname, 'social-watch.local.json');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const MIN_INTERVAL_MS = 60 * 60 * 1000; // page-watcher rule: max 1/hour

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object') return { watches: [], ...j };
  } catch { /* start empty */ }
  return { watches: [] };
}

function save(data) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] social-watch save failed:', err.message); }
}

function sha(text) { return crypto.createHash('sha1').update(String(text || '')).digest('hex').slice(0, 12); }

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// --- Search / explore ------------------------------------------------------

const PLATFORMS = ['instagram', 'tiktok', 'x', 'pinterest', 'soundcloud', 'spotify', 'threads', 'facebook', 'telegram', 'youtube'];

// Search one platform by keyword/username. Returns the platform's
// own data (or its honest failure) — never invented results.
async function searchSocial(platform, query, opts = {}) {
  const p = String(platform || '').trim().toLowerCase();
  const q = String(query || '').trim();
  if (!PLATFORMS.includes(p)) return { ok: false, error: `شبکه‌ی «${platform}» پشتیبانی نمی‌شود. شبکه‌ها: ${PLATFORMS.join('، ')}.` };
  if (!q) return { ok: false, error: 'چیزی برای جست‌وجو بگو.' };
  const fetchImpl = opts.fetchImpl;
  if (p === 'instagram') return social.instagramProfile(q, fetchImpl);
  if (p === 'tiktok') return social.tiktokProfile(q, fetchImpl);
  if (p === 'x') return social.xProfile(q, fetchImpl);
  if (p === 'pinterest') return social.pinterestProfile(q, fetchImpl);
  if (p === 'soundcloud') return social.soundcloudSearch(q, fetchImpl, opts.searchWebFn);
  if (p === 'spotify') return social.spotifySearch(q, fetchImpl, { type: opts.type, limit: opts.limit });
  if (p === 'threads') return actions.threadsSearch(q, { ...opts, limit: opts.limit || 20 });
  if (p === 'facebook') return actions.facebookReadPost(q, opts);
  if (p === 'telegram') {
    // Public channel page only (no login, no private chats).
    const name = q.replace(/^@/, '').replace(/^https?:\/\/t\.me\/(s\/)?/, '').replace(/\/$/, '');
    if (!/^[A-Za-z0-9_]{3,}$/.test(name)) return { ok: false, error: 'نام عمومی کانال تلگرام را بده.' };
    const page = await browse.openPage(`https://t.me/s/${name}`, { screenshot: false });
    if (!page.ok) return { ok: false, error: `کانال «${name}» خوانده نشد: ${page.error || ''}` };
    return { ok: true, source: 'Telegram public', channel: name, title: page.title, text: (page.text || '').slice(0, 2000), url: `https://t.me/s/${name}` };
  }
  if (p === 'youtube') {
    const downloads = require('./downloads');
    return downloads.searchVideo(q, 'youtube', { count: opts.limit || 5 });
  }
  return { ok: false, error: 'شبکه پشتیبانی نمی‌شود.' };
}

// Explore a profile/account: recent posts + counts, platform-routed.
async function exploreProfile(platform, username, opts = {}) {
  const p = String(platform || '').trim().toLowerCase();
  const u = String(username || '').trim();
  if (!u) return { ok: false, error: 'نام کاربری را بده.' };
  const fetchImpl = opts.fetchImpl;
  if (p === 'instagram') {
    const [profile, eng] = await Promise.all([social.instagramProfile(u, fetchImpl), social.instagramEngagement(u, fetchImpl, opts.limit || 5)]);
    return { ok: profile.ok, source: 'Instagram', profile: profile.ok ? profile : { error: profile.error }, engagement: eng };
  }
  if (p === 'tiktok') {
    const [profile, videos] = await Promise.all([social.tiktokProfile(u, fetchImpl), social.tiktokVideos(u, fetchImpl, opts.limit || 5)]);
    return { ok: profile.ok, source: 'TikWM', profile: profile.ok ? profile : { error: profile.error }, videos };
  }
  if (p === 'x') return social.xProfile(u, fetchImpl);
  if (p === 'threads') {
    const r = await actions.runCli('threads', ['user-profile', '--username', u, ...(opts.accountId ? ['--account-id', String(opts.accountId)] : [])], opts);
    const parsed = actions.parseCliOutput(r);
    if (!parsed.ok) return parsed;
    return { ok: true, source: 'Threads', ...parsed.data };
  }
  if (p === 'facebook') return actions.facebookReadPost(u, opts);
  return searchSocial(p, u, opts);
}

// --- Scrape ---------------------------------------------------------------

// Check robots.txt for a URL (best effort; a missing/unreadable
// robots.txt is treated as "no rule found", never as permission).
async function robotsAllows(url, fetchImpl) {
  try {
    const u = new URL(url);
    const run = fetchImpl || fetch;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    let res;
    try { res = await run(`${u.protocol}//${u.host}/robots.txt`, { headers: { 'user-agent': UA }, signal: ctrl.signal }); }
    finally { clearTimeout(timer); }
    if (!res.ok) return { allowed: true, note: 'robots.txt خوانده نشد؛ فرض بر این است که منعی نیست.' };
    const text = await res.text();
    const lines = text.split('\n').map((l) => l.trim());
    let applies = false;
    let disallowed = [];
    for (const line of lines) {
      if (/^user-agent:\s*\*/i.test(line)) applies = true;
      else if (/^user-agent:/i.test(line)) applies = false;
      else if (applies && /^disallow:/i.test(line)) disallowed.push(line.split(':')[1].trim());
    }
    const p = u.pathname;
    const blocked = disallowed.some((d) => d && (d === '/' || p.startsWith(d)));
    return { allowed: !blocked, note: blocked ? `robots.txt این مسیر را ممنوع کرده: ${p}` : 'robots.txt منعی ندارد.' };
  } catch {
    return { allowed: true, note: 'robots.txt خوانده نشد؛ فرض بر این است که منعی نیست.' };
  }
}

// Scrape a PUBLIC page: title, text, links. JS pages via the
// browser (browse.openPage); plain pages via fetch. One request,
// 1–2 s pause before it (rate-limit rule). Result is saved to a
// file when opts.outFile is given.
async function scrapePage(url, opts = {}) {
  const target = String(url || '').trim();
  if (!/^https?:\/\//.test(target)) return { ok: false, error: 'آدرس درست نیست.' };
  const robots = await robotsAllows(target, opts.fetchImpl);
  if (!robots.allowed) return { ok: false, error: `اسکرپ متوقف شد: ${robots.note}` };
  await sleep(1000 + Math.floor(Math.random() * 1000));
  const page = await browse.openPage(target, { html: true, screenshot: false });
  if (!page.ok) {
    if (page.blocked) return { ok: false, blocked: true, kind: page.kind, error: `صفحه چالش امنیتی نشان می‌دهد (${page.kind})؛ اسکرپ ممکن نیست.` };
    return { ok: false, error: `صفحه باز نشد: ${page.error || 'نامشخص'}` };
  }
  const html = page.html || '';
  const links = [...new Set([...html.matchAll(/href="(https?:\/\/[^"]+)"/g)].map((m) => m[1]))].slice(0, 50);
  const out = {
    ok: true, source: 'browser', url: page.url, title: page.title,
    text: (page.text || '').slice(0, opts.maxChars || 8000), links,
    robots: robots.note, scrapedAt: new Date().toISOString(),
  };
  if (opts.outFile) {
    fs.writeFileSync(opts.outFile, JSON.stringify(out, null, 1));
    out.savedTo = opts.outFile;
  }
  return out;
}

// --- Watch -----------------------------------------------------------------

function addWatch(userId, kind, target, label) {
  const data = load();
  const k = String(kind || '').toLowerCase();
  if (!['page', 'profile', 'price'].includes(k)) return { ok: false, error: 'نوع دیده‌بان باید page یا profile یا price باشد.' };
  if (k === 'page' || k === 'price') {
    if (!/^https?:\/\//.test(target || '')) return { ok: false, error: 'آدرس درست نیست.' };
  } else if (!String(target || '').trim()) return { ok: false, error: 'نام کاربری یا شبکه را بده.' };
  const key = String(userId);
  if (data.watches.some((w) => w.userId === key && w.kind === k && w.target === target)) {
    return { ok: false, error: 'این دیده‌بان از قبل هست.' };
  }
  const item = {
    id: `sw${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    userId: key, kind: k, target, label: label || target,
    lastHash: '', lastValue: '', lastCheckedAt: null, createdAt: new Date().toISOString(),
  };
  data.watches.push(item);
  save(data);
  return { ok: true, watch: item };
}

function listWatches(userId) {
  return load().watches.filter((w) => w.userId === String(userId));
}

function removeWatch(userId, id) {
  const data = load();
  const i = data.watches.findIndex((w) => w.id === id && w.userId === String(userId));
  if (i < 0) return { ok: false, error: 'دیده‌بان پیدا نشد.' };
  const [gone] = data.watches.splice(i, 1);
  save(data);
  return { ok: true, removed: gone };
}

// Read the current value of a watch target (page text hash, profile
// followers/posts, or a price number from the page text).
async function readWatchValue(watch, opts = {}) {
  if (watch.kind === 'profile') {
    // target format: "platform:username"
    const [platform, username] = String(watch.target).split(':');
    const r = await exploreProfile(platform || 'instagram', username || watch.target, opts);
    if (!r.ok) return r;
    const p = r.profile || r;
    const value = JSON.stringify({ followers: p.followers ?? null, posts: p.posts ?? p.videos ?? null, latest: (r.engagement && r.engagement.posts && r.engagement.posts[0] && r.engagement.posts[0].shortcode) || (r.videos && r.videos.videos && r.videos.videos[0] && r.videos.videos[0].id) || null });
    return { ok: true, value, detail: p };
  }
  const page = await browse.openPage(watch.target, { screenshot: false });
  if (!page.ok) {
    if (page.blocked) return { ok: false, blocked: true, kind: page.kind, error: `صفحه چالش امنیتی نشان می‌دهد (${page.kind}).` };
    return { ok: false, error: `صفحه باز نشد: ${page.error || 'نامشخص'}` };
  }
  if (watch.kind === 'price') {
    const m = (page.text || '').match(/[\d٬,]+(?:\.\d+)?/);
    return { ok: true, value: m ? m[0] : '', detail: { title: page.title, text: (page.text || '').slice(0, 500) } };
  }
  return { ok: true, value: page.text || '', detail: { title: page.title } };
}

async function checkWatch(userId, id, opts = {}) {
  const data = load();
  const w = data.watches.find((x) => x.id === id && x.userId === String(userId));
  if (!w) return { ok: false, error: 'دیده‌بان پیدا نشد.' };
  if (w.lastCheckedAt && Date.now() - new Date(w.lastCheckedAt).getTime() < MIN_INTERVAL_MS && !opts.force) {
    return { ok: true, kind: 'skipped', watch: w, note: 'کمتر از یک ساعت از آخرین چک گذشته؛ دیده‌بان حداکثر ساعتی یک بار چک می‌شود.' };
  }
  const r = await readWatchValue(w, opts);
  if (!r.ok) return { ...r, watch: w };
  const hash = sha(r.value);
  const prev = w.lastHash ? { hash: w.lastHash, value: w.lastValue } : null;
  w.lastHash = hash;
  w.lastValue = String(r.value).slice(0, 2000);
  w.lastCheckedAt = new Date().toISOString();
  save(data);
  if (!prev) return { ok: true, kind: 'baseline', watch: w, note: 'خط مبنا ثبت شد؛ دفعه‌ی بعد تغییرها نسبت به همین مقدار گزارش می‌شود.' };
  const changed = prev.hash !== hash;
  return {
    ok: true, kind: 'check', watch: w, changed,
    previous: prev.value, current: String(r.value).slice(0, 2000),
    detail: r.detail || null,
    note: changed ? 'تغییر کرد.' : 'تغییری نکرد.',
  };
}

async function checkAllWatches(userId, opts = {}) {
  const results = [];
  for (const w of listWatches(userId)) {
    results.push(await checkWatch(userId, w.id, opts));
    await sleep(1500); // rate-limit rule: pause between targets
  }
  return { ok: true, checked: results.length, changed: results.filter((r) => r.changed).length, results };
}

module.exports = {
  STORE_FILE, PLATFORMS, load, save,
  searchSocial, exploreProfile, robotsAllows, scrapePage,
  addWatch, listWatches, removeWatch, checkWatch, checkAllWatches, readWatchValue,
};
