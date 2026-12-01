// test/v6-subtitles.js — Mini-Hermes v6 subtitle-repair fix.
// Standalone: `node test/v6-subtitles.js`, exit 0 = pass.
// OFFLINE ONLY: pure string work on subtitles.js, no network, no AI.
//
// Regression: the user's v5 phone test showed the bot sending a file
// captioned "زیرنویس اصلاح شد" with 0 blocks changed and all 595 errors
// still in place — the old fixSrt only repaired timing, so long lines,
// duplicates and the rest survived untouched. v6 correctSrt actually
// rewrites those blocks, and fixSrtFile sends nothing when 0 changed.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const subtitles = require(path.join(ROOT, 'subtitles.js'));
const work = require(path.join(ROOT, 'work.js'));

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, extra) {
  if (cond) { passed++; console.log(`  ok: ${name}`); }
  else { failed++; failures.push(name); console.log(`  FAIL: ${name}${extra ? ' — ' + extra : ''}`); }
}

// Planted-error SRT: one defect of every kind the audit knows.
//   1: clean. 2: long line + overlap + too fast. 3: exact duplicate of 2.
//   4: too fast. 5: >7 s display + untranslated + long line. 6 (idx 9):
//   wrong numbering + overlap.
const PLANTED = [
  '1', '00:00:01,000 --> 00:00:02,000', 'سلام دنیا', '',
  '2', '00:00:01,500 --> 00:00:03,000', 'این یک خط خیلی خیلی خیلی طولانی است که باید شکسته شود چون بیش از چهل و دو حرف دارد', '',
  '3', '00:00:03,000 --> 00:00:04,000', 'این یک خط خیلی خیلی خیلی طولانی است که باید شکسته شود چون بیش از چهل و دو حرف دارد', '',
  '4', '00:00:04,000 --> 00:00:04,200', 'متن کوتاه ولی خیلی سریع خوانده میشود چون زمان کم است و حروف زیاد دارد اینجا', '',
  '5', '00:00:05,000 --> 00:00:20,000', 'This is an English block that was never translated at all', '',
  '9', '00:00:06,000 --> 00:00:08,000', 'آخرین بلوک',
].join('\n');

const CLEAN = [
  '1', '00:00:01,000 --> 00:00:03,000', 'سلام', '',
  '2', '00:00:04,000 --> 00:00:06,000', 'دنیا', '',
].join('\n');

