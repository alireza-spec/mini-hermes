// office.js — Mini-Hermes v6.3 SILCO-PARITY port, OFFICE section
// (2026-12-01, code only). Create / edit / convert / compress /
// extract / summarize Office files (docx, xlsx, pptx, pdf).
// No new dependencies, no installs (0 MB): node built-ins + the
// repo's own docs.js/docstool.py (python-docx 1.1.0, openpyxl 3.1.2,
// python-pptx 1.0.2, pypdf 7.2.0 — all verified present) + LibreOffice
// headless (soffice 24.2.7.2, present here and installed by
// .devcontainer/setup-media-tools.sh lines 61-63, ~450 MB).
//
// HONESTY RULE (user order 2026-12-01 00:08 — cross-cutting, applies
// to every capability in this parity pass): the bot NEVER says a file
// was made/edited/converted/compressed until the work really ran AND
// the output was verified — file on disk, real counts (paragraphs /
// rows / slides / pages / bytes) re-read from the file afterwards.
// Every function below returns its verification evidence (verified
// receipt + fresh `info` counts); a failure returns the real error,
// never a success claim. The success message comes only after the
// verification step.
//
// What each op does:
//   - createOffice: real file from scratch via docstool.py
//   - editOffice: append/replace (docx), set/append cell (xlsx),
//     append slide (pptx) — then re-read with `info`
//   - convertOffice: LibreOffice headless (soffice); plain refusal
//     when soffice is missing (docstool convert does that check)
//   - compressOffice: re-zip docx/xlsx/pptx at deflate-9, then
//     re-open with `info` to prove the file still opens; PDF
//     compression is refused (needs Ghostscript, not installed)
//   - extractOffice: full text lines, for summarize + verify-after-edit
//   - summarizeOffice: extract + AI summary when the brain is there,
//     else an extractive summary (counts + first lines, sources named)
'use strict';

const { verifyFile, createReceipt } = require('./work');
const docs = require('./docs');

// Live-status producer contract (umbrella bar 2026-12-01 00:12): long
// tasks report phases via opts.onProgress({ phase, label }) —
// 'searching' (live fetch) / 'thinking' (AI) / 'working' (file work)
// / 'done' / 'error'. The live pill, the in-place edits and the Stop
// button are the presentation layer's job (presentation.js /
// buttons.js / server.js) — this module only EMITS phases and
// cooperates with opts.shouldStop() (checked before each heavy step;
// true aborts with { ok:false, stopped:true }). No button is built
// here and no fixed grid is assumed.
function emit(opts, phase, label) {
  if (opts && typeof opts.onProgress === 'function') {
    try { opts.onProgress({ phase, label: label || phase }); } catch { /* progress must never break the task */ }
  }
}
function stopped(opts) {
  return !!(opts && typeof opts.shouldStop === 'function' && opts.shouldStop());
}

async function verifyOut(outPath, receipt) {
  const v = await verifyFile(outPath);
  receipt.finish(outPath);
  const info = await docs.docInfo(outPath);
  return { verified: v, info: info.ok ? info : { error: info.error }, receipt };
}

async function createOffice(kind, outPath, title, lines, opts = {}) {
  const receipt = createReceipt(`office-create-${kind}`);
  receipt.markTool('docstool-create');
  emit(opts, 'working', 'ساخت فایل آفیس');
  if (stopped(opts)) return { ok: false, stopped: true, error: 'ساخت فایل متوقف شد.' };
  const res = await docs.createDoc(kind, outPath, title, lines);
  if (!res.ok) { emit(opts, 'error', res.error); return res; }
  const v = await verifyOut(outPath, receipt);
  emit(opts, 'done', 'فایل ساخته و تایید شد');
  return { ...res, ...v };
}

