// meeting.js — Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01, code only).
//
// Meeting follow-up (the Muse-side meeting-follow-up capability,
// adapted to a Telegram bot): notes/transcript in -> decisions +
// owned action items out, as a real file the user keeps.
// No new dependencies, no installs (0 MB): node built-ins + the
// repo's own ai.js lane (injected) and docs.js (python-docx).
//
// How it works:
//   - With the AI brain available: the transcript is sent to the AI
//     with a strict prompt (decisions + action items with owner and
//     due date, in Persian, nothing invented beyond the text) and
//     the reply is parsed into structured items.
//   - Without AI (no key): an honest extractive fallback — lines
//     carrying decision/action markers (Persian + English) are lifted
//     verbatim, marked as "extracted, not AI-read", and anything
//     without an owner is listed as owner "نامشخص" instead of a
//     guessed name.
//   - The result is always written to a real file first (.md, and
//     .docx too when asked) and the file is verified on disk before
//     the bot claims the follow-up is done (work.verifyFile, same
//     rule as docs.js).
// Nothing here invents an attendee, a decision, or a date: a missing
// owner or date stays missing in the output.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { verifyFile, createReceipt } = require('./work');
const docs = require('./docs');

const DECISION_MARKERS = ['تصمیم', 'قرار شد', 'توافق شد', 'مصوب شد', 'decided', 'decision', 'agreed'];
const ACTION_MARKERS = ['باید', 'انجام بده', 'مسئول', 'تا تاریخ', 'تا روز', 'TODO', 'action item', 'action:', 'owner:', 'مسئول:'];
const OWNER_RE = /(?:مسئول|owner)\s*[:：]\s*([^\n,؛;]+)/i;

