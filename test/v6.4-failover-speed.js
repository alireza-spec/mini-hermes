// v6.4 failover-speed: the chat brain must fail over FAST when the
// primary Gemini model is overloaded or hanging (user phone test
// 2026-12-05 22:07: a plain "سلام" took tens of seconds —
// "retry backoff (2/3)" at 15 s, the old 8 s first byte + 15 s
// budget letting two hanging Gemini lanes eat the whole budget
// before the fallback lanes even started). Spawns server.js against
// a stub (Telegram + Gemini + LiteRouter; Pollinations/BlockRun
// down) and asserts the REAL call sequence, not just the final
// answer:
//   - primary 503 -> at most ONE same-model retry, then the next
//     lane (LiteRouter) answers
//   - primary hangs past its first-byte budget -> abandoned, the
//     mid lane answers, total < 12 s
//   - one transient 503 then success -> the answer still comes from
//     the primary (the one retry is real)
//   - every lane down -> the honest error naming what was tried
// Run: node test/v6.4-failover-speed.js (exit 0 = all pass)
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');

const STUB_PORT = 18082;
const TOKEN = 'test-token';
const TEST_MEMORY_FILE = '/tmp/mini-hermes-failover-memory.json';
const TEST_SECRETS_FILE = '/tmp/mini-hermes-failover-secrets.json';
const TEST_USAGE_FILE = '/tmp/mini-hermes-failover-usage.json';
for (const f of [TEST_MEMORY_FILE, TEST_SECRETS_FILE, TEST_USAGE_FILE]) {
  try { fs.unlinkSync(f); } catch { /* no file yet */ }
}

const calls = { sendMessage: [], editMessageText: [], sendChatAction: [], getUpdates: [], deleteWebhook: [], getMe: 0 };
const updateQueue = [];
let nextMessageId = 100;
// Gemini streaming (chat) calls only — probe calls are stream:false
// and are filtered out. { model, key, at } in arrival order.
const geminiStreamCalls = [];
let lrCalls = 0;
// Scripted stub behavior; set per scenario. geminiMode:
// 'primary-503' | 'primary-hang' | 'primary-flaky' | 'all-down'.
// lrMode: 'ok' | 'down'. The first streaming model seen in a
// scenario is the primary (the probe already picked it at startup).
let geminiMode = 'primary-503';
let lrMode = 'ok';
let primaryModel = null;
let primaryFlakyFailed = false;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function readJson(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => {
      try { resolve(JSON.parse(data)); } catch { resolve({}); }
    });
  });
}

