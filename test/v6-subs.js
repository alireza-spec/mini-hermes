// test/v6-subs.js — v6 subtitle auto-fix honesty + fixer tests (standalone, OFFLINE).
// Run: node test/v6-subs.js (exit 0 = all pass).
// Covers the v2 lie (2026-12-01 screenshot): the bot captioned an SRT
// "زیرنویس اصلاح شد" while changing 0 blocks. v6 rule: "اصلاح شد" is
// said ONLY when changedBlocks > 0; a 0-change fix says plainly that
// nothing changed and why; a clean file says it is clean. The fixer
// now really repairs duplicates + over-long lines (the 595 defects).
// Tests run the REAL code on a REAL SRT fixture
// (test/fixtures/v6-subs-real.srt: 9 blocks, duplicates + long lines +
// overlap + untranslated + >7s), both through subtitles.js and through
// the production server.js fixer (extracted from server.js source —
// server.js itself cannot be required: it starts polling on load).
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const subtitles = require('../subtitles');
const work = require('../work');

let pass = 0;
let fail = 0;
function check(name, fn) {
  try {
    fn();
    pass++;
    console.log(`  ok - ${name}`);
  } catch (err) {
    fail++;
    console.log(`FAIL - ${name}: ${err.message}`);
  }
}

const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixtures', 'v6-subs-real.srt'), 'utf8');
const UNFIXABLE_KINDS = new Set(['ترجمه‌نشده', 'زمان', 'سرعت', 'long', 'too-fast', 'short']);

// --- server.js production fixer, loaded from the real shipped source ---
function loadServerSrt() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const start = src.indexOf('function parseSrt(text) {');
  const end = src.indexOf('function srtToVtt(text) {');
  assert.ok(start !== -1 && end !== -1 && end > start, 'server.js SRT block markers not found — extraction failed');
  const fns = new Function('subtitles', src.slice(start, end) + '; return { parseSrt, auditSrt, fixSrt };')(subtitles);
  return { fns, src };
}
const { fns: serverSrt, src: serverSrc } = loadServerSrt();

// --- A. Caption honesty: buildSrtFixCaption ------------------------------
check('honesty: 0-change fix says nothing changed, never "اصلاح شد"', () => {
  const cap = subtitles.buildSrtFixCaption({
    blocks: 9,
    beforeDefects: [{ kind: 'ترجمه‌نشده' }, { kind: 'زمان' }],
    afterDefects: [{ kind: 'ترجمه‌نشده' }, { kind: 'زمان' }],
    changedBlocks: 0,
  });
  assert.strictEqual(cap.fixed, false);
  assert.ok(cap.text.includes('هیچ بلوکی عوض نشد'), 'must say fixed-nothing');
  assert.ok(!cap.text.includes('اصلاح شد'), 'must NOT claim a fix');
  assert.ok(cap.text.includes('ترجمه‌نشده'), 'must name the remaining kind');
  assert.ok(cap.text.includes('ترجمه'), 'must say what would fix it');
  assert.ok(cap.text.includes('2 ایراد'), 'must state the remaining count');
});

check('honesty: 0-change fix with subtitles.js kinds names them in Persian', () => {
  const cap = subtitles.buildSrtFixCaption({
    blocks: 4,
    beforeDefects: [{ kind: 'long' }, { kind: 'too-fast' }],
    afterDefects: [{ kind: 'long' }, { kind: 'too-fast' }],
    changedBlocks: 0,
  });
  assert.strictEqual(cap.fixed, false);
  assert.ok(cap.text.includes('هیچ بلوکی عوض نشد'));
  assert.ok(!cap.text.includes('اصلاح شد'));
  assert.ok(cap.text.includes('خیلی طولانی') && cap.text.includes('سرعت خواندن'));
});

check('honesty: clean file says it is clean, no fake fix', () => {
  const cap = subtitles.buildSrtFixCaption({ blocks: 9, beforeDefects: [], afterDefects: [], changedBlocks: 0 });
  assert.strictEqual(cap.fixed, false);
  assert.ok(cap.text.includes('سالم است') && cap.text.includes('ایرادی پیدا نشد'));
  assert.ok(!cap.text.includes('اصلاح شد') && !cap.text.includes('عوض شد'));
});

