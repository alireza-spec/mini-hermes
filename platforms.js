// platforms.js — Mini-Hermes v6.3 per-platform matrix (user order
// 2026-12-01 23:49: know EVERYTHING about each platform).
//
// One matrix entry per platform: what it can do (search, download,
// post, monitor, recognize, play info), with which tool/CLI/API, and
// its honest status. Statuses:
//   - working:   a real route exists in the repo and is testable.
//   - partial:   some actions work; the rest are named as missing.
//   - prepared:  tool install is in the setup script (deploy-time),
//                NOT yet verified on a live codespace.
//   - unavailable: NO working route from the codespace; cause named,
//                never claimed.
// Telegram note: the telegram-mcp worker owns the userbot sidecar;
// this module owns the Bot API + download/search side (telegram.js,
// tgsearch.js, downloads.js) and does NOT duplicate its files.
// WhatsApp note: NO number is ever bought or provisioned here.
// The Baileys library install is prepared in the setup script;
// login needs the user's own number (his, or a virtual number he
// provides) — reported as "tools prepared, login needs his number".
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawnSync } = require('node:child_process');
const downloads = require('./downloads');
const socialWatch = require('./social-watch');
const music = require('./music');

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function cliExists(name) {
  return fs.existsSync(`/opt/hatch/bin/${name}`);
}

function nodeModuleExists(name) {
  for (const base of [path.join(__dirname, 'node_modules'), path.join(require('os').homedir(), '.mini-hermes-tools', 'node_modules')]) {
    try { if (fs.existsSync(path.join(base, name))) return true; } catch { /* ignore */ }
  }
  return false;
}

function pyModuleExists(mod) {
  try { return spawnSync('python3', ['-c', `import ${mod}`], { timeout: 15000 }).status === 0; }
  catch { return false; }
}

