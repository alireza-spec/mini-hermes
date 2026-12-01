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
// reading speed (>20 chars/sec), bad numbering, exact duplicate cues.
// Pure checks, no AI.
function auditSrt(text) {
  const p = parseSrt(text);
  if (!p.ok) return { ...p, issues: [] };
  const issues = [];
  const cues = p.cues;
  let prevText = '';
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
    // v6: exact duplicate of the previous cue (same text, back to back).
    // The v5 audit never saw these — the user's 595-defect file was
    // mostly duplicates and the fixer left every one of them.
    if (plain && plain === prevText) issues.push({ cue: c.index, kind: 'duplicate', detail: 'متن کیوی قبل تکرار شده.' });
    prevText = plain;
  }
  return { ok: true, cues: cues.length, issues, issueCount: issues.length };
}

// Split over-long lines (>42 chars) at word boundaries; a single word
// longer than the limit is hard-split at the limit. ZWNJ (\u200c) is
// not whitespace, so Persian words are never broken at a ZWNJ.
function splitLongSrtLines(text, maxLen = 42) {
  const max = Number(maxLen) > 0 ? Math.floor(Number(maxLen)) : 42;
  return String(text || '').split('\n').map((line) => {
    if (line.length <= max) return line;
    const words = line.split(/\s+/).filter(Boolean);
    const out = [];
    let cur = '';
    for (const w of words) {
      if (w.length > max) {
        if (cur) { out.push(cur); cur = ''; }
        for (let i = 0; i < w.length; i += max) out.push(w.slice(i, i + max));
        continue;
      }
      const next = cur ? `${cur} ${w}` : w;
      if (next.length > max) { out.push(cur); cur = w; }
      else cur = next;
    }
    if (cur) out.push(cur);
    return out.join('\n');
  }).join('\n');
}

// Deterministic auto-fix (no AI): drops exact duplicate cues, splits
// over-long lines at word boundaries, repairs end<=start and overlaps,
// renumbers. Returns { ok, cues, out, changedBlocks, removed, split }.
// changedBlocks counts cues actually touched (dropped + text/timing
// changed) — renumber-only shifts do NOT count, so the caption never
// claims more work than the fixer did.
// NOT repaired — unsafe to guess, said plainly in the caption:
//   * display longer than 7 s ('long'): shortening it would cut text
//   * reading speed over 20 chars/s ('too-fast'): needs shorter text
//     or a longer display, never a blind time stretch (desyncs audio)
//   * too-short cues ('short'): needs human re-timing
//   * untranslated text: needs translation, not a mechanical fix
function fixSrt(text) {
  const p = parseSrt(text);
  if (!p.ok) return { ...p, changedBlocks: 0, removed: 0, split: 0 };
  const fixed = [];
  let prevEnd = -1;
  let prevText = '';
  let changedBlocks = 0;
  let removed = 0;
  let split = 0;
  for (const c of p.cues) {
    const plain = c.text.replace(/<[^>]+>/g, '');
    if (plain && plain === prevText) { removed++; changedBlocks++; continue; }
    let start = c.start;
    let end = c.end;
    let touched = false;
    if (end <= start) { end = start + 1000; touched = true; }
    if (start < prevEnd) { start = prevEnd + 40; touched = true; }
    if (end <= start) { end = start + 1000; touched = true; }
    let outText = c.text;
    const splitText = splitLongSrtLines(c.text);
    if (splitText !== c.text) { outText = splitText; split++; touched = true; }
    if (touched) changedBlocks++;
    fixed.push({ start, end, text: outText });
    prevEnd = end;
    prevText = plain;
  }
  return { ok: true, cues: fixed.length, out: formatSrt(fixed), changedBlocks, removed, split };
}

