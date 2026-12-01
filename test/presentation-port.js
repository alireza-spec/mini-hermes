// test/presentation-port.js — Batch K presentation port tests.
// Covers: grouped /help, skill categories as real submenus with
// pagination, mode-activation text, status phases + retry line,
// smart model pick, structured panel answers, and the live menu
// flow (stub Telegram API + spawned server.js, no real network).
// Run: node test/presentation-port.js (exit 0 = all pass)
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const presentation = require('../presentation');
const liveStatus = require('../live-status');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`FAIL - ${name}${detail ? `: ${detail}` : ''}`); }
}

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const SKILLS_DIR = path.join(__dirname, '..', 'skills');

// No astral-plane emoji anywhere in bot UI strings: Persian text and
// the SYMBOLS.md text symbols all live in the BMP.
function hasAstralEmoji(s) {
  return /[\u{10000}-\u{10FFFF}]/u.test(String(s || ''));
}
function allButtons(kb) {
  return (kb.inline_keyboard || []).flat();
}
function keyboardOk(kb) {
  const btns = allButtons(kb);
  if (btns.length > 100) return false;
  return btns.every((b) => Buffer.byteLength(b.callback_data || '', 'utf8') <= 64
    && !hasAstralEmoji(b.text) && String(b.text || '').length > 0);
}

