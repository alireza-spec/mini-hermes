// audio.js — Mini-Hermes v3 audio editing suite.
// Real tools, real commands, real verification:
// - ffmpeg + sox: mixing, speed/pitch changes, cutting/cropping,
//   format conversion, file info (mediainfo / ffprobe).
// - Vocal isolation: Demucs (AI separator). Demucs needs torch + a
//   model download (~1 GB install, slow on a 2-core CPU — a 3-minute
//   song can take minutes). If Demucs is NOT installed, isolateVocals
//   refuses plainly ("Demucs نصب نیست") instead of faking isolation.
//   A crude ffmpeg centre-channel karaoke filter is NOT separation
//   and is never presented as such.
// Every task runs a real command; the output file is verified on disk
// (exists, duration via ffprobe, size) BEFORE the bot sends it or
// claims it is done; the reply states what really changed (new
// duration, tempo factor, sections cut).
'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { verifyFile, createReceipt } = require('./work');
const mocks = require('./mocks'); // v5: Demucs mock gated behind MINI_HERMES_TEST_MOCKS=1

function run(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs || 120000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function which(cmd) {
  return run('which', [cmd]).then((r) => !r.err && !!r.stdout.trim());
}

async function audioInfo(file) {
  if (!fs.existsSync(file)) return { ok: false, error: `فایل پیدا نشد: ${file}` };
  const r = await run('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', file]);
  if (r.err) return { ok: false, error: `ffprobe خواند نشد: ${r.stderr.trim().slice(0, 200) || r.err.message}` };
  try {
    const j = JSON.parse(r.stdout);
    const fmt = j.format || {};
    const audio = (j.streams || []).find((s) => s.codec_type === 'audio') || {};
    return {
      ok: true,
      file,
      duration_sec: parseFloat(fmt.duration || audio.duration || 0),
      size_bytes: parseInt(fmt.size || 0, 10) || fs.statSync(file).size,
      format: fmt.format_name || '',
      codec: audio.codec_name || '',
      sample_rate: audio.sample_rate || '',
      channels: audio.channels || '',
      bit_rate: fmt.bit_rate || audio.bit_rate || '',
    };
  } catch (e) {
    return { ok: false, error: `خروجی ffprobe خوانا نبود: ${e.message}` };
  }
}

async function verifyAudioOut(outPath, receipt) {
  const v = await verifyFile(outPath);
  const info = await audioInfo(outPath);
  if (!info.ok) throw new Error(`خروجی ساخته شد ولی اطلاعاتش خوانده نشد: ${info.error}`);
  receipt.finish(outPath);
  return { ...info, verified: v, receipt };
}

// Cut a section: ffmpeg -ss START -t DUR (accurate seek).
async function cutAudio(inFile, outFile, startSec, durSec) {
  const receipt = createReceipt('audio-cut');
  receipt.markTool('ffmpeg-cut');
  if (!fs.existsSync(inFile)) return { ok: false, error: `فایل پیدا نشد: ${inFile}` };
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-ss', String(startSec), '-t', String(durSec), '-i', inFile, outFile]);
  if (r.err) return { ok: false, error: `برش نشد: ${r.stderr.trim().slice(0, 300)}` };
  try {
    const v = await verifyAudioOut(outFile, receipt);
    return { ok: true, out: outFile, start_sec: startSec, duration_sec: durSec, ...v };
  } catch (e) { return { ok: false, error: e.message }; }
}

// Speed change: atempo (0.5–2.0 per filter; chain for wider range).
// keepPitch=false → speed changes pitch too (classic slowed/reverb
// style uses atempo + a slight pitch shift; keepPitch=true uses
// atempo only, which preserves pitch by design).
async function speedAudio(inFile, outFile, factor) {
  const receipt = createReceipt('audio-speed');
  receipt.markTool('ffmpeg-atempo');
  if (!fs.existsSync(inFile)) return { ok: false, error: `فایل پیدا نشد: ${inFile}` };
  const f = parseFloat(factor);
  if (!f || f <= 0 || f > 4) return { ok: false, error: 'ضریب سرعت باید بین 0.25 تا 4 باشد.' };
  let chain = [];
  let rest = f;
  while (rest > 2.0) { chain.push('atempo=2.0'); rest /= 2.0; }
  while (rest < 0.5) { chain.push('atempo=0.5'); rest /= 0.5; }
  chain.push(`atempo=${rest.toFixed(3)}`);
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-i', inFile, '-filter:a', chain.join(','), outFile]);
  if (r.err) return { ok: false, error: `تغییر سرعت نشد: ${r.stderr.trim().slice(0, 300)}` };
  try {
    const v = await verifyAudioOut(outFile, receipt);
    return { ok: true, out: outFile, factor: f, ...v };
  } catch (e) { return { ok: false, error: e.message }; }
}

