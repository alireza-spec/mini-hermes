// downloads.js — Mini-Hermes v6.3 media + social downloads.
//
// Download from ANY site/social link, routed by URL:
//   - yt-dlp first for video/audio sites (YouTube, TikTok, Instagram,
//     X, Facebook, SoundCloud, Vimeo, and ~1000 other extractors).
//   - spotdl for Spotify tracks/albums/playlists (spotify skill spec).
//   - gallery-dl / instaloader as deploy-time installs (setup script)
//     for image galleries and Instagram media where yt-dlp is weaker.
// Every download is a real file on disk, verified with ffprobe /
// verifyFile before the bot sends or claims it. Nothing is invented:
// a failed download returns the tool's own error, never a fake path.
// The 20 MB Telegram bot limit is the CALLER's job (server.js), not
// this module's — this module reports the real size.
'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { verifyFile, createReceipt } = require('./work');
const media = require('./media');

function run(cmd, args, timeoutMs, execFn) {
  if (typeof execFn === 'function') return execFn(cmd, args, timeoutMs);
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs || 600000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function which(cmd, execFn) {
  if (typeof execFn === 'function') return Promise.resolve(true);
  return new Promise((resolve) => {
    execFile('sh', ['-c', `command -v ${cmd}`], { timeout: 5000 }, (err, stdout) => {
      resolve(!err && !!String(stdout || '').trim());
    });
  });
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); }
  catch { return ''; }
}

// Route a URL to the best downloader. yt-dlp covers the long tail;
// Spotify needs spotdl (yt-dlp cannot resolve Spotify audio);
// gallery-dl is the fallback for image galleries / sites yt-dlp
// cannot handle. Returns { tool, reason } — never guesses a tool
// for an unknown host: unknown hosts still go to yt-dlp (it has
// ~1000 extractors) and its own error is the honest answer.
function routeFor(url) {
  const host = hostOf(url);
  if (!url || !/^https?:\/\//.test(url)) return { ok: false, error: 'آدرس درست نیست.' };
  if (/spotify\.com|open\.spotify\.com/.test(host)) {
    return { ok: true, tool: 'spotdl', host, reason: 'Spotify needs spotdl (yt-dlp cannot fetch Spotify audio).' };
  }
  if (/instagram\.com|instagr\.am/.test(host)) {
    return { ok: true, tool: 'yt-dlp', host, reason: 'Instagram public media via yt-dlp; instaloader fallback for logged-in media (deploy-time install).' };
  }
  return { ok: true, tool: 'yt-dlp', host, reason: 'yt-dlp generic extractor.' };
}

function newestFile(dir) {
  const files = fs.readdirSync(dir)
    .map((f) => path.join(dir, f))
    .filter((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } });
  if (!files.length) return null;
  return files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
}

// yt-dlp download (video or audio-only). opts: audioOnly, format
// (default best[height<=720]/best per the skill text — ask first
// when quality matters), quality (360/480/720/1080/best).
async function downloadYtDlp(url, outDir, opts = {}) {
  const receipt = createReceipt('ytdlp-download');
  receipt.markTool('yt-dlp');
  if (!await which('yt-dlp', opts.execFn)) {
    return { ok: false, error: 'yt-dlp نصب نیست. با .devcontainer/setup-media-tools.sh نصبش کن.' };
  }
  fs.mkdirSync(outDir, { recursive: true });
  const before = new Set(fs.readdirSync(outDir));
  const args = ['--no-playlist', '--no-warnings', '-o', path.join(outDir, '%(title).200s.%(ext)s')];
  if (opts.audioOnly) args.push('-x', '--audio-format', opts.audioFormat || 'mp3');
  else if (opts.quality && /^\d+$/.test(String(opts.quality))) args.push('-f', `bestvideo[height<=${opts.quality}]+bestaudio/best[height<=${opts.quality}]/best`);
  else args.push('-f', opts.format || 'best[height<=720]/best');
  args.push(url);
  const r = await run('yt-dlp', args, 600000, opts.execFn);
  if (r.err) return { ok: false, error: `دانلود نشد: ${(r.stderr || r.stdout || '').trim().slice(-300)}` };
  const fresh = fs.readdirSync(outDir).filter((f) => !before.has(f));
  const newest = fresh.length ? path.join(outDir, fresh.sort((a, b) => fs.statSync(path.join(outDir, b)).mtimeMs - fs.statSync(path.join(outDir, a)).mtimeMs)[0]) : newestFile(outDir);
  if (!newest) return { ok: false, error: 'yt-dlp فایلی نساخت.' };
  try {
    const v = await verifyFile(newest);
    const info = await media.probe(newest);
    receipt.finish(newest);
    return { ok: true, tool: 'yt-dlp', out: newest, verified: v, info: info.ok ? info : undefined, receipt };
  } catch (e) { return { ok: false, error: e.message }; }
}

// spotdl download (Spotify only). spotdl is a deploy-time install
// (setup-media-tools.sh); UNVERIFIED on the codespace so far — the
// function refuses plainly when the binary is absent.
async function downloadSpotify(url, outDir, opts = {}) {
  const receipt = createReceipt('spotdl-download');
  receipt.markTool('spotdl');
  if (!await which('spotdl', opts.execFn)) {
    return { ok: false, error: 'spotdl نصب نیست. با .devcontainer/setup-media-tools.sh نصبش کن (pip install spotdl).' };
  }
  fs.mkdirSync(outDir, { recursive: true });
  const before = new Set(fs.readdirSync(outDir));
  const args = ['download', url, '--output', path.join(outDir, '{title}.{ext}')];
  if (opts.audioFormat) args.push('--format', opts.audioFormat);
  const r = await run('spotdl', args, 600000, opts.execFn);
  if (r.err) return { ok: false, error: `دانلود از Spotify نشد: ${(r.stderr || r.stdout || '').trim().slice(-300)}` };
  const fresh = fs.readdirSync(outDir).filter((f) => !before.has(f));
  const newest = fresh.length ? path.join(outDir, fresh[0]) : newestFile(outDir);
  if (!newest) return { ok: false, error: 'spotdl فایلی نساخت.' };
  try {
    const v = await verifyFile(newest);
    const info = await media.probe(newest);
    receipt.finish(newest);
    return { ok: true, tool: 'spotdl', out: newest, verified: v, info: info.ok ? info : undefined, receipt };
  } catch (e) { return { ok: false, error: e.message }; }
}

