// test/v6.4-stream.js — Mini-Hermes v6.4 streaming tests (standalone,
// OFFLINE except for a local fake-ffmpeg on PATH; no Telegram, no
// network). Run: node test/v6.4-stream.js  (exit 0 = all pass).
//
// Covers the v6.4 fixes for the 2026-12-02 phone-test failure
// ("downloaded, said playback started, nothing played in the group"):
//   1. FLOW GATE: 'live' only after the first progress line proves
//      bytes are flowing. A push that stays alive but moves no bytes
//      fails honestly within the settle window (and its child is
//      killed) — never announced as started.
//   2. STALL WATCHDOG: a live push whose bytes stop moving flips to
//      'error' and reports it once via onStall; a push that ends
//      (file finished / ffmpeg died) reports once via onEnd; Stop
//      clears the watchdog and never triggers a stall report.
//   3. DISK LOG: every push writes logs/rtmp-push-<id>.jsonl
//      (start/live/progress/stall/end/error/stop) with the key
//      scrubbed — the 2026-12-02 attempt left zero evidence because
//      push state lived only in memory. rtmpStatus reports speed +
//      effectiveKbps + logPath.
//   4. NO TIME LIMIT: the push args never carry -t and the spawn has
//      no timeout — a full -re push runs for the whole file.
//   5. TRANSCODE GOP: transcoded video gets a 2 s GOP + bitrate cap
//      so a member joining mid-stream starts fast.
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
const createdLogFiles = [];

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

async function waitFor(fn, timeoutMs, stepMs) {
  const deadline = Date.now() + (timeoutMs || 8000);
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await sleep(stepMs || 200);
  }
}

