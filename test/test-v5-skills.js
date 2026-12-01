// v5 skills tests — Mini-Hermes v5 wiring verification.
// Run: node test/test-v5-skills.js (exit 0 = all pass).
//
// RULE (user order): a skill counts as WIRED only if the test RAN its
// real path. AI skills run with a STUB ctx.ai (the stub only stands in
// for Gemini — the real Gemini lane is covered by the bot's own startup
// probe, and ai.js with no keys is tested for its honest refusal).
// Network skills run against stub fetch EXCEPT cooking, language-learning
// (dictionary half), game-knowledge and telegram-public, which also run
// one REAL fetch each from this VM and record the actual answer.
// Local skills (SRT, passwords, conversions, tar, ffmpeg, git) run for
// real on real files. Nothing here fakes a pass.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const TMP = os.tmpdir();
const stamp = Date.now();
process.env.WATCHLIST_FILE = path.join(TMP, `mini-hermes-v5-watchlist-${stamp}.json`);
process.env.SCHEDULES_FILE = path.join(TMP, `mini-hermes-v5-schedules-${stamp}.json`);
process.env.CALENDAR_FILE = path.join(TMP, `mini-hermes-v5-calendar-${stamp}.json`);
process.env.SPORTS_FILE = path.join(TMP, `mini-hermes-v5-sports-${stamp}.json`);
process.env.MEMORY_FILE_PATH = path.join(TMP, `mini-hermes-v5-memory-${stamp}.json`);
process.env.STREAM_MOCK = '1';
process.env.BROWSER_DRIVER = 'mock';
// A FAKE token so telegram.js proceeds to the stub fetch (the stub
// never touches the network). The no-token check below deletes it.
process.env.TELEGRAM_BOT_TOKEN = 'test-token-stub-only';
delete process.env.GEMINI_API_KEY;
delete process.env.GEMINI_API_KEY_2;

const skills = require('../skills');
const subtitles = require('../subtitles');
const backup = require('../backup');
const aiMod = require('../ai');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
}

// --- Stub AI: stands in for Gemini only. Shape-preserving for SRT. ------
async function stubAi(messages) {
  const content = (messages && messages[0] && messages[0].content) || '';
  if (content.includes('|||')) {
    const lines = content.split('\n').filter((l) => /^\d+\|\|\|/.test(l.trim()));
    const out = lines.map((l) => {
      const m = l.trim().match(/^(\d+)\|\|\|(.*)$/);
      return `${m[1]}|||FA: ${m[2].trim()}`;
    });
    return { ok: true, text: out.join('\n'), model: 'stub' };
  }
  if (/خلاصه کن/.test(content)) return { ok: true, text: 'خلاصه‌ی تست: سه نکته‌ی اصلی.', model: 'stub' };
  if (/آگهی/.test(content)) return { ok: true, text: 'آگهی تست: عنوان تست — توضیح تست.', model: 'stub' };
  if (/توضیح بده/.test(content)) return { ok: true, text: 'توضیح تست: یعنی سلام.', model: 'stub' };
  if (/ترجمه کن/.test(content)) return { ok: true, text: `TRANSLATED: ${content.split('\n').pop()}`, model: 'stub' };
  if (/دیالوگ|آیتم|ماموریت/.test(content)) return { ok: true, text: 'دیالوگ تست: «سلام، قهرمان!»', model: 'stub' };
  return { ok: true, text: 'STUB ANSWER', model: 'stub' };
}

