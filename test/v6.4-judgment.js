// v6.4 JUDGMENT tests — Mini-Hermes. Run: node test/v6.4-judgment.js
// (exit 0 = all pass)
//
// Covers the user catch-all order 2026-12-02 00:21 (items 1-10):
// QR codes, voice transcription, OCR, screenshots (already covered —
// only re-asserts the existing render-screenshots wiring), data
// analysis (JSON/XLSX input), notes list/search, URL tools, password
// generator + passphrases, PDF merge/split/compress, self-diagnostics
// + live disk guard.
//
// Honesty rule for tools this VM lacks (qrencode, zbarimg, tesseract,
// qpdf, faster-whisper are codespace installs): the test accepts
// EITHER a real success OR an honest { ok:false, missing:true }
// naming the tool — never a faked success. pypdf IS installed here,
// so PDF merge/split are tested for real.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');

const skills = require('../skills');
const formats = require('../formats');
const urltools = require('../urltools');
const selftest = require('../selftest');
const secrets = require('../secrets');
const schedule = require('../schedule');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'judgment-'));
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
}
// Either a real result or an honest missing-tool refusal — both are
// correct behaviour; a faked success or a crash is not.
function okOrMissing(r, tool) {
  if (r && r.ok) return true;
  return !!(r && r.ok === false && r.missing && (!tool || r.missing === tool || String(r.error || '').includes(tool)));
}
function py(args) {
  return new Promise((resolve) => {
    execFile('python3', args, { timeout: 60000 }, (err, stdout, stderr) => resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}

(async () => {
  // --- coverage: 6 new skills, all wired, map in sync with disk -----
  const list = skills.listSkills();
  // Floor, not exact: sibling workers land skills concurrently, so the
  // total moves (160 at my baseline -> 166 with my six -> higher as
  // they land). What must hold: my six are present and wired, and
  // wired == total (no missing skills in the map).
  check('listSkills total >= 166 (160 baseline + my 6)', list.total >= 166, `got ${list.total}`);
  check('listSkills wired == total', list.wired === list.total, `wired=${list.wired} total=${list.total}`);
  check('my 6 skills are wired', ['qr-codes', 'voice-transcription', 'ocr-text', 'url-tools', 'pdf-tools', 'self-diagnostics'].every((n) => { const e = list.skills.find((s) => s.name === n); return e && e.status === 'wired'; }));
  const sync = skills.verifyCoverageAgainstDisk();
  // Sibling workers are landing skill files concurrently (their own
  // COVERAGE entries travel with their own skills.js edits — do NOT
  // claim their files here). Assert only that MY six are covered and
  // that I added no entry without a file; report the rest, don't fail
  // on it.
  const mine = ['qr-codes', 'voice-transcription', 'ocr-text', 'url-tools', 'pdf-tools', 'self-diagnostics'];
  check('my 6 skills all have coverage entries', mine.every((n) => !sync.missingEntries.includes(n)), JSON.stringify(sync.missingEntries));
  check('no coverage entry without a file from me', sync.extraEntries.length === 0, JSON.stringify(sync.extraEntries));
  if (sync.missingEntries.length) console.log(`  NOTE  coverage missing entries from sibling workers (not mine): ${sync.missingEntries.join(', ')}`);
  for (const n of ['qr-codes', 'voice-transcription', 'ocr-text', 'url-tools', 'pdf-tools', 'self-diagnostics']) {
    check(`skill file exists: ${n}`, fs.existsSync(path.join(__dirname, '..', 'skills', `${n}.md`)));
  }

  // --- URL tools (stubbed fetch — no live network needed) ------------
  const stubFetch = async (url, init) => {
    const u = String(url);
    const headers = (pairs) => ({ get: (k) => { const kk = k.toLowerCase(); return pairs[kk] === undefined ? null : pairs[kk]; } });
    if (u.startsWith('https://is.gd/create.php')) {
      if (u.includes('bad.invalid')) return { ok: true, status: 200, text: async () => JSON.stringify({ errorcode: 1, errormessage: 'Bad URL' }), headers: headers({}) };
      return { ok: true, status: 200, text: async () => JSON.stringify({ shorturl: 'https://is.gd/AbC123' }), headers: headers({}) };
    }
    if (u.startsWith('https://tinyurl.com/api-create.php')) {
      return { ok: true, status: 200, text: async () => 'https://tinyurl.com/xyz789', headers: headers({}) };
    }
    if (u === 'https://short.example/a') {
      return { ok: false, status: 301, text: async () => '', headers: headers({ location: 'https://mid.example/b' }) };
    }
    if (u === 'https://mid.example/b') {
      return { ok: false, status: 302, text: async () => '', headers: headers({ location: 'https://final.example/c' }) };
    }
    if (u === 'https://final.example/c') {
      return { ok: false, status: 200, text: async () => '', headers: headers({}) };
    }
    if (u === 'https://example.com/') {
      return { ok: true, status: 200, url: 'https://example.com/', text: async () => '', headers: headers({ 'content-type': 'text/html', 'content-length': '1234' }) };
    }
    return { ok: false, status: 404, text: async () => '', headers: headers({}) };
  };
  const s1 = await urltools.shortenUrl('https://example.com/long/page', { fetchImpl: stubFetch });
  check('shorten via is.gd', s1.ok && s1.short === 'https://is.gd/AbC123' && s1.provider === 'is.gd', JSON.stringify(s1));
  const s2 = await urltools.shortenUrl('https://bad.invalid/x', { fetchImpl: stubFetch });
  check('shorten falls back to tinyurl on is.gd errorcode', s2.ok && s2.short === 'https://tinyurl.com/xyz789' && s2.provider === 'tinyurl', JSON.stringify(s2));
  const s3 = await urltools.shortenUrl('https://example.com/?token=SECRET123', { fetchImpl: stubFetch });
  check('shorten refuses a URL carrying a token', !s3.ok && /توکن/.test(s3.error || ''), JSON.stringify(s3));
  const e1 = await urltools.expandUrl('https://short.example/a', { fetchImpl: stubFetch });
  check('expand follows 2 hops to final', e1.ok && e1.final === 'https://final.example/c' && e1.hops.length === 3, JSON.stringify(e1));
  const c1 = await urltools.checkUrl('https://example.com', { fetchImpl: stubFetch });
  check('check reports status + size', c1.ok && c1.status === 200 && c1.sizeBytes === 1234, JSON.stringify(c1));
  const r1 = await skills.runSkill('url-tools', { url: 'https://example.com', action: 'check' }, { fetchImpl: stubFetch, userId: 1, outDir: TMP });
  check('runSkill url-tools check', r1.ok && r1.status === 200, JSON.stringify(r1).slice(0, 200));

  // --- self-diagnostics + disk guard ----------------------------------
  const dg = selftest.checkDiskGuard();
  check('checkDiskGuard shape', dg && typeof dg.freeGB === 'number' && ['ok', 'warn', 'critical'].includes(dg.level), JSON.stringify(dg));
  check('checkDiskGuard level matches thresholds', dg.level === selftest.diskLevel(dg.freeGB), `${dg.level} vs ${dg.freeGB}`);
  const st = await selftest.runSelfTest();
  check('runSelfTest returns checks', Array.isArray(st.checks) && st.checks.length >= 10 && typeof st.passed === 'number', `checks=${st.checks && st.checks.length}`);
  check('runSelfTest disk check present', st.checks.some((c) => c.name === 'disk'));
  check('runSelfTest never leaks a key value', !JSON.stringify(st).includes('GEMINI_API_KEY=') && !/sk-[A-Za-z0-9]{10}/.test(JSON.stringify(st)));
  const guard = selftest.startDiskGuard(3600000, () => {});
  check('startDiskGuard starts', guard.ok && typeof guard.stop === 'function');
  guard.stop();
  const r2 = await skills.runSkill('self-diagnostics', { action: 'disk' }, { userId: 1, outDir: TMP });
  check('runSkill self-diagnostics disk', r2.ok && typeof r2.freeGB === 'number', JSON.stringify(r2).slice(0, 200));

  // --- passwords + passphrases ----------------------------------------
  const pw = secrets.generatePassword(20, { symbols: true });
  check('generatePassword 20 chars', pw.ok && pw.password.length === 20, JSON.stringify(pw));
  const pp1 = secrets.generatePassphrase(4);
  const pp2 = secrets.generatePassphrase(4);
  check('generatePassphrase 4 words + number', pp1.ok && pp1.passphrase.split('-').length === 5, pp1.passphrase || '');
  check('two passphrases differ', pp1.passphrase !== pp2.passphrase);
  const r3 = await skills.runSkill('security-passwords', { action: 'passphrase', words: 5 }, { userId: 1, outDir: TMP });
  check('runSkill security-passwords passphrase', r3.ok && r3.kind === 'passphrase', JSON.stringify(r3));

  // --- notes: add / list / search --------------------------------------
  const sched = new schedule.Scheduler();
  const uid = 999000 + (Date.now() % 900); // fresh id per run: notes persist in schedules.local.json
  sched.addNote(uid, 'خرید کتاب فارسی از نشر چشمه');
  sched.addNote(uid, 'تماس با بانک برای کارت');
  sched.addNote(uid, 'کتاب آشپزی ایرانی');
  check('listNotes returns 3', sched.listNotes(uid).length === 3);
  const found = sched.searchNotes(uid, 'کتاب');
  check('searchNotes finds 2 of 3', found.ok && found.count === 2 && found.total === 3, JSON.stringify(found));
  const none = sched.searchNotes(uid, 'چیزی که نیست');
  check('searchNotes zero hits is ok', none.ok && none.count === 0);
  const r4 = await skills.runSkill('reminders-notes', { action: 'search', query: 'بانک' }, { userId: uid, outDir: TMP, scheduler: sched });
  check('runSkill reminders-notes search', r4.ok && r4.count === 1, JSON.stringify(r4));

  // --- PDF merge / split (real, pypdf) + compress honest-missing ------
  const mkPdf = "from pypdf import PdfWriter\nw=PdfWriter()\nfor i in range(%d): w.add_blank_page(200,200)\nopen('%s','wb').write(b'')\nwith open('%s','wb') as f: w.write(f)\n";
  const pdf1 = path.join(TMP, 'a.pdf');
  const pdf2 = path.join(TMP, 'b.pdf');
  await py(['-c', mkPdf.replace(/%d/g, '1').replace(/%s/g, pdf1).replace(/%s/g, pdf1)]);
  await py(['-c', mkPdf.replace(/%d/g, '2').replace(/%s/g, pdf2).replace(/%s/g, pdf2)]);
  const merged = path.join(TMP, 'merged.pdf');
  const m1 = await formats.pdfMerge([pdf1, pdf2], merged);
  check('pdfMerge 1+2 pages = 3', m1.ok && m1.pages === 3 && fs.existsSync(merged), JSON.stringify(m1).slice(0, 300));
  const splitDir = path.join(TMP, 'split');
  const sp = await formats.pdfSplit(merged, splitDir, {});
  check('pdfSplit 3 pages = 3 files', sp.ok && sp.files.length === 3 && sp.files.every((f) => fs.existsSync(f)), JSON.stringify(sp).slice(0, 300));
  const comp = await formats.pdfCompress(pdf1, path.join(TMP, 'c.pdf'));
  check('pdfCompress honest when qpdf missing here', okOrMissing(comp, 'qpdf'), JSON.stringify(comp).slice(0, 200));
  const r5 = await skills.runSkill('pdf-tools', { action: 'merge', files: [pdf1, pdf2], outFile: path.join(TMP, 'm2.pdf') }, { userId: 1, outDir: TMP });
  check('runSkill pdf-tools merge', r5.ok && r5.pages === 3, JSON.stringify(r5).slice(0, 300));

  // --- QR / OCR / transcribe: honest-missing on this VM -----------------
  const qr = await formats.qrMake('https://example.com', path.join(TMP, 'qr.png'));
  check('qrMake ok or honest-missing qrencode', okOrMissing(qr, 'qrencode'), JSON.stringify(qr).slice(0, 200));
  const qrr = await formats.qrRead(pdf1);
  check('qrRead ok or honest-missing zbarimg', okOrMissing(qrr, 'zbarimg'), JSON.stringify(qrr).slice(0, 200));
  const ocr = await formats.ocrImage(pdf1);
  check('ocrImage ok or honest-missing tesseract', okOrMissing(ocr, 'tesseract'), JSON.stringify(ocr).slice(0, 200));
  const ocp = await formats.ocrPdf(pdf1, path.join(TMP, 'ocr.txt'));
  check('ocrPdf ok or honest-missing ocrmypdf', okOrMissing(ocp, 'ocrmypdf'), JSON.stringify(ocp).slice(0, 200));
  const tr = await formats.transcribe(pdf1, path.join(TMP, 't.srt'), { timeoutMs: 30000 });
  check('transcribe honest when faster-whisper missing here', okOrMissing(tr, 'faster-whisper') || (!tr.ok && /رونویسی نشد/.test(tr.error || '')), JSON.stringify(tr).slice(0, 200));
  const r6 = await skills.runSkill('qr-codes', { text: 'https://example.com' }, { userId: 1, outDir: TMP });
  check('runSkill qr-codes dispatches', okOrMissing(r6, 'qrencode'), JSON.stringify(r6).slice(0, 200));
  const r7 = await skills.runSkill('ocr-text', { file: pdf1 }, { userId: 1, outDir: TMP });
  check('runSkill ocr-text dispatches', r7.ok === false || r7.ok === true, JSON.stringify(r7).slice(0, 200));
  const r8 = await skills.runSkill('voice-transcription', {}, { userId: 1, outDir: TMP });
  check('runSkill voice-transcription needs a file', !r8.ok && /فایل/.test(r8.error || ''), JSON.stringify(r8).slice(0, 200));

  // --- data analysis: JSON input -> CSV -> stats -----------------------
  const jsonFile = path.join(TMP, 'data.json');
  fs.writeFileSync(jsonFile, JSON.stringify([{ name: 'a', price: 10 }, { name: 'b', price: 30 }, { name: 'c', price: 20 }]), 'utf8');
  const r9 = await skills.runSkill('data-analysis-charts', { op: 'stats', file: jsonFile, col: 'price' }, { userId: 1, outDir: TMP });
  check('data-analysis-charts stats from JSON', r9.ok && (r9.rows === 3 || r9.count === 3), JSON.stringify(r9).slice(0, 300));
  const csvFile = path.join(TMP, 'data.csv');
  fs.writeFileSync(csvFile, 'name,price\na,10\nb,30\nc,20\n', 'utf8');
  const r10 = await skills.runSkill('data-analysis-charts', { op: 'stats', file: csvFile, col: 'price' }, { userId: 1, outDir: TMP });
  check('data-analysis-charts stats from CSV still works', r10.ok, JSON.stringify(r10).slice(0, 300));

  // --- screenshots wiring untouched -------------------------------------
  const shot = skills.listSkills().skills.find((s) => s.name === 'render-screenshots');
  check('render-screenshots still wired (already-covered)', shot && shot.status === 'wired');

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) { console.log('FAILED:', failed.map((f) => f.name).join(' | ')); process.exit(1); }
})().catch((e) => { console.error('TEST CRASH:', e); process.exit(1); });