// gallery-dl download (image galleries / sites yt-dlp cannot do).
// Deploy-time install only; refuses plainly when absent.
async function downloadGallery(url, outDir, opts = {}) {
  const receipt = createReceipt('gallery-dl-download');
  receipt.markTool('gallery-dl');
  if (!await which('gallery-dl', opts.execFn)) {
    return { ok: false, error: 'gallery-dl نصب نیست. با .devcontainer/setup-media-tools.sh نصبش کن (pip install gallery-dl).' };
  }
  fs.mkdirSync(outDir, { recursive: true });
  const r = await run('gallery-dl', ['-d', outDir, url], 600000, opts.execFn);
  if (r.err) return { ok: false, error: `دانلود با gallery-dl نشد: ${(r.stderr || r.stdout || '').trim().slice(-300)}` };
  const newest = newestFile(outDir);
  if (!newest) return { ok: false, error: 'gallery-dl فایلی نساخت.' };
  try {
    const v = await verifyFile(newest);
    receipt.finish(newest);
    return { ok: true, tool: 'gallery-dl', out: newest, verified: v, receipt };
  } catch (e) { return { ok: false, error: e.message }; }
}

// --- Disk guard (hard limit, Altare lesson: the box died at 100%) ---
// Never start a download when the disk is nearly full: a download
// that fills the disk kills the bot. Threshold: 200 MB free.
const DISK_MIN_FREE_MB = 200;

function freeDiskMB(dir) {
  try {
    const s = fs.statfsSync(dir || os.tmpdir());
    return Math.floor((s.bsize * s.bfree) / 1048576);
  } catch { return null; }
}

function diskGuard(outDir) {
  const free = freeDiskMB(outDir);
  if (free !== null && free < DISK_MIN_FREE_MB) {
    return { ok: false, error: `دیسک پر است (فقط ${free} مگابایت آزاد)؛ دانلود شروع نمی‌شود تا جا باز شود — دیسک پر ربات را می‌کشد.` };
  }
  return null;
}

// One entry point: route by URL, download, verify on disk.
async function downloadAny(url, outDir, opts = {}) {
  const route = routeFor(url);
  if (!route.ok) return route;
  const dir = outDir || path.join(os.tmpdir(), 'mini-hermes-dl');
  const guard = diskGuard(dir);
  if (guard) return guard;
  if (route.tool === 'spotdl') return downloadSpotify(url, dir, opts);
  if (opts.tool === 'gallery-dl') return downloadGallery(url, dir, opts);
  const r = await downloadYtDlp(url, dir, opts);
  if (!r.ok && /no video|unsupported|ERROR/i.test(r.error || '') && opts.fallbackGallery !== false) {
    // yt-dlp could not handle it — try gallery-dl before giving up,
    // and say so plainly in the result.
    const g = await downloadGallery(url, dir, opts);
    if (g.ok) return { ...g, fallback: 'yt-dlp failed, gallery-dl succeeded' };
    return { ...r, galleryDlError: g.error };
  }
  return r;
}

// Search a platform by keyword via yt-dlp's built-in search
// (ytsearchN: / ytsoundcloud / tiktok search is NOT supported by
// yt-dlp — TikTok search goes through TikWM in social.js).
// Returns real titles/urls/durations from yt-dlp -j output.
async function searchVideo(query, site, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'چیزی برای جست‌وجو بگو.' };
  if (!await which('yt-dlp', opts.execFn)) return { ok: false, error: 'yt-dlp نصب نیست.' };
  const prefix = site === 'soundcloud' ? 'scsearch' : 'ytsearch';
  const count = Math.max(1, Math.min(10, Number(opts.count) || 5));
  const r = await run('yt-dlp', ['--no-playlist', '--no-warnings', '-j', `${prefix}${count}:${q}`], 120000, opts.execFn);
  if (r.err) return { ok: false, error: `جست‌وجو نشد: ${(r.stderr || '').trim().slice(0, 200)}` };
  const results = [];
  for (const line of r.stdout.split('\n')) {
    if (!line.trim()) continue;
    try {
      const j = JSON.parse(line);
      results.push({ title: j.title, url: j.webpage_url || j.url, duration: j.duration, uploader: j.uploader, views: j.view_count });
    } catch { /* skip unparsable line */ }
  }
  if (!results.length) return { ok: false, error: `برای «${q}» چیزی پیدا نشد.` };
  return { ok: true, site: site || 'youtube', query: q, results };
}

async function downloadToolsAvailable() {
  return {
    ytDlp: await which('yt-dlp'),
    spotdl: await which('spotdl'),
    galleryDl: await which('gallery-dl'),
    instaloader: await which('instaloader'),
  };
}

module.exports = {
  routeFor, downloadAny, downloadYtDlp, downloadSpotify, downloadGallery,
  searchVideo, downloadToolsAvailable, hostOf, freeDiskMB, diskGuard, DISK_MIN_FREE_MB,
};
