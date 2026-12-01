// test/v6.3-subsource.js — v6.3 SubSource subtitle search + download tests (standalone, OFFLINE).
// Run: node test/v6.3-subsource.js (exit 0 = all pass).
// Covers the SUBTITLE-TOOLS work (user order 2026-12-02 00:04) and the
// standing honesty rule (user order 2026-12-02 00:08): a "done" claim
// needs a real execution AND a verification — never a report of a
// subtitle that was never fetched, never a delivered file that was
// never verified on disk.
// Everything runs against a stubbed fetch: no network, no real key.
// The key used here is a dummy in-process value ('test-key-dummy-123'),
// set on process.env only for the test run and restored afterwards —
// it is never written to a file and never leaves this process.
// The ZIP fixtures are built byte-by-byte in this file (stored entries,
// real CRC32), so the download path is exercised for real: ZIP parse,
// episode pick from a season pack, SRT parse + audit + disk-size check.
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const subsource = require('../subsource');
const subtitles = require('../subtitles');
const skills = require('../skills');

const TMP = path.join(os.tmpdir(), `mini-hermes-subsource-${Date.now()}`);
fs.mkdirSync(TMP, { recursive: true });

const DUMMY_KEY = 'test-key-dummy-123';
const SAVED_KEY = process.env.SUBSOURCE_API_KEY;

let pass = 0;
let fail = 0;
function check(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') return r.then(() => { pass++; console.log(`  ok - ${name}`); }).catch((err) => { fail++; console.log(`FAIL - ${name}: ${err.message}`); });
    pass++;
    console.log(`  ok - ${name}`);
  } catch (err) {
    fail++;
    console.log(`FAIL - ${name}: ${err.message}`);
  }
  return Promise.resolve();
}

// --- CRC32 + minimal stored-ZIP builder ------------------------------------
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function buildZip(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 flag
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, data);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += local.length + name.length + data.length;
  }
  const cdStart = offset;
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(cdStart, 16);
  return Buffer.concat([...chunks, cdBuf, eocd]);
}

// --- SRT fixtures ------------------------------------------------------------
const SRT_3 = '1\n00:00:01,000 --> 00:00:04,000\nسلام دنیا\n\n2\n00:00:05,000 --> 00:00:08,000\nاین یک تست است\n\n3\n00:00:09,000 --> 00:00:12,000\nخداحافظ\n';
const SRT_E01 = '1\n00:00:01,000 --> 00:00:04,000\nقسمت اول\n';
const SRT_E02 = '1\n00:00:01,000 --> 00:00:04,000\nقسمت دوم\n';
const SRT_BAD = 'this is not a subtitle file at all\njust some text\n';

// --- Stub fetch ---------------------------------------------------------------
function stubResponse({ status = 200, json = null, buf = null, headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n) => (headers[String(n).toLowerCase()] ?? null) },
    json: async () => { if (json === null) throw new Error('no json body'); return json; },
    arrayBuffer: async () => (buf ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) : Buffer.alloc(0)),
    text: async () => (buf ? buf.toString('utf8') : JSON.stringify(json)),
  };
}
function makeStub(handler) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {} });
    return handler(String(url), opts, calls);
  };
  fn.calls = calls;
  return fn;
}
function stubAi(messages) {
  const text = String((messages[0] && messages[0].content) || '');
  const lines = text.split('\n').filter((l) => /^\d+\|\|\|/.test(l));
  const out = lines.map((l) => { const m = l.match(/^(\d+)\|\|\|(.*)$/); return `${m[1]}|||ترجمه‌ی ${m[2].trim()}`; }).join('\n');
  return Promise.resolve({ ok: true, text: out, model: 'stub-ai' });
}
const CTX = { fetchImpl: null, ai: stubAi, userId: 999007, chatId: -100, outDir: TMP };