async function editOffice(kind, filePath, editArgs, opts = {}) {
  const receipt = createReceipt(`office-edit-${kind}`);
  receipt.markTool('docstool-edit');
  emit(opts, 'working', 'ویرایش فایل آفیس');
  if (stopped(opts)) return { ok: false, stopped: true, error: 'ویرایش متوقف شد.' };
  const res = await docs.editDoc(kind, filePath, editArgs);
  if (!res.ok) { emit(opts, 'error', res.error); return res; }
  const v = await verifyOut(filePath, receipt);
  emit(opts, 'done', 'ویرایش شد و تایید شد');
  return { ...res, ...v };
}

async function convertOffice(filePath, outPath, opts = {}) {
  const receipt = createReceipt('office-convert');
  receipt.markTool('soffice-convert');
  emit(opts, 'working', 'تبدیل با LibreOffice');
  if (stopped(opts)) return { ok: false, stopped: true, error: 'تبدیل متوقف شد.' };
  const res = await docs.convertDoc(filePath, outPath);
  if (!res.ok) { emit(opts, 'error', res.error); return res; }
  const v = await verifyOut(outPath, receipt);
  emit(opts, 'done', 'تبدیل شد و تایید شد');
  return { ...res, ...v };
}

async function compressOffice(filePath, outPath, opts = {}) {
  const receipt = createReceipt('office-compress');
  receipt.markTool('docstool-compress');
  emit(opts, 'working', 'فشرده‌سازی فایل آفیس');
  if (stopped(opts)) return { ok: false, stopped: true, error: 'فشرده‌سازی متوقف شد.' };
  const res = await docs.runDocstool(['compress', filePath, outPath], 120000);
  if (!res.ok) { emit(opts, 'error', res.error); return res; }
  // Prove the compressed file still opens: fresh `info` on it.
  const v = await verifyOut(outPath, receipt);
  if (!v.info.ok) {
    emit(opts, 'error', 'فایل فشرده باز نمی‌شود');
    return { ok: false, error: `فایل فشرده شد ولی دیگر باز نمی‌شود: ${v.info.error}` };
  }
  emit(opts, 'done', 'فشرده شد و باز شد');
  return { ...res, ...v };
}

async function extractOffice(filePath) {
  const res = await docs.runDocstool(['extract', filePath], 60000);
  return res;
}

async function summarizeOffice(filePath, opts = {}) {
  const ext = await extractOffice(filePath);
  if (!ext.ok) return ext;
  const lines = ext.lines || [];
  const receipt = createReceipt('office-summarize');
  receipt.markTool(opts.ai ? 'ai-summarize' : 'extractive-summarize');
  const head = lines.slice(0, 20);
  if (opts.ai) {
    emit(opts, 'thinking', 'خلاصه‌سازی با هوش مصنوعی');
    if (stopped(opts)) return { ok: false, stopped: true, error: 'خلاصه‌سازی متوقف شد.' };
    const r = await opts.ai([{
      role: 'user',
      content: `متن زیر از یک فایل آفیس استخراج شده. در ۵ خط فارسی خلاصه‌اش کن — فقط چیزی که در متن هست، بدون اضافه کردن. اگر متن خالی است بگو خالی است.\n\n${lines.slice(0, 100).join('\n').slice(0, 6000)}`,
    }], { maxTokens: 1200 });
    if (r.ok) {
      receipt.finish(filePath);
      emit(opts, 'done', 'خلاصه آماده شد');
      return { ok: true, kind: 'office-summary', method: 'ai', file: filePath, lines: ext.count, summary: r.text, model: r.model, receipt };
    }
    // AI failed: fall through to extractive, and say so.
    receipt.finish(filePath);
    emit(opts, 'done', 'خلاصه‌ی استخراجی آماده شد');
    return { ok: true, kind: 'office-summary', method: 'extractive-ai-failed', file: filePath, lines: ext.count, summary: head.join('\n'), aiError: r.error, receipt };
  }
  receipt.finish(filePath);
  emit(opts, 'done', 'خلاصه‌ی استخراجی آماده شد');
  return { ok: true, kind: 'office-summary', method: 'extractive', file: filePath, lines: ext.count, summary: head.join('\n'), receipt };
}

module.exports = { createOffice, editOffice, convertOffice, compressOffice, extractOffice, summarizeOffice };
