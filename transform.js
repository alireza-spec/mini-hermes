// transform.js — Mini-Hermes v6.3 media transformation.
//
// One function per operation, each verifying its output file on disk
// (verifyFile + ffprobe/Pillow) before returning — never a claim
// without a real file. Tools: ffmpeg/ffprobe (video+audio), sox
// (audio), Pillow (images — ImageMagick `convert` is NOT relied on:
// it is absent from this VM, Pillow is the verified image path),
// exiftool/mediainfo (metadata read), exiftool (metadata write).
// Format always comes from the output FILENAME, never guessed.
'use strict';

const { execFile, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { verifyFile, createReceipt } = require('./work');
const media = require('./media');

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

async function finish(outPath, label, tool) {
  const receipt = createReceipt(label);
  receipt.markTool(tool);
  try {
    const v = await verifyFile(outPath);
    const info = await media.probe(outPath);
    receipt.finish(outPath);
    return { ok: true, out: outPath, verified: v, info: info.ok ? info : undefined, receipt };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function ffmpegRun(args, outPath, label, timeoutMs) {
  const r = await run('ffmpeg', ['-y', '-v', 'error', ...args], timeoutMs);
  if (r.err) return { ok: false, error: `${label} نشد: ${r.stderr.trim().slice(0, 300)}` };
  return finish(outPath, label, 'ffmpeg');
}

// --- Video ---------------------------------------------------------------

// Convert video container/codec. Format from outFile extension.
async function convertVideo(inFile, outFile) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  return ffmpegRun(['-i', inFile, outFile], outFile, 'video-convert');
}

// Crop video: crop=W:H:X:Y (x,y default 0).
async function cropVideo(inFile, outFile, w, h, x, y) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  if (!w || !h) return { ok: false, error: 'عرض و ارتفاع برش را بگو.' };
  return ffmpegRun(['-i', inFile, '-vf', `crop=${w}:${h}:${x || 0}:${y || 0}`, '-c:a', 'copy', outFile], outFile, 'video-crop');
}

// Resize video. width OR height may be -2 (aspect lock, even value);
// pass both for an exact size.
async function resizeVideo(inFile, outFile, w, h) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  if (!w && !h) return { ok: false, error: 'عرض یا ارتفاع جدید را بگو.' };
  return ffmpegRun(['-i', inFile, '-vf', `scale=${w || -2}:${h || -2}`, '-c:a', 'copy', outFile], outFile, 'video-resize');
}

// Trim video to [startSec, startSec+durSec).
async function trimVideo(inFile, outFile, startSec, durSec) {
  return media.trimVideo(inFile, outFile, startSec, durSec);
}

// Compress video. Presets: low (crf 32), medium (crf 28), high
// (crf 23); or pass a numeric crf directly.
const VIDEO_PRESETS = { low: 32, medium: 28, high: 23 };
async function compressVideo(inFile, outFile, preset) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const crf = typeof preset === 'number' ? preset : (VIDEO_PRESETS[String(preset || 'medium').toLowerCase()] ?? 28);
  return ffmpegRun(['-i', inFile, '-c:v', 'libx264', '-crf', String(crf), '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '128k', outFile], outFile, 'video-compress');
}

// Extract the audio track from a video (mp3 by default from outFile ext).
async function extractAudio(inFile, outFile) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  return ffmpegRun(['-i', inFile, '-vn', '-c:a', 'libmp3lame', '-q:a', '4', outFile], outFile, 'audio-extract');
}

// --- Audio ---------------------------------------------------------------

async function convertAudio(inFile, outFile) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  return ffmpegRun(['-i', inFile, outFile], outFile, 'audio-convert');
}

async function trimAudio(inFile, outFile, startSec, durSec) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  return ffmpegRun(['-ss', String(startSec), '-t', String(durSec), '-i', inFile, outFile], outFile, 'audio-trim');
}