// The matrix. `tool` is what the action runs through; `status` is
// the honest verdict for the platform as a whole.
const PLATFORM_MATRIX = {
  telegram: {
    search: 'tgsearch.js (own chats/channels the bot sees) + t.me/s public channels',
    download: 'yt-dlp / Telegram file download via Bot API (telegram.js)',
    post: 'Bot API sendMessage (telegram.js) — own bot only; userbot sidecar owned by the telegram-mcp worker',
    monitor: 'tgsearch.watchChannel + social-watch page/profile watches',
    recognize: '—', play: 'stream.js RTMP + userbot voice-chat (login needed)',
    tool: 'telegram.js, tgsearch.js, userbot/ (mcp worker)', status: 'working',
    note: 'Bot API side works; userbot login/stream is the mcp worker’s side, not duplicated here.',
  },
  instagram: {
    search: 'social.js public profile + instagram-cli (linked account)',
    download: 'yt-dlp (public media); instaloader (deploy-time install, logged-in media)',
    post: 'instagram-cli post-feed / post-story (own account, allowlisted + confirmed)',
    monitor: 'social.instagramMonitor + social-watch profile watches',
    recognize: '—', play: '—',
    tool: 'instagram-cli, yt-dlp, instaloader (prepared)', status: 'partial',
    note: 'Reads work publicly; writes need a linked account + confirmed action. IG write flags must be confirmed in the codespace with a linked account.',
  },
  facebook: {
    search: 'facebook-cli post/feed/groups read',
    download: 'yt-dlp (public videos)',
    post: 'facebook-cli post create (own profile, allowlisted + confirmed)',
    monitor: 'social-watch page watches',
    recognize: '—', play: '—',
    tool: 'facebook-cli, yt-dlp', status: 'partial',
    note: 'Reads + own-profile posting via CLI; post-create flags must be confirmed in the codespace.',
  },
  threads: {
    search: 'threads-cli search (linked account)',
    download: 'yt-dlp for public Threads media links',
    post: 'threads-cli publish-post (own account, allowlisted + confirmed)',
    monitor: 'social-watch profile watches',
    recognize: '—', play: '—',
    tool: 'threads-cli, yt-dlp', status: 'partial',
    note: 'Search + publish verified from --help; no like verb exists in the CLI — not offered.',
  },
  youtube: {
    search: 'yt-dlp ytsearch (titles/durations/views)',
    download: 'yt-dlp video/audio, any quality',
    post: '— (upload needs YouTube API OAuth — not connected)',
    monitor: 'social-watch page watches (channel page)',
    recognize: '—', play: 'info via ytdlpInfo',
    tool: 'yt-dlp, ffmpeg', status: 'working',
    note: 'Search + info + download work. Upload is not wired (no YouTube API credentials).',
  },
  tiktok: {
    search: 'TikWM public API (social.js) — profiles + videos with real counts',
    download: 'yt-dlp (video with/without sound)',
    post: '— (upload needs TikTok login/API — not connected)',
    monitor: 'social-watch profile watches (TikWM)',
    recognize: '—', play: 'info via TikWM / yt-dlp',
    tool: 'yt-dlp, TikWM', status: 'working',
    note: 'Search + profile + download work. Upload is not wired.',
  },
  pinterest: {
    search: 'social.js public profile page',
    download: 'yt-dlp / gallery-dl for pin media (deploy-time install for gallery-dl)',
    post: '— (pin creation needs Pinterest API OAuth — not connected)',
    monitor: 'social-watch page watches',
    recognize: '—', play: '—',
    tool: 'yt-dlp, gallery-dl (prepared)', status: 'partial',
    note: 'Public profile read + media download work. Pin creation is not wired.',
  },
  shazam: {
    search: '—',
    download: '—',
    post: '—',
    monitor: '—',
    recognize: 'AudD audio fingerprint (music.js, needs AUDD_API_TOKEN) + MusicBrainz/iTunes text search (keyless)',
    play: '30 s iTunes preview from identifyByText',
    tool: 'AudD API, MusicBrainz, iTunes; shazamio (prepared, unverified)', status: 'partial',
    note: 'Shazam itself has NO working route from the codespace (no Shazam API/key, shazamio install is deploy-time and unverified). AudD fingerprinting IS the working song-recognition route — it is reported as AudD, never as Shazam.',
  },
  reddit: {
    search: 'public JSON API (no login): subreddit hot + search',
    download: 'yt-dlp / gallery-dl for linked media',
    post: '— (posting needs a Reddit account + OAuth — not connected)',
    monitor: 'social-watch page watches (subreddit JSON)',
    recognize: '—', play: '—',
    tool: 'fetch (public JSON), yt-dlp', status: 'partial',
    note: 'Public reads work without login. Posting/commenting is not wired.',
  },
  whatsapp: {
    search: '— (needs a logged-in session)',
    download: '— (needs a logged-in session)',
    post: '— (needs a logged-in session)',
    monitor: '—',
    recognize: '—', play: '—',
    tool: 'Baileys (@whiskeysockets/baileys, prepared in setup script)', status: 'prepared',
    note: 'Tools prepared for install at deploy time; LOGIN needs the user’s own phone number (his, or a virtual number he provides). No number is bought or provisioned here. Until he logs in, WhatsApp actions honestly refuse.',
  },
  spotify: {
    search: 'spotify-api CLI + social.js client-credentials API',
    download: 'spotdl (deploy-time install, unverified on codespace)',
    post: 'save/unsave library items via spotify-api (own account, allowlisted + confirmed)',
    monitor: '—',
    recognize: '—', play: 'spotify-api playback controls (connected account)',
    tool: 'spotify-api, spotdl (prepared)', status: 'partial',
    note: 'Search + library work with the connected account. Download via spotdl is prepared, not yet verified live.',
  },
  soundcloud: {
    search: 'oEmbed (keyless) + API search with SOUNDCLOUD_CLIENT_ID',
    download: 'yt-dlp audio',
    post: '— (upload needs SoundCloud OAuth — not connected)',
    monitor: 'social-watch page watches',
    recognize: '—', play: 'info via oEmbed / yt-dlp',
    tool: 'yt-dlp, SoundCloud API', status: 'working',
    note: 'Resolve + search + download work. Upload is not wired.',
  },
  x: {
    search: 'social.js X syndication timeline (keyless)',
    download: 'yt-dlp (public video)',
    post: '— (posting needs X API OAuth — not connected)',
    monitor: 'social-watch page watches',
    recognize: '—', play: 'info via syndication / yt-dlp',
    tool: 'yt-dlp', status: 'partial',
    note: 'Recent tweets + download work. Posting and follower counts need the logged-in X API.',
  },
  linkedin: {
    search: '—', download: '—', post: '—', monitor: 'social-watch page watches (public pages only, often login-gated)',
    recognize: '—', play: '—',
    tool: '—', status: 'unavailable',
    note: 'No working route from the codespace: LinkedIn blocks anonymous reads and there is no LinkedIn CLI/API connection. Public pages may be readable through the browser when not login-gated — reported honestly per page.',
  },
  snapchat: {
    search: '—', download: '—', post: '—', monitor: '—',
    recognize: '—', play: '—',
    tool: '—', status: 'unavailable',
    note: 'No working route: Snapchat has no public API/CLI and its web content is login-gated. Not claimed.',
  },
  discord: {
    search: '—', download: '—', post: '—', monitor: '—',
    recognize: '—', play: '—',
    tool: '—', status: 'unavailable',
    note: 'No working route from the codespace: no Discord CLI/bot token is connected. A Discord bot token from the user could wire it later — not installed, not promised.',
  },
  twitch: {
    search: 'yt-dlp channel/video info',
    download: 'yt-dlp (VODs/clips, public)',
    post: '— (streaming needs a Twitch account + key)',
    monitor: 'social-watch page watches',
    recognize: '—', play: 'info via yt-dlp',
    tool: 'yt-dlp', status: 'partial',
    note: 'Public VOD/clip info + download via yt-dlp. Chat/streaming is not wired.',
  },
  dailymotion: {
    search: 'yt-dlp search/info', download: 'yt-dlp video',
    post: '—', monitor: 'social-watch page watches',
    recognize: '—', play: 'info via yt-dlp',
    tool: 'yt-dlp', status: 'working',
    note: 'Info + download via yt-dlp.',
  },
  vimeo: {
    search: 'yt-dlp search/info', download: 'yt-dlp video',
    post: '—', monitor: 'social-watch page watches',
    recognize: '—', play: 'info via yt-dlp',
    tool: 'yt-dlp', status: 'working',
    note: 'Info + download via yt-dlp.',
  },
};

