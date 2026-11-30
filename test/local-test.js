// Local test for Mini Hermes (long polling) — no real Telegram or Gemini calls.
// Spins up a stub server (Telegram Bot API + Gemini SSE), starts server.js
// against it, feeds fake updates through the stub's getUpdates queue, and checks:
//   - deleteWebhook called at startup (polling mode, drop_pending_updates)
//   - getUpdates polled repeatedly, with offset advancing past consumed updates
//   - group @mention -> placeholder send, then edits, final text = full answer
//   - group reply-to-bot -> respond
//   - plain group message -> ignored
//   - private chat message -> respond (no mention needed)
//   - DM from a non-allowed user -> ignored
//   - channel_post -> ignored
//   - mention of another user -> ignored
//   - duplicate update_id -> ignored
//   - Gemini 500 -> placeholder edited to the honest error line
//   - bare @mention with no text -> ignored
//   - /disk -> local answer with real numbers (GB)
//   - /start -> menu message with an inline keyboard
//   - confirm تایید -> action runs, message edited to انجام شد
//   - confirm لغو -> message edited to لغو شد
//   - /cancel -> running /scan task stops, message edited to لغو شد
//   - menu callback -> answerCallbackQuery + info message
//   - callback from a non-allowed user -> ignored (no answerCallbackQuery)
//   - /model -> picker; model:set switches the model for later answers
//   - /new -> context reset; /memory then shows 0 turns
//   - /foobar -> deterministic unknown-command reply, never an AI answer
//   - /access in DM -> answers (group-only note)
//   - secrets: store (label only, chmod 600, not in memory file),
//     get by name, /secrets lists labels only, group + non-allowed ignored
//   - status message appears before the first AI token (slow Gemini)
//   - Gemini 429 -> honest quota notice naming the alternative
//   - ACCEPT (02:38 screenshot): /start /limits /status /disk /model each
//     answer with REAL data in DM and in groups, never an AI ramble,
//     never an AI call (router hard rule)
//   - welcome toggle, HTML formatting, < & > escaping, next-step buttons,
//     scan pause/resume, sendChatAction typing
//   - group name-calls (owner / non-owner / substring / no question)
//   - grants: give, use, refuse, secrets refused, expiry, revoke
//   - files: .txt ack+summary, caption routing, DM working file, 20 MB
//     limit, SRT audit+fix, GIF from photo+Persian text
//   - inline queries (allowlisted / stranger), "من کی ام؟", approval Edit
// Run: node test/local-test.js   (exit 0 = all pass)
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');

const STUB_PORT = 18081;
const TOKEN = 'test-token';
const TEST_MEMORY_FILE = '/tmp/mini-hermes-test-memory.json';
const TEST_SECRETS_FILE = '/tmp/mini-hermes-test-secrets.json';
try { fs.unlinkSync(TEST_MEMORY_FILE); } catch { /* no file yet */ }
try { fs.unlinkSync(TEST_SECRETS_FILE); } catch { /* no file yet */ }

const calls = { sendMessage: [], editMessageText: [], answerCallbackQuery: [], sendChatAction: [], sendDocument: [], sendPhoto: [], sendAnimation: [], sendVideo: [], sendAudio: [], sendVoice: [], answerInlineQuery: [], getMe: 0, completions: 0, completionBodies: [], getUpdates: [], deleteWebhook: [], getFile: [] };
let failGemini = false;
let failGeminiStatus = 500;
let slowGemini = false;
let geminiChunks = ['سلام! ', 'چطوری؟'];
const TINY_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const SRT_CONTENT = `1
00:00:01,000 --> 00:00:05,000
سلام دنیا

2
00:00:04,000 --> 00:00:08,000
این یک خط خیلی خیلی طولانی است که بیشتر از چهل و دو حرف دارد و باید ایراد بگیرد

3
00:00:09,000 --> 00:00:10,000
This is an untranslated English line here
`;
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
  if (req.url === `/bot${TOKEN}/answerCallbackQuery` && req.method === 'POST') {
    const body = await readJson(req);
    calls.answerCallbackQuery.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: true }));
    return;
  }
  if (req.url === `/bot${TOKEN}/sendChatAction` && req.method === 'POST') {
    const body = await readJson(req);
    calls.sendChatAction.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: true }));
    return;
  }
  if (req.url === `/bot${TOKEN}/sendDocument` && req.method === 'POST') {
    // Multipart body: record the raw bytes as text for assertions.
    let data = '';
    req.on('data', (c) => { data += c; });
    await new Promise((r) => req.on('end', r));
    calls.sendDocument.push(data);
    nextMessageId += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: nextMessageId } }));
    return;
  }
  if (req.url === `/bot${TOKEN}/sendPhoto` && req.method === 'POST') {
    let data = '';
    req.on('data', (c) => { data += c; });
    await new Promise((r) => req.on('end', r));
    calls.sendPhoto.push(data);
    nextMessageId += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: nextMessageId } }));
    return;
  }
  if (req.url === `/bot${TOKEN}/answerInlineQuery` && req.method === 'POST') {
    const body = await readJson(req);
    calls.answerInlineQuery.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: true }));
    return;
  }
  for (const m of ['sendAnimation', 'sendVideo', 'sendAudio', 'sendVoice']) {
    if (req.url === `/bot${TOKEN}/${m}` && req.method === 'POST') {
      let data = '';
      req.on('data', (c) => { data += c; });
      await new Promise((r) => req.on('end', r));
      calls[m].push(data);
      nextMessageId += 1;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { message_id: nextMessageId } }));
      return;
    }
  }
  if (req.url === `/bot${TOKEN}/getFile` && req.method === 'POST') {
    const body = await readJson(req);
    calls.getFile.push(body);
    const filePath = body.file_id === 'photo-file' ? 'photos/test.jpg'
      : body.file_id === 'srt-file' ? 'documents/test.srt'
      : 'documents/test.txt';
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { file_id: body.file_id, file_path: filePath, file_size: 1234 } }));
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
  if (req.url.startsWith('/file/bot' + TOKEN + '/') && req.method === 'GET') {
    if (req.url.includes('test.jpg')) {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(Buffer.from(TINY_PNG_B64, 'base64'));
      return;
    }
    if (req.url.includes('test.srt')) {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(SRT_CONTENT);
      return;
    }
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('hello file content\nsecond line\n');
    return;
  }
  if (req.url === '/gemini/chat/completions' && req.method === 'POST') {
    const body = await readJson(req);
    calls.completions += 1;
    calls.completionBodies.push(body);
    if (failGemini) {
      res.writeHead(failGeminiStatus, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'boom' } }));
      return;
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    const chunks = geminiChunks;
    for (let i = 0; i < chunks.length; i++) {
      await sleep(slowGemini ? 2500 : 300);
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
      from: { id: 1055945969, first_name: 'A' },
      text,
      ...extra,
    },
  };
}

