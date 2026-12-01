// create.js — Mini-Hermes v6.3 media CREATION (user order 2026-12-01
// 23:47: "ساخت گیف استیکر تصویر ویدئو آهنگ همه چی بلد باشه").
//
// What this module MAKES, locally, with real tools:
//   - GIF: ffmpeg palettegen/paletteuse + gifsicle -O3 (the exact
//     recipe from media-tools-install.sh's real test), optional
//     Persian RTL text frames via Pillow/Raqm.
//   - Stickers: static 512x512 webp (ffmpeg) and video stickers
//     .webm (VP9, 512x512, <=3 s). Animated .tgs (Lottie) has NO
//     real route here — makeTgsSticker() refuses plainly (see below).
//   - Images: Pollinations (free, 1 image/45 s per IP, 768x768
//     default, nologo=true) with 402 FREE_LIMIT handling: wait 60 s
//     and retry once. This is IMAGE GENERATION — never presented as
//     a film poster (the old film-poster misuse is not repeated).
//   - Video: ffmpeg motion graphics built locally — slideshows from
//     images + audio, title cards with Persian PNG overlays, clips
//     assembled from clips. AI video generation is UNAVAILABLE for
//     this account in its country/region (403, lasting, proven
//     2026-12-01) — never retried, never routed around.
//   - Music/songs: ffmpeg/sox audio generation works — tones,
//     loops, mixing, fades, assembly from provided audio + effects.
//     AI song generation (Suno/Udio-style) has NO proven working
//     route from the codespace — makeAiSong() refuses plainly with
//     the working alternative; never claims such a route.
// Every output is verified on disk (verifyFile + ffprobe) before
// the bot sends or claims it.
'use strict';

const { execFile, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { verifyFile, createReceipt } = require('./work');
const media = require('./media');
const audio = require('./audio');

function run(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs || 300000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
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

function needFile(file) {
  if (!file || !fs.existsSync(file)) return `فایل پیدا نشد: ${file}`;
  return null;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// --- GIF ------------------------------------------------------------------
// Exact recipe from the install script's real test:
//   ffmpeg palettegen -> paletteuse, then gifsicle -O3.
// Video input is trimmed to 10 s max (said plainly); photo input
// becomes a 3 s GIF. Optional Persian text overlay (Pillow/Raqm PNG).
async function makeGif(inFile, outFile, opts = {}) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const isVideo = /\.(mp4|mov|mkv|webm|avi)$/i.test(inFile) || !!opts.isVideo;
  let dur = 0;
  if (isVideo) {
    const info = await media.probe(inFile);
    dur = info.ok ? info.duration_sec : 0;
  }
  const r = await media.makeGif(inFile, outFile, opts.text || null, isVideo, dur);
  if (!r.ok) return r;
  // gifsicle -O3 optimisation pass (the install-script recipe).
  if (which('gifsicle')) {
    const opt = outFile.replace(/\.gif$/i, '-opt.gif');
    const g = await run('gifsicle', ['-O3', outFile, '-o', opt], 60000);
    if (!g.err && fs.existsSync(opt) && fs.statSync(opt).size > 0) {
      fs.renameSync(opt, outFile);
      try { const v = await verifyFile(outFile); return { ...r, optimized: true, verified: v }; } catch (err) { return { ok: false, error: err.message }; }
    }
  }
  return { ...r, optimized: false, note: 'gifsicle نصب نیست؛ گیف بدون بهینه‌سازی -O3 ساخته شد.' };
}

// --- Stickers --------------------------------------------------------------
// Static Telegram sticker: 512x512 webp (one side exactly 512).
async function makeStaticSticker(inFile, outFile) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const receipt = createReceipt('sticker-webp');
  receipt.markTool('ffmpeg-webp');
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-i', inFile, '-vf', 'scale=512:512:force_original_aspect_ratio=decrease', '-c:v', 'libwebp', '-lossless', '0', '-q:v', '80', outFile], 120000);
  if (r.err) return { ok: false, error: `استیکر ساخته نشد: ${r.stderr.trim().slice(0, 300)}` };
  try {
    const v = await verifyFile(outFile);
    receipt.finish(outFile);
    return { ok: true, kind: 'sticker', format: 'webp', size: '512x512', out: outFile, verified: v, receipt };
  } catch (err) { return { ok: false, error: err.message }; }
}

// Video sticker: .webm, VP9, 512x512, max 3 s (Telegram rule).
async function makeVideoSticker(inFile, outFile) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const info = await media.probe(inFile);
  const dur = info.ok ? info.duration_sec : 0;
  const trimmed = dur > 3;
  const receipt = createReceipt('sticker-webm');
  receipt.markTool('ffmpeg-vp9');
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-t', '3', '-i', inFile,
    '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,fps=30',
    '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '30', '-an', outFile], 300000);
  if (r.err) return { ok: false, error: `استیکر ویدیویی ساخته نشد: ${r.stderr.trim().slice(0, 300)}` };
  try {
    const v = await verifyFile(outFile);
    receipt.finish(outFile);
    return { ok: true, kind: 'sticker', format: 'webm', size: '512x512', maxSec: 3, trimmed, out: outFile, verified: v, receipt };
  } catch (err) { return { ok: false, error: err.message }; }
}