check('honesty: real fix says "اصلاح شد" with the exact numbers', () => {
  const cap = subtitles.buildSrtFixCaption({
    blocks: 9,
    beforeDefects: new Array(7), afterDefects: new Array(2),
    changedBlocks: 4, verified: { lines: 31, bytes: 1200 },
  });
  assert.strictEqual(cap.fixed, true);
  assert.ok(cap.text.includes('زیرنویس اصلاح شد'));
  assert.ok(cap.text.includes('7 ایراد بود') && cap.text.includes('2 ایراد ماند') && cap.text.includes('4 بلوک عوض شد'));
  assert.ok(cap.text.includes('31 خط') && cap.text.includes('1200 بایت'));
});

// --- B. Real SRT through subtitles.js ------------------------------------
const subBefore = subtitles.auditSrt(FIXTURE);
const subFix = subtitles.fixSrt(FIXTURE);
const subAfter = subtitles.auditSrt(subFix.out);

check('real SRT (subtitles.js): audit finds 6 issues incl. duplicate', () => {
  assert.strictEqual(subBefore.ok, true);
  assert.strictEqual(subBefore.cues, 9);
  assert.strictEqual(subBefore.issueCount, 6, JSON.stringify(subBefore.issues));
  assert.ok(subBefore.issues.some((i) => i.kind === 'duplicate'), 'duplicate kind missing');
  assert.strictEqual(subBefore.issues.filter((i) => i.kind === 'line-too-long').length, 3);
});

check('real SRT (subtitles.js): fix drops 1 duplicate, splits 2 lines, touches 4 blocks', () => {
  assert.strictEqual(subFix.ok, true);
  assert.strictEqual(subFix.cues, 8, '9 blocks - 1 duplicate = 8');
  assert.strictEqual(subFix.removed, 1);
  assert.strictEqual(subFix.split, 2);
  assert.strictEqual(subFix.changedBlocks, 4, '2 splits + 1 drop + 1 retime');
});

check('real SRT (subtitles.js): defects drop 6 -> 1, only the unfixable >7s remains', () => {
  assert.strictEqual(subAfter.issueCount, 1, JSON.stringify(subAfter.issues));
  assert.strictEqual(subAfter.issues[0].kind, 'long');
  assert.ok(!subAfter.issues.some((i) => i.kind === 'duplicate' || i.kind === 'line-too-long' || i.kind === 'overlap'));
});

check('real SRT (subtitles.js): fixed file round-trips on disk, caption matches', () => {
  const outPath = '/tmp/mini-hermes-v6-subs-fixed.srt';
  fs.writeFileSync(outPath, subFix.out);
  const verified = work.verifyFile(outPath);
  assert.ok(verified.bytes > 0 && verified.lines > 0);
  const back = fs.readFileSync(outPath, 'utf8');
  assert.strictEqual(back, subFix.out, 'disk round-trip must be byte-identical');
  const reAudit = subtitles.auditSrt(back);
  assert.strictEqual(reAudit.issueCount, subAfter.issueCount, 're-audit of the disk file must match');
  const cap = subtitles.buildSrtFixCaption({
    blocks: subBefore.cues, beforeDefects: subBefore.issues,
    afterDefects: subAfter.issues, changedBlocks: subFix.changedBlocks, verified,
  });
  assert.ok(cap.fixed && cap.text.includes('6 ایراد بود') && cap.text.includes('1 ایراد ماند') && cap.text.includes('4 بلوک عوض شد'));
  const parsed = subtitles.parseSrt(back);
  assert.strictEqual(parsed.cues.length, 8);
  assert.ok(parsed.cues.every((c) => c.text.split('\n').every((l) => l.length <= 42)), 'no line over 42 chars may survive');
});