// --- Stub fetch: canned answers shaped like the real APIs -----------------
function stubFetch(url) {
  const u = String(url);
  const body = (obj) => (typeof obj === 'string' ? obj : JSON.stringify(obj));
  let payload = '';
  let status = 200;
  if (u.includes('api.telegram.org')) {
    if (u.includes('/getChatAdministrators')) payload = body({ ok: true, result: [{ user: { id: 1, first_name: 'علی' }, status: 'creator' }] });
    else if (u.includes('getChatMemberCount')) payload = body({ ok: true, result: 42 });
    else if (u.includes('/getChat')) payload = body({ ok: true, result: { id: -100123, type: 'channel', title: 'کانال تست', username: 'testchan', member_count: 42 } });
    else payload = body({ ok: true, result: { message_id: 123, chat: { id: -100 } } });
  } else if (u.includes('t.me/s/')) {
    payload = '<html><head><title>کانال تست — Telegram</title><meta property="og:description" content="توضیح تست کانال"></head><body><div class="tgme_widget_message_wrap"></div><div class="tgme_widget_message_wrap"></div></body></html>';
  } else if (u.includes('x.com/')) {
    // Canned X public profile page (mirrors the real x.com/<user> OG
    // tags — bug-sweep 2026-12-02: xProfile reads the public page now,
    // the syndication endpoint is dead). The stub had no branch for X
    // at all, so every X lookup 404'd in the stub.
    payload = '<html><head><title>test User (@TestUser) / X</title><meta property="og:type" content="profile"><meta property="og:title" content="test User (@TestUser) on X"><meta property="og:description" content="103 followers · 275 following. Joined Oct 2016. See the latest conversations with @TestUser"><meta property="og:image" content="https://pbs.twimg.com/profile_images/test_400x400.jpg"></head><body></body></html>';
  } else if (u.includes('themealdb')) {
    payload = body({ meals: [{ idMeal: '52795', strMeal: 'Chicken Handi', strArea: 'Indian', strCategory: 'Chicken', strInstructions: 'Cook it well.', strIngredient1: 'Chicken', strMeasure1: '1 kg', strIngredient2: '', strMeasure2: '' }] });
  } else if (u.includes('dictionaryapi.dev')) {
    payload = body([{ word: 'hello', phonetics: [{ text: '/həˈləʊ/', audio: '' }], meanings: [{ partOfSpeech: 'interjection', definitions: [{ definition: 'Used as a greeting.', example: 'Hello, world!', synonyms: ['hi'] }] }] }]);
  } else if (u.includes('wikipedia.org/w/api.php')) {
    payload = body(['Chess', ['Chess'], [''], ['https://en.wikipedia.org/wiki/Chess']]);
  } else if (u.includes('wikipedia.org/api/rest_v1')) {
    payload = body({ title: 'Chess', extract: 'Chess is a board game.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Chess' } } });
  } else if (u.includes('guerrillamail')) {
    if (u.includes('f=get_email_address')) payload = body({ email_addr: 'test@guerrillamail.com', alias: 'test', sid_token: 'tok123' });
    else if (u.includes('f=check_email')) payload = body({ list: [{ mail_id: '1', mail_from: 'a@b.com', mail_subject: 'hi', mail_date: '2026-12-01', mail_read: '0' }] });
    else payload = body({ mail_id: '1', mail_subject: 'hi', mail_body: 'hello' });
  } else if (u.includes('geocoding-api.open-meteo')) {
    payload = body({ results: [{ name: 'تهران', latitude: 35.7, longitude: 51.4, country: 'ایران' }] });
  } else if (u.includes('api.open-meteo')) {
    payload = body({ current: { temperature_2m: 13.1, relative_humidity_2m: 50, weather_code: 61, wind_speed_10m: 10, time: '2026-12-01T12:00' } });
  } else if (u.includes('duckduckgo')) {
    payload = '<html><body><a class="result__a" href="https://example.com/n1">تیتر تست</a><a class="result__snippet" href="#">متن تست</a></body></html>';
  } else {
    status = 404;
    payload = body({ error: 'not found in stub' });
  }
  return Promise.resolve({
    ok: status === 200, status,
    text: async () => payload,
    json: async () => JSON.parse(payload),
    arrayBuffer: async () => Buffer.from(payload),
  });
}

const CTX = { fetchImpl: stubFetch, ai: stubAi, userId: 999002, chatId: -100, outDir: path.join(TMP, `mini-hermes-v5-out-${stamp}`) };
const CTX_REAL = { fetchImpl: fetch, ai: stubAi, userId: 999002, chatId: -100, outDir: path.join(TMP, `mini-hermes-v5-out-real-${stamp}`) };
fs.mkdirSync(CTX.outDir, { recursive: true });
fs.mkdirSync(CTX_REAL.outDir, { recursive: true });

const SRT = [
  '1',
  '00:00:01,000 --> 00:00:04,000',
  'Hello world',
  '',
  '2',
  '00:00:03,500 --> 00:00:06,000',
  'This is a very long subtitle line that definitely exceeds forty two characters',
  '',
  '3',
  '00:00:07,000 --> 00:00:09,000',
  'Goodbye',
  '',
].join('\n');

