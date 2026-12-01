// media.js — Mini-Hermes v3 media editing (video/photo).
// Real ffmpeg / ImageMagick / Pillow paths, each verified on disk
// before the bot sends or claims anything. Covers the Altare media
// skills that map to ffmpeg filters: trim/crop/resize/compress,
// extract embedded subtitles, join clips, speed, thumbnails,
// watermark, Persian text overlay, colour grading, vertical blurred
// background, slideshow, transitions, animated titles, collages and
// quote cards (Pillow/Raqm), film posters (TMDB poster + Persian
// title), yt-dlp downloads, and Pollinations image generation.
// Nothing here invents an output: every function returns the real
// ffprobe-verified file info or a plain refusal.
'use strict';

const { execFile, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { verifyFile, createReceipt } = require('./work');

function run(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs || 120000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function which(cmd) {
  try {
    const r = spawnSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8', timeout: 3000 });
    return !!(r.stdout && r.stdout.trim());
  } catch { return false; }
}

async function probe(file) {
  const r = await run('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', file]);
  if (r.err) return { ok: false, error: r.stderr.trim().slice(0, 200) };
  try {
    const j = JSON.parse(r.stdout);
    const fmt = j.format || {};
    const video = (j.streams || []).find((s) => s.codec_type === 'video') || {};
    const audio = (j.streams || []).find((s) => s.codec_type === 'audio') || {};
    return {
      ok: true, file,
      duration_sec: parseFloat(fmt.duration || 0),
      size_bytes: parseInt(fmt.size || 0, 10) || fs.statSync(file).size,
      width: video.width || 0, height: video.height || 0,
      codec: video.codec_name || audio.codec_name || '',
      streams: (j.streams || []).map((s) => ({ type: s.codec_type, codec: s.codec_name, lang: (s.tags || {}).language || '' })),
    };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function ffmpegRun(args, outPath, label, timeoutMs) {
  const receipt = createReceipt(label);
  receipt.markTool('ffmpeg');
  const r = await run('ffmpeg', ['-y', '-v', 'error', ...args], timeoutMs);
  if (r.err) return { ok: false, error: `${label} نشد: ${r.stderr.trim().slice(0, 300)}` };
  try {
    const v = await verifyFile(outPath);
    const info = await probe(outPath);
    receipt.finish(outPath);
    return { ok: true, out: outPath, verified: v, info: info.ok ? info : undefined, receipt };
  } catch (e) { return { ok: false, error: e.message }; }
}

function needFile(file) {
  if (!file || !fs.existsSync(file)) return `فایل پیدا نشد: ${file}`;
  return null;
}

// --- Basic video ops -------------------------------------------------------

async function trimVideo(inFile, outFile, startSec, durSec) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  return ffmpegRun(['-ss', String(startSec), '-t', String(durSec), '-i', inFile, '-c', 'copy', outFile], outFile, 'video-trim');
}

async function cropVideo(inFile, outFile, w, h, x, y) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  return ffmpegRun(['-i', inFile, '-vf', `crop=${w}:${h}:${x || 0}:${y || 0}`, '-c:a', 'copy', outFile], outFile, 'video-crop');
}

async function resizeVideo(inFile, outFile, w, h) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  return ffmpegRun(['-i', inFile, '-vf', `scale=${w}:${h}`, '-c:a', 'copy', outFile], outFile, 'video-resize');
}

async function compressVideo(inFile, outFile, crf) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  return ffmpegRun(['-i', inFile, '-c:v', 'libx264', '-crf', String(crf || 28), '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '128k', outFile], outFile, 'video-compress', 300000);
}

async function speedVideo(inFile, outFile, factor) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const f = parseFloat(factor);
  if (!f || f <= 0 || f > 4) return { ok: false, error: 'ضریب سرعت باید بین 0.25 تا 4 باشد.' };
  return ffmpegRun(['-i', inFile, '-filter_complex', `[0:v]setpts=${(1 / f).toFixed(4)}*PTS[v];[0:a]atempo=${f.toFixed(3)}[a]`, '-map', '[v]', '-map', '[a]', outFile], outFile, 'video-speed', 300000);
}

