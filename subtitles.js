// subtitles.js — Mini-Hermes v5 pure-JS subtitle tools.
//
// No AI, no network: SRT/VTT/ASS parse + convert + audit + shift
// are all local string work, verified by the v5 test on real SRT text.
// Sync uses ffmpeg silencedetect (coarse speech-onset offset only —
// exact word-level sync needs Whisper, which is not installed; the
// skill note says so plainly).
'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');

function parseTime(s) {
  const m = String(s || '').trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})$/);
  if (!m) return null;
  const h = Number(m[1] || 0);
  const min = Number(m[2]);
  const sec = Number(m[3]);
  const ms = Number((m[4] + '000').slice(0, 3));
  if (min > 59 || sec > 59) return null;
  return ((h * 3600 + min * 60 + sec) * 1000) + ms;
}

function formatTime(ms) {
  const total = Math.max(0, Math.round(ms));
  const h = Math.floor(total / 3600000);
  const min = Math.floor((total % 3600000) / 60000);
  const sec = Math.floor((total % 60000) / 1000);
  const milli = total % 1000;
  const p = (n, l) => String(n).padStart(l, '0');
  return `${p(h, 2)}:${p(min, 2)}:${p(sec, 2)},${p(milli, 3)}`;
}

// Parse SRT text -> { ok, cues: [{ index, start, end, text }] }.
// Tolerates missing index lines and \r\n.
function parseSrt(text) {
  const src = String(text || '').replace(/\r\n?/g, '\n').trim();
  if (!src) return { ok: false, error: 'متن زیرنویس خالی است.' };
  const blocks = src.split(/\n\s*\n/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    if (!lines.length) continue;
    let i = 0;
    let index = cues.length + 1;
    if (/^\d+$/.test(lines[0].trim())) { index = Number(lines[0].trim()); i = 1; }
    if (i >= lines.length) continue;
    const tm = lines[i].match(/(.+?)\s*-->\s*(.+)/);
    if (!tm) continue;
    const start = parseTime(tm[1]);
    const end = parseTime(tm[2]);
    if (start === null || end === null || end <= start) continue;
    const cueText = lines.slice(i + 1).join('\n').trim();
    if (!cueText) continue;
    cues.push({ index, start, end, text: cueText });
  }
  if (!cues.length) return { ok: false, error: 'هیچ کیوی معتبر SRT پیدا نشد.' };
  cues.sort((a, b) => a.start - b.start);
  return { ok: true, cues };
}

function formatSrt(cues) {
  return cues.map((c, i) => `${i + 1}\n${formatTime(c.start)} --> ${formatTime(c.end)}\n${c.text}`).join('\n\n') + '\n';
}

function srtToVtt(text) {
  const p = parseSrt(text);
  if (!p.ok) return p;
  const body = p.cues.map((c) => `${formatTime(c.start).replace(',', '.')} --> ${formatTime(c.end).replace(',', '.')}\n${c.text}`).join('\n\n');
  return { ok: true, cues: p.cues.length, out: `WEBVTT\n\n${body}\n` };
}

function vttToSrt(text) {
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const body = src.replace(/^WEBVTT[^\n]*\n/, '').replace(/^\s*NOTE[^\n]*(\n[^\n]*)?/m, '');
  // VTT timestamps use dots; parseSrt accepts both . and , as separators.
  return parseSrt(body).ok ? { ok: true, cues: parseSrt(body).cues.length, out: formatSrt(parseSrt(body).cues) } : parseSrt(body);
}