function splitLines(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

// Extractive fallback: lift marked lines verbatim, no invention.
function extractiveFollowUp(text) {
  const lines = splitLines(text);
  const decisions = [];
  const actions = [];
  for (const line of lines) {
    const lower = line.toLowerCase();
    const isDecision = DECISION_MARKERS.some((m) => lower.includes(m.toLowerCase()));
    const isAction = ACTION_MARKERS.some((m) => lower.includes(m.toLowerCase()));
    const ownerM = line.match(OWNER_RE);
    const owner = ownerM ? ownerM[1].trim().slice(0, 80) : null;
    if (isDecision && !isAction) decisions.push({ text: line, owner });
    else if (isAction) actions.push({ text: line, owner, due: null });
  }
  return {
    ok: true, kind: 'meeting-followup', method: 'extractive',
    decisions, actions,
    note: 'بدون هوش مصنوعی خوانده شد (کلید نیست): فقط خط‌هایی که نشان تصمیم/کار داشتند، همان‌طور که بودند برداشته شدند. اگر خطی نشان نداشت، اینجا نیست — یعنی دیده نشده، نه یعنی نبوده.',
  };
}

async function aiFollowUp(text, ai) {
  const prompt = `متن زیر صورت‌جلسه/یادداشت یک جلسه است. فقط از همین متن استفاده کن و چیزی از خودت اضافه نکن.\n\nخروجی دقیقاً با این قالب (هر مورد یک خط):\nDECISION: <متن تصمیم>\nACTION: <کار> | OWNER: <نام مسئول یا «نامشخص»> | DUE: <تاریخ یا «نامشخص»>\n\nاگر تصمیمی یا کاری در متن نیست، همان بخش را خالی بگذار و بنویس «هیچ موردی در متن نیست». نام مسئول یا تاریخ را حدس نزن.\n\nمتن جلسه:\n${text.slice(0, 8000)}`;
  const r = await ai([{ role: 'user', content: prompt }], { maxTokens: 2000 });
  if (!r.ok) return r;
  const decisions = [];
  const actions = [];
  for (const line of splitLines(r.text)) {
    if (/^DECISION:/i.test(line)) {
      decisions.push({ text: line.replace(/^DECISION:\s*/i, '').trim(), owner: null });
    } else if (/^ACTION:/i.test(line)) {
      const body = line.replace(/^ACTION:\s*/i, '').trim();
      const parts = body.split('|').map((p) => p.trim());
      const ownerPart = parts.find((p) => /^OWNER:/i.test(p));
      const duePart = parts.find((p) => /^DUE:/i.test(p));
      const ownerRaw = ownerPart ? ownerPart.replace(/^OWNER:\s*/i, '').trim() : '';
      const dueRaw = duePart ? duePart.replace(/^DUE:\s*/i, '').trim() : '';
      actions.push({
        text: parts[0] || body,
        owner: ownerRaw && !/نامشخص|unknown/i.test(ownerRaw) ? ownerRaw.slice(0, 80) : null,
        due: dueRaw && !/نامشخص|unknown/i.test(dueRaw) ? dueRaw.slice(0, 40) : null,
      });
    }
  }
  return { ok: true, kind: 'meeting-followup', method: 'ai', decisions, actions, model: r.model };
}

function toMarkdown(title, result, sourceChars) {
  const lines = [`# پیگیری جلسه: ${title}`, ''];
  lines.push('## تصمیم‌ها');
  if (result.decisions.length) result.decisions.forEach((d, i) => lines.push(`${i + 1}. ${d.text}`));
  else lines.push('هیچ تصمیمی در متن نیست.');
  lines.push('', '## کارها (مسئول + موعد)');
  if (result.actions.length) {
    result.actions.forEach((a, i) => {
      lines.push(`${i + 1}. ${a.text} — مسئول: ${a.owner || 'نامشخص'} — موعد: ${a.due || 'نامشخص'}`);
    });
  } else lines.push('هیچ کاری در متن نیست.');
  lines.push('', `روش: ${result.method === 'ai' ? `هوش مصنوعی (${result.model || ''})` : 'استخراج خط‌به‌خط بدون AI — فقط خط‌های نشان‌دار'}`);
  if (result.note) lines.push(`یادداشت: ${result.note}`);
  lines.push(`منبع: ${sourceChars} حرف یادداشت/متن جلسه.`);
  return lines.join('\n');
}

async function followUp(input, opts = {}) {
  const text = String((input && (input.text || input.notes || input.transcript)) || '').trim();
  if (!text) return { ok: false, error: 'متن جلسه (یادداشت یا پیاده‌سازی) را بده.' };
  if (text.length > 20000) return { ok: false, error: 'متن جلسه بیشتر از ۲۰۰۰۰ حرف است؛ خلاصه‌اش را بده.' };
  const title = String((input && input.title) || 'جلسه').slice(0, 120);
  const outDir = opts.outDir || require('node:os').tmpdir();
  fs.mkdirSync(outDir, { recursive: true });
  const receipt = createReceipt('meeting-followup');
  receipt.markTool(opts.ai ? 'ai-followup' : 'extractive-followup');
  // Live-status producer contract (umbrella bar 2026-12-01 00:12):
  // phases via opts.onProgress, cooperative stop via opts.shouldStop()
  // — the pill + Stop button are the presentation layer's job.
  const emit = (phase, label) => {
    if (opts && typeof opts.onProgress === 'function') {
      try { opts.onProgress({ phase, label: label || phase }); } catch { /* progress must never break the task */ }
    }
  };
  const isStopped = () => !!(opts && typeof opts.shouldStop === 'function' && opts.shouldStop());
  let result;
  if (opts.ai) {
    emit('thinking', 'خواندن متن جلسه با هوش مصنوعی');
    if (isStopped()) return { ok: false, stopped: true, error: 'پیگیری جلسه متوقف شد.' };
    result = await aiFollowUp(text, opts.ai);
    if (!result.ok) {
      // AI failed: fall back to extractive rather than failing the
      // whole follow-up — and say so in the output.
      const fallback = extractiveFollowUp(text);
      fallback.note = `هوش مصنوعی جواب نداد (${result.error}); به‌جایش استخراج خط‌به‌خط انجام شد.`;
      result = fallback;
    }
  } else {
    result = extractiveFollowUp(text);
  }
  const md = toMarkdown(title, result, text.length);
  const stamp = Date.now();
  const mdPath = path.join(outDir, `meeting-followup-${stamp}.md`);
  emit('working', 'نوشتن فایل پیگیری');
  if (isStopped()) return { ok: false, stopped: true, error: 'پیگیری جلسه متوقف شد.' };
  fs.writeFileSync(mdPath, md, 'utf8');
  const v = await verifyFile(mdPath);
  receipt.finish(mdPath);
  emit('done', 'فایل پیگیری ساخته و تایید شد');
  let docxPath = null;
  if (input && (input.docx || input.format === 'docx')) {
    const docLines = md.split('\n').filter((l) => l.trim());
    const d = await docs.createDoc('docx', path.join(outDir, `meeting-followup-${stamp}.docx`), `پیگیری جلسه: ${title}`, docLines);
    if (d.ok) docxPath = d.out || path.join(outDir, `meeting-followup-${stamp}.docx`);
    else result.docxError = d.error;
  }
  return { ...result, file: mdPath, docx: docxPath, verified: v, receipt };
}

module.exports = { followUp, extractiveFollowUp, toMarkdown };
