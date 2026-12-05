// test/v6.4-megaseek.js — MegaSeek FIRST fallback lane after Gemini
// (user order 2026-12-05; chain from the main chat: Gemini →
// MegaSeek → Groq → OpenRouter → Gonka) + OpenRouter lane activation
// check. Stub-fetch tests for the lane wired into aifallback.js,
// ai.js aiText() and the server.js chat path (tryFallbackLanes +
// probeFallbackLanes, both driven by providers()).
// No network: every fetch is an injected stub. No real key is used —
// the stub keys ('ms-test', 'tr-test', ...) are fake test values,
// never real secrets. Live proof comes from the codespace startup
// probe at the next start, where the secrets are injected.
// Chain order under test: Gemini -> MegaSeek -> TokenRouter -> Groq ->
// FreeModel -> LiteRouter -> Gonka -> OpenRouter -> Inception -> OneAI
// -> Pollinations -> BlockRun.
// Run: node test/v6.4-megaseek.js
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

const ENV_VARS = [
  'MEGASEEK_API_KEY', 'MEGASEEK_MODEL',
  'TOKENROUTER_API_KEY', 'TOKENROUTER_MODEL',
  'GROQ_API_KEY', 'GROQ_MODEL',
  'FREEMODEL_API_KEY', 'FREEMODEL_API_KEY_2', 'FREEMODEL_MODEL',
  'LITEROUTER_API_KEY', 'LITEROUTER_MODEL',
  'GONKA_API_KEY', 'GONKA_API_KEY_2', 'GONKA_API_KEY_3', 'GONKA_API_KEY_4', 'GONKA_API_KEY_5', 'GONKA_MODEL',
  'OPENROUTER_API_KEY', 'OPENROUTER_MODEL',
  'INCEPTION_API_KEY', 'INCEPTION_MODEL',
  'ONEAI_API_KEY', 'ONEAI_MODEL',
  'GEMINI_API_KEY', 'GEMINI_API_KEY_2',
];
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
function setAllKeys() {
  process.env.MEGASEEK_API_KEY = 'ms-test';
  process.env.TOKENROUTER_API_KEY = 'tr-test';
  process.env.GROQ_API_KEY = 'gsk-test';
  process.env.FREEMODEL_API_KEY = 'fm-test';
  process.env.LITEROUTER_API_KEY = 'lr-test';
  process.env.GONKA_API_KEY = 'gonka-test-1';
  process.env.OPENROUTER_API_KEY = 'or-test';
  process.env.OPENROUTER_MODEL = 'or-model-test';
  process.env.INCEPTION_API_KEY = 'in-test';
  process.env.ONEAI_API_KEY = 'one-test';
}

