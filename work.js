// Work receipts — Mini-Hermes v3, the anti-fake rule in code.
//
// The v2 defect (proven by screenshot, 2026-12-01): the bot claimed a
// subtitle file was "corrected" and sent a file back without any real
// work behind it. The rule is now enforced in code, not just in the
// prompt:
//
//   A task is done ONLY when a real tool ran AND its output was verified
//   on disk. A completion message without a receipt is refused.
//
// A receipt records every real tool call (ffmpeg, file write, python,
// browser fetch...) and verifies the output file (exists, non-empty,
// line count) BEFORE the bot sends it or claims the task is done.
// verifyFile() is also used directly for every file-producing path
// (GIF, images, documents, subtitles) — no send without a disk check.
'use strict';

const fs = require('node:fs');

function countLines(text) {
  if (!text) return 0;
  return text.split('\n').filter((l) => l.trim() !== '').length;
}

// Verify an output file on disk. Returns { name, bytes, lines } or
// throws with a plain reason. Never returns a fake "ok" for a missing
// or empty file.
function verifyFile(filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    throw new Error(`فایل خروجی روی دیسک نیست: ${filePath}`);
  }
  if (!stat.isFile()) throw new Error(`خروجی فایل نیست: ${filePath}`);
  if (stat.size === 0) throw new Error(`فایل خروجی خالی است: ${filePath}`);
  let lines = null;
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    lines = countLines(text);
  } catch {
    lines = null; // binary output (GIF/PNG/MP3): bytes are the proof
  }
  return { name: filePath.split('/').pop(), bytes: stat.size, lines };
}

// Count how many SRT blocks changed between two texts (line-level diff
// of the serialised blocks). Counted by code, never by the model.
function countChangedBlocks(beforeText, afterText) {
  const norm = (t) => String(t || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const before = norm(beforeText).split(/\n\s*\n/);
  const after = norm(afterText).split(/\n\s*\n/);
  const max = Math.max(before.length, after.length);
  let changed = 0;
  for (let i = 0; i < max; i++) {
    if ((before[i] || '') !== (after[i] || '')) changed++;
  }
  return { beforeBlocks: before.length, afterBlocks: after.length, changedBlocks: changed };
}

function createReceipt(label) {
  const tools = [];
  return {
    label,
    markTool(name, detail) {
      tools.push({ name, detail: detail || '', at: Date.now() });
    },
    get tools() { return tools.slice(); },
    get ran() { return tools.length > 0; },
    // Refuse a completion message when no real tool ran. Call this
    // BEFORE sending any "انجام شد" text.
    requireTool() {
      if (!tools.length) {
        throw new Error('هیچ ابزاری اجرا نشد؛ کار انجام نشده و نمی‌توانم بگویم انجام شد.');
      }
    },
    // Verify the output file AND require a tool run. Returns the
    // verification record for the completion message.
    finish(filePath) {
      this.requireTool();
      if (!filePath) throw new Error('فایل خروجی مشخص نیست.');
      return verifyFile(filePath);
    },
  };
}

module.exports = { createReceipt, verifyFile, countLines, countChangedBlocks, flagUnverifiedClaims, askedForFileAction };

// ------------------------------------------------------------------
// flagUnverifiedClaims(text, toolsUsed, askedForFile) — v5 anti-fake
// gap: the receipt rule above covers file-producing MODULES, but a
// free-text AI answer can still claim it did a file task while no
// tool ran at all (the model has no tools in a plain chat turn).
//
// Conservative by design — it flags ONLY when all three hold:
//   1. the answer contains a STRONG completion claim about a file or
//      action («ساختم»، «ذخیره شد»، «انجام شد»، «فرستادم»، ...),
//   2. NO real tool ran during this turn (toolsUsed is empty), and
//   3. the user's message actually asked for a file/task action
//      (askedForFile — computed by the caller via askedForFileAction).
// Pure chat never flags: no file request, no flag. A claim after a
// real tool run never flags either. When it flags, it appends ONE
// honest line to the answer — it never rewrites the model's text.
// Returns the (possibly flagged) text, unchanged when clean.
// ------------------------------------------------------------------
const COMPLETION_CLAIM_RES = [
  /ساخته شد/,
  /ساختم/,
  /ذخیره شد/,
  /ذخیره کردم/,
  /انجام شد/,
  /انجامش دادم/,
  /انجام دادم/,
  /فرستادم/,
  /ارسال شد/,
  /ارسال کردم/,
  /آماده شد/,
  /تمام شد/,
  /تموم شد/,
  /درست شد/,
  /درستش کردم/,
  /نوشته شد/,
  /نوشتم/,
  /آپلود شد/,
  /دانلود شد/,
  /تبدیل شد/,
  /تبدیل کردم/,
  /اصلاح شد/,
  /اصلاح کردم/,
  /به‌روز شد/,
  /ویرایش شد/,
  /\b(created|saved|sent|uploaded|finished|fixed|converted|downloaded)\b/i,
  /\bthe file is ready\b/i,
];

const UNVERIFIED_NOTE = '⚠️ توجه: در این جواب هیچ ابزاری اجرا نشد، پس ادعای انجام کار بالا تایید نشده است — چیزی روی دیسک ساخته یا بررسی نشده است.';

// askedForFileAction(userText) — did the user ask for a file/task
// ACTION (build / save / send / convert / fix a file, game, site,
// document, subtitle...)? Deliberately narrow: pure-AI asks
// (translate this text, summarise, explain, analyse) are NOT file
// actions — the model doing them needs no tool and must never flag.
const FILE_ACTION_RES = [
  /بساز/,
  /درست کن/,
  /ذخیره کن/,
  /بفرست/,
  /ارسال کن/,
  /دانلود کن/,
  /تبدیل کن/,
  /اصلاح کن/,
  /تصحیح کن/,
  /ویرایش کن/,
  /آپلود کن/,
  /فایل بساز/,
  /سند بساز/,
  /بازی بساز/,
  /سایت بساز/,
  /گیف بساز/,
  /عکس بساز/,
  /ویدیو بساز/,
  /زیرنویس بساز/,
  /موزیک بساز/,
  /\b(make|create|build|generate)\b.{0,40}\b(file|document|image|video|game|site|audio|subtitle|spreadsheet|presentation)\b/i,
  /\b(save|send|download|convert|fix|edit|upload)\b.{0,40}\b(file|document|image|video|game|site|audio|subtitle)\b/i,
];

function askedForFileAction(text) {
  const t = String(text || '');
  if (!t) return false;
  return FILE_ACTION_RES.some((re) => re.test(t));
}

function flagUnverifiedClaims(text, toolsUsed, askedForFile) {
  if (!text || !askedForFile) return text;
  if (Array.isArray(toolsUsed) && toolsUsed.length > 0) return text;
  if (!COMPLETION_CLAIM_RES.some((re) => re.test(text))) return text;
  if (text.includes(UNVERIFIED_NOTE)) return text;
  return `${text}\n\n${UNVERIFIED_NOTE}`;
}