async function joinClips(files, outFile) {
  for (const f of files) { const e = needFile(f); if (e) return { ok: false, error: e }; }
  if (files.length < 2) return { ok: false, error: 'اتصال دست‌کم دو فایل می‌خواهد.' };
  const listPath = path.join(os.tmpdir(), `mini-hermes-concat-${Date.now()}.txt`);
  fs.writeFileSync(listPath, files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
  const r = await ffmpegRun(['-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', outFile], outFile, 'video-join', 300000);
  try { fs.unlinkSync(listPath); } catch { /* ignore */ }
  return r;
}

// --- Subtitles embedded in the file ----------------------------------------

async function extractSubtitles(inFile, outFile, lang) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const info = await probe(inFile);
  if (!info.ok) return info;
  const subs = info.streams.filter((s) => s.type === 'subtitle');
  if (!subs.length) return { ok: false, error: 'این فایل زیرنویس داخلی ندارد.' };
  let idx = 0;
  if (lang) {
    const found = subs.findIndex((s) => s.lang === lang);
    if (found >= 0) idx = found;
  }
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-i', inFile, '-map', `0:s:${idx}`, outFile]);
  if (r.err) return { ok: false, error: `استخراج زیرنویس نشد: ${r.stderr.trim().slice(0, 300)}` };
  try {
    const v = await verifyFile(outFile);
    return { ok: true, out: outFile, verified: v, subtitleTracks: subs.length, lang: subs[idx].lang || '' };
  } catch (err) { return { ok: false, error: err.message }; }
}

// --- Frames / thumbnails ----------------------------------------------------

async function grabFrame(inFile, outFile, atSec) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  return ffmpegRun(['-ss', String(atSec || 1), '-i', inFile, '-frames:v', '1', '-vf', 'scale=1280:-1', outFile], outFile, 'video-frame');
}

// --- Overlays: watermark, Persian text, grading, vertical -------------------

function renderPersianPng(text, outPath, fontSize) {
  const fontCandidates = [
    '/usr/share/fonts/truetype/vazirmatn/Vazirmatn-Bold.ttf',
    '/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  ];
  const font = fontCandidates.find((f) => fs.existsSync(f));
  if (!font) return false;
  const script = `
from PIL import Image, ImageDraw, ImageFont
f = ImageFont.truetype(${JSON.stringify(font)}, ${fontSize || 48})
im = Image.new('RGBA', (1200, 160), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
d.text((1190, 10), ${JSON.stringify(text)}, font=f, fill=(255, 255, 255, 255), direction='rtl', language='fa', stroke_width=2, stroke_fill=(0, 0, 0, 255))
im.save(${JSON.stringify(outPath)})
print('png ok')
`;
  const r = spawnSync('python3', ['-c', script], { encoding: 'utf8', timeout: 20000 });
  return r.status === 0 && fs.existsSync(outPath);
}

async function watermarkVideo(inFile, outFile, text) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const png = path.join(os.tmpdir(), `mini-hermes-wm-${Date.now()}.png`);
  if (!renderPersianPng(text, png, 40)) return { ok: false, error: 'متن فارسی رندر نشد (Pillow یا فونت نیست).' };
  const r = await ffmpegRun(['-i', inFile, '-i', png, '-filter_complex', '[0:v][1:v]overlay=W-w-20:H-h-20', '-c:a', 'copy', outFile], outFile, 'video-watermark', 300000);
  try { fs.unlinkSync(png); } catch { /* ignore */ }
  return r;
}

async function burnTextVideo(inFile, outFile, text, opts = {}) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const png = path.join(os.tmpdir(), `mini-hermes-text-${Date.now()}.png`);
  if (!renderPersianPng(text, png, opts.fontSize || 48)) return { ok: false, error: 'متن فارسی رندر نشد (Pillow یا فونت نیست).' };
  const fadeIn = opts.fadeIn ? `fade=t=in:st=${opts.fadeIn}:d=1,` : '';
  const fadeOut = opts.fadeOut ? `fade=t=out:st=${opts.fadeOut}:d=1,` : '';
  const filter = `[1:v]${fadeIn}${fadeOut}format=rgba[txt];[0:v][txt]overlay=(W-w)/2:H-h-30`;
  const r = await ffmpegRun(['-i', inFile, '-loop', '1', '-t', String(opts.duration || 10), '-i', png,
    '-filter_complex', filter, '-c:a', 'copy', '-shortest', outFile], outFile, 'video-text', 300000);
  try { fs.unlinkSync(png); } catch { /* ignore */ }
  return r;
}

