// test/v6-stream.js — Mini-Hermes v6 streaming tests (standalone, OFFLINE
// except for a local fake-ffmpeg on PATH; no Telegram, no network).
// Run: node test/v6-stream.js  (exit 0 = all pass).
//
// Covers the v6 fixes for the 2026-12-01 v5 phone-test failure ("still
// doesn't stream"):
//  1. Cross-message pairing: a media link and an rtmps key sent as two
//     separate messages combine into one RTMP flow (30-min window);
//     a stale half never combines.
//  2. Probe + explicit ffmpeg args: h264+aac+subtitle mkv maps video+
//     audio only and copies; AC3 audio / HEVC video transcode to AAC /
//     h264; a failed probe falls back to copy (never drops audio).
//     The built args write a real FLV with real ffmpeg.
//  3. Mocked-ffmpeg push: the push starts a real process, the registry
//     records live state + real bytes pushed / seconds, stop ends it;
//     a dead ingest host fails with the exact stderr tail, key masked.
//  4. No userbot-login gate on RTMP: a push succeeds while the voice
//     controller is logged out; the panel line and the logged-out reply
//     name RTMP as the no-login alternative and never say
//     "یوزربات وارد نشده" about the RTMP path.
//  5. refreshAuth: a controller cached before login stops refusing
//     once the login lands.
'use strict';

process.env.MINI_HERMES_TEST_MOCKS = '1'; // v5: mock gate flag
process.env.STREAM_MOCK = '1';

