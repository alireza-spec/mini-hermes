// test/v4.1-stream.js — Mini-Hermes v4.1 RTMP-ingest stream tests.
// Self-contained: `node test/v4.1-stream.js`, exit 0 = all pass.
// Covers parseStreamRequest (both links / media-only / rtmp-only /
// no-intent), mock RTMP push start -> live -> stop -> ended, masked
// ingest URLs (the secret key never appears), downloadDirectFile
// against a tiny local http server, and the real ffmpeg failure path
// (unreachable ingest host reports the exact stderr tail).
'use strict';

process.env.MINI_HERMES_TEST_MOCKS = '1'; // v5: mock gate flag
process.env.STREAM_MOCK = '1';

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

function check(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') return r.then(
      () => { passed++; console.log(`  ok - ${name}`); },
      (e) => { failed++; failures.push(`${name}: ${e.message}`); console.log(`  FAIL - ${name}: ${e.message}`); });
    passed++;
    console.log(`  ok - ${name}`);
    return Promise.resolve();
  } catch (e) {
    failed++;
    failures.push(`${name}: ${e.message}`);
    console.log(`  FAIL - ${name}: ${e.message}`);
    return Promise.resolve();
  }
}

const FAKE_KEY = 'SECRETKEY1234567890abcdef';
const MEDIA = 'https://example.com/film.mkv';
const RTMP = `rtmps://dc1-1.rtmp.t.me/s/${FAKE_KEY}`;