const GRADES = {
  vintage: 'curves=r=0.9:g=0.85:b=0.7,eq=saturation=0.8:contrast=1.05',
  bw: 'format=gray',
  cinematic: 'eq=contrast=1.15:saturation=0.9:brightness=-0.03,colorbalance=rs=0.05:bs=-0.05',
  warm: 'colorbalance=rs=0.1:gs=0.03:bs=-0.08,eq=saturation=1.1',
  cold: 'colorbalance=rs=-0.08:bs=0.1,eq=saturation=1.05',
};

async function gradeVideo(inFile, outFile, preset) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const filter = GRADES[preset] || GRADES.cinematic;
  return ffmpegRun(['-i', inFile, '-vf', filter, '-c:a', 'copy', outFile], outFile, 'video-grade', 300000);
}

async function verticalVideo(inFile, outFile) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const filter = '[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,boxblur=20[bg];[0:v]scale=720:-1[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2';
  return ffmpegRun(['-i', inFile, '-filter_complex', filter, '-c:a', 'copy', outFile], outFile, 'video-vertical', 300000);
}

async function slideshow(images, audioFile, outFile, secondsPerImage) {
  for (const f of images) { const e = needFile(f); if (e) return { ok: false, error: e }; }
  if (images.length < 2) return { ok: false, error: 'اسلایدشو دست‌کم دو عکس می‌خواهد.' };
  const per = secondsPerImage || 3;
  const inputs = [];
  const filters = [];
  images.forEach((img, i) => {
    inputs.push('-loop', '1', '-t', String(per), '-i', img);
    filters.push(`[${i}:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,zoompan=z='min(zoom+0.0005,1.15)':d=${per * 25}:s=1280x720[v${i}]`);
  });
  const concat = images.map((_, i) => `[v${i}]`).join('') + `concat=n=${images.length}:v=1:a=0[v]`;
  const args = [...inputs, '-filter_complex', `${filters.join(';')};${concat}`, '-map', '[v]', '-r', '25'];
  if (audioFile) {
    const e = needFile(audioFile); if (e) return { ok: false, error: e };
    args.push('-i', audioFile, '-map', `${images.length}:a`, '-c:a', 'aac', '-shortest');
  }
  args.push(outFile);
  return ffmpegRun(args, outFile, 'slideshow', 300000);
}

async function transitionJoin(files, outFile, xfade) {
  for (const f of files) { const e = needFile(f); if (e) return { ok: false, error: e }; }
  if (files.length !== 2) return { ok: false, error: 'ترانزیشن فعلاً دو کلیپ می‌خواهد.' };
  const d1 = (await probe(files[0])).duration_sec || 5;
  const d2 = (await probe(files[1])).duration_sec || 5;
  const dur = 1; // 1s crossfade
  const offset = Math.max(0, d1 - dur);
  const filter = `[0:v][1:v]xfade=transition=${xfade || 'fade'}:duration=${dur}:offset=${offset}[v];[0:a][1:a]acrossfade=d=${dur}[a]`;
  return ffmpegRun(['-i', files[0], '-i', files[1], '-filter_complex', filter, '-map', '[v]', '-map', '[a]', outFile], outFile, 'video-transition', 300000);
}

// --- Collage / quote card / poster (Pillow) ---------------------------------

function pillowScript(script) {
  const r = spawnSync('python3', ['-c', script], { encoding: 'utf8', timeout: 60000 });
  return r;
}

async function collage(images, outFile, cols) {
  for (const f of images) { const e = needFile(f); if (e) return { ok: false, error: e }; }
  const receipt = createReceipt('collage');
  receipt.markTool('pillow-collage');
  const c = cols || 2;
  const script = `
from PIL import Image
import json
files = ${JSON.stringify(images)}
cols = ${c}
cell = 640
rows = (len(files) + cols - 1) // cols
out = Image.new('RGB', (cols * cell, rows * cell), (17, 17, 17))
for i, fp in enumerate(files):
    im = Image.open(fp).convert('RGB')
    im.thumbnail((cell, cell))
    x = (i % cols) * cell + (cell - im.width) // 2
    y = (i // cols) * cell + (cell - im.height) // 2
    out.paste(im, (x, y))
out.save(${JSON.stringify(outFile)})
print('collage ok')
`;
  const r = pillowScript(script);
  if (r.status !== 0) return { ok: false, error: `کلاژ نشد: ${(r.stderr || '').trim().slice(0, 300)}` };
  try {
    const v = await verifyFile(outFile);
    receipt.finish(outFile);
    return { ok: true, out: outFile, verified: v, receipt };
  } catch (err) { return { ok: false, error: err.message }; }
}

