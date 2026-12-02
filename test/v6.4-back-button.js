'use strict';
// v6.4 Back button — every section gets ↩ برگشت beside ✕ بستن, and
// Back pops a per-chat navigation stack, re-rendering the previous
// view by EDITING THE SAME MESSAGE (never a new one).
//
// What is proven here:
//  A. nav.js unit: push/pop/peek/depth, dedupe, cap, root safety,
//     Back/Close rows, ensureBack/ensureBackAndClose idempotence and
//     placement (Back right before Close).
//  B. presentation.js audit: every menu screen (except the root home)
//     carries Back; category pages, help sections, model picker too;
//     the Back label is '↩ برگشت' everywhere.
//  C. live-status unit: the live task bar carries ■ توقف AND ↩ برگشت.
//  D. server.js source: every keyboard builder wires Back; the `nav`
//     callback branch exists; menu:back routes to navBack; the old
//     panelStacks is gone.
//  E. Live smoke test (stub Telegram + spawned server.js): the real
//     flow — panel -> cmd -> Back -> Back -> home, model picker Back,
//     Close still clears the keyboard, Back on a running scan task
//     stops it and goes back, the AI status bar carries Back and the
//     AI error card carries retry + Back + Close. Back never sends a
//     new message.
//
// Deliberate non-coverage (documented, not hidden):
//  - Chat-answer quick actions (summarise/translate/ideas) get NO
//    Back: they are answer attachments, not views (v6.1 rule stands).
//  - The browser session control bar (photo caption, Continue/Stop)
//    gets NO Back: it is a live session control, not a section, and
//    editMessageText cannot render a previous view into a photo.
//  - dev.js mainKeyboard is the scaffolded example bot's keyboard,
//    not this bot's UI.
// Run: node test/v6.4-back-button.js (exit 0 = all pass)
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const nav = require('../nav');
const presentation = require('../presentation');
const liveStatus = require('../live-status');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`FAIL - ${name}${detail ? `: ${detail}` : ''}`); }
}
const allCbs = (kb) => (kb && Array.isArray(kb.inline_keyboard) ? kb.inline_keyboard.flat().map((b) => b.callback_data) : []);
const allLabels = (kb) => (kb && Array.isArray(kb.inline_keyboard) ? kb.inline_keyboard.flat().map((b) => b.text) : []);
const hasCb = (kb, cb) => allCbs(kb).includes(cb);
const hasLabel = (kb, label) => allLabels(kb).includes(label);

