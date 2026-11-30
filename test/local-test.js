// Local test for Mini Hermes (long polling) — no real Telegram or Gemini calls.
// Spins up a stub server (Telegram Bot API + Gemini SSE), starts server.js
// against it, feeds fake updates through the stub's getUpdates queue, and checks:
//   - deleteWebhook called at startup (polling mode, drop_pending_updates)
//   - getUpdates polled repeatedly, with offset advancing past consumed updates
//   - group @mention -> placeholder send, then edits, final text = full answer
//   - group reply-to-bot -> respond
//   - plain group message -> ignored
//   - private chat message -> respond (no mention needed)
//   - channel_post -> ignored
//   - mention of another user -> ignored
//   - duplicate update_id -> ignored
//   - Gemini 500 -> placeholder edited to the honest error line
//   - bare @mention with no text -> ignored
// Run: node test/local-test.js   (exit 0 = all pass)
'use strict';

const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');

const STUB_PORT = 18081;
const TOKEN = 'test-token';

const calls = { sendMessage: [], editMessageText: [], getMe: 0, completions: 0, getUpdates: [], deleteWebhook: [] };
let failGemini = false;
let nextMessageId = 100;
const updateQueue = [];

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
  if (req.url === `/bot${TOKEN}/getMe` && req.method === 'POST') {
    calls.getMe += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { id: 999, is_bot: true, username: 'testbot' } }));
    return;
  }
  if (req.url === `/bot${TOKEN}/deleteWebhook` && req.method === 'POST') {
    const body = await readJson(req);
    calls.deleteWebhook.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: true }));
    return;
  }
  if (req.url === `/bot${TOKEN}/getUpdates` && req.method === 'POST') {
    const body = await readJson(req);
    calls.getUpdates.push(body);
    // Return whatever the test enqueued (even a redelivered update_id, so
    // the bot's own dedup can be checked). Empty queue: short wait, then [].
    if (updateQueue.length === 0) await sleep(150);
    const batch = updateQueue.splice(0, updateQueue.length);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: batch }));
    return;
  }
  if (req.url === '/gemini/chat/completions' && req.method === 'POST') {
    calls.completions += 1;
    if (failGemini) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'boom' } }));
      return;
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    const chunks = ['سلام! ', 'چطوری؟'];
    for (let i = 0; i < chunks.length; i++) {
      await sleep(300);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: chunks[i] } }] })}\n\n`);
    }
    await sleep(100);
    res.write('data: [DONE]\n\n');
    res.end();
    return;
  }
  res.writeHead(404);
  res.end();
});

function enqueueUpdate(update) {
  updateQueue.push(update);
}

async function waitFor(fn, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(100);
  }
  return await fn();
}

// Wait until the Telegram call counts stop changing (background streaming
// edits from the previous case have finished).
async function waitForQuiet(timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  let last = counts();
  let quietSince = Date.now();
  while (Date.now() < deadline) {
    await sleep(200);
    const now = counts();
    if (now !== last) {
      last = now;
      quietSince = Date.now();
    } else if (Date.now() - quietSince >= 1200) {
      return;
    }
  }
}

const counts = () => calls.sendMessage.length + calls.editMessageText.length;

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
}

function groupMsg(updateId, text, extra = {}) {
  return {
    update_id: updateId,
    message: {
      message_id: 10 + updateId,
      chat: { id: -100, type: 'supergroup', title: 'Test Group' },
      from: { id: 11, first_name: 'A' },
      text,
      ...extra,
    },
  };
}

(async () => {
  await new Promise((r) => stub.listen(STUB_PORT, '127.0.0.1', r));

  const child = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_BOT_USERNAME: 'testbot',
      TELEGRAM_BOT_ID: '999',
      GEMINI_API_KEY: 'test-key',
      TELEGRAM_POLL_TIMEOUT: '5',
      TELEGRAM_API_BASE: `http://127.0.0.1:${STUB_PORT}`,
      GEMINI_BASE_URL: `http://127.0.0.1:${STUB_PORT}/gemini`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let childOut = '';
  child.stdout.on('data', (d) => { childOut += d; });
  child.stderr.on('data', (d) => { childOut += d; });

  try {
    // Startup: webhook cleared, polling loop running
    const started = await waitFor(() =>
      calls.deleteWebhook.length >= 1 && calls.getUpdates.length >= 2,
    );
    check('startup clears webhook (drop_pending_updates) and polls getUpdates',
      started && calls.deleteWebhook[0]?.drop_pending_updates === true,
      `deleteWebhook=${JSON.stringify(calls.deleteWebhook)} getUpdates=${calls.getUpdates.length}`);

    // Mention in group -> placeholder + edits, final text = full streamed answer
    enqueueUpdate(groupMsg(2, '@testbot سلام'));
    const gotAnswer = await waitFor(() =>
      calls.editMessageText.some((c) => c.text === 'سلام! چطوری؟'),
    );
    const placeholder = calls.sendMessage.find((c) => c.text === '…');
    check('group @mention -> placeholder + streamed edits, final text complete',
      gotAnswer && !!placeholder,
      `sends=${JSON.stringify(calls.sendMessage)} edits=${JSON.stringify(calls.editMessageText)}`);
    await waitForQuiet(); // let the mention case's edits finish before the next case

    // Offset advanced past the consumed update
    const offsetAdvanced = calls.getUpdates.some((b) => (b.offset || 0) >= 3);
    check('getUpdates offset advances past consumed updates', offsetAdvanced,
      `offsets=${JSON.stringify(calls.getUpdates.map((b) => b.offset))}`);

    // Reply to the bot -> respond (second send/edit pair)
    const sendsBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(3, 'خوبه؟', {
      reply_to_message: { message_id: 101, from: { id: 999, is_bot: true, username: 'testbot' } },
    }));
    const gotReply = await waitFor(() => calls.sendMessage.length > sendsBefore);
    check('group reply-to-bot -> respond', gotReply);
    await waitForQuiet(); // let the reply case's edits finish before the ignore checks

    // Plain group message -> ignored
    const before1 = counts();
    enqueueUpdate(groupMsg(4, 'سلام به همه'));
    await sleep(800);
    check('plain group message -> ignored', counts() === before1);

    // Private chat message -> respond (no mention needed)
    const sendsBeforeDm = calls.sendMessage.length;
    enqueueUpdate({
      update_id: 5,
      message: {
        message_id: 15, chat: { id: 11, type: 'private' },
        from: { id: 11, first_name: 'A' }, text: 'سلام',
      },
    });
    const gotDm = await waitFor(() => calls.sendMessage.length > sendsBeforeDm);
    check('private chat message -> respond (no mention needed)', gotDm);
    await waitForQuiet(); // let the DM case's edits finish before the ignore checks

    // channel_post -> ignored
    const before3 = counts();
    enqueueUpdate({
      update_id: 6,
      channel_post: {
        message_id: 16, chat: { id: -100, type: 'channel' },
        text: '@testbot سلام',
      },
    });
    await sleep(800);
    check('channel_post -> ignored', counts() === before3);

    // Mention of another user -> ignored
    const before4 = counts();
    enqueueUpdate(groupMsg(7, '@otheruser سلام'));
    await sleep(800);
    check('mention of another user -> ignored', counts() === before4);

    // Duplicate update_id (redelivery of the mention) -> ignored
    const before5 = counts();
    enqueueUpdate(groupMsg(2, '@testbot سلام'));
    await sleep(800);
    check('duplicate update_id -> ignored', counts() === before5);

    // Bare mention, nothing to answer -> ignored
    const before6 = counts();
    enqueueUpdate(groupMsg(8, '@testbot'));
    await sleep(800);
    check('bare @mention with no text -> ignored', counts() === before6);

    // Gemini failure -> placeholder edited to the honest error line
    failGemini = true;
    const sendsBeforeErr = calls.sendMessage.length;
    enqueueUpdate(groupMsg(9, '@testbot خراب شو'));
    const gotError = await waitFor(() =>
      calls.editMessageText.some((c) => c.text.includes('مشکلی')),
    );
    check('Gemini 500 -> placeholder edited to error line (never stuck)',
      calls.sendMessage.length > sendsBeforeErr && gotError,
      `edits=${JSON.stringify(calls.editMessageText.slice(-3))}`);
    failGemini = false;

    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
    if (failed.length) {
      console.log('--- server output ---\n' + childOut);
      process.exitCode = 1;
    }
  } finally {
    child.kill('SIGTERM');
    await sleep(600);
    stub.close();
  }
})().catch((err) => {
  console.error('test crashed:', err);
  process.exit(1);
});