// --- C. changedBlocks matches the file diff (no-drop case) ---------------
check('file diff: no-drop fix — semantic changedBlocks equals positional diff exactly', () => {
  // Same fixture minus the duplicate block: nothing is dropped, so the
  // positional block diff (work.countChangedBlocks) must equal the
  // fixer's semantic count exactly. (With a drop, positions shift and
  // the positional count inflates — that is why the caption uses the
  // semantic count; see the next check.)
  const parsed = subtitles.parseSrt(FIXTURE);
  const noDup = subtitles.formatSrt(parsed.cues.filter((c) => c.index !== 3));
  const before = subtitles.auditSrt(noDup);
  const fixed = subtitles.fixSrt(noDup);
  assert.strictEqual(fixed.removed, 0);
  assert.strictEqual(fixed.changedBlocks, 3, '2 splits + 1 retime');
  assert.strictEqual(work.countChangedBlocks(noDup, fixed.out).changedBlocks, fixed.changedBlocks,
    'positional diff must equal semantic changedBlocks when nothing is dropped');
  const serverFixed = serverSrt.fixSrt(noDup);
  assert.strictEqual(serverFixed.changedBlocks, 3);
  assert.strictEqual(work.countChangedBlocks(noDup, serverFixed.text).changedBlocks, 3);
});

check('file diff: with a drop, positional diff inflates (renumber shift) — caption uses semantic count', () => {
  const positional = work.countChangedBlocks(FIXTURE, subFix.out).changedBlocks;
  assert.ok(positional > subFix.changedBlocks, `positional ${positional} must exceed semantic ${subFix.changedBlocks}`);
  assert.strictEqual(subFix.changedBlocks, 4);
});

// --- D. Real SRT through the production server.js fixer ------------------
const srvBefore = serverSrt.auditSrt(FIXTURE);
const srvFix = serverSrt.fixSrt(FIXTURE);
const srvAfter = serverSrt.auditSrt(srvFix.text);

check('real SRT (server.js): audit finds 7 defects', () => {
  assert.strictEqual(srvBefore.blocks.length, 9);
  assert.strictEqual(srvBefore.defects.length, 7, JSON.stringify(srvBefore.defects));
});

check('real SRT (server.js): fix touches 4 blocks, defects drop 7 -> 2', () => {
  assert.strictEqual(srvFix.changedBlocks, 4);
  assert.strictEqual(srvFix.removed, 1);
  assert.strictEqual(srvFix.split, 2);
  assert.strictEqual(srvAfter.defects.length, 2, JSON.stringify(srvAfter.defects));
  assert.deepStrictEqual(srvAfter.defects.map((d) => d.kind).sort(), ['ترجمه‌نشده', 'زمان']);
  assert.ok(srvAfter.defects.every((d) => UNFIXABLE_KINDS.has(d.kind)), 'only unfixable kinds may remain');
});

check('real SRT (server.js): overlap retimed, lines split, numbers gapless', () => {
  assert.ok(srvFix.text.includes('00:00:24,040 --> 00:00:26,000'), 'overlap start must move to prevEnd+40ms');
  const blocks = serverSrt.parseSrt(srvFix.text);
  assert.strictEqual(blocks.length, 8);
  assert.deepStrictEqual(blocks.map((b) => b.idx), [1, 2, 3, 4, 5, 6, 7, 8], 'renumbered 1..8 with no gap');
  assert.ok(blocks.every((b) => b.text.split('\n').every((l) => l.length <= 42)), 'no line over 42 chars may survive');
});

check('real SRT (server.js): fixed text round-trips, caption numbers match', () => {
  const outPath = '/tmp/mini-hermes-v6-subs-server-fixed.srt';
  fs.writeFileSync(outPath, srvFix.text);
  const verified = work.verifyFile(outPath);
  const back = fs.readFileSync(outPath, 'utf8');
  assert.strictEqual(back, srvFix.text);
  assert.strictEqual(serverSrt.auditSrt(back).defects.length, srvAfter.defects.length);
  const cap = subtitles.buildSrtFixCaption({
    blocks: srvBefore.blocks.length, beforeDefects: srvBefore.defects,
    afterDefects: srvAfter.defects, changedBlocks: srvFix.changedBlocks, verified,
  });
  assert.ok(cap.text.includes('7 ایراد بود') && cap.text.includes('2 ایراد ماند') && cap.text.includes('4 بلوک عوض شد'));
});

