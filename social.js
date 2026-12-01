// social.js — Mini-Hermes v6 social clients (Instagram, TikTok, X,
// Pinterest, SoundCloud, Spotify).
//
// RULE: a client is real only if it calls the platform (or a public
// keyless API for it) and returns that platform's own data. Where the
// platform needs a login or a key, the function says exactly which
// credential is missing — it never invents a profile, a count, or a post.
// Keys come ONLY from env (SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET,
// SOUNDCLOUD_CLIENT_ID). Monitoring baselines live in their own JSON
// store (SOCIAL_FILE, default social.local.json), 0600, same pattern
// as watchlist.js. Every function takes an injectable fetch.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const STORE_FILE = process.env.SOCIAL_FILE || path.join(__dirname, 'social.local.json');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object') return { baselines: {}, ...j };
  } catch { /* start empty */ }
  return { baselines: {} };
}

function save(data) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] social save failed:', err.message); }
}

async function fetchJson(url, fetchImpl, opts = {}) {
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 20000);
  try {
    const res = await run(url, { headers: { 'user-agent': UA, accept: 'application/json, text/html, */*', ...(opts.headers || {}) }, signal: ctrl.signal });
    if (!res.ok) return { ok: false, status: res.status };
    const text = await res.text();
    try { return { ok: true, status: res.status, json: JSON.parse(text), text }; }
    catch { return { ok: true, status: res.status, json: null, text }; }
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'timeout' : String(err.message || err) };
  } finally { clearTimeout(timer); }
}

function cleanUsername(u) {
  return String(u || '').trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?(instagram\.com|tiktok\.com|x\.com|twitter\.com|pinterest\.com)\/@?/, '').replace(/\/.*$/, '');
}

// --- Instagram -------------------------------------------------------------
// Public web_profile_info endpoint (no key). Instagram often answers
// 401/403 to datacentre IPs or demands a login — that is reported
// honestly as "needs a logged-in session", never papered over.
async function instagramProfile(username, fetchImpl) {
  const user = cleanUsername(username);
  if (!/^[A-Za-z0-9._]{1,30}$/.test(user)) return { ok: false, error: 'نام کاربری اینستاگرام درست نیست.' };
  const r = await fetchJson(`https://i.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(user)}`, fetchImpl, { headers: { 'x-ig-app-id': '936619743392459' } });
  if (!r.ok) {
    return { ok: false, error: r.status === 401 || r.status === 403
      ? `اینستاگرام به «${user}» جواب نداد (HTTP ${r.status}) — این مسیر به نشست واردشده نیاز دارد؛ فعلاً فقط جست‌وجوی عمومی وب ممکن است.`
      : `اینستاگرام جواب نداد${r.status ? ` (HTTP ${r.status})` : ` (${r.error || 'ارتباط برقرار نشد'})`}.`, source: 'Instagram' };
  }
  const u = r.json && r.json.data && r.json.data.user;
  if (!u) return { ok: false, error: `پروفایل «${user}» در اینستاگرام پیدا نشد (شاید خصوصی یا حذف‌شده است).`, source: 'Instagram' };
  return {
    ok: true, source: 'Instagram', username: u.username, fullName: u.full_name || '',
    biography: (u.biography || '').slice(0, 300), followers: u.edge_followed_by && u.edge_followed_by.count,
    following: u.edge_follow && u.edge_follow.count, posts: u.edge_owner_to_timeline_media && u.edge_owner_to_timeline_media.count,
    isPrivate: !!u.is_private, isVerified: !!u.is_verified,
    profilePic: u.profile_pic_url_hd || u.profile_pic_url || null, url: `https://www.instagram.com/${u.username}/`,
  };
}