function main() {
  console.log('== auditSrtDetailed: all 7 kinds detected ==');
  const before = subtitles.auditSrtDetailed(PLANTED);
  check('planted file parses', before.ok === true && before.cues === 6, JSON.stringify(before));
  const kinds = new Set(before.defects.map((d) => d.kind));
  check('all 7 Persian kinds present (شماره‌گذاری، زمان، همپوشانی، خط طولانی، سرعت، ترجمه‌نشده، تکراری)',
    ['شماره‌گذاری', 'زمان', 'همپوشانی', 'خط طولانی', 'سرعت', 'ترجمه‌نشده', 'تکراری'].every((k) => kinds.has(k)),
    [...kinds].join(','));
  check('planted defect count is 13', before.defectCount === 13, `got ${before.defectCount}`);

  console.log('== correctSrt: real repair, counted honestly ==');
  const r = subtitles.correctSrt(PLANTED);
  check('correction succeeds', r.ok === true, JSON.stringify(r).slice(0, 200));
  check('one duplicate block dropped', r.droppedBlocks === 1 && r.cues === 5, `dropped=${r.droppedBlocks} cues=${r.cues}`);
  check('changedBlocks is 5 (4 modified + 1 dropped), not a positional-diff artefact',
    r.changedBlocks === 5, `got ${r.changedBlocks}`);
  check('long lines fixed (fixedByKind خط طولانی is 4)',
    r.fixedByKind['خط طولانی'] === 4, JSON.stringify(r.fixedByKind));
  check('duplicate fixed', r.fixedByKind['تکراری'] === 1, JSON.stringify(r.fixedByKind));
  check('numbering fixed', r.fixedByKind['شماره‌گذاری'] === 1, JSON.stringify(r.fixedByKind));
  check('overlap fixed', r.fixedByKind['همپوشانی'] === 2, JSON.stringify(r.fixedByKind));
  check('untranslated NOT faked as fixed (0)', r.fixedByKind['ترجمه‌نشده'] === 0, JSON.stringify(r.fixedByKind));
  check('remaining defects are only the honest ones (3: 2 speed + 1 untranslated)',
    r.after.defectCount === 3
    && r.after.defects.filter((d) => d.kind === 'سرعت').length === 2
    && r.after.defects.filter((d) => d.kind === 'ترجمه‌نشده').length === 1,
    JSON.stringify(r.after.defects));
  const outCues = subtitles.parseSrt(r.out);
  check('output re-parses to 5 cues', outCues.ok === true && outCues.cues.length === 5);
  check('every output line is <= 42 chars',
    outCues.cues.every((c) => c.text.split('\n').every((l) => l.length <= 42)),
    JSON.stringify(outCues.cues.map((c) => c.text)));
  check('output numbering is sequential 1..5',
    outCues.cues.every((c, i) => c.index === i + 1));
  check('no consecutive duplicate text remains',
    outCues.cues.every((c, i) => i === 0 || c.text !== outCues.cues[i - 1].text));
  check('no cue overlaps the previous one',
    outCues.cues.every((c, i) => i === 0 || c.start >= outCues.cues[i - 1].end));

  console.log('== correctSrt: zero-change guard inputs ==');
  const clean = subtitles.correctSrt(CLEAN);
  check('clean file: 0 defects before and after', clean.before.defectCount === 0 && clean.after.defectCount === 0);
  check('clean file: changedBlocks is 0 (the guard must NOT send it as fixed)',
    clean.changedBlocks === 0, `got ${clean.changedBlocks}`);
  check('disk-diff input: planted file differs from its correction',
    work.countChangedBlocks(PLANTED, r.out).changedBlocks > 0);
  check('disk-diff input: clean file does NOT differ from its "correction"',
    work.countChangedBlocks(CLEAN, clean.out).changedBlocks === 0);

  console.log('== correctSrt: numbering-only file (v6.1 review catch) ==');
  // The reviewer found: a file whose ONLY defect was wrong numbering
  // reported changedBlocks 0 (renumbering was not counted) and hit the
  // no-send guard even though the output differed from the input.
  const numberedOnly = [
    '5', '00:00:01,000 --> 00:00:03,000', 'سلام', '',
    '9', '00:00:04,000 --> 00:00:06,000', 'دنیا', '',
  ].join('\n');
  const nb = subtitles.correctSrt(numberedOnly);
  check('numbering-only file: 2 defects before, 0 after',
    nb.before.defectCount === 2 && nb.after.defectCount === 0,
    `before=${nb.before.defectCount} after=${nb.after.defectCount}`);
  check('numbering-only file: changedBlocks is 2 (renumbering counts)',
    nb.changedBlocks === 2, `got ${nb.changedBlocks}`);
  check('numbering-only file: disk diff agrees (guard takes the send branch)',
    work.countChangedBlocks(numberedOnly, nb.out).changedBlocks > 0);
  check('numbering + untranslated: numbering fixed, untranslated honestly remains',
    (() => {
      const mixed = '5\n00:00:01,000 --> 00:00:03,000\nHello world this is English\n\n9\n00:00:04,000 --> 00:00:06,000\nدنیا\n';
      const m = subtitles.correctSrt(mixed);
      return m.before.defectCount === 3 && m.after.defectCount === 1
        && m.after.defects[0].kind === 'ترجمه‌نشده' && m.changedBlocks === 2;
    })());

  console.log('== correctSrt: single long word hard-splits ==');
  const oneWord = '1\n00:00:01,000 --> 00:00:05,000\n' + 'x'.repeat(50) + '\n';
  const w = subtitles.correctSrt(oneWord);
  check('50-char single word is split, every line <= 42',
    w.ok === true && subtitles.parseSrt(w.out).cues[0].text.split('\n').every((l) => l.length <= 42),
    JSON.stringify(subtitles.parseSrt(w.out).cues[0].text));
  check('long word counts as changed', w.changedBlocks === 1, `got ${w.changedBlocks}`);

  console.log('== server.js wires the v6 guard (content checks) ==');
  const serverSrc = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  check('fixSrtFile uses subtitles.correctSrt',
    /subtitles\.correctSrt\(text\)/.test(serverSrc));
  check('fixSrtFile re-reads the written file from disk before deciding',
    /fs\.readFileSync\(outPath, 'utf8'\)/.test(serverSrc));
  check('fixSrtFile has the zero-change guard message (هیچ چیزی عوض نشد)',
    /هیچ چیزی عوض نشد/.test(serverSrc));
  check('old fake caption path is gone (no unconditional "اصلاح شد" send)',
    !/زیرنویس اصلاح شد: \$\{before\.blocks\.length\}/.test(serverSrc));
  check('dead local fixSrt is removed', !/function fixSrt\(text\)/.test(serverSrc));

  console.log(`\n${passed} passed, ${failed} failed${failed ? ' — ' + failures.join('; ') : ''}`);
  process.exit(failed ? 1 : 0);
}

main();