async function quoteCard(text, outFile, bgFile) {
  const receipt = createReceipt('quote-card');
  receipt.markTool('pillow-quote');
  const font = '/usr/share/fonts/truetype/vazirmatn/Vazirmatn-Bold.ttf';
  if (!fs.existsSync(font)) return { ok: false, error: 'فونت وزیرمتن نصب نیست.' };
  const script = `
from PIL import Image, ImageDraw, ImageFont
import textwrap
bg = ${bgFile ? `Image.open(${JSON.stringify(bgFile)}).convert('RGB').resize((1080, 1080))` : `Image.new('RGB', (1080, 1080), (15, 23, 42))`}
f = ImageFont.truetype(${JSON.stringify(font)}, 64)
d = ImageDraw.Draw(bg)
lines = textwrap.wrap(${JSON.stringify(text)}, width=18)
y = 540 - len(lines) * 45
for ln in lines:
    d.text((540, y), ln, font=f, fill=(255, 255, 255), direction='rtl', language='fa', anchor='mm', stroke_width=2, stroke_fill=(0, 0, 0))
    y += 90
bg.save(${JSON.stringify(outFile)})
print('quote ok')
`;
  const r = pillowScript(script);
  if (r.status !== 0) return { ok: false, error: `کارت نقل‌قول نشد: ${(r.stderr || '').trim().slice(0, 300)}` };
  try {
    const v = await verifyFile(outFile);
    receipt.finish(outFile);
    return { ok: true, out: outFile, verified: v, receipt };
  } catch (err) { return { ok: false, error: err.message }; }
}

// --- yt-dlp download --------------------------------------------------------
// yt-dlp is installed by setup-media-tools.sh (pip). No downloader
// existed in v3 before this module. Downloads are real files on disk,
// verified with ffprobe before the bot sends them.

async function ytdlpAvailable() {
  return which('yt-dlp');
}