// Pitch shift (semitones) without changing duration: asetrate +
// atempo compensation.
async function pitchAudio(inFile, outFile, semitones) {
  const receipt = createReceipt('audio-pitch');
  receipt.markTool('ffmpeg-pitch');
  if (!fs.existsSync(inFile)) return { ok: false, error: `فایل پیدا نشد: ${inFile}` };
  const st = parseFloat(semitones);
  if (Number.isNaN(st) || st < -12 || st > 12) return { ok: false, error: 'تغییر گام باید بین ‎-12 تا ‎+12 نیم‌پرده باشد.' };
  const info = await audioInfo(inFile);
  if (!info.ok) return info;
  const rate = parseInt(info.sample_rate || 44100, 10);
  const ratio = Math.pow(2, st / 12);
  const newRate = Math.round(rate * ratio);
  const filter = `asetrate=${newRate},aresample=${rate},atempo=${(1 / ratio).toFixed(4)}`;
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-i', inFile, '-filter:a', filter, outFile]);
  if (r.err) return { ok: false, error: `تغییر گام نشد: ${r.stderr.trim().slice(0, 300)}` };
  try {
    const v = await verifyAudioOut(outFile, receipt);
    return { ok: true, out: outFile, semitones: st, ...v };
  } catch (e) { return { ok: false, error: e.message }; }
}

// Mix two (or more) files into one: amix with normalisation.
async function mixAudio(files, outFile) {
  const receipt = createReceipt('audio-mix');
  receipt.markTool('ffmpeg-amix');
  for (const f of files) if (!fs.existsSync(f)) return { ok: false, error: `فایل پیدا نشد: ${f}` };
  if (files.length < 2) return { ok: false, error: 'میکس دست‌کم دو فایل می‌خواهد.' };
  const inputs = files.flatMap((f) => ['-i', f]);
  const r = await run('ffmpeg', ['-y', '-v', 'error', ...inputs,
    '-filter_complex', `amix=inputs=${files.length}:duration=longest, loudnorm=I=-16:TP=-1.5:LRA=11`, outFile]);
  if (r.err) return { ok: false, error: `میکس نشد: ${r.stderr.trim().slice(0, 300)}` };
  try {
    const v = await verifyAudioOut(outFile, receipt);
    return { ok: true, out: outFile, inputs: files.length, ...v };
  } catch (e) { return { ok: false, error: e.message }; }
}

