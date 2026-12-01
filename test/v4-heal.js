// test/v4-heal.js — standalone OFFLINE tests for heal.js (v4 self-healing).
// Run:  node test/v4-heal.js        exit 0 = all pass, exit 1 = failure.
// No network, no secrets, no dependencies. Fast backoffs (1-5 ms).
'use strict';

const assert = require('node:assert');
const {
  withRetry, healTool, healService, classifyError, diagnoseAndReport, watchdog,
  recordDiagnosis, lastDiagnosis,
} = require('../heal.js');

let passed = 0;
const tests = [];
function test(name, fn) { tests.push([name, fn]); }

function httpErr(status) {
  const e = new Error(`Gemini HTTP ${status}`);
  e.status = status;
  return e;
}

// --- withRetry -------------------------------------------------------
test('withRetry: succeeds on 2nd attempt, attempts=2', async () => {
  let n = 0;
  const r = await withRetry(async () => {
    n++;
    if (n < 2) throw httpErr(500);
    return 'ok-value';
  }, { retries: 3, backoffMs: 1 });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.value, 'ok-value');
  assert.strictEqual(r.attempts, 2);
});

test('withRetry: gives up after N attempts, attempts counted', async () => {
  const r = await withRetry(async () => { throw httpErr(500); }, { retries: 2, backoffMs: 1 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.attempts, 3); // 1 first try + 2 retries
  assert.strictEqual(r.error.status, 500);
});

test('withRetry: does not retry a non-retryable error (401)', async () => {
  let n = 0;
  const r = await withRetry(async () => { n++; throw httpErr(401); }, { retries: 3, backoffMs: 1 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.attempts, 1);
  assert.strictEqual(n, 1);
});

test('withRetry: custom retryOn decides', async () => {
  let n = 0;
  const r = await withRetry(async () => { n++; throw new Error('boom'); },
    { retries: 5, backoffMs: 1, retryOn: () => n < 2 });
  assert.strictEqual(r.attempts, 2);
});

// --- healTool --------------------------------------------------------
test('healTool: already healthy, repaired=false', async () => {
  let installs = 0;
  const r = await healTool('ffmpeg', async () => true, async () => { installs++; });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.repaired, false);
  assert.strictEqual(installs, 0);
  assert.ok(r.detail.includes('ffmpeg'));
});

test('healTool: repairs via mock install, repaired=true', async () => {
  let healthy = false;
  const r = await healTool('Telethon',
    async () => { if (!healthy) throw new Error('No module named telethon'); return true; },
    async () => { healthy = true; });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.repaired, true);
  assert.ok(r.detail.includes('Telethon'));
});

test('healTool: reports honestly when install fails', async () => {
  const r = await healTool('py-tgcalls',
    async () => { throw new Error('No module named py_tgcalls'); },
    async () => { throw new Error('pip: network unreachable'); });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.repaired, false);
  assert.ok(r.detail.includes('py-tgcalls'));
  assert.ok(r.detail.includes('نصب'));
});

test('healTool: reports honestly when install "succeeds" but re-check still fails', async () => {
  const r = await healTool('python-pptx',
    async () => false,
    async () => { /* install claims success, tool still broken */ });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.repaired, false);
  assert.ok(r.detail.includes('python-pptx'));
});

// --- healService -----------------------------------------------------
test('healService: primary lane answers', async () => {
  const r = await healService('آب‌وهوا', async () => ({ temp: 13 }), []);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.lane, 'primary');
  assert.ok(r.detail.includes('مسیر اصلی'));
});

test('healService: falls through to the 2nd lane', async () => {
  const r = await healService('آب‌وهوا',
    async () => { throw new Error('Open-Meteo timeout'); },
    [
      { name: 'wttr.in', fn: async () => { throw new Error('wttr 503'); } },
      { name: 'OpenWeather', fn: async () => ({ temp: 14 }) },
    ]);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.lane, 'fallback:OpenWeather');
  assert.ok(r.detail.includes('OpenWeather'));
});

test('healService: all lanes fail, names the lanes tried', async () => {
  const r = await healService('TGJU',
    async () => { throw new Error('down'); },
    [{ name: 'lane-B', fn: async () => { throw new Error('down'); } }]);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.lane, null);
  assert.ok(r.detail.includes('TGJU'));
  assert.ok(r.detail.includes('lane-B'));
});

// --- classifyError ---------------------------------------------------
test('classifyError: HTTP 500 -> ai-500, retryable', () => {
  const c = classifyError(httpErr(500));
  assert.strictEqual(c.kind, 'ai-500');
  assert.strictEqual(c.retryable, true);
  assert.ok(c.userTextFa.includes('۵۰۰'));
});

test('classifyError: HTTP 429 -> ai-429, retryable', () => {
  const c = classifyError(httpErr(429));
  assert.strictEqual(c.kind, 'ai-429');
  assert.strictEqual(c.retryable, true);
  assert.ok(c.userTextFa.includes('۴۲۹'));
});