(async () => {
  // --- 1. Totals -----------------------------------------------------------
  const list = skills.listSkills();
  // NOTE (v6.2): all wired — the last 21 were wired by the v6
  // workstream (social.js, cloud.js, email.js, drafts.js,
  // credential.js, reports.js, music.js, tgsearch.js,
  // presentation.js, alerts.js), plus jellykit-tools by the v6.2
  // workstream. Nothing is MISSING anymore. The count grows as
  // skills land; the coverage check below uses list.total, never a
  // hardcoded number (proven: hardcoded 140 went stale at 154).
  check(`totals: ${list.total} skills, ${list.wired} wired / 0 missing`, list.total === list.wired && list.missing === 0,
    `total=${list.total} wired=${list.wired} missing=${list.missing}`);
  const covMd = fs.readFileSync(path.join(__dirname, '..', 'SKILLS_COVERAGE.md'), 'utf8');
  const rows = (covMd.match(/^\| `[a-z0-9-]+` \| (WIRED|MISSING) \|/gm) || []).length;
  check(`coverage: SKILLS_COVERAGE.md has ${list.total} rows and says ${list.total} wired`, rows === list.total && new RegExp(`${list.total} wired`).test(covMd), `rows=${rows}`);
  check('ai.js: lanes are 3.8 -> 3.5 -> 3-preview -> 3.5-lite, no 2.5-flash',
    JSON.stringify(aiMod.LANES) === JSON.stringify(['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite']));
  const aiNoKey = await aiMod.aiText([{ role: 'user', content: 'hi' }]);
  check('ai.js: with no keys set, aiText honestly refuses (no fake answer)',
    aiNoKey.ok === false && /کلید/.test(aiNoKey.error || ''), JSON.stringify(aiNoKey).slice(0, 150));

  // --- 2. Formerly missing skills are WIRED in v6 ------------------------
  // They dispatch to a real implementation now; they may still honestly
  // refuse for a missing credential/input, but they are never MISSING.
  for (const name of ['news-analysis', 'scheduled-reports', 'sports-reminders-alerts', 'bot-presentation']) {
    const r = await skills.runSkill(name, { text: 'تست' }, CTX);
    check(`wired-v6: runSkill('${name}') dispatches to a real implementation (never MISSING)`,
      r.missing !== true, JSON.stringify(r).slice(0, 160));
  }
  for (const name of ['email', 'cloudflare', 'instagram', 'subtitle-creation', 'telegram-search-awareness', 'sports-recognition']) {
    const r = await skills.runSkill(name, {}, CTX);
    check(`wired-v6: '${name}' is WIRED now`, r.missing !== true, JSON.stringify(r).slice(0, 120));
  }
  // account-creation: wired by a CONCURRENT process during this task
  // (browse.js signupWith — real code, not mine). What CAN be verified
  // on this VM: the validation refusals run for real; the full path
  // needs Playwright, which is NOT installed here, so it must fail
  // honestly with the Playwright reason — never a fake success. The
  // success path itself is unverified here and needs the codespace.
  const acNoArgs = await skills.runSkill('account-creation', {}, CTX);
  check('account-creation (concurrent): no args refused honestly',
    acNoArgs.ok === false && /آدرس صفحه‌ی ثبت‌نام/.test(acNoArgs.error || ''), JSON.stringify(acNoArgs).slice(0, 150));
  const acNoPass = await skills.runSkill('account-creation', { url: 'https://example.com/signup', email: 'a@b.co' }, CTX);
  check('account-creation (concurrent): no password refused — bot never invents one',
    acNoPass.ok === false && /رمز/.test(acNoPass.error || ''), JSON.stringify(acNoPass).slice(0, 150));
  const acFull = await skills.runSkill('account-creation', { url: 'https://example.com/signup', email: 'a@b.co', password: 'Secret123!' }, CTX);
  check('account-creation (concurrent): full args fail ONLY for missing Playwright here (environmental, honest)',
    acFull.ok === false && /Playwright نصب نیست/.test(acFull.error || ''), JSON.stringify(acFull).slice(0, 200));

  // --- 3. SRT tools on REAL text (no AI, no network) ----------------------
  const parsed = subtitles.parseSrt(SRT);
  check('srt: parseSrt finds 3 cues with exact timestamps',
    parsed.ok && parsed.cues.length === 3 && parsed.cues[0].start === 1000 && parsed.cues[2].end === 9000, JSON.stringify(parsed.cues.map((c) => [c.start, c.end])));
  const vtt = await skills.runSkill('subtitle-formats-styling', { text: SRT, to: 'vtt' }, CTX);
  check('srt: SRT -> VTT is real (WEBVTT header, dot timestamps)',
    vtt.ok === true && vtt.out.startsWith('WEBVTT') && vtt.out.includes('00:00:01.000 --> 00:00:04.000'), (vtt.out || '').slice(0, 80));
  const ass = await skills.runSkill('subtitle-formats-styling', { text: SRT, to: 'ass', fontSize: 48 }, CTX);
  check('srt: SRT -> ASS is real (ScriptType + 3 Dialogue lines)',
    ass.ok === true && ass.out.includes('ScriptType: v4.00+') && (ass.out.match(/Dialogue:/g) || []).length === 3, (ass.out || '').slice(0, 80));
  const audit = await skills.runSkill('subtitle-quality-audit', { text: SRT }, CTX);
  check('srt: audit finds the real overlap + the overlong line',
    audit.ok === true && audit.issues.some((i) => i.kind === 'overlap') && audit.issues.some((i) => i.kind === 'line-too-long'),
    JSON.stringify(audit.issues));
  const shifted = subtitles.shiftSrt(SRT, 2000);
  check('srt: shift +2000ms moves cue 1 to 00:00:03,000',
    shifted.ok && shifted.out.includes('00:00:03,000 --> 00:00:06,000'), (shifted.out || '').slice(0, 60));

  // --- 4. AI subtitle skills (stub ai) — timestamps must survive ---------
  const tr = await skills.runSkill('persian-subtitle-translation', { text: SRT, target: 'فارسی' }, CTX);
  const trParsed = tr.ok ? subtitles.parseSrt(tr.out) : null;
  check('ai-srt: translation keeps all 3 timestamps exactly, text changed',
    tr.ok === true && trParsed && trParsed.ok && trParsed.cues.every((c, i) => c.start === parsed.cues[i].start && c.end === parsed.cues[i].end) && tr.out.includes('FA:'),
    JSON.stringify(tr).slice(0, 200));
  const fix = await skills.runSkill('subtitle-correction', { text: SRT }, CTX);
  check('ai-srt: correction reports changed cues + keeps timestamps',
    fix.ok === true && fix.changedCues === 3 && fix.out.includes('00:00:01,000 --> 00:00:04,000'), JSON.stringify(fix).slice(0, 200));
  const badSrt = await skills.runSkill('persian-subtitle-translation', { text: 'متن بدون تایم‌استمپ' }, CTX);
  check('ai-srt: garbage input is refused, not translated',
    badSrt.ok === false, JSON.stringify(badSrt).slice(0, 150));

  // --- 5. AI text skills (stub ai) -----------------------------------------
  const tg = await skills.runSkill('translation-general', { text: 'Hello world', target: 'فارسی' }, CTX);
  check('ai: translation-general returns a real translation result', tg.ok === true && /TRANSLATED/.test(tg.translation || ''), JSON.stringify(tg).slice(0, 150));
  const sum = await skills.runSkill('file-summarization', { text: 'متن طولانی تست برای خلاصه‌سازی. '.repeat(20) }, CTX);
  check('ai: file-summarization returns a summary', sum.ok === true && /خلاصه‌ی تست/.test(sum.summary || ''), JSON.stringify(sum).slice(0, 150));
  const dlg = await skills.runSkill('game-dialogue-items-content', { topic: 'شهر زیرزمینی', kind: 'dialogue' }, CTX);
  check('ai: game-dialogue-items-content returns dialogue', dlg.ok === true && /دیالوگ تست/.test(dlg.content || ''), JSON.stringify(dlg).slice(0, 150));
  const lst = await skills.runSkill('selling-listing-design', { product: 'گوشی تست', price: '۱۰ میلیون' }, CTX);
  check('ai: selling-listing-design returns a listing', lst.ok === true && /آگهی تست/.test(lst.listing || ''), JSON.stringify(lst).slice(0, 150));

  // --- 6. Telegram skills (stub fetch) -------------------------------------
  const tm = await skills.runSkill('telegram-messaging', { text: 'سلام تست', chatId: -100 }, CTX);
  check('telegram: sendMessage hits the real Bot API path (stub) with message_id',
    tm.ok === true && tm.messageId === 123, JSON.stringify(tm).slice(0, 150));
  delete process.env.TELEGRAM_BOT_TOKEN;
  const tmNoToken = await skills.runSkill('telegram-messaging', { text: 'x', chatId: -100 }, { ...CTX, fetchImpl: async () => { throw new Error('no network in this check'); } });
  process.env.TELEGRAM_BOT_TOKEN = 'test-token-stub-only';
  check('telegram: without a token it refuses honestly (no fake send)',
    tmNoToken.ok === false, JSON.stringify(tmNoToken).slice(0, 150));
  const tinfo = await skills.runSkill('telegram-channel-group-management', { chat: '@testchan', action: 'info' }, CTX);
  check('telegram: channel info returns the real getChat record (کانال تست، 42 عضو)',
    tinfo.ok === true && tinfo.title === 'کانال تست' && tinfo.members === 42, JSON.stringify(tinfo).slice(0, 150));
  const tadmins = await skills.runSkill('telegram-channel-group-management', { chat: '@testchan', action: 'admins' }, CTX);
  check('telegram: channel admins returns a real admin list', tadmins.ok === true && tadmins.admins.length === 1, JSON.stringify(tadmins).slice(0, 150));
  const tpub = await skills.runSkill('telegram-public', { channel: 'testchan' }, CTX);
  check('telegram-public: stub t.me page parses title + 2 posts',
    tpub.ok === true && /کانال تست/.test(tpub.title || '') && tpub.recentPostsOnPage === 2, JSON.stringify(tpub).slice(0, 150));
  const tub = await skills.runSkill('telegram-streaming-userbot', { file: '/tmp/x.mp4' }, CTX);
  check('telegram-streaming-userbot: honestly refuses while userbot is not logged in (Telethon missing here)',
    tub.ok === false && /وارد نشده/.test(tub.error || ''), JSON.stringify(tub).slice(0, 200));

  // --- 7. Stores: calendar / occasions / sports / memory / taste / secrets -
  const ev = await skills.runSkill('calendars', { action: 'add', title: 'رویداد تست', date: '2026-12-20', time: '18:00' }, CTX);
  const evList = await skills.runSkill('calendars', { action: 'list' }, CTX);
  check('calendar: add+list round-trips a dated event',
    ev.ok === true && evList.ok === true && evList.events.some((e) => e.title === 'رویداد تست' && e.date === '2026-12-20'), JSON.stringify(evList).slice(0, 200));
  const occ = await skills.runSkill('occasions-events', { year: 2026 }, CTX);
  check('occasions: Nowruz 1405 computes to 2026-03-21 (dates.js, not hand-written)',
    occ.ok === true && occ.occasions.some((o) => o.name === 'نوروز' && o.gregorian === '2026-03-21') && occ.occasions.some((o) => o.name === 'چهارشنبه‌سوری'),
    JSON.stringify(occ.occasions));
  const sf = await skills.runSkill('sports-setup', { action: 'follow', team: 'پرسپولیس', league: 'لیگ برتر' }, CTX);
  const sl = await skills.runSkill('sports-setup', { action: 'list' }, CTX);
  check('sports-setup: follow+list round-trips (watchlist pattern)',
    sf.ok === true && sl.ok === true && sl.teams.some((t) => t.team === 'پرسپولیس'), JSON.stringify(sl).slice(0, 150));
  const conv = await skills.runSkill('sports-conversion-tools', { value: 100, from: 'km/h', to: 'mph' }, CTX);
  check('sports-conversion: 100 km/h = 62.14 mph (real arithmetic)',
    conv.ok === true && conv.result === 62.14, JSON.stringify(conv));
  const convBad = await skills.runSkill('sports-conversion-tools', { value: 5, from: 'km/h', to: 'parsec' }, CTX);
  check('sports-conversion: unknown unit is refused, not invented', convBad.ok === false, JSON.stringify(convBad).slice(0, 150));
  const mt = await skills.runSkill('sports-conversion-tools', { date: '2026-12-20T17:30:00Z', timezone: 'Asia/Tehran' }, CTX);
  check('sports-conversion: match time converts to Tehran + Jalali',
    mt.ok === true && /1405/.test(mt.jalali || ''), JSON.stringify(mt).slice(0, 150));
  const fmSet = await skills.runSkill('file-memory', { action: 'set', key: 'شهر', value: 'کرج' }, CTX);
  const fmGet = await skills.runSkill('file-memory', { action: 'get', key: 'شهر' }, CTX);
  check('file-memory: set/get round-trips through memory.local.json',
    fmSet.ok === true && fmGet.ok === true && fmGet.value === 'کرج', JSON.stringify(fmGet).slice(0, 150));
  const ftAdd = await skills.runSkill('film-taste-memory', { action: 'add', title: 'اینسپشن', liked: true, note: 'عالی' }, CTX);
  const ftList = await skills.runSkill('film-taste-memory', { action: 'list' }, CTX);
  check('film-taste-memory: add/list round-trips a liked title',
    ftAdd.ok === true && ftList.ok === true && ftList.items.some((i) => i.title === 'اینسپشن' && i.liked === true), JSON.stringify(ftList).slice(0, 150));
  const secPut = await skills.runSkill('transient-secrets', { action: 'put', label: 'test-key', value: 's3cr3t-value', ttlSec: 300 }, CTX);
  const secList = await skills.runSkill('transient-secrets', { action: 'list' }, CTX);
  check('transient-secrets: put stores, list shows the label WITHOUT the value',
    secPut.ok === true && secList.ok === true && secList.labels.some((l) => l.label === 'test-key') && !JSON.stringify(secList).includes('s3cr3t-value'),
    JSON.stringify(secList).slice(0, 150));
  const secGet = await skills.runSkill('transient-secrets', { action: 'get', label: 'test-key' }, CTX);
  const secGet2 = await skills.runSkill('transient-secrets', { action: 'get', label: 'test-key' }, CTX);
  check('transient-secrets: one-time read works once, second read fails',
    secGet.ok === true && secGet.value === 's3cr3t-value' && secGet2.ok === false, `${JSON.stringify(secGet).slice(0, 80)} / ${JSON.stringify(secGet2).slice(0, 80)}`);
  const pw = await skills.runSkill('security-passwords', { length: 20 }, CTX);
  check('security-passwords: generated password is 20 chars with all 4 classes',
    pw.ok === true && pw.password.length === 20 && /[a-z]/.test(pw.password) && /[A-Z]/.test(pw.password) && /\d/.test(pw.password) && /[^A-Za-z0-9]/.test(pw.password),
    'password value not printed');
  const pwWeak = await skills.runSkill('security-passwords', { password: 'abc' }, CTX);
  check('security-passwords: strength check calls "abc" weak', pwWeak.ok === true && pwWeak.verdict === 'ضعیف', JSON.stringify(pwWeak));

  // --- 8. Backup + security guard (real tar, real apt parse) ---------------
  const srcDir = path.join(TMP, `mini-hermes-v5-backup-src-${stamp}`);
  fs.mkdirSync(srcDir, { recursive: true });
  fs.writeFileSync(path.join(srcDir, 'a.txt'), 'hello');
  fs.writeFileSync(path.join(srcDir, 'b.txt'), 'world');
  const bk = await skills.runSkill('settings-backup', { path: srcDir, outFile: path.join(CTX.outDir, 'settings.tar.gz') }, CTX);
  check('settings-backup: real tar.gz of a temp dir, manifest lists both files',
    bk.ok === true && bk.files >= 2 && fs.existsSync(bk.out) && fs.statSync(bk.out).size > 0, JSON.stringify(bk).slice(0, 200));
  const rb = await skills.runSkill('server-rebuild-backup', { path: srcDir, outFile: path.join(CTX.outDir, 'rebuild.tar.gz') }, CTX);
  check('server-rebuild-backup: real tar.gz with rebuild label',
    rb.ok === true && rb.label === 'rebuild' && fs.existsSync(rb.out), JSON.stringify(rb).slice(0, 150));
  const aptFixture = 'Listing...\ncurl/jammy-updates 7.81.0-1ubuntu1.15 amd64 [upgradable from: 7.81.0-1ubuntu1.10]\nopenssl/jammy-updates 3.0.2-0ubuntu1.15 amd64 [upgradable from: 3.0.2-0ubuntu1.14]\n';
  const parsedApt = backup.parseAptUpgradable(aptFixture);
  check('server-security-guard: apt parser reads 2 packages from a fixture',
    parsedApt.length === 2 && parsedApt[0].package === 'curl' && parsedApt[1].fromVersion === '3.0.2-0ubuntu1.14', JSON.stringify(parsedApt));
  const sec = await skills.runSkill('server-security-guard', {}, CTX);
  check('server-security-guard: live apt check runs and returns a count',
    sec.ok === true && typeof sec.upgradableCount === 'number', JSON.stringify(sec).slice(0, 200));

  // --- 9. Media: real GIF + real sprite tiles (real ffmpeg + Pillow) -------
  const pngPath = path.join(CTX.outDir, 'sprite-src.png');
  execFileSync('python3', ['-c', `from PIL import Image; Image.new('RGB', (200, 200), (200, 30, 30)).save(${JSON.stringify(pngPath)})`]);
  const gif = await skills.runSkill('sticker-gif-maker', { file: pngPath, text: 'تست' }, CTX);
  const gifBytes = gif.ok ? fs.readFileSync(gif.out) : null;
  check('sticker-gif-maker: real GIF from a real PNG (GIF89a header, >0 bytes)',
    gif.ok === true && gifBytes && gifBytes.slice(0, 6).toString() === 'GIF89a' && gifBytes.length > 100, JSON.stringify(gif).slice(0, 200));
  const tiles = await skills.runSkill('game-graphics-tools', { file: pngPath, cols: 2, rows: 2 }, CTX);
  check('game-graphics-tools: real 2x2 sprite tiles from a real PNG',
    tiles.ok === true && tiles.tiles.length === 4 && tiles.tiles.every((f) => fs.existsSync(f) && fs.statSync(f).size > 0), JSON.stringify(tiles).slice(0, 200));

  // --- 10. Sync timing: real ffmpeg silencedetect on a real audio file ----
  const wavPath = path.join(CTX.outDir, 'sync-test.wav');
  // Bounded sources (d=1 silence + 2 s tone): an anullsrc with no
  // duration is infinite and would fill /tmp (proven 2026-12-01: 395 MB).
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=1', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-filter_complex', '[0:a][1:a]concat=n=2:v=0:a=1', wavPath]);
  const syncSrt = '1\n00:00:00,000 --> 00:00:02,000\nHello\n';
  const sync = await skills.runSkill('subtitle-sync-timing', { text: syncSrt, file: wavPath }, CTX);
  check('subtitle-sync-timing: silencedetect finds ~1.0s offset (1s silence + tone), SRT shifted',
    sync.ok === true && Math.abs(sync.offsetSec - 1.0) <= 0.6 && sync.out.includes('00:00:01,000'), JSON.stringify(sync).slice(0, 250));

  // --- 11. Search composites (stub) + temp mail (stub, rate-limited) -------
  const travel = await skills.runSkill('travel', { destination: 'تهران', date: '2026-12-20' }, CTX);
  check('travel: composite returns flight + hotel results and weather 13.1°C',
    travel.ok === true && travel.flights.length > 0 && travel.hotels.length > 0 && travel.weather.temperature === 13.1, JSON.stringify(travel).slice(0, 200));
  const buy = await skills.runSkill('buying-assistance', { query: 'گوشی تست' }, CTX);
  // comparePrices returns lanes { priceSearch, buySearch } (plus torob
  // + web lists) — there are no priceResults/buyResults fields; the
  // assertion names the real lanes. Torob has no stub branch here, so
  // the price lane is the live web price search.
  check('buying-assistance: price + buy searches return results',
    buy.ok === true && (buy.lanes?.priceSearch?.found || 0) > 0 && (buy.lanes?.buySearch?.found || 0) > 0, JSON.stringify(buy).slice(0, 250));
  const osoc = await skills.runSkill('other-social', { platform: 'X', username: 'testuser' }, CTX);
  check('other-social: profile search returns results', osoc.ok === true && (osoc.results || []).length > 0, JSON.stringify(osoc).slice(0, 150));
  const tm1 = await skills.runSkill('temp-email-accounts', { action: 'new' }, CTX);
  check('temp-email: GuerrillaMail returns a real-shaped address (stub)',
    tm1.ok === true && tm1.email === 'test@guerrillamail.com', JSON.stringify(tm1).slice(0, 150));
  const tm2 = await skills.runSkill('temp-email-accounts', { action: 'new' }, CTX);
  check('temp-email: second immediate call is rate-limited, not silently served',
    tm2.ok === false && /صبر کن/.test(tm2.error || ''), JSON.stringify(tm2).slice(0, 150));

  // --- 12. Cooking / wiki / dictionary (stub) ------------------------------
  const cook = await skills.runSkill('cooking', { query: 'chicken' }, CTX);
  check('cooking: TheMealDB returns Chicken Handi + ingredients (stub)',
    cook.ok === true && cook.meals[0].name === 'Chicken Handi' && cook.meals[0].ingredients.length > 0, JSON.stringify(cook.meals[0]).slice(0, 200));
  const lang = await skills.runSkill('language-learning', { word: 'hello' }, CTX);
  check('language-learning: dictionary entry + AI gloss (stub)',
    lang.ok === true && lang.meanings.length > 0 && lang.meanings[0].definition === 'Used as a greeting.' && lang.aiGloss === 'توضیح تست: یعنی سلام.', JSON.stringify(lang).slice(0, 200));
  const gk = await skills.runSkill('game-knowledge', { query: 'Chess' }, CTX);
  check('game-knowledge: Wikipedia lookup returns Chess summary (stub)',
    gk.ok === true && gk.top.title === 'Chess' && /board game/.test(gk.top.extract || ''), JSON.stringify(gk).slice(0, 200));
  const sk = await skills.runSkill('sports-knowledge', { query: 'Chess' }, CTX);
  check('sports-knowledge: Wikipedia lookup works (stub)', sk.ok === true && sk.top.title === 'Chess', JSON.stringify(sk).slice(0, 150));

  // --- 13. Docs cloning: refusal + REAL git clone of a tiny public repo ----
  const cloneBad = await skills.runSkill('game-dev-docs-cloning', { url: 'https://evil.example.com/x/y' }, CTX);
  check('game-dev-docs-cloning: non-github URL is refused', cloneBad.ok === false && /github\.com/.test(cloneBad.error || ''), JSON.stringify(cloneBad).slice(0, 150));
  const cloneOk = await skills.runSkill('game-dev-docs-cloning', { url: 'https://github.com/octocat/Spoon-Knife', outDir: path.join(CTX.outDir, 'spoon-knife') }, CTX);
  check('game-dev-docs-cloning: REAL clone of octocat/Spoon-Knife finds README.md',
    cloneOk.ok === true && cloneOk.docs.includes('README.md') && cloneOk.readme.length > 0, JSON.stringify(cloneOk).slice(0, 200));

  // --- 14. REAL fetches from this VM (no stub) — recorded as they are -----
  const cookReal = await skills.runSkill('cooking', { query: 'chicken' }, CTX_REAL);
  check('REAL fetch: TheMealDB chicken search answers live',
    cookReal.ok === true && cookReal.meals.length > 0 && typeof cookReal.meals[0].name === 'string',
    `first meal: ${cookReal.ok ? cookReal.meals[0].name : JSON.stringify(cookReal).slice(0, 150)}`);
  const langReal = await skills.runSkill('language-learning', { word: 'hello' }, CTX_REAL);
  check('REAL fetch: dictionaryapi.dev hello answers live',
    langReal.ok === true && langReal.meanings.length > 0,
    `first definition: ${langReal.ok ? langReal.meanings[0].definition : JSON.stringify(langReal).slice(0, 150)}`);
  const gkReal = await skills.runSkill('game-knowledge', { query: 'Chess' }, CTX_REAL);
  check('REAL fetch: Wikipedia Chess summary answers live',
    gkReal.ok === true && gkReal.top.title === 'Chess',
    `extract: ${gkReal.ok ? (gkReal.top.extract || '').slice(0, 80) : JSON.stringify(gkReal).slice(0, 150)}`);
  const tpubReal = await skills.runSkill('telegram-public', { channel: 'telegram' }, CTX_REAL);
  check('REAL fetch: t.me/s/telegram page reads live',
    tpubReal.ok === true && typeof tpubReal.title === 'string' && tpubReal.title.length > 0,
    `title: ${tpubReal.ok ? tpubReal.title : JSON.stringify(tpubReal).slice(0, 150)}`);

  // --- cleanup + verdict ---------------------------------------------------
  try { fs.rmSync(CTX.outDir, { recursive: true, force: true }); } catch { /* ignore */ }
  try { fs.rmSync(CTX_REAL.outDir, { recursive: true, force: true }); } catch { /* ignore */ }
  try { fs.rmSync(srcDir, { recursive: true, force: true }); } catch { /* ignore */ }
  for (const f of [process.env.WATCHLIST_FILE, process.env.SCHEDULES_FILE, process.env.CALENDAR_FILE, process.env.SPORTS_FILE, process.env.MEMORY_FILE_PATH]) {
    try { fs.unlinkSync(f); } catch { /* ignore */ }
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exitCode = 1;
})().catch((err) => {
  console.error('test crashed:', err);
  process.exit(1);
});