// Fade in/out + volume.
async function fadeAudio(inFile, outFile, fadeInSec, fadeOutSec) {
  const receipt = createReceipt('audio-fade');
  receipt.markTool('ffmpeg-fade');
  if (!fs.existsSync(inFile)) return { ok: false, error: `فایل پیدا نشد: ${inFile}` };
  const info = await audioInfo(inFile);
  if (!info.ok) return info;
  const dur = info.duration_sec || 0;
  const parts = [];
  if (fadeInSec > 0) parts.push(`afade=t=in:st=0:d=${fadeInSec}`);
  if (fadeOutSec > 0 && dur > fadeOutSec) parts.push(`afade=t=out:st=${(dur - fadeOutSec).toFixed(2)}:d=${fadeOutSec}`);
  if (!parts.length) return { ok: false, error: 'مدت فید را بگو.' };
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-i', inFile, '-af', parts.join(','), outFile]);
  if (r.err) return { ok: false, error: `فید نشد: ${r.stderr.trim().slice(0, 300)}` };
  try {
    const v = await verifyAudioOut(outFile, receipt);
    return { ok: true, out: outFile, fade_in_sec: fadeInSec, fade_out_sec: fadeOutSec, ...v };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function convertAudio(inFile, outFile) {
  const receipt = createReceipt('audio-convert');
  receipt.markTool('ffmpeg-convert');
  if (!fs.existsSync(inFile)) return { ok: false, error: `فایل پیدا نشد: ${inFile}` };
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-i', inFile, outFile]);
  if (r.err) return { ok: false, error: `تبدیل نشد: ${r.stderr.trim().slice(0, 300)}` };
  try {
    const v = await verifyAudioOut(outFile, receipt);
    return { ok: true, out: outFile, ...v };
  } catch (e) { return { ok: false, error: e.message }; }
}

// --- Vocal isolation (Demucs) --------------------------------------------
// Demucs is the real separator. Install: pip install demucs (+ torch).
// ~1 GB on disk, slow on 2 cores. If it is not installed, this
// refuses plainly — never a fake "isolated" file. The caller may pass
// a mock runner (tests) via DEMUCS_MOCK=1.
async function demucsAvailable() {
  if (mocks.mockOn('DEMUCS_MOCK') || mocks.mockOn('DEMUUCS_MOCK')) return { available: true, driver: 'mock' };
  const r = await run('python3', ['-c', 'import demucs; print(demucs.__version__)']);
  if (r.err) return { available: false, reason: 'Demucs نصب نیست. با setup-media-tools.sh نصبش کن (pip install demucs).' };
  return { available: true, version: r.stdout.trim() };
}

async function isolateVocals(inFile, outDir, opts = {}) {
  const receipt = createReceipt('audio-isolate');
  receipt.markTool('demucs');
  if (!fs.existsSync(inFile)) return { ok: false, error: `فایل پیدا نشد: ${inFile}` };
  if (mocks.mockOn('DEMUCS_MOCK') || opts.mock) {
    // Mocked separator (tests): produce a real small wav via ffmpeg
    // so the verify step exercises the real path.
    const stem = path.join(outDir, 'vocals.wav');
    fs.mkdirSync(outDir, { recursive: true });
    const r = await run('ffmpeg', ['-y', '-v', 'error', '-i', inFile, '-t', '5', stem]);
    if (r.err) return { ok: false, error: `جداسازی (mock) نشد: ${r.stderr.trim().slice(0, 200)}` };
    const v = await verifyAudioOut(stem, receipt);
    return { ok: true, mock: true, vocals: stem, other: path.join(outDir, 'no_vocals.wav'), ...v };
  }
  const avail = await demucsAvailable();
  if (!avail.available) return { ok: false, error: avail.reason };
  fs.mkdirSync(outDir, { recursive: true });
  const model = opts.model || 'htdemucs';
  const r = await run('python3', ['-m', 'demucs', '-n', model, '--two-stems=vocals', '-o', outDir, inFile], 900000);
  if (r.err) return { ok: false, error: `Demucs اجرا نشد: ${r.stderr.trim().slice(-300) || r.err.message}` };
  const base = path.basename(inFile, path.extname(inFile));
  const vocals = path.join(outDir, model, base, 'vocals.wav');
  const other = path.join(outDir, model, base, 'no_vocals.wav');
  if (!fs.existsSync(vocals)) return { ok: false, error: 'Demucs خروجی وکال نساخت.' };
  try {
    const v = await verifyAudioOut(vocals, receipt);
    return { ok: true, vocals, other: fs.existsSync(other) ? other : null, model, ...v };
  } catch (e) { return { ok: false, error: e.message }; }
}

// --- Text to speech (espeak-ng, installed by setup-media-tools.sh) -----
// Reads Persian text aloud into a wav file (real TTS, not a claim).
// espeak-ng's Persian voice is robotic — the reply says so plainly.
// If espeak-ng is missing, refuse plainly.
async function speakText(text, outFile, lang) {
  const receipt = createReceipt('tts');
  receipt.markTool('espeak-ng');
  const t = String(text || '').trim();
  if (!t) return { ok: false, error: 'متن را بگو.' };
  if (t.length > 2000) return { ok: false, error: 'متن برای خواندن بلند بیشتر از ۲۰۰۰ حرف است.' };
  const hasSox = await which('sox');
  const r = await run('espeak-ng', ['-v', lang || 'fa', '-s', '150', '-w', outFile, t]);
  if (r.err) return { ok: false, error: `خواندن بلند نشد: ${r.stderr.trim().slice(0, 200) || 'espeak-ng نصب نیست.'}` };
  try {
    const v = await verifyFile(outFile);
    receipt.finish(outFile);
    return { ok: true, out: outFile, verified: v, lang: lang || 'fa', note: 'صدای espeak-ng ماشینی است؛ برای صدای طبیعی‌تر باید سرویس دیگری وصل شود.', receipt };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function audioToolsAvailable() {
  return {
    ffmpeg: await which('ffmpeg'),
    ffprobe: await which('ffprobe'),
    sox: await which('sox'),
    mediainfo: await which('mediainfo'),
    espeak: await which('espeak-ng'),
    demucs: (await demucsAvailable()).available,
  };
}

module.exports = {
  audioInfo, cutAudio, speedAudio, pitchAudio, mixAudio, fadeAudio,
  convertAudio, isolateVocals, demucsAvailable, audioToolsAvailable,
  speakText,
};
