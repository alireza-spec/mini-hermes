// test/v6.4-tokenrouter.js — TokenRouter fallback lane (user order 2026-12-02).
// Stub-fetch tests for the TokenRouter lane wired into aifallback.js,
// ai.js aiText() and the server.js chat path (tryFallbackLanes).
// No network: every fetch is an injected stub. No real key is used —
// the stub key 'tr-test' is a fake test value, never a real secret.
// Chain order under test: Gemini -> TokenRouter -> Groq/OpenRouter ->
// Pollinations (last resort). Run: node test/v6.4-tokenrouter.js
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const aifallback = require('../aifallback');
const ai = require('../ai');

let pass = 0;
let fail = 0;
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { pass += 1; console.log(`ok - ${name}`); })
    .catch((err) => { fail += 1; console.log(`FAIL - ${name}: ${err.message}`); });
}

function stubFetch(handler) {
  return async (url, opts) => handler(String(url), opts || {});
}
function jsonBody(obj, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => obj, text: async () => JSON.stringify(obj) };
}
function textBody(text, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => { throw new Error('not json'); }, text: async () => text };
}

const ENV_VARS = ['TOKENROUTER_API_KEY', 'TOKENROUTER_MODEL', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'OPENROUTER_MODEL', 'GEMINI_API_KEY', 'GEMINI_API_KEY_2'];
const savedEnv = {};
for (const k of ENV_VARS) savedEnv[k] = process.env[k];
function cleanEnv() {
  for (const k of ENV_VARS) delete process.env[k];
}
function restoreEnv() {
  for (const k of ENV_VARS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
}

(async () => {
  // --- providers(): TokenRouter is first when its key is set ---------
  await check('providers: TokenRouter first with default model + base', async () => {
    cleanEnv();
    process.env.TOKENROUTER_API_KEY = 'tr-test';
    process.env.GROQ_API_KEY = 'gsk-test';
    const lanes = aifallback.providers();
    assert.strictEqual(lanes[0].name, 'tokenrouter');
    assert.strictEqual(lanes[0].model, 'deepseek/deepseek-v4.1-flash-1017-free');
    assert.strictEqual(lanes[0].base, 'https://api.tokenrouter.com/v1');
    assert.strictEqual(lanes[1].name, 'groq');
    cleanEnv();
  });

  // --- call shape: URL / model / Bearer header, key never in URL ----
  await check('tokenrouter: answers via /chat/completions with right shape', async () => {
    cleanEnv();
    process.env.TOKENROUTER_API_KEY = 'tr-test';
    let sawUrl = '';
    let sawAuth = '';
    const fetchImpl = stubFetch((url, opts) => {
      sawUrl = url;
      sawAuth = (opts.headers && opts.headers.authorization) || '';
      const body = JSON.parse(opts.body);
      assert.strictEqual(body.model, 'deepseek/deepseek-v4.1-flash-1017-free');
      assert.strictEqual(body.stream, false);
      assert.ok(!url.includes('tr-test'), 'key must never be in the URL');
      return jsonBody({ choices: [{ message: { content: 'سلام از توکن‌روتر' } }] });
    });
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'سلام از توکن‌روتر');
    assert.strictEqual(r.provider, 'tokenrouter');
    assert.strictEqual(sawUrl, 'https://api.tokenrouter.com/v1/chat/completions');
    assert.strictEqual(sawAuth, 'Bearer tr-test');
    cleanEnv();
  });

  // --- 429 on TokenRouter falls through to the next lane -------------
  await check('tokenrouter: 429 falls through to Groq', async () => {
    cleanEnv();
    process.env.TOKENROUTER_API_KEY = 'tr-test';
    process.env.GROQ_API_KEY = 'gsk-test';
    const fetchImpl = stubFetch((url) => {
      if (url.includes('tokenrouter')) return jsonBody({ error: { message: 'rate limited' } }, 429);
      return jsonBody({ choices: [{ message: { content: 'groq here' } }] });
    });
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'groq here');
    assert.strictEqual(r.provider, 'groq');
    assert.ok(r.tried.join('؛ ').includes('tokenrouter'), `tried must name tokenrouter: ${r.tried}`);
    cleanEnv();
  });

  // --- missing key: lane skipped cleanly, env var named -------------
  await check('tokenrouter: missing key skips the lane, names TOKENROUTER_API_KEY', async () => {
    cleanEnv();
    const lanes = aifallback.providers();
    assert.ok(!lanes.some((l) => l.name === 'tokenrouter'), 'no tokenrouter lane without a key');
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }]);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.missingKeys, true);
    assert.ok(r.missing.includes('TOKENROUTER_API_KEY'));
    assert.ok(r.error.includes('TOKENROUTER_API_KEY'));
    // Groq-only: TokenRouter stays out of the lane list.
    process.env.GROQ_API_KEY = 'gsk-test';
    assert.ok(!aifallback.providers().some((l) => l.name === 'tokenrouter'));
    cleanEnv();
  });

  // --- keyStatus names the TokenRouter lane --------------------------
  await check('keyStatus: TokenRouter lane reported, hint names the env var', async () => {
    cleanEnv();
    let st = aifallback.keyStatus();
    let tr = st.lanes.find((l) => l.provider === 'TokenRouter');
    assert.strictEqual(tr.configured, false);
    assert.ok(tr.hint.includes('TOKENROUTER_API_KEY'));
    process.env.TOKENROUTER_API_KEY = 'tr-test';
    st = aifallback.keyStatus();
    tr = st.lanes.find((l) => l.provider === 'TokenRouter');
    assert.strictEqual(tr.configured, true);
    assert.strictEqual(tr.model, 'deepseek/deepseek-v4.1-flash-1017-free');
    cleanEnv();
  });

  // --- ai.js: Gemini 429 falls through to TokenRouter ----------------
  await check('aiText: Gemini 429 falls through to TokenRouter', async () => {
    cleanEnv();
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.TOKENROUTER_API_KEY = 'tr-test';
    const fetchImpl = stubFetch((url) => {
      if (url.includes('generativelanguage.googleapis.com')) return jsonBody({ error: { message: 'quota' } }, 429);
      if (url.includes('tokenrouter')) return jsonBody({ choices: [{ message: { content: 'from tokenrouter' } }] });
      throw new Error(`unexpected fetch: ${url}`);
    });
    const r = await ai.aiText([{ role: 'user', content: 'سلام' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'from tokenrouter');
    assert.strictEqual(r.lane, 'tokenrouter');
    assert.strictEqual(r.fallback, true);
    cleanEnv();
  });

  // --- ai.js: TokenRouter failure falls through to Pollinations ------
  await check('aiText: TokenRouter failure falls through to Pollinations', async () => {
    cleanEnv();
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.TOKENROUTER_API_KEY = 'tr-test';
    const fetchImpl = stubFetch((url) => {
      if (url.includes('generativelanguage.googleapis.com')) return jsonBody({ error: { message: 'quota' } }, 429);
      if (url.includes('tokenrouter')) return jsonBody({ error: { message: 'down' } }, 500);
      if (url.includes('text.pollinations.ai')) return textBody('poll text');
      throw new Error(`unexpected fetch: ${url}`);
    });
    const r = await ai.aiText([{ role: 'user', content: 'سلام' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'poll text');
    assert.strictEqual(r.lane, 'pollinations');
    cleanEnv();
  });

  // --- ai.js: all lanes fail -> error names every lane tried ---------
  await check('aiText: all lanes fail names Gemini + TokenRouter + Pollinations', async () => {
    cleanEnv();
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.TOKENROUTER_API_KEY = 'tr-test';
    const fetchImpl = stubFetch((url) => {
      if (url.includes('generativelanguage.googleapis.com')) return jsonBody({ error: { message: 'quota' } }, 429);
      if (url.includes('tokenrouter')) return jsonBody({ error: { message: 'down' } }, 500);
      if (url.includes('text.pollinations.ai')) return textBody('err', 500);
      throw new Error(`unexpected fetch: ${url}`);
    });
    const r = await ai.aiText([{ role: 'user', content: 'سلام' }], { fetchImpl });
    assert.strictEqual(r.ok, false);
    assert.ok(r.error.includes('tokenrouter'), `error must name tokenrouter: ${r.error}`);
    assert.ok(r.error.includes('Pollinations'), `error must name Pollinations: ${r.error}`);
    cleanEnv();
  });

  // --- guards: server.js wires the fallback into the chat path ------
  await check('guard: server.js wires tryFallbackLanes into the chat path', async () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.ok(src.includes("require('./aifallback')"), 'server.js must require aifallback');
    assert.ok(src.includes('tryFallbackLanes(messages'), 'chat path must call tryFallbackLanes');
    assert.ok(src.includes('quotaExhaustedNoFallback'), 'no-fallback quota wording must exist');
    assert.ok(src.includes('TokenRouter هم امتحان شدن'), 'quota text must name TokenRouter as tried');
    assert.ok(src.includes('probeFallbackLanes()'), 'startup must probe the fallback lanes');
  });

  // --- guards: ai.js tries the fallback before Pollinations ----------
  await check('guard: ai.js tries aifallback before Pollinations', async () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'ai.js'), 'utf8');
    // Scope to the aiText() body: 'pollinationsText(messages' also
    // appears in the pollinationsText DEFINITION above it.
    const body = src.slice(src.indexOf('async function aiText('));
    const fbAt = body.indexOf('aifallback.aiTextFallback(messages');
    const pollAt = body.indexOf('pollinationsText(messages');
    assert.ok(fbAt > 0 && pollAt > 0, 'both calls must exist in aiText()');
    assert.ok(fbAt < pollAt, 'fallback must come before Pollinations in aiText()');
  });

  restoreEnv();
  console.log(`\nv6.4-tokenrouter: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