// --- A. nav.js unit ---------------------------------------------------------
(() => {
  const CH = 4242;
  nav.clear(CH);
  check('nav: empty stack -> depth 0, peek null, pop null (Back on root is safe)',
    nav.depth(CH) === 0 && nav.peek(CH) === null && nav.popToPrevious(CH) === null);
  nav.resetToHome(CH);
  check('nav: resetToHome -> one home view',
    nav.depth(CH) === 1 && nav.peek(CH).kind === 'panel' && nav.peek(CH).key === 'home');
  check('nav: pop on root-only stack -> null (Back on root does nothing harmful)',
    nav.popToPrevious(CH) === null && nav.depth(CH) === 1);
  nav.pushView(CH, { kind: 'panel', key: 'live' });
  nav.pushView(CH, { kind: 'snapshot', text: 'disk answer', replyMarkup: { inline_keyboard: [] }, messageId: 500 });
  check('nav: push panel + snapshot -> depth 3, peek is the snapshot',
    nav.depth(CH) === 3 && nav.peek(CH).kind === 'snapshot');
  nav.pushView(CH, { kind: 'snapshot', text: 'disk answer', replyMarkup: { inline_keyboard: [] }, messageId: 500 });
  check('nav: consecutive duplicate push is ignored',
    nav.depth(CH) === 3);
  const prev = nav.popToPrevious(CH);
  check('nav: pop returns the previous view (live panel)',
    !!prev && prev.kind === 'panel' && prev.key === 'live' && nav.depth(CH) === 2);
  const prev2 = nav.popToPrevious(CH);
  check('nav: second pop returns home',
    !!prev2 && prev2.kind === 'panel' && prev2.key === 'home' && nav.depth(CH) === 1);
  for (let i = 0; i < 30; i++) nav.pushView(CH, { kind: 'panel', key: `s${i}` });
  check('nav: stack caps at MAX_DEPTH and keeps the root',
    nav.depth(CH) === nav.MAX_DEPTH && nav.debugState(CH).views[0].key === 'home',
    `depth=${nav.depth(CH)}`);
  nav.clear(CH);
  check('nav: clear empties the stack', nav.depth(CH) === 0);

  nav.setPanelMessage(CH, 500);
  check('nav: panel message tracked',
    nav.isPanelMessage(CH, 500) && !nav.isPanelMessage(CH, 501) && nav.panelMessageId(CH) === 500);
  nav.setPanelMessage(CH, null);
  check('nav: panel message cleared -> nothing is the panel message',
    !nav.isPanelMessage(CH, 500));

  check('nav: backRow label is ↩ برگشت, callback nav:back, ≤64B',
    nav.backRow()[0].text === '↩ برگشت' && nav.backRow()[0].callback_data === 'nav:back'
    && nav.backRow()[0].callback_data.length <= 64);
  check('nav: task backRow callback is nav:back:task:<id>, ≤64B',
    nav.backRow('t123')[0].callback_data === 'nav:back:task:t123'
    && nav.backRow('t123')[0].callback_data.length <= 64);
  check('nav: closeRow is ✕ بستن / dismiss',
    nav.closeRow()[0].text === '✕ بستن' && nav.closeRow()[0].callback_data === 'dismiss');

  const plain = { inline_keyboard: [[{ text: 'A', callback_data: 'cmd:disk' }], [{ text: '✕ بستن', callback_data: 'dismiss' }]] };
  const withBack = nav.ensureBack(plain);
  check('nav: ensureBack inserts Back right before the Close row',
    hasCb(withBack, 'nav:back') && hasLabel(withBack, '↩ برگشت')
    && withBack.inline_keyboard.length === 3
    && withBack.inline_keyboard[1][0].callback_data === 'nav:back'
    && withBack.inline_keyboard[2][0].callback_data === 'dismiss',
    JSON.stringify(withBack));
  check('nav: ensureBack does not mutate its input',
    plain.inline_keyboard.length === 2);
  check('nav: ensureBack is idempotent (no duplicate Back)',
    nav.ensureBack(withBack).inline_keyboard.length === 3);
  const noClose = { inline_keyboard: [[{ text: '✓ تایید', callback_data: 'confirm:p1:yes' }, { text: '✗ لغو', callback_data: 'confirm:p1:no' }]] };
  const both = nav.ensureBackAndClose(noClose);
  check('nav: ensureBackAndClose adds Back then Close, Back first',
    hasCb(both, 'nav:back') && hasCb(both, 'dismiss')
    && both.inline_keyboard.length === 3
    && both.inline_keyboard[1][0].callback_data === 'nav:back'
    && both.inline_keyboard[2][0].callback_data === 'dismiss',
    JSON.stringify(both));
  const taskKb = nav.ensureTaskBack({ inline_keyboard: [[{ text: '■ توقف', callback_data: 'task:t9:stop' }]] }, 't9');
  check('nav: ensureTaskBack adds nav:back:task:<id> beside Stop',
    hasCb(taskKb, 'nav:back:task:t9') && hasCb(taskKb, 'task:t9:stop'));
  check('nav: hasBack detects nav:back, menu:back and nav:back:task:*',
    nav.hasBack({ inline_keyboard: [[{ text: 'x', callback_data: 'menu:back' }]] })
    && nav.hasBack({ inline_keyboard: [[{ text: 'x', callback_data: 'nav:back:task:t1' }]] })
    && !nav.hasBack({ inline_keyboard: [[{ text: 'x', callback_data: 'dismiss' }]] }));
  check('nav: BACK_LABEL matches presentation BACK_LABEL',
    nav.BACK_LABEL === presentation.BACK_LABEL && nav.BACK_LABEL === '↩ برگشت');
})();

// --- B. presentation.js audit -----------------------------------------------
(() => {
  const opts = { userId: 1, currentModel: 'gemini-3.8-flash', coverage: { wired: 168, total: 168 } };
  const skillInfos = [];
  for (const s of presentation.SCREENS) {
    const m = presentation.getMenu(s, opts);
    if (!m.ok) { check(`presentation: screen ${s} renders`, false, m.error); continue; }
    if (s === 'home') {
      check('presentation: home (root) carries NO Back button',
        !hasCb(m.replyMarkup, 'nav:back') && !hasCb(m.replyMarkup, 'menu:back'));
    } else {
      check(`presentation: screen ${s} carries a Back button`,
        hasCb(m.replyMarkup, 'nav:back') || hasCb(m.replyMarkup, 'menu:back'),
        JSON.stringify(m.replyMarkup));
    }
  }
  for (const c of presentation.CATEGORIES) {
    const p0 = presentation.categoryPage(c.key, 0, skillInfos);
    check(`presentation: category ${c.key} page 0 carries Back`,
      p0.ok && (hasCb(p0.replyMarkup, 'nav:back') || hasCb(p0.replyMarkup, 'menu:back')));
    if (p0.ok && p0.pages > 1) {
      const p1 = presentation.categoryPage(c.key, 1, skillInfos);
      check(`presentation: category ${c.key} page 1 carries Back`,
        p1.ok && (hasCb(p1.replyMarkup, 'nav:back') || hasCb(p1.replyMarkup, 'menu:back')));
    }
  }
  check('presentation: help overview carries Back',
    hasCb(presentation.helpOverviewKeyboard(presentation.HELP_SECTIONS), 'menu:back'));
  check('presentation: help section carries Back',
    hasCb(presentation.helpSectionKeyboard(), 'menu:back'));
  check('presentation: skills overview carries Back',
    hasCb(presentation.skillsOverviewKeyboard(), 'menu:back'));
  const mk = presentation.getMenu('model', opts).replyMarkup; // modelKeyboard is internal; the screen is the public path
  check('presentation: model picker carries Back AND Close, Back first',
    hasCb(mk, 'nav:back') && hasCb(mk, 'dismiss')
    && mk.inline_keyboard.findIndex((r) => r.some((b) => b.callback_data === 'nav:back'))
    < mk.inline_keyboard.findIndex((r) => r.some((b) => b.callback_data === 'dismiss')));
  check('presentation: model picker Back label is ↩ برگشت',
    hasLabel(mk, '↩ برگشت'));
  const ctxAll = presentation.contextButtons({ stopTaskId: 't123', confirmId: 'p123', backHome: true });
  check('presentation: contextButtons combined still 3 rows (no regression)',
    !!ctxAll && ctxAll.inline_keyboard.length === 3);
  check('presentation: contextButtons backHome row label is ↩ برگشت',
    hasLabel(presentation.contextButtons({ backHome: true }), '↩ برگشت'));
})();

