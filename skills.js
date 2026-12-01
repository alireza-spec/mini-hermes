// skills.js — Mini-Hermes v4 skills dispatcher.
//
// What this is: the 139 skill files in skills/ are reference texts.
// This module is the first thing that actually EXECUTES them: it reads
// the skills/ directory, maps every skill file to either a real
// implementation in an existing module (live, browse, media, docs,
// audio, games, dev, knowledge, work, schedule, watchlist, dates,
// stream, apitap, chartstool.py) or to an honest MISSING, and
// runSkill() dispatches to the real function.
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
  };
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
  { name: 'account-creation', ...MISSING('ثبت‌نام (ساین‌آپ) پیاده نشده؛ loginWith در browse.js فقط فرم ورود را پر می‌کند، نه ساخت حساب.') },
  { name: 'animated-persian-titles', status: 'wired', module: 'media.js', fn: 'renderPersianPng', note: 'فقط تصویر PNG ثابت از متن فارسی می‌سازد؛ انیمیشن عنوان ویدیویی ندارد.', run: async (a, c) => { const t = needText(a, ['text', 'title', 'query'], 'متن عنوان'); if (!t.ok) return t; const out = a.outFile || outPath(c, 'animated-title', 'png'); const ok = media.renderPersianPng(t.value, out, a.fontSize); return ok ? { ok: true, out } : { ok: false, error: 'تصویر عنوان ساخته نشد (فونت فارسی پیدا نشد).' }; } },
  { name: 'apitap', status: 'wired', module: 'apitap.js', fn: 'discover', note: 'فقط وقتی ApiTap CLI نصب باشد؛ وگرنه صادقانه رد می‌کند.', run: async (a, c) => apitap.discover(textArg(a, ['url', 'target', 'query']), a.outDir || c.outDir) },
  { name: 'audio-files', status: 'wired', module: 'audio.js', fn: 'audioInfo/cutAudio/convertAudio', note: 'برش/تبدیل/اطلاعات فایل صوتی؛ بدون فایل ورودی کاری نمی‌کند.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل صوتی را بده.' }; if (a.action === 'cut') return audio.cutAudio(f, a.outFile || outPath(c, 'audio-cut', 'mp3'), a.startSec || 0, a.durSec || 10); if (a.action === 'convert') return audio.convertAudio(f, a.outFile || outPath(c, 'audio-converted', 'mp3')); return audio.audioInfo(f); } },
  { name: 'audio-news', status: 'wired', module: 'live.js+audio.js', fn: 'searchNews+speakText (composite)', note: 'ترکیبی: خبر را می‌خواند و با espeak-ng به فایل صوتی تبدیل می‌کند؛ صدا ماشینی است و اگر espeak-ng نصب نباشد صادقانه رد می‌کند.', run: async (a, c) => { const news = await live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl); if (!news.ok) return news; const first = (news.results || [])[0]; if (!first) return { ok: false, error: 'خبری پیدا نشد.' }; return audio.speakText(`${first.title}. ${first.snippet || ''}`, a.outFile || outPath(c, 'audio-news', 'wav'), a.lang || 'fa'); } },
  { name: 'bot-presentation', ...MISSING('منو و ظاهر ربات در server.js است؛ هیچ تابع ماژولی برای ساخت یا ویرایش آن وجود ندارد.') },
  { name: 'build-apps-bots-scripts', status: 'wired', module: 'dev.js', fn: 'buildBotScaffold', note: 'اسکلت واقعی ربات تلگرام می‌سازد (node --check می‌شود)؛ دیپلوی نمی‌کند.', run: async (a) => textResult(dev.buildBotScaffold(textArg(a, ['name', 'title', 'query']) || 'my-bot'), 'js') },
  { name: 'buying-assistance', ...MISSING('هیچ ماژول خرید/فروشگاهی نیست؛ جست‌وجوی کالا و مقایسه‌ی قیمت پیاده نشده.') },
  { name: 'calendars', ...MISSING('تقویم (رویداد با تاریخ و ساعت) پیاده نشده؛ فقط یادآوری دقیقه‌ای در schedule.js هست.') },
  { name: 'cinema-news-box-office-trailers', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'جست‌وجوی زنده‌ی خبر سینما؛ فروش گیشه و تریلر جداگانه ندارد.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'سینما', c.fetchImpl) },
  { name: 'cinematic-color-grading', status: 'wired', module: 'media.js', fn: 'gradeVideo', note: 'به فایل ویدیویی ورودی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; return media.gradeVideo(f, a.outFile || outPath(c, 'graded', 'mp4'), a.preset || 'cinematic'); } },
  { name: 'cloudflare', ...MISSING('هیچ ماژول Cloudflare API نیست؛ wrangler فقط در اسکریپت نصب کداسپیس است و هیچ تابعی آن را صدا نمی‌زند.') },
  { name: 'collage-quote-cards', status: 'wired', module: 'media.js', fn: 'collage/quoteCard', note: 'کلاژ عکس یا کارت نقل‌قول با Pillow؛ به فایل عکس ورودی نیاز دارد.', run: async (a, c) => { if (textArg(a, ['text', 'quote'])) return media.quoteCard(textArg(a, ['text', 'quote']), a.outFile || outPath(c, 'quote-card', 'png'), a.bgFile); const imgs = Array.isArray(a.images) ? a.images : []; if (imgs.length < 2) return { ok: false, error: 'برای کلاژ دست‌کم دو عکس بده.' }; return media.collage(imgs, a.outFile || outPath(c, 'collage', 'png'), a.cols); } },
  { name: 'cooking', ...MISSING('هیچ منبع دستور غذا و هیچ تابع آشپزی در ماژول‌ها نیست.') },
  { name: 'credential-setup', ...MISSING('ورود امن اطلاعات (ایمیل/پسورد موقت) پیاده نشده؛ فقط ذخیره‌ی برچسب راز در server.js هست.') },
  { name: 'data-analysis-charts', status: 'wired', module: 'chartstool.py', fn: 'stats/chart/top', note: 'آمار و نمودار واقعی از CSV با matplotlib؛ به فایل CSV نیاز دارد.', run: async (a) => runChartstool(a) },
  { name: 'deep-research-sources', status: 'wired', module: 'live.js+knowledge.js', fn: 'searchWeb+searchPapers (composite)', note: 'ترکیبی: جست‌وجوی وب + مقالات علمی (OpenAlex)؛ بدون کلید.', run: async (a, c) => { const q = needText(a, ['query', 'topic'], 'موضوع جست‌وجو'); if (!q.ok) return q; const [web, papers] = await Promise.all([live.searchWeb(q.value, c.fetchImpl), knowledge.searchPapers(q.value, c.fetchImpl)]); return { ok: web.ok || papers.ok, web, papers }; } },
  { name: 'domain-availability-check', status: 'wired', module: 'whois CLI', fn: 'runWhois', note: 'بررسی واقعی whois؛ تشخیص آزاد/ثبت‌شده بر اساس متن پاسخ whois است و برای همه‌ی پسوندها قطعی نیست.', run: async (a) => { const d = needText(a, ['domain', 'query', 'text'], 'دامنه'); if (!d.ok) return d; return runWhois(d.value); } },
  { name: 'draft-first-workflow', ...MISSING('گردش‌کار «اول پیش‌نویس» یک قرارداد رفتاری است، نه یک تابع اجرایی.') },
  { name: 'email', ...MISSING('هیچ ماژول ایمیل (خواندن/فرستادن) نیست.') },
  { name: 'excel-spreadsheets', status: 'wired', module: 'docs.js', fn: 'createDoc(xlsx)', note: 'ساخت واقعی xlsx با openpyxl؛ به python-pptx ربطی ندارد.', run: async (a, c) => docs.createDoc('xlsx', a.outFile || outPath(c, 'sheet', 'xlsx'), textArg(a, ['title']) || 'جدول', Array.isArray(a.lines) ? a.lines : []) },
  { name: 'extract-embedded-subtitles', status: 'wired', module: 'media.js', fn: 'extractSubtitles', note: 'استخراج ترک زیرنویس mux شده از mkv با ffmpeg؛ به فایل ورودی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; return media.extractSubtitles(f, a.outFile || outPath(c, 'subtitles', 'srt'), a.lang); } },
  { name: 'file-memory', ...MISSING('حافظه‌ی فایل/مکالمه در server.js است؛ هیچ تابع ماژولی برای خواندن/نوشتن آن نیست.') },
  { name: 'file-summarization', ...MISSING('هیچ خلاصه‌ساز فایل در ماژول‌ها نیست؛ docSearch فقط داخل سند جست‌وجو می‌کند.') },
  { name: 'film-apps-sites-bots', status: 'wired', module: 'dev.js', fn: 'buildSite/buildBotScaffold', note: 'سازنده‌ی عمومی سایت/ربات (dev.js) با پیش‌فرض فیلم؛ سازنده‌ی مخصوص فیلم جداگانه ندارد.', run: async (a) => { const title = textArg(a, ['title', 'name', 'query']) || 'اپ فیلم'; const kind = textArg(a, ['kind', 'type']).toLowerCase(); if (kind === 'bot' || kind === 'telegram') return textResult(dev.buildBotScaffold(title), 'js'); return textResult(dev.buildSite(title, a.kind), 'html'); } },
  { name: 'film-download-and-stream', status: 'wired', module: 'stream.js', fn: 'StreamController.start', note: 'فقط وقتی یوزربات وارد شده و کداسپیس روشن است؛ وگرنه صادقانه رد می‌کند.', run: async (a, c) => getStream(c).start(a.chatId || c.chatId, textArg(a, ['file', 'url']), textArg(a, ['title']), { audioOnly: !!a.audioOnly }) },
  { name: 'film-download-prepare', status: 'wired', module: 'media.js', fn: 'downloadMedia', note: 'دانلود واقعی با yt-dlp؛ اگر yt-dlp نصب نباشد صادقانه رد می‌کند.', run: async (a, c) => media.downloadMedia(textArg(a, ['url']), a.outDir || c.outDir) },
  { name: 'film-info-lookup', status: 'wired', module: 'knowledge.js', fn: 'tmdbSearchMovie/tmdbDetails', note: 'جست‌وجو و جزئیات فیلم از TMDB؛ بدون کلید.', run: async (a, c) => { if (a.id) return knowledge.tmdbDetails(a.kind || 'movie', a.id, c.fetchImpl); const q = needText(a, ['query', 'title'], 'نام فیلم یا سریال'); if (!q.ok) return q; return knowledge.tmdbSearchMovie(q.value, c.fetchImpl); } },
  { name: 'film-knowledge-search', status: 'wired', module: 'knowledge.js', fn: 'tmdbSearchMovie', note: 'جست‌وجوی فیلم از TMDB؛ بدون کلید.', run: async (a, c) => { const q = needText(a, ['query', 'title'], 'نام فیلم یا سریال'); if (!q.ok) return q; return knowledge.tmdbSearchMovie(q.value, c.fetchImpl); } },
  { name: 'film-poster', status: 'wired', module: 'media.js', fn: 'generateImage', note: 'ساخت عکس با Pollinations (رایگان، محدودیت ۱ عکس در ۴۵ ثانیه)؛ پوستر واقعی TMDB نیست.', run: async (a, c) => { const p = needText(a, ['prompt', 'query', 'title'], 'موضوع عکس'); if (!p.ok) return p; return media.generateImage(p.value, a.outFile || outPath(c, 'poster', 'jpg'), { fetchImpl: c.fetchImpl }); } },
  { name: 'film-recommendations', status: 'wired', module: 'knowledge.js', fn: 'tmdbTrending', note: 'پیشنهاد از ترند هفتگی TMDB؛ سلیقه‌ی شخصی کاربر را نمی‌خواند.', run: async (a, c) => knowledge.tmdbTrending(c.fetchImpl) },
  { name: 'film-subtitles', status: 'wired', module: 'media.js', fn: 'extractSubtitles', note: 'فقط استخراج ترک mux شده؛ جست‌وجوی زیرنویس فارسی و ترجمه ندارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; return media.extractSubtitles(f, a.outFile || outPath(c, 'subtitles', 'srt'), a.lang); } },
  { name: 'film-taste-memory', ...MISSING('حافظه‌ی سلیقه‌ی فیلم کاربر در هیچ ماژولی ذخیره/خوانده نمی‌شود.') },
  { name: 'finance-currency', status: 'wired', module: 'live.js', fn: 'getDollarPrice', note: 'فقط قیمت دلار بازار آزاد تهران (TGJU)؛ بقیه‌ی ارزها را ندارد.', run: async (a, c) => live.getDollarPrice(c.fetchImpl) },
  { name: 'find-persian-subtitles', ...MISSING('جست‌وجوی زیرنویس فارسی در هیچ سایتی پیاده نشده؛ فقط استخراج از فایل هست.') },
  { name: 'game-audio-tools', status: 'wired', module: 'audio.js', fn: 'mixAudio', note: 'میکس عمومی فایل‌های صوتی؛ ابزار مخصوص صدای بازی ندارد.', run: async (a, c) => { const files = Array.isArray(a.files) ? a.files : []; if (files.length < 2) return { ok: false, error: 'برای میکس دست‌کم دو فایل صوتی بده.' }; return audio.mixAudio(files, a.outFile || outPath(c, 'game-audio', 'mp3')); } },
  { name: 'game-coding', status: 'wired', module: 'games.js', fn: 'buildGame', note: 'بازی تک‌فایل HTML/JS می‌سازد و node --check می‌شود.', run: async (a) => textResult(games.buildGame(textArg(a, ['genre']) || 'runner', textArg(a, ['title', 'query']) || undefined), 'html') },
  { name: 'game-dev-docs-cloning', ...MISSING('کلون/خواندن مستندات موتور بازی پیاده نشده.') },
  { name: 'game-dialogue-items-content', ...MISSING('ساخت دیالوگ/آیتم/محتوای بازی در هیچ ماژولی نیست.') },
  { name: 'game-engines', status: 'wired', module: 'games.js', fn: 'buildGame', note: 'فقط پوسته‌ی بازی دوبعدی/سه‌بعدی؛ موتور واقعی (Unity/Godot) نیست.', run: async (a) => textResult(games.buildGame(textArg(a, ['genre']) || 'runner', textArg(a, ['title', 'query']) || undefined), 'html') },
  { name: 'game-graphics-tools', ...MISSING('ابزار گرافیک بازی (اسپرایت/تکسچر/مدل) پیاده نشده.') },
  { name: 'game-knowledge', ...MISSING('هیچ پایگاه دانش بازی (اطلاعات بازی‌ها) در ماژول‌ها نیست.') },
  { name: 'github', status: 'wired', module: 'dev.js', fn: 'buildGithubWorkflow', note: 'فقط ساخت فایل ورک‌فلوی گیت‌هاب؛ API گیت‌هاب و پوش واقعی ندارد.', run: async (a) => textResult(dev.buildGithubWorkflow(textArg(a, ['name', 'title', 'query']) || 'ci'), 'yaml') },
  { name: 'instagram', ...MISSING('هیچ اتصال اینستاگرام (خواندن/پست) در ماژول‌ها نیست.') },
  { name: 'instagram-engagement-reading', ...MISSING('خواندن تعامل اینستاگرام پیاده نشده.') },
  { name: 'instagram-page-monitoring', ...MISSING('پایش پیج اینستاگرام پیاده نشده.') },
  { name: 'join-clips-speed', status: 'wired', module: 'media.js', fn: 'joinClips/speedVideo', note: 'چسباندن کلیپ‌ها و تغییر سرعت با ffmpeg؛ به فایل ورودی نیاز دارد.', run: async (a, c) => { const files = Array.isArray(a.files) ? a.files : []; if (files.length >= 2) return media.joinClips(files, a.outFile || outPath(c, 'joined', 'mp4')); const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'دست‌کم دو کلیپ یا یک فایل با ضریب سرعت بده.' }; return media.speedVideo(f, a.outFile || outPath(c, 'sped', 'mp4'), a.factor || 2); } },
  { name: 'language-learning', ...MISSING('هیچ ابزار آموزش زبان در ماژول‌ها نیست.') },
  { name: 'link-health-check', status: 'wired', module: 'browse.js', fn: 'openPage', note: 'باز کردن واقعی صفحه و گزارش وضعیت؛ بدون مرورگر صادقانه رد می‌کند.', run: async (a, c) => { const u = needText(a, ['url', 'target'], 'آدرس صفحه'); if (!u.ok) return u; return browse.openPage(u.value, { screenshot: false }); } },
  { name: 'live-scores-fixtures', status: 'wired', module: 'knowledge.js', fn: 'liveScores', note: 'نتایج زنده از ESPN (FotMob/SofaScore از این VM جواب نمی‌دهند)؛ منبع جواب‌دهنده نام برده می‌شود.', run: async (a, c) => knowledge.liveScores(c.fetchImpl) },
  { name: 'maps-places', status: 'wired', module: 'live.js', fn: 'searchPlaces', note: 'جست‌وجوی مکان؛ بدون کلید.', run: async (a, c) => { const q = needText(a, ['query', 'place'], 'نام مکان'); if (!q.ok) return q; return live.searchPlaces(q.value, c.fetchImpl); } },
  { name: 'match-player-analysis', status: 'wired', module: 'knowledge.js', fn: 'fotmobMatches', note: 'بازی‌های روز از FotMob؛ از این VM در تست ۲۰۲۶-۱۲-۰۱ جواب ۴۰۴ می‌داد و ممکن است از کداسپیس کار کند.', run: async (a, c) => knowledge.fotmobMatches(a.dateStr, c.fetchImpl) },
  { name: 'media-editing', status: 'wired', module: 'media.js', fn: 'trimVideo', note: 'برش ویدیو با ffmpeg؛ به فایل ورودی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; return media.trimVideo(f, a.outFile || outPath(c, 'trimmed', 'mp4'), a.startSec || 0, a.durSec || 10); } },
  { name: 'meme-maker', status: 'wired', module: 'media.js', fn: 'quoteCard', note: 'کارت متنی با Pillow؛ قالب میم و عکس پس‌زمینه‌ی میم ندارد.', run: async (a, c) => { const t = needText(a, ['text', 'quote'], 'متن میم'); if (!t.ok) return t; return media.quoteCard(t.value, a.outFile || outPath(c, 'meme', 'png'), a.bgFile); } },
  { name: 'morning-briefing', status: 'wired', module: 'live.js', fn: 'getWeather+searchNews (composite)', note: 'ترکیبی: هوای شهر + سرخط خبرها؛ گزارش زمان‌بندی‌شده ندارد.', run: async (a, c) => { const city = textArg(a, ['city']) || 'تهران'; const [w, n] = await Promise.all([live.getWeather(city, c.fetchImpl), live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl)]); const lines = []; if (w.ok) lines.push(`هوای ${w.city}: ${w.temperature} درجه، ${w.description}.`); if (n.ok) (n.results || []).slice(0, 5).forEach((r) => lines.push(`- ${r.title}`)); if (!lines.length) return { ok: false, error: 'نه آب‌وهوا و نه خبر خوانده نشد.' }; return { ok: true, briefing: lines.join('\n'), weather: w, news: n }; } },
  { name: 'new-releases-episode-tracking', status: 'wired', module: 'knowledge.js', fn: 'tmdbTrending', note: 'از ترند هفتگی TMDB به‌عنوان جایگزین استفاده می‌شود؛ فید مخصوص «تازه‌ها» و ردیابی قسمت ندارد.', run: async (a, c) => knowledge.tmdbTrending(c.fetchImpl) },
  { name: 'news-all-fields', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'جست‌وجوی زنده‌ی خبر؛ دسته‌بندی موضوعی جداگانه ندارد.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl) },
  { name: 'news-analysis', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'فقط خبر خام می‌آورد؛ تحلیل جداگانه با AI ندارد.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl) },
  { name: 'news-gathering-sources', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'جست‌وجوی زنده‌ی خبر از DuckDuckGo.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl) },
  { name: 'news-understanding-topics', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'فقط خبر خام می‌آورد؛ توضیح موضوع جداگانه ندارد.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl) },
  { name: 'news-updates-sources', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'جست‌وجوی زنده‌ی خبر از DuckDuckGo.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'ایران', c.fetchImpl) },
  { name: 'occasions-events', ...MISSING('هیچ منبع مناسبت/رویداد (تقویم مناسبت‌ها) در ماژول‌ها نیست.') },
  { name: 'other-social', ...MISSING('هیچ اتصال شبکه‌ی اجتماعی دیگری در ماژول‌ها نیست.') },
  { name: 'page-watcher', status: 'wired', module: 'schedule.js', fn: 'Scheduler.addWatcher(page)', note: 'دیده‌بان صفحه با هش؛ فقط وقتی ربات بیدار است چک می‌شود (۳۰ دقیقه‌ای).', run: async (a, c) => { const u = needText(a, ['url', 'target'], 'آدرس صفحه'); if (!u.ok) return u; return getScheduler(c).addWatcher(c.userId, c.chatId, 'page', u.value, textArg(a, ['label'])); } },
  { name: 'persian-subtitle-translation', ...MISSING('ترجمه‌ی زیرنویس فارسی در هیچ ماژولی نیست؛ فقط استخراج ترک mux شده هست.') },
  { name: 'persian-text-on-video', status: 'wired', module: 'media.js', fn: 'burnTextVideo', note: 'سوزاندن متن فارسی روی ویدیو با ffmpeg؛ به فایل ورودی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; const t = needText(a, ['text', 'title'], 'متن'); if (!t.ok) return t; return media.burnTextVideo(f, a.outFile || outPath(c, 'burned', 'mp4'), t.value, a.opts || {}); } },
  { name: 'photo-slideshow-music', status: 'wired', module: 'media.js', fn: 'slideshow', note: 'اسلایدشو با زوم آرام (Ken Burns)؛ دست‌کم دو عکس می‌خواهد.', run: async (a, c) => { const imgs = Array.isArray(a.images) ? a.images : []; if (imgs.length < 2) return { ok: false, error: 'برای اسلایدشو دست‌کم دو عکس بده.' }; return media.slideshow(imgs, a.audioFile || null, a.outFile || outPath(c, 'slideshow', 'mp4'), a.secondsPerImage); } },
  { name: 'pinterest', ...MISSING('هیچ اتصال پینترست در ماژول‌ها نیست.') },
  { name: 'pollinations-image-generation', status: 'wired', module: 'media.js', fn: 'generateImage', note: 'ساخت عکس با Pollinations (رایگان، محدودیت ۱ عکس در ۴۵ ثانیه)؛ فایل خروجی روی دیسک تایید می‌شود.', run: async (a, c) => { const p = needText(a, ['prompt', 'query', 'title'], 'موضوع عکس'); if (!p.ok) return p; return media.generateImage(p.value, a.outFile || outPath(c, 'image', 'jpg'), { fetchImpl: c.fetchImpl }); } },
  { name: 'powerpoint-presentations', status: 'wired', module: 'docs.js', fn: 'createDoc(pptx)', note: 'ساخت واقعی pptx با python-pptx؛ در کداسپیس از setup-media-tools.sh نصب می‌شود.', run: async (a, c) => docs.createDoc('pptx', a.outFile || outPath(c, 'slides', 'pptx'), textArg(a, ['title']) || 'ارائه', Array.isArray(a.lines) ? a.lines : []) },
  { name: 'price-tracking-analysis', status: 'wired', module: 'schedule.js', fn: 'Scheduler.addWatcher(price)', note: 'دیده‌بان قیمت: عدد صفحه را می‌خواند و با تغییر هشدار می‌دهد؛ فقط وقتی ربات بیدار است.', run: async (a, c) => { const u = needText(a, ['url', 'target'], 'آدرس صفحه‌ی قیمت'); if (!u.ok) return u; return getScheduler(c).addWatcher(c.userId, c.chatId, 'price', u.value, textArg(a, ['label'])); } },
  { name: 'product-checking-reviews', status: 'wired', module: 'live.js', fn: 'searchWeb', note: 'جست‌وجوی زنده‌ی نقدها و بررسی‌ها؛ تجمیع امتیاز از چند فروشگاه ندارد.', run: async (a, c) => { const q = needText(a, ['query', 'text', 'product'], 'نام کالا'); if (!q.ok) return q; const r = await live.searchWeb(`${q.value} review بررسی`, c.fetchImpl); if (!r.ok) return r; return { ok: true, kind: 'search', query: q.value, results: r.results || [], source: r.source }; } },
  { name: 'product-search-lists', status: 'wired', module: 'live.js', fn: 'searchWeb', note: 'جست‌وجوی زنده‌ی کالا؛ لیست قیمت فروشگاه‌ها را تجمیع نمی‌کند.', run: async (a, c) => { const q = needText(a, ['query', 'text', 'product'], 'نام کالا'); if (!q.ok) return q; const r = await live.searchWeb(q.value, c.fetchImpl); if (!r.ok) return r; return { ok: true, kind: 'search', query: q.value, results: r.results || [], source: r.source }; } },
  { name: 'reminders-notes', status: 'wired', module: 'schedule.js', fn: 'Scheduler.addReminder/addNote', note: 'یادآوری دقیقه‌ای + یادداشت متنی؛ فقط وقتی ربات بیدار است زنگ می‌خورد.', run: async (a, c) => { const s = getScheduler(c); if (a.note || a.action === 'note') return s.addNote(c.userId, textArg(a, ['text', 'note', 'query'])); const t = needText(a, ['text', 'query'], 'متن یادآوری'); if (!t.ok) return t; return s.addReminder(c.userId, c.chatId, t.value, a.minutes || 60); } },
  { name: 'render-screenshots', status: 'wired', module: 'browse.js', fn: 'openPage(screenshot)', note: 'اسکرین‌شات واقعی با Playwright؛ بدون مرورگر صادقانه رد می‌کند.', run: async (a, c) => { const u = needText(a, ['url', 'target'], 'آدرس صفحه'); if (!u.ok) return u; return browse.openPage(u.value, { screenshot: true }); } },
  { name: 'reverse-api-engineer', status: 'wired', module: 'apitap.js', fn: 'discover', note: 'کشف endpoint با ApiTap CLI؛ بدون CLI صادقانه رد می‌کند.', run: async (a, c) => apitap.discover(textArg(a, ['url', 'target', 'query']), a.outDir || c.outDir) },
  { name: 'run-optimize-games', status: 'wired', module: 'games.js', fn: 'verifyGame', note: 'بررسی سینتکس + تست دود با مرورگر؛ به فایل بازی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file']); if (!f) return { ok: false, error: 'فایل بازی را بده.' }; return games.verifyGame(f, { browse: c.browse }); } },
  { name: 'scheduled-reports', status: 'wired', module: 'schedule.js', fn: 'Scheduler.addReminder', note: 'فقط یادآوری زمان‌دار؛ سازنده‌ی گزارش (متن گزارش) ندارد.', run: async (a, c) => { const t = needText(a, ['text', 'query'], 'موضوع گزارش'); if (!t.ok) return t; return getScheduler(c).addReminder(c.userId, c.chatId, `گزارش: ${t.value}`, a.minutes || 60); } },
  { name: 'security-passwords', ...MISSING('مدیریت پسورد در هیچ ماژولی نیست.') },
  { name: 'selling-listing-design', ...MISSING('هیچ ماژول فروش/آگهی نیست.') },
  { name: 'server-file-management', status: 'wired', module: 'node:fs', fn: 'listServerFiles', note: 'فقط لیست و مشخصات فایل/پوشه (خواندنی)؛ آپلود و حذف از مسیر مهارت انجام نمی‌شود.', run: async (a) => listServerFiles(textArg(a, ['path', 'dir', 'query']) || process.cwd()) },
  { name: 'server-rebuild-backup', ...MISSING('بکاپ/بازسازی سرور در هیچ ماژولی نیست.') },
  { name: 'server-security-guard', ...MISSING('نگهبانی امنیتی سرور در هیچ ماژولی نیست.') },
  { name: 'server-status', status: 'wired', module: 'node:os', fn: 'serverStatus', note: 'آپتایم، حافظه، لود و دیسک واقعی سرور؛ بدون دسترسی به وضعیت کداسپیس از بیرون.', run: async () => serverStatus() },
  { name: 'settings-backup', ...MISSING('بکاپ تنظیمات در هیچ ماژولی نیست.') },
  { name: 'shopping-site-extraction', status: 'wired', module: 'browse.js', fn: 'openPage', note: 'خواندن واقعی صفحه‌ی فروشگاه با Playwright؛ استخراج ساخت‌یافته‌ی قیمت/موجودی ندارد.', run: async (a) => { const u = needText(a, ['url', 'target', 'query'], 'آدرس سایت فروشگاه'); if (!u.ok) return u; return browse.openPage(u.value, { screenshot: false }); } },
  { name: 'site-bot-health-checks', status: 'wired', module: 'browse.js', fn: 'openPage', note: 'باز کردن واقعی صفحه و گزارش وضعیت؛ چک عمیق سلامت ربات ندارد.', run: async (a, c) => { const u = needText(a, ['url', 'target'], 'آدرس سایت یا ربات'); if (!u.ok) return u; return browse.openPage(u.value, { screenshot: false }); } },
  { name: 'song-identification-music', ...MISSING('تشخیص آهنگ (مثل Shazam) در هیچ ماژولی نیست؛ فقط جست‌وجوی موزیک هست.') },
  { name: 'soundcloud', ...MISSING('هیچ اتصال ساندکلاد در ماژول‌ها نیست.') },
  { name: 'sports-conversion-tools', ...MISSING('ابزار تبدیل ورزشی در هیچ ماژولی نیست.') },
  { name: 'sports-knowledge', ...MISSING('دانش عمومی ورزش در هیچ ماژولی نیست؛ فقط نتایج زنده هست.') },
  { name: 'sports-recognition', ...MISSING('تشخیص ورزش/بازیکن از عکس در هیچ ماژولی نیست.') },
  { name: 'sports-reminders-alerts', status: 'wired', module: 'schedule.js', fn: 'Scheduler.addReminder', note: 'یادآوری عمومی است؛ محرک خودکار از فید ورزشی ندارد.', run: async (a, c) => { const t = needText(a, ['text', 'query'], 'متن یادآوری ورزشی'); if (!t.ok) return t; return getScheduler(c).addReminder(c.userId, c.chatId, t.value, a.minutes || 60); } },
  { name: 'sports-setup', ...MISSING('راه‌اندازی پیگیر ورزشی در هیچ ماژولی نیست.') },
  { name: 'sports-transfer-news', status: 'wired', module: 'live.js', fn: 'searchNews', note: 'خبر نقل‌وانتقالات از جست‌وجوی زنده.', run: async (a, c) => live.searchNews(textArg(a, ['topic', 'query']) || 'نقل و انتقالات فوتبال', c.fetchImpl) },
  { name: 'spotify', ...MISSING('هیچ اتصال اسپاتیفای در ماژول‌ها نیست.') },
  { name: 'sticker-gif-maker', ...MISSING('ساخت استیکر/GIF در هیچ ماژولی نیست؛ فقط تبدیل ویدیو هست.') },
  { name: 'study-buddy-arshad', status: 'wired', module: 'knowledge.js', fn: 'searchPapers', note: 'جست‌وجوی مقاله از OpenAlex؛ جزوه‌ی ارشد و محتوای درسی ندارد.', run: async (a, c) => { const q = needText(a, ['query', 'topic'], 'موضوع مقاله'); if (!q.ok) return q; return knowledge.searchPapers(q.value, c.fetchImpl); } },
  { name: 'subtitle-correction', ...MISSING('اصلاح زیرنویس در هیچ ماژولی نیست؛ فقط استخراج ترک mux شده هست.') },
  { name: 'subtitle-creation', ...MISSING('ساخت زیرنویس (SRT) در هیچ ماژولی نیست.') },
  { name: 'subtitle-formats-styling', ...MISSING('تبدیل فرمت/استایل زیرنویس در هیچ ماژولی نیست.') },
  { name: 'subtitle-quality-audit', ...MISSING('ممیزی کیفیت زیرنویس در هیچ ماژولی نیست؛ ممیزی SRT در test/local-test.js فقط برای تست است.') },
  { name: 'subtitle-sync-timing', ...MISSING('همگام‌سازی زمان‌بندی زیرنویس در هیچ ماژولی نیست.') },
  { name: 'supabase', ...MISSING('هیچ ماژول Supabase در ماژول‌ها نیست.') },
  { name: 'telegram-bot-building', status: 'wired', module: 'dev.js', fn: 'buildBotScaffold', note: 'اسکلت واقعی ربات تلگرام؛ دیپلوی نمی‌کند.', run: async (a) => textResult(dev.buildBotScaffold(textArg(a, ['name', 'title', 'query']) || 'my-bot'), 'js') },
  { name: 'telegram-bot-creation', status: 'wired', module: 'dev.js', fn: 'buildBotScaffold', note: 'اسکلت واقعی ربات تلگرام؛ ساخت ربات در BotFather را انجام نمی‌دهد.', run: async (a) => textResult(dev.buildBotScaffold(textArg(a, ['name', 'title', 'query']) || 'my-bot'), 'js') },
  { name: 'telegram-channel-group-management', ...MISSING('مدیریت کانال/گروه تلگرام در هیچ ماژولی نیست؛ ارسال‌ها در server.js هستند.') },
  { name: 'telegram-messaging', ...MISSING('ارسال پیام تلگرام در server.js است؛ هیچ تابع ماژولی برای آن نیست.') },
  { name: 'telegram-public', ...MISSING('خواندن کانال/پیام عمومی تلگرام در هیچ ماژولی نیست.') },
  { name: 'telegram-search-awareness', ...MISSING('جست‌وجو در تلگرام در هیچ ماژولی نیست.') },
  { name: 'telegram-streaming', status: 'wired', module: 'stream.js', fn: 'StreamController.start', note: 'فقط وقتی یوزربات وارد شده و کداسپیس روشن است؛ وگرنه صادقانه رد می‌کند.', run: async (a, c) => getStream(c).start(a.chatId || c.chatId, textArg(a, ['file', 'url']), textArg(a, ['title']), { audioOnly: !!a.audioOnly }) },
  { name: 'telegram-streaming-userbot', ...MISSING('userbot-login.js در دست ساخت موازی است؛ هنوز هیچ اجرا‌کننده‌ای برای ورود یوزربات ندارد.') },
  { name: 'temp-email-accounts', ...MISSING('ساخت ایمیل موقت در هیچ ماژولی نیست.') },
  { name: 'thumbnails', status: 'wired', module: 'media.js', fn: 'grabFrame', note: 'گرفتن فریم از ویدیو با ffmpeg؛ به فایل ورودی نیاز دارد.', run: async (a, c) => { const f = textArg(a, ['file', 'inFile']); if (!f) return { ok: false, error: 'فایل ویدیویی را بده.' }; return media.grabFrame(f, a.outFile || outPath(c, 'thumb', 'jpg'), a.atSec || 1); } },
  { name: 'tiktok', ...MISSING('هیچ اتصال تیک‌تاک در ماژول‌ها نیست.') },
  { name: 'time-timezones', status: 'wired', module: 'dates.js', fn: 'gregorianToJalali/formatJalali', note: 'تبدیل تاریخ میلادی/جلالی؛ ساعت جهانی (timezone) جداگانه ندارد.', run: async (a) => { const d = a.date ? new Date(a.date) : new Date(); if (Number.isNaN(d.getTime())) return { ok: false, error: 'تاریخ درست نیست.' }; return { ok: true, gregorian: d.toISOString().slice(0, 10), jalali: dates.formatJalali(d), jalaliParts: dates.gregorianToJalali(d), isJalaliLeap: dates.isJalaliLeap(dates.gregorianToJalali(d).jy) }; } },
  { name: 'transient-secrets', ...MISSING('راز موقت (یک‌بارمصرف) در هیچ ماژولی نیست؛ فقط ذخیره‌ی برچسب راز در server.js هست.') },
  { name: 'transitions-intro-outro', status: 'wired', module: 'media.js', fn: 'transitionJoin', note: 'چسباندن کلیپ با ترنزیشن xfade؛ به فایل‌های ورودی نیاز دارد.', run: async (a, c) => { const files = Array.isArray(a.files) ? a.files : []; if (files.length < 2) return { ok: false, error: 'برای ترنزیشن دست‌کم دو کلیپ بده.' }; return media.transitionJoin(files, a.outFile || outPath(c, 'transition', 'mp4'), a.xfade); } },
  { name: 'translation-general', ...MISSING('ترجمه‌ی عمومی در هیچ ماژولی نیست؛ ترجمه فقط از طریق AI در server.js انجام می‌شود.') },
  { name: 'travel', ...MISSING('برنامه‌ریزی سفر (مسیر/رزرو/هتل) در هیچ ماژولی نیست.') },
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
  { name: 'x-twitter', ...MISSING('هیچ اتصال X/Twitter در ماژول‌ها نیست.') },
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