// --- 1. Grouped /help -------------------------------------------------------
const commandNames = [...src.matchAll(/\{ name: '([a-z-]+)', desc:/g)].map((m) => m[1]);
check('/help: COMMANDS registry found in server.js', commandNames.length >= 50, `found ${commandNames.length}`);
const grouped = presentation.groupCommands(commandNames.map((n) => ({ name: n, desc: 'x' })));
const groupedNames = grouped.flatMap((s) => s.commands.map((c) => c.name));
check('/help: every command appears in exactly one section',
  groupedNames.length === commandNames.length && new Set(groupedNames).size === commandNames.length
  && commandNames.every((n) => groupedNames.includes(n)),
  `grouped=${groupedNames.length} commands=${commandNames.length}`);
check('/help: 6 sections, none a wall (max 15 commands)',
  grouped.length === 6 && grouped.every((s) => s.commands.length <= 15),
  JSON.stringify(grouped.map((s) => `${s.key}:${s.commands.length}`)));
check('/help: overview keyboard has one button per section (help:sec:*)',
  (() => {
    const kb = presentation.helpOverviewKeyboard(grouped);
    const cbs = allButtons(kb).map((b) => b.callback_data);
    return grouped.every((s) => cbs.includes(`help:sec:${s.key}`)) && keyboardOk(kb);
  })());
const liveSec = presentation.helpSectionText(grouped.find((s) => s.key === 'live'));
check('/help: live section lists only its commands (short, no wall)',
  liveSec.ok === true && liveSec.text.includes('/search') && liveSec.text.includes('/weather')
  && !liveSec.text.includes('/status') && liveSec.text.split('\n').length <= 10,
  liveSec.text.slice(0, 120));
check('/help: unknown section is refused, not invented',
  presentation.helpSectionText(null).ok === false);

// --- 2. Skill categories -----------------------------------------------------
const onDisk = fs.readdirSync(SKILLS_DIR).filter((f) => f.endsWith('.md') && f !== 'README.md')
  .map((f) => f.replace(/\.md$/, ''));
const listed = presentation.CATEGORIES.flatMap((c) => c.skills);
check('categories: all 12 spec categories present',
  presentation.CATEGORIES.length === 12
  && ['films', 'media', 'downloads', 'social', 'documents', 'dev', 'news-sports', 'games', 'shopping', 'travel', 'finance', 'settings']
    .every((k) => presentation.CATEGORIES.some((c) => c.key === k)));
check('categories: every on-disk skill in exactly one category',
  listed.length === onDisk.length && new Set(listed).size === listed.length
  && onDisk.every((n) => listed.includes(n)),
  `listed=${listed.length} onDisk=${onDisk.length}`);
const skillInfos = onDisk.map((n) => ({ name: n, description: `مهارت ${n}` }));
const mediaPg0 = presentation.categoryPage('media', 0, skillInfos);
check('categories: media page 0 is a 2-col grid of skill buttons',
  mediaPg0.ok === true && mediaPg0.total === 25 && mediaPg0.pages === 2
  && mediaPg0.replyMarkup.inline_keyboard[0].length === 2
  && mediaPg0.replyMarkup.inline_keyboard[0][0].callback_data.startsWith('sk:')
  && keyboardOk(mediaPg0.replyMarkup),
  `total=${mediaPg0.total} pages=${mediaPg0.pages}`);
check('categories: media paginates (pg:media:1 on page 0)',
  allButtons(mediaPg0.replyMarkup).some((b) => b.callback_data === 'pg:media:1'));
const mediaPg1 = presentation.categoryPage('media', 1, skillInfos);
check('categories: media page 1 shows the remaining skills',
  mediaPg1.ok === true && mediaPg1.page === 1
  && allButtons(mediaPg1.replyMarkup).some((b) => b.callback_data === 'sk:watermark')
  && allButtons(mediaPg1.replyMarkup).some((b) => b.callback_data === 'pg:media:0'));
const filmsPg = presentation.categoryPage('films', 0, skillInfos);
check('categories: small category has no pagination row',
  filmsPg.ok === true && filmsPg.pages === 1
  && !allButtons(filmsPg.replyMarkup).some((b) => (b.callback_data || '').startsWith('pg:')));
check('categories: every category page is within button/callback limits',
  presentation.CATEGORIES.every((c) => {
    const pg = presentation.categoryPage(c.key, 0, skillInfos);
    return pg.ok && keyboardOk(pg.replyMarkup);
  }));
check('categories: unknown category is refused, not invented',
  presentation.categoryPage('nope', 0, skillInfos).ok === false);
check('categories: skills overview lists all 12 categories as buttons',
  (() => {
    const kb = presentation.skillsOverviewKeyboard();
    const cbs = allButtons(kb).map((b) => b.callback_data);
    return presentation.CATEGORIES.every((c) => cbs.includes(`menu:cat:${c.key}`)) && keyboardOk(kb);
  })());
check('categories: longest skill callback fits 64 bytes',
  Math.max(...listed.map((n) => Buffer.byteLength(`sk:${n}`, 'utf8'))) <= 64);

// --- 3. Mode activation ------------------------------------------------------
const act = presentation.skillActivationText('film-info-lookup', 'اطلاعات فیلم از TMDB', 'films');
check('mode activation: names the skill + says exactly what to send next',
  act.ok === true && act.text.includes('film-info-lookup') && act.text.includes('فعال شد')
  && act.text.includes('اطلاعات فیلم از TMDB') && act.text.includes('بفرست: نام فیلم یا سریال را بفرست')
  && !hasAstralEmoji(act.text),
  act.text);

// --- 4. Structured answers ---------------------------------------------------
const panel = presentation.formatPanel('● وضعیت ربات', [
  { heading: 'ربات', lines: ['روشن از ۵ دقیقه پیش', 'رم: ۱۰۰ MB'] },
  { heading: 'مدل', lines: ['مدل زنده: gemini-3.8-flash'] },
  { heading: 'خالی', lines: [] },
]);
check('formatPanel: bold title + bold section headings, empty sections skipped',
  panel.startsWith('<b>● وضعیت ربات</b>') && panel.includes('<b>ربات:</b>')
  && panel.includes('<b>مدل:</b>') && !panel.includes('خالی'),
  panel);
const long = presentation.formatPanel('t', [
  { heading: 'h', lines: ['1', '2', '3', '4', '5', '6', '7', '8'] },
]);
check('formatPanel: caps a section at 6 lines with an overflow line',
  long.includes('و 2 تای دیگر…') && !long.includes('\n7') && !long.includes('\n8'), long);

// --- 5. Status phases + retry ----------------------------------------------
const pillSearch = presentation.statusPill(Date.now() - 5000, 'searching');
const pillThink = presentation.statusPill(Date.now() - 12000, 'thinking');
check('status pill: searching phase says Searching… with real elapsed',
  pillSearch.ok === true && /Working — 5s — Searching…/.test(pillSearch.text), pillSearch.text);
check('status pill: thinking phase says Thinking… with real elapsed',
  pillThink.ok === true && /Working — 1\ds — Thinking…/.test(pillThink.text), pillThink.text);
check('status pill: free Persian text still works (back-compat)',
  /Working — 1\ds — در حال جست‌وجو/.test(presentation.statusPill(Date.now() - 12000, 'در حال جست‌وجو').text));
check('status pill: retry-backoff line format',
  presentation.retryLine(1, 3) === 'error — retry backoff (1/3)'
  && presentation.retryLine(2, 3) === 'error — retry backoff (2/3)');
check('server: phaseStatus renders Searching… / Thinking… per phase',
  src.includes("phaseKinds: ['thinking', 'searching', 'thinking']")
  && src.includes("kinds[i] === 'searching' ? 'Searching…' : 'Thinking…'"));
check('server: retry line is surfaced from geminiStreamBody via onRetry',
  src.includes('onRetry') && src.includes('presentation.retryLine(attempt, total)'));

// --- 6. Smart pick -----------------------------------------------------------
const pick = presentation.smartPick({
  models: ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite'],
  probeResults: [
    { model: 'gemini-3.8-flash', ok: true, ms: 1200 },
    { model: 'gemini-3-flash-preview', ok: true, ms: 800 },
    { model: 'gemini-3.5-flash-lite', ok: true, ms: 600 },
  ],
  latencies: {},
});
check('smart pick: best = strongest live, fastest = lowest measured, cheapest = lite',
  pick.best === 'gemini-3.8-flash' && pick.fastest === 'gemini-3.5-flash-lite'
  && pick.cheapest === 'gemini-3.5-flash-lite'
  && /600/.test(pick.reasons.fastest) && /Lite/.test(pick.reasons.cheapest),
  JSON.stringify(pick));
const pickLat = presentation.smartPick({
  models: ['gemini-3.8-flash', 'gemini-3-flash-preview'],
  probeResults: [
    { model: 'gemini-3.8-flash', ok: true, ms: 500 },
    { model: 'gemini-3-flash-preview', ok: true, ms: 900 },
  ],
  latencies: { 'gemini-3.8-flash': 2500, 'gemini-3-flash-preview': 700 },
});
check('smart pick: fastest prefers recorded call latency over probe ms',
  pickLat.fastest === 'gemini-3-flash-preview', JSON.stringify(pickLat));
const pickDead = presentation.smartPick({
  models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
  probeResults: [{ model: 'gemini-3.8-flash', ok: false }, { model: 'gemini-3.5-flash-lite', ok: true, ms: 400 }],
  latencies: {},
});
check('smart pick: a dead strongest model is skipped, lite still picked',
  pickDead.best === 'gemini-3.5-flash-lite', JSON.stringify(pickDead));
check('smart pick: no live model at all -> nulls, never an invented name',
  (() => {
    const p = presentation.smartPick({ models: [], probeResults: [], latencies: {} });
    return p.best === null && p.fastest === null && p.cheapest === null;
  })());
check('smart pick: text shows pick + why in one line each',
  (() => {
    const t = presentation.smartPickText(pick);
    return t.includes('بهترین:') && t.includes('gemini-3.8-flash')
      && t.includes('سریع‌ترین:') && t.includes('ارزون‌ترین:');
  })());

// --- 7. Server wiring (source) ----------------------------------------------
check('server: requires presentation.js',
  /require\('\.\/presentation'\)/.test(src));
check('server: main menu has a skills row (menu:skills)',
  src.includes("'menu:skills'") && src.includes('b.skills'));
check('server: panelScreen answers skills + dynamic cat:/helpsec: screens',
  src.includes("case 'skills':") && src.includes("key.startsWith('cat:')")
  && src.includes("key.startsWith('helpsec:')"));
check('server: callbacks route menu:cat, pg:, sk:, help:sec, model:smart',
  src.includes("key === 'cat'") && src.includes("parts[0] === 'pg'")
  && src.includes("parts[0] === 'sk'") && src.includes("parts[0] === 'help' && parts[1] === 'sec'")
  && src.includes("parts[1] === 'smart'"));
check('server: model picker has the three smart options on top',
  src.includes("model:smart:best") && src.includes("model:smart:fastest")
  && src.includes("model:smart:cheapest"));
check('server: per-model latencies are recorded (probe + AI calls)',
  src.includes('recordModelLatency(model, r.ms)')
  && src.includes('recordModelLatency(usedModel, firstByteMs)'));
check('server: skill tap arms a pending skill for the next message',
  src.includes('pendingSkill.set(userId') && src.includes('pendingSkill.has(userId)')
  && src.includes('runSkillWithStatus'));
check('server: system prompt has the always-on presentation rules',
  src.includes('هرگز «باشه» خالی نگو') && src.includes('در حال جست‌وجو…')
  && src.includes('یک کارت حالت بفرست'));
check('server: system prompt has the full Persian colloquial rules',
  src.includes('می‌رم، می‌خوام، می‌گم') && src.includes('«خا» (ممنوعه)')
  && src.includes('رک و پوست‌کنده') && src.includes('هرگز رشتی/گیلکی حرف نزن'));
check('server: system prompt has the accuracy rule (say plainly when uncheckable)',
  src.includes('رک بگو نمی‌شود بررسی‌اش کرد'));
check('server: system prompt has the execution-first rule (never announce without doing)',
  src.includes('قانون اجرا-اول') && src.includes('هرگز «انجام شد» نگو مگر ابزار واقعی اجرا شده')
  && src.includes('تحویل داده شد:'));
check('server: system prompt has the standing honesty rule (done claim needs execution + verification)',
  src.includes('قانون صداقت') && src.includes('پیام موفقیت فقط بعد از مرحله‌ی تایید می‌آید')
  && src.includes('مدرک تایید') && src.includes('هیچ استثنایی ندارد'));
check('server: factory/services/tools are NOT orphaned (menu buttons + screens + handlers)',
  src.includes("'menu:factory'") && src.includes("'menu:services'") && src.includes("'menu:tools'")
  && src.includes("case 'factory':") && src.includes("case 'services':") && src.includes("case 'tools':")
  && src.includes("parts[0] === 'factory'") && src.includes("parts[0] === 'tools'"));
check('server: panel answers use the structured formatPanel template',
  (src.match(/presentation\.formatPanel\(/g) || []).length >= 4);

// --- 7b. Contextual buttons + callback audit + approval gate -------------
check('contextButtons: no options -> no keyboard (never a canned grid)',
  presentation.contextButtons({}) === undefined
  && presentation.contextButtons() === undefined);
const ctxStop = presentation.contextButtons({ stopTaskId: 't123' });
check('contextButtons: stop-only -> one Stop row, task:<id>:stop, ≤64B',
  ctxStop && allButtons(ctxStop).length === 1
  && allButtons(ctxStop)[0].callback_data === 'task:t123:stop'
  && keyboardOk(ctxStop));
const ctxConfirm = presentation.contextButtons({ confirmId: 'p123' });
check('contextButtons: confirm-only -> تایید + لغو row',
  ctxConfirm && allButtons(ctxConfirm).length === 2
  && allButtons(ctxConfirm).some((b) => b.callback_data === 'confirm:p123:yes')
  && allButtons(ctxConfirm).some((b) => b.callback_data === 'confirm:p123:no')
  && keyboardOk(ctxConfirm));
const ctxNav = presentation.contextButtons({ backHome: true });
check('contextButtons: backHome -> Back + Home row only',
  ctxNav && allButtons(ctxNav).length === 2
  && allButtons(ctxNav).some((b) => b.callback_data === 'menu:back')
  && allButtons(ctxNav).some((b) => b.callback_data === 'menu:home'));
const ctxAll = presentation.contextButtons({ stopTaskId: 't123', confirmId: 'p123', backHome: true });
check('contextButtons: combined -> stop + confirm + nav rows, nothing else',
  ctxAll && ctxAll.inline_keyboard.length === 3 && keyboardOk(ctxAll));
// Every callback the bot can emit must have a real handler in
// server.js handleCallbackQuery — a button that does nothing is a
// broken promise (umbrella order 00:12).
const emitted = new Set();
const collectKb = (kb) => { if (kb) for (const b of allButtons(kb)) if (b.callback_data) emitted.add(b.callback_data); };
const menuOpts = { userId: 1, currentModel: 'gemini-3.8-flash', coverage: { wired: 160, total: 160 } };
const menuFailures = [];
for (const s of presentation.SCREENS) {
  try { collectKb(presentation.getMenu(s, menuOpts).replyMarkup); }
  catch (e) { menuFailures.push(`${s}:${e.message}`); }
}
for (const c of presentation.CATEGORIES) {
  const p0 = presentation.categoryPage(c.key, 0, skillInfos);
  collectKb(p0.replyMarkup);
  if (p0.pages > 1) collectKb(presentation.categoryPage(c.key, 1, skillInfos).replyMarkup);
}
collectKb(presentation.helpOverviewKeyboard(presentation.HELP_SECTIONS));
for (const s of presentation.HELP_SECTIONS) collectKb(presentation.helpSectionKeyboard(s.key));
collectKb(presentation.contextButtons({ stopTaskId: 't123', confirmId: 'p123', backHome: true }));
emitted.add(liveStatus.stopCallbackData('t123'));
for (const cb of ['confirm:p123:yes', 'confirm:p123:no', 'confirm:p123:edit', 'dismiss',
  'cmd:disk', 'cmd:status', 'cmd:scan', 'cmd:help', 'cmd:model', 'cmd:new', 'cmd:memory', 'cmd:limits',
  'file:fix', 'file:sync', 'file:gif', 'retry:ai', 'browser:continue', 'browser:stop',
  'live:dollar', 'userbot:login', 'userbot:install', 'mcp:status', 'mcp:dialogs',
  'stream:stop', 'login:cancel', 'browse:open', 'factory:convert', 'tools:terminal',
  'grant:revoke', 'quick:retry', 'model:smart:best', 'model:set:gemini-3.8-flash']) emitted.add(cb);
const handled = new Set([...src.matchAll(/parts\[0\] === '([a-z]+)'/g)].map((m) => m[1]));
handled.add('dismiss'); // exact-match branch: if (data === 'dismiss')
const unhandled = [...emitted].filter((cb) => !handled.has(cb.split(':')[0]));
check('buttons audit: every emitted callback has a real handler in server.js',
  menuFailures.length === 0 && unhandled.length === 0,
  `menuFailures=${menuFailures.join(';')} unhandled=${unhandled.join(',')}`);
check('server: system prompt has the approval gate (unlimited, his tap, once, read-only free)',
  src.includes('قانون تایید') && src.includes('تایید / لغو') && src.includes('یک تایید یعنی یک بار اجرا')
  && src.includes('فقط-خواندنی') && src.includes('هیچ کار سرنوشت‌سازی بدون اجازه و تایید خود علیرضا'));
check('server: system prompt has the umbrella live-status + contextual-buttons rule',
  src.includes('خط وضعیت زنده') && src.includes('دکمه‌ی «توقف»') && src.includes('شبکه‌ی آماده‌ی دکمه‌ها'));
check('server: approval gate is generic, not name-locked (both skill paths + skill-confirm executor)',
  (src.match(/if \(r\.needsConfirm\) \{/g) || []).length >= 2
  && !src.includes("r.needsConfirm && name === 'server-file-management'")
  && !src.includes("r.needsConfirm && sk.name === 'server-file-management'")
  && src.includes("p.kind === 'skill-confirm'")
  && src.includes('confirmed: true'));
check('server: /download and /image run through the reusable live-status module',
  src.includes("require('./live-status')") && (src.match(/liveStatus\.startLiveTask\(/g) || []).length >= 2);

// --- 8. Live smoke test (stub Telegram, spawned server.js) -------------------
const STUB_PORT = 18082;
const TOKEN = 'test-token';
const TEST_MEMORY_FILE = '/tmp/mini-hermes-presentation-port-memory.json';
const TEST_SECRETS_FILE = '/tmp/mini-hermes-presentation-port-secrets.json';
const TEST_USAGE_FILE = '/tmp/mini-hermes-presentation-port-usage.json';
const TEST_FILES_DIR = '/tmp/mini-hermes-presentation-port-files';
for (const f of [TEST_MEMORY_FILE, TEST_SECRETS_FILE, TEST_USAGE_FILE]) { try { fs.unlinkSync(f); } catch { /* no file yet */ } }
try { fs.rmSync(TEST_FILES_DIR, { recursive: true, force: true }); } catch { /* no dir yet */ }
fs.mkdirSync(TEST_FILES_DIR, { recursive: true });

const calls = { sendMessage: [], editMessageText: [], answerCallbackQuery: [], getUpdates: [] };
const updateQueue = [];
let nextUpdateId = 1;
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function readJson(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => { try { resolve(JSON.parse(data)); } catch { resolve({}); } });
  });
}
function waitFor(fn, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve) => {
    const tick = () => { let v = false; try { v = fn(); } catch { v = false; } if (v || Date.now() - start > timeoutMs) resolve(!!v); else setTimeout(tick, 100); };
    tick();
  });
}
const OWNER = 1055945969;
const CHAT = { id: 111, type: 'private' };
function dmMsg(text) {
  return { update_id: nextUpdateId++, message: { message_id: 90 + nextUpdateId, from: { id: OWNER, is_bot: false }, chat: CHAT, date: 1, text } };
}
function cbUpdate(data) {
  return {
    update_id: nextUpdateId++,
    callback_query: {
      id: `cb-${nextUpdateId}`, from: { id: OWNER, is_bot: false },
      message: { message_id: 500, from: { id: 999, is_bot: true }, chat: CHAT, date: 1, text: 'panel' },
      data,
    },
  };
}
function enqueue(u) { updateQueue.push(u); }