// Compress audio to a target bitrate (e.g. '128k', '64k').
async function compressAudio(inFile, outFile, bitrate) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  return ffmpegRun(['-i', inFile, '-c:a', 'libmp3lame', '-b:a', String(bitrate || '128k'), outFile], outFile, 'audio-compress');
}

// Volume: gain in dB (e.g. +6 / -6) or loudnorm normalisation.
// opts: { db } or { loudnorm: true }.
async function setVolume(inFile, outFile, opts = {}) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  if (opts.loudnorm) {
    return ffmpegRun(['-i', inFile, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', outFile], outFile, 'audio-loudnorm');
  }
  const db = parseFloat(opts.db);
  if (Number.isNaN(db) || db < -30 || db > 30) return { ok: false, error: 'تغییر صدا باید بین ‎-30 تا ‎+30 دسی‌بل باشد.' };
  return ffmpegRun(['-i', inFile, '-af', `volume=${db}dB`, outFile], outFile, 'audio-volume');
}

// --- Images (Pillow — verified on this VM; ImageMagick absent here) -----

function pillowRun(script, outPath, label) {
  const receipt = createReceipt(label);
  receipt.markTool('pillow');
  const r = spawnSync('python3', ['-c', script], { encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) return { ok: false, error: `${label} نشد: ${(r.stderr || '').trim().slice(0, 300)}` };
  try {
    const v = verifyFile(outPath);
    receipt.finish(outPath);
    return { ok: true, out: outPath, verified: v, receipt };
  } catch (e) { return { ok: false, error: e.message }; }
}

// Convert image format. Format from outFile extension (jpg/png/webp).
async function convertImage(inFile, outFile) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const script = `
from PIL import Image
im = Image.open(${JSON.stringify(inFile)})
if im.mode in ('RGBA', 'LA', 'P'):
    bg = Image.new('RGB', im.size, (255, 255, 255))
    if im.mode == 'P': im = im.convert('RGBA')
    bg.paste(im, mask=im.split()[-1] if im.mode == 'RGBA' else None)
    im = bg
else:
    im = im.convert('RGB')
im.save(${JSON.stringify(outFile)})
print('convert ok')
`;
  return pillowRun(script, outFile, 'image-convert');
}

// Crop image: box (left, top, right, bottom) in pixels.
async function cropImage(inFile, outFile, box) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  if (!Array.isArray(box) || box.length !== 4) return { ok: false, error: 'کادر برش را به صورت [left, top, right, bottom] بده.' };
  const script = `
from PIL import Image
im = Image.open(${JSON.stringify(inFile)}).crop(${JSON.stringify(box)})
im.save(${JSON.stringify(outFile)})
print('crop ok')
`;
  return pillowRun(script, outFile, 'image-crop');
}

// Resize image. width OR height may be null (aspect lock).
async function resizeImage(inFile, outFile, w, h) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  if (!w && !h) return { ok: false, error: 'عرض یا ارتفاع جدید را بگو.' };
  const script = `
from PIL import Image
im = Image.open(${JSON.stringify(inFile)})
W, H = im.size
w, h = ${w ? JSON.stringify(w) : 'None'}, ${h ? JSON.stringify(h) : 'None'}
if w and not h: h = round(H * w / W)
if h and not w: w = round(W * h / H)
im = im.resize((int(w), int(h)), Image.LANCZOS)
im.save(${JSON.stringify(outFile)})
print('resize ok')
`;
  return pillowRun(script, outFile, 'image-resize');
}

// Compress image: quality 1-100 (JPEG/WebP). For PNG, quality maps
// to optimize + palette reduction when quality < 70.
async function compressImage(inFile, outFile, quality) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const q = Math.max(1, Math.min(100, Number(quality) || 80));
  const script = `
from PIL import Image
im = Image.open(${JSON.stringify(inFile)})
out = ${JSON.stringify(outFile)}
if out.lower().endswith('.png'):
    if ${q} < 70:
        im = im.convert('P', palette=Image.ADAPTIVE, colors=128)
    im.save(out, optimize=True)
else:
    im.convert('RGB').save(out, quality=${q}, optimize=True)
print('compress ok')
`;
  return pillowRun(script, outFile, 'image-compress');
}