(async () => {
  // --- position: FIRST after Gemini, before TokenRouter -------------
  await check('megaseek: first lane after Gemini, before TokenRouter', async () => {
    cleanEnv();
    setAllKeys();
    const names = aifallback.providers().map((l) => l.name);
    assert.deepStrictEqual(names, ['megaseek', 'tokenrouter', 'groq', 'freemodel', 'literouter', 'gonka', 'openrouter', 'inception', 'oneai']);
    assert.strictEqual(names[0], 'megaseek');
    assert.strictEqual(names[1], 'tokenrouter');
    cleanEnv();
  });

  // --- model / base / env var ----------------------------------------
  await check('megaseek: model deepseek-v4.1-flash, base api.megaseek.dev/v1', async () => {
    cleanEnv();
    process.env.MEGASEEK_API_KEY = 'ms-test';
    const lanes = aifallback.providers();
    assert.strictEqual(lanes.length, 1);
    assert.strictEqual(lanes[0].name, 'megaseek');
    assert.strictEqual(lanes[0].model, 'deepseek-v4.1-flash');
    assert.strictEqual(lanes[0].base, 'https://api.megaseek.dev/v1');
    assert.strictEqual(lanes[0].minTimeoutMs, 30000, 'slow lane floor, like the other DeepSeek lanes');
    assert.strictEqual(aifallback.MEGASEEK_BASE, 'https://api.megaseek.dev/v1');
    assert.strictEqual(aifallback.MEGASEEK_DEFAULT_MODEL, 'deepseek-v4.1-flash');
    cleanEnv();
  });

  // --- MEGASEEK_MODEL override (const is read at require time, so
  // the check re-requires the module with the env var set) ----------
  await check('megaseek: MEGASEEK_MODEL overrides the default model', async () => {
    cleanEnv();
    process.env.MEGASEEK_API_KEY = 'ms-test';
    process.env.MEGASEEK_MODEL = 'deepseek-v4.1-flash-override';
    delete require.cache[require.resolve('../aifallback')];
    const fresh = require('../aifallback');
    const lanes = fresh.providers();
    assert.strictEqual(lanes[0].model, 'deepseek-v4.1-flash-override');
    delete require.cache[require.resolve('../aifallback')];
    cleanEnv();
  });

  // --- Bearer auth IS sent; key never in the URL ---------------------
  await check('megaseek: Bearer auth sent, key never in the URL', async () => {
    cleanEnv();
    process.env.MEGASEEK_API_KEY = 'ms-test';
    let sawUrl = '';
    let sawAuth = '';
    const fetchImpl = stubFetch((url, opts) => {
      sawUrl = url;
      sawAuth = (opts.headers && opts.headers.authorization) || '';
      const body = JSON.parse(opts.body);
      assert.strictEqual(body.model, 'deepseek-v4.1-flash');
      assert.strictEqual(body.stream, false);
      return jsonBody({ choices: [{ message: { content: 'megaseek here' } }] });
    });
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'megaseek here');
    assert.strictEqual(r.provider, 'megaseek');
    assert.strictEqual(sawUrl, 'https://api.megaseek.dev/v1/chat/completions', sawUrl);
    assert.strictEqual(sawAuth, 'Bearer ms-test');
    assert.ok(!sawUrl.includes('ms-test'), 'key must never be in the URL');
    cleanEnv();
  });

  // --- 401/402/403/429 each fall through to the next lane ------------
  for (const status of [401, 402, 403, 429]) {
    await check(`megaseek: HTTP ${status} falls through to TokenRouter`, async () => {
      cleanEnv();
      process.env.MEGASEEK_API_KEY = 'ms-test';
      process.env.TOKENROUTER_API_KEY = 'tr-test';
      const fetchImpl = stubFetch((url) => {
        if (url.includes('megaseek.dev')) return jsonBody({ error: { message: 'lane failed' } }, status);
        return jsonBody({ choices: [{ message: { content: 'tokenrouter here' } }] });
      });
      const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }], { fetchImpl });
      assert.strictEqual(r.ok, true);
      assert.strictEqual(r.text, 'tokenrouter here');
      assert.strictEqual(r.provider, 'tokenrouter');
      assert.ok(r.tried.join('؛ ').includes('megaseek'), `tried must name megaseek: ${r.tried}`);
      cleanEnv();
    });
  }

  // --- skipped cleanly without the key; missing names the env var ----
  await check('megaseek: skipped cleanly without the key, missing names MEGASEEK_API_KEY', async () => {
    cleanEnv();
    const lanes = aifallback.providers();
    assert.strictEqual(lanes.length, 0);
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }]);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.missingKeys, true);
    assert.ok(r.missing.includes('MEGASEEK_API_KEY'), `missing must name MEGASEEK_API_KEY: ${r.missing}`);
    const st = aifallback.keyStatus();
    const ms = st.lanes.find((l) => l.provider === 'MegaSeek');
    assert.ok(ms, 'keyStatus must list MegaSeek');
    assert.strictEqual(ms.configured, false);
    assert.strictEqual(ms.envVar, 'MEGASEEK_API_KEY');
    assert.strictEqual(ms.model, 'deepseek-v4.1-flash');
    assert.ok(ms.hint.includes('MEGASEEK_API_KEY'));
    cleanEnv();
  });

  // --- keyStatus: MegaSeek configured when the key is set ------------
  await check('megaseek: keyStatus reports MegaSeek configured with the key set', async () => {
    cleanEnv();
    process.env.MEGASEEK_API_KEY = 'ms-test';
    const st = aifallback.keyStatus();
    assert.strictEqual(st.lanes.length, 10, 'nine keyed lanes + keyless BlockRun');
    const ms = st.lanes.find((l) => l.provider === 'MegaSeek');
    assert.strictEqual(ms.configured, true);
    assert.strictEqual(ms.model, 'deepseek-v4.1-flash');
    assert.strictEqual(st.lanes[0].provider, 'MegaSeek', 'MegaSeek is first in keyStatus, matching the chain');
    cleanEnv();
  });

  // --- aiText: Gemini 429 falls through to MegaSeek ------------------
  await check('aiText: Gemini 429 falls through to MegaSeek', async () => {
    cleanEnv();
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.MEGASEEK_API_KEY = 'ms-test';
    const fetchImpl = stubFetch((url) => {
      if (url.includes('generativelanguage.googleapis.com')) return jsonBody({ error: { message: 'quota' } }, 429);
      if (url.includes('megaseek.dev')) return jsonBody({ choices: [{ message: { content: 'megaseek answered' } }] });
      throw new Error(`unexpected fetch: ${url}`);
    });
    const r = await ai.aiText([{ role: 'user', content: 'سلام' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'megaseek answered');
    assert.strictEqual(r.lane, 'megaseek');
    assert.strictEqual(r.fallback, true);
    cleanEnv();
  });

  // --- OpenRouter: configured only with key AND model ----------------
  await check('openrouter: configured with key + model, skipped otherwise', async () => {
    cleanEnv();
    // Key + model -> lane present with the named model.
    process.env.OPENROUTER_API_KEY = 'sk-or-test';
    process.env.OPENROUTER_MODEL = 'or-model-test';
    let names = aifallback.providers().map((l) => l.name);
    assert.ok(names.includes('openrouter'), 'key + model must include the lane');
    const or = aifallback.providers().find((l) => l.name === 'openrouter');
    assert.strictEqual(or.model, 'or-model-test');
    assert.strictEqual(or.base, 'https://openrouter.ai/api/v1');
    // Key without model -> skipped honestly (no invented model id).
    delete process.env.OPENROUTER_MODEL;
    names = aifallback.providers().map((l) => l.name);
    assert.ok(!names.includes('openrouter'), 'key without model must NOT include the lane');
    const st = aifallback.keyStatus();
    const orSt = st.lanes.find((l) => l.provider === 'OpenRouter');
    assert.strictEqual(orSt.configured, false);
    assert.ok(orSt.hint.includes('OPENROUTER_MODEL'));
    // No key at all -> skipped.
    delete process.env.OPENROUTER_API_KEY;
    names = aifallback.providers().map((l) => l.name);
    assert.ok(!names.includes('openrouter'), 'no key must NOT include the lane');
    cleanEnv();
  });

  // --- OpenRouter key without model: missing names OPENROUTER_MODEL --
  await check('openrouter: key without model reports OPENROUTER_MODEL missing', async () => {
    cleanEnv();
    process.env.OPENROUTER_API_KEY = 'sk-or-test';
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }]);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.missingKeys, true);
    assert.ok(r.missing.includes('OPENROUTER_MODEL'), `missing must name OPENROUTER_MODEL: ${r.missing}`);
    cleanEnv();
  });

  // --- guards: probe + try wiring pick MegaSeek up via providers() ---
  await check('guard: server.js probes MegaSeek via providers() and tries it first', async () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const probeFn = src.slice(src.indexOf('async function probeFallbackLanes()'));
    assert.ok(probeFn.includes('aifallback.providers()'), 'probeFallbackLanes must enumerate providers() — MegaSeek is probed automatically');
    assert.ok(src.includes('Order: MegaSeek →'), 'tryFallbackLanes comment must name MegaSeek first');
    // Failover-speed bounds (aef2171e) must not be reverted by this pass.
    assert.ok(src.includes('const FIRST_BYTE_MS = 5000'), 'FIRST_BYTE_MS must stay 5000');
    assert.ok(src.includes('const CALL_BUDGET_MS = 10000'), 'CALL_BUDGET_MS must stay 10000');
    assert.ok(src.includes('tryFallbackLanes(messages, { timeoutMs: 30000 })'), 'chat-path fallback cap must stay 30000');
  });

  // --- guards: ai.js tries the fallback before Pollinations ----------
  await check('guard: ai.js tries aifallback (MegaSeek first) before Pollinations', async () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'ai.js'), 'utf8');
    const body = src.slice(src.indexOf('async function aiText('));
    const fbAt = body.indexOf('aifallback.aiTextFallback(messages');
    const pollAt = body.indexOf('pollinationsText(messages');
    assert.ok(fbAt > 0 && pollAt > 0, 'both calls must exist in aiText()');
    assert.ok(fbAt < pollAt, 'fallback must come before Pollinations in aiText()');
    assert.ok(body.includes('MegaSeek first'), 'aiText comment must name MegaSeek first');
  });

  restoreEnv();
  console.log(`\nv6.4-megaseek: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