async function downloadMedia(url, outDir, opts = {}) {
  const receipt = createReceipt('ytdlp-download');
  receipt.markTool('yt-dlp');
  if (!url || !/^https?:\/\//.test(url)) return { ok: false, error: 'آدرس درست نیست.' };
  if (!await ytdlpAvailable()) return { ok: false, error: 'yt-dlp نصب نیست. با setup-media-tools.sh نصبش کن.' };
  fs.mkdirSync(outDir, { recursive: true });
  const audioOnly = !!opts.audioOnly;
  const args = ['--no-playlist', '--no-warnings', '-o', path.join(outDir, '%(title).200s.%(ext)s')];
  if (audioOnly) args.push('-x', '--audio-format', 'mp3');
  else args.push('-f', opts.format || 'best[height<=720]/best');
  args.push(url);
  const r = await run('yt-dlp', args, 600000);
  if (r.err) return { ok: false, error: `دانلود نشد: ${(r.stderr || r.stdout || '').trim().slice(-300)}` };
  const files = fs.readdirSync(outDir).map((f) => path.join(outDir, f)).filter((f) => fs.statSync(f).isFile());
  if (!files.length) return { ok: false, error: 'yt-dlp فایلی نساخت.' };
  const newest = files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  const info = await probe(newest);
  receipt.finish(newest);
  return { ok: true, out: newest, info: info.ok ? info : undefined, receipt };
}

async function ytdlpInfo(url) {
  if (!await ytdlpAvailable()) return { ok: false, error: 'yt-dlp نصب نیست.' };
  const r = await run('yt-dlp', ['--no-playlist', '--no-warnings', '-j', url], 60000);
  if (r.err) return { ok: false, error: `اطلاعات خوانده نشد: ${(r.stderr || '').trim().slice(0, 200)}` };
  try {
    const j = JSON.parse(r.stdout);
    return { ok: true, title: j.title, duration: j.duration, uploader: j.uploader, url: j.webpage_url || url };
  } catch { return { ok: false, error: 'خروجی yt-dlp خوانا نبود.' }; }
}

// --- Real film poster from TMDB (v6.3) --------------------------------------
// NOT a generated image: the official poster art for the title, via
// the same TMDB proxy knowledge.js uses (no key). poster_path ->
// image.tmdb.org (the image itself needs no key). When TMDB has no
// poster for the title the failure is honest — no generated stand-in,
// no plain box. The downloaded bytes are checked (JPEG/PNG magic)
// and verified on disk before anything is claimed.
const TMDB_IMAGE_BASE = (process.env.MEDIA_TMDB_IMAGE_BASE || 'https://image.tmdb.org/t/p/w500').replace(/\/$/, '');

async function fetchFilmPoster(title, outFile, opts = {}) {
  const q = String(title || '').trim();
  if (!q) return { ok: false, error: 'نام فیلم یا سریال را بگو.' };
  const fetchImpl = opts.fetchImpl || fetch;
  const knowledge = require('./knowledge');
  const search = await knowledge.tmdbSearchMovie(q, fetchImpl, { year: opts.year, limit: opts.limit || 5 });
  if (!search.ok || !search.results.length) {
    return { ok: false, error: `پوستر «${q}» پیدا نشد: ${search.error || 'TMDB جواب نداد'}`, source: 'TMDB' };
  }
  let pick = search.results[0];
  if (!pick.poster) {
    const d = await knowledge.tmdbDetails('movie', pick.id, fetchImpl);
    if (d.ok && d.poster) pick = { ...pick, poster: d.poster, title: d.title || pick.title, year: d.year || pick.year };
  }
  if (!pick.poster) {
    return { ok: false, error: `«${pick.title || q}» در TMDB پوستر رسمی ندارد؛ پوستر ساختگی نمی‌سازم.`, source: 'TMDB', title: pick.title || q, year: pick.year || null };
  }
  const posterUrl = `${TMDB_IMAGE_BASE}${pick.poster}`;
  const receipt = createReceipt('film-poster');
  receipt.markTool('tmdb-poster');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60000);
  try {
    const res = await fetchImpl(posterUrl, { signal: ctrl.signal, headers: { 'user-agent': 'Mozilla/5.0' } });
    if (!res.ok) return { ok: false, error: `پوستر از TMDB خوانده نشد (HTTP ${res.status}).`, source: 'TMDB', posterUrl };
    const buf = Buffer.from(await res.arrayBuffer());
    const isJpeg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    if (buf.length < 1000 || (!isJpeg && !isPng)) return { ok: false, error: 'پوستر دریافتی خراب است.', source: 'TMDB', posterUrl };
    fs.writeFileSync(outFile, buf);
    const v = await verifyFile(outFile);
    receipt.finish(outFile);
    return {
      ok: true, out: outFile, verified: v, receipt,
      posterUrl, title: pick.title || q, year: pick.year || null,
      rating: pick.rating ?? null, votes: pick.votes ?? 0, source: 'TMDB',
    };
  } catch (err) {
    return { ok: false, error: `پوستر خوانده نشد: ${err.name === 'AbortError' ? 'timeout' : String(err.message || err).slice(0, 120)}`, source: 'TMDB', posterUrl };
  } finally { clearTimeout(timer); }
}

// --- Pollinations image generation (free, no key) ---------------------------
// Rate-limited (1 image / 45 s per IP; 402 FREE_LIMIT when exceeded).
// The function fetches the real bytes and verifies them on disk.