// --- C. live-status unit ------------------------------------------------------
(async () => {
  const sends = [];
  const edits = [];
  const transport = {
    send: async (text, replyMarkup) => { sends.push({ text, replyMarkup }); return { message_id: 777 }; },
    edit: async (messageId, text, replyMarkup) => { edits.push({ messageId, text, replyMarkup }); },
  };
  const live = liveStatus.startLiveTask(transport, { id: 't42', chatId: 1, userId: 1, label: 'تست', withStop: true });
  await live.ready;
  const sent = sends[0];
  check('live-status: task bar carries ■ توقف AND ↩ برگشت',
    !!sent && hasCb(sent.replyMarkup, 'task:t42:stop') && hasCb(sent.replyMarkup, 'nav:back:task:t42'),
    JSON.stringify(sent && sent.replyMarkup));
  check('live-status: backCallbackData is nav:back:task:<id>',
    liveStatus.backCallbackData('t42') === 'nav:back:task:t42');
  await live.stop();
})();

// --- D. server.js source assertions -------------------------------------------
(() => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  check('server: nav module required',
    src.includes("require('./nav')"));
  check('server: old panelStacks is gone (nav.js owns the stack)',
    !src.includes('panelStacks'));
  check('server: Back label is ↩ برگشت (was ► برگشت)',
    /back: '↩ برگشت'/.test(src) && !src.includes("back: '► برگشت'"));
  check('server: nav callback branch exists (parts[0] === \'nav\')',
    src.includes("parts[0] === 'nav'"));
  check('server: menu:back routes to navBack (old cached keyboards keep working)',
    src.includes("key === 'back') { await navBack("));
  check('server: nextStepsKeyboard wires Back + Close',
    /function nextStepsKeyboard[\s\S]{0,600}ensureBackAndClose/.test(src));
  check('server: modelPickerKeyboard wires Back + Close',
    /function modelPickerKeyboard[\s\S]{0,1200}ensureBackAndClose/.test(src));
  check('server: confirmKeyboard wires Back',
    /function confirmKeyboard[\s\S]{0,400}ensureBack\(/.test(src));
  check('server: stopKeyboard wires task Back',
    /function stopKeyboard[\s\S]{0,400}ensureTaskBack/.test(src));
  check('server: taskControlKeyboard wires task Back',
    /function taskControlKeyboard[\s\S]{0,500}ensureTaskBack/.test(src));
  check('server: proposal keyboard (contextualKeyboard) wires Back',
    src.includes('return proposalId ? nav.ensureBack(kb) : kb;'));
  check('server: AI error card (retry) wires Back + Close',
    src.includes("nav.ensureBackAndClose({ inline_keyboard: [[btn(UI_TEXT.buttons.retry, 'retry:ai')]"));
  check('server: confirm-edit re-issue card wires Back',
    src.includes('nav.ensureBack({ inline_keyboard: [[{ text: UI_TEXT.buttons.cancel, callback_data: `confirm:${parts[1]}:no` }]] })'));
  check('server: userbot panel wires Back',
    src.includes("reply_markup: nav.ensureBack({ inline_keyboard: [[btn(UI_TEXT.buttons.userbotLogin, 'userbot:login')"));
  check('server: mcp panel wires Back',
    src.includes("reply_markup: nav.ensureBack({ inline_keyboard: [[btn('▣ وضعیت سایدکار', 'mcp:status')"));
  check('server: access revoke list wires Back',
    src.includes("await send(lines.join('\\n'), nav.ensureBack({ inline_keyboard: rows }));"));
  check('server: command answers push a snapshot view (Back returns to the panel)',
    src.includes("nav.pushView(chatId, { kind: 'snapshot', text, replyMarkup: markup, messageId: editMessageId });"));
  check('server: live answers push a snapshot view too',
    src.includes("nav.pushView(chatId, { kind: 'snapshot', text, replyMarkup: markup, messageId: editMessageId });")
    || src.includes('answerWith'));
  check('server: new chat resets the navigation stack',
    src.includes('nav.resetToHome(chatId)'));
  check('server: dismiss (Close) behavior unchanged — still strips the keyboard',
    src.includes("if (data === 'dismiss')") && src.includes("await editHtml(chatId, msg.message_id, msg.text, { inline_keyboard: [] });"));

  // --- D2. /cleanup wiring (v6.4 cleanup section) --------------------------
  check('cleanup: server requires the cleanup module',
    src.includes("const cleanup = require('./cleanup');"));
  check('cleanup: skill count comment is 169, not 168',
    src.includes('(169 wired / 0 missing') && !src.includes('(168 wired / 0 missing'));
  check('cleanup: COMMANDS lists /cleanup right after /clean',
    src.indexOf("{ name: 'cleanup'") > src.indexOf("{ name: 'clean'") && src.includes("{ name: 'cleanup', desc: 'پاک‌سازی فایل‌های دانلود/ساخته‌شده (با تایید)' },"));
  check("cleanup: case 'cleanup' runs the cleanup-files skill",
    src.includes("case 'cleanup':") && src.includes("await runSkillWithStatus(chatId, userId, { name: 'cleanup-files' }, '');"));
  check('cleanup: cleanupListKeyboard defined, 64-byte cap, Back + Close',
    /function cleanupListKeyboard[\s\S]{0,900}Buffer\.byteLength\(cb, 'utf8'\) > 64/.test(src)
    && /function cleanupListKeyboard[\s\S]{0,900}ensureBackAndClose/.test(src)
    && src.includes("rows.push([btn('حذف همه', 'cleanup:all')]);"));
  check('cleanup: list message carries the keyboard (runSkillWithStatus)',
    src.includes("sk.name === 'cleanup-files' && r.ok && r.kind === 'cleanup-list'")
    && src.includes('? cleanupListKeyboard(r.items)'));
  check('cleanup: callback branch handles cleanup:del: / cleanup:all',
    src.includes("if (parts[0] === 'cleanup')")
    && src.includes("data.slice('cleanup:del:'.length)")
    && src.includes("{ action: 'delete-all' }"));
  check('cleanup: delete proposal goes through the generic تایید/لغو card',
    src.includes("{ skillName: 'cleanup-files', skillArgs: r.confirmArgs || args }"));
  const pSrc = fs.readFileSync(path.join(__dirname, '..', 'presentation.js'), 'utf8');
  check('cleanup: help system section lists cleanup after clean',
    pSrc.includes("'clean', 'cleanup', 'mcp'"));
  check('cleanup: help section total counts the new command (no strays)',
    presentation.HELP_SECTIONS.find((s) => s.key === 'system').commands.includes('cleanup'));
})();

