// test/v5-stream-daemon.js — v5 stream-daemon supervisor tests
// (standalone, OFFLINE). Run: node test/v5-stream-daemon.js
// (exit 0 = all pass). The daemon is exercised with a fake sidecar
// (a tiny node script) via the opts.python / opts.script overrides,
// so no real Telegram login, Telethon, or stream.py is needed.
// Covers: preconditions (every missing piece named), crash-restart
// (max 3 restarts, then failed), and stop() killing the child.
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { streamDaemonPreconditions, startStreamDaemon, STREAM_DAEMON_MAX_RESTARTS } = require('../stream');

let pass = 0;
let fail = 0;
async function check(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`  ok - ${name}`);
  } catch (err) {
    fail++;
    console.log(`FAIL - ${name}: ${err.message}`);
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitFor(cond, timeoutMs, what) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (cond()) return;
    await sleep(25);
  }
  throw new Error(`timed out waiting for: ${what}`);
}

const tmp = os.tmpdir();
const stamp = Date.now();
const crashScript = path.join(tmp, `v5-daemon-crash-${stamp}.js`);
const aliveScript = path.join(tmp, `v5-daemon-alive-${stamp}.js`);
fs.writeFileSync(crashScript, "console.log('boom'); process.exit(1);\n");
fs.writeFileSync(aliveScript, "console.log('serving'); setInterval(() => {}, 1000);\n");

(async () => {
  await check('STREAM_DAEMON_MAX_RESTARTS is 3', () => {
    assert.strictEqual(STREAM_DAEMON_MAX_RESTARTS, 3);
  });

  await check('preconditions: all present -> ok', () => {
    const r = streamDaemonPreconditions({ telethon: true, loggedIn: true, sidecarExists: true });
    assert.strictEqual(r.ok, true);
  });

  await check('preconditions: missing sidecar names it', () => {
    const r = streamDaemonPreconditions({ telethon: true, loggedIn: true, sidecarExists: false });
    assert.strictEqual(r.ok, false);
    assert.ok(r.reason.includes('stream.py'), r.reason);
  });

  await check('preconditions: missing Telethon names it', () => {
    const r = streamDaemonPreconditions({ telethon: false, loggedIn: true, sidecarExists: true });
    assert.strictEqual(r.ok, false);
    assert.ok(r.reason.includes('Telethon'), r.reason);
  });

  await check('preconditions: missing session names it (no auto-login)', () => {
    const r = streamDaemonPreconditions({ telethon: true, loggedIn: false, sidecarExists: true });
    assert.strictEqual(r.ok, false);
    assert.ok(r.reason.includes('نشست'), r.reason);
  });

  await check('daemon: crashing sidecar restarts max 3 times, then failed', async () => {
    const logs = [];
    const h = startStreamDaemon({
      python: process.execPath,
      script: crashScript,
      maxRestarts: 2,
      restartDelayMs: 20,
      onLog: (line) => logs.push(line),
    });
    try {
      await waitFor(() => h.state === 'failed', 10000, 'state failed');
      assert.strictEqual(h.spawns, 3, `expected 1 + 2 restarts = 3 spawns, got ${h.spawns} (logs: ${logs.join(' | ')})`);
      assert.strictEqual(h.restarts, 2);
      assert.ok(logs.some((l) => l.includes('restart 2/2')), logs.join(' | '));
      assert.ok(logs.some((l) => l.includes('attempt 3')), logs.join(' | '));
    } finally {
      h.stop();
    }
  });

  await check('daemon: stop() kills a running child and never restarts it', async () => {
    const logs = [];
    const h = startStreamDaemon({
      python: process.execPath,
      script: aliveScript,
      maxRestarts: 3,
      restartDelayMs: 20,
      onLog: (line) => logs.push(line),
    });
    try {
      await waitFor(() => h.state === 'running', 10000, 'state running');
      const pid = h.pid;
      assert.ok(pid && pid > 0, `expected a live pid, got ${pid}`);
      const spawnsBefore = h.spawns;
      h.stop();
      await sleep(300);
      assert.strictEqual(h.state, 'stopped');
      assert.strictEqual(h.spawns, spawnsBefore, 'stop must not restart the daemon');
      let alive = true;
      try { process.kill(pid, 0); } catch (err) { if (err.code === 'ESRCH') alive = false; else throw err; }
      assert.strictEqual(alive, false, `child pid ${pid} is still alive after stop()`);
    } finally {
      h.stop();
    }
  });

  try { fs.unlinkSync(crashScript); } catch { /* ignore */ }
  try { fs.unlinkSync(aliveScript); } catch { /* ignore */ }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
