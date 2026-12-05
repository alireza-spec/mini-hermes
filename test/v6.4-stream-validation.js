// test/v6.4-stream-validation.js — Mini-Hermes v6.4 stream-validation tests
// (standalone, OFFLINE except a tiny local http server; no Telegram).
// Run: node test/v6.4-stream-validation.js  (exit 0 = all pass).
//
// Covers the 2026-12-05 22:09 phone-test failure: the user sent a
// file link + rtmps key together. The link was a WATCH-PAGE URL
// (https://filetolinkkk-...herokuapp.com/watch/75846/%40animationmia.mkv?hash=...)
// — not a direct file URL. The bot downloaded whatever the URL
// returned, saved it as .../_40animationmia.mkv, and ffmpeg failed
// with "EBML header parsing failed / Error opening input: Invalid
// data found when processing input". The downloaded bytes were an
// HTML page, not an mkv — a truncated or partial mkv would still
// have a valid EBML header, so this is wrong content, not a bad
// download. The user saw raw ffmpeg stderr ("پخش زنده شروع نشد! ..."
// + the stderr dump) instead of the real cause. Routing worked
// (the link+key reached the stream handler — the 0e364bae routing
// fix is proven live by this attempt); only content validation was
// missing. The fix, all in stream.js (+ two small branches in
// server.js startRtmpFlow):
//   1. downloadDirectFile reads the final Content-Type (-D) and
//      refuses a text/* body that is page-like, and refuses an HTML
//      body even when the server claimed a media type. Refused
//      downloads are deleted and carry refused:true (no yt-dlp
//      retry) + notDirect:true for the watch-page message.
//   2. startRtmpPush validates the file (validateDownloadedMedia:
//      magic bytes + ffprobe) BEFORE ffmpeg spawns. A refused file
//      is deleted, the failure is logged (validation event: bytes,
//      content-type, ffprobe result, honest error), and the result
//      carries the honest Persian message — never ffmpeg stderr.
'use strict';

delete process.env.STREAM_MOCK; // non-mock: validation must run for real

const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const stream = require('../stream.js');

let passed = 0;
let failed = 0;
const failures = [];
const createdLogFiles = [];

async function check(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') await r;
    passed++;
    console.log(`  ok - ${name}`);
  } catch (e) {
    failed++;
    failures.push(`${name}: ${e.message}`);
    console.log(`  FAIL - ${name}: ${e.message}`);
  }
}

