// test/v6.4-lanes.js — five more fallback lanes (user order 2026-12-02):
// Groq (new default model), FreeModel, LiteRouter, Gonka (key rotation),
// Inception mercury, OneAI. Stub-fetch tests for the lanes wired into
// aifallback.js, ai.js aiText() and the server.js chat path.
// No network: every fetch is an injected stub. No real key is used —
// the stub keys ('gsk-test', 'fm-test', ...) are fake test values,
// never real secrets.
// Chain order under test: Gemini -> MegaSeek -> TokenRouter -> Groq ->
// FreeModel -> LiteRouter -> Gonka -> OpenRouter -> Inception -> OneAI
// -> Pollinations.
// Run: node test/v6.4-lanes.js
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
  process.env.GONKA_API_KEY_2 = 'gonka-test-2';
  process.env.OPENROUTER_API_KEY = 'or-test';
  process.env.OPENROUTER_MODEL = 'or-model-test';
  process.env.INCEPTION_API_KEY = 'in-test';
  process.env.ONEAI_API_KEY = 'one-test';
}

(async () => {
  // --- chain order: all nine lanes in the user's order --------------
  await check('providers: full chain order MegaSeek->TokenRouter->Groq->FreeModel->LiteRouter->Gonka->OpenRouter->Inception->OneAI', async () => {
    cleanEnv();
    setAllKeys();
    const names = aifallback.providers().map((l) => l.name);
    assert.deepStrictEqual(names, ['megaseek', 'tokenrouter', 'groq', 'freemodel', 'literouter', 'gonka', 'openrouter', 'inception', 'oneai']);
    cleanEnv();
  });

  // --- Groq default model is gpt-oss-120b, never llama ---------------
  await check('groq: default model is openai/gpt-oss-120b (llama is dead on this key)', async () => {
    cleanEnv();
    process.env.GROQ_API_KEY = 'gsk-test';
    const lanes = aifallback.providers();
    assert.strictEqual(lanes.length, 1);
    assert.strictEqual(lanes[0].name, 'groq');
    assert.strictEqual(lanes[0].model, 'openai/gpt-oss-120b');
    assert.strictEqual(lanes[0].base, 'https://api.groq.com/openai/v1');
    cleanEnv();
  });

  // --- each new lane: URL / model / Bearer shape, key never in URL ---
  await check('lanes: FreeModel/LiteRouter/Gonka/Inception/OneAI call shape', async () => {
    cleanEnv();
    setAllKeys();
    const seen = {};
    const fetchImpl = stubFetch((url, opts) => {
      const body = JSON.parse(opts.body);
      const auth = (opts.headers && opts.headers.authorization) || '';
      assert.ok(auth.startsWith('Bearer '), `Bearer auth required: ${url}`);
      assert.ok(!url.includes('-test'), `key must never be in the URL: ${url}`);
      if (url.includes('freemodel.in')) { seen.freemodel = body.model; assert.strictEqual(body.model, 'claude-haiku-5.5'); }
      else if (url.includes('literouter.com')) { seen.literouter = body.model; assert.strictEqual(body.model, 'deepseek-v3.2:free'); }
      else if (url.includes('gonkarouter.io')) { seen.gonka = body.model; assert.strictEqual(body.model, 'deepseek-ai/DeepSeek-V4-Flash-0731'); }
      else if (url.includes('inceptionlabs.ai')) { seen.inception = body.model; assert.strictEqual(body.model, 'mercury-3'); }
      else if (url.includes('oneaiapikey.com')) { seen.oneai = body.model; assert.strictEqual(body.model, 'deepseek-deepseek-v4.1-flash:free'); }
      else if (url.includes('tokenrouter')) { seen.tokenrouter = true; return jsonBody({ error: { message: 'down' } }, 500); }
      else if (url.includes('megaseek.dev')) { seen.megaseek = true; return jsonBody({ error: { message: 'down' } }, 500); }
      else if (url.includes('groq')) { seen.groq = true; return jsonBody({ error: { message: 'down' } }, 500); }
      else if (url.includes('openrouter')) { seen.openrouter = true; return jsonBody({ error: { message: 'down' } }, 500); }
      else throw new Error(`unexpected fetch: ${url}`);
      return jsonBody({ choices: [{ message: { content: `answer from ${body.model}` } }] });
    });
    // MegaSeek + TokenRouter + Groq + OpenRouter fail; FreeModel answers first.
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.provider, 'freemodel');
    assert.strictEqual(seen.freemodel, 'claude-haiku-5.5');
    cleanEnv();
  });

  // --- 429 on an earlier lane falls through to the next --------------
  await check('lanes: 429 on Groq falls through to FreeModel', async () => {
    cleanEnv();
    process.env.GROQ_API_KEY = 'gsk-test';
    process.env.FREEMODEL_API_KEY = 'fm-test';
    const fetchImpl = stubFetch((url) => {
      if (url.includes('groq')) return jsonBody({ error: { message: 'rate limited' } }, 429);
      return jsonBody({ choices: [{ message: { content: 'freemodel here' } }] });
    });
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'freemodel here');
    assert.strictEqual(r.provider, 'freemodel');
    assert.ok(r.tried.join('؛ ').includes('groq'), `tried must name groq: ${r.tried}`);
    cleanEnv();
  });

  // --- missing key: lane skipped cleanly, env var named --------------
  await check('lanes: missing keys skip cleanly and name every env var', async () => {
    cleanEnv();
    const lanes = aifallback.providers();
    assert.strictEqual(lanes.length, 0);
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }]);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.missingKeys, true);
    for (const v of ['MEGASEEK_API_KEY', 'TOKENROUTER_API_KEY', 'GROQ_API_KEY', 'FREEMODEL_API_KEY', 'LITEROUTER_API_KEY', 'GONKA_API_KEY', 'OPENROUTER_API_KEY', 'INCEPTION_API_KEY', 'ONEAI_API_KEY']) {
      assert.ok(r.missing.includes(v), `missing must name ${v}: ${r.missing}`);
    }
    cleanEnv();
  });

  // --- Gonka rotates across keys on 401 ------------------------------
  await check('gonka: 401 on key 1 rotates to key 2 and answers', async () => {
    cleanEnv();
    process.env.GONKA_API_KEY = 'gonka-test-1';
    process.env.GONKA_API_KEY_2 = 'gonka-test-2';
    const auths = [];
    const fetchImpl = stubFetch((url, opts) => {
      auths.push((opts.headers && opts.headers.authorization) || '');
      if (auths.length === 1) return jsonBody({ error: { message: 'invalid key' } }, 401);
      return jsonBody({ choices: [{ message: { content: 'gonka via key 2' } }] });
    });
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'gonka via key 2');
    assert.strictEqual(r.provider, 'gonka');
    assert.strictEqual(r.keyIndex, 2);
    assert.deepStrictEqual(auths, ['Bearer gonka-test-1', 'Bearer gonka-test-2']);
    cleanEnv();
  });

  // --- Gonka does NOT rotate on 500 (lane failure, not a key failure) -
  await check('gonka: 500 does not burn the next key', async () => {
    cleanEnv();
    process.env.GONKA_API_KEY = 'gonka-test-1';
    process.env.GONKA_API_KEY_2 = 'gonka-test-2';
    let calls = 0;
    const fetchImpl = stubFetch(() => {
      calls += 1;
      return jsonBody({ error: { message: 'server down' } }, 500);
    });
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(calls, 1, 'a 500 must try only the first key');
    assert.ok(r.error.includes('gonka'));
    cleanEnv();
  });

  // --- FreeModel spare key rotates on 401 -----------------------------
  await check('freemodel: 401 on key 1 rotates to the spare key', async () => {
    cleanEnv();
    process.env.FREEMODEL_API_KEY = 'fm-test';
    process.env.FREEMODEL_API_KEY_2 = 'fm-test-2';
    const auths = [];
    const fetchImpl = stubFetch((url, opts) => {
      auths.push((opts.headers && opts.headers.authorization) || '');
      if (auths.length === 1) return jsonBody({ error: { message: 'invalid key' } }, 401);
      return jsonBody({ choices: [{ message: { content: 'freemodel via spare' } }] });
    });
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.provider, 'freemodel');
    assert.strictEqual(r.keyIndex, 2);
    cleanEnv();
  });

  // --- Inception: maxTokens floor 500 (Mercury reasoning) ------------
  await check('inception: probe-style maxTokens 10 is raised to the 500 floor', async () => {
    cleanEnv();
    process.env.INCEPTION_API_KEY = 'in-test';
    let sawMaxTokens = 0;
    const fetchImpl = stubFetch((url, opts) => {
      sawMaxTokens = JSON.parse(opts.body).max_tokens;
      return jsonBody({ choices: [{ message: { content: 'mercury here' } }] });
    });
    const p = aifallback.providers()[0];
    const r = await aifallback.callProvider(p, [{ role: 'user', content: 'pong' }], { fetchImpl, timeoutMs: 12000, maxTokens: 10 });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(sawMaxTokens, 500, 'Mercury needs 500 completion tokens or the reply is empty');
    cleanEnv();
  });

  // --- Inception never uses mercury-decide ---------------------------
  await check('inception: lane model is mercury-3, never mercury-decide', async () => {
    cleanEnv();
    process.env.INCEPTION_API_KEY = 'in-test';
    const p = aifallback.providers()[0];
    assert.strictEqual(p.model, 'mercury-3');
    cleanEnv();
  });

  // --- OneAI 429/models_busy falls through to Pollinations (aiText) --
  await check('aiText: OneAI 429 falls through to Pollinations, never crashes', async () => {
    cleanEnv();
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.ONEAI_API_KEY = 'one-test';
    const fetchImpl = stubFetch((url) => {
      if (url.includes('generativelanguage.googleapis.com')) return jsonBody({ error: { message: 'quota' } }, 429);
      if (url.includes('oneaiapikey.com')) return jsonBody({ error: { message: 'free_lane_busy' } }, 429);
      if (url.includes('text.pollinations.ai')) return textBody('poll text');
      throw new Error(`unexpected fetch: ${url}`);
    });
    const r = await ai.aiText([{ role: 'user', content: 'سلام' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'poll text');
    assert.strictEqual(r.lane, 'pollinations');
    cleanEnv();
  });

  // --- aiText: full chain falls through to the LAST lane (OneAI) -----
  await check('aiText: Gemini 429 falls through every lane to OneAI', async () => {
    cleanEnv();
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    setAllKeys();
    const fetchImpl = stubFetch((url) => {
      if (url.includes('generativelanguage.googleapis.com')) return jsonBody({ error: { message: 'quota' } }, 429);
      if (url.includes('oneaiapikey.com')) return jsonBody({ choices: [{ message: { content: 'oneai answered' } }] });
      return jsonBody({ error: { message: 'down' } }, 500);
    });
    const r = await ai.aiText([{ role: 'user', content: 'سلام' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'oneai answered');
    assert.strictEqual(r.lane, 'oneai');
    assert.strictEqual(r.fallback, true);
    cleanEnv();
  });

  // --- all lanes fail: error names every lane tried -------------------
  await check('lanes: all-lanes-fail error names every lane tried', async () => {
    cleanEnv();
    setAllKeys();
    const fetchImpl = stubFetch(() => jsonBody({ error: { message: 'down' } }, 500));
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, false);
    for (const name of ['megaseek', 'tokenrouter', 'groq', 'freemodel', 'literouter', 'gonka', 'openrouter', 'inception', 'oneai']) {
      assert.ok(r.error.includes(name), `error must name ${name}: ${r.error}`);
    }
    cleanEnv();
  });

  // --- keyStatus names all ten lanes (nine keyed + keyless BlockRun) --
  await check('keyStatus: all ten lanes reported with env vars', async () => {
    cleanEnv();
    const st = aifallback.keyStatus();
    assert.strictEqual(st.lanes.length, 10);
    const byProvider = {};
    for (const l of st.lanes) byProvider[l.provider] = l;
    assert.strictEqual(byProvider.MegaSeek.configured, false);
    assert.strictEqual(byProvider.MegaSeek.envVar, 'MEGASEEK_API_KEY');
    assert.strictEqual(byProvider.MegaSeek.model, 'deepseek-v4.1-flash');
    assert.ok(byProvider.MegaSeek.hint.includes('MEGASEEK_API_KEY'));
    assert.strictEqual(byProvider.FreeModel.configured, false);
    assert.ok(byProvider.Gonka.hint.includes('GONKA_API_KEY'));
    assert.ok(byProvider.Inception.hint.includes('INCEPTION_API_KEY'));
    assert.ok(byProvider.OneAI.hint.includes('ONEAI_API_KEY'));
    // BlockRun is keyless: configured always, no env var to name.
    assert.strictEqual(byProvider.BlockRun.configured, true);
    assert.strictEqual(byProvider.BlockRun.envVar, null);
    process.env.MEGASEEK_API_KEY = 'ms-test';
    process.env.GONKA_API_KEY = 'gonka-test-1';
    const st2 = aifallback.keyStatus();
    assert.strictEqual(st2.lanes.find((l) => l.provider === 'MegaSeek').configured, true);
    assert.strictEqual(st2.lanes.find((l) => l.provider === 'MegaSeek').model, 'deepseek-v4.1-flash');
    assert.strictEqual(st2.lanes.find((l) => l.provider === 'Gonka').configured, true);
    assert.strictEqual(st2.lanes.find((l) => l.provider === 'Gonka').model, 'deepseek-ai/DeepSeek-V4-Flash-0731');
    cleanEnv();
  });

  // --- guards: server.js probes lanes in parallel + quota text --------
  await check('guard: server.js probes fallback lanes in parallel, quota names TokenRouter', async () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    // Parallel: the keyed lanes are mapped into laneProbes and awaited
    // with one Promise.all (BlockRun is pushed into the same array).
    assert.ok(src.includes('Promise.all(laneProbes)'), 'probeFallbackLanes must probe lanes in parallel');
    assert.ok(src.includes("provider: 'blockrun'"), 'probeFallbackLanes must also probe BlockRun');
    assert.ok(src.includes('TokenRouter هم امتحان شدن'), 'quota text must still name TokenRouter as tried');
    assert.ok(src.includes('بقیه‌ی مسیرهای جایگزین'), 'quota text must cover the wider chain');
  });

  // --- guards: ai.js tries the fallback before Pollinations -----------
  await check('guard: ai.js tries aifallback before Pollinations', async () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'ai.js'), 'utf8');
    const body = src.slice(src.indexOf('async function aiText('));
    const fbAt = body.indexOf('aifallback.aiTextFallback(messages');
    const pollAt = body.indexOf('pollinationsText(messages');
    assert.ok(fbAt > 0 && pollAt > 0, 'both calls must exist in aiText()');
    assert.ok(fbAt < pollAt, 'fallback must come before Pollinations in aiText()');
  });

  restoreEnv();
  console.log(`\nv6.4-lanes: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