// Animated .tgs (Lottie) — NO real route in this repo: there is no
// Lottie/TGS encoder installed (no lottie-convert, no rlottie CLI,
// no Telegram sticker toolchain) and none was verified. Refused
// plainly; the working alternatives are webp (static) and webm
// (video) stickers above.
function makeTgsSticker() {
  return { ok: false, error: 'استیکر متحرک .tgs (Lottie) فعلاً ممکن نیست — هیچ ابزار ساخت TGS در کداسپیس نصب/تایید نشده است. جایگزین‌های واقعی: استیکر ثابت webp ‏(۵۱۲×۵۱۲) یا استیکر ویدیویی webm ‏(VP9، حداکثر ۳ ثانیه).' };
}

// --- Image generation (Pollinations) --------------------------------------
// Prompt -> real image file, verified on disk. Rate limit: 1 image
// per 45 s per IP; on 402 FREE_LIMIT wait 60 s and retry ONCE.
// Default 768x768 (the service's real default even when 1024 is
// asked); nologo=true drops the watermark.
async function generateImage(prompt, outFile, opts = {}) {
  const p = String(prompt || '').trim();
  if (!p) return { ok: false, error: 'موضوع عکس را بگو.' };
  const fetchImpl = opts.fetchImpl || fetch;
  const width = opts.width || 768;
  const height = opts.height || 768;
  const seed = opts.seed || Math.floor(Math.random() * 100000);
  const base = (opts.base || process.env.MEDIA_IMAGE_BASE || 'https://image.pollinations.ai').replace(/\/$/, '');
  const url = `${base}/prompt/${encodeURIComponent(p)}?width=${width}&height=${height}&nologo=true&seed=${seed}`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90000);
    try {
      const res = await fetchImpl(url, { signal: ctrl.signal, headers: { 'user-agent': 'Mozilla/5.0' } });
      if (res.status === 402) {
        if (attempt === 1) { await sleep(opts.retryWaitMs ?? 60000); continue; }
        return { ok: false, error: 'سهمیه‌ی رایگان Pollinations تمام شد (۴۰۲)؛ حتی بعد از ۶۰ ثانیه صبر هم جواب نداد — بعداً دوباره بگو.' };
      }
      if (res.status === 503) return { ok: false, error: 'سرویس Pollinations در دسترس نیست (۵۰۳)؛ بعداً دوباره بگو.' };
      if (!res.ok) return { ok: false, error: `ساخت عکس نشد (HTTP ${res.status}).` };
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1000) return { ok: false, error: 'عکس دریافتی خراب است.' };
      fs.writeFileSync(outFile, buf);
      const v = await verifyFile(outFile);
      return { ok: true, kind: 'image', out: outFile, verified: v, prompt: p, width, height, seed, retriedAfter402: attempt === 2 };
    } catch (err) {
      return { ok: false, error: `ساخت عکس نشد: ${err.message}` };
    } finally { clearTimeout(timer); }
  }
  return { ok: false, error: 'ساخت عکس نشد.' };
}