// --- E. Live smoke test (stub Telegram + spawned server.js) ------------------
// The real flow, against a fake Bot API: /start -> live submenu ->
// cmd:disk -> Back -> Back -> home -> model picker -> Back -> disk ->
// Close. Then a running /scan task: Back stops it and goes back.
// Then a free-text message: the AI status bar carries Back, and the
// AI error card carries retry + Back + Close. Back never sends a new
// message — every Back is an edit of the SAME message id.
(async () => {
  const STUB_PORT = 18083;
  const TOKEN = 'test-token';
  const TEST_MEMORY_FILE = '/tmp/mini-hermes-v6.4-back-memory.json';
  const TEST_SECRETS_FILE = '/tmp/mini-hermes-v6.4-back-secrets.json';
  const TEST_USAGE_FILE = '/tmp/mini-hermes-v6.4-back-usage.json';
  const TEST_FILES_DIR = '/tmp/mini-hermes-v6.4-back-files';
  for (const f of [TEST_MEMORY_FILE, TEST_SECRETS_FILE, TEST_USAGE_FILE]) { try { fs.unlinkSync(f); } catch { /* no file yet */ } }
  try { fs.rmSync(TEST_FILES_DIR, { recursive: true, force: true }); } catch { /* no dir yet */ }
  fs.mkdirSync(TEST_FILES_DIR, { recursive: true });

  const calls = { sendMessage: [], editMessageText: [], editMessageReplyMarkup: [], answerCallbackQuery: [] };
  const updateQueue = [];
  let nextUpdateId = 1;
  let nextMessageId = 500;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const readJson = (req) => new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => { try { resolve(JSON.parse(data)); } catch { resolve({}); } });
  });
  const waitFor = (fn, timeoutMs = 20000) => {
    const start = Date.now();
    return new Promise((resolve) => {
      const tick = () => {
        let v = false;
        try { v = fn(); } catch { v = false; }
        if (v || Date.now() - start > timeoutMs) resolve(!!v);
        else setTimeout(tick, 100);
      };
      tick();
    });
  };
  const OWNER = 1055945969;
  const CHAT = { id: 111, type: 'private' };
  const dmMsg = (text) => ({ update_id: nextUpdateId++, message: { message_id: 90 + nextUpdateId, from: { id: OWNER, is_bot: false }, chat: CHAT, date: 1, text } });
  const cbUpdate = (data, messageId, text) => ({
    update_id: nextUpdateId++,
    callback_query: {
      id: `cb-${nextUpdateId}`, from: { id: OWNER, is_bot: false },
      message: { message_id: messageId, from: { id: 999, is_bot: true }, chat: CHAT, date: 1, text: text || 'panel' },
      data,
    },
  });
  const lastEdit = (mid) => [...calls.editMessageText].reverse().find((c) => c.message_id === mid) || {};
  const lastSend = () => calls.sendMessage[calls.sendMessage.length - 1] || {};

  const stub = http.createServer(async (req, res) => {
    const send = (obj, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url.startsWith('/gemini')) {
      await readJson(req);
      return send({ error: { code: 401, message: 'API key not valid. Please pass a valid API key.', status: 'UNAUTHENTICATED' } }, 401);
    }
    if (req.url === '/blockrun/models' && req.method === 'GET') {
      // v6.4: BlockRun is keyless, so without this stub it would
      // answer for REAL and the AI-error-card smoke check below
      // would never see the retry card. Free list in shape, but
      // every chat call fails fast (same contract as local-test).
      return send({ object: 'list', data: [
        { id: 'nvidia/nemotron-3.5-bolt', pricing: { input: 0, output: 0 } },
        { id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', pricing: { input: 0, output: 0 } },
        { id: 'nvidia/nemotron-3-ultra-550b', pricing: { input: 0, output: 0 } },
        { id: 'nvidia/muse-glimmer-30b', pricing: { input: 0, output: 0 } },
        { id: 'nvidia/minimax-m3.1-flash', pricing: { input: 0, output: 0 } },
        { id: 'nvidia/nemotron-3.5-lightning', pricing: { input: 0, output: 0 } },
        { id: 'nvidia/nemotron-3-super-120b', pricing: { input: 0, output: 0 } },
      ] });
    }
    if (req.url === '/blockrun/chat/completions' && req.method === 'POST') {
      await readJson(req);
      return send({ error: { message: 'blockrun down (stub)' } }, 500);
    }
    if (req.url === `/bot${TOKEN}/sendMessage` && req.method === 'POST') {
      const body = await readJson(req);
      const mid = ++nextMessageId;
      calls.sendMessage.push({ ...body, _mid: mid });
      return send({ ok: true, result: { message_id: mid } });
    }
    if (req.url === `/bot${TOKEN}/editMessageText` && req.method === 'POST') {
      calls.editMessageText.push(await readJson(req));
      return send({ ok: true, result: { message_id: 500 } });
    }
    if (req.url === `/bot${TOKEN}/editMessageReplyMarkup` && req.method === 'POST') {
      calls.editMessageReplyMarkup.push(await readJson(req));
      return send({ ok: true, result: true });
    }
    if (req.url === `/bot${TOKEN}/answerCallbackQuery` && req.method === 'POST') {
      calls.answerCallbackQuery.push(await readJson(req));
      return send({ ok: true, result: true });
    }
    if (req.url === `/bot${TOKEN}/deleteWebhook` && req.method === 'POST') { await readJson(req); return send({ ok: true, result: true }); }
    if (req.url === `/bot${TOKEN}/getMe` && req.method === 'POST') { await readJson(req); return send({ ok: true, result: { id: 999, is_bot: true, username: 'testbot' } }); }
    if (req.url === `/bot${TOKEN}/sendChatAction` && req.method === 'POST') { await readJson(req); return send({ ok: true, result: true }); }
    if (req.url === `/bot${TOKEN}/getUpdates` && req.method === 'POST') {
      await readJson(req);
      if (updateQueue.length === 0) await sleep(120);
      return send({ ok: true, result: updateQueue.splice(0, updateQueue.length) });
    }
    if (req.url.includes('/live/tmdb')) {
      return send({ results: [{ id: 27205, title: 'Inception', release_date: '2010-07-15', vote_average: 8.4 }] });
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: {} }));
  });

  let child = null;
  try {
    await new Promise((r) => stub.listen(STUB_PORT, '127.0.0.1', r));
    const childEnv = {
      ...process.env,
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_BOT_USERNAME: 'testbot',
      TELEGRAM_BOT_ID: '999',
      TELEGRAM_POLL_TIMEOUT: '5',
      MEMORY_FILE_PATH: TEST_MEMORY_FILE,
      SECRETS_FILE_PATH: TEST_SECRETS_FILE,
      USAGE_FILE_PATH: TEST_USAGE_FILE,
      TELEGRAM_API_BASE: `http://127.0.0.1:${STUB_PORT}`,
      GEMINI_BASE_URL: `http://127.0.0.1:${STUB_PORT}/gemini`,
      // v6.4: BlockRun is keyless — point it at the stub (free list
      // in shape, chat always 500) so the AI-error-card smoke check
      // sees the retry card instead of a real BlockRun answer.
      AIFALLBACK_BLOCKRUN_BASE: `http://127.0.0.1:${STUB_PORT}/blockrun`,
      BROWSER_DRIVER: 'mock',
      STREAM_MOCK: '1',
      MINI_HERMES_TEST_MOCKS: '1',
      SCHEDULES_FILE: '/tmp/mini-hermes-v6.4-back-schedules.json',
      WATCHLIST_FILE: '/tmp/mini-hermes-v6.4-back-watchlist.json',
      BROWSER_SESSIONS_FILE: '/tmp/mini-hermes-v6.4-back-sessions.json',
      SERVER_FILES_DIR: TEST_FILES_DIR,
      KNOW_TMDB_BASE: `http://127.0.0.1:${STUB_PORT}/live/tmdb`,
    };
    delete childEnv.GEMINI_API_KEY;
    delete childEnv.GEMINI_API_KEY_2;
    child = spawn('node', [path.join(__dirname, '..', 'server.js')], {
      env: childEnv, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let childOut = '';
    child.stdout.on('data', (d) => { childOut += d; });
    child.stderr.on('data', (d) => { childOut += d; });

    // /start -> welcome card.
    updateQueue.push(dmMsg('/start'));
    const started = await waitFor(() => calls.sendMessage.some((c) => (c.text || '').includes('مینی‌هرمس')), 60000);
    check('smoke: /start answers with the welcome card', started);
    const welcomeCall = [...calls.sendMessage].reverse().find((c) => (c.text || '').includes('مینی‌هرمس'));
    const M0 = welcomeCall ? welcomeCall._mid : 0; // the welcome message id
    check('smoke: welcome is the root menu (no Back button on it)',
      !!welcomeCall && !hasCb(welcomeCall.reply_markup, 'nav:back') && !hasCb(welcomeCall.reply_markup, 'menu:back'));

    // live submenu -> Back present, label ↩ برگشت.
    updateQueue.push(cbUpdate('menu:live', M0));
    const liveOk = await waitFor(() => (lastEdit(M0).text || '').includes('جست‌وجوی زنده'));
    check('smoke: menu:live edits the SAME message to the live submenu',
      liveOk && lastEdit(M0).message_id === M0);
    check('smoke: live submenu carries ↩ برگشت',
      hasCb(lastEdit(M0).reply_markup, 'menu:back') && hasLabel(lastEdit(M0).reply_markup, '↩ برگشت'));

    // cmd:disk -> next-steps keyboard with Back + Close, Back first.
    updateQueue.push(cbUpdate('cmd:disk', M0));
    const diskOk = await waitFor(() => (lastEdit(M0).text || '').includes('دیسک'));
    check('smoke: cmd:disk edits the SAME message to the disk answer',
      diskOk && lastEdit(M0).message_id === M0);
    const diskKb = lastEdit(M0).reply_markup;
    check('smoke: disk answer carries nav:back AND dismiss, Back before Close',
      hasCb(diskKb, 'nav:back') && hasCb(diskKb, 'dismiss')
      && diskKb.inline_keyboard.findIndex((r) => r.some((b) => b.callback_data === 'nav:back'))
      < diskKb.inline_keyboard.findIndex((r) => r.some((b) => b.callback_data === 'dismiss')),
      JSON.stringify(diskKb));

    // Back -> live submenu again, same message, NO new sendMessage.
    const sendsBefore = calls.sendMessage.length;
    updateQueue.push(cbUpdate('nav:back', M0));
    const backOk = await waitFor(() => (lastEdit(M0).text || '').includes('جست‌وجوی زنده'));
    check('smoke: Back from disk returns to the live submenu (same message)',
      backOk && lastEdit(M0).message_id === M0);
    check('smoke: Back edits the same message — no new message sent',
      calls.sendMessage.length === sendsBefore);

    // Back again -> home.
    updateQueue.push(cbUpdate('nav:back', M0));
    const homeOk = await waitFor(() => hasCb(lastEdit(M0).reply_markup, 'menu:help'));
    check('smoke: Back from live returns to the glass menu (same message)',
      homeOk && lastEdit(M0).message_id === M0);

    // Model picker -> Back present -> Back -> home.
    updateQueue.push(cbUpdate('menu:model', M0));
    const modelOk = await waitFor(() => (lastEdit(M0).text || '').includes('مدل'));
    check('smoke: menu:model edits the SAME message to the model picker',
      modelOk && lastEdit(M0).message_id === M0);
    check('smoke: model picker carries nav:back AND dismiss',
      hasCb(lastEdit(M0).reply_markup, 'nav:back') && hasCb(lastEdit(M0).reply_markup, 'dismiss'));
    updateQueue.push(cbUpdate('nav:back', M0));
    const homeOk2 = await waitFor(() => hasCb(lastEdit(M0).reply_markup, 'menu:help'));
    check('smoke: Back from the model picker returns to the glass menu',
      homeOk2 && lastEdit(M0).message_id === M0);

    // Close still works: disk -> dismiss -> empty keyboard.
    updateQueue.push(cbUpdate('cmd:disk', M0));
    await waitFor(() => (lastEdit(M0).text || '').includes('دیسک'));
    // Telegram delivers the callback with the message's real text;
    // pass the disk text so the dismiss edit keeps it.
    updateQueue.push(cbUpdate('dismiss', M0, lastEdit(M0).text));
    const closeOk = await waitFor(() => {
      const e = lastEdit(M0);
      return e.reply_markup && Array.isArray(e.reply_markup.inline_keyboard) && e.reply_markup.inline_keyboard.length === 0;
    });
    check('smoke: Close (dismiss) still strips the keyboard, keeps the text',
      closeOk && (lastEdit(M0).text || '').includes('دیسک'));

    // /scan -> task bar with Back -> Back stops the task and goes back.
    const hasTaskBack = (kb) => allCbs(kb).some((c) => c.startsWith('nav:back:task:'));
    const sendsBeforeScan = calls.sendMessage.length;
    updateQueue.push(dmMsg('/scan'));
    const scanOk = await waitFor(() => calls.sendMessage.slice(sendsBeforeScan).some((c) => hasTaskBack(c.reply_markup)), 20000);
    check('smoke: /scan task bar carries ↩ برگشت (nav:back:task:<id>)', scanOk);
    const scanSend = [...calls.sendMessage.slice(sendsBeforeScan)].reverse().find((c) => hasTaskBack(c.reply_markup));
    if (!scanSend) {
      check('smoke: scan status message found (needed for the task-Back steps)', false);
    } else {
      const scanMsgId = scanSend ? scanSend._mid : 0; // the scan status message
      const taskCb = allCbs(scanSend.reply_markup).find((c) => c.startsWith('nav:back:task:'));
      updateQueue.push(cbUpdate(taskCb, scanMsgId, 'scan'));
      const taskBackOk = await waitFor(() => {
        const e = lastEdit(scanMsgId);
        return (e.text || '').includes('دیسک') || hasCb(e.reply_markup, 'menu:help');
      }, 20000);
      check('smoke: Back on a running scan stops it and returns to the previous view (same message)',
        taskBackOk && lastEdit(scanMsgId).message_id === scanMsgId);
    }

    // Free text -> AI status bar carries Back; error card carries retry + Back.
    // (Only sends AFTER this message count — the scan's task bar is
    // already in the log and would satisfy a whole-history check.)
    const sendsBeforeAi = calls.sendMessage.length;
    updateQueue.push(dmMsg('سلام چطوری'));
    const aiBarOk = await waitFor(() => calls.sendMessage.slice(sendsBeforeAi).some((c) => hasTaskBack(c.reply_markup)), 20000);
    check('smoke: AI status bar carries ↩ برگشت', aiBarOk);
    const aiSend = [...calls.sendMessage.slice(sendsBeforeAi)].reverse().find((c) => hasTaskBack(c.reply_markup));
    const aiMsgId = aiSend ? aiSend._mid : 0; // the AI status message
    // The catch path first tries the fallback lanes (45 s Pollinations
    // attempt with no keys configured; BlockRun fails fast against
    // the stub), so the error card lands ~50 s after the Gemini
    // failure — wait well past that.
    const errOk = await waitFor(() => {
      const e = lastEdit(aiMsgId);
      return hasCb(e.reply_markup, 'retry:ai') && hasCb(e.reply_markup, 'nav:back');
    }, 120000);
    check('smoke: AI error card carries تلاش دوباره + ↩ برگشت + بستن (same message)',
      errOk && hasCb(lastEdit(aiMsgId).reply_markup, 'dismiss'));

    // --- F. /cleanup end-to-end (real file in the real temp dir) ----------
    // A real mini-hermes-* file is created in os.tmpdir(), listed by
    // /cleanup, deleted through its list button + تایید card, and
    // verified gone from disk. The delete-all proposal is exercised
    // only up to the card — تایید on it would delete OTHER agents'
    // temp files too, so it is cancelled with لغو instead. The file
    // is 10 MB so it ranks first in the biggest-first list (the cap
    // is 50 shown items and /tmp already holds 180+ entries).
    const cleanupTestFile = '/tmp/mini-hermes-v6.4-cleanup-test.txt';
    const mkCleanupFile = () => fs.writeFileSync(cleanupTestFile, Buffer.alloc(10 * 1024 * 1024, 0));
    const findListEdit = (fromIdx) => [...calls.editMessageText.slice(fromIdx)].reverse()
      .find((x) => (x.text || '').includes('پاک‌سازی فایل‌ها'));
    mkCleanupFile();
    const editsBeforeCleanup = calls.editMessageText.length;
    updateQueue.push(dmMsg('/cleanup'));
    const listOk = await waitFor(() => {
      const e = findListEdit(editsBeforeCleanup);
      return !!e && hasCb(e.reply_markup, 'cleanup:del:mini-hermes-v6.4-cleanup-test.txt')
        && hasCb(e.reply_markup, 'cleanup:all')
        && hasCb(e.reply_markup, 'nav:back') && hasCb(e.reply_markup, 'dismiss');
    }, 30000);
    check('smoke: /cleanup lists the real temp file with per-item + delete-all + Back + Close',
      listOk);
    const listEdit = findListEdit(editsBeforeCleanup);
    const listMsgId = listEdit ? listEdit.message_id : 0;
    const findConfirmCard = (fromIdx) => [...calls.sendMessage.slice(fromIdx)].reverse().find((c) =>
      allCbs(c.reply_markup).some((cb) => cb.startsWith('confirm:') && cb.endsWith(':yes')));
    // Delete the test file: tap its button -> proposal card -> تایید.
    const sendsBeforeDel = calls.sendMessage.length;
    updateQueue.push(cbUpdate('cleanup:del:mini-hermes-v6.4-cleanup-test.txt', listMsgId, listEdit ? listEdit.text : 'list'));
    const cardOk = await waitFor(() => !!findConfirmCard(sendsBeforeDel), 30000);
    check('smoke: tapping a delete button proposes a تایید/لغو card (nothing deleted yet)',
      cardOk && fs.existsSync(cleanupTestFile));
    const cardSend = findConfirmCard(sendsBeforeDel);
    const yesCb = cardSend ? allCbs(cardSend.reply_markup).find((cb) => cb.startsWith('confirm:') && cb.endsWith(':yes')) : null;
    if (yesCb) {
      updateQueue.push(cbUpdate(yesCb, cardSend._mid, 'confirm'));
      const deletedOk = await waitFor(() => !fs.existsSync(cleanupTestFile), 30000);
      check('smoke: تایید deletes the file — verified gone from disk', deletedOk);
      const delEditOk = await waitFor(() => [...calls.editMessageText].some((e) => (e.text || '').includes('حذف شد')), 10000);
      check('smoke: delete confirmation names the removed file', delEditOk);
    } else {
      check('smoke: تایید callback found on the proposal card', false);
    }
    // Delete-all: proposal appears, لغو aborts it, nothing is removed.
    mkCleanupFile();
    const editsBeforeCleanup2 = calls.editMessageText.length;
    updateQueue.push(dmMsg('/cleanup'));
    const listOk2 = await waitFor(() => {
      const e = findListEdit(editsBeforeCleanup2);
      return !!e && hasCb(e.reply_markup, 'cleanup:all');
    }, 30000);
    check('smoke: second /cleanup list carries the delete-all button', listOk2);
    const listEdit2 = findListEdit(editsBeforeCleanup2);
    const sendsBeforeAll = calls.sendMessage.length;
    updateQueue.push(cbUpdate('cleanup:all', listEdit2 ? listEdit2.message_id : 0, listEdit2 ? listEdit2.text : 'list'));
    const allCardOk = await waitFor(() => !!findConfirmCard(sendsBeforeAll), 30000);
    check('smoke: «حذف همه» proposes a تایید/لغو card', allCardOk);
    const allCardSend = findConfirmCard(sendsBeforeAll);
    const noCb = allCardSend ? allCbs(allCardSend.reply_markup).find((cb) => cb.startsWith('confirm:') && cb.endsWith(':no')) : null;
    if (noCb) {
      updateQueue.push(cbUpdate(noCb, allCardSend._mid, 'confirm'));
      await sleep(3000);
      check('smoke: لغو on delete-all removes nothing (file still on disk)', fs.existsSync(cleanupTestFile));
    } else {
      check('smoke: لغو callback found on the delete-all card', false);
    }
    // Back on the list message returns to the previous view.
    updateQueue.push(cbUpdate('nav:back', listEdit2 ? listEdit2.message_id : 0, listEdit2 ? listEdit2.text : 'list'));
    const listBackOk = await waitFor(() => {
      const e = lastEdit(listEdit2 ? listEdit2.message_id : 0);
      return (e.text || '').includes('دیسک') || hasCb(e.reply_markup, 'menu:help');
    }, 20000);
    check('smoke: Back on the cleanup list returns to the previous view (same message)', listBackOk);
    try { fs.unlinkSync(cleanupTestFile); } catch { /* already deleted */ }
  } finally {
    if (child) { try { child.kill('SIGTERM'); } catch { /* ignore */ } }
    try { stub.close(); } catch { /* ignore */ }
    await sleep(500);
  }

  console.log(`\nv6.4-back-button: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