async function main() {
  console.log('v4.1-stream tests');

  // --- parseStreamRequest ---
  await check('parse: both links in one message returns both URLs', () => {
    const r = stream.parseStreamRequest(`استریم کن ${MEDIA} ${RTMP}`);
    assert.ok(r && r.intent === true, 'intent must be true');
    assert.strictEqual(r.mediaUrl, MEDIA);
    assert.strictEqual(r.rtmpUrl, RTMP);
    assert.strictEqual(r.url, MEDIA, 'url must equal the media URL');
    assert.strictEqual(r.kind, 'mkv');
  });

  await check('parse: both links, rtmp first, still returns both', () => {
    const r = stream.parseStreamRequest(`استریم ${RTMP} ${MEDIA}`);
    assert.strictEqual(r.mediaUrl, MEDIA);
    assert.strictEqual(r.rtmpUrl, RTMP);
    assert.strictEqual(r.url, MEDIA);
    assert.strictEqual(r.kind, 'mkv');
  });

  await check('parse: media-only returns mediaUrl, rtmpUrl null', () => {
    const r = stream.parseStreamRequest('پخش کن https://cdn.example.org/movie.mp4');
    assert.ok(r && r.intent === true);
    assert.strictEqual(r.mediaUrl, 'https://cdn.example.org/movie.mp4');
    assert.strictEqual(r.rtmpUrl, null);
    assert.strictEqual(r.url, 'https://cdn.example.org/movie.mp4');
    assert.strictEqual(r.kind, 'mp4');
  });

  await check('parse: rtmp-only returns url = the rtmp key (v4 contract), kind rtmp', () => {
    const r = stream.parseStreamRequest(`استریم کن ${RTMP}`);
    assert.deepStrictEqual(r, { intent: true, url: RTMP, mediaUrl: null, rtmpUrl: RTMP, kind: 'rtmp' });
  });

  await check('parse: intent but no links returns nulls', () => {
    const r = stream.parseStreamRequest('استریم کن');
    assert.deepStrictEqual(r, { intent: true, url: null, mediaUrl: null, rtmpUrl: null, kind: null });
  });

  await check('parse: no-intent text returns null', () => {
    assert.strictEqual(stream.parseStreamRequest('سلام، فیلم خوبی داری؟'), null);
    assert.strictEqual(stream.parseStreamRequest(''), null);
    // A bare link with no stream word is not a stream request.
    assert.strictEqual(stream.parseStreamRequest(`ببین ${MEDIA}`), null);
  });

  await check('parse: non-media links are ignored', () => {
    const r = stream.parseStreamRequest('استریم کن https://example.com/page.html');
    assert.deepStrictEqual(r, { intent: true, url: null, mediaUrl: null, rtmpUrl: null, kind: null });
  });

  // --- masked ingest URL: the key must never appear ---
  await check('maskRtmpUrl shows host only, never the key', () => {
    const masked = stream.maskRtmpUrl(RTMP);
    assert.strictEqual(masked, 'rtmps://dc1-1.rtmp.t.me/...');
    assert.ok(!masked.includes(FAKE_KEY), 'masked URL contains the secret key');
    assert.ok(!masked.includes('/s/'), 'masked URL contains the key path');
  });

  // --- mock RTMP push lifecycle ---
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v41-stream-'));
  const fakeFile = path.join(tmpDir, 'clip.mkv');
  fs.writeFileSync(fakeFile, Buffer.alloc(1024, 0x41));

  let pushId = null;
  await check('mock push: start returns live id', async () => {
    const r = await stream.startRtmpPush(fakeFile, RTMP);
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.state, 'live');
    assert.ok(r.id, 'no id returned');
    assert.ok(!String(JSON.stringify(r)).includes(FAKE_KEY), 'start result leaks the key');
    assert.strictEqual(r.maskedRtmp, 'rtmps://dc1-1.rtmp.t.me/...');
    pushId = r.id;
  });

  await check('mock push: status is live', () => {
    const s = stream.rtmpStatus(pushId);
    assert.strictEqual(s.ok, true);
    assert.strictEqual(s.state, 'live');
    assert.ok(!JSON.stringify(s).includes(FAKE_KEY), 'status leaks the key');
  });

  await check('mock push: stop returns ended, status then ended', () => {
    const r = stream.stopRtmpPush(pushId);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.state, 'ended');
    assert.strictEqual(stream.rtmpStatus(pushId).state, 'ended');
  });

  await check('mock push: stop/status of unknown id fail plainly', () => {
    assert.strictEqual(stream.stopRtmpPush('rtmp-nope').ok, false);
    assert.strictEqual(stream.rtmpStatus('rtmp-nope').ok, false);
  });

  await check('mock push: missing file and bad rtmp URL are refused', async () => {
    const a = await stream.startRtmpPush(path.join(tmpDir, 'nope.mkv'), RTMP);
    assert.strictEqual(a.ok, false);
    assert.ok(a.error, 'no error text');
    const b = await stream.startRtmpPush(fakeFile, 'https://example.com/not-rtmp');
    assert.strictEqual(b.ok, false);
    assert.ok(!JSON.stringify(b).includes(FAKE_KEY), 'refusal leaks the key');
  });

  // --- downloadDirectFile against a tiny local http server ---
  await check('downloadDirectFile: downloads a small file, bytes match', async () => {
    const payload = Buffer.from('v4.1-test-payload-0123456789');
    const server = http.createServer((req, res) => {
      if (req.url === '/clip.mkv') {
        res.writeHead(200, { 'Content-Type': 'video/x-matroska', 'Content-Length': payload.length });
        res.end(payload);
      } else {
        res.writeHead(404);
        res.end('nope');
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    try {
      const outDir = path.join(tmpDir, 'dl');
      const r = await stream.downloadDirectFile(`http://127.0.0.1:${port}/clip.mkv`, outDir);
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.strictEqual(r.bytes, payload.length);
      assert.deepStrictEqual(fs.readFileSync(r.out), payload);

      const missing = await stream.downloadDirectFile(`http://127.0.0.1:${port}/gone.mkv`, outDir);
      assert.strictEqual(missing.ok, false, '404 download must fail');
      assert.ok(missing.error, 'no error text for 404');

      const badExt = await stream.downloadDirectFile(`http://127.0.0.1:${port}/page.html`, outDir);
      assert.strictEqual(badExt.ok, false, 'non-media extension must be refused');
    } finally {
      server.close();
    }
  });

  // --- real ffmpeg failure path (no mock): unreachable ingest host ---
  // Switch off mock mode for this section only; isMock() reads the env
  // at call time, so toggling works.
  await check('real ffmpeg: unreachable ingest host fails with stderr tail, key masked', async () => {
    // Build a tiny valid mp4 so ffmpeg gets past the input stage and
    // fails on the ingest connection instead of on the file.
    const realFile = path.join(tmpDir, 'tiny.mp4');
    await new Promise((resolve, reject) => {
      execFile('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=1:size=320x240:rate=10',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', realFile],
        (err) => (err ? reject(err) : resolve()));
    });
    assert.ok(fs.existsSync(realFile) && fs.statSync(realFile).size > 0, 'tiny mp4 was not created');

    delete process.env.STREAM_MOCK;
    try {
      const badRtmp = `rtmp://127.0.0.1:1/live/${FAKE_KEY}`;
      const r = await stream.startRtmpPush(realFile, badRtmp, { settleMs: 3000 });
      assert.strictEqual(r.ok, false, `push to a dead host must fail, got ${JSON.stringify(r)}`);
      assert.ok(r.error && r.error.length > 0, 'failure must carry the ffmpeg stderr tail');
      assert.ok(!r.error.includes(FAKE_KEY), 'stderr tail leaks the key');
      assert.ok(!JSON.stringify(r).includes(FAKE_KEY), 'failure result leaks the key');
      assert.strictEqual(r.maskedRtmp, 'rtmp://127.0.0.1:1/...');
    } finally {
      process.env.STREAM_MOCK = '1';
    }
  });

  // --- existing exports / behavior still intact ---
  await check('existing exports still work (StreamController, reply)', async () => {
    assert.strictEqual(typeof stream.StreamController, 'function');
    assert.strictEqual(typeof stream.sidecarAvailable, 'function');
    assert.strictEqual(typeof stream.isMock, 'function');
    assert.strictEqual(typeof stream.streamRequestReply, 'function');
    const c = new stream.StreamController({ loggedIn: true, videoCapable: true });
    const started = await c.start(123, '/tmp/x.mkv', 'x');
    assert.strictEqual(started.ok, true);
    assert.strictEqual(c.state, 'playing');
    const reply = stream.streamRequestReply({ loggedIn: true, env: { telethon: true, pytgcalls: true }, url: MEDIA, kind: 'mkv' });
    assert.ok(reply.includes('شروع می‌کنم'), 'reply text changed unexpectedly');
  });

  fs.rmSync(tmpDir, { recursive: true, force: true });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log('failures:');
    for (const f of failures) console.log(` - ${f}`);
    process.exit(1);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error('test harness crashed:', e);
  process.exit(1);
});