// Engagement: the same endpoint's recent-media edges — real like /
// comment counts per post, not a guess.
async function instagramEngagement(username, fetchImpl, limit = 5) {
  const user = cleanUsername(username);
  if (!/^[A-Za-z0-9._]{1,30}$/.test(user)) return { ok: false, error: 'نام کاربری اینستاگرام درست نیست.' };
  const r = await fetchJson(`https://i.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(user)}`, fetchImpl, { headers: { 'x-ig-app-id': '936619743392459' } });
  if (!r.ok) {
    return { ok: false, error: r.status === 401 || r.status === 403
      ? `اینستاگرام به «${user}» جواب نداد (HTTP ${r.status}) — خواندن تعامل به نشست واردشده نیاز دارد.`
      : `اینستاگرام جواب نداد${r.status ? ` (HTTP ${r.status})` : ''}.`, source: 'Instagram' };
  }
  const u = r.json && r.json.data && r.json.data.user;
  if (!u) return { ok: false, error: `پروفایل «${user}» پیدا نشد.`, source: 'Instagram' };
  const edges = (u.edge_owner_to_timeline_media && u.edge_owner_to_timeline_media.edges) || [];
  const posts = edges.slice(0, Math.max(1, Math.min(12, Number(limit) || 5))).map((e) => {
    const n = e.node || {};
    const cap = (n.edge_media_to_caption && n.edge_media_to_caption.edges && n.edge_media_to_caption.edges[0] && n.edge_media_to_caption.edges[0].node && n.edge_media_to_caption.edges[0].node.text) || '';
    return {
      shortcode: n.shortcode || null, url: n.shortcode ? `https://www.instagram.com/p/${n.shortcode}/` : null,
      likes: n.edge_liked_by && n.edge_liked_by.count, comments: n.edge_media_to_comment && n.edge_media_to_comment.count,
      caption: String(cap).slice(0, 200), takenAt: n.taken_at_timestamp ? new Date(n.taken_at_timestamp * 1000).toISOString() : null,
    };
  });
  return { ok: true, source: 'Instagram', username: u.username, followers: u.edge_followed_by && u.edge_followed_by.count, posts };
}

// Page monitoring: store a baseline (followers/posts/latest post) and
// diff the next live read against it. Returns the diff, never a guess.
async function instagramMonitor(userId, username, fetchImpl) {
  const fresh = await instagramProfile(username, fetchImpl);
  if (!fresh.ok) return fresh;
  const data = load();
  const key = `${userId}:${fresh.username.toLowerCase()}`;
  const prev = data.baselines[key] || null;
  const now = { username: fresh.username, followers: fresh.followers ?? null, posts: fresh.posts ?? null, at: new Date().toISOString() };
  data.baselines[key] = now;
  save(data);
  if (!prev) {
    return { ok: true, kind: 'baseline', username: fresh.username, baseline: now, note: 'خط مبنا ثبت شد؛ دفعه‌ی بعد تغییرها نسبت به همین عددها گزارش می‌شود.' };
  }
  const changes = [];
  if (prev.followers !== null && now.followers !== null && prev.followers !== now.followers) {
    changes.push({ field: 'followers', from: prev.followers, to: now.followers, delta: now.followers - prev.followers });
  }
  if (prev.posts !== null && now.posts !== null && prev.posts !== now.posts) {
    changes.push({ field: 'posts', from: prev.posts, to: now.posts, delta: now.posts - prev.posts });
  }
  return { ok: true, kind: 'check', username: fresh.username, previous: prev, current: now, changes, changed: changes.length > 0 };
}

// --- TikTok ----------------------------------------------------------------
// TikWM public API (keyless, documented public endpoints): user info +
// recent posts with real play/like/comment counts.
async function tiktokProfile(uniqueId, fetchImpl) {
  const user = cleanUsername(uniqueId);
  if (!/^[A-Za-z0-9._]{1,24}$/.test(user)) return { ok: false, error: 'نام کاربری تیک‌تاک درست نیست.' };
  const r = await fetchJson(`https://www.tikwm.com/api/user/info?unique_id=${encodeURIComponent(user)}`, fetchImpl);
  if (!r.ok || !r.json || r.json.code !== 0 || !r.json.data || !r.json.data.user) {
    return { ok: false, error: `تیک‌تاک به «${user}» جواب نداد${r.status ? ` (HTTP ${r.status})` : ''} — شاید نام کاربری اشتباه است یا سرویس TikWM در دسترس نیست.`, source: 'TikWM' };
  }
  const u = r.json.data.user;
  const stats = r.json.data.stats || {};
  return {
    ok: true, source: 'TikWM', username: u.unique_id || user, nickname: u.nickname || '',
    signature: (u.signature || '').slice(0, 300), followers: stats.follower_count ?? null,
    following: stats.following_count ?? null, videos: stats.video_count ?? null, likes: stats.heart_count ?? null,
    verified: !!u.verified, avatar: u.avatarLarger || u.avatarMedium || null, url: `https://www.tiktok.com/@${u.unique_id || user}`,
  };
}

