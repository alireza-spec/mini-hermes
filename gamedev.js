'use strict';
// gamedev.js — Mini-Hermes v6.1: AI-driven game building + iterative editing.
//
// The Long Ride benchmark (user order 2026-12-01 23:24): the bot must
// support the FULL loop, not just a one-shot template build —
//   (1) build a game from scratch from a chat request and send the file,
//   (2) take a change request in chat, (3) apply the change to the file,
//   (4) send the updated file back for testing.
// Every file is written to disk and verified (games.verifyGame:
// node --check on the extracted scripts + a headless-browser smoke
// test) BEFORE the bot claims it is built. The "built" message goes
// out ONLY after the file exists on disk and is sent as a document.
// If verification fails, the bot says so plainly — never a "built"
// claim with a "no tool ran" disclaimer.
//
// The AI lane is injected (default: ai.js aiText) so tests can stub it.
// Nothing here talks to Telegram; server.js owns sending.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const games = require('./games');
const aiMod = require('./ai');

const MAX_HTML_BYTES = 400 * 1024;

function extractHtml(text) {
  const t = String(text || '');
  const fenced = t.match(/```(?:html)?\s*([\s\S]*?)```/);
  if (fenced) return fenced[1].trim();
  const start = t.indexOf('<!DOCTYPE html');
  if (start >= 0) {
    const end = t.lastIndexOf('</html>');
    if (end > start) return t.slice(start, end + '</html>'.length).trim();
  }
  return t.trim();
}

// A generated file must be a real game page: DOCTYPE, a canvas or a
// script, no placeholders, no apologies, no "I can't".
function looksLikeGameHtml(html) {
  if (!html || html.length < 500) return false;
  if (!/<!DOCTYPE html/i.test(html)) return false;
  if (!/<canvas/i.test(html) && !/<script/i.test(html)) return false;
  if (/TODO|PLACEHOLDER|Lorem ipsum|نمی.?توانم|نمی.?تونم|متاسفم|متأسفم/i.test(html)) return false;
  return true;
}