function platformCapabilities(platform) {
  const p = String(platform || '').trim().toLowerCase();
  const entry = PLATFORM_MATRIX[p];
  if (!entry) return { ok: false, error: `پلتفرم «${platform}» در ماتریس نیست. پلتفرم‌ها: ${Object.keys(PLATFORM_MATRIX).join('، ')}.` };
  return {
    ok: true, platform: p, ...entry,
    toolsPresent: {
      ytDlp: cliExists('yt-dlp') || (() => { try { return spawnSync('sh', ['-c', 'command -v yt-dlp'], { encoding: 'utf8', timeout: 3000 }).stdout.trim() !== ''; } catch { return false; } })(),
      instagramCli: cliExists('instagram-cli'), facebookCli: cliExists('facebook-cli'),
      threadsCli: cliExists('threads-cli'), spotifyApi: cliExists('spotify-api'),
      baileys: nodeModuleExists('@whiskeysockets/baileys'),
      shazamio: pyModuleExists('shazamio'),
    },
  };
}

function listPlatforms() {
  return Object.entries(PLATFORM_MATRIX).map(([name, e]) => ({ platform: name, status: e.status, tool: e.tool, note: e.note }));
}

// --- Reddit (public JSON API, no login) ------------------------------------

async function redditFetch(pathSuffix, fetchImpl) {
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await run(`https://www.reddit.com${pathSuffix}`, { headers: { 'user-agent': UA }, signal: ctrl.signal });
    if (!res.ok) {
      return { ok: false, error: res.status === 403 || res.status === 429
        ? `ردیت جواب نداد (HTTP ${res.status}) — ردیت از این IP جواب نمی‌دهد یا محدودیت گذاشته؛ بعداً دوباره بگو.`
        : `ردیت جواب نداد (HTTP ${res.status}).`, source: 'Reddit public JSON' };
    }
    const j = await res.json();
    const posts = ((j.data && j.data.children) || []).map((c) => {
      const d = c.data || {};
      return { title: d.title, subreddit: d.subreddit, author: d.author, score: d.score, comments: d.num_comments, url: d.url, permalink: d.permalink ? `https://www.reddit.com${d.permalink}` : null, created: d.created_utc ? new Date(d.created_utc * 1000).toISOString() : null };
    });
    return { ok: true, source: 'Reddit public JSON', posts };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'ردیت timeout شد.' : `ردیت جواب نداد: ${String(err.message || err).slice(0, 120)}`, source: 'Reddit public JSON' };
  } finally { clearTimeout(timer); }
}