function srtToAss(text, style = {}) {
  const p = parseSrt(text);
  if (!p.ok) return p;
  const fontSize = Number(style.fontSize) || 48;
  const color = String(style.color || 'FFFFFF');
  const assTime = (ms) => {
    const t = formatTime(ms).replace(',', '.');
    return t.slice(0, -1); // h:mm:ss.cs
  };
  const header = '[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\n\n[V4+ Styles]\n'
    + `Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,${fontSize},&H00${color},&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  const events = p.cues.map((c) => `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Default,,0,0,0,,${c.text.replace(/\n/g, '\\N')}`).join('\n');
  return { ok: true, cues: p.cues.length, out: `${header}${events}\n` };
}

function shiftSrt(text, offsetMs) {
  const p = parseSrt(text);
  if (!p.ok) return p;
  const off = Number(offsetMs);
  if (!Number.isFinite(off)) return { ok: false, error: 'جابه‌جایی زمانی عدد نیست.' };
  const shifted = p.cues.map((c) => ({ ...c, start: Math.max(0, c.start + off), end: Math.max(0, c.end + off) })).filter((c) => c.end > c.start);
  return { ok: true, cues: shifted.length, offsetMs: off, out: formatSrt(shifted) };
}

// Quality audit: overlaps, empty/short cues, overlong lines (>42 chars),
// reading speed (>20 chars/sec), bad numbering. Pure checks, no AI.
function auditSrt(text) {
  const p = parseSrt(text);
  if (!p.ok) return { ...p, issues: [] };
  const issues = [];
  const cues = p.cues;
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    const durSec = (c.end - c.start) / 1000;
    const plain = c.text.replace(/<[^>]+>/g, '');
    if (durSec < 0.8) issues.push({ cue: c.index, kind: 'short', detail: `مدت ${durSec.toFixed(1)} ثانیه — خیلی کوتاه است.` });
    if (durSec > 7) issues.push({ cue: c.index, kind: 'long', detail: `مدت ${durSec.toFixed(1)} ثانیه — خیلی طولانی است.` });
    for (const line of plain.split('\n')) {
      if (line.length > 42) issues.push({ cue: c.index, kind: 'line-too-long', detail: `خط ${line.length} حرف دارد (حد ۴۲).` });
    }
    const cps = plain.replace(/\s/g, '').length / durSec;
    if (cps > 20) issues.push({ cue: c.index, kind: 'too-fast', detail: `سرعت خواندن ${cps.toFixed(1)} حرف/ثانیه — خیلی تند است.` });
    if (i > 0 && c.start < cues[i - 1].end) issues.push({ cue: c.index, kind: 'overlap', detail: `با کیوی ${cues[i - 1].index} هم‌پوشانی دارد.` });
  }
  return { ok: true, cues: cues.length, issues, issueCount: issues.length };
}

// First speech onset via ffmpeg silencedetect: returns the second at
// which the first non-silence starts, or { ok:false } when ffmpeg or
// the file is missing. Coarse by design (0.5 s silence window).
function detectFirstSpeechSec(file) {
  return new Promise((resolve) => {
    if (!file || !fs.existsSync(file)) { resolve({ ok: false, error: `فایل پیدا نشد: ${file}` }); return; }
    execFile('ffmpeg', ['-i', file, '-af', 'silencedetect=noise=-30dB:d=0.5', '-f', 'null', '-'], { timeout: 120000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      const out = String(stderr || '') + String(stdout || '');
      const m = out.match(/silence_end:\s*([\d.]+)/);
      if (m) { resolve({ ok: true, firstSpeechSec: Number(m[1]) }); return; }
      if (/silence_start:\s*0(\.0+)?\s*\n/.test(out) && !m) {
        // Audio starts with speech (no leading silence at all).
        resolve({ ok: true, firstSpeechSec: 0 });
        return;
      }
      resolve({ ok: false, error: 'شروع گفتار با silencedetect پیدا نشد (شاید فایل بی‌صداست یا ffmpeg خطا داد).' });
    });
  });
}

// Coarse sync: offset = firstSpeech - firstCueStart; shift the SRT.
// Returns the shifted SRT text + the offset. Exact sync needs Whisper.
async function syncSubtitle(file, srtText) {
  const p = parseSrt(srtText);
  if (!p.ok) return p;
  const det = await detectFirstSpeechSec(file);
  if (!det.ok) return det;
  const firstCueSec = p.cues[0].start / 1000;
  const offsetSec = +(det.firstSpeechSec - firstCueSec).toFixed(2);
  const shifted = shiftSrt(srtText, Math.round(offsetSec * 1000));
  if (!shifted.ok) return shifted;
  return { ok: true, offsetSec, firstSpeechSec: det.firstSpeechSec, firstCueSec, cues: shifted.cues, out: shifted.out, note: 'همگام‌سازی درشت است (شروع گفتار در برابر اولین کیو)؛ همگام‌سازی دقیق کلمه‌به‌کلمه به Whisper نیاز دارد.' };
}

module.exports = { parseSrt, formatSrt, parseTime, formatTime, srtToVtt, vttToSrt, srtToAss, shiftSrt, auditSrt, detectFirstSpeechSec, syncSubtitle };