// --- E. No-defect SRT: nothing to fix, says clean ------------------------
const CLEAN_SRT = '1\n00:00:01,000 --> 00:00:04,000\nسلام دنیا\n\n2\n00:00:05,000 --> 00:00:08,000\nروز خوبی داشته باشی\n';
check('clean SRT: fixer changes 0 blocks, caption says clean', () => {
  const fixed = subtitles.fixSrt(CLEAN_SRT);
  assert.strictEqual(fixed.changedBlocks, 0);
  assert.strictEqual(fixed.out, subtitles.formatSrt(subtitles.parseSrt(CLEAN_SRT).cues));
  const before = subtitles.auditSrt(CLEAN_SRT);
  assert.strictEqual(before.issueCount, 0);
  const cap = subtitles.buildSrtFixCaption({
    blocks: before.cues, beforeDefects: before.issues,
    afterDefects: subtitles.auditSrt(fixed.out).issues, changedBlocks: fixed.changedBlocks,
  });
  assert.strictEqual(cap.fixed, false);
  assert.ok(cap.text.includes('سالم است'));
  assert.ok(!cap.text.includes('اصلاح شد'));
  const srvFixed = serverSrt.fixSrt(CLEAN_SRT);
  assert.strictEqual(srvFixed.changedBlocks, 0);
  assert.strictEqual(srvFixed.text, CLEAN_SRT);
});

// --- F. Line splitter ------------------------------------------------------
check('splitter: long Persian line splits at word boundaries, no word broken', () => {
  const line = 'این دیالوگ خیلی طولانی است و در یک خط جا نمی‌شود و باید به دو خط تقسیم شود تا خوانا بماند';
  assert.ok(line.length > 42);
  const out = subtitles.splitLongSrtLines(line);
  const lines = out.split('\n');
  assert.ok(lines.length >= 2);
  assert.ok(lines.every((l) => l.length <= 42), JSON.stringify(lines));
  assert.strictEqual(lines.join(' '), line, 'words must survive intact, in order');
});

check('splitter: a single 50-char word hard-splits at 42', () => {
  const word = 'x'.repeat(50);
  const out = subtitles.splitLongSrtLines(word);
  assert.deepStrictEqual(out.split('\n'), ['x'.repeat(42), 'x'.repeat(8)]);
});

check('splitter: short lines pass through untouched', () => {
  const text = 'سلام دنیا\nروز خوبی داشته باشی';
  assert.strictEqual(subtitles.splitLongSrtLines(text), text);
});

// --- G. Unfixable-only file through the production fixer ------------------
check('unfixable-only SRT: production fixer changes 0 blocks, text identical, honest caption', () => {
  const unfixable = '1\n00:00:01,000 --> 00:00:04,000\nThis is an untranslated English line here\n\n2\n00:00:05,000 --> 00:00:14,000\nاین صحنه خیلی طولانی است\nموسیقی آن نه ثانیه طول می‌کشد\n';
  const before = serverSrt.auditSrt(unfixable);
  assert.strictEqual(before.defects.length, 2, JSON.stringify(before.defects));
  const fixed = serverSrt.fixSrt(unfixable);
  assert.strictEqual(fixed.changedBlocks, 0);
  assert.strictEqual(fixed.text, unfixable, '0-change fix must be byte-identical');
  const cap = subtitles.buildSrtFixCaption({
    blocks: before.blocks.length, beforeDefects: before.defects,
    afterDefects: serverSrt.auditSrt(fixed.text).defects, changedBlocks: fixed.changedBlocks,
  });
  assert.strictEqual(cap.fixed, false);
  assert.ok(cap.text.includes('هیچ بلوکی عوض نشد'));
  assert.ok(!cap.text.includes('اصلاح شد'));
});

// --- H. Static guard: the old lying caption is gone from server.js -------
check('guard: server.js no longer builds the old "اصلاح شد" caption inline', () => {
  assert.ok(!serverSrc.includes('زیرنویس اصلاح شد: ${before.blocks.length}'),
    'old inline caption template must be gone');
  assert.ok(serverSrc.includes('buildSrtFixCaption'), 'fixSrtFile must use the honest caption builder');
  assert.ok(serverSrc.includes('result.changedBlocks === 0'), 'fixSrtFile must branch on 0 changes');
});

console.log(`\nv6-subs: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