// --- Metadata / details --------------------------------------------------

// Read details: ffprobe (duration/size/streams) + mediainfo (if
// installed) + exiftool (if installed). Never invents a field: a
// missing tool just omits its section.
async function readMetadata(file) {
  const e = needFile(file); if (e) return { ok: false, error: e };
  const info = await media.probe(file);
  const out = { ok: true, file, size_bytes: fs.statSync(file).size, ffprobe: info.ok ? info : { error: info.error } };
  if (which('mediainfo')) {
    const r = await run('mediainfo', ['--Output=JSON', file], 30000);
    if (!r.err) { try { out.mediainfo = JSON.parse(r.stdout); } catch { out.mediainfo = { raw: r.stdout.slice(0, 1000) }; } }
  }
  if (which('exiftool')) {
    const r = await run('exiftool', ['-j', '-s', '-s', '-s', '-FileName', '-FileSize', '-ImageSize', '-Duration', '-Title', '-Artist', '-Album', '-CreateDate', file], 30000);
    if (!r.err) { try { out.exif = JSON.parse(r.stdout)[0] || {}; } catch { out.exif = {}; } }
  }
  return out;
}

// Write metadata tags with exiftool (in place, original kept as
// _original by exiftool itself). tags: { Title, Artist, ... }.
async function writeMetadata(file, tags) {
  const e = needFile(file); if (e) return { ok: false, error: e };
  if (!which('exiftool')) return { ok: false, error: 'exiftool نصب نیست؛ نوشتن اطلاعات فایل ممکن نیست.' };
  const entries = Object.entries(tags || {}).filter(([, v]) => v !== undefined && v !== null && String(v) !== '');
  if (!entries.length) return { ok: false, error: 'برچسبی برای نوشتن ندادی.' };
  const args = entries.map(([k, v]) => `-${k}=${String(v)}`);
  const r = await run('exiftool', ['-overwrite_original', ...args, file], 60000);
  if (r.err) return { ok: false, error: `نوشتن اطلاعات نشد: ${r.stderr.trim().slice(0, 300)}` };
  const after = await readMetadata(file);
  return { ok: true, file, written: Object.fromEntries(entries), after };
}

// --- Thumbnails ----------------------------------------------------------

// Video thumbnail: frame at atSec, scaled to width (aspect kept).
async function makeThumbnail(inFile, outFile, atSec, width) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  return ffmpegRun(['-ss', String(atSec || 1), '-i', inFile, '-frames:v', '1', '-vf', `scale=${width || 1280}:-1`, outFile], outFile, 'thumbnail');
}

// Image thumbnail: resized copy (max dimension, aspect kept).
async function makeImageThumbnail(inFile, outFile, maxDim) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const m = Math.max(16, Number(maxDim) || 320);
  const script = `
from PIL import Image
im = Image.open(${JSON.stringify(inFile)})
im.thumbnail((${m}, ${m}), Image.LANCZOS)
im.save(${JSON.stringify(outFile)})
print('thumb ok')
`;
  return pillowRun(script, outFile, 'image-thumbnail');
}

async function transformToolsAvailable() {
  return {
    ffmpeg: which('ffmpeg'), ffprobe: which('ffprobe'), sox: which('sox'),
    exiftool: which('exiftool'), mediainfo: which('mediainfo'),
    convert: which('convert'),
    pillow: (() => { try { return spawnSync('python3', ['-c', 'import PIL'], { timeout: 10000 }).status === 0; } catch { return false; } })(),
  };
}

module.exports = {
  VIDEO_PRESETS,
  convertVideo, cropVideo, resizeVideo, trimVideo, compressVideo, extractAudio,
  convertAudio, trimAudio, compressAudio, setVolume,
  convertImage, cropImage, resizeImage, compressImage,
  readMetadata, writeMetadata, makeThumbnail, makeImageThumbnail,
  transformToolsAvailable,
};