const stub = http.createServer(async (req, res) => {
  const send = (obj) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (req.url === `/bot${TOKEN}/sendMessage` && req.method === 'POST') {
    calls.sendMessage.push(await readJson(req));
    return send({ ok: true, result: { message_id: 500 } });
  }
  if (req.url === `/bot${TOKEN}/editMessageText` && req.method === 'POST') {
    calls.editMessageText.push(await readJson(req));
    return send({ ok: true, result: { message_id: 500 } });
  }
  if (req.url === `/bot${TOKEN}/answerCallbackQuery` && req.method === 'POST') {
    calls.answerCallbackQuery.push(await readJson(req));
    return send({ ok: true, result: true });
  }
  if (req.url === `/bot${TOKEN}/deleteWebhook` && req.method === 'POST') { await readJson(req); return send({ ok: true, result: true }); }
  if (req.url === `/bot${TOKEN}/getMe` && req.method === 'POST') { await readJson(req); return send({ ok: true, result: { id: 999, is_bot: true, username: 'testbot' } }); }
  if (req.url === `/bot${TOKEN}/sendChatAction` && req.method === 'POST') { await readJson(req); return send({ ok: true, result: true }); }
  if (req.url === `/bot${TOKEN}/getUpdates` && req.method === 'POST') {
    calls.getUpdates.push(await readJson(req));
    if (updateQueue.length === 0) await sleep(120);
    return send({ ok: true, result: updateQueue.splice(0, updateQueue.length) });
  }
  if (req.url.includes('/live/tmdb')) {
    return send({ results: [{ id: 27205, title: 'Inception', release_date: '2010-07-15', vote_average: 8.4 }] });
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true, result: {} }));
});