function outPathFor(title) {
  const slug = String(title || 'game')
    .replace(/[^\w\u0600-\u06FF-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'game';
  return path.join(os.tmpdir(), `mini-hermes-game-${slug}-${Date.now()}.html`);
}

const GENERATE_SYSTEM = [
  'You are a game developer. Write ONE complete single-file HTML5 game.',
  'Rules, no exceptions:',
  '1. Output ONLY the complete HTML file inside one ```html fenced block. No prose before or after it.',
  '2. The game must be COMPLETE and PLAYABLE: a real game loop, input handling (keyboard + touch), scoring, start/restart, game-over state. No placeholders, no TODO, no "example" stubs.',
  '3. 2D games: plain Canvas 2D, no external assets. 3D games: Three.js via a CDN import map (https://unpkg.com/three@0.160.0/build/three.module.js).',
  '4. UI labels in Persian (the player speaks Persian). Keep the file self-contained.',
  '5. Never write apologies, explanations, or "I cannot" text inside the file.',
].join('\n');

// Generate a game from a chat request. Returns
// { ok:true, path, bytes, title, attempts } or { ok:false, error }.
async function generateGame({ prompt, title, aiText, verify, outDir } = {}) {
  const ask = aiText || aiMod.aiText;
  const check = verify || games.verifyGame;
  const req = String(prompt || '').trim();
  if (!req) return { ok: false, error: 'درخواست بازی خالی است.' };
  const fileTitle = String(title || 'بازی').slice(0, 80);
  let lastErr = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const fixNote = attempt > 1
      ? `\nThe previous attempt failed verification: ${lastErr}\nFix it and return the FULL corrected file again.`
      : '';
    const r = await ask([
      { role: 'system', content: GENERATE_SYSTEM },
      { role: 'user', content: `Build this game: ${req}\nTitle: ${fileTitle}${fixNote}` },
    ], { maxTokens: 12000, timeoutMs: 120000 });
    if (!r.ok) return { ok: false, error: `هوش مصنوعی بازی را ننوشت: ${r.error}` };
    const html = extractHtml(r.text);
    if (!looksLikeGameHtml(html)) {
      lastErr = 'خروجی هوش مصنوعی یک فایل بازی کامل نبود.';
      continue;
    }
    if (Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) {
      lastErr = 'فایل بازی بیش از حد بزرگ شد.';
      continue;
    }
    const outPath = outDir
      ? path.join(outDir, path.basename(outPathFor(fileTitle)))
      : outPathFor(fileTitle);
    fs.writeFileSync(outPath, html, 'utf8');
    const v = await check(outPath, {});
    if (!v.ok) {
      lastErr = v.error || 'تایید بازی ناموفق بود.';
      try { fs.unlinkSync(outPath); } catch { /* ignore */ }
      continue;
    }
    const bytes = fs.statSync(outPath).size;
    return { ok: true, path: outPath, bytes, title: fileTitle, attempts: attempt };
  }
  return { ok: false, error: `بازی ساخته نشد: ${lastErr}` };
}

// Parse search/replace blocks the AI returns for an edit:
//   <<<<<<< SEARCH\n<exact old text>\n=======\n<new text>\n>>>>>>> REPLACE
function parseEditBlocks(text) {
  const blocks = [];
  const re = /<<<<<<< SEARCH\n([\s\S]*?)\n=======\n([\s\S]*?)\n>>>>>>> REPLACE/g;
  let m;
  while ((m = re.exec(String(text || ''))) !== null) {
    blocks.push({ search: m[1], replace: m[2] });
  }
  return blocks;
}

const EDIT_SYSTEM = [
  'You are a game developer editing an existing single-file HTML5 game.',
  'Rules, no exceptions:',
  '1. Apply ONLY the requested change. Do not rewrite the file, do not change unrelated code.',
  '2. Output ONLY search/replace blocks, one per changed region, in this EXACT format:',
  '<<<<<<< SEARCH',
  '<the exact current text, copied character for character>',
  '=======',
  '<the new text>',
  '>>>>>>> REPLACE',
  '3. Each SEARCH block must match the current file EXACTLY once. No prose before, between, or after the blocks.',
  '4. Never write apologies or explanations.',
].join('\n');

// Apply a change request to an existing game file. Returns
// { ok:true, path, bytes, changed:true, blocks } or { ok:false, error }.
// The file is re-verified after the edit; on any failure the original
// file on disk is left untouched.
async function editGame({ filePath, changeRequest, aiText, verify } = {}) {
  const ask = aiText || aiMod.aiText;
  const check = verify || games.verifyGame;
  const req = String(changeRequest || '').trim();
  if (!req) return { ok: false, error: 'درخواست تغییر خالی است.' };
  let current;
  try {
    current = fs.readFileSync(filePath, 'utf8');
  } catch (e) {
    return { ok: false, error: `فایل بازی خوانده نشد: ${e.message}` };
  }
  const r = await ask([
    { role: 'system', content: EDIT_SYSTEM },
    { role: 'user', content: `Current game file:\n\`\`\`html\n${current}\n\`\`\`\n\nApply this change: ${req}` },
  ], { maxTokens: 8000, timeoutMs: 120000 });
  if (!r.ok) return { ok: false, error: `هوش مصنوعی تغییر را اعمال نکرد: ${r.error}` };
  const blocks = parseEditBlocks(r.text);
  if (!blocks.length) {
    return { ok: false, error: 'هوش مصنوعی هیچ بلوک تغییری برنگرداند.' };
  }
  let next = current;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const first = next.indexOf(b.search);
    if (first < 0) return { ok: false, error: `بلوک تغییر ${i + 1} در فایل پیدا نشد؛ فایل دست‌نخورده ماند.` };
    if (next.indexOf(b.search, first + 1) >= 0) {
      return { ok: false, error: `بلوک تغییر ${i + 1} چند بار در فایل تکرار شده؛ فایل دست‌نخورده ماند.` };
    }
    next = next.slice(0, first) + b.replace + next.slice(first + b.search.length);
  }
  if (next === current) return { ok: false, error: 'تغییر اعمال شد ولی فایل عوض نشد.' };
  const tmpPath = `${filePath}.edit-${Date.now()}.html`;
  fs.writeFileSync(tmpPath, next, 'utf8');
  const v = await check(tmpPath, {});
  if (!v.ok) {
    try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    return { ok: false, error: `فایل ویرایش‌شده تایید نشد: ${v.error}` };
  }
  fs.renameSync(tmpPath, filePath);
  const bytes = fs.statSync(filePath).size;
  return { ok: true, path: filePath, bytes, changed: true, blocks: blocks.length };
}

module.exports = {
  MAX_HTML_BYTES,
  extractHtml,
  looksLikeGameHtml,
  parseEditBlocks,
  generateGame,
  editGame,
};