const assert = require('node:assert');
const fs = require('node:fs');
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

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function run(cmd, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs || 60000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${cmd} failed: ${(stderr || err.message).slice(0, 300)}`));
      else resolve({ stdout, stderr });
    });
  });
}

const FAKE_KEY = 'SECRETKEY1234567890abcdef';
const MEDIA = 'https://example.com/film.mkv';
const RTMP = `rtmps://dc4-1.rtmp.t.me/s/${FAKE_KEY}`;

async function main() {
  console.log('v6-stream tests');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v6-stream-'));

  // Fixture: a 2 s mkv with the SAME stream layout as the user's real
  // file (h264 video + aac audio + subrip subtitle).
  const subFile = path.join(tmpDir, 'sub.srt');
  fs.writeFileSync(subFile, '1\n00:00:00,000 --> 00:00:02,000\nTest subtitle\n');
  const mkvFile = path.join(tmpDir, 'clip-sub.mkv');
  await run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=854x480:rate=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-i', subFile,
    '-map', '0:v', '-map', '1:a', '-map', '2:s',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-c:s', 'srt', mkvFile]);

  // --- probe + args ---
  let probe = null;
  await check('probe: h264+aac+subrip mkv reports all three streams', async () => {
    probe = await stream.probeMediaFile(mkvFile);
    assert.strictEqual(probe.ok, true, JSON.stringify(probe));
    assert.strictEqual(probe.videoCodec, 'h264');
    assert.strictEqual(probe.audioCodec, 'aac');
    assert.strictEqual(probe.hasVideo, true);
    assert.strictEqual(probe.hasAudio, true);
    assert.strictEqual(probe.streams.length, 3);
    assert.strictEqual(probe.streams[2].codec_name, 'subrip');
  });

  await check('args: h264+aac maps v+a only, copies, never maps subtitles', () => {
    const args = stream.buildRtmpArgs(mkvFile, probe);
    assert.ok(args.includes('-map') && args.includes('0:v:0'), args.join(' '));
    assert.ok(args.includes('0:a:0?'), args.join(' '));
    assert.ok(!args.join(' ').includes('subrip'), 'subtitle stream must never be mapped');
    assert.ok(!args.join(' ').includes('0:s'), args.join(' '));
    assert.deepStrictEqual(args.slice(args.indexOf('-c:v'), args.indexOf('-c:v') + 2), ['-c:v', 'copy']);
    assert.deepStrictEqual(args.slice(args.indexOf('-c:a'), args.indexOf('-c:a') + 2), ['-c:a', 'copy']);
    assert.strictEqual(args[args.length - 2], '-f');
    assert.strictEqual(args[args.length - 1], 'flv');
  });

  await check('args: AC3 audio transcodes audio only (video still copied)', () => {
    const args = stream.buildRtmpArgs(mkvFile, { hasVideo: true, videoCodec: 'h264', hasAudio: true, audioCodec: 'ac3' });
    assert.ok(args.includes('copy') && args.includes('-c:v'), args.join(' '));
    const i = args.indexOf('-c:a');
    assert.strictEqual(args[i + 1], 'aac', args.join(' '));
  });

  await check('args: HEVC video transcodes video to libx264', () => {
    const args = stream.buildRtmpArgs(mkvFile, { hasVideo: true, videoCodec: 'hevc', hasAudio: true, audioCodec: 'aac' });
    const i = args.indexOf('-c:v');
    assert.strictEqual(args[i + 1], 'libx264', args.join(' '));
    assert.ok(args.includes('veryfast'), args.join(' '));
    assert.deepStrictEqual(args.slice(args.indexOf('-c:a'), args.indexOf('-c:a') + 2), ['-c:a', 'copy']);
  });

  await check('args: no-audio file maps video only, no audio codec', () => {
    const args = stream.buildRtmpArgs(mkvFile, { hasVideo: true, videoCodec: 'h264', hasAudio: false, audioCodec: null });
    assert.ok(!args.includes('0:a:0?'), args.join(' '));
    assert.ok(!args.includes('-c:a'), args.join(' '));
  });

  await check('args: failed probe (null) falls back to copy WITH audio mapped', () => {
    const args = stream.buildRtmpArgs(mkvFile, null);
    assert.ok(args.includes('0:v:0') && args.includes('0:a:0?'), args.join(' '));
    assert.ok(args.includes('copy'), args.join(' '));
  });

  await check('args: built args write a real FLV (h264+aac, subtitle dropped)', async () => {
    const outFlv = path.join(tmpDir, 'out.flv');
    await run('ffmpeg', ['-y', '-v', 'error', ...stream.buildRtmpArgs(mkvFile, probe), outFlv]);
    const st = fs.statSync(outFlv);
    assert.ok(st.size > 1000, `FLV too small: ${st.size}`);
    const p = await stream.probeMediaFile(outFlv);
    assert.strictEqual(p.videoCodec, 'h264');
    assert.strictEqual(p.audioCodec, 'aac');
    assert.ok(!p.streams.some((s) => s.codec_type === 'subtitle'), 'FLV must not carry the subtitle track');
  });

  // --- cross-message pairing ---
  await check('pairing: media first, then rtmp key -> complete pair', () => {
    const store = new Map();
    assert.strictEqual(stream.rememberStreamPart(store, 1, { mediaUrl: MEDIA }), null);
    const pair = stream.rememberStreamPart(store, 1, { rtmpUrl: RTMP });
    assert.deepStrictEqual(pair, { mediaUrl: MEDIA, rtmpUrl: RTMP });
    assert.strictEqual(store.has(1), false, 'completed pair must be consumed');
  });

  await check('pairing: rtmp key first, then media link -> complete pair', () => {
    const store = new Map();
    assert.strictEqual(stream.rememberStreamPart(store, 2, { rtmpUrl: RTMP }), null);
    const pair = stream.rememberStreamPart(store, 2, { mediaUrl: MEDIA });
    assert.deepStrictEqual(pair, { mediaUrl: MEDIA, rtmpUrl: RTMP });
  });

  await check('pairing: halves in different chats never combine', () => {
    const store = new Map();
    assert.strictEqual(stream.rememberStreamPart(store, 10, { mediaUrl: MEDIA }), null);
    assert.strictEqual(stream.rememberStreamPart(store, 11, { rtmpUrl: RTMP }), null);
  });

  await check('pairing: a stale half (>30 min) never combines with a fresh key', () => {
    const store = new Map();
    store.set(3, { mediaUrl: MEDIA, rtmpUrl: null, at: Date.now() - 31 * 60 * 1000 });
    assert.strictEqual(stream.rememberStreamPart(store, 3, { rtmpUrl: RTMP }), null);
    assert.strictEqual(stream.pendingStreamPart(store, 3).mediaUrl, null);
    assert.strictEqual(stream.pendingStreamPart(store, 3).rtmpUrl, RTMP);
  });

  // --- panel + logged-out reply: RTMP is never gated on login ---
  await check('panel: no push + ffmpeg present -> ready, no "userbot not logged in"', () => {
    const line = stream.rtmpStatusLine(null, true);
    assert.ok(line.includes('آماده است'), line);
    assert.ok(line.includes('ورود یوزربات لازم نیست'), line);
    assert.ok(!line.includes('یوزربات وارد نشده'), line);
  });

  await check('panel: no ffmpeg -> says ffmpeg is missing, not login', () => {
    const line = stream.rtmpStatusLine(null, false);
    assert.ok(line.includes('ffmpeg نصب نیست'), line);
    assert.ok(!line.includes('یوزربات'), line);
  });

  await check('panel: live push -> "in progress", error push -> exact error', () => {
    const live = stream.rtmpStatusLine({ state: 'live', startedAt: Date.now() - 60000 }, true);
    assert.ok(live.includes('در حال پخش است'), live);
    const bad = stream.rtmpStatusLine({ state: 'error', startedAt: Date.now(), error: 'ffmpeg با کد 1 تمام شد.' }, true);
    assert.ok(bad.includes('خطا'), bad);
    assert.ok(bad.includes('ffmpeg با کد 1'), bad);
  });

  await check('reply: logged-out user is offered RTMP as the no-login alternative', () => {
    const text = stream.streamRequestReply({ loggedIn: false, env: {}, url: MEDIA, kind: 'mkv' });
    assert.ok(text.includes('rtmps'), text);
    assert.ok(text.includes('بدون یوزربات') || text.includes('ورود لازم نیست'), text);
  });

  await check('parse: one message with both links returns both (DM or group — no chat gate)', () => {
    const r = stream.parseStreamRequest(`استریم کن ${MEDIA} ${RTMP}`);
    assert.strictEqual(r.mediaUrl, MEDIA);
    assert.strictEqual(r.rtmpUrl, RTMP);
  });

  await check('refreshAuth: controller cached before login stops refusing after login', async () => {
    const c = new stream.StreamController({ loggedIn: false, videoCapable: false });
    const refused = await c.start(123, '/tmp/x.mkv', 'x');
    assert.strictEqual(refused.ok, false);
    c.refreshAuth(true, true);
    assert.strictEqual(c.loggedIn, true);
    const started = await c.start(123, '/tmp/x.mkv', 'x');
    assert.strictEqual(started.ok, true, JSON.stringify(started));
    assert.strictEqual(c.state, 'playing');
  });

  // --- mocked-ffmpeg push: a REAL spawned process, registry + bytes ---
  // A fake `ffmpeg` on PATH: it prints ffmpeg-style progress lines to
  // stderr and stays alive (live case), or dies at once with a
  // connection error that contains the key (dead-host case, to prove
  // scrubbing). Real ffprobe is still found (PATH is prepended).
  const binDir = path.join(tmpDir, 'bin');
  fs.mkdirSync(binDir);
  const fakeFfmpeg = path.join(binDir, 'ffmpeg');
  fs.writeFileSync(fakeFfmpeg, `#!/usr/bin/env node
// Fake ffmpeg for v6 tests: argv ends with the output URL.
const url = process.argv[process.argv.length - 1] || '';
if (url.includes('deadhost')) {
  process.stderr.write('Connection to ' + url + ' failed: Connection refused\\n');
  process.exit(1);
}
let n = 0;
const timer = setInterval(() => {
  n++;
  const size = 10 + n * 12;
  const t = (n * 0.4).toFixed(2);
  process.stderr.write('frame=' + (n * 10) + ' fps=25 q=-1.0 size=' + size + 'KiB time=00:00:0' + t.slice(0, 4) + ' bitrate=200.0kbits/s speed=1.0x\\n');
}, 100);
process.on('SIGTERM', () => { clearInterval(timer); process.exit(0); });
`);
  fs.chmodSync(fakeFfmpeg, 0o755);
  const savedPath = process.env.PATH;
  process.env.PATH = `${binDir}:${savedPath}`;
  delete process.env.STREAM_MOCK; // real spawn path from here on

  let pushId = null;
  try {
    await check('push: fake ffmpeg spawns, push goes live, key masked', async () => {
      const r = await stream.startRtmpPush(mkvFile, RTMP, { settleMs: 1200 });
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.strictEqual(r.state, 'live');
      assert.ok(r.id, 'no id returned');
      assert.ok(r.argsNote, 'no argsNote (copy vs transcode) reported');
      assert.ok(!String(JSON.stringify(r)).includes(FAKE_KEY), 'start result leaks the key');
      assert.strictEqual(r.maskedRtmp, 'rtmps://dc4-1.rtmp.t.me/...');
      pushId = r.id;
    });

    await check('push: registry records live state + real bytes pushed', async () => {
      await sleep(600);
      const s = stream.rtmpStatus(pushId);
      assert.strictEqual(s.ok, true);
      assert.strictEqual(s.state, 'live');
      assert.ok(s.bytesPushed > 0, `expected bytes pushed, got ${s.bytesPushed}`);
      assert.ok(s.pushedSec > 0, `expected seconds pushed, got ${s.pushedSec}`);
      assert.ok(!JSON.stringify(s).includes(FAKE_KEY), 'status leaks the key');
    });

    await check('push: RTMP succeeds while the voice controller is logged OUT (no login gate)', async () => {
      const voice = new stream.StreamController({ loggedIn: false, videoCapable: false });
      assert.strictEqual(voice.loggedIn, false);
      const r = await stream.startRtmpPush(mkvFile, RTMP, { settleMs: 800 });
      assert.strictEqual(r.ok, true, 'RTMP push must not consult userbot login');
      assert.strictEqual(r.state, 'live');
      stream.stopRtmpPush(r.id);
    });

    await check('push: stop ends the process, status then ended', () => {
      const r = stream.stopRtmpPush(pushId);
      assert.strictEqual(r.ok, true);
      assert.strictEqual(r.state, 'ended');
      assert.strictEqual(stream.rtmpStatus(pushId).state, 'ended');
    });

    await check('push: dead ingest host fails with exact stderr tail, key masked', async () => {
      const dead = `rtmp://deadhost/live/${FAKE_KEY}`;
      const r = await stream.startRtmpPush(mkvFile, dead, { settleMs: 3000 });
      assert.strictEqual(r.ok, false, `push to a dead host must fail, got ${JSON.stringify(r)}`);
      assert.ok(r.error && r.error.includes('Connection refused'), `expected the ffmpeg tail, got: ${r.error}`);
      assert.ok(!r.error.includes(FAKE_KEY), 'stderr tail leaks the key');
      assert.ok(!JSON.stringify(r).includes(FAKE_KEY), 'failure result leaks the key');
    });
  } finally {
    process.env.PATH = savedPath;
    process.env.STREAM_MOCK = '1';
    try { stream.stopRtmpPush(pushId); } catch { /* ignore */ }
  }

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