function run(cmd, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs || 60000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${cmd} failed: ${(stderr || err.message).slice(0, 300)}`));
      else resolve({ stdout, stderr });
    });
  });
}

const FAKE_KEY = 'SECRETKEY1234567890abcdef';
const RTMP = `rtmps://dc4-1.rtmp.t.me/s/${FAKE_KEY}`;
const DEAD_RTMP = `rtmp://127.0.0.1:1/live/${FAKE_KEY}`;

// The exact 2026-12-05 watch-page URL shape (file name matches the
// screenshot: the download was saved as _40animationmia.mkv).
const WATCH_URL_PATH = '/watch/75846/%40animationmia.mkv?hash=AgADBy';
const HTML_PAGE = '<!DOCTYPE html>\n<html><head><title>Watch file</title></head><body>preview page</body></html>\n';

function readLogEvents(id) {
  const p = stream.rtmpLogPath(id);
  createdLogFiles.push(p);
  const text = fs.readFileSync(p, 'utf8');
  return { path: p, text, events: text.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
}

(async () => {
  console.log('v6.4 stream validation — watch page must never reach ffmpeg');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v64-stream-validation-'));

  // Fixture: a 2 s real mkv (h264 + aac), built with ffmpeg.
  const mkvFile = path.join(tmpDir, 'clip.mkv');
  await run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=854x480:rate=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', mkvFile]);
  assert.ok(fs.existsSync(mkvFile) && fs.statSync(mkvFile).size > 0, 'fixture mkv was not created');
  const mkvBytes = fs.readFileSync(mkvFile);

  // --- (1) inspectDownloadHead: the byte-level facts -----------------
  await check('head: EBML magic (mkv) is media, never html/text', () => {
    const f = path.join(tmpDir, 'ebml.bin');
    fs.writeFileSync(f, Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(100, 0x42)]));
    const h = stream.inspectDownloadHead(f);
    assert.strictEqual(h.ok, true);
    assert.strictEqual(h.mediaMagic, true);
    assert.strictEqual(h.htmlLike, false);
    assert.strictEqual(h.textLike, false);
  });

  await check('head: mp4 ftyp at offset 4 is media', () => {
    const f = path.join(tmpDir, 'ftyp.bin');
    const b = Buffer.alloc(32, 0);
    b.writeUInt32BE(24, 0);
    b.write('ftyp', 4, 'latin1');
    fs.writeFileSync(f, b);
    const h = stream.inspectDownloadHead(f);
    assert.strictEqual(h.mediaMagic, true);
    assert.strictEqual(h.htmlLike, false);
  });

  await check('head: HTML page starts with <, is text, is not media', () => {
    const f = path.join(tmpDir, 'page.bin');
    fs.writeFileSync(f, HTML_PAGE);
    const h = stream.inspectDownloadHead(f);
    assert.strictEqual(h.htmlLike, true);
    assert.strictEqual(h.textLike, true);
    assert.strictEqual(h.mediaMagic, false);
  });

  await check('head: plain-text error page is text, not html, not media', () => {
    const f = path.join(tmpDir, 'err.bin');
    fs.writeFileSync(f, '404 Not Found\nFile not found on this server.\n');
    const h = stream.inspectDownloadHead(f);
    assert.strictEqual(h.htmlLike, false);
    assert.strictEqual(h.textLike, true);
    assert.strictEqual(h.mediaMagic, false);
  });

  // --- (2) validateDownloadedMedia: the gate -------------------------
  await check('validate: HTML file -> invalid, notDirect, probe never called', async () => {
    const f = path.join(tmpDir, 'watch.mkv');
    fs.writeFileSync(f, HTML_PAGE);
    let probeCalled = false;
    const v = await stream.validateDownloadedMedia(f, {
      probe: async () => { probeCalled = true; return { ok: true, hasVideo: true, hasAudio: true }; },
    });
    assert.strictEqual(v.valid, false, JSON.stringify(v));
    assert.strictEqual(v.reason, 'not-media');
    assert.strictEqual(v.detail, 'html');
    assert.strictEqual(v.notDirect, true);
    assert.strictEqual(probeCalled, false, 'HTML is definitive — ffprobe must not run');
  });

  await check('validate: real mkv + real ffprobe -> valid h264/aac', async () => {
    const v = await stream.validateDownloadedMedia(mkvFile);
    assert.strictEqual(v.valid, true, JSON.stringify(v));
    assert.ok(String(v.format || '').includes('h264'), JSON.stringify(v));
    assert.ok(String(v.format || '').includes('aac'), JSON.stringify(v));
  });

  await check('validate: plain-text file + failing probe -> invalid, not the watch-page message', async () => {
    const f = path.join(tmpDir, 'err.mkv');
    fs.writeFileSync(f, '404 Not Found\nFile not found on this server.\n');
    const v = await stream.validateDownloadedMedia(f, {
      probe: async () => ({ ok: false, reason: 'invalid', error: 'ffprobe نشد: Invalid data found when processing input' }),
    });
    assert.strictEqual(v.valid, false, JSON.stringify(v));
    assert.strictEqual(v.notDirect, false, 'a text error page is not a watch page — it gets the unreadable message');
    assert.strictEqual(v.reason, 'not-media');
  });

  await check('validate: truncated mkv (EBML magic, corrupt body) + real ffprobe -> invalid unreadable', async () => {
    const f = path.join(tmpDir, 'trunc.mkv');
    fs.writeFileSync(f, Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200, 0)]));
    const v = await stream.validateDownloadedMedia(f);
    assert.strictEqual(v.valid, false, JSON.stringify(v));
    assert.strictEqual(v.reason, 'unreadable');
    assert.strictEqual(v.notDirect, false, 'a corrupt mkv is a bad file, not a watch page');
  });

  await check('validate: ffprobe missing + media magic -> valid (probeSkipped, old behavior)', async () => {
    const v = await stream.validateDownloadedMedia(mkvFile, {
      probe: async () => ({ ok: false, reason: 'ffprobe-missing', error: 'spawn ffprobe ENOENT' }),
    });
    assert.strictEqual(v.valid, true, JSON.stringify(v));
    assert.strictEqual(v.probeSkipped, true);
  });

  await check('validate: ffprobe missing + text file -> invalid', async () => {
    const f = path.join(tmpDir, 'err2.mkv');
    fs.writeFileSync(f, 'Access denied.\n');
    const v = await stream.validateDownloadedMedia(f, {
      probe: async () => ({ ok: false, reason: 'ffprobe-missing', error: 'spawn ffprobe ENOENT' }),
    });
    assert.strictEqual(v.valid, false, JSON.stringify(v));
  });

  await check('validate: ffprobe ok but no streams -> invalid no-streams', async () => {
    const f = path.join(tmpDir, 'nostream.mkv');
    fs.writeFileSync(f, Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(100, 0x42)]));
    const v = await stream.validateDownloadedMedia(f, {
      probe: async () => ({ ok: true, hasVideo: false, hasAudio: false, streams: [] }),
    });
    assert.strictEqual(v.valid, false, JSON.stringify(v));
    assert.strictEqual(v.reason, 'no-streams');
    assert.strictEqual(v.notDirect, false);
  });

  await check('validate: empty file -> invalid empty', async () => {
    const f = path.join(tmpDir, 'empty.mkv');
    fs.writeFileSync(f, '');
    const v = await stream.validateDownloadedMedia(f);
    assert.strictEqual(v.valid, false, JSON.stringify(v));
    assert.strictEqual(v.reason, 'empty');
  });

  // --- (3) downloadDirectFile against a tiny local http server -------
  const server = http.createServer((req, res) => {
    const url = req.url || '';
    if (url.startsWith('/watch/')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(HTML_PAGE);
    } else if (url === '/clip-octet.mkv') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(HTML_PAGE);
    } else if (url === '/clip.mkv') {
      res.writeHead(200, { 'Content-Type': 'video/x-matroska', 'Content-Length': mkvBytes.length });
      res.end(mkvBytes);
    } else if (url === '/clip-mislabeled.mkv') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': mkvBytes.length });
      res.end(mkvBytes);
    } else {
      res.writeHead(404);
      res.end('nope');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  try {
    await check('download: watch-page URL (text/html) -> refused, exact NOT_DIRECT message, file deleted', async () => {
      const outDir = path.join(tmpDir, 'dl-watch');
      const r = await stream.downloadDirectFile(`${base}${WATCH_URL_PATH}`, outDir);
      assert.strictEqual(r.ok, false, JSON.stringify(r));
      assert.strictEqual(r.refused, true, 'a refused download must skip the yt-dlp retry');
      assert.strictEqual(r.notDirect, true);
      assert.strictEqual(r.error, stream.NOT_DIRECT_FILE_MESSAGE);
      assert.strictEqual(r.contentType, 'text/html');
      // The bad download is deleted — nothing left on disk.
      const left = fs.existsSync(outDir) ? fs.readdirSync(outDir) : [];
      assert.deepStrictEqual(left, [], `bad download was not deleted: ${JSON.stringify(left)}`);
    });

    await check('download: HTML body with a media Content-Type -> refused by magic', async () => {
      const outDir = path.join(tmpDir, 'dl-octet');
      const r = await stream.downloadDirectFile(`${base}/clip-octet.mkv`, outDir);
      assert.strictEqual(r.ok, false, JSON.stringify(r));
      assert.strictEqual(r.refused, true);
      assert.strictEqual(r.notDirect, true);
      assert.strictEqual(r.error, stream.NOT_DIRECT_FILE_MESSAGE);
    });

    await check('download: real mkv bytes + video Content-Type -> ok, bytes match', async () => {
      const outDir = path.join(tmpDir, 'dl-ok');
      const r = await stream.downloadDirectFile(`${base}/clip.mkv`, outDir);
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.strictEqual(r.bytes, mkvBytes.length);
      assert.strictEqual(r.contentType, 'video/x-matroska');
      assert.deepStrictEqual(fs.readFileSync(r.out), mkvBytes);
    });

    await check('download: real mkv bytes + text/html Content-Type -> ok (content wins over a lying header)', async () => {
      const outDir = path.join(tmpDir, 'dl-mislabeled');
      const r = await stream.downloadDirectFile(`${base}/clip-mislabeled.mkv`, outDir);
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.strictEqual(r.bytes, mkvBytes.length);
    });

    await check('download: 404 stays a plain failure, not a refusal', async () => {
      const outDir = path.join(tmpDir, 'dl-404');
      const r = await stream.downloadDirectFile(`${base}/gone.mkv`, outDir);
      assert.strictEqual(r.ok, false);
      assert.ok(!r.refused, 'a 404 is a download failure, not a content refusal');
    });
  } finally {
    server.close();
  }

  // --- (4) startRtmpPush: the gate before ffmpeg ----------------------
  await check('push: HTML file -> refused with the exact message, no ffmpeg spawn, file deleted, validation logged', async () => {
    const htmlFile = path.join(tmpDir, 'push-watch.mkv');
    fs.writeFileSync(htmlFile, HTML_PAGE);
    const r = await stream.startRtmpPush(htmlFile, DEAD_RTMP, { settleMs: 3000 });
    assert.strictEqual(r.ok, false, JSON.stringify(r));
    assert.strictEqual(r.refused, true);
    assert.strictEqual(r.notDirect, true);
    assert.strictEqual(r.error, stream.NOT_DIRECT_FILE_MESSAGE);
    for (const marker of ['EBML', 'ffmpeg', 'matroska', 'Invalid data', 'stderr']) {
      assert.ok(!r.error.includes(marker), `user message must never contain ffmpeg stderr (${marker})`);
    }
    assert.strictEqual(fs.existsSync(htmlFile), false, 'the bad download must be deleted');
    assert.ok(r.id, 'validation failure must carry the push id for the log');
    const log = readLogEvents(r.id);
    const validation = log.events.find((e) => e.event === 'validation');
    assert.ok(validation, `no validation event in log: ${log.text.slice(0, 500)}`);
    assert.strictEqual(validation.valid, false);
    assert.strictEqual(validation.reason, 'not-media');
    assert.strictEqual(validation.error, stream.NOT_DIRECT_FILE_MESSAGE);
    assert.ok((validation.fileBytes || 0) > 0, 'log must record the downloaded bytes');
    assert.ok(!log.events.some((e) => e.event === 'start'), 'no start event — ffmpeg never spawned');
    assert.ok(!log.text.includes('EBML'), 'the push log must not carry raw ffmpeg stderr for a refused file');
    assert.ok(!log.text.includes(FAKE_KEY), 'the push log must never hold the key');
    assert.strictEqual(stream.rtmpStatus(r.id).state, 'error');
  });

  await check('push: real mkv + dead ingest -> validation passes, old stderr-tail failure preserved', async () => {
    const r = await stream.startRtmpPush(mkvFile, DEAD_RTMP, { settleMs: 3000 });
    assert.strictEqual(r.ok, false, `a push to a dead host must fail, got ${JSON.stringify(r)}`);
    assert.ok(!r.refused, 'a valid file must not be refused');
    assert.ok(r.error && r.error.length > 0, 'failure must carry the ffmpeg stderr tail');
    assert.notStrictEqual(r.error, stream.NOT_DIRECT_FILE_MESSAGE);
    assert.notStrictEqual(r.error, stream.UNREADABLE_FILE_MESSAGE);
    assert.ok(!JSON.stringify(r).includes(FAKE_KEY), 'failure result leaks the key');
    assert.strictEqual(fs.existsSync(mkvFile), true, 'a valid file must not be deleted on ingest failure');
  });

  // --- (5) server.js renders the refusal honestly ---------------------
  await check('server.js: refused download skips yt-dlp and shows the honest message alone', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const i = src.indexOf('async function startRtmpFlow');
    assert.ok(i >= 0, 'startRtmpFlow missing');
    const block = src.slice(i, i + 4000);
    assert.ok(block.includes('dl.refused'), 'download refusal must branch on dl.refused');
    assert.ok(block.includes('push.refused'), 'push refusal must branch on push.refused');
    // The refused branches edit the status with the error alone —
    // the generic "پخش زنده شروع نشد" prefix (the fallback for
    // ingest failures, right after the refused branch) must not
    // wrap it. Check only up to each branch's own editStatus call.
    for (const [cond, call] of [
      ['if (!dl.ok && dl.refused)', 'editStatus(escapeHtml(dl.error'],
      ['if (push.refused)', 'editStatus(escapeHtml(push.error'],
    ]) {
      const condIdx = block.indexOf(cond);
      assert.ok(condIdx >= 0, `${cond} missing`);
      const editIdx = block.indexOf(call, condIdx);
      assert.ok(editIdx > condIdx, `${cond} must show the error alone`);
      assert.ok(!block.slice(condIdx, editIdx).includes('پخش زنده شروع نشد'), `${cond} must not carry the generic prefix`);
    }
  });

  await check('messages: neither honest message contains ffmpeg stderr, both name the remedy', () => {
    for (const m of [stream.NOT_DIRECT_FILE_MESSAGE, stream.UNREADABLE_FILE_MESSAGE]) {
      for (const marker of ['EBML', 'ffmpeg', 'matroska', 'Invalid data', 'stderr', 'possible']) {
        assert.ok(!m.includes(marker), `honest message must not contain stderr text (${marker}): ${m}`);
      }
      assert.ok(m.includes('لینک مستقیم'), `message must tell the user to send the direct link: ${m}`);
      assert.ok(m.includes('mkv'), `message must name the file kinds: ${m}`);
    }
    assert.ok(stream.NOT_DIRECT_FILE_MESSAGE.includes('صفحه‌ی وب'), 'watch-page message must say it was a web page');
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  // Logs live under the repo's logs/ (gitignored); remove the ones
  // this suite created so repeated runs stay clean.
  for (const p of createdLogFiles) { try { fs.unlinkSync(p); } catch { /* already gone */ } }
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* best-effort */ }
  if (failed) { console.log('failures:'); failures.forEach((f) => console.log(` - ${f}`)); process.exit(1); }
})();
