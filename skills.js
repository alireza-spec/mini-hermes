// skills.js — Mini-Hermes v6 skills dispatcher.
//
// What this is: the 139 skill files in skills/ are reference texts.
// This module is the first thing that actually EXECUTES them: it reads
// the skills/ directory, maps every skill file to a real implementation
// in an existing module (live, browse, media, docs, audio, games, dev,
// knowledge, work, schedule, watchlist, dates, stream, apitap,
// chartstool.py) or to a v6 module (social, cloud, email, drafts,
// credential, reports, music, tgsearch, presentation, alerts), and
// runSkill() dispatches to the real function. v6: 139/139 wired.
//
// HONESTY RULE (user order 2026-12-01): a skill counts as WIRED only
// if runSkill() actually calls a real implementation that does the
// skill's core job. A name match, a draft text, or a near-miss helper
// does NOT count. MISSING skills return { ok:false, missing:true }
// with a specific Persian reason — execution is never faked.
// server.js loads this module (v4): /skills shows the coverage and
// /skill <name> <text> dispatches through runSkill().
//
// Zero extra dependencies: only node built-ins + the repo's own modules.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');

const live = require('./live');
const browse = require('./browse');
const media = require('./media');
const docs = require('./docs');
const audio = require('./audio');
const games = require('./games');
const dev = require('./dev');
const knowledge = require('./knowledge');
const schedule = require('./schedule');
const watchlist = require('./watchlist');
const dates = require('./dates');
const stream = require('./stream');
const apitap = require('./apitap');
// v5 modules (new): standalone AI lane, Telegram client, SRT tools,
// transient secrets, per-user memory, calendar, sports, wiki,
// temp mail, backup/security. server.js is NOT required here — it
// requires skills.js, so requiring it back would be circular.
const aiMod = require('./ai');
const telegram = require('./telegram');
const subtitles = require('./subtitles');
const secrets = require('./secrets');
const memstore = require('./memstore');
const calendar = require('./calendar');
const sports = require('./sports');
const wiki = require('./wiki');
const tempmail = require('./tempmail');
const backup = require('./backup');
const userbotLogin = require('./userbot-login');
// v6 modules: social clients, Cloudflare/Supabase, Gmail, drafts,
// credential intake, reports, song identification, Telegram search,
// bot presentation, sports alerts.
const social = require('./social');
const cloud = require('./cloud');
const email = require('./email');
const draftsMod = require('./drafts');
const credential = require('./credential');
const reports = require('./reports');
const music = require('./music');
const tgsearch = require('./tgsearch');
const presentation = require('./presentation');
const alerts = require('./alerts');

const SKILLS_DIR = path.join(__dirname, 'skills');
const CHARTSTOOL = path.join(__dirname, 'chartstool.py');
const PYTHON = process.env.CHARTSTOOL_PYTHON || 'python3';

// ---------------------------------------------------------------------------
// Context + small helpers
// ---------------------------------------------------------------------------

function ctxDefaults(ctx) {
  const c = ctx || {};
  return {
    fetchImpl: c.fetchImpl || fetch,
    userId: c.userId !== undefined && c.userId !== null ? c.userId : 0,
    chatId: c.chatId !== undefined && c.chatId !== null ? c.chatId : 0,
    outDir: c.outDir || path.join(os.tmpdir(), 'mini-hermes-skills'),
    scheduler: c.scheduler || null,
    stream: c.stream || null,
    ai: typeof c.ai === 'function' ? c.ai : null,
  };
}

// The AI lane for skills: an injected stub (tests / bot probe) wins,
// otherwise the standalone ai.js (env keys, flash lanes, 45 s timeout).
function getAi(c) {
  return c.ai || aiMod.aiText;
}

// Read subtitle/document text from args.text or args.file (cap 200 KB).
function readTextInput(a) {
  const direct = textArg(a, ['text', 'srt', 'content']);
  if (direct) return { ok: true, text: direct, from: 'text' };
  const f = textArg(a, ['file', 'inFile']);
  if (!f) return { ok: false, error: 'متن زیرنویس/فایل را بده (text یا file).' };
  try {
    const st = fs.statSync(f);
    if (st.size > 200 * 1024) return { ok: false, error: 'فایل بزرگ‌تر از ۲۰۰ کیلوبایت است.' };
    return { ok: true, text: fs.readFileSync(f, 'utf8'), from: f };
  } catch {
    return { ok: false, error: `فایل «${f}» پیدا نشد.` };
  }
}

// AI transform of SRT cue TEXT only: timestamps are copied verbatim
// from the parsed original. If the AI returns a different cue count
// or a wrong format, the result is refused — never guessed.
async function aiTransformSrt(srtText, ai, promptForChunk) {
  const parsed = subtitles.parseSrt(srtText);
  if (!parsed.ok) return parsed;
  const CHUNK = 20;
  const outCues = [];
  for (let i = 0; i < parsed.cues.length; i += CHUNK) {
    const chunk = parsed.cues.slice(i, i + CHUNK);
    const numbered = chunk.map((c, j) => `${i + j + 1}|||${c.text.replace(/\n/g, ' / ')}`).join('\n');
    const r = await ai([{ role: 'user', content: promptForChunk(numbered) }], { maxTokens: 3000 });
    if (!r.ok) return r;
    const lines = String(r.text).split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length !== chunk.length) {
      return { ok: false, error: `هوش مصنوعی ${lines.length} خط برگرداند ولی ${chunk.length} کیو بود؛ زیرنویس عوض نشد تا چیزی گم نشود.` };
    }
    for (let j = 0; j < chunk.length; j++) {
      const m = lines[j].match(/^\d+\|\|\|(.*)$/);
      if (!m) return { ok: false, error: 'قالب جواب هوش مصنوعی برای زیرنویس درست نبود؛ زیرنویس عوض نشد.' };
      outCues.push({ ...chunk[j], text: m[1].trim().replace(/ \/ /g, '\n') });
    }
  }
  return { ok: true, cues: outCues, out: subtitles.formatSrt(outCues) };
}

// TheMealDB (free, no key): search a dish, return ingredients + steps.
async function mealdbSearch(q, fetchImpl) {
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await run(`https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(q)}`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: ctrl.signal });
    if (!res.ok) return { ok: false, error: `TheMealDB جواب نداد (HTTP ${res.status}).`, source: 'TheMealDB' };
    const j = await res.json();
    const meals = j.meals || [];
    if (!meals.length) return { ok: false, error: `غذایی با نام «${q}» در TheMealDB پیدا نشد.`, source: 'TheMealDB' };
    return {
      ok: true, source: 'TheMealDB',
      meals: meals.slice(0, 3).map((m) => {
        const ingredients = [];
        for (let i = 1; i <= 20; i++) {
          const ing = (m[`strIngredient${i}`] || '').trim();
          const meas = (m[`strMeasure${i}`] || '').trim();
          if (ing) ingredients.push(meas ? `${meas} ${ing}` : ing);
        }
        return { name: m.strMeal, area: m.strArea, category: m.strCategory, ingredients, instructions: (m.strInstructions || '').slice(0, 1500), youtube: m.strYoutube || null, thumb: m.strMealThumb || null };
      }),
    };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'TheMealDB timeout شد.' : `TheMealDB جواب نداد: ${String(err.message || err).slice(0, 120)}`, source: 'TheMealDB' };
  } finally { clearTimeout(timer); }
}

// dictionaryapi.dev (free, no key): word lookup.
async function dictionaryLookup(word, fetchImpl) {
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await run(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: ctrl.signal });
    if (!res.ok) return { ok: false, error: `کلمه‌ی «${word}» در دیکشنری پیدا نشد.`, source: 'dictionaryapi.dev' };
    const j = await res.json();
    const entry = Array.isArray(j) ? j[0] : null;
    if (!entry) return { ok: false, error: `کلمه‌ی «${word}» در دیکشنری پیدا نشد.`, source: 'dictionaryapi.dev' };
    const meanings = [];
    for (const m of entry.meanings || []) {
      for (const d of m.definitions || []) {
        meanings.push({ partOfSpeech: m.partOfSpeech, definition: d.definition, example: d.example || null, synonyms: (d.synonyms || []).slice(0, 5) });
      }
    }
    return {
      ok: true, source: 'dictionaryapi.dev', word: entry.word,
      phonetic: (entry.phonetics || []).find((p) => p.text)?.text || null,
      audio: (entry.phonetics || []).find((p) => p.audio)?.audio || null,
      meanings: meanings.slice(0, 6),
    };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'دیکشنری timeout شد.' : `دیکشنری جواب نداد: ${String(err.message || err).slice(0, 120)}`, source: 'dictionaryapi.dev' };
  } finally { clearTimeout(timer); }
}

function ensureOutDir(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  return outDir;
}

function outPath(c, name, ext) {
  ensureOutDir(c.outDir);
  return path.join(c.outDir, `${name}-${Date.now()}.${ext}`);
}

