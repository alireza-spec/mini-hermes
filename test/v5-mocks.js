// test/v5-mocks.js — v5 mock-gate tests (standalone, OFFLINE).
// Run: node test/v5-mocks.js (exit 0 = all pass).
// A mock var WITHOUT MINI_HERMES_TEST_MOCKS=1 must be IGNORED
// everywhere (browse / stream / games / audio); with the flag it
// must work exactly as before. warnStrayMockVars must name the
// strays loudly. No network, no secrets, no real browser needed.
'use strict';

const assert = require('node:assert');

const mocks = require('../mocks');
const stream = require('../stream');
const browse = require('../browse');
const games = require('../games');
const audio = require('../audio');

const MOCK_KEYS = ['MINI_HERMES_TEST_MOCKS', 'BROWSER_DRIVER', 'STREAM_MOCK', 'GAME_SMOKE_MOCK', 'DEMUCS_MOCK', 'DEMUUCS_MOCK'];

let pass = 0;
let fail = 0;
async function check(name, fn) {
  const saved = {};
  for (const k of MOCK_KEYS) saved[k] = process.env[k];
  for (const k of MOCK_KEYS) delete process.env[k];
  try {
    await fn();
    pass++;
    console.log(`  ok - ${name}`);
  } catch (err) {
    fail++;
    console.log(`FAIL - ${name}: ${err.message}`);
  } finally {
    for (const k of MOCK_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

(async () => {
  // --- the gate itself ------------------------------------------------
  await check('mockOn: STREAM_MOCK=1 alone does NOT arm the mock', () => {
    process.env.STREAM_MOCK = '1';
    assert.strictEqual(mocks.testMocksEnabled(), false);
    assert.strictEqual(mocks.mockOn('STREAM_MOCK'), false);
  });

  await check('mockOn: flag + STREAM_MOCK=1 arms the mock', () => {
    process.env.MINI_HERMES_TEST_MOCKS = '1';
    process.env.STREAM_MOCK = '1';
    assert.strictEqual(mocks.mockOn('STREAM_MOCK'), true);
  });

  await check('mockOn: flag alone (no mock var) arms nothing', () => {
    process.env.MINI_HERMES_TEST_MOCKS = '1';
    assert.strictEqual(mocks.mockOn('STREAM_MOCK'), false);
    assert.strictEqual(mocks.mockOn('BROWSER_DRIVER', 'mock'), false);
  });

  // --- stream ----------------------------------------------------------
  await check('stream.isMock: STREAM_MOCK=1 alone is ignored', () => {
    process.env.STREAM_MOCK = '1';
    assert.strictEqual(stream.isMock(), false);
    assert.notStrictEqual(stream.sidecarAvailable().driver, 'mock');
  });

  await check('stream.isMock: flag + STREAM_MOCK=1 enables the mock', () => {
    process.env.MINI_HERMES_TEST_MOCKS = '1';
    process.env.STREAM_MOCK = '1';
    assert.strictEqual(stream.isMock(), true);
    assert.strictEqual(stream.sidecarAvailable().driver, 'mock');
  });

  // --- browse ----------------------------------------------------------
  await check('browse: BROWSER_DRIVER=mock alone is ignored (never mock driver)', () => {
    process.env.BROWSER_DRIVER = 'mock';
    const a = browse.isBrowserAvailable();
    assert.notStrictEqual(a.driver, 'mock', JSON.stringify(a));
  });

  await check('browse: flag + BROWSER_DRIVER=mock enables the mock driver', () => {
    process.env.MINI_HERMES_TEST_MOCKS = '1';
    process.env.BROWSER_DRIVER = 'mock';
    const a = browse.isBrowserAvailable();
    assert.strictEqual(a.available, true);
    assert.strictEqual(a.driver, 'mock');
  });

  // --- games smoke test --------------------------------------------------
  await check('games.smokeTestPage: GAME_SMOKE_MOCK=1 alone is ignored (real path, fails honestly)', async () => {
    process.env.GAME_SMOKE_MOCK = '1';
    const r = await games.smokeTestPage('/tmp/does-not-exist-game.html', browse);
    assert.strictEqual(r.ok, false, `mock must not fake a pass, got ${JSON.stringify(r)}`);
    assert.notStrictEqual(r.mock, true);
  });

  await check('games.smokeTestPage: flag + GAME_SMOKE_MOCK=1 enables the mock pass', async () => {
    process.env.MINI_HERMES_TEST_MOCKS = '1';
    process.env.GAME_SMOKE_MOCK = '1';
    const r = await games.smokeTestPage('/tmp/does-not-exist-game.html', browse);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.mock, true);
  });

  // --- audio / Demucs ----------------------------------------------------
  await check('audio.demucsAvailable: DEMUCS_MOCK=1 alone is ignored (never mock driver)', async () => {
    process.env.DEMUCS_MOCK = '1';
    const a = await audio.demucsAvailable();
    assert.notStrictEqual(a.driver, 'mock', JSON.stringify(a));
  });

  await check('audio.demucsAvailable: flag + DEMUCS_MOCK=1 enables the mock driver', async () => {
    process.env.MINI_HERMES_TEST_MOCKS = '1';
    process.env.DEMUCS_MOCK = '1';
    const a = await audio.demucsAvailable();
    assert.strictEqual(a.available, true);
    assert.strictEqual(a.driver, 'mock');
  });

  await check('audio.demucsAvailable: flag + legacy DEMUUCS_MOCK=1 alias still works', async () => {
    process.env.MINI_HERMES_TEST_MOCKS = '1';
    process.env.DEMUUCS_MOCK = '1';
    const a = await audio.demucsAvailable();
    assert.strictEqual(a.driver, 'mock');
  });

  // --- stray-var warning ---------------------------------------------------
  await check('warnStrayMockVars: names every stray mock var, loudly', () => {
    process.env.STREAM_MOCK = '1';
    process.env.BROWSER_DRIVER = 'mock';
    const warned = [];
    const origWarn = console.warn;
    console.warn = (...args) => warned.push(args.join(' '));
    try {
      const strays = mocks.warnStrayMockVars();
      assert.deepStrictEqual(strays.sort(), ['BROWSER_DRIVER', 'STREAM_MOCK']);
      assert.ok(warned.length >= 2, `expected loud warnings, got ${warned.length}`);
      assert.ok(warned.every((w) => w.includes('MINI_HERMES_TEST_MOCKS')), warned.join(' | '));
    } finally {
      console.warn = origWarn;
    }
  });

  await check('warnStrayMockVars: silent when the flag is set (mocks intentional)', () => {
    process.env.MINI_HERMES_TEST_MOCKS = '1';
    process.env.STREAM_MOCK = '1';
    const warned = [];
    const origWarn = console.warn;
    console.warn = (...args) => warned.push(args.join(' '));
    try {
      assert.deepStrictEqual(mocks.warnStrayMockVars(), []);
      assert.strictEqual(warned.length, 0);
    } finally {
      console.warn = origWarn;
    }
  });

  await check('warnStrayMockVars: silent when no mock var is set', () => {
    assert.deepStrictEqual(mocks.warnStrayMockVars(), []);
  });

  await sleep(0);
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
