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

// Detailed 7-kind audit — the SAME kinds, thresholds and Persian labels
// as the bot's SRT display audit (server.js auditSrt), so the defect
// count the user sees and the count the corrector works from always
// agree. Kinds: شماره‌گذاری، زمان، همپوشانی، خط طولانی (>۴۲ حرف)،
// سرعت (>۲۰ حرف/ثانیه)، ترجمه‌نشده، تکراری.
function auditSrtDetailed(text) {
  const p = parseSrt(text);
  if (!p.ok) return { ...p, defects: [], defectCount: 0 };
  const defects = [];
  const cues = p.cues;
  let prevEnd = -1;
  let prevText = '';
  cues.forEach((c, i) => {
    const n = i + 1;
    if (c.index !== n) defects.push({ block: n, kind: 'شماره‌گذاری', detail: `شماره‌ی بلوک ${c.index} است، باید ${n} باشد` });
    const start = c.start;
    const end = c.end;
    if (end <= start) defects.push({ block: n, kind: 'زمان', detail: 'زمان پایان قبل از شروع است' });
    else if (end - start > 7000) defects.push({ block: n, kind: 'زمان', detail: `طول نمایش ${((end - start) / 1000).toFixed(1)} ثانیه است (بیشتر از ۷ ثانیه)` });
    if (prevEnd >= 0 && start < prevEnd) defects.push({ block: n, kind: 'همپوشانی', detail: `شروع بلوک قبل از پایان بلوک قبل است` });
    for (const line of c.text.split('\n')) {
      if (line.length > 42) defects.push({ block: n, kind: 'خط طولانی', detail: `خط ${line.length} حرف است (بیشتر از ۴۲)` });
    }
    const cps = c.text.replace(/\s/g, '').length / Math.max((end - start) / 1000, 0.1);
    if (cps > 20) defects.push({ block: n, kind: 'سرعت', detail: `سرعت خواندن ${cps.toFixed(0)} حرف در ثانیه است (بیشتر از ۲۰)` });
    if (/[A-Za-z]{4,}/.test(c.text) && (c.text.match(/[A-Za-z]/g) || []).length > c.text.length * 0.5) {
      defects.push({ block: n, kind: 'ترجمه‌نشده', detail: 'این بلوک بیشتر انگلیسی است' });
    }
    if (c.text === prevText && c.text) defects.push({ block: n, kind: 'تکراری', detail: 'متن بلوک قبل تکرار شده' });
    prevEnd = Math.max(prevEnd, end);
    prevText = c.text;
  });
  return { ok: true, cues: cues.length, defects, defectCount: defects.length };
}

const SRT_MAX_LINE = 42;
const SRT_MAX_CPS = 20;
const SRT_MAX_DUR_MS = 7000;

// Wrap one line to <= maxLen chars, word-aware (splits on spaces;
// a single word longer than maxLen is hard-split). Lines that already
// fit are returned untouched.
function wrapSrtLine(line, maxLen) {
  if (line.length <= maxLen) return [line];
  const words = line.split(/\s+/).filter(Boolean);
  const out = [];
  let cur = '';
  for (const w of words) {
    if (w.length > maxLen) {
      if (cur) { out.push(cur); cur = ''; }
      for (let i = 0; i < w.length; i += maxLen) out.push(w.slice(i, i + maxLen));
      continue;
    }
    const next = cur ? cur + ' ' + w : w;
    if (next.length > maxLen) { out.push(cur); cur = w; }
    else cur = next;
  }
  if (cur) out.push(cur);
  return out.length ? out : [line];
}

function reflowSrtText(text) {
  const lines = [];
  for (const line of String(text).split('\n')) lines.push(...wrapSrtLine(line, SRT_MAX_LINE));
  return lines.join('\n');
}

// Deterministic SRT repair — fixes what can be fixed WITHOUT AI:
//   * drops a cue whose text repeats the previous cue (تکراری)
//   * reflows lines longer than 42 chars (خط طولانی)
//   * fixes numbering (renumbered on output), bad timing, overlaps,
//     >7 s display (capped at 7 s) and too-fast reading (extends the
//     end time within the 7 s cap and the next cue's start)
//   * does NOT translate mostly-English cues (ترجمه‌نشده) — those stay
//     as remaining defects and are reported honestly.
// Returns { ok, out, cues, changedBlocks, droppedBlocks, before, after,
// fixedByKind }. changedBlocks counts cues whose text or timing actually
// changed plus dropped cues — tracked during repair, never inferred
// from a raw positional diff (a dropped block shifts every later block,
// which would fake a huge changed count).
function correctSrt(text) {
  const p = parseSrt(text);
  if (!p.ok) return p;
  const before = auditSrtDetailed(text);
  const cues = p.cues;
  // Pass 1: drop duplicates + reflow long lines.
  const kept = [];
  let droppedBlocks = 0;
  let prevText = '';
  for (const c of cues) {
    if (c.text && c.text === prevText) { droppedBlocks++; continue; }
    const newText = reflowSrtText(c.text);
    kept.push({ ...c, text: newText, textChanged: newText !== c.text });
    prevText = c.text;
  }
  // Pass 2: timing (overlap, bad end, >7 s, too-fast) in cue order.
  let prevEnd = -1;
  let changedBlocks = droppedBlocks;
  for (let i = 0; i < kept.length; i++) {
    const c = kept[i];
    const origStart = c.start;
    const origEnd = c.end;
    let start = c.start;
    let end = c.end;
    if (start < prevEnd) start = prevEnd + 40;
    if (end <= start) end = start + 1000;
    if (end - start > SRT_MAX_DUR_MS) end = start + SRT_MAX_DUR_MS;
    const chars = c.text.replace(/\s/g, '').length;
    const neededMs = Math.ceil((chars / SRT_MAX_CPS) * 1000);
    if (neededMs > end - start) {
      const nextStart = i + 1 < kept.length ? kept[i + 1].start : null;
      let cap = start + SRT_MAX_DUR_MS;
      if (nextStart !== null) cap = Math.min(cap, nextStart - 40);
      const want = Math.min(start + neededMs, cap);
      if (want > end) end = want;
    }
    if (end <= start) end = start + 1000;
    c.start = start;
    c.end = end;
    // v6.1 (review catch): renumbering IS a change — formatSrt() rewrites
    // the index to i+1 on output. A numbering-only file previously
    // reported changedBlocks 0 and hit the no-send guard even though
    // the output differed from the input.
    if (c.textChanged || start !== origStart || end !== origEnd || c.index !== i + 1) changedBlocks++;
    prevEnd = end;
  }
  const out = formatSrt(kept);
  const after = auditSrtDetailed(out);
  const countByKind = (list) => { const m = {}; for (const d of list) m[d.kind] = (m[d.kind] || 0) + 1; return m; };
  const b = countByKind(before.defects);
  const a = countByKind(after.defects);
  const fixedByKind = {};
  for (const k of Object.keys(b)) fixedByKind[k] = Math.max(0, b[k] - (a[k] || 0));
  return { ok: true, out, cues: kept.length, changedBlocks, droppedBlocks, before, after, fixedByKind };
}

module.exports = { parseSrt, formatSrt, parseTime, formatTime, srtToVtt, vttToSrt, srtToAss, shiftSrt, auditSrt, auditSrtDetailed, correctSrt, detectFirstSpeechSec, syncSubtitle };
