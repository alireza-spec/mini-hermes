// mocks.js — v5 test-mock gate for Mini-Hermes.
//
// The mock escape hatches (BROWSER_DRIVER=mock, STREAM_MOCK=1,
// GAME_SMOKE_MOCK=1, DEMUCS_MOCK=1) return FAKE success. A stray env
// var in production would silently fake verification — the exact
// failure the anti-fake rule exists to prevent. So every mock takes
// effect ONLY when BOTH its own var AND the explicit flag
// MINI_HERMES_TEST_MOCKS=1 are set. A mock var set WITHOUT the flag
// is ignored, and warnStrayMockVars() logs a loud warning about it
// at startup (server.js calls it once on boot).
//
// Tests set the flag alongside the mock vars (see test/v5-mocks.js).
// Nothing here reads secrets or touches the network.
'use strict';

// Mock vars and the value that arms each one. DEMUUCS_MOCK is a
// legacy typo alias for DEMUCS_MOCK (audio.js honoured it); it stays
// honoured here so nothing silently changes, still gated by the flag.
const MOCK_VARS = [
  { name: 'BROWSER_DRIVER', value: 'mock' },
  { name: 'STREAM_MOCK', value: '1' },
  { name: 'GAME_SMOKE_MOCK', value: '1' },
  { name: 'DEMUCS_MOCK', value: '1' },
  { name: 'DEMUUCS_MOCK', value: '1' },
  { name: 'SCORES_MOCK', value: 'slow' },
  { name: 'SCORES_MOCK', value: 'fail' },
];

const FLAG = 'MINI_HERMES_TEST_MOCKS';

function testMocksEnabled() {
  return process.env[FLAG] === '1';
}

// mockOn(varName, value='1') — true only when the flag AND the mock
// var are both set. This is the ONLY way a mock may activate.
function mockOn(varName, value = '1') {
  return testMocksEnabled() && process.env[varName] === value;
}

// strayMockVars() — mock vars that are set WITHOUT the flag: armed
// in the environment but ignored by the code. Empty when the flag
// is set (then the mocks are intentional) or when no mock var is set.
function strayMockVars() {
  if (testMocksEnabled()) return [];
  return MOCK_VARS
    .filter((v) => process.env[v.name] === v.value)
    .map((v) => v.name);
}

// warnStrayMockVars() — loud startup warning, returns the stray list.
// Call once at boot; harmless to call again (it just re-logs).
function warnStrayMockVars() {
  const strays = strayMockVars();
  for (const name of strays) {
    console.warn(
      `[mini-hermes] WARNING: ${name} is set but MINI_HERMES_TEST_MOCKS=1 is not — `
      + 'the mock is IGNORED and the real tool will run. '
      + 'Unset the mock var, or set MINI_HERMES_TEST_MOCKS=1 to use test mocks.',
    );
  }
  return strays;
}

module.exports = { FLAG, MOCK_VARS, testMocksEnabled, mockOn, strayMockVars, warnStrayMockVars };
