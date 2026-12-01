'use strict';
// v6.1 shared stub harness — Mini-Hermes v6.1 test suites.
//
// Mirrors test/local-test.js (same stub Telegram Bot API + Gemini SSE
// shapes) but on a caller-chosen port with caller-chosen /tmp store
// files, so v6.1 suites can run WITHOUT colliding with local-test.js
// (fixed stub port 18081, fixed /tmp store files). Each suite picks
// its own port (18082+) and tag; never run two suites on one port.
//
// Usage:
//   const H = require('./v6.1-harness');
//   const h = await H.start({ port: 18082, tag: 'approvalgate' });
//   h.enqueueUpdate(H.dmMsg(1, '/disk'));
//   const ok = await h.waitFor(() => h.calls.sendMessage.length > 0);
//   h.check('name', ok);
//   await h.stop(); // kills the bot child, closes the stub, exits with code
//
// The bot child is spawned with the same env local-test.js uses
// (mock browser/stream/game-smoke, temp store files). Extra env can
// be passed via opts.env (e.g. omit GEMINI_API_KEY to simulate a
// missing AI lane). Set opts.geminiChunks to change the stub AI text.
const fs = require('node:fs');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');

const TOKEN = 'test-token';
const OWNER_ID = 1055945969;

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

function dmMsg(updateId, text, userId = OWNER_ID) {
  return {
    update_id: updateId,
    message: {
      message_id: 30 + updateId, chat: { id: userId, type: 'private' },
      from: { id: userId, first_name: 'A' }, text,
    },
  };
}

function groupMsg(updateId, text, userId = OWNER_ID) {
  return {
    update_id: updateId,
    message: {
      message_id: 10 + updateId,
      chat: { id: -100, type: 'supergroup', title: 'Test Group' },
      from: { id: userId, first_name: 'A' },
      text,
    },
  };
}

function callbackUpdate(updateId, data, userId = OWNER_ID) {
  return {
    update_id: updateId,
    callback_query: {
      id: `cb${updateId}`,
      from: { id: userId, first_name: 'A' },
      message: { message_id: 101, chat: { id: userId, type: 'private' } },
      data,
    },
  };
}