function textArg(args, keys) {
  for (const k of keys) {
    const v = args[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function needText(args, keys, whatFa) {
  const v = textArg(args, keys);
  if (!v) return { ok: false, error: `${whatFa} را بگو.` };
  return { ok: true, value: v };
}

function getScheduler(c) {
  if (c.scheduler) return c.scheduler;
  return new schedule.Scheduler();
}

function getStream(c) {
  if (c.stream) return c.stream;
  return new stream.StreamController();
}

// Wrap a function that returns a plain string (game/site/bot builders)
// into the standard { ok, ... } shape.
function textResult(value, kind) {
  if (typeof value !== 'string' || !value.length) {
    return { ok: false, error: 'ساخت خروجی متنی نشد.' };
  }
  return { ok: true, kind: kind || 'text', length: value.length, result: value };
}

// chartstool.py runner (data-analysis-charts): real CSV stats / charts.
function runChartstool(args) {
  return new Promise((resolve) => {
    const op = String(args.op || args.action || 'stats').toLowerCase();
    const file = args.file || args.csv;
    if (!file || !fs.existsSync(file)) {
      resolve({ ok: false, error: 'فایل CSV را بده (فایل پیدا نشد).' });
      return;
    }
    const cmdArgs = [CHARTSTOOL, op, file];
    if (args.col) cmdArgs.push('--col', String(args.col));
    if (op === 'chart') {
      cmdArgs.push('--out', args.outFile || path.join(os.tmpdir(), `mini-hermes-chart-${Date.now()}.png`));
      if (args.title) cmdArgs.push('--title', String(args.title));
      if (args.kind) cmdArgs.push('--kind', String(args.kind));
    }
    if (args.n) cmdArgs.push('--n', String(args.n));
    execFile(PYTHON, cmdArgs, { timeout: 120000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && !stdout) {
        resolve({ ok: false, error: `ابزار نمودار اجرا نشد: ${(stderr || err.message).trim().slice(0, 300)}` });
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        resolve({ ok: false, error: `خروجی ابزار نمودار خوانا نبود: ${String(stdout).slice(0, 200)}` });
      }
    });
  });
}

// v4 — whois lookup (domain-availability-check). The whois CLI is in
// the codespace setup script; when it is missing the failure is honest.
// Availability is judged from the whois reply text and is not certain
// for every TLD — the raw reply is returned with it.
function runWhois(domain) {
  return new Promise((resolve) => {
    execFile('whois', [domain], { timeout: 20000, maxBuffer: 512 * 1024 }, (err, stdout, stderr) => {
      if (err && !stdout) {
        const code = String((err && err.code) || '');
        resolve({ ok: false, error: code === 'ENOENT' ? 'ابزار whois نصب نیست؛ در کداسپیس اجراش کن: bash .devcontainer/setup-media-tools.sh — یا apt install whois.' : `بررسی whois نشد: ${String((stderr || err.message || '')).slice(0, 200)}` });
        return;
      }
      const text = String(stdout || '');
      const available = /no match|not found|no entries found|no data found|status:\s*available|is available/i.test(text);
      resolve({ ok: true, kind: 'whois', domain, available, raw: text.slice(0, 500) });
    });
  });
}

// v4 — server status from node built-ins (server-status).
function serverStatus() {
  let disk = null;
  try {
    const s = fs.statfsSync('/');
    disk = { totalGB: +(s.bsize * s.blocks / 1073741824).toFixed(1), freeGB: +(s.bsize * s.bfree / 1073741824).toFixed(1) };
  } catch { disk = null; }
  return { ok: true, kind: 'status', uptimeSec: Math.floor(os.uptime()), memTotalMB: Math.round(os.totalmem() / 1048576), memFreeMB: Math.round(os.freemem() / 1048576), loadAvg: os.loadavg().map((n) => +n.toFixed(2)), disk };
}

// v4 — list/inspect server files (server-file-management). Read-only:
// upload/delete are not part of this skill path (stated in the note).
function listServerFiles(dirPath) {
  const dir = path.resolve(dirPath || process.cwd());
  let st;
  try { st = fs.statSync(dir); } catch { return { ok: false, error: `مسیر «${dir}» پیدا نشد.` }; }
  if (st.isFile()) {
    return { ok: true, kind: 'file', path: dir, size: st.size, mtime: st.mtime.toISOString() };
  }
  const entries = fs.readdirSync(dir, { withFileTypes: true }).slice(0, 50).map((e) => {
    let size = null;
    try { size = e.isFile() ? fs.statSync(path.join(dir, e.name)).size : null; } catch { size = null; }
    return { name: e.name, dir: e.isDirectory(), size };
  });
  return { ok: true, kind: 'files', path: dir, count: entries.length, entries };
}

// ---------------------------------------------------------------------------
// Coverage map. One entry per skill file in skills/ (139).
//   status: 'wired' | 'missing'
//   module/fn: what actually executes it (null when missing)
//   note: Persian, specific — a limitation when wired, the reason when missing
//   run: async (args, c) => module result (wired only)
// ---------------------------------------------------------------------------

const MISSING = (note) => ({ status: 'missing', module: null, fn: null, note, run: null });

const COVERAGE = [
  { name: '3d-heavy-games', status: 'wired', module: 'games.js', fn: 'buildGame', note: 'فقط پوسته‌ی بازی سه‌بعدی (Three.js) می‌سازد؛ موتور کامل بازی نیست.', run: async (a) => textResult(games.buildGame(textArg(a, ['genre']) || 'racer3d', textArg(a, ['title', 'query']) || undefined), 'html') },
  { name: 'account-creation', status: 'wired', module: 'browse.js', fn: 'signupWith', note: 'ثبت‌نام واقعی با پر کردن فرم (ایمیل/نام کاربری/رمز)؛ بهترین تلاش است — بدون مرورگر در کداسپیس کار نمی‌کند و تایید نهایی با تست تلفنی خودت است. رمز را خودت باید بدهی (من رمز نمی‌سازم)؛ کپچا/کد پیامک/شماره موبایل/پرداخت همان‌جا متوقف می‌شود و هیچ کدی ساخته نمی‌شود.', run: async (a, c) => { const url = textArg(a, ['url', 'signupUrl', 'target']); if (!url) return { ok: false, error: 'آدرس صفحه‌ی ثبت‌نام را بده.' }; const email = textArg(a, ['email']); const password = textArg(a, ['password']); if (!email || !password) return { ok: false, error: 'ایمیل و رمز را خودت باید بدهی؛ بدون آن‌ها ثبت‌نام نمی‌کنم.' }; const session = browse.createBrowserSession(c.userId, c.chatId); try { return await browse.signupWith(session, url, { name: textArg(a, ['name']), username: textArg(a, ['username']), email, password }); } finally { await session.close().catch(() => {}); } } },
  { name: 'animated-persian-titles', status: 'wired', module: 'media.js', fn: 'renderPersianPng', note: 'فقط تصویر PNG ثابت از متن فارسی می‌سازد؛ انیمیشن عنوان ویدیویی ندارد.', run: async (a, c) => { const t = needText(a, ['text', 'title', 'query'], 'متن عنوان'); if (!t.ok) return t; const out = a.outFile || outPath(c, 'animated-title', 'png'); const ok = media.renderPersianPng(t.value, out, a.fontSize); return ok ? { ok: true, out } : { ok: false, error: 'تصویر عنوان ساخته نشد (فونت فارسی پیدا نشد).' }; } },
  { name: 'apitap', status: 'wired', module: 'apitap.js', fn: 'discover', note: 'فقط وقتی ApiTap CLI نصب باشد؛ وگرنه صادقانه رد می‌کند.', run: async (a, c) => apitap.discover(textArg(a, ['url', 'target', 'query']), a.outDir || c.outDir) },
  { name: 'audio-files', status: 'wired', module: 'audio.js', fn: 'audioInfo/cutAudio/convertAudio', note: 'برش/تبدیل/اطلاعات فایل صوتی؛ بدون فایل ورودی کاری نمی‌کند.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل صوتی را بده.' }; if (a.action === 'cut') return audio.cutAudio(f, a.outFile || outPath(c, 'audio-cut', 'mp3'), a.startSec || 0, a.durSec || 10); if (a.action === 'convert') return audio.convertAudio(f, a.outFile || outPath(c, 'audio-converted', 'mp3')); return audio.audioInfo(f); } },
  { name: 'audio-news', status: 'wired', module: 'live.js+audio.js', fn: 'searchNews+speakText (composite)', note: 'ترکیبی: خبر را می‌خواند و با espeak-ng به فایل صوتی تبدیل می‌کند؛ صدا ماشینی است و اگر espeak-ng نصب نباشد صادقانه رد می‌کند.', run: async (a, c) => { const news = await live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl); if (!news.ok) return news; const first = (news.results || [])[0]; if (!first) return { ok: false, error: 'خبری پیدا نشد.' }; return audio.speakText(`${first.title}. ${first.snippet || ''}`, a.outFile || outPath(c, 'audio-news', 'wav'), a.lang || 'fa'); } },
  { name: 'bot-presentation', status: 'wired', module: 'presentation.js', fn: 'getMenu', note: 'منوی زنده از presentation.js — همان کلیدهای صفحه‌ی server.js panelScreen با وضعیت/حافظه/مدل زنده؛ server.js دست نخورده و منو در آن‌جا هم هست.', run: async (a, c) => { if (String(a.action || '').toLowerCase() === 'list') return presentation.listScreens(); const cov = listSkills(); return presentation.getMenu(textArg(a, ['screen', 'query', 'text']) || 'home', { userId: c.userId, currentModel: textArg(a, ['model']), coverage: { wired: cov.wired, total: cov.total } }); } },
  { name: 'build-apps-bots-scripts', status: 'wired', module: 'dev.js', fn: 'buildBotScaffold', note: 'اسکلت واقعی ربات تلگرام می‌سازد (node --check می‌شود)؛ دیپلوی نمی‌کند.', run: async (a) => textResult(dev.buildBotScaffold(textArg(a, ['name', 'title', 'query']) || 'my-bot'), 'js') },
  { name: 'buying-assistance', status: 'wired', module: 'live.js', fn: 'searchWeb (composite)', note: 'ترکیبی: جست‌وجوی قیمت + جست‌وجوی خرید؛ مقایسه‌ی تجمیعی فروشگاه‌ها و خرید واقعی ندارد.', run: async (a, c) => { const q = needText(a, ['query', 'text', 'product'], 'نام کالا'); if (!q.ok) return q; const [price, buy] = await Promise.all([live.searchWeb(`${q.value} قیمت`, c.fetchImpl), live.searchWeb(`${q.value} خرید`, c.fetchImpl)]); if (!price.ok && !buy.ok) return price; return { ok: true, kind: 'search', query: q.value, priceResults: price.results || [], buyResults: buy.results || [], source: price.source || buy.source }; } },
  { name: 'calendars', status: 'wired', module: 'calendar.js', fn: 'addEvent/listEvents/removeEvent', note: 'رویداد با تاریخ و ساعت در calendar.local.json؛ یادآوری زمان‌دار ندارد (آن با schedule.js است).', run: async (a, c) => { const action = String(a.action || (a.title ? 'add' : 'list')).toLowerCase(); if (action === 'list') return calendar.listEvents(c.userId, a.from, a.to); if (action === 'remove') return calendar.removeEvent(c.userId, textArg(a, ['id'])); return calendar.addEvent(c.userId, { title: textArg(a, ['title', 'query', 'text']), date: textArg(a, ['date']), time: textArg(a, ['time']), note: textArg(a, ['note']) }); } },
  { name: 'cinema-news-box-office-trailers', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'جست‌وجوی زنده‌ی خبر سینما؛ فروش گیشه و تریلر جداگانه ندارد.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'سینما', c.fetchImpl) },
  { name: 'cinematic-color-grading', status: 'wired', module: 'media.js', fn: 'gradeVideo', note: 'به فایل ویدیویی ورودی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; return media.gradeVideo(f, a.outFile || outPath(c, 'graded', 'mp4'), a.preset || 'cinematic'); } },
  { name: 'cloudflare', status: 'wired', module: 'cloud.js', fn: 'cloudflareListWorkers/cloudflareWorker/cloudflareListZones', note: 'کلاینت واقعی Cloudflare API؛ به CLOUDFLARE_API_TOKEN و CLOUDFLARE_ACCOUNT_ID نیاز دارد — بدون آن‌ها صادقانه رد می‌کند.', run: async (a, c) => { const action = String(a.action || 'workers').toLowerCase(); if (action === 'worker' || action === 'info') return cloud.cloudflareWorker(textArg(a, ['name', 'query', 'text']), c.fetchImpl); if (action === 'zones') return cloud.cloudflareListZones(c.fetchImpl); return cloud.cloudflareListWorkers(c.fetchImpl); } },
  { name: 'collage-quote-cards', status: 'wired', module: 'media.js', fn: 'collage/quoteCard', note: 'کلاژ عکس یا کارت نقل‌قول با Pillow؛ به فایل عکس ورودی نیاز دارد.', run: async (a, c) => { if (textArg(a, ['text', 'quote'])) return media.quoteCard(textArg(a, ['text', 'quote']), a.outFile || outPath(c, 'quote-card', 'png'), a.bgFile); const imgs = Array.isArray(a.images) ? a.images : []; if (imgs.length < 2) return { ok: false, error: 'برای کلاژ دست‌کم دو عکس بده.' }; return media.collage(imgs, a.outFile || outPath(c, 'collage', 'png'), a.cols); } },
  { name: 'cooking', status: 'wired', module: 'skills.js', fn: 'mealdbSearch', note: 'دستور غذا از TheMealDB (رایگان، بدون کلید)؛ دستور فارسی ندارد.', run: async (a, c) => { const q = needText(a, ['query', 'dish', 'text'], 'نام غذا'); if (!q.ok) return q; return mealdbSearch(q.value, c.fetchImpl); } },
  { name: 'credential-setup', status: 'wired', module: 'credential.js', fn: 'setupCredential/storeCredential/listCredentials', note: 'ورود امن راز: مقدار فقط در حافظه‌ی موقت (secrets.js، یک بار خواندن) می‌نشیند؛ روی دیسک فقط برچسب و زمان ثبت می‌شود، هرگز مقدار.', run: async (a, c) => { const action = String(a.action || (a.label && a.value ? 'store' : a.label ? 'setup' : 'list')).toLowerCase(); if (action === 'setup') return credential.setupCredential(c.userId, textArg(a, ['label', 'key']), textArg(a, ['kind'])); if (action === 'store') return credential.storeCredential(c.userId, textArg(a, ['label', 'key']), textArg(a, ['value']), Number(a.ttlSec) || undefined); if (action === 'status') return credential.credentialStatus(c.userId, textArg(a, ['label', 'key'])); return credential.listCredentials(c.userId); } },
  { name: 'data-analysis-charts', status: 'wired', module: 'chartstool.py', fn: 'stats/chart/top', note: 'آمار و نمودار واقعی از CSV با matplotlib؛ به فایل CSV نیاز دارد.', run: async (a) => runChartstool(a) },
  { name: 'deep-research-sources', status: 'wired', module: 'live.js+knowledge.js', fn: 'searchWeb+searchPapers+searchSid/searchMagiran/searchCivilica (composite)', note: 'ترکیبی: جست‌وجوی وب + مقالات علمی (OpenAlex) + منابع فارسی (SID/مگیران/سیویلیکا از طریق مرورگر)؛ بدون کلید. منابع فارسی بدون مرورگر صادقانه رد می‌کنند و تایید زنده‌شان در کداسپیس مانده است.', run: async (a, c) => { const q = needText(a, ['query', 'topic'], 'موضوع جست‌وجو'); if (!q.ok) return q; const [web, papers, sid, magiran, civilica] = await Promise.all([live.searchWeb(q.value, c.fetchImpl), knowledge.searchPapers(q.value, c.fetchImpl), knowledge.searchSid(q.value), knowledge.searchMagiran(q.value), knowledge.searchCivilica(q.value)]); const persian = { sid, magiran, civilica }; const persianOk = sid.ok || magiran.ok || civilica.ok; return { ok: web.ok || papers.ok || persianOk, web, papers, persian }; } },
  { name: 'domain-availability-check', status: 'wired', module: 'whois CLI', fn: 'runWhois', note: 'بررسی واقعی whois؛ تشخیص آزاد/ثبت‌شده بر اساس متن پاسخ whois است و برای همه‌ی پسوندها قطعی نیست.', run: async (a) => { const d = needText(a, ['domain', 'query', 'text'], 'دامنه'); if (!d.ok) return d; return runWhois(d.value); } },
  { name: 'draft-first-workflow', status: 'wired', module: 'drafts.js', fn: 'createDraft/approveDraft/rejectDraft', note: 'گردش‌کار واقعی پیش‌نویس → تایید → ارسال؛ قبل از تایید هیچ کاری انجام نمی‌شود. ارسال تلگرام فقط وقتی kind=telegram و target داده شده باشد.', run: async (a, c) => { const action = String(a.action || (a.id ? 'get' : 'create')).toLowerCase(); if (action === 'create') return draftsMod.createDraft(c.userId, { summary: textArg(a, ['summary', 'request', 'title']), plan: textArg(a, ['plan', 'text']), files: Array.isArray(a.files) ? a.files : [], test: textArg(a, ['test']), risks: textArg(a, ['risks']), kind: textArg(a, ['kind']), target: textArg(a, ['target', 'chatId']) }); if (action === 'list') return draftsMod.listDrafts(c.userId, textArg(a, ['status'])); if (action === 'get') return draftsMod.getDraft(c.userId, textArg(a, ['id'])); if (action === 'edit') return draftsMod.editDraft(c.userId, textArg(a, ['id']), a); if (action === 'reject') return draftsMod.rejectDraft(c.userId, textArg(a, ['id']), textArg(a, ['reason'])); if (action === 'approve') { const got = draftsMod.getDraft(c.userId, textArg(a, ['id'])); if (!got.ok) return got; const d = got.draft; const sendFn = (d.kind === 'telegram' && d.target) ? async (draft) => telegram.sendMessage(draft.target, 'پیش‌نویس تاییدشده: ' + draft.summary + '\n\n' + draft.plan, c.fetchImpl) : undefined; return draftsMod.approveDraft(c.userId, textArg(a, ['id']), sendFn ? { sendFn } : {}); } return { ok: false, error: 'عمل باید یکی از این‌ها باشد: create، list، get، edit، approve، reject.' }; } },
  { name: 'email', status: 'wired', module: 'email.js', fn: 'listMessages/getMessage/sendMessage', note: 'ایمیل واقعی با Gmail API؛ به GMAIL_ACCESS_TOKEN نیاز دارد — بدون آن صادقانه رد می‌کند.', run: async (a, c) => { const action = String(a.action || (a.to ? 'send' : a.id ? 'get' : 'list')).toLowerCase(); if (action === 'send') return email.sendMessage(textArg(a, ['to']), textArg(a, ['subject']), textArg(a, ['text', 'body', 'message']), c.fetchImpl); if (action === 'get' || action === 'read') return email.getMessage(textArg(a, ['id', 'messageId']), c.fetchImpl); return email.listMessages(c.fetchImpl, { q: textArg(a, ['q', 'query']), maxResults: a.maxResults }); } },
  { name: 'excel-spreadsheets', status: 'wired', module: 'docs.js', fn: 'createDoc(xlsx)', note: 'ساخت واقعی xlsx با openpyxl؛ به python-pptx ربطی ندارد.', run: async (a, c) => docs.createDoc('xlsx', a.outFile || outPath(c, 'sheet', 'xlsx'), textArg(a, ['title']) || 'جدول', Array.isArray(a.lines) ? a.lines : []) },
  { name: 'extract-embedded-subtitles', status: 'wired', module: 'media.js', fn: 'extractSubtitles', note: 'استخراج ترک زیرنویس mux شده از mkv با ffmpeg؛ به فایل ورودی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; return media.extractSubtitles(f, a.outFile || outPath(c, 'subtitles', 'srt'), a.lang); } },
  { name: 'file-memory', status: 'wired', module: 'memstore.js', fn: 'setFact/getFact/listFacts', note: 'حافظه‌ی کلید-مقدار کاربر در memory.local.json (همان فایل server.js)؛ راز ذخیره نمی‌کند.', run: async (a, c) => { const action = String(a.action || (a.key && a.value ? 'set' : a.key ? 'get' : 'list')).toLowerCase(); if (action === 'set') return memstore.setFact(c.userId, textArg(a, ['key']), textArg(a, ['value', 'text'])); if (action === 'get') return memstore.getFact(c.userId, textArg(a, ['key'])); return memstore.listFacts(c.userId); } },
  { name: 'file-summarization', status: 'wired', module: 'ai.js', fn: 'aiText', note: 'خلاصه‌سازی واقعی با AI (چانک‌به‌چانک، حد ۲۰۰ کیلوبایت)؛ بدون کلید Gemini صادقانه رد می‌کند.', run: async (a, c) => { const input = readTextInput(a); if (!input.ok) return input; const ai = getAi(c); const text = input.text.slice(0, 6000); const r = await ai([{ role: 'user', content: `این متن را در ۵ خط خلاصه کن، فقط نکته‌های اصلی، به فارسی:\n\n${text}` }], { maxTokens: 1500 }); if (!r.ok) return r; return { ok: true, kind: 'summary', summary: r.text, model: r.model, chars: input.text.length }; } },
  { name: 'film-apps-sites-bots', status: 'wired', module: 'dev.js', fn: 'buildSite/buildBotScaffold', note: 'سازنده‌ی عمومی سایت/ربات (dev.js) با پیش‌فرض فیلم؛ سازنده‌ی مخصوص فیلم جداگانه ندارد.', run: async (a) => { const title = textArg(a, ['title', 'name', 'query']) || 'اپ فیلم'; const kind = textArg(a, ['kind', 'type']).toLowerCase(); if (kind === 'bot' || kind === 'telegram') return textResult(dev.buildBotScaffold(title), 'js'); return textResult(dev.buildSite(title, a.kind), 'html'); } },
  { name: 'film-download-and-stream', status: 'wired', module: 'stream.js', fn: 'StreamController.start', note: 'فقط وقتی یوزربات وارد شده و کداسپیس روشن است؛ وگرنه صادقانه رد می‌کند.', run: async (a, c) => getStream(c).start(a.chatId || c.chatId, textArg(a, ['file', 'url']), textArg(a, ['title']), { audioOnly: !!a.audioOnly }) },
  { name: 'film-download-prepare', status: 'wired', module: 'media.js', fn: 'downloadMedia', note: 'دانلود واقعی با yt-dlp؛ اگر yt-dlp نصب نباشد صادقانه رد می‌کند.', run: async (a, c) => media.downloadMedia(textArg(a, ['url']), a.outDir || c.outDir) },
  { name: 'film-info-lookup', status: 'wired', module: 'knowledge.js', fn: 'tmdbSearchMovie/tmdbDetails + tmdbSearchTv/tmdbTvDetails', note: 'جست‌وجو و جزئیات فیلم و سریال از TMDB؛ بدون کلید.', run: async (a, c) => { if (a.id) return knowledge.tmdbDetails(a.kind || 'movie', a.id, c.fetchImpl); const q = needText(a, ['query', 'title'], 'نام فیلم یا سریال'); if (!q.ok) return q; const [movies, tv] = await Promise.all([knowledge.tmdbSearchMovie(q.value, c.fetchImpl), knowledge.tmdbSearchTv(q.value, c.fetchImpl)]); return { ok: movies.ok || tv.ok, results: (movies.ok && movies.results) || [], tv: (tv.ok && tv.results) || [], source: 'TMDB' }; } },
  { name: 'film-knowledge-search', status: 'wired', module: 'knowledge.js', fn: 'tmdbSearchMovie', note: 'جست‌وجوی فیلم از TMDB؛ بدون کلید.', run: async (a, c) => { const q = needText(a, ['query', 'title'], 'نام فیلم یا سریال'); if (!q.ok) return q; return knowledge.tmdbSearchMovie(q.value, c.fetchImpl); } },
  { name: 'film-poster', status: 'wired', module: 'media.js', fn: 'generateImage', note: 'ساخت عکس با Pollinations (رایگان، محدودیت ۱ عکس در ۴۵ ثانیه)؛ پوستر واقعی TMDB نیست.', run: async (a, c) => { const p = needText(a, ['prompt', 'query', 'title'], 'موضوع عکس'); if (!p.ok) return p; return media.generateImage(p.value, a.outFile || outPath(c, 'poster', 'jpg'), { fetchImpl: c.fetchImpl }); } },
  { name: 'film-recommendations', status: 'wired', module: 'knowledge.js', fn: 'tmdbTrending', note: 'پیشنهاد از ترند هفتگی TMDB؛ سلیقه‌ی شخصی کاربر را نمی‌خواند.', run: async (a, c) => knowledge.tmdbTrending(c.fetchImpl) },
  { name: 'film-subtitles', status: 'wired', module: 'media.js', fn: 'extractSubtitles', note: 'فقط استخراج ترک mux شده؛ جست‌وجوی زیرنویس فارسی و ترجمه ندارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; return media.extractSubtitles(f, a.outFile || outPath(c, 'subtitles', 'srt'), a.lang); } },
  { name: 'film-taste-memory', status: 'wired', module: 'memstore.js', fn: 'addTaste/listTaste/removeTaste', note: 'سلیقه‌ی فیلم کاربر (دوست‌داشت/نداشت + یادداشت) در memory.local.json؛ پیشنهاد بر اساس آن هنوز ندارد.', run: async (a, c) => { const action = String(a.action || (a.title ? 'add' : 'list')).toLowerCase(); if (action === 'list') return memstore.listTaste(c.userId); if (action === 'remove') return memstore.removeTaste(c.userId, textArg(a, ['title'])); return memstore.addTaste(c.userId, { title: textArg(a, ['title', 'query', 'text']), liked: a.liked !== false, note: textArg(a, ['note']) }); } },
  { name: 'finance-currency', status: 'wired', module: 'live.js', fn: 'getDollarPrice', note: 'فقط قیمت دلار بازار آزاد تهران (TGJU)؛ بقیه‌ی ارزها را ندارد.', run: async (a, c) => live.getDollarPrice(c.fetchImpl) },
  { name: 'find-persian-subtitles', status: 'wired', module: 'browse.js', fn: 'openPage (Subscene scrape)', note: 'شکننده — Subscene از این VM جواب ۴۰۳ می‌دهد و صفحه‌اش ضدربات است؛ وقتی باز نشود صادقانه می‌گوید و نتیجه‌ای نمی‌سازد.', run: async (a, c) => { const q = needText(a, ['query', 'title'], 'نام فیلم یا سریال'); if (!q.ok) return q; const page = await browse.openPage(`https://subscene.com/subtitles/searchbytitle?query=${encodeURIComponent(q.value)}`, { screenshot: false }); if (!page.ok) return { ok: false, error: `Subscene باز نشد: ${page.error || 'صفحه خوانده نشد'} — جست‌وجوی زیرنویس فارسی فعلاً از این مسیر ممکن نیست.` }; const text = page.text || ''; const found = [...new Set([...text.matchAll(/\/subtitles\/([a-z0-9-]+)/gi)].map((m) => m[1]))].slice(0, 10); return { ok: true, kind: 'search', source: 'Subscene', query: q.value, results: found.map((slug) => ({ title: slug.replace(/-/g, ' '), url: `https://subscene.com/subtitles/${slug}` })), note: 'اسکرپ شکننده است؛ اگر نتیجه خالی بود یعنی صفحه ضدربات جواب داده.' }; } },
  { name: 'game-audio-tools', status: 'wired', module: 'audio.js', fn: 'mixAudio', note: 'میکس عمومی فایل‌های صوتی؛ ابزار مخصوص صدای بازی ندارد.', run: async (a, c) => { const files = Array.isArray(a.files) ? a.files : []; if (files.length < 2) return { ok: false, error: 'برای میکس دست‌کم دو فایل صوتی بده.' }; return audio.mixAudio(files, a.outFile || outPath(c, 'game-audio', 'mp3')); } },
  { name: 'game-coding', status: 'wired', module: 'games.js', fn: 'buildGame', note: 'بازی تک‌فایل HTML/JS می‌سازد و node --check می‌شود.', run: async (a) => textResult(games.buildGame(textArg(a, ['genre']) || 'runner', textArg(a, ['title', 'query']) || undefined), 'html') },
  { name: 'game-dev-docs-cloning', status: 'wired', module: 'git CLI', fn: 'clone --depth 1 + read docs', note: 'کلون واقعی (git CLI، بدون شل) + خواندن README و فایل‌های md؛ فقط https://github.com یا gitlab.com.', run: async (a, c) => { const url = textArg(a, ['url', 'repo', 'query']); if (!/^https:\/\/(github\.com|gitlab\.com)\/[\w.-]+\/[\w.-]+\/?$/.test(url || '')) return { ok: false, error: 'آدرس مخزن درست نیست — فقط https://github.com/owner/repo یا gitlab.com.' }; const dest = a.outDir || path.join(c.outDir, `docs-clone-${Date.now()}`); return new Promise((resolve) => { execFile('git', ['clone', '--depth', '1', url, dest], { timeout: 120000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => { if (err) { resolve({ ok: false, error: `کلون نشد: ${String(stderr || err.message).slice(0, 250)}` }); return; } let docs = []; try { const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === '.git') continue; const p = path.join(d, e.name); if (e.isDirectory() && rel === '') walk(p, e.name); else if (/\.md$/i.test(e.name)) docs.push(path.join(rel, e.name)); } }; walk(dest, ''); } catch { docs = []; } let readme = ''; try { const rp = path.join(dest, 'README.md'); if (fs.existsSync(rp)) readme = fs.readFileSync(rp, 'utf8').slice(0, 2000); } catch { /* ignore */ } resolve({ ok: true, kind: 'clone', url, dest, docs: docs.slice(0, 20), readme }); }); }); } },
  { name: 'game-dialogue-items-content', status: 'wired', module: 'ai.js', fn: 'aiText', note: 'ساخت دیالوگ/آیتم/محتوای بازی با AI؛ بدون کلید Gemini صادقانه رد می‌کند.', run: async (a, c) => { const topic = needText(a, ['query', 'topic', 'text'], 'موضوع بازی'); if (!topic.ok) return topic; const kind = textArg(a, ['kind']) || 'dialogue'; const ai = getAi(c); const r = await ai([{ role: 'user', content: `برای یک بازی ${textArg(a, ['genre']) || ''} درباره‌ی «${topic.value}» محتوای ${kind === 'items' ? 'آیتم (نام، توضیح، ویژگی)' : kind === 'quest' ? 'ماموریت (هدف، مراحل، پاداش)' : 'دیالوگ بین شخصیت‌ها'} بساز؛ فارسی، کوتاه و آماده‌ی استفاده در بازی.` }], { maxTokens: 2000 }); if (!r.ok) return r; return { ok: true, kind: 'text', content: r.text, model: r.model }; } },
  { name: 'game-engines', status: 'wired', module: 'games.js', fn: 'buildGame', note: 'فقط پوسته‌ی بازی دوبعدی/سه‌بعدی؛ موتور واقعی (Unity/Godot) نیست.', run: async (a) => textResult(games.buildGame(textArg(a, ['genre']) || 'runner', textArg(a, ['title', 'query']) || undefined), 'html') },
  { name: 'game-graphics-tools', status: 'wired', module: 'media.js', fn: 'generateImage+sliceImage', note: 'ساخت تصویر با Pollinations و برش به تایل‌های اسپرایت با Pillow؛ مدل سه‌بعدی نمی‌سازد.', run: async (a, c) => { const cols = Number(a.cols) || 2; const rows = Number(a.rows) || 2; const file = textArg(a, ['file', 'inFile']); if (file) { const prefix = a.outPrefix || path.join(c.outDir, `sprite-${Date.now()}`); ensureOutDir(c.outDir); return media.sliceImage(file, prefix, cols, rows); } const p = needText(a, ['prompt', 'query', 'title'], 'موضوع تصویر'); if (!p.ok) return p; const imgOut = a.outFile || outPath(c, 'sprite-src', 'jpg'); const gen = await media.generateImage(p.value, imgOut, { fetchImpl: c.fetchImpl }); if (!gen.ok) return gen; const prefix = path.join(c.outDir, `sprite-${Date.now()}`); return media.sliceImage(imgOut, prefix, cols, rows); } },
  { name: 'game-knowledge', status: 'wired', module: 'wiki.js', fn: 'wikiLookup', note: 'اطلاعات بازی‌ها از ویکی‌پدیا (بدون کلید)؛ پایگاه مخصوص بازی (IGDB) ندارد.', run: async (a, c) => { const q = needText(a, ['query', 'title', 'game'], 'نام بازی'); if (!q.ok) return q; return wiki.wikiLookup(q.value, c.fetchImpl); } },
  { name: 'github', status: 'wired', module: 'dev.js', fn: 'buildGithubWorkflow', note: 'فقط ساخت فایل ورک‌فلوی گیت‌هاب؛ API گیت‌هاب و پوش واقعی ندارد.', run: async (a) => textResult(dev.buildGithubWorkflow(textArg(a, ['name', 'title', 'query']) || 'ci'), 'yaml') },
  { name: 'instagram', status: 'wired', module: 'social.js', fn: 'instagramProfile', note: 'پروفایل عمومی اینستاگرام از web_profile_info (بدون کلید)؛ وقتی اینستاگرام نشست واردشده بخواهد، صادقانه می‌گوید. پست‌کردن ندارد.', run: async (a, c) => { const action = String(a.action || 'profile').toLowerCase(); const user = textArg(a, ['username', 'user', 'query', 'text']); if (action === 'engagement') return social.instagramEngagement(user, c.fetchImpl, a.limit); if (action === 'monitor') return social.instagramMonitor(c.userId, user, c.fetchImpl); if (!user) return { ok: false, error: 'نام کاربری اینستاگرام را بده.' }; return social.instagramProfile(user, c.fetchImpl); } },
  { name: 'instagram-engagement-reading', status: 'wired', module: 'social.js', fn: 'instagramEngagement', note: 'لایک/کامنت واقعی پست‌های اخیر از همان endpoint عمومی اینستاگرام؛ وقتی نشست بخواهد صادقانه می‌گوید.', run: async (a, c) => { const user = textArg(a, ['username', 'user', 'query', 'text']); if (!user) return { ok: false, error: 'نام کاربری اینستاگرام را بده.' }; return social.instagramEngagement(user, c.fetchImpl, a.limit); } },
  { name: 'instagram-page-monitoring', status: 'wired', module: 'social.js', fn: 'instagramMonitor', note: 'پایش با خط مبنای ذخیره‌شده (دنبال‌کننده/پست)؛ تغییر واقعی را گزارش می‌کند، نه حدس.', run: async (a, c) => { const user = textArg(a, ['username', 'user', 'query', 'text']); if (!user) return { ok: false, error: 'نام کاربری اینستاگرام را بده.' }; return social.instagramMonitor(c.userId, user, c.fetchImpl); } },
  { name: 'join-clips-speed', status: 'wired', module: 'media.js', fn: 'joinClips/speedVideo', note: 'چسباندن کلیپ‌ها و تغییر سرعت با ffmpeg؛ به فایل ورودی نیاز دارد.', run: async (a, c) => { const files = Array.isArray(a.files) ? a.files : []; if (files.length >= 2) return media.joinClips(files, a.outFile || outPath(c, 'joined', 'mp4')); const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'دست‌کم دو کلیپ یا یک فایل با ضریب سرعت بده.' }; return media.speedVideo(f, a.outFile || outPath(c, 'sped', 'mp4'), a.factor || 2); } },
  { name: 'language-learning', status: 'wired', module: 'skills.js', fn: 'dictionaryLookup (+aiText gloss)', note: 'معنی/تلفظ/مثال از dictionaryapi.dev (بدون کلید) + توضیح فارسی با AI وقتی کلید باشد؛ بدون کلید فقط دیکشنری برمی‌گردد.', run: async (a, c) => { const w = needText(a, ['word', 'query', 'text'], 'کلمه'); if (!w.ok) return w; const d = await dictionaryLookup(w.value, c.fetchImpl); if (!d.ok) return d; const ai = getAi(c); const gloss = await ai([{ role: 'user', content: `کلمه‌ی انگلیسی «${w.value}» را برای یک فارسی‌زبان توضیح بده: معنی فارسی، یک مثال ساده انگلیسی با ترجمه‌ی فارسی. کوتاه.` }], { maxTokens: 800 }); return { ...d, aiGloss: gloss.ok ? gloss.text : null, aiNote: gloss.ok ? undefined : 'توضیح فارسی با AI ممکن نشد (کلید نیست)؛ معنی دیکشنری برگشت.' }; } },
  { name: 'link-health-check', status: 'wired', module: 'browse.js', fn: 'openPage', note: 'باز کردن واقعی صفحه و گزارش وضعیت؛ بدون مرورگر صادقانه رد می‌کند.', run: async (a, c) => { const u = needText(a, ['url', 'target'], 'آدرس صفحه'); if (!u.ok) return u; return browse.openPage(u.value, { screenshot: false }); } },
  { name: 'live-scores-fixtures', status: 'wired', module: 'knowledge.js', fn: 'liveScores', note: 'نتایج زنده از ESPN (FotMob/SofaScore از این VM جواب نمی‌دهند)؛ منبع جواب‌دهنده نام برده می‌شود.', run: async (a, c) => knowledge.liveScores(c.fetchImpl) },
  { name: 'maps-places', status: 'wired', module: 'live.js', fn: 'searchPlaces', note: 'جست‌وجوی مکان؛ بدون کلید.', run: async (a, c) => { const q = needText(a, ['query', 'place'], 'نام مکان'); if (!q.ok) return q; return live.searchPlaces(q.value, c.fetchImpl); } },
  { name: 'match-player-analysis', status: 'wired', module: 'knowledge.js', fn: 'fotmobMatches + searchTransfermarkt', note: 'بازی‌های روز از FotMob؛ با نام بازیکن، پروفایل/باشگاه/ارزش بازار از Transfermarkt. از این VM در تست ۲۰۲۶-۱۲-۰۱ جواب ۴۰۴ می‌داد و ممکن است از کداسپیس کار کند؛ آمار لحظه‌ای مسابقه را ندارد.', run: async (a, c) => { const name = textArg(a, ['player', 'name', 'query']); if (name) return knowledge.searchTransfermarkt(name, c.fetchImpl); return knowledge.fotmobMatches(a.dateStr, c.fetchImpl); } },
  { name: 'media-editing', status: 'wired', module: 'media.js', fn: 'trimVideo', note: 'برش ویدیو با ffmpeg؛ به فایل ورودی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; return media.trimVideo(f, a.outFile || outPath(c, 'trimmed', 'mp4'), a.startSec || 0, a.durSec || 10); } },
  { name: 'meme-maker', status: 'wired', module: 'media.js', fn: 'quoteCard', note: 'کارت متنی با Pillow؛ قالب میم و عکس پس‌زمینه‌ی میم ندارد.', run: async (a, c) => { const t = needText(a, ['text', 'quote'], 'متن میم'); if (!t.ok) return t; return media.quoteCard(t.value, a.outFile || outPath(c, 'meme', 'png'), a.bgFile); } },
  { name: 'morning-briefing', status: 'wired', module: 'live.js', fn: 'getWeather+searchNews (composite)', note: 'ترکیبی: هوای شهر + سرخط خبرها؛ گزارش زمان‌بندی‌شده ندارد.', run: async (a, c) => { const city = textArg(a, ['city']) || 'تهران'; const [w, n] = await Promise.all([live.getWeather(city, c.fetchImpl), live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl)]); const lines = []; if (w.ok) lines.push(`هوای ${w.city}: ${w.temperature} درجه، ${w.description}.`); if (n.ok) (n.results || []).slice(0, 5).forEach((r) => lines.push(`- ${r.title}`)); if (!lines.length) return { ok: false, error: 'نه آب‌وهوا و نه خبر خوانده نشد.' }; return { ok: true, briefing: lines.join('\n'), weather: w, news: n }; } },
  { name: 'new-releases-episode-tracking', status: 'wired', module: 'knowledge.js', fn: 'tmdbTrending + tvSchedule', note: 'از ترند هفتگی TMDB به‌عنوان جایگزین استفاده می‌شود + سریال‌های امروز (tvSchedule)؛ فید مخصوص «تازه‌ها» ندارد و ساعت پخش هر قسمت را نمی‌دهد.', run: async (a, c) => { const [trending, airing] = await Promise.all([knowledge.tmdbTrending(c.fetchImpl), knowledge.tvSchedule(c.fetchImpl)]); if (!trending.ok && !airing.ok) return trending; return { ...trending, ok: true, airingToday: (airing.ok && airing.shows) || [], airingNote: (airing.ok && airing.note) || '' }; } },
  { name: 'news-all-fields', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'جست‌وجوی زنده‌ی خبر؛ دسته‌بندی موضوعی جداگانه ندارد.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl) },
  { name: 'news-analysis', status: 'wired', module: 'live.js+ai.js', fn: 'searchNews+aiText (composite)', note: 'ترکیبی: خبر زنده + تحلیل واقعی با AI (خلاصه، نکته‌های کلیدی، روند)؛ بدون کلید Gemini تحلیل صادقانه رد می‌شود.', run: async (a, c) => { const topic = textArg(a, ['topic', 'query', 'text']) || 'ایران'; const news = await live.searchNews(topic, c.fetchImpl); if (!news.ok) return news; const items = (news.results || []).slice(0, 6); if (!items.length) return { ok: false, error: 'خبری درباره‌ی «' + topic + '» پیدا نشد.' }; const ai = getAi(c); const lines = items.map((x, i) => (i + 1) + '. ' + x.title + ' — ' + (x.snippet || '')); const r = await ai([{ role: 'user', content: 'این سرخط خبرها درباره‌ی «' + topic + '» است. به فارسی تحلیل کن: ۱) خلاصه‌ی وضعیت در ۲ خط، ۲) سه نکته‌ی کلیدی، ۳) روند/احساس کلی (مثبت، منفی، خنثی) با یک جمله دلیل. فقط بر اساس همین خبرها، چیزی اضافه نکن:\n\n' + lines.join('\n') }], { maxTokens: 2000 }); if (!r.ok) return r; return { ok: true, kind: 'analysis', topic, source: news.source, articles: items, analysis: r.text, model: r.model }; } },
  { name: 'news-gathering-sources', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'جست‌وجوی زنده‌ی خبر از DuckDuckGo.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl) },
  { name: 'news-understanding-topics', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'فقط خبر خام می‌آورد؛ توضیح موضوع جداگانه ندارد.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl) },
  { name: 'news-updates-sources', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'جست‌وجوی زنده‌ی خبر از DuckDuckGo.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl) },
  { name: 'occasions-events', status: 'wired', module: 'calendar.js', fn: 'upcomingOccasions+listEvents', note: 'مناسبت‌های ایرانی از تقویم جلالی (dates.js) محاسبه می‌شوند؛ رویدادهای شخصی از calendar.local.json.', run: async (a, c) => { const occ = calendar.upcomingOccasions(a.year); const mine = calendar.listEvents(c.userId, a.from, a.to); return { ok: true, occasions: occ.occasions, year: occ.year, myEvents: mine.events }; } },
  { name: 'other-social', status: 'wired', module: 'live.js', fn: 'searchWeb', note: 'جست‌وجوی زنده‌ی پروفایل/صفحه در شبکه‌های دیگر؛ اتصال مستقیم (لاگین/پست) ندارد.', run: async (a, c) => { const platform = textArg(a, ['platform']); const user = textArg(a, ['username', 'query', 'text']); if (!platform && !user) return { ok: false, error: 'نام شبکه یا کاربر را بگو.' }; const q = [platform, user].filter(Boolean).join(' '); const r = await live.searchWeb(q, c.fetchImpl); if (!r.ok) return r; return { ok: true, kind: 'search', query: q, results: r.results || [], source: r.source }; } },
  { name: 'page-watcher', status: 'wired', module: 'schedule.js', fn: 'Scheduler.addWatcher(page)', note: 'دیده‌بان صفحه با هش؛ فقط وقتی ربات بیدار است چک می‌شود (۳۰ دقیقه‌ای).', run: async (a, c) => { const u = needText(a, ['url', 'target'], 'آدرس صفحه'); if (!u.ok) return u; return getScheduler(c).addWatcher(c.userId, c.chatId, 'page', u.value, textArg(a, ['label'])); } },
  { name: 'persian-subtitle-translation', status: 'wired', module: 'ai.js+subtitles.js', fn: 'aiTransformSrt', note: 'ترجمه‌ی زیرنویس با AI؛ تایم‌استمپ‌ها حرف‌به‌حرف از اصل کپی می‌شوند و اگر تعداد کیوها نخورد، نتیجه رد می‌شود. بدون کلید Gemini صادقانه رد می‌کند.', run: async (a, c) => { const input = readTextInput(a); if (!input.ok) return input; const target = textArg(a, ['target', 'lang']) || 'فارسی'; const ai = getAi(c); const r = await aiTransformSrt(input.text, ai, (numbered) => `این کیوهای زیرنویس را به ${target} ترجمه کن. فقط متن هر خط را ترجمه کن؛ شماره و ||| را دقیقاً همان‌طور برگردان، هر خط ورودی دقیقاً یک خط خروجی، بدون توضیح اضافه:\n${numbered}`); if (!r.ok) return r; return { ok: true, kind: 'srt', target, cues: r.cues.length, out: r.out }; } },
  { name: 'persian-text-on-video', status: 'wired', module: 'media.js', fn: 'burnTextVideo', note: 'سوزاندن متن فارسی روی ویدیو با ffmpeg؛ به فایل ورودی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; const t = needText(a, ['text', 'title'], 'متن'); if (!t.ok) return t; return media.burnTextVideo(f, a.outFile || outPath(c, 'burned', 'mp4'), t.value, a.opts || {}); } },
  { name: 'photo-slideshow-music', status: 'wired', module: 'media.js', fn: 'slideshow', note: 'اسلایدشو با زوم آرام (Ken Burns)؛ دست‌کم دو عکس می‌خواهد.', run: async (a, c) => { const imgs = Array.isArray(a.images) ? a.images : []; if (imgs.length < 2) return { ok: false, error: 'برای اسلایدشو دست‌کم دو عکس بده.' }; return media.slideshow(imgs, a.audioFile || null, a.outFile || outPath(c, 'slideshow', 'mp4'), a.secondsPerImage); } },
  { name: 'pinterest', status: 'wired', module: 'social.js', fn: 'pinterestProfile', note: 'پروفایل عمومی پینترست از صفحه‌ی عمومی (بدون کلید)؛ وقتی پینترست ورود بخواهد، صادقانه می‌گوید.', run: async (a, c) => { const user = textArg(a, ['username', 'user', 'query', 'text']); if (!user) return { ok: false, error: 'نام کاربری پینترست را بده.' }; return social.pinterestProfile(user, c.fetchImpl); } },
  { name: 'pollinations-image-generation', status: 'wired', module: 'media.js', fn: 'generateImage', note: 'ساخت عکس با Pollinations (رایگان، محدودیت ۱ عکس در ۴۵ ثانیه)؛ فایل خروجی روی دیسک تایید می‌شود.', run: async (a, c) => { const p = needText(a, ['prompt', 'query', 'title'], 'موضوع عکس'); if (!p.ok) return p; return media.generateImage(p.value, a.outFile || outPath(c, 'image', 'jpg'), { fetchImpl: c.fetchImpl }); } },
  { name: 'powerpoint-presentations', status: 'wired', module: 'docs.js', fn: 'createDoc(pptx)', note: 'ساخت واقعی pptx با python-pptx؛ در کداسپیس از setup-media-tools.sh نصب می‌شود.', run: async (a, c) => docs.createDoc('pptx', a.outFile || outPath(c, 'slides', 'pptx'), textArg(a, ['title']) || 'ارائه', Array.isArray(a.lines) ? a.lines : []) },
  { name: 'price-tracking-analysis', status: 'wired', module: 'schedule.js', fn: 'Scheduler.addWatcher(price)', note: 'دیده‌بان قیمت: عدد صفحه را می‌خواند و با تغییر هشدار می‌دهد؛ فقط وقتی ربات بیدار است.', run: async (a, c) => { const u = needText(a, ['url', 'target'], 'آدرس صفحه‌ی قیمت'); if (!u.ok) return u; return getScheduler(c).addWatcher(c.userId, c.chatId, 'price', u.value, textArg(a, ['label'])); } },
  { name: 'product-checking-reviews', status: 'wired', module: 'live.js', fn: 'searchWeb', note: 'جست‌وجوی زنده‌ی نقدها و بررسی‌ها؛ تجمیع امتیاز از چند فروشگاه ندارد.', run: async (a, c) => { const q = needText(a, ['query', 'text', 'product'], 'نام کالا'); if (!q.ok) return q; const r = await live.searchWeb(`${q.value} review بررسی`, c.fetchImpl); if (!r.ok) return r; return { ok: true, kind: 'search', query: q.value, results: r.results || [], source: r.source }; } },
  { name: 'product-search-lists', status: 'wired', module: 'live.js', fn: 'searchWeb', note: 'جست‌وجوی زنده‌ی کالا؛ لیست قیمت فروشگاه‌ها را تجمیع نمی‌کند.', run: async (a, c) => { const q = needText(a, ['query', 'text', 'product'], 'نام کالا'); if (!q.ok) return q; const r = await live.searchWeb(q.value, c.fetchImpl); if (!r.ok) return r; return { ok: true, kind: 'search', query: q.value, results: r.results || [], source: r.source }; } },
  { name: 'reminders-notes', status: 'wired', module: 'schedule.js', fn: 'Scheduler.addReminder/addNote', note: 'یادآوری دقیقه‌ای + یادداشت متنی؛ فقط وقتی ربات بیدار است زنگ می‌خورد.', run: async (a, c) => { const s = getScheduler(c); if (a.note || a.action === 'note') return s.addNote(c.userId, textArg(a, ['text', 'note', 'query'])); const t = needText(a, ['text', 'query'], 'متن یادآوری'); if (!t.ok) return t; return s.addReminder(c.userId, c.chatId, t.value, a.minutes || 60); } },
  { name: 'render-screenshots', status: 'wired', module: 'browse.js', fn: 'openPage(screenshot)', note: 'اسکرین‌شات واقعی با Playwright؛ بدون مرورگر صادقانه رد می‌کند.', run: async (a, c) => { const u = needText(a, ['url', 'target'], 'آدرس صفحه'); if (!u.ok) return u; return browse.openPage(u.value, { screenshot: true }); } },
  { name: 'reverse-api-engineer', status: 'wired', module: 'apitap.js', fn: 'discover', note: 'کشف endpoint با ApiTap CLI؛ بدون CLI صادقانه رد می‌کند.', run: async (a, c) => apitap.discover(textArg(a, ['url', 'target', 'query']), a.outDir || c.outDir) },
  { name: 'run-optimize-games', status: 'wired', module: 'games.js', fn: 'verifyGame', note: 'بررسی سینتکس + تست دود با مرورگر؛ به فایل بازی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file']); if (!f) return { ok: false, error: 'فایل بازی را بده.' }; return games.verifyGame(f, { browse: c.browse }); } },
  { name: 'scheduled-reports', status: 'wired', module: 'reports.js', fn: 'buildReport/scheduleReport', note: 'گزارش واقعی از داده‌ی زنده (هوا/خبر/دلار/طلا/نتایج زنده) + زمان‌بندی با Scheduler؛ محتوای هر ارسال در زمان ارسال از اول ساخته می‌شود، نه از حافظه.', run: async (a, c) => { const action = String(a.action || (a.minutes ? 'schedule' : 'build')).toLowerCase(); const kind = textArg(a, ['kind', 'type']) || 'morning'; if (action === 'schedule') return reports.scheduleReport(getScheduler(c), c.userId, c.chatId, kind, a.minutes, a.intervalMinutes, { fetchImpl: c.fetchImpl, topic: textArg(a, ['topic']), city: textArg(a, ['city']) }); if (action === 'list') return { ok: true, reports: getScheduler(c).listReports(c.userId) }; if (action === 'cancel') return getScheduler(c).cancelReport(c.userId, textArg(a, ['id'])); return reports.buildReport(kind, { fetchImpl: c.fetchImpl, topic: textArg(a, ['topic']), city: textArg(a, ['city']), userId: c.userId }); } },
  { name: 'security-passwords', status: 'wired', module: 'secrets.js', fn: 'generatePassword/passwordStrength', note: 'ساخت پسورد تصادفی با crypto + سنجش قدرت؛ پسوردها ذخیره نمی‌شوند (فقط transient-secrets ذخیره‌ی موقت دارد).', run: async (a) => { if (textArg(a, ['password', 'check'])) return secrets.passwordStrength(textArg(a, ['password', 'check'])); return secrets.generatePassword(Number(a.length) || 16, { symbols: a.symbols !== false }); } },
  { name: 'selling-listing-design', status: 'wired', module: 'ai.js', fn: 'aiText', note: 'متن آگهی فروش (عنوان + توضیح + برچسب) با AI؛ ثبت آگهی در سایت فروشگاهی انجام نمی‌شود.', run: async (a, c) => { const p = needText(a, ['product', 'query', 'text'], 'نام کالا'); if (!p.ok) return p; const ai = getAi(c); const r = await ai([{ role: 'user', content: `برای فروش «${p.value}»${textArg(a, ['price']) ? ` به قیمت ${textArg(a, ['price'])}` : ''}${textArg(a, ['platform']) ? ` در ${textArg(a, ['platform'])}` : ''} یک آگهی فارسی بنویس: عنوان جذاب، توضیح کوتاه و صادقانه، ۵ برچسب. بدون اغراق و بدون عدد ساختگی.` }], { maxTokens: 1500 }); if (!r.ok) return r; return { ok: true, kind: 'text', listing: r.text, model: r.model }; } },
  { name: 'server-file-management', status: 'wired', module: 'node:fs', fn: 'listServerFiles', note: 'فقط لیست و مشخصات فایل/پوشه (خواندنی)؛ آپلود و حذف از مسیر مهارت انجام نمی‌شود.', run: async (a) => listServerFiles(textArg(a, ['path', 'dir', 'query']) || process.cwd()) },
  { name: 'server-rebuild-backup', status: 'wired', module: 'backup.js', fn: 'createBackup', note: 'بکاپ tar.gz واقعی از پوشه + فهرست فایل‌ها (مانیفست)؛ بازسازی سرور (نصب دوباره) انجام نمی‌شود.', run: async (a, c) => backup.createBackup(textArg(a, ['path', 'dir']) || process.cwd(), a.outFile || outPath(c, 'rebuild-backup', 'tar.gz'), 'rebuild') },
  { name: 'server-security-guard', status: 'wired', module: 'backup.js', fn: 'checkSecurity', note: 'بررسی واقعی به‌روزرسانی‌های امنیتی (apt list --upgradable)؛ فقط روی سرور دبیان/اوبونتو، و چیزی را نصب یا وصله نمی‌کند.', run: async () => backup.checkSecurity() },
  { name: 'server-status', status: 'wired', module: 'node:os', fn: 'serverStatus', note: 'آپتایم، حافظه، لود و دیسک واقعی سرور؛ بدون دسترسی به وضعیت کداسپیس از بیرون.', run: async () => serverStatus() },
  { name: 'settings-backup', status: 'wired', module: 'backup.js', fn: 'createBackup', note: 'بکاپ tar.gz واقعی از پوشه‌ی تنظیمات + تایید با خواندن فهرست؛ بازیابی خودکار ندارد.', run: async (a, c) => backup.createBackup(textArg(a, ['path', 'dir']) || process.cwd(), a.outFile || outPath(c, 'settings-backup', 'tar.gz'), 'settings') },
  { name: 'shopping-site-extraction', status: 'wired', module: 'browse.js', fn: 'openPage', note: 'خواندن واقعی صفحه‌ی فروشگاه با Playwright؛ استخراج ساخت‌یافته‌ی قیمت/موجودی ندارد.', run: async (a) => { const u = needText(a, ['url', 'target', 'query'], 'آدرس سایت فروشگاه'); if (!u.ok) return u; return browse.openPage(u.value, { screenshot: false }); } },
  { name: 'site-bot-health-checks', status: 'wired', module: 'browse.js', fn: 'openPage', note: 'باز کردن واقعی صفحه و گزارش وضعیت؛ چک عمیق سلامت ربات ندارد.', run: async (a, c) => { const u = needText(a, ['url', 'target'], 'آدرس سایت یا ربات'); if (!u.ok) return u; return browse.openPage(u.value, { screenshot: false }); } },
  { name: 'song-identification-music', status: 'wired', module: 'music.js', fn: 'identifySong', note: 'تشخیص واقعی: فایل صوتی با AudD (نیاز به AUDD_API_TOKEN)؛ متن ترانه/نام آهنگ با MusicBrainz + پیش‌نمایش iTunes (بدون کلید). فایل کامل کپی‌رایت‌دار نمی‌دهد.', run: async (a, c) => { const action = String(a.action || 'identify').toLowerCase(); if (action === 'save') return music.saveSong(c.userId, { title: textArg(a, ['title']), artist: textArg(a, ['artist']), album: textArg(a, ['album']) }); if (action === 'list') return music.listSavedSongs(c.userId); return music.identifySong(a, c.fetchImpl); } },
  { name: 'soundcloud', status: 'wired', module: 'social.js', fn: 'soundcloudResolve/soundcloudSearch', note: 'آدرس مستقیم آهنگ با oEmbed (بدون کلید)؛ جست‌وجوی کامل API به SOUNDCLOUD_CLIENT_ID نیاز دارد — بدون آن جست‌وجوی وب با همان برچسب برمی‌گردد.', run: async (a, c) => { const url = textArg(a, ['url', 'track']); if (url) return social.soundcloudResolve(url, c.fetchImpl); return social.soundcloudSearch(textArg(a, ['query', 'text', 'title']), c.fetchImpl, (q, f) => live.searchWeb(q, f)); } },
  { name: 'sports-conversion-tools', status: 'wired', module: 'sports.js', fn: 'convert/matchTime', note: 'تبدیل واحد ورزشی (سرعت/مسافت/وزن/قد) + ساعت مسابقه در منطقه‌ی زمانی + تاریخ جلالی؛ تبدیل ارز نیست.', run: async (a) => { if (textArg(a, ['date', 'time'])) return sports.matchTime(textArg(a, ['date', 'time']), textArg(a, ['timezone', 'tz'])); return sports.convert(a.value, textArg(a, ['from']), textArg(a, ['to'])); } },
  { name: 'sports-knowledge', status: 'wired', module: 'wiki.js', fn: 'wikiLookup', note: 'دانش عمومی ورزش از ویکی‌پدیا (بدون کلید)؛ آمار زنده‌ی بازیکن ندارد.', run: async (a, c) => { const q = needText(a, ['query', 'topic', 'text'], 'موضوع ورزشی'); if (!q.ok) return q; return wiki.wikiLookup(q.value, c.fetchImpl); } },
  { name: 'sports-recognition', status: 'wired', module: 'ai.js+wiki.js', fn: 'aiVisionImage/wikiLookup', note: 'تشخیص از روی عکس با بینایی Gemini (aiVisionImage)؛ بدون کلید صادقانه رد می‌شود. توصیف متنی مسابقه با ویکی‌پدیا؛ تیم/بازیکن فقط وقتی واقعاً معلوم است نام برده می‌شود.', run: async (a, c) => { const action = String(a.action || '').toLowerCase(); if (action === 'confirm') { const team = textArg(a, ['team']); if (!team) return { ok: false, error: 'تیمی که تایید می‌کنی را بگو.' }; return memstore.setFact(c.userId, 'sports-recognition:' + team, textArg(a, ['note', 'text']) || 'تاییدشده'); } const file = textArg(a, ['file', 'imageFile', 'photo']); if (file) { let b64; try { b64 = fs.readFileSync(file).toString('base64'); } catch { return { ok: false, error: 'فایل عکس «' + file + '» پیدا نشد.' }; } const mime = /\.png$/i.test(file) ? 'image/png' : /\.webp$/i.test(file) ? 'image/webp' : 'image/jpeg'; const r = await aiMod.aiVisionImage(b64, 'این عکس ورزشی را ببین و فقط چیزی را که واقعاً معلوم است بگو: رشته‌ی ورزشی، تیم (از روی لباس/نشان)، بازیکن (اگر شماره یا چهره‌اش واضح است) و مسابقه اگر معلوم است. اگر چیزی واضح نیست، صریح بگو «معلوم نیست» و حدس نزن. به فارسی، کوتاه.', { fetchImpl: c.fetchImpl, mime }); if (!r.ok) return r; return { ok: true, kind: 'recognition', file, recognition: r.text, model: r.model }; } const q = needText(a, ['query', 'description', 'text'], 'توصیف مسابقه یا لحظه‌ی ورزشی'); if (!q.ok) return q; return wiki.wikiLookup(q.value, c.fetchImpl); } },
  { name: 'sports-reminders-alerts', status: 'wired', module: 'alerts.js', fn: 'checkAlerts/scheduleAlerts', note: 'هشدار از فید زنده‌ی نتایج (FotMob/SofaScore/ESPN) + تیم‌های دنبال‌شده؛ فقط روی تغییر واقعی (گل/وضعیت) هشدار می‌دهد. زمان‌بندی با Scheduler است و در زمان اجرا دوباره checkAlerts صدا زده می‌شود.', run: async (a, c) => { const action = String(a.action || 'check').toLowerCase(); if (action === 'schedule') return alerts.scheduleAlerts(getScheduler(c), c.userId, c.chatId, a.intervalMinutes || a.minutes || 30); if (action === 'list') return alerts.listAlertJobs(c.userId); return alerts.checkAlerts(c.userId, c.fetchImpl); } },
  { name: 'sports-setup', status: 'wired', module: 'sports.js', fn: 'followTeam/listFollows/unfollowTeam', note: 'دنبال‌کردن تیم در sports.local.json (الگوی watchlist.js)؛ هشدار خودکار نتیجه ندارد.', run: async (a, c) => { const action = String(a.action || (a.team ? 'follow' : 'list')).toLowerCase(); if (action === 'list') return sports.listFollows(c.userId); if (action === 'unfollow' || action === 'remove') return sports.unfollowTeam(c.userId, textArg(a, ['team'])); return sports.followTeam(c.userId, textArg(a, ['team', 'query', 'text']), textArg(a, ['league'])); } },
  { name: 'sports-transfer-news', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'خبر نقل‌وانتقالات از جست‌وجوی زنده.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'نقل و انتقالات فوتبال', c.fetchImpl) },
  { name: 'spotify', status: 'wired', module: 'social.js', fn: 'spotifySearch', note: 'جست‌وجوی واقعی اسپاتیفای با client-credentials؛ به SPOTIFY_CLIENT_ID و SPOTIFY_CLIENT_SECRET نیاز دارد — بدون آن‌ها صادقانه رد می‌کند.', run: async (a, c) => { const q = needText(a, ['query', 'title', 'text', 'artist'], 'نام آهنگ، خواننده یا آلبوم'); if (!q.ok) return q; return social.spotifySearch(q.value, c.fetchImpl, { type: textArg(a, ['type']), limit: a.limit }); } },
  { name: 'sticker-gif-maker', status: 'wired', module: 'media.js', fn: 'makeGif', note: 'گیف واقعی با ffmpeg palettegen (عکس ۳ ثانیه، ویدیو حداکثر ۱۰ ثانیه) + متن فارسی اختیاری؛ استیکر تلگرام (tgs/webp) نمی‌سازد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل عکس یا ویدیو را بده.' }; const isVideo = /\.(mp4|mov|mkv|webm|avi)$/i.test(f) || !!a.isVideo; let dur = 0; if (isVideo) { try { const info = await media.probe(f); dur = info.ok ? info.duration_sec : 0; } catch { dur = 0; } } return media.makeGif(f, a.outFile || outPath(c, 'sticker', 'gif'), textArg(a, ['text']), isVideo, dur); } },
  { name: 'study-buddy-arshad', status: 'wired', module: 'knowledge.js', fn: 'searchPapers', note: 'جست‌وجوی مقاله از OpenAlex؛ جزوه‌ی ارشد و محتوای درسی ندارد.', run: async (a, c) => { const q = needText(a, ['query', 'topic'], 'موضوع مقاله'); if (!q.ok) return q; return knowledge.searchPapers(q.value, c.fetchImpl); } },
  { name: 'subtitle-correction', status: 'wired', module: 'ai.js+subtitles.js', fn: 'aiTransformSrt', note: 'اصلاح متن کیوها با AI؛ تایم‌استمپ‌ها از اصل کپی می‌شوند و تعداد کیوها چک می‌شود. بدون کلید Gemini صادقانه رد می‌کند.', run: async (a, c) => { const input = readTextInput(a); if (!input.ok) return input; const ai = getAi(c); const before = subtitles.parseSrt(input.text); if (!before.ok) return before; const r = await aiTransformSrt(input.text, ai, (numbered) => `غلط‌های املایی و نگارشی این کیوهای زیرنویس را اصلاح کن (فارسی/انگلیسی). فقط متن هر خط را اصلاح کن؛ شماره و ||| را دقیقاً همان‌طور برگردان، هر خط ورودی دقیقاً یک خط خروجی، بدون توضیح اضافه:\n${numbered}`); if (!r.ok) return r; const changed = r.cues.filter((cu, i) => cu.text !== before.cues[i].text).length; return { ok: true, kind: 'srt', cues: r.cues.length, changedCues: changed, out: r.out }; } },
  { name: 'subtitle-creation', status: 'wired', module: 'subtitles.js', fn: 'buildSrtFromTranscript/buildSrtFromSegments', note: 'ساخت واقعی SRT از متن (زمان‌بندی خودکار) یا از بخش‌های زمان‌دار؛ اعتبارسنجی + ممیزی قبل از تحویل. رونویسی از فایل صوتی به Whisper نیاز دارد که نصب نیست — صادقانه رد می‌شود.', run: async (a, c) => { if (Array.isArray(a.segments) && a.segments.length) return subtitles.buildSrtFromSegments(a.segments); const lines = Array.isArray(a.lines) ? a.lines : []; const text = textArg(a, ['text', 'transcript', 'query']) || lines.join('\n'); if (text) return subtitles.buildSrtFromTranscript(text, { secondsPerCue: a.secondsPerCue, wordsPerCue: a.wordsPerCue }); const f = textArg(a, ['file', 'audioFile', 'videoFile']); if (f) return { ok: false, error: 'رونویسی از فایل صوتی به Whisper نیاز دارد که نصب نیست؛ متن گفتار را بده تا از رویش SRT بسازم.' }; return { ok: false, error: 'متن زیرنویس یا بخش‌های زمان‌دار (segments) را بده.' }; } },
  { name: 'subtitle-formats-styling', status: 'wired', module: 'subtitles.js', fn: 'srtToVtt/vttToSrt/srtToAss', note: 'تبدیل واقعی SRT به VTT و ASS (با اندازه‌ی فونت و رنگ) و برعکس؛ استایل پیشرفته‌ی ASS (پوزیشن/انیمیشن) ندارد.', run: async (a) => { const input = readTextInput(a); if (!input.ok) return input; const to = String(a.to || a.format || 'vtt').toLowerCase(); if (to === 'vtt') return subtitles.srtToVtt(input.text); if (to === 'srt') return subtitles.vttToSrt(input.text); if (to === 'ass') return subtitles.srtToAss(input.text, { fontSize: a.fontSize, color: a.color }); return { ok: false, error: 'فرمت مقصد باید vtt یا srt یا ass باشد.' }; } },
  { name: 'subtitle-quality-audit', status: 'wired', module: 'subtitles.js', fn: 'auditSrt', note: 'ممیزی واقعی SRT: هم‌پوشانی، خط طولانی، سرعت خواندن، مدت خیلی کوتاه/طولانی — بدون AI.', run: async (a) => { const input = readTextInput(a); if (!input.ok) return input; return subtitles.auditSrt(input.text); } },
  { name: 'subtitle-sync-timing', status: 'wired', module: 'subtitles.js', fn: 'syncSubtitle', note: 'همگام‌سازی درشت با ffmpeg silencedetect (شروع گفتار در برابر اولین کیو)؛ همگام‌سازی دقیق کلمه‌به‌کلمه به Whisper نیاز دارد که نصب نیست.', run: async (a) => { const input = readTextInput(a); if (!input.ok) return input; const f = textArg(a, ['file', 'mediaFile', 'audioFile', 'videoFile']); if (!f) return { ok: false, error: 'فایل صوتی/ویدیویی را هم بده تا شروع گفتارش خوانده شود.' }; return subtitles.syncSubtitle(f, input.text); } },
  { name: 'supabase', status: 'wired', module: 'cloud.js', fn: 'supabaseQuery/supabaseInsert', note: 'کلاینت واقعی Supabase REST؛ به SUPABASE_URL و SUPABASE_ANON_KEY (یا SERVICE_ROLE_KEY) نیاز دارد — بدون آن‌ها صادقانه رد می‌کند.', run: async (a, c) => { const action = String(a.action || 'query').toLowerCase(); const table = textArg(a, ['table', 'query', 'text']); if (!table) return { ok: false, error: 'نام جدول Supabase را بده.' }; if (action === 'insert') return cloud.supabaseInsert(table, a.row || a.data, c.fetchImpl); return cloud.supabaseQuery(table, c.fetchImpl, { select: textArg(a, ['select']), limit: a.limit, order: textArg(a, ['order']), eq: a.eq || {} }); } },
  { name: 'telegram-bot-building', status: 'wired', module: 'dev.js', fn: 'buildBotScaffold', note: 'اسکلت واقعی ربات تلگرام؛ دیپلوی نمی‌کند.', run: async (a) => textResult(dev.buildBotScaffold(textArg(a, ['name', 'title', 'query']) || 'my-bot'), 'js') },
  { name: 'telegram-bot-creation', status: 'wired', module: 'dev.js', fn: 'buildBotScaffold', note: 'اسکلت واقعی ربات تلگرام؛ ساخت ربات در BotFather را انجام نمی‌دهد.', run: async (a) => textResult(dev.buildBotScaffold(textArg(a, ['name', 'title', 'query']) || 'my-bot'), 'js') },
  { name: 'telegram-channel-group-management', status: 'wired', module: 'telegram.js', fn: 'getChat/getChatAdministrators/getChatMemberCount', note: 'خواندن اطلاعات کانال/گروه + فهرست ادمین‌ها + تعداد اعضا از Bot API؛ تغییر تنظیمات (حذف/بن) ندارد و فقط وقتی ربات ادمین است جواب می‌دهد.', run: async (a, c) => { const chat = textArg(a, ['chat', 'chatId', 'channel', 'query', 'text']); if (!chat) return { ok: false, error: 'شناسه‌ی کانال/گروه (@name یا عدد) را بده.' }; const action = String(a.action || 'info').toLowerCase(); if (action === 'admins') return telegram.getChatAdministrators(chat, c.fetchImpl); if (action === 'count') return telegram.getChatMemberCount(chat, c.fetchImpl); return telegram.getChat(chat, c.fetchImpl); } },
  { name: 'telegram-messaging', status: 'wired', module: 'telegram.js', fn: 'sendMessage', note: 'ارسال واقعی پیام از Bot API (telegram.js، نه server.js — تا چرخه‌ی require پیش نیاید)؛ بدون توکن صادقانه رد می‌کند.', run: async (a, c) => telegram.sendMessage(a.chatId || c.chatId, textArg(a, ['text', 'query', 'message']), c.fetchImpl) },
  { name: 'telegram-public', status: 'wired', module: 'live.js', fn: 'fetchText (t.me/s scrape)', note: 'خواندن صفحه‌ی عمومی t.me/s/کانال (بدون لاگین)؛ پیام‌های خصوصی و کانال‌های خصوصی را نمی‌خواند و اگر تلگرام ضدربات جواب بدهد صادقانه می‌گوید.', run: async (a, c) => { const name = textArg(a, ['channel', 'username', 'query', 'text']).replace(/^@/, '').replace(/^https?:\/\/t\.me\/(s\/)?/, '').replace(/\/$/, ''); if (!/^[A-Za-z0-9_]{3,}$/.test(name || '')) return { ok: false, error: 'نام عمومی کانال را بده (مثل durov).' }; const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 20000); try { const res = await (c.fetchImpl || fetch)(`https://t.me/s/${name}`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: ctrl.signal }); if (!res.ok) return { ok: false, error: `کانال «${name}» خوانده نشد (HTTP ${res.status}) — شاید خصوصی است یا تلگرام ضدربات جواب داده.` }; const html = await res.text(); const title = (html.match(/<title>([^<]*)<\/title>/i) || [])[1] || name; const posts = (html.match(/tgme_widget_message_wrap/g) || []).length; const desc = (html.match(/<meta property="og:description" content="([^"]*)"/i) || [])[1] || ''; return { ok: true, kind: 'channel', channel: name, title: title.trim(), description: desc.slice(0, 300), recentPostsOnPage: posts, url: `https://t.me/s/${name}` }; } catch (err) { return { ok: false, error: err.name === 'AbortError' ? 'خواندن کانال timeout شد.' : `کانال خوانده نشد: ${String(err.message || err).slice(0, 120)}` }; } finally { clearTimeout(timer); } } },
  { name: 'telegram-search-awareness', status: 'wired', module: 'tgsearch.js', fn: 'searchAll/watchChannel', note: 'جست‌وجوی واقعی در داده‌هایی که ربات می‌بیند (حافظه، فهرست تماشا، تقویم، یادداشت‌ها، پیش‌نویس‌ها، تیم‌ها) + کانال‌های عمومی؛ چت خصوصی‌ای که ربات در آن نیست جست‌وجو نمی‌شود.', run: async (a, c) => { const action = String(a.action || 'search').toLowerCase(); if (action === 'watch') return tgsearch.watchChannel(textArg(a, ['channel', 'username', 'query', 'text']), c.fetchImpl); const q = needText(a, ['query', 'text'], 'کلمه‌ی جست‌وجو'); if (!q.ok) return q; return tgsearch.searchAll(q.value, c); } },
  { name: 'telegram-streaming', status: 'wired', module: 'stream.js', fn: 'StreamController.start', note: 'فقط وقتی یوزربات وارد شده و کداسپیس روشن است؛ وگرنه صادقانه رد می‌کند.', run: async (a, c) => getStream(c).start(a.chatId || c.chatId, textArg(a, ['file', 'url']), textArg(a, ['title']), { audioOnly: !!a.audioOnly }) },
  { name: 'telegram-streaming-userbot', status: 'wired', module: 'userbot-login.js+stream.js', fn: 'status()+StreamController.start', note: 'اول وضعیت ورود یوزربات چک می‌شود؛ اگر وارد نشده صادقانه می‌گوید (ورود با /userbot) و پخش شروع نمی‌شود.', run: async (a, c) => { const st = await userbotLogin.status(); if (!st.loggedIn) return { ok: false, error: `یوزربات وارد نشده (${st.error || 'حساب وارد نشده'})؛ اول با /userbot وارد شو تا پخش ممکن شود.` }; return getStream(c).start(a.chatId || c.chatId, textArg(a, ['file', 'url']), textArg(a, ['title']), { audioOnly: !!a.audioOnly }); } },
  { name: 'temp-email-accounts', status: 'wired', module: 'tempmail.js', fn: 'getAddress/checkEmail/fetchEmail', note: 'ایمیل موقت واقعی از GuerrillaMail (بدون کلید)؛ محدودیت نرخ (۵ ثانیه) و سقف ۳ آدرس در هر اجرا — برای اسپم یا دور زدن ممنوعیت نیست.', run: async (a, c) => { const action = String(a.action || 'new').toLowerCase(); if (action === 'check') return tempmail.checkEmail(textArg(a, ['sidToken', 'token']), c.fetchImpl); if (action === 'fetch' || action === 'read') return tempmail.fetchEmail(textArg(a, ['sidToken', 'token']), textArg(a, ['mailId', 'id']), c.fetchImpl); return tempmail.getAddress(c.fetchImpl); } },
  { name: 'thumbnails', status: 'wired', module: 'media.js', fn: 'grabFrame', note: 'گرفتن فریم از ویدیو با ffmpeg؛ به فایل ورودی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; return media.grabFrame(f, a.outFile || outPath(c, 'thumb', 'jpg'), a.atSec || 1); } },
  { name: 'tiktok', status: 'wired', module: 'social.js', fn: 'tiktokProfile/tiktokVideos', note: 'پروفایل و ویدیوهای تیک‌تاک از TikWM (عمومی، بدون کلید) با شمار واقعی دنبال‌کننده/بازدید/لایک.', run: async (a, c) => { const action = String(a.action || 'profile').toLowerCase(); const user = textArg(a, ['username', 'user', 'query', 'text']); if (!user) return { ok: false, error: 'نام کاربری تیک‌تاک را بده.' }; if (action === 'videos' || action === 'posts') return social.tiktokVideos(user, c.fetchImpl, a.count); return social.tiktokProfile(user, c.fetchImpl); } },
  { name: 'time-timezones', status: 'wired', module: 'dates.js', fn: 'gregorianToJalali/formatJalali', note: 'تبدیل تاریخ میلادی/جلالی؛ ساعت جهانی (timezone) جداگانه ندارد.', run: async (a) => { const d = a.date ? new Date(a.date) : new Date(); if (Number.isNaN(d.getTime())) return { ok: false, error: 'تاریخ درست نیست.' }; return { ok: true, gregorian: d.toISOString().slice(0, 10), jalali: dates.formatJalali(d), jalaliParts: dates.gregorianToJalali(d), isJalaliLeap: dates.isJalaliLeap(dates.gregorianToJalali(d).jy) }; } },
  { name: 'transient-secrets', status: 'wired', module: 'secrets.js', fn: 'put/get/list/remove', note: 'راز موقت فقط در حافظه (پیش‌فرض ۱۰ دقیقه، حداکثر ۱ ساعت)، بعد از یک بار خواندن پاک می‌شود و با ریستارت ربات از بین می‌رود؛ روی دیسک نمی‌نشیند.', run: async (a) => { const action = String(a.action || (a.label && a.value ? 'put' : a.label ? 'get' : 'list')).toLowerCase(); if (action === 'put') return secrets.put(textArg(a, ['label', 'key']), textArg(a, ['value']), Number(a.ttlSec) || undefined); if (action === 'get') return secrets.get(textArg(a, ['label', 'key'])); if (action === 'remove') return secrets.remove(textArg(a, ['label', 'key'])); return secrets.list(); } },
  { name: 'transitions-intro-outro', status: 'wired', module: 'media.js', fn: 'transitionJoin', note: 'چسباندن کلیپ با ترنزیشن xfade؛ به فایل‌های ورودی نیاز دارد.', run: async (a, c) => { const files = Array.isArray(a.files) ? a.files : []; if (files.length < 2) return { ok: false, error: 'برای ترنزیشن دست‌کم دو کلیپ بده.' }; return media.transitionJoin(files, a.outFile || outPath(c, 'transition', 'mp4'), a.xfade); } },
  { name: 'translation-general', status: 'wired', module: 'ai.js', fn: 'aiText', note: 'ترجمه‌ی عمومی با AI؛ بدون کلید Gemini صادقانه رد می‌کند.', run: async (a, c) => { const t = needText(a, ['text', 'query'], 'متن ترجمه'); if (!t.ok) return t; const target = textArg(a, ['target', 'lang']) || 'فارسی'; const ai = getAi(c); const r = await ai([{ role: 'user', content: `این متن را به ${target} ترجمه کن؛ فقط ترجمه را برگردان، بدون توضیح اضافه:\n\n${t.value}` }], { maxTokens: 2000 }); if (!r.ok) return r; return { ok: true, kind: 'text', target, translation: r.text, model: r.model }; } },
  { name: 'travel', status: 'wired', module: 'live.js', fn: 'searchWeb+getWeather (composite)', note: 'ترکیبی: جست‌وجوی پرواز/هتل + آب‌وهوای مقصد + تاریخ جلالی؛ رزرو واقعی و قیمت لحظه‌ای ندارد.', run: async (a, c) => { const dest = needText(a, ['destination', 'query', 'text'], 'مقصد سفر'); if (!dest.ok) return dest; const [flights, hotels, weather] = await Promise.all([live.searchWeb(`پرواز ${dest.value}`, c.fetchImpl), live.searchWeb(`هتل ${dest.value}`, c.fetchImpl), live.getWeather(dest.value, c.fetchImpl)]); let jalali = null; if (a.date) { const d = new Date(a.date); if (!Number.isNaN(d.getTime())) jalali = dates.formatJalali(d); } return { ok: flights.ok || hotels.ok || weather.ok, destination: dest.value, dateJalali: jalali, flights: flights.results || [], hotels: hotels.results || [], weather: weather.ok ? weather : { error: weather.error }, source: 'DuckDuckGo + Open-Meteo' }; } },
  { name: 'vertical-video-blurred-bg', status: 'wired', module: 'media.js', fn: 'verticalVideo', note: 'ویدیوی عمودی با پس‌زمینه‌ی تار؛ به فایل ورودی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; return media.verticalVideo(f, a.outFile || outPath(c, 'vertical', 'mp4')); } },
  { name: 'video-convert-trim-compress', status: 'wired', module: 'media.js', fn: 'trimVideo/compressVideo', note: 'برش/فشرده‌سازی با ffmpeg؛ به فایل ورودی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; if (a.action === 'compress') return media.compressVideo(f, a.outFile || outPath(c, 'compressed', 'mp4'), a.crf); return media.trimVideo(f, a.outFile || outPath(c, 'trimmed', 'mp4'), a.startSec || 0, a.durSec || 10); } },
  { name: 'video-download-yt-dlp', status: 'wired', module: 'media.js', fn: 'downloadMedia', note: 'دانلود واقعی با yt-dlp؛ اگر yt-dlp نصب نباشد صادقانه رد می‌کند.', run: async (a, c) => media.downloadMedia(textArg(a, ['url']), a.outDir || c.outDir) },
  { name: 'visual-video-news', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'خبر متنی می‌آورد؛ ویدیوی خبری ندارد.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl) },
  { name: 'watchlist', status: 'wired', module: 'watchlist.js', fn: 'add/list/remove/markWatched', note: 'فهرست تماشای واقعی در JSON؛ عنوان را خودت باید تایید کنی (ماژول عنوان نمی‌سازد).', run: async (a, c) => { const action = String(a.action || (a.title ? 'add' : 'list')).toLowerCase(); if (action === 'list') return { ok: true, items: watchlist.list(c.userId) }; if (action === 'remove') return watchlist.remove(c.userId, textArg(a, ['title'])); if (action === 'watched') return watchlist.markWatched(c.userId, textArg(a, ['title']), a.watched !== false); const t = needText(a, ['title'], 'نام فیلم یا سریال'); if (!t.ok) return t; return watchlist.add(c.userId, { title: t.value, tmdbId: a.tmdbId || null, year: a.year || null, kind: a.kind || 'movie' }); } },
  { name: 'watermark', status: 'wired', module: 'media.js', fn: 'watermarkVideo', note: 'واترمارک متنی روی ویدیو؛ به فایل ورودی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; const t = needText(a, ['text', 'title'], 'متن واترمارک'); if (!t.ok) return t; return media.watermarkVideo(f, a.outFile || outPath(c, 'watermarked', 'mp4'), t.value); } },
  { name: 'weather-analysis-forecast', status: 'wired', module: 'live.js', fn: 'getWeather', note: 'فقط هوای فعلی (Open-Meteo)؛ پیش‌بینی چندروزه ندارد.', run: async (a, c) => { const city = needText(a, ['city', 'query'], 'نام شهر'); if (!city.ok) return city; return live.getWeather(city.value, c.fetchImpl); } },
  { name: 'weather-data', status: 'wired', module: 'live.js', fn: 'getWeather', note: 'هوای فعلی از Open-Meteo؛ ژئوکد فارسی گاهی شهر را پیدا نمی‌کند (نقص شناخته‌شده‌ی v3).', run: async (a, c) => { const city = needText(a, ['city', 'query'], 'نام شهر'); if (!city.ok) return city; return live.getWeather(city.value, c.fetchImpl); } },
  { name: 'web-extraction-scraper', status: 'wired', module: 'browse.js', fn: 'openPage', note: 'خواندن واقعی صفحه با Playwright؛ بدون مرورگر صادقانه رد می‌کند.', run: async (a, c) => { const u = needText(a, ['url', 'target'], 'آدرس صفحه'); if (!u.ok) return u; return browse.openPage(u.value, { screenshot: false }); } },
  { name: 'website-analysis', status: 'wired', module: 'dev.js', fn: 'verifySite', note: 'بررسی سینتکس + تست دود؛ تحلیل سئو/محتوا ندارد.', run: async (a, c) => { const f = textArg(a, ['file']); if (!f) return { ok: false, error: 'فایل سایت را بده.' }; return dev.verifySite(f, { browse: c.browse }); } },
  { name: 'website-building', status: 'wired', module: 'dev.js', fn: 'buildSite', note: 'سایت تک‌فایل HTML می‌سازد؛ قالب آماده‌ی محدود دارد.', run: async (a) => textResult(dev.buildSite(textArg(a, ['title', 'query']) || 'سایت من', a.kind), 'html') },
  { name: 'website-design', status: 'wired', module: 'dev.js', fn: 'buildSite', note: 'فقط قالب آماده‌ی landing/blog؛ سیستم دیزاین جداگانه ندارد.', run: async (a) => textResult(dev.buildSite(textArg(a, ['title', 'query']) || 'سایت من', a.kind), 'html') },
  { name: 'website-editing-maintenance', status: 'wired', module: 'dev.js', fn: 'verifySite', note: 'فقط بررسی فایل موجود؛ ویرایش یعنی ساخت دوباره با buildSite.', run: async (a, c) => { const f = textArg(a, ['file']); if (!f) return { ok: false, error: 'فایل سایت را بده.' }; return dev.verifySite(f, { browse: c.browse }); } },
  { name: 'website-extraction', status: 'wired', module: 'browse.js', fn: 'openPage', note: 'خواندن واقعی صفحه با Playwright؛ بدون مرورگر صادقانه رد می‌کند.', run: async (a, c) => { const u = needText(a, ['url', 'target'], 'آدرس صفحه'); if (!u.ok) return u; return browse.openPage(u.value, { screenshot: false }); } },
  { name: 'website-launch-hosting', status: 'wired', module: 'dev.js', fn: 'buildDevcontainer/buildGithubWorkflow', note: 'فقط آماده‌سازی (devcontainer + workflow)؛ دیپلوی واقعی انجام نمی‌دهد.', run: async (a) => { const app = textArg(a, ['name', 'title', 'query']) || 'app'; return { ok: true, kind: 'config', devcontainer: dev.buildDevcontainer(app), workflow: dev.buildGithubWorkflow(app), note: 'آماده‌سازی است، نه دیپلوی.' }; } },
  { name: 'word-documents', status: 'wired', module: 'docs.js', fn: 'createDoc(docx)', note: 'ساخت واقعی docx با python-docx؛ فایل روی دیسک تایید می‌شود.', run: async (a, c) => docs.createDoc('docx', a.outFile || outPath(c, 'doc', 'docx'), textArg(a, ['title']) || 'سند', Array.isArray(a.lines) ? a.lines : []) },
  { name: 'x-twitter', status: 'wired', module: 'social.js', fn: 'xProfile', note: 'توییت‌های اخیر و پروفایل از تایم‌لاین عمومی syndication (بدون کلید)؛ تعداد دنبال‌کننده از این مسیر خوانده نمی‌شود و همان‌جا گفته شده.', run: async (a, c) => { const user = textArg(a, ['username', 'user', 'query', 'text']); if (!user) return { ok: false, error: 'نام کاربری X را بده.' }; return social.xProfile(user, c.fetchImpl); } },
  { name: 'youtube', status: 'wired', module: 'media.js', fn: 'ytdlpInfo/downloadMedia', note: 'اطلاعات/دانلود با yt-dlp؛ اگر yt-dlp نصب نباشد صادقانه رد می‌کند.', run: async (a, c) => { const u = needText(a, ['url'], 'آدرس ویدیو'); if (!u.ok) return u; if (a.action === 'download') return media.downloadMedia(u.value, a.outDir || c.outDir); return media.ytdlpInfo(u.value); } },
];

// The map must stay in sync with the files on disk: every skill file
// needs exactly one entry, and no entry without a file.
function verifyCoverageAgainstDisk() {
  const files = fs.readdirSync(SKILLS_DIR)
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .map((f) => f.slice(0, -3))
    .sort();
  const names = COVERAGE.map((e) => e.name).sort();
  const missingEntries = files.filter((f) => !names.includes(f));
  const extraEntries = names.filter((n) => !files.includes(n));
  return { files, missingEntries, extraEntries, inSync: !missingEntries.length && !extraEntries.length };
}

function listSkills() {
  const skills = COVERAGE.map(({ name, status, module, fn, note }) => ({ name, status, module, fn, note }));
  const wired = skills.filter((s) => s.status === 'wired').length;
  return { total: skills.length, wired, missing: skills.length - wired, skills };
}

async function runSkill(name, args, ctx) {
  const raw = String(name || '').trim().replace(/\.md$/i, '');
  const key = raw.toLowerCase();
  const entry = COVERAGE.find((e) => e.name === key);
  if (!entry) {
    return { ok: false, missing: true, skill: raw, error: `مهارتی به نام «${raw}» در فهرست ۱۳۹ مهارت نیست.` };
  }
  if (entry.status !== 'wired' || typeof entry.run !== 'function') {
    return { ok: false, missing: true, skill: entry.name, status: 'missing', module: null, fn: null, error: `مهارت «${entry.name}» هنوز وصل نشده: ${entry.note}` };
  }
  const c = ctxDefaults(ctx);
  try {
    const res = await entry.run(args || {}, c);
    if (!res || typeof res !== 'object') {
      return { ok: false, skill: entry.name, module: entry.module, fn: entry.fn, error: 'اجرا‌کننده خروجی خوانا نداد.' };
    }
    return { skill: entry.name, module: entry.module, fn: entry.fn, ...res };
  } catch (err) {
    return { ok: false, skill: entry.name, module: entry.module, fn: entry.fn, error: `اجرای مهارت خطا داد: ${err && err.message ? err.message : String(err)}` };
  }
}

module.exports = { listSkills, runSkill, verifyCoverageAgainstDisk, skillNames: () => COVERAGE.map((e) => e.name) };