// --- Video creation (local ffmpeg motion graphics) ------------------------

// Slideshow from images + optional audio (Ken Burns zoom, reuses
// the proven media.slideshow).
async function makeSlideshow(images, audioFile, outFile, secondsPerImage) {
  return media.slideshow(images, audioFile || null, outFile, secondsPerImage || 3);
}

// Title card: a still video (default 5 s) with Persian text burned
// in, over a solid colour or a background image.
async function makeTitleCard(text, outFile, opts = {}) {
  const t = String(text || '').trim();
  if (!t) return { ok: false, error: 'متن تیتر را بگو.' };
  const dur = Number(opts.durationSec) || 5;
  const w = Number(opts.width) || 1280;
  const h = Number(opts.height) || 720;
  const bg = opts.bgFile;
  if (bg) { const e = needFile(bg); if (e) return { ok: false, error: e }; }
  const png = path.join(os.tmpdir(), `mini-hermes-title-${Date.now()}.png`);
  if (!media.renderPersianPng(t, png, opts.fontSize || 64)) return { ok: false, error: 'متن فارسی رندر نشد (Pillow یا فونت نیست).' };
  const inputArgs = bg
    ? ['-loop', '1', '-t', String(dur), '-i', bg, '-loop', '1', '-t', String(dur), '-i', png]
    : ['-f', 'lavfi', '-i', `color=c=${opts.color || '0x0f172a'}:s=${w}x${h}:d=${dur}`, '-loop', '1', '-t', String(dur), '-i', png];
  const filter = bg
    ? '[0:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720[bg];[1:v]format=rgba[txt];[bg][txt]overlay=(W-w)/2:(H-h)/2'
    : '[1:v]format=rgba[txt];[0:v][txt]overlay=(W-w)/2:(H-h)/2';
  const r = await run('ffmpeg', ['-y', '-v', 'error', ...inputArgs, '-filter_complex', filter, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '25', outFile], 300000);
  try { fs.unlinkSync(png); } catch { /* ignore */ }
  if (r.err) return { ok: false, error: `تیتر ویدیویی ساخته نشد: ${r.stderr.trim().slice(0, 300)}` };
  try {
    const v = await verifyFile(outFile);
    const info = await media.probe(outFile);
    return { ok: true, kind: 'title-card', out: outFile, verified: v, info: info.ok ? info : undefined, durationSec: dur };
  } catch (err) { return { ok: false, error: err.message }; }
}

// Assemble clips into one video (concat when possible, xfade
// transition for exactly two clips).
async function assembleVideo(files, outFile, opts = {}) {
  if (!Array.isArray(files) || files.length < 2) return { ok: false, error: 'مونتاژ دست‌کم دو کلیپ می‌خواهد.' };
  if (opts.transition && files.length === 2) return media.transitionJoin(files, outFile, opts.transition);
  return media.joinClips(files, outFile);
}

// AI video generation — UNAVAILABLE (403, lasting, proven
// 2026-12-01 for this account in its country/region). Never
// retried, never routed around. The local alternative is above.
function makeAiVideo() {
  return { ok: false, error: 'ساخت ویدیو با هوش مصنوعی برای این حساب در کشور/منطقه‌اش در دسترس نیست (۴۰۳، دائمی — ۲۰۲۶-۱۲-۰۱ ثابت شده) و دوباره امتحان نمی‌شود. جایگزین واقعی: ساخت ویدیو به‌صورت محلی با ffmpeg — اسلایدشو از عکس‌ها، تیتر فارسی، و مونتاژ کلیپ‌ها.' };
}

// --- Music / song creation (local audio synthesis) ------------------------