async function start(opts = {}) {
  const port = opts.port || 18082;
  const tag = opts.tag || `v61-${port}`;
  const geminiChunks = opts.geminiChunks || ['سلام! ', 'چطوری؟'];
  const calls = {
    sendMessage: [], editMessageText: [], editMessageCaption: [],
    answerCallbackQuery: [], sendChatAction: [], sendDocument: [],
    sendPhoto: [], sendAnimation: [], sendVideo: [], sendAudio: [],
    sendVoice: [], answerInlineQuery: [], getMe: 0, completions: 0,
    completionBodies: [], getUpdates: [], deleteWebhook: [], getFile: [],
    deleteMessage: [],
  };
  const updateQueue = [];
  const results = [];
  let failGemini = false;
  let failGeminiStatus = 500;

  const stub = http.createServer(async (req, res) => {
    const url = req.url || '';
    if (url === `/bot${TOKEN}/sendMessage` && req.method === 'POST') {
      const body = await readJson(req);
      calls.sendMessage.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { message_id: 1000 + calls.sendMessage.length } }));
      return;
    }
    if (url === `/bot${TOKEN}/editMessageText` && req.method === 'POST') {
      const body = await readJson(req);
      calls.editMessageText.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { message_id: body.message_id } }));
      return;
    }
    if (url === `/bot${TOKEN}/editMessageCaption` && req.method === 'POST') {
      const body = await readJson(req);
      calls.editMessageCaption.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { message_id: body.message_id } }));
      return;
    }
    if (url === `/bot${TOKEN}/answerCallbackQuery` && req.method === 'POST') {
      const body = await readJson(req);
      calls.answerCallbackQuery.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: true }));
      return;
    }
    if (url === `/bot${TOKEN}/sendChatAction` && req.method === 'POST') {
      const body = await readJson(req);
      calls.sendChatAction.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: true }));
      return;
    }
    for (const m of ['sendDocument', 'sendPhoto', 'sendAnimation', 'sendVideo', 'sendAudio', 'sendVoice']) {
      if (url === `/bot${TOKEN}/${m}` && req.method === 'POST') {
        let data = '';
        req.on('data', (c) => { data += c; });
        await new Promise((r) => req.on('end', r));
        calls[m].push(data);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, result: { message_id: 2000 + calls[m].length } }));
        return;
      }
    }
    if (url === `/bot${TOKEN}/deleteMessage` && req.method === 'POST') {
      const body = await readJson(req);
      calls.deleteMessage.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: true }));
      return;
    }
    if (url === `/bot${TOKEN}/getUpdates` && req.method === 'POST') {
      const body = await readJson(req);
      calls.getUpdates.push(body);
      if (updateQueue.length === 0) await sleep(150);
      const batch = updateQueue.splice(0, updateQueue.length);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: batch }));
      return;
    }
    if (url === `/bot${TOKEN}/deleteWebhook` && req.method === 'POST') {
      const body = await readJson(req);
      calls.deleteWebhook.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: true }));
      return;
    }
    if (url === `/bot${TOKEN}/getMe` && req.method === 'POST') {
      calls.getMe += 1;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { id: 999, is_bot: true, username: 'testbot' } }));
      return;
    }
    if (url === `/bot${TOKEN}/getFile` && req.method === 'POST') {
      const body = await readJson(req);
      calls.getFile.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { file_id: body.file_id, file_path: 'documents/test.txt', file_size: 1234 } }));
      return;
    }
    if (url === '/gemini/chat/completions' && req.method === 'POST') {
      const body = await readJson(req);
      calls.completions += 1;
      calls.completionBodies.push(body);
      if (failGemini) {
        res.writeHead(failGeminiStatus, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'boom' } }));
        return;
      }
      if (body && body.stream === false) {
        // Non-streaming call (ai.js aiText, model probe): answer with
        // the configured chunks joined as one completion — the real
        // API returns the actual text here, not a fixed 'pong'.
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: geminiChunks.join('') } }] }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      for (const chunk of geminiChunks) {
        await sleep(100);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`);
      }
      await sleep(50);
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => stub.listen(port, '127.0.0.1', r));

  const storeBase = `/tmp/v61-${tag}`;
  const env = {
    ...process.env,
    TELEGRAM_BOT_TOKEN: TOKEN,
    TELEGRAM_BOT_USERNAME: 'testbot',
    TELEGRAM_BOT_ID: '999',
    GEMINI_API_KEY: 'test-key',
    TELEGRAM_POLL_TIMEOUT: '5',
    MEMORY_FILE_PATH: `${storeBase}-memory.json`,
    SECRETS_FILE_PATH: `${storeBase}-secrets.json`,
    USAGE_FILE_PATH: `${storeBase}-usage.json`,
    CODESPACE_MONTHLY_HOURS: '60',
    CODESPACE_DAILY_HOURS: '2',
    TELEGRAM_API_BASE: `http://127.0.0.1:${port}`,
    GEMINI_BASE_URL: `http://127.0.0.1:${port}/gemini`,
    BROWSER_DRIVER: 'mock',
    STREAM_MOCK: '1',
    GAME_SMOKE_MOCK: '1',
    MINI_HERMES_TEST_MOCKS: '1',
    SCHEDULES_FILE: `${storeBase}-schedules.json`,
    WATCHLIST_FILE: `${storeBase}-watchlist.json`,
    SERVER_FILES_DIR: `${storeBase}-files`,
    BROWSER_SESSIONS_FILE: `${storeBase}-sessions.json`,
    ...(opts.env || {}),
  };
  // opts.env can delete a key by setting it to undefined.
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  for (const f of ['-memory.json', '-secrets.json', '-usage.json', '-schedules.json', '-watchlist.json', '-sessions.json']) {
    try { fs.unlinkSync(`${storeBase}${f}`); } catch { /* no file yet */ }
  }

  const child = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let childOut = '';
  child.stdout.on('data', (d) => { childOut += d; });
  child.stderr.on('data', (d) => { childOut += d; });

  const h = {
    port, tag, calls, updateQueue, child,
    get childOut() { return childOut; },
    storeBase,
    enqueueUpdate(u) { updateQueue.push(u); },
    setFailGemini(on, status = 500) { failGemini = on; failGeminiStatus = status; },
    async waitFor(fn, timeoutMs = 6000) {
      // Returns the predicate's truthy VALUE (e.g. the found message),
      // not just true — so `const m = await h.waitFor(() => find(...))`
      // gives the message itself.
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const v = await fn();
        if (v) return v;
        await sleep(100);
      }
      return await fn();
    },
    async waitForQuiet(timeoutMs = 8000) {
      const counts = () => calls.sendMessage.length + calls.editMessageText.length;
      const deadline = Date.now() + timeoutMs;
      let last = counts();
      let quietSince = Date.now();
      while (Date.now() < deadline) {
        await sleep(200);
        const now = counts();
        if (now !== last) { last = now; quietSince = Date.now(); }
        else if (Date.now() - quietSince >= 1200) return;
      }
    },
    counts() { return calls.sendMessage.length + calls.editMessageText.length; },
    lastSendText() {
      const c = calls.sendMessage[calls.sendMessage.length - 1];
      return (c && c.text) || '';
    },
    lastEditText() {
      const c = calls.editMessageText[calls.editMessageText.length - 1];
      return (c && c.text) || '';
    },
    // Find the latest sendMessage whose reply_markup contains `frag`
    // (e.g. 'confirm:'), searching backwards from `fromIndex`.
    findButtonMessage(frag, fromIndex = 0) {
      return [...calls.sendMessage.slice(fromIndex)].reverse()
        .find((c) => c.reply_markup && JSON.stringify(c.reply_markup).includes(frag)) || null;
    },
    // Extract a callback_data value for a button whose text includes `label`.
    buttonCallback(msg, label) {
      if (!msg || !msg.reply_markup) return null;
      const flat = msg.reply_markup.inline_keyboard.flat();
      const b = flat.find((x) => String(x.text || '').includes(label));
      return b ? b.callback_data : null;
    },
    check(name, ok, detail) {
      results.push({ name, ok });
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
    },
    summary() {
      const pass = results.filter((r) => r.ok).length;
      const fail = results.filter((r) => !r.ok).length;
      console.log(`\n${pass} passed, ${fail} failed`);
      return fail;
    },
    async waitForStartup(timeoutMs = 20000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (calls.deleteWebhook.length >= 1 && calls.getUpdates.length >= 2) return true;
        await sleep(100);
      }
      return false;
    },
    async stop() {
      try { child.kill('SIGTERM'); } catch { /* already dead */ }
      await sleep(300);
      try { child.kill('SIGKILL'); } catch { /* already dead */ }
      await new Promise((r) => stub.close(() => r()));
      const fail = this.summary();
      process.exit(fail ? 1 : 0);
    },
  };
  return h;
}

module.exports = { start, sleep, dmMsg, groupMsg, callbackUpdate, OWNER_ID, TOKEN };