function groupMsgFrom(updateId, text, userId, extra = {}) {
  return {
    update_id: updateId,
    message: {
      message_id: 10 + updateId,
      chat: { id: -100, type: 'supergroup', title: 'Test Group' },
      from: { id: userId, first_name: userId === 8526474500 ? 'B' : 'A' },
      text,
      ...extra,
    },
  };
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

function callbackUpdate(updateId, data, userId = 1055945969) {
  return {
    update_id: updateId,
    callback_query: {
      id: `cb${updateId}`,
      from: { id: userId, first_name: 'A' },
      message: { message_id: 101, chat: { id: 1055945969, type: 'private' } },
      data,
    },
  };
}

function lastConfirmCallback(choice, fromIndex = 0) {
  const msg = [...calls.sendMessage.slice(fromIndex)].reverse()
    .find((c) => c.reply_markup && JSON.stringify(c.reply_markup).includes('confirm:'));
  if (!msg) return null;
  const btns = msg.reply_markup.inline_keyboard.flat();
  const btn = btns.find((b) => b.callback_data.endsWith(`:${choice}`));
  return btn ? btn.callback_data : null;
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
      MEMORY_FILE_PATH: TEST_MEMORY_FILE,
      SECRETS_FILE_PATH: TEST_SECRETS_FILE,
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
    const thinking = calls.sendMessage.find((c) => (c.text || '').includes('در حال پردازش'));
    check('group @mention -> Thinking status + streamed edits, final text complete',
      gotAnswer && !!thinking,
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
        message_id: 15, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' }, text: 'سلام',
      },
    });
    const gotDm = await waitFor(() => calls.sendMessage.length > sendsBeforeDm);
    check('private chat message -> respond (no mention needed)', gotDm);
    await waitForQuiet(); // let the DM case's edits finish before the ignore checks

    // DM from a non-allowed user -> ignored
    const beforeDm2 = counts();
    enqueueUpdate({
      update_id: 10,
      message: {
        message_id: 20, chat: { id: 12, type: 'private' },
        from: { id: 12, first_name: 'B' }, text: 'سلام',
      },
    });
    await sleep(800);
    check('DM from non-allowed user -> ignored', counts() === beforeDm2);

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
    await waitForQuiet();

    // /disk in DM -> local answer with real numbers, no AI call
    const sendsBeforeDisk = calls.sendMessage.length;
    const completionsBeforeDisk = calls.completions;
    enqueueUpdate(dmMsg(20, '/disk'));
    const gotDisk = await waitFor(() => calls.sendMessage.length > sendsBeforeDisk
      && /GB/.test(calls.sendMessage[calls.sendMessage.length - 1].text || ''));
    check('/disk -> local answer with real numbers (GB), no AI call',
      gotDisk && calls.completions === completionsBeforeDisk
        && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('دیسک'),
      `sends=${JSON.stringify(calls.sendMessage.slice(-1))}`);

    // /start in DM -> menu message with an inline keyboard
    const sendsBeforeStart = calls.sendMessage.length;
    enqueueUpdate(dmMsg(21, '/start'));
    const gotMenu = await waitFor(() => {
      const m = calls.sendMessage[calls.sendMessage.length - 1];
      return calls.sendMessage.length > sendsBeforeStart && m && m.reply_markup
        && JSON.stringify(m.reply_markup).includes('راهنما');
    });
    check('/start -> menu message carries an inline keyboard', gotMenu,
      `sends=${JSON.stringify(calls.sendMessage.slice(-1))}`);

    // Confirm تایید: /clear-memory -> confirm buttons -> تایید -> انجام شد
    const sendsBeforeClear1 = calls.sendMessage.length;
    enqueueUpdate(dmMsg(22, '/clear-memory'));
    const gotConfirm = await waitFor(() => !!lastConfirmCallback('yes', sendsBeforeClear1));
    let confirmYesOk = false;
    if (gotConfirm) {
      const editsBefore = calls.editMessageText.length;
      enqueueUpdate(callbackUpdate(23, lastConfirmCallback('yes', sendsBeforeClear1)));
      confirmYesOk = await waitFor(() =>
        calls.editMessageText.slice(editsBefore).some((c) => (c.text || '').includes('انجام شد')));
    }
    check('confirm تایید -> action runs, message edited to انجام شد', confirmYesOk);

    // Confirm لغو: /clear-memory -> لغو -> لغو شد
    const sendsBeforeClear2 = calls.sendMessage.length;
    enqueueUpdate(dmMsg(24, '/clear-memory'));
    const gotConfirm2 = await waitFor(() => !!lastConfirmCallback('no', sendsBeforeClear2));
    let confirmNoOk = false;
    if (gotConfirm2) {
      const editsBefore = calls.editMessageText.length;
      enqueueUpdate(callbackUpdate(25, lastConfirmCallback('no', sendsBeforeClear2)));
      confirmNoOk = await waitFor(() =>
        calls.editMessageText.slice(editsBefore).some((c) => (c.text || '').includes('لغو شد')));
    }
    check('confirm لغو -> message edited to لغو شد', confirmNoOk);

    // Menu callback: menu:disk -> answerCallbackQuery + info message
    const answersBefore = calls.answerCallbackQuery.length;
    const sendsBeforeMenu = calls.sendMessage.length;
    enqueueUpdate(callbackUpdate(26, 'menu:disk'));
    const gotMenuInfo = await waitFor(() =>
      calls.answerCallbackQuery.length > answersBefore
      && calls.sendMessage.length > sendsBeforeMenu
      && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('دیسک'));
    check('menu callback -> answerCallbackQuery + info message', gotMenuInfo);

    // /cancel stops a running /scan task
    const sendsBeforeScan = calls.sendMessage.length;
    enqueueUpdate(dmMsg(27, '/scan'));
    const scanStarted = await waitFor(() =>
      calls.sendMessage.slice(sendsBeforeScan).some((c) => (c.text || '').includes('٪')));
    let cancelOk = false;
    if (scanStarted) {
      const editsBefore = calls.editMessageText.length;
      enqueueUpdate(dmMsg(28, '/cancel'));
      cancelOk = await waitFor(() =>
        calls.editMessageText.slice(editsBefore).some((c) => (c.text || '').includes('لغو شد')), 6000);
    }
    check('/cancel -> running /scan task stops, message edited to لغو شد', cancelOk);
    await waitForQuiet();

    // Callback from a non-allowed user -> ignored entirely
    const answersBefore2 = calls.answerCallbackQuery.length;
    const countsBeforeCb = counts();
    enqueueUpdate(callbackUpdate(29, 'menu:disk', 12));
    await sleep(800);
    check('callback from non-allowed user -> ignored',
      calls.answerCallbackQuery.length === answersBefore2 && counts() === countsBeforeCb);

    // /model -> picker with model buttons, current one marked
    const sendsBeforeModel = calls.sendMessage.length;
    enqueueUpdate(dmMsg(30, '/model'));
    const gotPicker = await waitFor(() => {
      const m = calls.sendMessage[calls.sendMessage.length - 1];
      return calls.sendMessage.length > sendsBeforeModel && m && m.reply_markup
        && JSON.stringify(m.reply_markup).includes('model:set:');
    });
    check('/model -> model picker with model buttons', gotPicker);

    // model:set -> switches the model; the next AI call uses the new model
    const completionsBeforeModel = calls.completions;
    const pickerMsg = calls.sendMessage[calls.sendMessage.length - 1];
    const setBtn = (pickerMsg.reply_markup.inline_keyboard.flat())
      .find((b) => b.callback_data === 'model:set:gemini-2.5-flash');
    let modelSwitchOk = false;
    if (setBtn) {
      enqueueUpdate(callbackUpdate(31, 'model:set:gemini-2.5-flash'));
      await sleep(800);
      enqueueUpdate(dmMsg(32, 'سلام دوباره'));
      modelSwitchOk = await waitFor(() =>
        calls.completions > completionsBeforeModel
        && calls.completionBodies[calls.completionBodies.length - 1].model === 'gemini-2.5-flash');
    }
    check('model:set -> later AI answers use the picked model', modelSwitchOk);
    await waitForQuiet();

    // /new -> context reset; /memory then shows 0 turns
    enqueueUpdate(dmMsg(33, '/new'));
    const gotNew = await waitFor(() =>
      calls.sendMessage.some((c) => (c.text || '').includes('گفت‌وگوی تازه')));
    let newOk = false;
    if (gotNew) {
      const sendsBeforeMem = calls.sendMessage.length;
      enqueueUpdate(dmMsg(34, '/memory'));
      newOk = await waitFor(() => calls.sendMessage.length > sendsBeforeMem
        && (calls.sendMessage[calls.sendMessage.length - 1].text || '').replace(/<[^>]+>/g, '').includes('0 نوبت'));
    }
    check('/new -> context reset, /memory shows 0 turns', newOk);

    // /foobar -> deterministic unknown-command reply, NEVER an AI answer
    const completionsBeforeFoobar = calls.completions;
    const sendsBeforeFoobar = calls.sendMessage.length;
    enqueueUpdate(dmMsg(35, '/foobar'));
    const gotUnknown = await waitFor(() => calls.sendMessage.length > sendsBeforeFoobar
      && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('نمی‌شناسم'));
    check('/foobar -> unknown-command reply, no AI call',
      gotUnknown && calls.completions === completionsBeforeFoobar
        && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('/help'),
      `sends=${JSON.stringify(calls.sendMessage.slice(-1))}`);

    // /access in DM -> answers (group-only note), no AI call
    const sendsBeforeAccess = calls.sendMessage.length;
    enqueueUpdate(dmMsg(36, '/access'));
    const gotAccess = await waitFor(() => calls.sendMessage.length > sendsBeforeAccess);
    check('/access in DM -> answers (group-only note)',
      gotAccess && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('گروه'));

    // Secrets: store -> label-only confirmation, chmod 600, not in memory file
    const sendsBeforeSecret = calls.sendMessage.length;
    enqueueUpdate(dmMsg(37, 'ذخیره تست‌کلید: test-value-123'));
    const gotSecretConfirm = await waitFor(() => calls.sendMessage.length > sendsBeforeSecret
      && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('تست‌کلید'));
    let secretStoreOk = false;
    if (gotSecretConfirm) {
      const confirmText = calls.sendMessage[calls.sendMessage.length - 1].text || '';
      let modeOk = false;
      let fileHasValue = false;
      try {
        modeOk = (fs.statSync(TEST_SECRETS_FILE).mode & 0o777) === 0o600;
        fileHasValue = fs.readFileSync(TEST_SECRETS_FILE, 'utf8').includes('test-value-123');
      } catch { /* file missing */ }
      let memHasValue = false;
      try { memHasValue = fs.readFileSync(TEST_MEMORY_FILE, 'utf8').includes('test-value-123'); } catch { /* no file */ }
      secretStoreOk = !confirmText.includes('test-value-123') && modeOk && fileHasValue && !memHasValue;
    }
    check('secret store -> label-only confirm, chmod 600, value not in memory file', secretStoreOk);

    // Secrets: /secrets lists the label, never the value
    const sendsBeforeList = calls.sendMessage.length;
    enqueueUpdate(dmMsg(38, '/secrets'));
    const gotList = await waitFor(() => calls.sendMessage.length > sendsBeforeList);
    check('/secrets -> lists label only, never the value',
      gotList && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('تست‌کلید')
        && !(calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('test-value-123'));

    // Secrets: get by name returns that one secret
    const sendsBeforeGet = calls.sendMessage.length;
    enqueueUpdate(dmMsg(39, 'کلید تست‌کلید رو بده'));
    const gotSecret = await waitFor(() => calls.sendMessage.length > sendsBeforeGet
      && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('test-value-123'));
    check('secret get by name -> returns that one secret', gotSecret);

    // Secrets in a group -> DM-only reply, value never stored
    const sendsBeforeGroupSecret = calls.sendMessage.length;
    enqueueUpdate(groupMsg(40, '@testbot ذخیره گروه‌کلید: group-secret-value'));
    const gotGroupSecret = await waitFor(() => calls.sendMessage.length > sendsBeforeGroupSecret
      && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('چت خصوصی'));
    let groupSecretOk = false;
    if (gotGroupSecret) {
      try { groupSecretOk = !fs.readFileSync(TEST_SECRETS_FILE, 'utf8').includes('group-secret-value'); } catch { groupSecretOk = true; }
    }
    check('secret in group -> DM-only reply, value never stored', groupSecretOk);

    // Secret from a non-allowed user -> ignored silently
    const countsBeforeSecretDm = counts();
    enqueueUpdate({
      update_id: 41,
      message: {
        message_id: 71, chat: { id: 12, type: 'private' },
        from: { id: 12, first_name: 'B' }, text: 'ذخیره بد: bad-value',
      },
    });
    await sleep(800);
    check('secret from non-allowed user -> ignored', counts() === countsBeforeSecretDm);

    // Status message appears BEFORE the first AI token (slow Gemini)
    slowGemini = true;
    const sendsBeforeSlow = calls.sendMessage.length;
    const editsBeforeSlow = calls.editMessageText.length;
    enqueueUpdate(dmMsg(42, 'آهسته جواب بده'));
    const statusFirst = await waitFor(() =>
      calls.sendMessage.slice(sendsBeforeSlow).some((c) => (c.text || '').includes('در حال پردازش')), 8000);
    await waitFor(() =>
      calls.editMessageText.slice(editsBeforeSlow).some((c) => c.text === 'سلام! چطوری؟'), 12000);
    slowGemini = false;
    check('slow answer -> status message before the first AI token', statusFirst);
    await waitForQuiet();

    // Gemini 429 -> honest quota notice naming the alternative
    failGemini = true;
    failGeminiStatus = 429;
    const sendsBefore429 = calls.sendMessage.length;
    enqueueUpdate(groupMsg(43, '@testbot سهمیه'));
    const gotQuota = await waitFor(() =>
      calls.editMessageText.some((c) => (c.text || '').includes('سهمیه')),
      8000);
    check('Gemini 429 -> honest quota notice naming the alternative',
      calls.sendMessage.length > sendsBefore429 && gotQuota);
    failGemini = false;
    failGeminiStatus = 500;
    await waitForQuiet();


    // ---- Acceptance: the five commands from the user's 02:38 screenshot ----
    // Each must answer with REAL data from a dedicated handler, never an
    // AI ramble, and must not touch the AI at all. (Router hard rule:
    // any message starting with "/" never reaches the AI.)
    function findCallback(pred) {
      for (let i = calls.sendMessage.length - 1; i >= 0; i--) {
        const m = calls.sendMessage[i];
        if (!m.reply_markup) continue;
        const b = (m.reply_markup.inline_keyboard || []).flat().find(pred);
        if (b) return b.callback_data;
      }
      return null;
    }
    function findCallbackInEdits(pred) {
      for (let i = calls.editMessageText.length - 1; i >= 0; i--) {
        const m = calls.editMessageText[i];
        if (!m.reply_markup) continue;
        const b = (m.reply_markup.inline_keyboard || []).flat().find(pred);
        if (b) return b.callback_data;
      }
      return null;
    }
    function lastSendText() {
      const m = calls.sendMessage[calls.sendMessage.length - 1];
      return (m && m.text) || '';
    }

    // /start in a GROUP (the screenshot case) -> welcome card + grid, no AI
    let cBefore = calls.completions;
    let sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(50, '@testbot /start'));
    let startOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('امکانات')
      && JSON.stringify(calls.sendMessage[calls.sendMessage.length - 1].reply_markup || {}).includes('welcome:toggle')
      && JSON.stringify(calls.sendMessage[calls.sendMessage.length - 1].reply_markup || {}).includes('راهنما'));
    check('ACCEPT /start (group) -> welcome card + toggle + grid, no AI ramble, no AI call',
      startOk && calls.completions === cBefore
        && !lastSendText().includes('رفیق'));

    // /limits in a GROUP -> real Codespaces limits, no AI
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(51, '@testbot /limits'));
    let limitsOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('120') && lastSendText().includes('30')
      && lastSendText().includes('32 GB') && lastSendText().includes('8 GB'));
    check('ACCEPT /limits (group) -> real limits (120 core-h, 30 min idle, 32 GB, 8 GB), no AI call',
      limitsOk && calls.completions === cBefore
        && !lastSendText().includes('خط قرمز'));

    // /status in a GROUP -> real status (uptime, polling, model, GB), no AI
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(52, '@testbot /status'));
    let statusOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('روشن از') && lastSendText().includes('پولینگ')
      && lastSendText().includes('gemini-3.5-flash-lite') && lastSendText().includes('GB'));
    check('ACCEPT /status (group) -> real status (uptime, polling, model, RAM), no AI call',
      statusOk && calls.completions === cBefore
        && !lastSendText().includes('آرومه'));

    // /disk in a GROUP -> real numbers, never "no server access", no AI
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(53, '@testbot /disk'));
    let diskOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('آزاد') && /GB/.test(lastSendText()));
    check('ACCEPT /disk (group) -> real df numbers, never "no server access", no AI call',
      diskOk && calls.completions === cBefore
        && !lastSendText().includes('دسترسی ندارم'));

    // /model in a GROUP -> real picker with the current model, no AI
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(54, '@testbot /model'));
    let modelOk = await waitFor(() => calls.sendMessage.length > sBefore
      && JSON.stringify(calls.sendMessage[calls.sendMessage.length - 1].reply_markup || {}).includes('model:set:')
      && JSON.stringify(calls.sendMessage[calls.sendMessage.length - 1].reply_markup || {}).includes('✓')
      && lastSendText().includes('مدل گفت‌وگو'));
    check('ACCEPT /model (group) -> real picker with current model, no AI call',
      modelOk && calls.completions === cBefore);

    // The same five in DM (the screenshot commands work there too)
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(55, '/limits'));
    const dmLimitsOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('120') && lastSendText().includes('32 GB'));
    check('ACCEPT /limits (DM) -> real limits, no AI call',
      dmLimitsOk && calls.completions === cBefore);
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(56, '/status'));
    const dmStatusOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('روشن از') && lastSendText().includes('gemini-3.5-flash-lite'));
    check('ACCEPT /status (DM) -> real status, no AI call',
      dmStatusOk && calls.completions === cBefore);
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(57, '/disk'));
    const dmDiskOk = await waitFor(() => calls.sendMessage.length > sBefore
      && /GB/.test(lastSendText()) && !lastSendText().includes('دسترسی ندارم'));
    check('ACCEPT /disk (DM) -> real numbers, never "no server access", no AI call',
      dmDiskOk && calls.completions === cBefore);

    // Welcome toggle: expand the capability list in place
    const toggleData = findCallback((b) => b.callback_data === 'welcome:toggle');
    let toggleOk = false;
    if (toggleData) {
      const editsBefore = calls.editMessageText.length;
      enqueueUpdate(callbackUpdate(59, toggleData));
      toggleOk = await waitFor(() =>
        calls.editMessageText.slice(editsBefore).some((c) => (c.text || '').includes('امکانات ∧')
          && (c.text || '').includes('زیرنویس')));
    }
    check('welcome toggle -> capability list expands in place', toggleOk);

    // /disk answer is HTML-formatted (bold + code)
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(60, '/disk'));
    const fmtOk = await waitFor(() => {
      const m = calls.sendMessage[calls.sendMessage.length - 1];
      return calls.sendMessage.length > sBefore && m && m.parse_mode === 'HTML'
        && (m.text || '').includes('<b>') && (m.text || '').includes('<code>');
    });
    check('/disk -> HTML formatted (bold + code)', fmtOk);

    // < & > in an AI answer are escaped, message still lands as HTML
    geminiChunks = ['a < b & c'];
    const editsBeforeHtml = calls.editMessageText.length;
    enqueueUpdate(dmMsg(61, 'تست اچ‌تی‌ام‌ال'));
    const htmlOk = await waitFor(() =>
      calls.editMessageText.slice(editsBeforeHtml).some((c) => (c.text || '').includes('&lt;')
        && (c.text || '').includes('&amp;') && c.parse_mode === 'HTML'), 8000);
    geminiChunks = ['سلام! ', 'چطوری؟'];
    check('AI answer with < & > -> escaped, sent as HTML, never fails', htmlOk);
    await waitForQuiet();

    // /disk next-step button is wired: tapping it runs the action
    const memBtn = findCallback((b) => b.callback_data === 'cmd:memory');
    let nextOk = false;
    if (memBtn) {
      sBefore = calls.sendMessage.length;
      enqueueUpdate(callbackUpdate(62, memBtn));
      nextOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('حافظه'));
    }
    check('/disk next-step button -> tapping runs its action (memory)', nextOk);

    // Scan pause/resume from its control bar, then completes
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(63, '/scan'));
    const scanSeen = await waitFor(() =>
      calls.sendMessage.slice(sBefore).some((c) => (c.text || '').includes('٪')));
    let pauseOk = false;
    if (scanSeen) {
      const pauseData = findCallback((b) => (b.callback_data || '').endsWith(':pause'));
      if (pauseData) {
        const editsBeforePause = calls.editMessageText.length;
        enqueueUpdate(callbackUpdate(64, pauseData));
        const paused = await waitFor(() =>
          calls.editMessageText.slice(editsBeforePause).some((c) => (c.text || '').includes('متوقف موقت')));
        if (paused) {
          const resumeData = findCallbackInEdits((b) => (b.callback_data || '').endsWith(':resume'));
          if (resumeData) {
            const editsBeforeResume = calls.editMessageText.length;
            enqueueUpdate(callbackUpdate(65, resumeData));
            pauseOk = await waitFor(() =>
              calls.editMessageText.slice(editsBeforeResume).some((c) => (c.text || '').includes('انجام شد')), 8000);
          }
        }
      }
    }
    check('scan pause/resume -> paused from its button, resumed, completes', pauseOk);
    await waitForQuiet();

    // sendChatAction: typing during a text answer
    check('sendChatAction -> typing recorded for text answers',
      calls.sendChatAction.some((c) => c.action === 'typing'));

    // Group name-call: owner gets a relevant answer
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(66, 'مینی هرمس، دیسک چقدر آزاد است؟'));
    const nameOk = await waitFor(() => calls.sendMessage.length > sBefore);
    check('group name-call (owner) -> relevant answer', nameOk);
    await waitForQuiet();

    // Group name-call: non-owner (no grant yet) -> silence
    const beforeName2 = counts();
    enqueueUpdate(groupMsgFrom(67, 'مینی هرمس سلام', 8526474500));
    await sleep(800);
    check('group name-call (non-owner, no grant) -> silence', counts() === beforeName2);

    // "مینی" inside another word does not trigger
    const beforeName3 = counts();
    enqueueUpdate(groupMsg(68, 'مینیمال چیست؟'));
    await sleep(800);
    check('"مینی" inside another word -> no trigger', counts() === beforeName3);

    // Name-call with no question -> short clarification
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(69, 'مینی هرمس'));
    const clarifyOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('موضوع چیه'));
    check('name-call with no question -> short clarification', clarifyOk);

    // Owner grant: reply "دسترسی بده فقط ترجمه" to B's message
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(70, 'مینی هرمس بهش دسترسی بده فقط ترجمه', {
      reply_to_message: { message_id: 99, from: { id: 8526474500, first_name: 'B' } },
    }));
    const grantOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('دسترسی ترجمه') && lastSendText().includes('داده شد'));
    check('owner reply-grant -> translate access given, confirmed in group', grantOk);

    // Granted user: translate request works
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsgFrom(71, '@testbot اینو ترجمه کن', 8526474500));
    const grantUseOk = await waitFor(() => calls.sendMessage.length > sBefore);
    check('granted user -> granted task (translate) works', grantUseOk);
    await waitForQuiet();

    // Granted user: anything else gets a short refusal
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsgFrom(72, '@testbot دیسک چقدره', 8526474500));
    const grantRefuseOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('فقط دسترسی'));
    check('granted user -> other task refused politely', grantRefuseOk);

    // Grant for a secrets task is refused
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(73, 'مینی هرمس بهش دسترسی بده کلید', {
      reply_to_message: { message_id: 99, from: { id: 8526474500, first_name: 'B' } },
    }));
    const grantSecretOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('فقط مالک'));
    check('grant for secrets -> refused, stays owner-only', grantSecretOk);

    // Expired grant stops working (1-second grant, then wait)
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(74, 'مینی هرمس بهش دسترسی بده فقط ترجمه برای ۱ ثانیه', {
      reply_to_message: { message_id: 99, from: { id: 8526474500, first_name: 'B' } },
    }));
    const grantShortOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('دسترسی ترجمه'));
    let expiredOk = false;
    if (grantShortOk) {
      await sleep(1500);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(groupMsgFrom(75, '@testbot اینو ترجمه کن', 8526474500));
      expiredOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('تمام شده'));
    }
    check('expired grant -> stops working, bot says so', expiredOk);

    // Revoke: owner takes the access back, user goes silent
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(76, 'مینی هرمس بهش دسترسی بده فقط ترجمه', {
      reply_to_message: { message_id: 99, from: { id: 8526474500, first_name: 'B' } },
    }));
    const regrantOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('دسترسی ترجمه'));
    let revokeOk = false;
    if (regrantOk) {
      sBefore = calls.sendMessage.length;
      enqueueUpdate(groupMsg(77, 'دسترسی رو بگیر', {
        reply_to_message: { message_id: 99, from: { id: 8526474500, first_name: 'B' } },
      }));
      revokeOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('لغو شد'));
    }
    check('revoke -> access removed, confirmed', revokeOk);
    const beforeRevokeUse = counts();
    enqueueUpdate(groupMsgFrom(78, '@testbot اینو ترجمه کن', 8526474500));
    await sleep(800);
    check('revoked user -> silence again', counts() === beforeRevokeUse);

    // File: .txt document -> ack naming the file, then AI summary with content
    const compBeforeTxt = calls.completions;
    const getFileBeforeTxt = calls.getFile.length;
    sBefore = calls.sendMessage.length;
    enqueueUpdate({
      update_id: 79,
      message: {
        message_id: 109, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' },
        document: { file_id: 'txt-file', file_name: 'notes.txt', file_size: 30, mime_type: 'text/plain' },
      },
    });
    const txtAck = await waitFor(() => calls.sendMessage.length > sBefore
      && calls.sendMessage.some((c) => (c.text || '').includes('notes.txt')));
    const txtAi = await waitFor(() => calls.completions > compBeforeTxt
      && JSON.stringify(calls.completionBodies[calls.completionBodies.length - 1]).includes('hello file content'), 8000);
    check('document .txt -> ack names the file, AI reads its content',
      txtAck && txtAi && calls.getFile.length > getFileBeforeTxt);
    await waitForQuiet();

    // File: caption on a document is the instruction for THAT file
    const compBeforeCap = calls.completions;
    enqueueUpdate({
      update_id: 80,
      message: {
        message_id: 110, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' },
        caption: 'خلاصه کن',
        document: { file_id: 'txt-file', file_name: 'notes.txt', file_size: 30, mime_type: 'text/plain' },
      },
    });
    const capOk = await waitFor(() => calls.completions > compBeforeCap
      && JSON.stringify(calls.completionBodies[calls.completionBodies.length - 1]).includes('hello file content'), 8000);
    check('caption on a document -> routed to the file flow, not chat', capOk);
    await waitForQuiet();

    // DM working file: file, then a separate text message (no reply) applies to it
    sBefore = calls.sendMessage.length;
    enqueueUpdate({
      update_id: 81,
      message: {
        message_id: 111, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' },
        document: { file_id: 'txt-file', file_name: 'notes.txt', file_size: 30, mime_type: 'text/plain' },
      },
    });
    await waitFor(() => calls.sendMessage.length > sBefore);
    await waitForQuiet();
    const compBeforeWork = calls.completions;
    enqueueUpdate(dmMsg(82, 'خلاصه‌اش کن'));
    const workOk = await waitFor(() => calls.completions > compBeforeWork
      && JSON.stringify(calls.completionBodies[calls.completionBodies.length - 1]).includes('hello file content'), 8000);
    check('DM working file -> next message (no reply) applies to the file', workOk);
    await waitForQuiet();

    // File over 20 MB -> plain Persian limit message, no download attempt
    const getFileBeforeBig = calls.getFile.length;
    sBefore = calls.sendMessage.length;
    enqueueUpdate({
      update_id: 83,
      message: {
        message_id: 112, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' },
        document: { file_id: 'big-file', file_name: 'big.mp4', file_size: 25 * 1024 * 1024, mime_type: 'video/mp4' },
      },
    });
    const bigOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('۲۰ مگابایت'));
    check('file over 20 MB -> plain Persian limit message, no getFile',
      bigOk && calls.getFile.length === getFileBeforeBig);

    // SRT: deterministic defect audit + fix button sends a corrected file
    sBefore = calls.sendMessage.length;
    enqueueUpdate({
      update_id: 84,
      message: {
        message_id: 113, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' },
        document: { file_id: 'srt-file', file_name: 'subs.srt', file_size: 300, mime_type: 'text/plain' },
      },
    });
    const srtOk = await waitFor(() => calls.sendMessage.length > sBefore
      && calls.sendMessage.some((c) => (c.text || '').includes('ایراد')));
    let fixOk = false;
    if (srtOk) {
      const fixData = findCallback((b) => b.callback_data === 'file:fix');
      if (fixData) {
        const docsBefore = calls.sendDocument.length;
        enqueueUpdate(callbackUpdate(85, fixData));
        fixOk = await waitFor(() => calls.sendDocument.length > docsBefore
          && calls.sendDocument[calls.sendDocument.length - 1].includes('fixed.srt')
          && calls.sendDocument[calls.sendDocument.length - 1].includes('00:00:05,040'), 8000);
      }
    }
    check('SRT -> defect audit + fix button sends corrected file (overlap fixed)',
      srtOk && fixOk);
    await waitForQuiet();

    // GIF: photo + Persian text -> real GIF sent back (ffmpeg + Pillow pipeline)
    const animBefore = calls.sendAnimation.length;
    enqueueUpdate({
      update_id: 86,
      message: {
        message_id: 114, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' },
        caption: 'گیف سلام دنیا',
        photo: [{ file_id: 'photo-file', file_size: 100, width: 1, height: 1 }],
      },
    });
    const gifOk = await waitFor(() => calls.sendAnimation.length > animBefore
      && calls.sendAnimation[calls.sendAnimation.length - 1].includes('.gif'), 15000);
    check('GIF -> photo + Persian text produces a real GIF file', gifOk);
    await waitForQuiet();

    // Inline: allowlisted user gets an article; stranger gets nothing
    const iqBefore = calls.answerInlineQuery.length;
    enqueueUpdate({
      update_id: 87,
      inline_query: { id: 'iq1', from: { id: 1055945969, first_name: 'A' }, query: 'سلام' },
    });
    const iqOk = await waitFor(() => calls.answerInlineQuery.length > iqBefore
      && (calls.answerInlineQuery[calls.answerInlineQuery.length - 1].results || []).length === 1
      && calls.answerInlineQuery[calls.answerInlineQuery.length - 1].results[0].type === 'article', 8000);
    check('inline query (allowlisted) -> article result with the answer', iqOk);
    const iqBefore2 = calls.answerInlineQuery.length;
    enqueueUpdate({
      update_id: 88,
      inline_query: { id: 'iq2', from: { id: 12, first_name: 'B' }, query: 'سلام' },
    });
    const iqStrangerOk = await waitFor(() => calls.answerInlineQuery.length > iqBefore2
      && (calls.answerInlineQuery[calls.answerInlineQuery.length - 1].results || []).length === 0
      && (calls.answerInlineQuery[calls.answerInlineQuery.length - 1].switch_pm_text || '').includes('فقط برای کاربران مجاز'));
    check('inline query (stranger) -> empty result, never the answer', iqStrangerOk);

    // Identity: "من کی ام؟" gets the real owner answer
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(89, 'من کی ام؟'));
    const whoOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('علیرضا'));
    check('"من کی ام؟" -> real owner answer (Alireza)', whoOk);

    // Approval-card Edit: tap Edit, send corrected text, card re-issued, تایید works
    const sendsBeforeClear3 = calls.sendMessage.length;
    enqueueUpdate(dmMsg(90, '/clear-memory'));
    const gotConfirm3 = await waitFor(() => !!lastConfirmCallback('edit', sendsBeforeClear3));
    let editFlowOk = false;
    if (gotConfirm3) {
      const editsBefore = calls.editMessageText.length;
      enqueueUpdate(callbackUpdate(91, lastConfirmCallback('edit', sendsBeforeClear3)));
      const asked = await waitFor(() =>
        calls.editMessageText.slice(editsBefore).some((c) => (c.text || '').includes('متن درست را بفرست')));
      if (asked) {
        const editsBefore2 = calls.editMessageText.length;
        enqueueUpdate(dmMsg(92, 'حافظه‌ی من را پاک کن'));
        const reissued = await waitFor(() =>
          calls.editMessageText.slice(editsBefore2).some((c) => (c.text || '').includes('حافظه‌ی من را پاک کن')));
        if (reissued) {
          const editsBefore3 = calls.editMessageText.length;
          enqueueUpdate(callbackUpdate(93, lastConfirmCallback('yes', sendsBeforeClear3)));
          editFlowOk = await waitFor(() =>
            calls.editMessageText.slice(editsBefore3).some((c) => (c.text || '').includes('انجام شد')));
        }
      }
    }
    check('approval-card Edit -> corrected text re-issues the card, تایید runs it', editFlowOk);


    // /run: allowed read-only command runs; anything else is refused
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(94, '/run node --version'));
    const runOk = await waitFor(() => calls.sendMessage.length > sBefore
      && /v\d+\.\d+\.\d+/.test(lastSendText()));
    check('/run node --version -> runs, real output', runOk);
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(95, '/run rm -rf /'));
    const runNoOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('مجاز نیست'));
    check('/run rm -rf / -> refused, never executed', runNoOk);

    // /gif command: asks for media, then the next photo becomes a GIF
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(96, '/gif سلام دنیا'));
    const gifCmdOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('عکس یا ویدیو'));
    let gifCmdFlowOk = false;
    if (gifCmdOk) {
      const animBefore2 = calls.sendAnimation.length;
      enqueueUpdate({
        update_id: 97,
        message: {
          message_id: 115, chat: { id: 1055945969, type: 'private' },
          from: { id: 1055945969, first_name: 'A' },
          photo: [{ file_id: 'photo-file', file_size: 100, width: 1, height: 1 }],
        },
      });
      gifCmdFlowOk = await waitFor(() => calls.sendAnimation.length > animBefore2
        && calls.sendAnimation[calls.sendAnimation.length - 1].includes('.gif'), 15000);
    }
    check('/gif command -> asks for media, next photo becomes a GIF', gifCmdOk && gifCmdFlowOk);
    await waitForQuiet();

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
    try { fs.unlinkSync(TEST_MEMORY_FILE); } catch { /* already gone */ }
    try { fs.unlinkSync(TEST_SECRETS_FILE); } catch { /* already gone */ }
  }
})().catch((err) => {
  console.error('test crashed:', err);
  process.exit(1);
});