async function redditSubreddit(sub, fetchImpl, limit = 10) {
  const s = String(sub || '').trim().replace(/^r\//, '');
  if (!/^[A-Za-z0-9_]{1,21}$/.test(s)) return { ok: false, error: 'نام ساب‌ردیت درست نیست.' };
  const r = await redditFetch(`/r/${s}/hot.json?limit=${Math.max(1, Math.min(25, Number(limit) || 10))}`, fetchImpl);
  if (!r.ok) return r;
  return { ...r, subreddit: s };
}

async function redditSearch(query, fetchImpl, limit = 10) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'چیزی برای جست‌وجو بگو.' };
  const r = await redditFetch(`/search.json?q=${encodeURIComponent(q)}&limit=${Math.max(1, Math.min(25, Number(limit) || 10))}`, fetchImpl);
  if (!r.ok) return r;
  return { ...r, query: q };
}

// --- Shazam (honest: no Shazam route; AudD is the working fingerprint) -----

async function shazamIdentify(file, fetchImpl, opts = {}) {
  const byFile = await music.identifyByFile(file, fetchImpl, opts);
  if (byFile.ok) return { ...byFile, note: 'تشخیص با اثر انگشت صوتی AudD انجام شد — این Shazam نیست؛ Shazam از کداسپیس مسیر تاییدشده‌ای ندارد (shazamio فقط در اسکریپت نصب آماده شده و تایید نشده).' };
  return {
    ...byFile,
    // Name the working route in the error itself: AudD fingerprinting
    // needs AUDD_API_TOKEN (free from audd.io); without it, only
    // text/lyrics search works.
    error: `${byFile.error} (تشخیص صوتی با AudD است و به AUDD_API_TOKEN نیاز دارد — کلید رایگان از audd.io.)`,
    shazam: { available: false, reason: 'Shazam مسیر تاییدشده‌ای از کداسپیس ندارد (بدون API/کلید؛ نصب shazamio در setup-media-tools.sh آماده شده ولی هنوز تایید نشده).' },
    alternative: 'برای تشخیص از روی فایل، AUDD_API_TOKEN لازم است (کلید رایگان از audd.io)؛ یا متن ترانه/نام آهنگ را بده تا از MusicBrainz + iTunes جست‌وجو کنم.',
  };
}

function shazamioAvailable() { return pyModuleExists('shazamio'); }

// --- WhatsApp (prepared, login needs his number) ---------------------------

function whatsappStatus() {
  const installed = nodeModuleExists('@whiskeysockets/baileys') || nodeModuleExists('whatsapp-web.js');
  if (!installed) {
    return { ok: true, platform: 'whatsapp', status: 'prepared', installed: false, error: null, note: 'کتابخانه‌ی واتساپ (Baileys) در اسکریپت نصب (.devcontainer/setup-media-tools.sh) آماده شده ولی هنوز در کداسپیس نصب نشده است. ورود به واتساپ به شماره‌ی خودت نیاز دارد (شماره‌ی خودت یا شماره‌ی مجازی که خودت می‌دهی)؛ هیچ شماره‌ای خریداری یا ساخته نمی‌شود.' };
  }
  return { ok: true, platform: 'whatsapp', status: 'prepared', installed: true, note: 'کتابخانه نصب است ولی هیچ حسابی وارد نشده؛ ورود با اسکن QR یا کد با شماره‌ی خودت انجام می‌شود.' };
}

// --- Generic platform search dispatcher ------------------------------------

async function platformSearch(platform, query, opts = {}) {
  const p = String(platform || '').trim().toLowerCase();
  if (p === 'reddit') {
    if (/^r\//.test(String(query || '').trim())) return redditSubreddit(query, opts.fetchImpl, opts.limit);
    return redditSearch(query, opts.fetchImpl, opts.limit);
  }
  if (['twitch', 'dailymotion', 'vimeo', 'youtube'].includes(p)) {
    if (opts.url) return downloads.downloadAny(opts.url, opts.outDir, opts);
    return downloads.searchVideo(query, p === 'youtube' ? 'youtube' : p, { count: opts.limit || 5 });
  }
  if (['linkedin', 'snapchat', 'discord'].includes(p)) {
    return { ok: false, platform: p, status: 'unavailable', error: PLATFORM_MATRIX[p].note };
  }
  if (p === 'whatsapp') return whatsappStatus();
  if (p === 'shazam') {
    if (opts.file) return shazamIdentify(opts.file, opts.fetchImpl, opts);
    return music.identifyByText(query, opts.fetchImpl, opts);
  }
  return socialWatch.searchSocial(p, query, opts);
}

module.exports = {
  PLATFORM_MATRIX, platformCapabilities, listPlatforms,
  redditSubreddit, redditSearch, shazamIdentify, shazamioAvailable,
  whatsappStatus, platformSearch,
};