test('classifyError: HTTP 401 -> ai-auth, not retryable', () => {
  const c = classifyError(httpErr(401));
  assert.strictEqual(c.kind, 'ai-auth');
  assert.strictEqual(c.retryable, false);
});

test('classifyError: AbortError/timeout -> timeout, retryable', () => {
  const e = new Error('The operation was aborted');
  e.name = 'AbortError';
  const c = classifyError(e);
  assert.strictEqual(c.kind, 'timeout');
  assert.strictEqual(c.retryable, true);
  const c2 = classifyError(Object.assign(new Error('request timed out'), { code: 'ETIMEDOUT' }));
  assert.strictEqual(c2.kind, 'timeout');
});

test('classifyError: ENOENT -> tool-missing, names the tool', () => {
  const e = new Error('spawn ffmpeg ENOENT');
  e.code = 'ENOENT';
  const c = classifyError(e);
  assert.strictEqual(c.kind, 'tool-missing');
  assert.strictEqual(c.retryable, false);
  assert.ok(c.userTextFa.includes('ffmpeg'));
});

test('classifyError: 503 -> service-down; unknown error stays specific, never generic', () => {
  assert.strictEqual(classifyError(httpErr(503)).kind, 'service-down');
  const c = classifyError(new Error('weird thing broke'));
  assert.strictEqual(c.kind, 'unknown');
  assert.ok(c.userTextFa.includes('weird thing broke'));
  assert.ok(!c.userTextFa.includes('یه مشکلی پیش اومد'));
});

// --- diagnoseAndReport -----------------------------------------------
test('diagnoseAndReport: contains broken part, tried steps, needed input', () => {
  const text = diagnoseAndReport([
    { step: 'تماس با Gemini (مدل Flash)', ok: false, detail: 'خطای ۵۰۰' },
    { step: 'تلاش با مدل Lite', ok: false, detail: 'خطای ۴۲۹' },
    { step: 'بررسی اتصال شبکه', ok: true, detail: 'اتصال سالم است' },
  ], 'یک کلید تازهٔ Gemini لازم است.');
  assert.ok(text.includes('Gemini (مدل Flash)'), 'broken part named');
  assert.ok(text.includes('تلاش با مدل Lite'), 'tried step listed');
  assert.ok(text.includes('بررسی اتصال شبکه'), 'successful step listed');
  assert.ok(text.includes('کلید تازهٔ Gemini'), 'needed input named');
  assert.ok(text.includes('مشکل اینجاست'), 'broken section present');
  assert.ok(text.includes('خودم امتحان کردم'), 'tried section present');
  assert.ok(text.includes('چی از تو لازم دارم'), 'need section present');
});

// --- watchdog --------------------------------------------------------
test('watchdog: restarts a crashing task and succeeds, restarts counted', async () => {
  let n = 0;
  const r = await watchdog(async () => {
    n++;
    if (n < 2) throw new Error('crash');
    return 'alive';
  }, { maxRestarts: 3 });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.value, 'alive');
  assert.strictEqual(r.restarts, 1);
});

test('watchdog: gives up after maxRestarts', async () => {
  const r = await watchdog(async () => { throw new Error('always crashes'); }, { maxRestarts: 2 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.restarts, 2);
  assert.ok(r.error instanceof Error);
});

// --- recordDiagnosis / lastDiagnosis (v5 wiring) ---------------------
test('recordDiagnosis: stores the first line of the report as the summary', () => {
  const attempts = [
    { step: 'تماس با هوش مصنوعی (همهٔ مدل‌ها و کلیدها)', ok: false, detail: 'Gemini HTTP 500' },
    { step: 'تلاش دوباره با کلید دوم', ok: false, detail: 'Gemini HTTP 500' },
  ];
  const rec = recordDiagnosis(attempts, 'پیامت را دوباره بفرست.');
  assert.ok(rec.summary.startsWith('مشکل اینجاست:'), rec.summary);
  assert.ok(rec.summary.includes('تماس با هوش مصنوعی'), rec.summary);
  assert.ok(!rec.summary.includes('\n'), 'summary must be one line');
  assert.ok(typeof rec.at === 'number' && rec.at > 0);
  assert.strictEqual(lastDiagnosis(), rec);
});

test('recordDiagnosis: empty attempts still produce a report, never a crash', () => {
  const rec = recordDiagnosis([], 'بگو دقیقاً چه می‌خواستی.');
  assert.ok(rec.summary.length > 0);
  assert.strictEqual(lastDiagnosis(), rec);
});

// --- run -------------------------------------------------------------
(async () => {
  const failures = [];
  for (const [name, fn] of tests) {
    try {
      await fn();
      passed++;
      console.log(`PASS: ${name}`);
    } catch (err) {
      failures.push(name);
      console.log(`FAIL: ${name}\n  ${err.message}`);
    }
  }
  console.log(`\n${passed}/${tests.length} tests passed${failures.length ? ` — FAILED: ${failures.join('; ')}` : ''}`);
  process.exit(failures.length ? 1 : 0);
})();
