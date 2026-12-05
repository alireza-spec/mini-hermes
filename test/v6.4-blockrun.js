// test/v6.4-blockrun.js — BlockRun keyless LAST fallback lane (user
// order 2026-12-02): after Pollinations, no key, no wallet, no
// signup. Stub-fetch tests for the lane wired into aifallback.js
// (blockrunText), ai.js aiText() and the server.js chat path
// (tryFallbackLanes + probeFallbackLanes).
// No network: every fetch is an injected stub. No key is used —
// BlockRun sends NO Authorization header at all.
// Chain order under test: Gemini -> MegaSeek -> TokenRouter -> Groq ->
// FreeModel -> LiteRouter -> Gonka -> OpenRouter -> Inception -> OneAI ->
// Pollinations -> BlockRun.
// Run: node test/v6.4-blockrun.js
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
  aifallback.resetBlockrunModelCache();
}
function restoreEnv() {
  for (const k of ENV_VARS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  aifallback.resetBlockrunModelCache();
}
function setAllKeys() {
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

// A /models payload shaped like the live one (2026-12-02): pricing
// { input, output } per model; free = both 0.
function modelsPayload() {
  return {
    object: 'list',
    data: [
      { id: 'nvidia/nemotron-3-ultra-550b', pricing: { input: 0, output: 0 } },
      { id: 'nvidia/nemotron-3.5-bolt', pricing: { input: 0, output: 0 } },
      { id: 'openai/gpt-6.2-astra', pricing: { input: 8, output: 40 } },
      { id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', pricing: { input: 0, output: 0 } },
      { id: 'nvidia/muse-glimmer-30b', pricing: { input: 0, output: 0 } },
      { id: 'half-free/model', pricing: { input: 0, output: 5 } },
      { id: 'no-pricing/model' },
      { id: 'nvidia/minimax-m3.1-flash', pricing: { input: 0, output: 0 } },
      { id: 'nvidia/nemotron-3.5-lightning', pricing: { input: 0, output: 0 } },
      { id: 'nvidia/nemotron-3-super-120b', pricing: { input: 0, output: 0 } },
    ],
  };
}

(async () => {
  // --- no Authorization header, ever ----------------------------------
  await check('blockrun: no Authorization header on /models or chat calls', async () => {
    cleanEnv();
    const seen = [];
    const fetchImpl = stubFetch((url, opts) => {
      seen.push(url);
      assert.ok(!opts.headers || !('authorization' in opts.headers), `BlockRun must send NO Authorization header: ${url}`);
      assert.ok(!JSON.stringify(opts.headers || {}).toLowerCase().includes('bearer'), `no Bearer anywhere: ${url}`);
      if (url.includes('/models')) return jsonBody(modelsPayload());
      return jsonBody({ choices: [{ message: { content: 'bolt here' } }], model: 'nvidia/nemotron-3.5-bolt' });
    });
    const r = await aifallback.blockrunText([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'bolt here');
    assert.ok(seen.some((u) => u.includes('/models')), 'must fetch /models first');
    assert.ok(seen.some((u) => u.includes('/chat/completions')), 'must call chat/completions');
    cleanEnv();
  });

  // --- /models free filter + preference ordering ----------------------
  await check('blockrun: /models free filter (both prices 0) + preference order', async () => {
    cleanEnv();
    const chatModels = [];
    const fetchImpl = stubFetch((url, opts) => {
      if (url.includes('/models')) return jsonBody(modelsPayload());
      chatModels.push(JSON.parse(opts.body).model);
      return jsonBody({ choices: [{ message: { content: 'answer' } }], model: JSON.parse(opts.body).model });
    });
    const models = await aifallback.blockrunModels(fetchImpl);
    assert.deepStrictEqual(models, [
      'nvidia/nemotron-3.5-bolt',
      'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
      'nvidia/nemotron-3-ultra-550b',
      'nvidia/muse-glimmer-30b',
      'nvidia/minimax-m3.1-flash',
      'nvidia/nemotron-3.5-lightning',
      'nvidia/nemotron-3-super-120b',
    ]);
    const r = await aifallback.blockrunText([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(chatModels[0], 'nvidia/nemotron-3.5-bolt', 'Bolt is first in preference order');
    assert.ok(!chatModels.includes('openai/gpt-6.2-astra'), 'paid model must never be tried');
    assert.ok(!chatModels.includes('half-free/model'), 'half-free model must never be tried');
    assert.ok(!chatModels.includes('no-pricing/model'), 'model with no pricing must never be tried');
    cleanEnv();
  });

  // --- /models fetch fails -> preference list fallback ----------------
  await check('blockrun: /models failure falls back to the preference list', async () => {
    cleanEnv();
    const chatModels = [];
    const fetchImpl = stubFetch((url, opts) => {
      if (url.includes('/models')) return jsonBody({ error: { message: 'down' } }, 500);
      chatModels.push(JSON.parse(opts.body).model);
      return jsonBody({ choices: [{ message: { content: 'fallback answer' } }], model: JSON.parse(opts.body).model });
    });
    const models = await aifallback.blockrunModels(fetchImpl);
    assert.deepStrictEqual(models, aifallback.BLOCKRUN_PREFERENCE);
    const r = await aifallback.blockrunText([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'fallback answer');
    assert.strictEqual(chatModels[0], 'nvidia/nemotron-3.5-bolt');
    cleanEnv();
  });

  // --- FREE_MODEL_FAILED: retry same model once, then next model ------
  await check('blockrun: FREE_MODEL_FAILED retries the same model once, then moves on', async () => {
    cleanEnv();
    const calls = [];
    const fetchImpl = stubFetch((url, opts) => {
      if (url.includes('/models')) return jsonBody(modelsPayload());
      const model = JSON.parse(opts.body).model;
      calls.push(model);
      if (model === 'nvidia/nemotron-3.5-bolt') {
        return jsonBody({ error: { code: 'FREE_MODEL_FAILED', message: 'capacity exhausted' } }, 503);
      }
      return jsonBody({ choices: [{ message: { content: 'nano here' } }], model });
    });
    const r = await aifallback.blockrunText([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'nano here');
    assert.strictEqual(r.model, 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning');
    assert.deepStrictEqual(calls, [
      'nvidia/nemotron-3.5-bolt',
      'nvidia/nemotron-3.5-bolt',
      'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    ]);
    cleanEnv();
  });

  // --- 200 with a different model field is accepted -------------------
  await check('blockrun: 200 with a substituted model field is accepted', async () => {
    cleanEnv();
    const fetchImpl = stubFetch((url) => {
      if (url.includes('/models')) return jsonBody(modelsPayload());
      return jsonBody({ choices: [{ message: { content: 'substituted answer' } }], model: 'nvidia/nemotron-3-super-120b' });
    });
    const r = await aifallback.blockrunText([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'substituted answer');
    assert.strictEqual(r.model, 'nvidia/nemotron-3-super-120b', 'the model that actually answered is reported');
    assert.strictEqual(r.requestedModel, 'nvidia/nemotron-3.5-bolt');
    cleanEnv();
  });

  // --- 429: back off, no retry, no next model -------------------------
  await check('blockrun: 429 is not retried and does not move to the next model', async () => {
    cleanEnv();
    let calls = 0;
    const fetchImpl = stubFetch((url) => {
      if (url.includes('/models')) return jsonBody(modelsPayload());
      calls += 1;
      return jsonBody({ error: { message: 'rate limited' } }, 429);
    });
    const r = await aifallback.blockrunText([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(calls, 1, 'a 429 must try exactly once, total');
    assert.ok(r.error.includes('429'), `error must name the 429: ${r.error}`);
    cleanEnv();
  });

  // --- reasoning models get the large max_tokens ----------------------
  await check('blockrun: reasoning models get max_tokens 1024, never a small cap', async () => {
    cleanEnv();
    let sawMaxTokens = 0;
    const fetchImpl = stubFetch((url, opts) => {
      if (url.includes('/models')) return jsonBody(modelsPayload());
      sawMaxTokens = JSON.parse(opts.body).max_tokens;
      return jsonBody({ choices: [{ message: { content: 'nano here' } }], model: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning' });
    });
    const r = await aifallback.blockrunText(
      [{ role: 'user', content: 'hi' }],
      { fetchImpl, models: ['nvidia/nemotron-3-nano-omni-30b-a3b-reasoning'], maxTokens: 10 },
    );
    assert.strictEqual(r.ok, true);
    assert.ok(sawMaxTokens >= 1024, `max_tokens must be >= 1024, got ${sawMaxTokens}`);
    cleanEnv();
  });

  // --- empty reply moves to the next model ----------------------------
  await check('blockrun: empty reply moves to the next model', async () => {
    cleanEnv();
    const calls = [];
    const fetchImpl = stubFetch((url, opts) => {
      if (url.includes('/models')) return jsonBody(modelsPayload());
      const model = JSON.parse(opts.body).model;
      calls.push(model);
      if (model === 'nvidia/nemotron-3.5-bolt') {
        return jsonBody({ choices: [{ message: { content: '   ' } }], model });
      }
      return jsonBody({ choices: [{ message: { content: 'nano here' } }], model });
    });
    const r = await aifallback.blockrunText([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'nano here');
    assert.deepStrictEqual(calls, ['nvidia/nemotron-3.5-bolt', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning']);
    cleanEnv();
  });

  // --- FREE_MODEL_FAILED on every model -> honest failure --------------
  await check('blockrun: FREE_MODEL_FAILED on every model fails honestly', async () => {
    cleanEnv();
    const fetchImpl = stubFetch((url) => {
      if (url.includes('/models')) return jsonBody(modelsPayload());
      return jsonBody({ error: { code: 'FREE_MODEL_FAILED', message: 'capacity exhausted' } }, 503);
    });
    const r = await aifallback.blockrunText([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, false);
    assert.ok(r.error.includes('BlockRun'), `error must name BlockRun: ${r.error}`);
    assert.strictEqual(r.triedModels.length, 7, 'all seven free models must be tried');
    cleanEnv();
  });

  // --- no key needed: configured without any env var ------------------
  await check('blockrun: needs no key — configured with zero env vars set', async () => {
    cleanEnv();
    const st = aifallback.keyStatus();
    const br = st.lanes.find((l) => l.provider === 'BlockRun');
    assert.ok(br, 'keyStatus must list BlockRun');
    assert.strictEqual(br.configured, true);
    assert.strictEqual(br.envVar, null);
    assert.strictEqual(aifallback.providers().find((l) => l.name === 'blockrun'), undefined, 'providers() lists only keyed lanes');
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }]);
    assert.strictEqual(r.missingKeys, true);
    assert.ok(!r.missing.join(' ').includes('BLOCKRUN'), `missing keys must never name a BlockRun var: ${r.missing}`);
    const fetchImpl = stubFetch((url) => {
      if (url.includes('/models')) return jsonBody(modelsPayload());
      return jsonBody({ choices: [{ message: { content: 'bolt here' } }], model: 'nvidia/nemotron-3.5-bolt' });
    });
    const br2 = await aifallback.blockrunText([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(br2.ok, true);
    cleanEnv();
  });

  // --- probe mode: one model, one attempt -----------------------------
  await check('blockrun: probe mode tries one model once', async () => {
    cleanEnv();
    let calls = 0;
    const fetchImpl = stubFetch((url) => {
      if (url.includes('/models')) return jsonBody(modelsPayload());
      calls += 1;
      return jsonBody({ error: { code: 'FREE_MODEL_FAILED', message: 'capacity exhausted' } }, 503);
    });
    const r = await aifallback.blockrunText([{ role: 'user', content: 'pong' }], { fetchImpl, timeoutMs: 12000, probe: true });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(calls, 1, 'probe mode must not retry or move to the next model');
    assert.deepStrictEqual(r.triedModels, ['nvidia/nemotron-3.5-bolt']);
    cleanEnv();
  });

  // --- chain order: aiText falls through EVERYTHING to BlockRun -------
  await check('aiText: Gemini 429 falls through every lane + Pollinations to BlockRun', async () => {
    cleanEnv();
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    setAllKeys();
    const order = [];
    const fetchImpl = stubFetch((url) => {
      if (url.includes('generativelanguage.googleapis.com')) { order.push('gemini'); return jsonBody({ error: { message: 'quota' } }, 429); }
      if (url.includes('blockrun.ai/models')) { order.push('blockrun-models'); return jsonBody(modelsPayload()); }
      if (url.includes('blockrun.ai')) { order.push('blockrun'); return jsonBody({ choices: [{ message: { content: 'bolt answered' } }], model: 'nvidia/nemotron-3.5-bolt' }); }
      if (url.includes('text.pollinations.ai')) { order.push('pollinations'); return textBody('', 503); }
      order.push('keyed-lane');
      return jsonBody({ error: { message: 'down' } }, 500);
    });
    const r = await ai.aiText([{ role: 'user', content: 'سلام' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'bolt answered');
    assert.strictEqual(r.lane, 'blockrun');
    assert.strictEqual(r.fallback, true);
    assert.ok(order.indexOf('pollinations') < order.indexOf('blockrun'), `Pollinations must come before BlockRun: ${order}`);
    assert.ok(order.indexOf('blockrun-models') < order.indexOf('blockrun'), 'models list must be fetched before the chat call');
    cleanEnv();
  });

  // --- chain order: all lanes fail -> error names BlockRun ------------
  await check('aiText: all lanes fail -> error names BlockRun after Pollinations', async () => {
    cleanEnv();
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    setAllKeys();
    const fetchImpl = stubFetch((url) => {
      if (url.includes('generativelanguage.googleapis.com')) return jsonBody({ error: { message: 'quota' } }, 429);
      if (url.includes('blockrun.ai/models')) return jsonBody(modelsPayload());
      if (url.includes('blockrun.ai')) return jsonBody({ error: { code: 'FREE_MODEL_FAILED', message: 'capacity exhausted' } }, 503);
      if (url.includes('text.pollinations.ai')) return textBody('', 503);
      return jsonBody({ error: { message: 'down' } }, 500);
    });
    const r = await ai.aiText([{ role: 'user', content: 'سلام' }], { fetchImpl });
    assert.strictEqual(r.ok, false);
    assert.ok(r.error.includes('BlockRun'), `final error must name BlockRun: ${r.error}`);
    assert.ok(r.error.indexOf('Pollinations') < r.error.indexOf('BlockRun'), 'Pollinations must be named before BlockRun');
    cleanEnv();
  });

  // --- guards: server.js probes BlockRun + tries it after Pollinations
  await check('guard: server.js probes BlockRun and tries it after Pollinations', async () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.ok(src.includes('aifallback.blockrunText'), 'server.js must call blockrunText');
    const probeFn = src.slice(src.indexOf('async function probeFallbackLanes()'));
    assert.ok(probeFn.includes("provider: 'blockrun'"), 'probeFallbackLanes must report a blockrun lane');
    const tryFn = src.slice(src.indexOf('async function tryFallbackLanes('));
    const pollAt = tryFn.indexOf('pollinationsText(messages');
    const brAt = tryFn.indexOf('blockrunText(messages');
    assert.ok(pollAt > 0 && brAt > 0, 'both Pollinations and BlockRun must be tried in tryFallbackLanes');
    assert.ok(pollAt < brAt, 'BlockRun must come after Pollinations in tryFallbackLanes');
    assert.ok(tryFn.includes('BlockRun:'), 'tried list must name BlockRun failures');
    assert.ok(src.includes('TokenRouter هم امتحان شدن'), 'quota text must still name TokenRouter as tried');
  });

  // --- guards: ai.js tries BlockRun after Pollinations ----------------
  await check('guard: ai.js tries BlockRun after Pollinations', async () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'ai.js'), 'utf8');
    const body = src.slice(src.indexOf('async function aiText('));
    const pollAt = body.indexOf('pollinationsText(messages');
    const brAt = body.indexOf('blockrunText(messages');
    assert.ok(pollAt > 0 && brAt > 0, 'both calls must exist in aiText()');
    assert.ok(pollAt < brAt, 'BlockRun must come after Pollinations in aiText()');
  });

  restoreEnv();
  console.log(`\nv6.4-blockrun: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