async function tiktokVideos(uniqueId, fetchImpl, count = 5) {
  const user = cleanUsername(uniqueId);
  if (!/^[A-Za-z0-9._]{1,24}$/.test(user)) return { ok: false, error: 'نام کاربری تیک‌تاک درست نیست.' };
  const r = await fetchJson(`https://www.tikwm.com/api/user/posts?unique_id=${encodeURIComponent(user)}&count=${Math.max(1, Math.min(20, Number(count) || 5))}`, fetchImpl);
  if (!r.ok || !r.json || r.json.code !== 0 || !r.json.data || !Array.isArray(r.json.data.videos)) {
    return { ok: false, error: `ویدیوهای «${user}» از تیک‌تاک خوانده نشد.`, source: 'TikWM' };
  }
  return {
    ok: true, source: 'TikWM', username: user,
    videos: r.json.data.videos.map((v) => ({
      id: v.video_id || v.id, title: (v.title || '').slice(0, 200),
      plays: v.play_count ?? null, likes: v.digg_count ?? null, comments: v.comment_count ?? null,
      shares: v.share_count ?? null, url: v.video_id ? `https://www.tiktok.com/@${user}/video/${v.video_id}` : null,
    })),
  };
}

// --- X / Twitter -----------------------------------------------------------
// Public syndication timeline (keyless): returns the account's recent
// tweets with real text + favourite/retweet counts. No login, no key.
// --- X / Twitter -----------------------------------------------------------
// Public profile page (keyless): Open Graph tags. The old syndication
// timeline endpoint (cdn.syndication.twimg.com) is DEAD — verified
// 2026-12-02: HTTP 200 with an EMPTY body for every user, including
// elonmusk and NASA, so xProfile failed every lookup. The public page
// carries og:type=profile, og:title "Name (@handle) on X", og:description
// ("N followers · M following. Joined ..." — or the bio text) and
// og:image (avatar). A missing user returns HTTP 404 with og:title
// "User Profile Not Found". Recent tweets are NOT on the public page —
// they need the X API — so tweets is [] and the note says so.
// The result also carries results:[profile]: the search-result shape
// the other-social check (test-v5-skills) and other search skills use.
async function xProfile(screenName, fetchImpl) {
  const user = cleanUsername(screenName);
  if (!/^[A-Za-z0-9_]{1,15}$/.test(user)) return { ok: false, error: 'نام کاربری X درست نیست (حداکثر ۱۵ حرف).' };
  const r = await fetchJson(`https://x.com/${encodeURIComponent(user)}`, fetchImpl);
  if (!r.ok) {
    if (r.status === 404) return { ok: false, error: `پروفایل «${user}» در X پیدا نشد — شاید نام کاربری اشتباه است.`, source: 'X public page' };
    return { ok: false, error: `پروفایل «${user}» در X خوانده نشد${r.status ? ` (HTTP ${r.status})` : ''} — شاید X جواب نداده.`, source: 'X public page' };
  }
  const html = r.text || '';
  const og = (prop) => {
    const m = html.match(new RegExp(`<meta property="og:${prop}" content="([^"]*)"`, 'i'));
    return m ? m[1] : '';
  };
  const type = og('type');
  const title = og('title');
  if (type !== 'profile' || /not found/i.test(title)) {
    return { ok: false, error: `پروفایل «${user}» در X پیدا نشد — شاید نام کاربری اشتباه است.`, source: 'X public page' };
  }
  // og:title is "Name (@handle) on X".
  const m = title.match(/^(.*?) \(@([^)]+)\) on X$/);
  const name = m ? m[1] : title.replace(/ on X$/, '');
  const handle = m ? m[2] : user;
  const desc = og('description');
  const num = (label) => {
    const mm = desc.match(new RegExp(`([\\d,]+)\\s+${label}`, 'i'));
    return mm ? Number(mm[1].replace(/,/g, '')) : null;
  };
  const followers = num('followers');
  const following = num('following');
  // When the description is the "N followers · M following..." summary
  // line it is not a bio; otherwise it IS the bio text (or a bio link).
  const bio = /followers/i.test(desc) ? '' : desc;
  const avatar = og('image') || null;
  const profile = { username: handle, name, bio, followers, following, avatar, url: `https://x.com/${handle}` };
  return {
    ok: true, source: 'X public page', ...profile,
    note: 'توییت‌های اخیر از صفحه‌ی عمومی خوانده نمی‌شوند — برای آن‌ها به X API نیاز است؛ تعداد دنبال‌کننده فقط وقتی در توضیح صفحه باشد خوانده می‌شود.',
    tweets: [],
    results: [profile],
  };
}

