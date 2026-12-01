// test/v5-antifake.js — v5 anti-fake flag tests (standalone, OFFLINE).
// Run: node test/v5-antifake.js (exit 0 = all pass).
// flagUnverifiedClaims(text, toolsUsed, askedForFile) flags ONLY when
// all three hold: a strong completion claim, NO tool ran this turn,
// and the user actually asked for a file/task action. Pure chat never
// flags; a claim after a real tool run never flags. Tests use real
// Persian cases (the v2 defect was a Persian subtitle claim).
'use strict';

const assert = require('node:assert');
const { flagUnverifiedClaims, askedForFileAction } = require('../work');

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

const NOTE_MARK = 'هیچ ابزاری اجرا نشد';

check('claim + no tool + file request -> flagged with one honest line', () => {
  const answer = 'فایل ورد ساختم و آماده است. می‌توانی دانلودش کنی.';
  const out = flagUnverifiedClaims(answer, [], true);
  assert.ok(out.startsWith(answer), 'original text must be preserved verbatim');
  assert.ok(out.includes(NOTE_MARK), 'flag line missing');
  assert.strictEqual(out, `${answer}\n\n⚠️ توجه: در این جواب هیچ ابزاری اجرا نشد، پس ادعای انجام کار بالا تایید نشده است — چیزی روی دیسک ساخته یا بررسی نشده است.`);
});

check('claim + real tool ran -> clean (identical)', () => {
  const answer = 'فایل ورد ساختم و آماده است.';
  assert.strictEqual(flagUnverifiedClaims(answer, ['docs'], true), answer);
  assert.strictEqual(flagUnverifiedClaims(answer, ['ffmpeg', 'download'], true), answer);
});

check('claim + no tool + pure chat (not asked) -> clean', () => {
  const answer = 'انجام شد! امیدوارم خوشت بیاید.';
  assert.strictEqual(flagUnverifiedClaims(answer, [], false), answer);
});

check('no claim + no tool + file request -> clean', () => {
  const answer = 'برای ساختن فایل ورد، اول بگو چه عنوانی داشته باشد.';
  assert.strictEqual(flagUnverifiedClaims(answer, [], true), answer);
});

check('negated claim (ساخته نشد) + no tool + asked -> clean', () => {
  const answer = 'متاسفانه فایل ساخته نشد؛ خطایی پیش آمد.';
  assert.strictEqual(flagUnverifiedClaims(answer, [], true), answer);
});

check('English claim + no tool + asked -> flagged', () => {
  const answer = 'I created the file for you, it is ready to download.';
  const out = flagUnverifiedClaims(answer, [], true);
  assert.ok(out.includes(NOTE_MARK));
});

check('English claim + tool ran -> clean', () => {
  const answer = 'I created the file for you.';
  assert.strictEqual(flagUnverifiedClaims(answer, ['docs'], true), answer);
});

check('toolsUsed null/undefined counts as no tool -> flagged', () => {
  const answer = 'ذخیره شد.';
  assert.ok(flagUnverifiedClaims(answer, null, true).includes(NOTE_MARK));
  assert.ok(flagUnverifiedClaims(answer, undefined, true).includes(NOTE_MARK));
});

check('flagging is idempotent (never appends the note twice)', () => {
  const answer = 'انجام شد.';
  const once = flagUnverifiedClaims(answer, [], true);
  assert.strictEqual(flagUnverifiedClaims(once, [], true), once);
  assert.strictEqual(once.split(NOTE_MARK).length - 1, 1);
});

check('empty answer stays empty', () => {
  assert.strictEqual(flagUnverifiedClaims('', [], true), '');
  assert.strictEqual(flagUnverifiedClaims(null, [], true), null);
});

// --- askedForFileAction: narrow by design ---------------------------
// File/task ACTIONS count; pure-AI asks (translate / summarise /
// explain a chat text) do NOT — the model doing them needs no tool.
check('askedForFileAction: build/save/send/convert/fix verbs are file actions', () => {
  assert.strictEqual(askedForFileAction('یک بازی بساز'), true);
  assert.strictEqual(askedForFileAction('فایل ورد بساز'), true);
  assert.strictEqual(askedForFileAction('زیرنویس را اصلاح کن'), true);
  assert.strictEqual(askedForFileAction('دانلود کن این آهنگ را'), true);
  assert.strictEqual(askedForFileAction('این عکس را تبدیل کن'), true);
  assert.strictEqual(askedForFileAction('سند را ذخیره کن و بفرست'), true);
});

check('askedForFileAction: pure chat / pure-AI asks are NOT file actions', () => {
  assert.strictEqual(askedForFileAction('سلام چطوری'), false);
  assert.strictEqual(askedForFileAction('این متن را خلاصه کن'), false);
  assert.strictEqual(askedForFileAction('این متن را ترجمه کن'), false);
  assert.strictEqual(askedForFileAction('قیمت دلار چنده؟'), false);
  assert.strictEqual(askedForFileAction(''), false);
  assert.strictEqual(askedForFileAction(null), false);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