function readLogEvents(id) {
  const p = stream.rtmpLogPath(id);
  createdLogFiles.push(p);
  const text = fs.readFileSync(p, 'utf8');
  return { path: p, text, events: text.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
}

const FAKE_KEY = 'SECRETKEY1234567890abcdef';
const RTMP = `rtmps://dc4-1.rtmp.t.me/s/${FAKE_KEY}`;
const MASKED = 'rtmps://dc4-1.rtmp.t.me/...';

async function main() {
  console.log('v6.4-stream tests');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v6.4-stream-'));

  // Fixture: a 2 s mkv with the SAME stream layout as the user's real
  // file (h264 video + aac audio + subrip subtitle).
  const subFile = path.join(tmpDir, 'sub.srt');
  fs.writeFileSync(subFile, '1\n00:00:00,000 --> 00:00:02,000\nTest subtitle\n');
  const mkvFile = path.join(tmpDir, 'clip-sub.mkv');
  await run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=854x480:rate=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-i', subFile,
    '-map', '0:v', '-map', '1:a', '-map', '2:s',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-c:s', 'srt', mkvFile]);
  const probe = await stream.probeMediaFile(mkvFile);
  assert.strictEqual(probe.ok, true, JSON.stringify(probe));

  // --- args: no time limit, transcode GOP + cap ---
  await check('args: no -t anywhere (copy, transcode, null probe) — push has no time limit', () => {
    for (const p of [probe, { hasVideo: true, videoCodec: 'hevc', hasAudio: true, audioCodec: 'ac3' }, null]) {
      const args = stream.buildRtmpArgs(mkvFile, p);
      assert.ok(!args.includes('-t'), `time limit in args: ${args.join(' ')}`);
      assert.ok(args.includes('-re'), `realtime flag missing: ${args.join(' ')}`);
    }
  });

  await check('args: transcoded video gets 2 s GOP + bitrate cap; copy args get neither', () => {
    const tr = stream.buildRtmpArgs(mkvFile, { hasVideo: true, videoCodec: 'hevc', hasAudio: true, audioCodec: 'aac' });
    assert.ok(tr.includes('-g') && tr[tr.indexOf('-g') + 1] === '48', tr.join(' '));
    assert.ok(tr.includes('-keyint_min') && tr[tr.indexOf('-keyint_min') + 1] === '48', tr.join(' '));
    assert.ok(tr.includes('-maxrate') && tr[tr.indexOf('-maxrate') + 1] === '1200k', tr.join(' '));
    assert.ok(tr.includes('-bufsize'), tr.join(' '));
    const cp = stream.buildRtmpArgs(mkvFile, probe);
    assert.ok(!cp.includes('-g'), `copy must keep source keyframes: ${cp.join(' ')}`);
    assert.ok(!cp.includes('-maxrate'), `copy must not cap: ${cp.join(' ')}`);
  });

  // --- rtmpStallState: pure ---
  await check('stallState: live+recent -> live, live+quiet -> stalled, ended/error pass through', () => {
    const now = Date.now();
    assert.strictEqual(stream.rtmpStallState({ state: 'live', bytesPushed: 1000, updatedAt: now }, now), 'live');
    assert.strictEqual(stream.rtmpStallState({ state: 'live', bytesPushed: 1000, updatedAt: now - 31000 }, now), 'stalled');
    assert.strictEqual(stream.rtmpStallState({ state: 'live', bytesPushed: 0, updatedAt: now - 60000 }, now), 'live', 'zero bytes is starting, not stalled');
    assert.strictEqual(stream.rtmpStallState({ state: 'ended' }, now), 'ended');
    assert.strictEqual(stream.rtmpStallState({ state: 'error' }, now), 'error');
    assert.strictEqual(stream.rtmpStallState(null, now), 'error');
  });

  // --- fake ffmpeg on PATH ---
  // Modes by output-URL host: normal (progress, stays alive),
  // silenthost (alive, never prints — flow-gate timeout), stallhost
  // (progress ~1 s, then silent but alive — watchdog), shortlivedhost
  // (progress twice, then exit 0 — natural end), deadhost (exit 1 at
  // once with the key in the error — scrubbing).
  const binDir = path.join(tmpDir, 'bin');
  fs.mkdirSync(binDir);
  const fakeFfmpeg = path.join(binDir, 'ffmpeg');
  fs.writeFileSync(fakeFfmpeg, `#!/usr/bin/env node
const url = process.argv[process.argv.length - 1] || '';
if (url.includes('deadhost')) {
  process.stderr.write('Connection to ' + url + ' failed: Connection refused\\n');
  process.exit(1);
}
const silent = url.includes('silenthost');
const stall = url.includes('stallhost');
const shortlived = url.includes('shortlivedhost');
let n = 0;
const timer = setInterval(() => {
  n++;
  if (silent) return;
  if (stall && n > 10) return;
  const size = 10 + n * 12;
  const t = (n * 0.4).toFixed(2);
  process.stderr.write('frame=' + (n * 10) + ' fps=25 q=-1.0 size=' + size + 'KiB time=00:00:0' + t.slice(0, 4) + ' bitrate=200.0kbits/s speed=1.0x\\n');
  if (shortlived && n >= 2) { clearInterval(timer); process.exit(0); }
}, 100);
process.on('SIGTERM', () => { clearInterval(timer); process.exit(0); });
`);
  fs.chmodSync(fakeFfmpeg, 0o755);
  const savedPath = process.env.PATH;
  process.env.PATH = `${binDir}:${savedPath}`;
  delete process.env.STREAM_MOCK; // real spawn path from here on

  const liveIds = [];
  try {
    // --- flow gate: live only after bytes flow, with a disk log ---
    let liveId = null;
    await check('flow gate: live push has bytes > 0 and a scrubbed disk log (start + live)', async () => {
      const r = await stream.startRtmpPush(mkvFile, RTMP, { settleMs: 5000 });
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.strictEqual(r.state, 'live');
      liveId = r.id;
      liveIds.push(r.id);
      const s = stream.rtmpStatus(r.id);
      assert.ok(s.bytesPushed > 0, `expected bytes flowing, got ${s.bytesPushed}`);
      assert.ok(typeof s.speed === 'number' && s.speed > 0, `expected ffmpeg speed, got ${s.speed}`);
      assert.ok(typeof s.effectiveKbps === 'number' && s.effectiveKbps > 0, `expected effective kbps, got ${s.effectiveKbps}`);
      assert.ok(typeof s.logPath === 'string' && s.logPath.endsWith('.jsonl'), `expected logPath, got ${s.logPath}`);
      const log = readLogEvents(r.id);
      assert.ok(!log.text.includes(FAKE_KEY), 'disk log leaks the key');
      assert.ok(log.text.includes(MASKED), 'disk log must hold the masked URL');
      const kinds = log.events.map((e) => e.event);
      assert.ok(kinds.includes('start'), `log lacks start: ${kinds.join(',')}`);
      assert.ok(kinds.includes('live'), `log lacks live: ${kinds.join(',')}`);
      const startEv = log.events.find((e) => e.event === 'start');
      assert.ok(startEv.args && !startEv.args.includes(FAKE_KEY), 'logged argv leaks the key');
    });

    // --- flow gate timeout: alive but zero bytes -> honest failure ---
    await check('flow gate: alive-but-silent push fails honestly, child killed, error logged', async () => {
      const logDir = path.join(__dirname, '..', 'logs');
      const before = new Set(fs.existsSync(logDir) ? fs.readdirSync(logDir) : []);
      const silentUrl = RTMP.replace('dc4-1.rtmp.t.me', 'silenthost');
      const r = await stream.startRtmpPush(mkvFile, silentUrl, { settleMs: 1500 });
      assert.strictEqual(r.ok, false, `silent push must fail, got ${JSON.stringify(r)}`);
      assert.ok(r.error && r.error.includes('هیچ داده‌ای'), `expected the no-data error, got: ${r.error}`);
      assert.ok(!r.error.includes(FAKE_KEY), 'failure leaks the key');
      // The failed push's id is not returned — find its log file by
      // diffing the log dir before/after (the earlier live push keeps
      // writing progress lines, so "newest file" would be wrong).
      const after = fs.readdirSync(logDir).filter((f) => !before.has(f));
      assert.strictEqual(after.length, 1, `expected exactly one new log file, got ${after.length}: ${after.join(',')}`);
      const p = path.join(logDir, after[0]);
      createdLogFiles.push(p);
      const text = fs.readFileSync(p, 'utf8');
      assert.ok(text.includes('"event":"error"'), `failed-push log lacks the error event: ${text.slice(0, 300)}`);
      assert.ok(!text.includes(FAKE_KEY), 'failed-push log leaks the key');
    });

    // --- stall watchdog: bytes stop -> error + onStall once ---
    await check('watchdog: stalled push flips to error and calls onStall once', async () => {
      const stallUrl = RTMP.replace('dc4-1.rtmp.t.me', 'stallhost');
      let stallCalls = 0;
      let stallStatus = null;
      const r = await stream.startRtmpPush(mkvFile, stallUrl, {
        settleMs: 5000, quietMs: 1200, watchdogMs: 200,
        onStall: (st) => { stallCalls++; stallStatus = st; },
      });
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.strictEqual(r.state, 'live');
      liveIds.push(r.id);
      await waitFor(async () => {
        const s = stream.rtmpStatus(r.id);
        return s.state === 'error' ? s : null;
      }, 9000, 200);
      assert.strictEqual(stallCalls, 1, `onStall must fire exactly once, fired ${stallCalls} times`);
      assert.ok(stallStatus && stallStatus.state === 'error', JSON.stringify(stallStatus));
      assert.ok(stallStatus.error && stallStatus.error.includes('هیچ داده‌ای'), `stall error must say no data flowed: ${stallStatus.error}`);
      // Regression: the watchdog kills the child (SIGTERM) and the
      // fake exits 0 — the close handler must NOT overwrite 'error'
      // with 'ended' afterwards.
      await sleep(1200);
      assert.strictEqual(stream.rtmpStatus(r.id).state, 'error', 'stalled push must stay error after the killed child exits');
      const log = readLogEvents(r.id);
      assert.ok(log.events.some((e) => e.event === 'stall'), `log lacks stall: ${log.events.map((e) => e.event).join(',')}`);
      assert.ok(!log.events.some((e) => e.event === 'end'), 'stalled push must not log a misleading end');
      assert.ok(!log.text.includes(FAKE_KEY), 'stall log leaks the key');
    });

    // --- natural end: file finishes -> onEnd once, state ended ---
    await check('natural end: short file finishing calls onEnd once with state ended', async () => {
      const shortUrl = RTMP.replace('dc4-1.rtmp.t.me', 'shortlivedhost');
      let endCalls = 0;
      let endStatus = null;
      const r = await stream.startRtmpPush(mkvFile, shortUrl, {
        settleMs: 5000,
        onEnd: (st) => { endCalls++; endStatus = st; },
      });
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.strictEqual(r.state, 'live');
      await waitFor(async () => {
        const s = stream.rtmpStatus(r.id);
        return s.state === 'ended' ? s : null;
      }, 8000, 200);
      assert.strictEqual(endCalls, 1, `onEnd must fire exactly once, fired ${endCalls} times`);
      assert.ok(endStatus && endStatus.state === 'ended', JSON.stringify(endStatus));
      const log = readLogEvents(r.id);
      assert.ok(log.events.some((e) => e.event === 'end'), `log lacks end: ${log.events.map((e) => e.event).join(',')}`);
    });

    // --- stop: ends the push, logs stop, no stall report after ---
    await check('stop: ends a live push, logs stop, watchdog never reports a stall', async () => {
      let stallCalls = 0;
      const r = await stream.startRtmpPush(mkvFile, RTMP, {
        settleMs: 5000, quietMs: 800, watchdogMs: 200,
        onStall: () => { stallCalls++; },
      });
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      liveIds.push(r.id);
      const stopped = stream.stopRtmpPush(r.id);
      assert.strictEqual(stopped.ok, true);
      assert.strictEqual(stopped.state, 'ended');
      assert.strictEqual(stream.rtmpStatus(r.id).state, 'ended');
      await sleep(2000); // longer than the stall quiet window
      assert.strictEqual(stallCalls, 0, 'stop must not trigger a stall report');
      const log = readLogEvents(r.id);
      assert.ok(log.events.some((e) => e.event === 'stop'), `log lacks stop: ${log.events.map((e) => e.event).join(',')}`);
    });

    // --- dead host: still fails with the exact stderr tail, key masked ---
    await check('dead host: fails with exact stderr tail, key masked, error logged', async () => {
      const logDir = path.join(__dirname, '..', 'logs');
      const before = new Set(fs.existsSync(logDir) ? fs.readdirSync(logDir) : []);
      const dead = `rtmp://deadhost/live/${FAKE_KEY}`;
      const r = await stream.startRtmpPush(mkvFile, dead, { settleMs: 3000 });
      assert.strictEqual(r.ok, false, `push to a dead host must fail, got ${JSON.stringify(r)}`);
      assert.ok(r.error && r.error.includes('Connection refused'), `expected the ffmpeg tail, got: ${r.error}`);
      assert.ok(!r.error.includes(FAKE_KEY), 'stderr tail leaks the key');
      assert.ok(!JSON.stringify(r).includes(FAKE_KEY), 'failure result leaks the key');
      const after = fs.readdirSync(logDir).filter((f) => !before.has(f));
      assert.strictEqual(after.length, 1, `expected exactly one new log file, got ${after.length}: ${after.join(',')}`);
      const p = path.join(logDir, after[0]);
      createdLogFiles.push(p);
      const text = fs.readFileSync(p, 'utf8');
      assert.ok(text.includes('"event":"error"'), `dead-host log lacks the error event: ${text.slice(0, 300)}`);
      assert.ok(!text.includes(FAKE_KEY), 'dead-host log leaks the key');
    });
  } finally {
    process.env.PATH = savedPath;
    process.env.STREAM_MOCK = '1';
    for (const id of liveIds) {
      try { stream.stopRtmpPush(id); } catch { /* ignore */ }
    }
  }

  // Cleanup: the suite writes real log files under <repo>/logs — they
  // are gitignored runtime evidence, but a test must not leave its own
  // files behind.
  for (const p of createdLogFiles) {
    try { fs.unlinkSync(p); } catch { /* already gone */ }
  }
  try {
    const logDir = path.join(__dirname, '..', 'logs');
    if (fs.existsSync(logDir) && fs.readdirSync(logDir).length === 0) fs.rmdirSync(logDir);
  } catch { /* leave the dir if it is not empty */ }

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
