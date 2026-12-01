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

module.exports = { createReceipt, verifyFile, countLines, countChangedBlocks };