// Generate a tone/drone bed with ffmpeg sine synthesis, then fade
// it in/out. opts: { freq (Hz), durationSec, wave ('sine'|'square'|
// 'sawtooth'|'triangle'), fadeInSec, fadeOutSec }.
async function makeTone(outFile, opts = {}) {
  const dur = Math.max(1, Math.min(300, Number(opts.durationSec) || 10));
  const freq = Math.max(20, Math.min(20000, Number(opts.freq) || 440));
  const wave = ['sine', 'square', 'sawtooth', 'triangle'].includes(opts.wave) ? opts.wave : 'sine';
  const tmp = path.join(os.tmpdir(), `mini-hermes-tone-${Date.now()}.wav`);
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `${wave}=frequency=${freq}:duration=${dur}`, tmp], 120000);
  if (r.err) return { ok: false, error: `ساخت تُن نشد: ${r.stderr.trim().slice(0, 300)}` };
  const faded = await audio.fadeAudio(tmp, outFile, Number(opts.fadeInSec) || 0, Number(opts.fadeOutSec) || 0);
  try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  if (!faded.ok) return faded;
  return { ...faded, kind: 'tone', freq, wave, durationSec: dur };
}

// Loop a provided audio file N times into one file.
async function makeLoop(inFile, outFile, times) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const n = Math.max(2, Math.min(20, Number(times) || 2));
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-stream_loop', String(n - 1), '-i', inFile, '-c', 'copy', outFile], 300000);
  if (r.err) return { ok: false, error: `لوپ نشد: ${r.stderr.trim().slice(0, 300)}` };
  try {
    const v = await verifyFile(outFile);
    const info = await audio.audioInfo(outFile);
    return { ok: true, kind: 'loop', out: outFile, verified: v, loops: n, info: info.ok ? info : undefined };
  } catch (err) { return { ok: false, error: err.message }; }
}

// Assemble a song from provided audio parts: mix + fade + optional
// volume normalisation. Parts are mixed (audio.mixAudio, loudnorm).
async function assembleSong(files, outFile, opts = {}) {
  if (!Array.isArray(files) || files.length < 2) return { ok: false, error: 'مونتاژ آهنگ دست‌کم دو فایل صوتی می‌خواهد.' };
  const mixed = await audio.mixAudio(files, outFile);
  if (!mixed.ok) return mixed;
  if (opts.fadeInSec || opts.fadeOutSec) {
    const tmp = outFile + '.tmp';
    fs.renameSync(outFile, tmp);
    const faded = await audio.fadeAudio(tmp, outFile, Number(opts.fadeInSec) || 0, Number(opts.fadeOutSec) || 0);
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    if (!faded.ok) return faded;
    return { ...faded, kind: 'song', parts: files.length };
  }
  return { ...mixed, kind: 'song', parts: files.length };
}

// AI song generation (Suno/Udio-style) — NO proven working route
// from the codespace. Refused plainly; the working alternative is
// local assembly above (tones, loops, mixing, fades).
function makeAiSong() {
  return { ok: false, error: 'ساخت آهنگ با هوش مصنوعی (سبک Suno/Udio) از کداسپیس هیچ مسیر تاییدشده‌ای ندارد — نه کلید، نه سرویس در دسترسی که جواب بدهد؛ پس ادعایش را نمی‌کنم. جایگزین واقعی: ساخت موزیک به‌صورت محلی — تُن و درون‌مایه با ffmpeg، لوپ، میکس و فید با sox/ffmpeg از روی فایل‌های صوتی خودت.' };
}

async function creationToolsAvailable() {
  return {
    ffmpeg: which('ffmpeg'), gifsicle: which('gifsicle'), sox: which('sox'),
    pillow: (() => { try { return spawnSync('python3', ['-c', 'import PIL'], { timeout: 10000 }).status === 0; } catch { return false; } })(),
  };
}

module.exports = {
  makeGif, makeStaticSticker, makeVideoSticker, makeTgsSticker,
  generateImage, makeSlideshow, makeTitleCard, assembleVideo, makeAiVideo,
  makeTone, makeLoop, assembleSong, makeAiSong, creationToolsAvailable,
};