function sseAnswer(res, chunks) {
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });
  (async () => {
    for (const c of chunks) {
      await sleep(100);
      if (res.writableEnded) return;
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`);
    }
    await sleep(50);
    if (!res.writableEnded) res.write('data: [DONE]\n\n');
    if (!res.writableEnded) res.end();
  })();
}

const stub = http.createServer(async (req, res) => {
  if (req.url === `/bot${TOKEN}/sendMessage` && req.method === 'POST') {
    const body = await readJson(req);
    calls.sendMessage.push(body);
    nextMessageId += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: nextMessageId } }));
    return;
  }
  if (req.url === `/bot${TOKEN}/editMessageText` && req.method === 'POST') {
    const body = await readJson(req);
    calls.editMessageText.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: body.message_id } }));
    return;
  }
  if (req.url === `/bot${TOKEN}/sendChatAction` && req.method === 'POST') {
    await readJson(req);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: true }));
    return;
  }
  if (req.url === `/bot${TOKEN}/deleteWebhook` && req.method === 'POST') {
    const body = await readJson(req);
    calls.deleteWebhook.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: true }));
    return;
  }
  if (req.url === `/bot${TOKEN}/getMe` && req.method === 'POST') {
    await readJson(req);
    calls.getMe += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { id: 999, is_bot: true, first_name: 'Test', username: 'testbot' } }));
    return;
  }
  if (req.url === `/bot${TOKEN}/getUpdates` && req.method === 'POST') {
    const body = await readJson(req);
    calls.getUpdates.push(body);
    if (updateQueue.length === 0) await sleep(150);
    const batch = updateQueue.splice(0, updateQueue.length);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: batch }));
    return;
  }
  if (req.url === '/gemini/chat/completions' && req.method === 'POST') {
    const body = await readJson(req);
    const auth = String(req.headers.authorization || '');
    const key = auth.replace(/^Bearer /, '');
    // The startup probe (and the post-failure re-probe) send
    // stream:false — answer them like the real API so the probe
    // picks a primary fast and they never pollute the sequence.
    if (body && body.stream === false) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: 'pong' } }] }));
      return;
    }
    const model = String((body && body.model) || '');
    if (!primaryModel) primaryModel = model;
    geminiStreamCalls.push({ model, key, at: Date.now() });
    if (geminiMode === 'primary-503') {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'overloaded' } }));
      return;
    }
    if (geminiMode === 'all-down') {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'boom' } }));
      return;
    }
    if (geminiMode === 'primary-hang' && model === primaryModel) {
      // Hang: never respond — the server's first-byte timer must
      // abort this and move to the next model. The socket is left
      // open on purpose; the child kill at the end closes it.
      return;
    }
    if (geminiMode === 'primary-flaky' && model === primaryModel && !primaryFlakyFailed) {
      primaryFlakyFailed = true;
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'overloaded once' } }));
      return;
    }
    sseAnswer(res, ['سلام! ', 'چطوری؟']);
    return;
  }
  if (req.url === '/literouter/chat/completions' && req.method === 'POST') {
    await readJson(req);
    lrCalls += 1;
    if (lrMode === 'down') {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'literouter down' } }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: 'سلام! از LiteRouter — جواب جایگزین.' } }] }));
    return;
  }
  if (req.url.startsWith('/poll/') && req.method === 'GET') {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('pollinations down (stub)');
    return;
  }
  if (req.url === '/blockrun/models' && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ object: 'list', data: [
      { id: 'nvidia/nemotron-3.5-bolt', pricing: { input: 0, output: 0 } },
    ] }));
    return;
  }
  if (req.url === '/blockrun/chat/completions' && req.method === 'POST') {
    await readJson(req);
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'blockrun down (stub)' } }));
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('not found (stub)');
});

function enqueueUpdate(update) {
  updateQueue.push(update);
}

async function waitFor(fn, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(100);
  }
  return await fn();
}

function dmMsg(updateId, text) {
  return {
    update_id: updateId,
    message: {
      message_id: 30 + updateId, chat: { id: 1055945969, type: 'private' },
      from: { id: 1055945969, first_name: 'A' }, text,
    },
  };
}

const allBotTexts = () => [...calls.sendMessage, ...calls.editMessageText].map((c) => String(c.text || ''));
// Scoped to messages sent AFTER a mark — the log is cumulative, so
// an unscoped match would see the previous scenario's answer (that
// is how scenario C first passed vacuously on B's leftover text).
const textSeenSince = (m, frag) => allBotTexts().slice(m.texts).some((t) => t.includes(frag));

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`FAIL - ${name}${detail ? `: ${detail}` : ''}`); }
}

(async () => {
  await new Promise((r) => stub.listen(STUB_PORT, '127.0.0.1', r));

  const child = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_BOT_USERNAME: 'testbot',
      TELEGRAM_BOT_ID: '999',
      GEMINI_API_KEY: 'test-key-1',
      GEMINI_API_KEY_2: 'test-key-2',
      TELEGRAM_POLL_TIMEOUT: '5',
      MEMORY_FILE_PATH: TEST_MEMORY_FILE,
      SECRETS_FILE_PATH: TEST_SECRETS_FILE,
      USAGE_FILE_PATH: TEST_USAGE_FILE,
      CODESPACE_MONTHLY_HOURS: '60',
      CODESPACE_DAILY_HOURS: '2',
      TELEGRAM_API_BASE: `http://127.0.0.1:${STUB_PORT}`,
      GEMINI_BASE_URL: `http://127.0.0.1:${STUB_PORT}/gemini`,
      AIFALLBACK_LITEROUTER_BASE: `http://127.0.0.1:${STUB_PORT}/literouter`,
      LITEROUTER_API_KEY: 'test-lr-key',
      POLL_TEXT_BASE: `http://127.0.0.1:${STUB_PORT}/poll`,
      AIFALLBACK_BLOCKRUN_BASE: `http://127.0.0.1:${STUB_PORT}/blockrun`,
      BROWSER_DRIVER: 'mock',
      STREAM_MOCK: '1',
      GAME_SMOKE_MOCK: '1',
      MINI_HERMES_TEST_MOCKS: '1',
      SCHEDULES_FILE: '/tmp/mini-hermes-failover-schedules.json',
      WATCHLIST_FILE: '/tmp/mini-hermes-failover-watchlist.json',
      SERVER_FILES_DIR: '/tmp/mini-hermes-failover-server-files',
      BROWSER_SESSIONS_FILE: '/tmp/mini-hermes-failover-sessions.json',
      LIVE_DDG_BASE: `http://127.0.0.1:${STUB_PORT}/live/ddg`,
      LIVE_DDG_LITE_BASE: `http://127.0.0.1:${STUB_PORT}/live/ddg`,
      LIVE_GEOCODING_BASE: `http://127.0.0.1:${STUB_PORT}/live/geo`,
      LIVE_OPENMETEO_BASE: `http://127.0.0.1:${STUB_PORT}/live/meteo`,
      LIVE_TGJU_BASE: `http://127.0.0.1:${STUB_PORT}/live/tgju`,
      LIVE_NOMINATIM_BASE: `http://127.0.0.1:${STUB_PORT}/live/nominatim`,
      KNOW_OPENALEX_BASE: `http://127.0.0.1:${STUB_PORT}/live/openalex`,
      KNOW_ARXIV_BASE: `http://127.0.0.1:${STUB_PORT}/live/arxiv`,
      KNOW_PUBMED_BASE: `http://127.0.0.1:${STUB_PORT}/live/pubmed`,
      KNOW_MEDLINE_BASE: `http://127.0.0.1:${STUB_PORT}/live/medline`,
      KNOW_TMDB_BASE: `http://127.0.0.1:${STUB_PORT}/live/tmdb`,
      KNOW_OPENFDA_BASE: `http://127.0.0.1:${STUB_PORT}/live/openfda`,
      KNOW_FOTMOB_BASE: `http://127.0.0.1:${STUB_PORT}/live/fotmob`,
      KNOW_SOFASCORE_BASE: `http://127.0.0.1:${STUB_PORT}/live/sofascore`,
      KNOW_ESPN_BASE: `http://127.0.0.1:${STUB_PORT}/live/espn`,
      KNOW_RADIO_BASE: `http://127.0.0.1:${STUB_PORT}/live/radio`,
      KNOW_MUSICBRAINZ_BASE: `http://127.0.0.1:${STUB_PORT}/live/musicbrainz`,
      KNOW_ITUNES_BASE: `http://127.0.0.1:${STUB_PORT}/live/itunes`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let childOut = '';
  child.stdout.on('data', (d) => { childOut += d; });
  child.stderr.on('data', (d) => { childOut += d; });

  const mark = () => ({ gemini: geminiStreamCalls.length, lr: lrCalls, texts: allBotTexts().length });
  const geminiSince = (m) => geminiStreamCalls.slice(m.gemini);
  let updateId = 100;

  try {
    const started = await waitFor(() =>
      calls.deleteWebhook.length >= 1 && calls.getUpdates.length >= 2, 30000);
    check('startup clears webhook and polls getUpdates', started,
      `deleteWebhook=${calls.deleteWebhook.length} getUpdates=${calls.getUpdates.length}`);

    // --- A: primary 503 -> at most ONE same-model retry, then LiteRouter
    geminiMode = 'primary-503';
    lrMode = 'ok';
    primaryModel = null;
    let m = mark();
    const tA = Date.now();
    enqueueUpdate(dmMsg(++updateId, 'سلام'));
    const gotA = await waitFor(() => textSeenSince(m, 'از LiteRouter'), 60000);
    const seqA = geminiSince(m);
    check('A: primary 503 -> fallback lane answers', gotA,
      `edits=${JSON.stringify(calls.editMessageText.slice(-2).map((c) => String(c.text || '').slice(0, 80)))}`);
    check('A: primary tried at most twice (one same-model retry, two keys)',
      seqA.length === 3 && seqA[0].model === seqA[1].model && seqA[0].key !== seqA[1].key
      && seqA[2].model !== seqA[0].model,
      `seq=${JSON.stringify(seqA.map((c) => `${c.model}/${c.key}`))}`);
    check('A: no third call to the primary (lite never reached — budget spent on the retry)',
      seqA.filter((c) => c.model === seqA[0].model).length === 2,
      `seq=${JSON.stringify(seqA.map((c) => c.model))}`);
    check('A: LiteRouter tried exactly once after Gemini', lrCalls - m.lr === 1,
      `lrCalls=${lrCalls - m.lr}`);
    check('A: fallback answer arrives fast (< 30 s)', Date.now() - tA < 30000,
      `elapsed=${Date.now() - tA}ms`);
    await sleep(1500);

    // --- B: primary hangs -> abandoned at the first-byte budget, mid answers
    geminiMode = 'primary-hang';
    lrMode = 'ok';
    primaryModel = null;
    m = mark();
    const tB = Date.now();
    enqueueUpdate(dmMsg(++updateId, 'سلام'));
    const gotB = await waitFor(() => textSeenSince(m, 'سلام! چطوری؟'), 60000);
    const elapsedB = Date.now() - tB;
    const seqB = geminiSince(m);
    check('B: hanging primary -> mid lane answers', gotB,
      `edits=${JSON.stringify(calls.editMessageText.slice(-2).map((c) => String(c.text || '').slice(0, 80)))}`);
    check('B: primary called exactly once (no key-2 retry on a hang)',
      seqB.length === 2 && seqB[0].model !== seqB[1].model,
      `seq=${JSON.stringify(seqB.map((c) => `${c.model}/${c.key}`))}`);
    check('B: total wait < 12 s (old code burned 15 s inside Gemini)',
      elapsedB < 12000, `elapsed=${elapsedB}ms`);
    check('B: fallback lane NOT needed (mid answered)', lrCalls - m.lr === 0,
      `lrCalls=${lrCalls - m.lr}`);
    await sleep(1500);

    // --- C: one transient 503, then success -> answer still from the primary
    geminiMode = 'primary-flaky';
    lrMode = 'ok';
    primaryModel = null;
    primaryFlakyFailed = false;
    m = mark();
    enqueueUpdate(dmMsg(++updateId, 'سلام'));
    const gotC = await waitFor(() => textSeenSince(m, 'سلام! چطوری؟'), 60000);
    const seqC = geminiSince(m);
    check('C: transient 503 then success -> answer from the primary', gotC,
      `edits=${JSON.stringify(calls.editMessageText.slice(-2).map((c) => String(c.text || '').slice(0, 80)))}`);
    check('C: primary called exactly twice (one retry, second key, then success)',
      seqC.length === 2 && seqC[0].model === seqC[1].model && seqC[0].key !== seqC[1].key,
      `seq=${JSON.stringify(seqC.map((c) => `${c.model}/${c.key}`))}`);
    check('C: fallback lane NOT needed', lrCalls - m.lr === 0,
      `lrCalls=${lrCalls - m.lr}`);
    await sleep(1500);

    // --- D: every lane down -> honest error naming what was tried
    geminiMode = 'all-down';
    lrMode = 'down';
    primaryModel = null;
    m = mark();
    enqueueUpdate(dmMsg(++updateId, 'سلام'));
    const gotD = await waitFor(() => textSeenSince(m, 'امتحان‌شده'), 90000);
    const seqD = geminiSince(m);
    check('D: all lanes down -> honest error naming the tried lanes', gotD,
      `edits=${JSON.stringify(calls.editMessageText.slice(-1).map((c) => String(c.text || '').slice(0, 160)))}`);
    check('D: Gemini tried at most 3 attempts (primary retry + mid, no endless loop)',
      seqD.length === 3 && seqD[0].model === seqD[1].model && seqD[2].model !== seqD[0].model,
      `seq=${JSON.stringify(seqD.map((c) => `${c.model}/${c.key}`))}`);
  } finally {
    try { child.kill('SIGTERM'); } catch { /* already gone */ }
    try { stub.close(); } catch { /* already closed */ }
    for (const f of [TEST_MEMORY_FILE, TEST_SECRETS_FILE, TEST_USAGE_FILE]) {
      try { fs.unlinkSync(f); } catch { /* ignore */ }
    }
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