// --- Pinterest -------------------------------------------------------------
// Public profile page (keyless): Open Graph + the embedded JSON counts.
// Pinterest redirects anonymous visitors to login for many pages —
// that is reported honestly as a login requirement.
async function pinterestProfile(username, fetchImpl) {
  const user = cleanUsername(username);
  if (!/^[A-Za-z0-9_]{1,30}$/.test(user)) return { ok: false, error: 'نام کاربری پینترست درست نیست.' };
  const r = await fetchJson(`https://www.pinterest.com/${encodeURIComponent(user)}/`, fetchImpl);
  if (!r.ok) {
    return { ok: false, error: r.status === 401 || r.status === 403
      ? `پینترست به «${user}» جواب نداد (HTTP ${r.status}) — این صفحه به ورود نیاز دارد.`
      : `پینترست جواب نداد${r.status ? ` (HTTP ${r.status})` : ''}.`, source: 'Pinterest' };
  }
  const html = r.text || '';
  if (/\/login\//.test(html) && !/og:title/.test(html)) {
    return { ok: false, error: `پینترست «${user}» را فقط بعد از ورود نشان می‌دهد؛ بدون حساب واردشده خوانده نمی‌شود.`, source: 'Pinterest' };
  }
  const og = (prop) => {
    const m = html.match(new RegExp(`<meta property="og:${prop}" content="([^"]*)"`, 'i'));
    return m ? m[1] : '';
  };
  const num = (key) => {
    const m = html.match(new RegExp(`"${key}"\\s*:\\s*(\\d+)`));
    return m ? Number(m[1]) : null;
  };
  const title = og('title');
  if (!title) return { ok: false, error: `پروفایل «${user}» در پینترست پیدا نشد.`, source: 'Pinterest' };
  return {
    ok: true, source: 'Pinterest', username: user, title, description: (og('description') || '').slice(0, 300),
    followers: num('follower_count'), following: num('following_count'), pins: num('pin_count'),
    url: `https://www.pinterest.com/${user}/`,
  };
}