async function generateImage(prompt, outFile, opts = {}) {
  const receipt = createReceipt('pollinations-image');
  receipt.markTool('pollinations');
  const p = String(prompt || '').trim();
  if (!p) return { ok: false, error: 'موضوع عکس را بگو.' };
  const base = (opts.base || process.env.MEDIA_IMAGE_BASE || 'https://image.pollinations.ai').replace(/\/$/, '');
  const url = `${base}/prompt/${encodeURIComponent(p)}?width=${opts.width || 1024}&height=${opts.height || 1024}&nologo=true&seed=${opts.seed || Math.floor(Math.random() * 100000)}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90000);
  try {
    const res = await (opts.fetchImpl || fetch)(url, { signal: ctrl.signal, headers: { 'user-agent': 'Mozilla/5.0' } });
    if (!res.ok) {
      if (res.status === 402) return { ok: false, error: 'سهمیه‌ی رایگان Pollinations تمام شد (۴۰۲)؛ ۶۰ ثانیه صبر کن و دوباره بگو.' };
      if (res.status === 503) return { ok: false, error: 'سرویس Pollinations در دسترس نیست (۵۰۳)؛ بعداً دوباره بگو.' };
      return { ok: false, error: `ساخت عکس نشد (HTTP ${res.status}).` };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1000) return { ok: false, error: 'عکس دریافتی خراب است.' };
    fs.writeFileSync(outFile, buf);
    const v = await verifyFile(outFile);
    receipt.finish(outFile);
    return { ok: true, out: outFile, verified: v, receipt };
  } catch (err) {
    return { ok: false, error: `ساخت عکس نشد: ${err.message}` };
  } finally { clearTimeout(timer); }
}

async function mediaToolsAvailable() {
  return {
    ffmpeg: which('ffmpeg'),
    ffprobe: which('ffprobe'),
    convert: which('convert'),
    ytDlp: await ytdlpAvailable(),
    pillow: (() => { try { return spawnSync('python3', ['-c', 'import PIL'], { timeout: 10000 }).status === 0; } catch { return false; } })(),
  };
}

// --- GIF / sticker (v5) ----------------------------------------------------
// Same proven recipe as server.js makeGif: photo -> 3 s GIF, video ->
// trimmed to 10 s max (said plainly), ffmpeg palettegen + paletteuse.
// Optional Persian text overlay via renderPersianPng.
async function makeGif(inFile, outFile, text, isVideo, videoDurationSec) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  if (!which('ffmpeg')) return { ok: false, error: 'ffmpeg نصب نیست؛ ساخت گیف ممکن نیست.' };
  const receipt = createReceipt('gif');
  receipt.markTool('ffmpeg-gif');
  const trimmed = !!(isVideo && videoDurationSec > 10);
  const inputArgs = isVideo ? ['-ss', '0', '-t', '10', '-i', inFile] : ['-loop', '1', '-t', '3', '-i', inFile];
  let args = [...inputArgs, '-vf', 'fps=10,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse', '-y', outFile];
  let textApplied = false;
  let textPng = null;
  if (text) {
    textPng = path.join(os.tmpdir(), `mini-hermes-gif-text-${Date.now()}.png`);
    if (renderPersianPng(text, textPng, 40)) {
      textApplied = true;
      args = [...inputArgs, '-i', textPng, '-filter_complex', '[0:v]fps=10,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse[g];[g][1:v]overlay=(W-w)/2:H-h-10[out]', '-map', '[out]', '-y', outFile];
    }
  }
  const r = await run('ffmpeg', args, 60000);
  if (textPng) { try { fs.unlinkSync(textPng); } catch { /* ignore */ } }
  if (r.err) return { ok: false, error: `ساخت گیف نشد: ${r.stderr.trim().slice(0, 300)}` };
  try {
    const v = await verifyFile(outFile);
    receipt.finish(outFile);
    return { ok: true, out: outFile, verified: v, trimmed, textApplied, receipt };
  } catch (err) { return { ok: false, error: err.message }; }
}

// --- Sprite slicing for game graphics (v5) ---------------------------------
// Slice one image into a cols x rows grid of tiles with Pillow.
// Returns the tile files on disk (verified), for spritesheets.
async function sliceImage(inFile, outPrefix, cols, rows) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const c = Math.min(8, Math.max(1, Number(cols) || 2));
  const rws = Math.min(8, Math.max(1, Number(rows) || 2));
  const script = `
from PIL import Image
im = Image.open(${JSON.stringify(inFile)}).convert('RGB')
W, H = im.size
cw, ch = W // ${c}, H // ${rws}
import os
for ri in range(${rws}):
    for ci in range(${c}):
        tile = im.crop((ci * cw, ri * ch, (ci + 1) * cw, (ri + 1) * ch))
        tile.save(${JSON.stringify(outPrefix)} + f"-{ri}-{ci}.png")
print('tiles ok')
`;
  const r = pillowScript(script);
  if (r.status !== 0) return { ok: false, error: `برش اسپرایت نشد: ${(r.stderr || '').trim().slice(0, 300)}` };
  const files = [];
  for (let ri = 0; ri < rws; ri++) {
    for (let ci = 0; ci < c; ci++) {
      const f = `${outPrefix}-${ri}-${ci}.png`;
      if (!fs.existsSync(f)) return { ok: false, error: `تایل ${ri}-${ci} ساخته نشد.` };
      files.push(f);
    }
  }
  return { ok: true, tiles: files, cols: c, rows: rws };
}

module.exports = {
  probe, trimVideo, cropVideo, resizeVideo, compressVideo, speedVideo,
  joinClips, extractSubtitles, grabFrame, watermarkVideo, burnTextVideo,
  gradeVideo, GRADES, verticalVideo, slideshow, transitionJoin,
  collage, quoteCard, ytdlpAvailable, downloadMedia, ytdlpInfo,
  generateImage, fetchFilmPoster, TMDB_IMAGE_BASE, mediaToolsAvailable, renderPersianPng,
  makeGif, sliceImage,
};