// Honest caption for an SRT fix — the v6 anti-lie rule in code.
// NEVER says "اصلاح شد" unless changedBlocks > 0. A 0-change fix says
// plainly that nothing changed and names the remaining defect kinds
// with what would actually fix each one. A clean file says it is clean.
// Defects arrive from either audit (server.js Persian kinds or
// subtitles.js English kinds); both vocabularies are labelled here.
const SRT_KIND_LABEL = {
  'شماره‌گذاری': 'شماره‌گذاری', 'زمان': 'زمان', 'همپوشانی': 'همپوشانی',
  'خط طولانی': 'خط طولانی', 'سرعت': 'سرعت خواندن', 'ترجمه‌نشده': 'ترجمه‌نشده',
  'تکراری': 'بلوک تکراری',
  duplicate: 'بلوک تکراری', 'line-too-long': 'خط طولانی', overlap: 'همپوشانی',
  short: 'خیلی کوتاه', long: 'خیلی طولانی', 'too-fast': 'سرعت خواندن',
};
const SRT_KIND_FIX = {
  'ترجمه‌نشده': 'این بلوک‌ها انگلیسی‌اند؛ ترجمه‌شان کار اصلاح خودکار نیست — باید ترجمه شوند.',
  'زمان': 'مدت نمایش بیشتر از ۷ ثانیه است؛ کوتاه‌کردنش متن را ناخوانا می‌کند — باید دستی تقسیم یا زمان‌بندی شود.',
  'سرعت': 'سرعت خواندن خیلی تند است؛ باید متن کوتاه‌تر شود یا زمان نمایش بیشتر شود.',
  'too-fast': 'سرعت خواندن خیلی تند است؛ باید متن کوتاه‌تر شود یا زمان نمایش بیشتر شود.',
  long: 'مدت نمایش بیشتر از ۷ ثانیه است؛ کوتاه‌کردنش متن را ناخوانا می‌کند — باید دستی تقسیم یا زمان‌بندی شود.',
  short: 'مدت نمایش خیلی کوتاه است؛ زمان‌بندی دستی می‌خواهد.',
};
const SRT_KIND_FIX_FALLBACK = 'این نوع ایراد به‌صورت خودکار قابل اصلاح نیست.';
function buildSrtFixCaption({ blocks, beforeDefects, afterDefects, changedBlocks, verified }) {
  const beforeCount = (beforeDefects || []).length;
  const afterCount = (afterDefects || []).length;
  if (beforeCount === 0) {
    return { fixed: false, changedBlocks: 0, text: `زیرنویس سالم است؛ در ${blocks} بلوک ایرادی پیدا نشد.` };
  }
  if (!changedBlocks) {
    const byKind = new Map();
    for (const d of (afterDefects || [])) {
      const k = d.kind || 'نامشخص';
      byKind.set(k, (byKind.get(k) || 0) + 1);
    }
    const lines = [
      'هیچ بلوکی عوض نشد.',
      `${blocks} بلوک، ${beforeCount} ایراد بود و هر ${afterCount} ایراد ماند — این‌ها را به‌صورت خودکار درست نمی‌کنم:`,
    ];
    for (const [kind, n] of byKind) {
      lines.push(`• ${SRT_KIND_LABEL[kind] || kind} — ${n} بلوک: ${SRT_KIND_FIX[kind] || SRT_KIND_FIX_FALLBACK}`);
    }
    return { fixed: false, changedBlocks: 0, text: lines.join('\n') };
  }
  const size = verified ? ` (${verified.lines} خط، ${verified.bytes} بایت)` : '';
  return { fixed: true, changedBlocks, text: `زیرنویس اصلاح شد: ${blocks} بلوک، ${beforeCount} ایراد بود، ${afterCount} ایراد ماند، ${changedBlocks} بلوک عوض شد${size}.` };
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

// --- Subtitle CREATION (v6) ------------------------------------------------
// Build a real SRT from timed segments or from a plain transcript.
// No transcription engine is involved: the text (or its timings) must
// come from the user. Every build is validated by parseSrt + auditSrt
// before it is returned, so a bad build is refused, never served.
// Segments: [{ startMs|start, endMs|end, text }] — start/end in ms
// (or "mm:ss.mmm" / seconds as numbers). Transcript: plain text split
// into cues of ~wordsPerCue words, each cue secondsPerCue long, back
// to back from 0. Whisper is NOT installed: an audio file alone cannot
// be transcribed here — that is refused honestly, with the exact reason.
function buildSrtFromSegments(segments) {
  const list = Array.isArray(segments) ? segments : [];
  if (!list.length) return { ok: false, error: 'بخش‌های زیرنویس را بده (آرایه‌ای از {startMs, endMs, text}).' };
  const cues = [];
  for (let i = 0; i < list.length; i++) {
    const s = list[i] || {};
    // startMs/endMs are milliseconds; start/end are seconds (number)
    // or an "HH:MM:SS,mmm" timestamp (string).
    const toMs = (v, isMsField) => {
      if (typeof v === 'number' && Number.isFinite(v)) return Math.round(isMsField ? v : v * 1000);
      if (typeof v === 'string') { const p = parseTime(v); return p === null ? null : p; }
      return null;
    };
    const start = toMs(s.startMs !== undefined ? s.startMs : s.start, s.startMs !== undefined);
    const end = toMs(s.endMs !== undefined ? s.endMs : s.end, s.endMs !== undefined);
    const text = String(s.text || '').trim();
    if (start === null || end === null || end <= start || !text) {
      return { ok: false, error: `بخش ${i + 1} درست نیست — زمان شروع/پایان و متن لازم است (پایان باید بعد از شروع باشد).` };
    }
    cues.push({ index: i + 1, start, end, text });
  }
  cues.sort((a, b) => a.start - b.start);
  const out = formatSrt(cues);
  const check = parseSrt(out);
  if (!check.ok || check.cues.length !== cues.length) return { ok: false, error: 'زیرنویس ساخته‌شده اعتبارسنجی نشد؛ چیزی تحویل داده نشد.' };
  return { ok: true, cues: cues.length, out, audit: auditSrt(out) };
}

function buildSrtFromTranscript(text, opts = {}) {
  const src = String(text || '').trim();
  if (!src) return { ok: false, error: 'متن زیرنویس را بده تا از رویش SRT بسازم.' };
  const wordsPerCue = Math.max(1, Math.min(20, Number(opts.wordsPerCue) || 8));
  const secondsPerCue = Math.max(1, Math.min(10, Number(opts.secondsPerCue) || 3));
  const sentences = src.split(/(?<=[.!؟?。])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const chunks = [];
  for (const sent of sentences) {
    const words = sent.split(/\s+/);
    for (let i = 0; i < words.length; i += wordsPerCue) chunks.push(words.slice(i, i + wordsPerCue).join(' '));
  }
  if (!chunks.length) return { ok: false, error: 'متن زیرنویس خالی است.' };
  const segments = chunks.map((t, i) => ({
    startMs: i * secondsPerCue * 1000,
    endMs: (i + 1) * secondsPerCue * 1000 - 200,
    text: t,
  }));
  const built = buildSrtFromSegments(segments);
  if (!built.ok) return built;
  return { ...built, kind: 'transcript', secondsPerCue, wordsPerCue };
}

module.exports = { parseSrt, formatSrt, parseTime, formatTime, srtToVtt, vttToSrt, srtToAss, shiftSrt, auditSrt, fixSrt, splitLongSrtLines, buildSrtFixCaption, detectFirstSpeechSec, syncSubtitle, buildSrtFromSegments, buildSrtFromTranscript };