(async () => {
  // --- A. Missing key: plain refusal, no network at all ---------------------
  delete process.env.SUBSOURCE_API_KEY;
  const noKeyCalls = makeStub(() => stubResponse({ json: { found: [] } }));
  const noKeyCtx = { ...CTX, fetchImpl: noKeyCalls };
  await check('missing key: runSkill refuses plainly naming SUBSOURCE_API_KEY, fetch never called', async () => {
    const r = await skills.runSkill('subtitle-search', { query: 'Interstellar' }, noKeyCtx);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.missingKey, true);
    assert.ok(/SUBSOURCE_API_KEY/.test(r.error), r.error);
    assert.strictEqual(noKeyCalls.calls.length, 0, 'no HTTP call without a key');
    assert.ok(!JSON.stringify(r).includes(DUMMY_KEY), 'no key in the result');
  });
  await check('missing key: keyStatus reports configured=false with the fix', () => {
    const s = subsource.keyStatus();
    assert.strictEqual(s.configured, false);
    assert.ok(/SUBSOURCE_API_KEY/.test(s.hint));
  });

  process.env.SUBSOURCE_API_KEY = DUMMY_KEY;

  await check('key present: keyStatus reports configured=true, key value never returned', () => {
    const s = subsource.keyStatus();
    assert.strictEqual(s.configured, true);
    assert.ok(!JSON.stringify(s).includes(DUMMY_KEY), 'key value must never appear in output');
  });

  // --- B. Auth / rate-limit failures ----------------------------------------
  await check('401: invalid key is refused plainly (no fake results)', async () => {
    const f = makeStub(() => stubResponse({ status: 401, json: { message: 'Invalid API key' } }));
    const r = await subsource.searchMovies('Interstellar', { fetchImpl: f });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.status, 401);
    assert.ok(!JSON.stringify(r).includes(DUMMY_KEY));
  });
  await check('429: rate limit names the wait in seconds, no retry loop', async () => {
    const f = makeStub(() => stubResponse({ status: 429, json: {}, headers: { 'retry-after': '120' } }));
    const r = await subsource.searchMovies('Interstellar', { fetchImpl: f });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.rateLimited, true);
    assert.strictEqual(r.retryAfterSec, 120);
    assert.ok(/۱۲۰/.test(r.error) || /120/.test(r.error), r.error);
  });

  // --- C. Search: tolerant parsing + ranking --------------------------------
  await check('searchMovies: parses {found:[...]} with id/title/year aliases', async () => {
    const f = makeStub(() => stubResponse({ json: { found: [{ title: 'Interstellar', year: 2014, id: 123 }, { name: 'Interstellar', releaseYear: '2014', movieId: 124 }] } }));
    const r = await subsource.searchMovies('Interstellar', { fetchImpl: f });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.results.length, 2);
    assert.strictEqual(r.results[0].id, 123);
    assert.strictEqual(r.results[0].year, 2014);
    assert.strictEqual(r.results[1].id, 124);
    assert.strictEqual(f.calls[0].headers['X-API-Key'], DUMMY_KEY, 'key travels as a header');
    assert.ok(!f.calls[0].url.includes(DUMMY_KEY), 'key never in the URL');
  });
  await check('searchMovies: empty result is an honest not-found, not an empty ok', async () => {
    const f = makeStub(() => stubResponse({ json: { found: [] } }));
    const r = await subsource.searchMovies('NoSuchFilmXYZ', { fetchImpl: f });
    assert.strictEqual(r.ok, false);
    assert.ok(/NoSuchFilmXYZ/.test(r.error));
  });
  await check('listSubtitles: most-downloaded first', async () => {
    const f = makeStub(() => stubResponse({ json: { subs: [
      { subId: 1, lang: 'persian', releaseName: 'Interstellar.2014.720p', downloads: 50 },
      { subId: 2, lang: 'persian', releaseName: 'Interstellar.2014.1080p', downloads: 200 },
    ] } }));
    const r = await subsource.listSubtitles(123, { language: 'persian', fetchImpl: f });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.results[0].id, 2, 'highest downloads first');
    assert.strictEqual(r.results[1].id, 1);
  });
  await check('listSubtitles: empty language-filtered list retries unfiltered, filters client-side', async () => {
    const f = makeStub((url) => (url.includes('language=persian')
      ? stubResponse({ json: { subs: [] } })
      : stubResponse({ json: { subtitles: [{ id: 9, language: 'Persian', releaseName: 'Interstellar.2014.FA', downloads: 3 }] } })));
    const r = await subsource.listSubtitles(123, { language: 'persian', fetchImpl: f });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.results[0].id, 9);
    assert.strictEqual(f.calls.length, 2, 'exactly one unfiltered retry');
  });
  await check('listSubtitles: no Persian at all names the other languages, never invents one', async () => {
    const f = makeStub((url) => (url.includes('language=')
      ? stubResponse({ json: { subs: [] } })
      : stubResponse({ json: { subs: [{ id: 7, language: 'english', releaseName: 'x', downloads: 1 }] } })));
    const r = await subsource.listSubtitles(123, { language: 'persian', fetchImpl: f });
    assert.strictEqual(r.ok, false);
    assert.ok(r.otherLanguages.includes('english'), JSON.stringify(r));
    assert.ok(/english/.test(r.error), r.error);
  });
  await check('searchSubtitles: same-year movie wins over the wrong-year namesake', async () => {
    const f = makeStub((url) => {
      if (url.includes('/movies/search')) {
        return stubResponse({ json: { found: [
          { id: 1, title: 'The Report', year: 2013 },
          { id: 2, title: 'The Report', year: 1977 },
        ] } });
      }
      return stubResponse({ json: { subs: [{ subId: 5, lang: 'persian', releaseName: 'The.Report.1977', downloads: 10 }] } });
    });
    const r = await subsource.searchSubtitles({ title: 'The Report', year: 1977, language: 'persian', fetchImpl: f });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.movie.id, 2);
    assert.strictEqual(r.movie.year, 1977);
    assert.strictEqual(r.results[0].id, 5);
  });

  // --- D. Download: ZIP -> SRT -> verified on disk ---------------------------
  const zipOne = buildZip([{ name: 'Interstellar.2014.fa.srt', data: SRT_3 }]);
  await check('downloadSubtitle: ZIP extracts the SRT, writes it, verifies bytes + cues on disk', async () => {
    const f = makeStub(() => stubResponse({ buf: zipOne }));
    const out = path.join(TMP, 'dl-one.srt');
    const r = await subsource.downloadSubtitle(5, { outFile: out, fetchImpl: f });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.cues, 3);
    assert.strictEqual(r.out, out);
    const st = fs.statSync(out);
    assert.strictEqual(st.size, r.verified.bytes, 'verified bytes must equal the file on disk');
    assert.strictEqual(fs.readFileSync(out, 'utf8'), SRT_3);
    assert.strictEqual(r.auditIssues, 0);
    assert.ok(!JSON.stringify(r).includes(DUMMY_KEY));
  });
  const zipPack = buildZip([
    { name: 'Show.S01E01.fa.srt', data: SRT_E01 },
    { name: 'Show.S01E02.fa.srt', data: SRT_E02 },
  ]);
  await check('downloadSubtitle: season pack picks the requested episode (S01E02)', async () => {
    const f = makeStub(() => stubResponse({ buf: zipPack }));
    const out = path.join(TMP, 'dl-e02.srt');
    const r = await subsource.downloadSubtitle(9, { outFile: out, season: 1, episode: 2, fetchImpl: f });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.pickedBy, 'episode');
    assert.strictEqual(fs.readFileSync(out, 'utf8'), SRT_E02);
  });
  await check('downloadSubtitle: missing episode in the pack is refused, no file written', async () => {
    const f = makeStub(() => stubResponse({ buf: zipPack }));
    const out = path.join(TMP, 'dl-e05.srt');
    const r = await subsource.downloadSubtitle(9, { outFile: out, season: 1, episode: 5, fetchImpl: f });
    assert.strictEqual(r.ok, false);
    assert.ok(/S01E05/.test(r.error), r.error);
    assert.strictEqual(fs.existsSync(out), false, 'a refused download must not leave a file');
  });
  await check('downloadSubtitle: raw SRT (not a ZIP) downloads directly', async () => {
    const f = makeStub(() => stubResponse({ buf: Buffer.from(SRT_3, 'utf8') }));
    const out = path.join(TMP, 'dl-raw.srt');
    const r = await subsource.downloadSubtitle(11, { outFile: out, fetchImpl: f });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.cues, 3);
    assert.strictEqual(fs.readFileSync(out, 'utf8'), SRT_3);
  });
  await check('downloadSubtitle: a ZIP whose SRT does not parse is refused, no file written', async () => {
    const f = makeStub(() => stubResponse({ buf: buildZip([{ name: 'bad.srt', data: SRT_BAD }]) }));
    const out = path.join(TMP, 'dl-bad.srt');
    const r = await subsource.downloadSubtitle(12, { outFile: out, fetchImpl: f });
    assert.strictEqual(r.ok, false);
    assert.ok(/معتبر نیست/.test(r.error), r.error);
    assert.strictEqual(fs.existsSync(out), false);
  });

  // --- E. runSkill end to end (search -> pick -> verified file) --------------
  await check('runSkill subtitle-search: search returns real candidates; pick=0 downloads + verifies', async () => {
    const f = makeStub((url) => {
      if (url.includes('/movies/search')) return stubResponse({ json: { found: [{ id: 123, title: 'Interstellar', year: 2014 }] } });
      if (url.includes('/download')) return stubResponse({ buf: zipOne });
      return stubResponse({ json: { subs: [{ subId: 5, lang: 'persian', releaseName: 'Interstellar.2014.FA', downloads: 10 }] } });
    });
    const ctx = { ...CTX, fetchImpl: f };
    const found = await skills.runSkill('subtitle-search', { query: 'Interstellar', year: 2014 }, ctx);
    assert.strictEqual(found.ok, true);
    assert.strictEqual(found.results[0].id, 5);
    const picked = await skills.runSkill('subtitle-search', { query: 'Interstellar', year: 2014, pick: 0 }, ctx);
    assert.strictEqual(picked.ok, true);
    assert.strictEqual(picked.cues, 3);
    assert.ok(fs.existsSync(picked.out), 'picked file must exist on disk');
    assert.strictEqual(fs.statSync(picked.out).size, picked.verified.bytes);
    assert.ok(!JSON.stringify(picked).includes(DUMMY_KEY));
  });
  await check('runSkill subtitle-search: status action reports the key state without the value', async () => {
    const r = await skills.runSkill('subtitle-search', { action: 'status' }, { ...CTX, fetchImpl: makeStub(() => stubResponse({ json: {} })) });
    assert.strictEqual(r.configured, true);
    assert.ok(!JSON.stringify(r).includes(DUMMY_KEY));
  });

  // --- F. Language mapping ------------------------------------------------------
  await check('normalizeLanguage: fa/فارسی -> persian, en -> english, unknown passes through', () => {
    assert.strictEqual(subsource.normalizeLanguage('fa'), 'persian');
    assert.strictEqual(subsource.normalizeLanguage('فارسی'), 'persian');
    assert.strictEqual(subsource.normalizeLanguage('Farsi'), 'persian');
    assert.strictEqual(subsource.normalizeLanguage('en'), 'english');
    assert.strictEqual(subsource.normalizeLanguage('xx'), 'xx');
  });

  // --- G. Coverage + existing subtitle flows still wired -----------------------
  await check('coverage: map in sync, all wired, subtitle-search wired to subsource.js', () => {
    const v = skills.verifyCoverageAgainstDisk();
    assert.strictEqual(v.inSync, true, JSON.stringify(v));
    const l = skills.listSkills();
    assert.strictEqual(l.wired, l.total, `wired=${l.wired} total=${l.total}`);
    assert.strictEqual(l.missing, 0);
    const e = l.skills.find((s) => s.name === 'subtitle-search');
    assert.ok(e && e.status === 'wired' && e.module === 'subsource.js');
  });
  await check('existing flow: subtitle-quality-audit still wired (real audit, no network)', async () => {
    const r = await skills.runSkill('subtitle-quality-audit', { text: SRT_3 }, CTX);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.cues, 3);
    assert.ok(Array.isArray(r.issues));
  });
  await check('existing flow: subtitle-creation still wired (transcript -> valid SRT)', async () => {
    const r = await skills.runSkill('subtitle-creation', { text: 'سلام دنیا. این یک تست است.' }, CTX);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(subtitles.parseSrt(r.out).ok, true);
  });
  await check('existing flow: subtitle-formats-styling still wired (SRT -> VTT)', async () => {
    const r = await skills.runSkill('subtitle-formats-styling', { text: SRT_3, to: 'vtt' }, CTX);
    assert.strictEqual(r.ok, true);
    assert.ok(String(r.out).startsWith('WEBVTT'));
  });
  await check('existing flow: persian-subtitle-translation still wired (stub AI, timestamps kept)', async () => {
    const r = await skills.runSkill('persian-subtitle-translation', { text: SRT_3 }, CTX);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.cues, 3);
    const p = subtitles.parseSrt(r.out);
    assert.strictEqual(p.ok, true);
    assert.strictEqual(p.cues[0].start, 1000, 'timestamps must be copied verbatim from the original');
  });
  await check('existing flow: subtitle-sync-timing refuses honestly without a media file', async () => {
    const r = await skills.runSkill('subtitle-sync-timing', { text: SRT_3 }, CTX);
    assert.strictEqual(r.ok, false);
    assert.ok(/فایل/.test(r.error), r.error);
  });
  await check('existing flow: extract-embedded-subtitles refuses honestly without a file', async () => {
    const r = await skills.runSkill('extract-embedded-subtitles', { file: path.join(TMP, 'no-such-file.mkv') }, CTX);
    assert.strictEqual(r.ok, false);
  });

  // --- H. Static honesty guard: no success claim without verification --------
  await check('guard: subsource.js never claims a download succeeded without parse+disk verification', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'subsource.js'), 'utf8');
    assert.ok(src.includes('parseSrt(srtText)'), 'download must parse the SRT');
    assert.ok(src.includes('statSync(outFile)'), 'download must verify the file on disk');
    assert.ok(src.includes('MISSING_KEY_ERROR') || src.includes('کلید SubSource تنظیم نشده'), 'missing key must be named');
    assert.ok(!src.includes('process.env.SUBSOURCE_API_KEY ='), 'key is read, never written');
  });
  await check('guard: no key value anywhere in the new files', () => {
    for (const f of ['subsource.js', 'skills/subtitle-search.md', 'skills.js']) {
      const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
      assert.ok(!src.includes(DUMMY_KEY), `${f} must not contain the test key`);
    }
  });

  if (SAVED_KEY === undefined) delete process.env.SUBSOURCE_API_KEY;
  else process.env.SUBSOURCE_API_KEY = SAVED_KEY;

  console.log(`\nv6.3-subsource: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