(async () => {
  await new Promise((r) => stub.listen(STUB_PORT, '127.0.0.1', r));
  const childEnv = {
    ...process.env,
    TELEGRAM_BOT_TOKEN: TOKEN,
    TELEGRAM_BOT_USERNAME: 'testbot',
    TELEGRAM_BOT_ID: '999',
    GEMINI_API_KEY: '',
    GEMINI_API_KEY_2: '',
    TELEGRAM_POLL_TIMEOUT: '5',
    MEMORY_FILE_PATH: TEST_MEMORY_FILE,
    SECRETS_FILE_PATH: TEST_SECRETS_FILE,
    USAGE_FILE_PATH: TEST_USAGE_FILE,
    TELEGRAM_API_BASE: `http://127.0.0.1:${STUB_PORT}`,
    GEMINI_BASE_URL: `http://127.0.0.1:${STUB_PORT}/gemini`,
    BROWSER_DRIVER: 'mock',
    STREAM_MOCK: '1',
    MINI_HERMES_TEST_MOCKS: '1',
    SCHEDULES_FILE: '/tmp/mini-hermes-presentation-port-schedules.json',
    WATCHLIST_FILE: '/tmp/mini-hermes-presentation-port-watchlist.json',
    BROWSER_SESSIONS_FILE: '/tmp/mini-hermes-presentation-port-sessions.json',
    SERVER_FILES_DIR: TEST_FILES_DIR,
    KNOW_TMDB_BASE: `http://127.0.0.1:${STUB_PORT}/live/tmdb`,
  };
  delete childEnv.GEMINI_API_KEY;
  delete childEnv.GEMINI_API_KEY_2;
  const child = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: childEnv, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let childOut = '';
  child.stdout.on('data', (d) => { childOut += d; });
  child.stderr.on('data', (d) => { childOut += d; });
  const lastEdit = () => calls.editMessageText[calls.editMessageText.length - 1] || {};
  const lastSend = () => calls.sendMessage[calls.sendMessage.length - 1] || {};
  // --- 9. Live-status module (unit, fake transport — no bot needed) --------
  const fakeSends = [];
  const fakeEdits = [];
  const fakeTransport = {
    send: async (text, replyMarkup) => { fakeSends.push({ text, replyMarkup }); return { message_id: 777 }; },
    edit: async (messageId, text, replyMarkup) => { fakeEdits.push({ messageId, text, replyMarkup }); },
  };
  const lt = liveStatus.startLiveTask(fakeTransport, { id: 't-unit-1', chatId: 111, userId: 1, label: 'دانلود', phase: 'downloading', detail: 'example.com', tickMs: 60000 });
  await lt.ready;
  check('live-status: start sends one Working status line with a real Stop button',
    fakeSends.length === 1 && /دانلود — 0s — Downloading… — example\.com/.test(fakeSends[0].text)
    && JSON.stringify(fakeSends[0].replyMarkup || {}).includes('task:t-unit-1:stop'));
  check('live-status: update inside the throttle window is skipped, forced update edits',
    (await lt.update('downloading', 'example.com')) === false
    && (await lt.update('downloading', 'example.com — 50٪', { force: true })) === true);
  await lt.retry(1, 3);
  check('live-status: retry appends the backoff line to the same message',
    fakeEdits.length > 0 && /retry backoff \(1\/3\)/.test(fakeEdits[fakeEdits.length - 1].text)
    && fakeEdits[fakeEdits.length - 1].messageId === 777);
  const finishOk = await lt.finish('دانلود شد: x.mp4 — 1 بایت');
  check('live-status: finish edits the SAME message to the result and drops the buttons',
    finishOk === true && /دانلود شد: x\.mp4/.test(fakeEdits[fakeEdits.length - 1].text)
    && fakeEdits[fakeEdits.length - 1].replyMarkup === undefined);
  const lt2 = liveStatus.startLiveTask(fakeTransport, { id: 't-unit-2', chatId: 111, userId: 1, label: 'ساخت عکس', phase: 'generating', tickMs: 60000 });
  await lt2.ready;
  await lt2.stop();
  check('live-status: stop marks cancelled and edits the SAME message to the stopped line',
    lt2.cancelled === true && /متوقف شد/.test(fakeEdits[fakeEdits.length - 1].text));
  check('live-status: finish-after-stop refuses to overwrite the stopped line',
    (await lt2.finish('ساخت عکس شد')) === false);
  check('live-status: stop callback is task:<id>:stop and ≤64 bytes',
    liveStatus.stopCallbackData('t123456789') === 'task:t123456789:stop'
    && Buffer.byteLength(liveStatus.stopCallbackData('t123456789'), 'utf8') <= 64);
  check('live-status: text builder covers phases + retry line',
    /Searching…/.test(liveStatus.liveStatusText({ phase: 'searching', startedAtMs: Date.now() - 5000 }))
    && /retry backoff \(2\/3\)/.test(liveStatus.liveStatusText({ phase: 'working', startedAtMs: Date.now(), attempt: 2, totalAttempts: 3 })));
  try {
    // Boot is slow under load (checkTools spawns ~25 subprocesses incl.
    // heavy python imports) — the "polling started" log line is the
    // earliest signal; getUpdates count is the proof. 120 s headroom.
    const started = await waitFor(() => calls.getUpdates.length >= 2 || childOut.includes('polling started'), 120000);
    check('live: bot starts polling against the stub', started,
      `getUpdates=${calls.getUpdates.length} log tail: ${childOut.slice(-300)}`);

    enqueue(dmMsg('/start'));
    const startOk = await waitFor(() =>
      calls.sendMessage.some((c) => JSON.stringify(c.reply_markup || {}).includes('menu:skills')));
    check('live: /start menu has a skills row', startOk);

    const cbBefore = calls.answerCallbackQuery.length;
    enqueue(cbUpdate('menu:skills'));
    const skillsOk = await waitFor(() =>
      calls.answerCallbackQuery.length > cbBefore
      && JSON.stringify(lastEdit().reply_markup || {}).includes('menu:cat:films')
      && JSON.stringify(lastEdit().reply_markup || {}).includes('menu:cat:media'));
    check('live: menu:skills opens the 12-category overview (callback answered first)',
      skillsOk, `edits=${calls.editMessageText.length} cbs=${calls.answerCallbackQuery.length}`);

    enqueue(cbUpdate('menu:cat:media'));
    const mediaOk = await waitFor(() =>
      JSON.stringify(lastEdit().reply_markup || {}).includes('sk:media-editing')
      && JSON.stringify(lastEdit().reply_markup || {}).includes('pg:media:1'));
    check('live: menu:cat:media lists skill buttons + pagination', mediaOk);

    enqueue(cbUpdate('pg:media:1'));
    const pgOk = await waitFor(() =>
      JSON.stringify(lastEdit().reply_markup || {}).includes('sk:watermark')
      && JSON.stringify(lastEdit().reply_markup || {}).includes('pg:media:0'));
    check('live: pg:media:1 shows page 2 with a back-page button', pgOk);

    enqueue(cbUpdate('menu:cat:films'));
    const filmsOk = await waitFor(() =>
      JSON.stringify(lastEdit().reply_markup || {}).includes('sk:film-info-lookup'));
    check('live: menu:cat:films lists film skills', filmsOk);

    const sendsBefore = calls.sendMessage.length;
    enqueue(cbUpdate('sk:film-info-lookup'));
    const actOk = await waitFor(() =>
      calls.sendMessage.length > sendsBefore
      && (lastSend().text || '').includes('فعال شد')
      && (lastSend().text || '').includes('بفرست:'));
    check('live: skill tap sends a mode-activation message (ready + what to send)', actOk,
      JSON.stringify(lastSend()).slice(0, 200));

    enqueue(dmMsg('Inception'));
    const thinkOk = await waitFor(() =>
      calls.sendMessage.some((c) => (c.text || '').includes('Thinking…')));
    const skillOk = await waitFor(() =>
      calls.editMessageText.some((c) => (c.text || '').includes('Inception')));
    check('live: next message runs the skill with a Thinking status, result edited in place',
      thinkOk && skillOk);

    enqueue(cbUpdate('menu:commands'));
    const cmdsOk = await waitFor(() =>
      JSON.stringify(lastEdit().reply_markup || {}).includes('help:sec:live'));
    check('live: menu:commands opens grouped help (section buttons, no wall)', cmdsOk);

    enqueue(cbUpdate('help:sec:live'));
    const secOk = await waitFor(() =>
      (lastEdit().text || '').includes('/search') && (lastEdit().text || '').includes('/weather')
      && !(lastEdit().text || '').includes('/status')
      && (lastEdit().text || '').split('\n').length <= 10);
    check('live: help:sec:live shows only the live section, short', secOk,
      (lastEdit().text || '').slice(0, 150));

    enqueue(cbUpdate('menu:factory'));
    const facOk = await waitFor(() => (lastEdit().text || '').includes('کارخانه تولید محتوا'));
    check('live: menu:factory opens the factory screen (not orphaned)', facOk);
    enqueue(cbUpdate('menu:services'));
    const srvOk = await waitFor(() => (lastEdit().text || '').includes('سرویس‌های هوشمند'));
    check('live: menu:services opens the services screen (not orphaned)', srvOk);
    enqueue(cbUpdate('menu:tools'));
    const toolsOk = await waitFor(() => (lastEdit().text || '').includes('جعبه ابزار'));
    check('live: menu:tools opens the tools screen (not orphaned)', toolsOk);

    enqueue(dmMsg('/model'));
    const modelOk = await waitFor(() =>
      calls.sendMessage.some((c) => JSON.stringify(c.reply_markup || {}).includes('model:smart:best')));
    check('live: /model picker has the smart options on top', modelOk);
    enqueue(cbUpdate('model:smart:best'));
    const smartOk = await waitFor(() =>
      (lastEdit().text || '').includes('بهترین انتخاب شد')
      && (lastEdit().text || '').includes('gemini-3.8-flash'));
    check('live: model:smart:best picks + names the model and why', smartOk,
      (lastEdit().text || '').slice(0, 200));

    enqueue(dmMsg('/status'));
    const statusOk = await waitFor(() =>
      calls.sendMessage.some((c) => (c.text || '').includes('● وضعیت ربات')
        && (c.text || '').includes('<b>ربات:</b>')));
    check('live: /status is a structured panel (bold headings, short sections)', statusOk);

    enqueue(dmMsg('/help'));
    const helpOk = await waitFor(() =>
      calls.sendMessage.some((c) => (c.text || '').includes('§ راهنما')
        && !(c.text || '').includes('/watchlist')));
    check('live: /help is short — the full list is NOT dumped', helpOk);

    // Umbrella 00:12 — /download runs through the reusable live-status
    // module: one Downloading status with a real Stop button, then the
    // honest error edited in place. URL is unroutable (127.0.0.1:9)
    // so it fails fast with or without yt-dlp installed.
    enqueue(dmMsg('/download https://127.0.0.1:9/x.mp4'));
    const dlOk = await waitFor(() =>
      calls.sendMessage.some((c) => /دانلود — \d+s — Downloading…/.test(c.text || '')
        && JSON.stringify(c.reply_markup || {}).includes(':stop')));
    const dlEditOk = await waitFor(() =>
      calls.editMessageText.some((c) => (c.text || '').includes('دانلود نشد')));
    check('live: /download shows a live Downloading status with a real Stop button, then the honest error in place',
      dlOk && dlEditOk);

    // Approval gate, end to end: the file must still exist after the
    // card appears (the gate held it) and be gone only after تایید.
    const gateFile = path.join(TEST_FILES_DIR, 'gate-file.txt');
    fs.writeFileSync(gateFile, 'gate test');
    enqueue(dmMsg('/skill server-file-management حذف gate-file.txt'));
    const cardOk = await waitFor(() => {
      const card = calls.sendMessage.find((c) => (c.text || '').includes('حذف شود؟'));
      return card && JSON.stringify(card.reply_markup || {}).includes('confirm:');
    });
    check('live: skill delete proposes a تایید/لغو card first and the file still exists',
      cardOk && fs.existsSync(gateFile));
    const card = calls.sendMessage.find((c) => (c.text || '').includes('حذف شود؟'));
    const confirmCb = (JSON.stringify(card.reply_markup || {}).match(/confirm:[^"]+:yes/) || [])[0];
    enqueue(cbUpdate(confirmCb));
    const delOk = await waitFor(() =>
      calls.editMessageText.some((c) => (c.text || '').includes('حذف شد:')) && !fs.existsSync(gateFile));
    check('live: tapping تایید deletes the file for real (gate consumed once)', delOk);
  } finally {
    child.kill('SIGTERM');
    await sleep(300);
    try { child.kill('SIGKILL'); } catch { /* already dead */ }
    stub.close();
    for (const f of [TEST_MEMORY_FILE, TEST_SECRETS_FILE, TEST_USAGE_FILE]) { try { fs.unlinkSync(f); } catch { /* ignore */ } }
    try { fs.rmSync(TEST_FILES_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