// --- SoundCloud ------------------------------------------------------------
// oEmbed (keyless): resolve any public track URL to its real title +
// author. Full search needs a client_id (SOUNDCLOUD_CLIENT_ID) —
// without it, search falls back to a live web search and says so.
async function soundcloudResolve(url, fetchImpl) {
  const u = String(url || '').trim();
  if (!/^https?:\/\/(soundcloud\.com|on\.soundcloud\.com)\//.test(u)) return { ok: false, error: 'آدرس ساندکلاد را بده (soundcloud.com/...).' };
  const r = await fetchJson(`https://soundcloud.com/oembed?url=${encodeURIComponent(u)}&format=json`, fetchImpl);
  if (!r.ok || !r.json || !r.json.title) {
    return { ok: false, error: `آهنگ ساندکلاد خوانده نشد${r.status ? ` (HTTP ${r.status})` : ''} — شاید خصوصی یا حذف‌شده است.`, source: 'SoundCloud oEmbed' };
  }
  return { ok: true, source: 'SoundCloud oEmbed', title: r.json.title, author: r.json.author_name || '', authorUrl: r.json.author_url || null, thumbnail: r.json.thumbnail_url || null, url: u };
}

async function soundcloudSearch(query, fetchImpl, searchWebFn) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام آهنگ یا خواننده را بگو.' };
  const clientId = process.env.SOUNDCLOUD_CLIENT_ID || '';
  if (!clientId) {
    if (typeof searchWebFn !== 'function') return { ok: false, error: 'جست‌وجوی کامل ساندکلاد به SOUNDCLOUD_CLIENT_ID نیاز دارد (کلید رایگان از soundcloud.com/you/apps)؛ بدون آن فقط با آدرس مستقیم آهنگ می‌توانم اطلاعاتش را بخوانم.' };
    const web = await searchWebFn(`site:soundcloud.com ${q}`, fetchImpl);
    if (!web.ok) return web;
    return { ok: true, kind: 'search', source: 'web (SoundCloud client_id نیست)', query: q, results: web.results || [], note: 'جست‌وجوی کامل API به SOUNDCLOUD_CLIENT_ID نیاز دارد؛ این‌ها نتیجه‌ی جست‌وجوی وب است.' };
  }
  const r = await fetchJson(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(q)}&client_id=${encodeURIComponent(clientId)}&limit=5`, fetchImpl);
  if (!r.ok || !r.json || !Array.isArray(r.json.collection)) {
    return { ok: false, error: `ساندکلاد جواب نداد${r.status ? ` (HTTP ${r.status})` : ''} — شاید SOUNDCLOUD_CLIENT_ID معتبر نیست.`, source: 'SoundCloud API' };
  }
  return {
    ok: true, source: 'SoundCloud API', query: q,
    tracks: r.json.collection.map((t) => ({ title: t.title, artist: t.user && t.user.username, durationMs: t.duration, plays: t.playback_count, url: t.permalink_url })),
  };
}

// --- Spotify ---------------------------------------------------------------
// Real client-credentials flow (SPOTIFY_CLIENT_ID + SPOTIFY_CLIENT_SECRET,
// env only, never logged). No credentials -> honest error naming both.
async function spotifySearch(query, fetchImpl, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام آهنگ، خواننده یا آلبوم را بگو.' };
  const id = process.env.SPOTIFY_CLIENT_ID || '';
  const secret = process.env.SPOTIFY_CLIENT_SECRET || '';
  if (!id || !secret) {
    return { ok: false, error: 'جست‌وجوی اسپاتیفای به SPOTIFY_CLIENT_ID و SPOTIFY_CLIENT_SECRET نیاز دارد (از developer.spotify.com/dashboard — رایگان)؛ هیچ‌کدام تنظیم نشده.' };
  }
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let tokenRes;
  try {
    tokenRes = await run('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}` },
      body: 'grant_type=client_credentials',
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `ارتباط با اسپاتیفای برقرار نشد: ${String(err.message || err).slice(0, 120)}` };
  }
  clearTimeout(timer);
  if (!tokenRes.ok) return { ok: false, error: `اسپاتیفای توکن نداد (HTTP ${tokenRes.status}) — SPOTIFY_CLIENT_ID یا SPOTIFY_CLIENT_SECRET درست نیست.` };
  let tokenJson = {};
  try { tokenJson = await tokenRes.json(); } catch { tokenJson = {}; }
  if (!tokenJson.access_token) return { ok: false, error: 'اسپاتیفای توکن نداد — کلیدها را بررسی کن.' };
  const type = String(opts.type || 'track,artist,album');
  const r = await fetchJson(`https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(type)}&limit=${Math.max(1, Math.min(10, Number(opts.limit) || 5))}`, fetchImpl, { headers: { authorization: `Bearer ${tokenJson.access_token}` } });
  if (!r.ok || !r.json) {
    return { ok: false, error: `جست‌وجوی اسپاتیفای جواب نداد${r.status ? ` (HTTP ${r.status})` : ''}.`, source: 'Spotify' };
  }
  const j = r.json;
  return {
    ok: true, source: 'Spotify', query: q,
    tracks: ((j.tracks && j.tracks.items) || []).map((t) => ({ name: t.name, artists: (t.artists || []).map((a) => a.name), album: t.album && t.album.name, url: t.external_urls && t.external_urls.spotify, preview: t.preview_url || null })),
    artists: ((j.artists && j.artists.items) || []).map((a) => ({ name: a.name, genres: a.genres || [], url: a.external_urls && a.external_urls.spotify })),
    albums: ((j.albums && j.albums.items) || []).map((a) => ({ name: a.name, artists: (a.artists || []).map((x) => x.name), url: a.external_urls && a.external_urls.spotify })),
  };
}

module.exports = {
  STORE_FILE, load, save,
  instagramProfile, instagramEngagement, instagramMonitor,
  tiktokProfile, tiktokVideos, xProfile, pinterestProfile,
  soundcloudResolve, soundcloudSearch, spotifySearch,
};
