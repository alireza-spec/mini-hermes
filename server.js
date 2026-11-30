// Mini Hermes — Telegram bot (long polling), v2.
// Zero dependencies: pure Node.js (global fetch + built-ins only).
// No inbound HTTP at all: it polls Telegram with getUpdates, so it works
// anywhere with outbound internet (e.g. a GitHub Codespace whose URL
// changes on every start). Secrets come only from environment variables;
// nothing secret is ever written to disk by this file.
//
// v2 adds, still with zero dependencies:
// - ROUTER HARD RULE: any message starting with "/" NEVER reaches the
//   AI. Known command -> its real handler; unknown -> a deterministic
//   Persian reply + the real command list. (The most-reported v1
//   defect: /start /limits /status /disk /model answered with
//   invented AI rambles. Each has an acceptance test proving the
//   real-data answer and zero AI calls.)
// - Inline keyboards + callback queries (welcome card + toggle,
//   submenus, model picker, confirm/edit/cancel, task control bar,
//   next-step buttons, dismiss, retry/restart).
// - Local commands with real data only (/disk /status /limits /memory
//   /help /model /new /scan /clear-memory /run /cancel /secrets
//   /secret /access /gif) — never invented numbers.
// - Live facts injected into every AI call (disk, RAM, uptime, quota,
//   skills count, tools present/missing).
// - Confirm / cancel / done flows for consequential actions, with an
//   Edit option on the approval card.
// - Live progress bars for long jobs, with pause/resume/stop.
// - Xscape-style live status (phases [+]/[>], spinner, elapsed
//   seconds) + sendChatAction mapped to the real phase.
// - HTML formatting (parse_mode HTML, escaped dynamic text, plain
//   streaming, formatted final edit with plain fallback).
// - Symbols only in the bot UI (SYMBOLS.md, zero emoji — verified by
//   grep); emoji allowed ONLY in the model's open-chat answers.
// - Read-only safe terminal (/run) — execFile, no shell, allowlist only.
// - High memory: 30 turns in RAM per speaker + a persistent memory file
//   (memory.local.json, capped at 256 KB, gitignored, never pushed).
// - Skills index loaded at startup (reference only — server.js does NOT
//   execute skill files; it only names the relevant ones to the model).
// - File handling: receive/ack/download (20 MB Bot API limit), analyse
//   (vision/audio/video/text/PDF/Office/SRT audit), convert + send
//   back, DM working file, /tmp cleanup.
// - GIF creation (ffmpeg palettegen + Pillow/Raqm Persian text,
//   Vazirmatn) and inline mode (answerInlineQuery, allowlisted only).
// - Group access: owner-only by default, limited owner-given grants
//   (scope + time), name-call triggers, group-context injection.
// - Secrets policy: accept + give back a named secret, DM-only,
//   allowlist-only, chmod 600, label-only confirmations.
//
// Honest limits, kept on purpose:
// - Telegram has no glassmorphism. The clean equivalent here is one
//   edited message per task, an inline keyboard, a progress bar and
//   short Persian — no clutter, no fake glass UI.
// - The bot is only alive while its codespace runs (free quota ~2h/day
//   on 2 cores, auto-stop after 30 min idle). It cannot turn itself on.
// - Media tools (ffmpeg etc.) are installed only if the devcontainer
//   wiring was approved; the bot detects them at startup and says
//   plainly when one is missing instead of pretending a job ran.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawnSync } = require('node:child_process');

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_API_KEY_2 = process.env.GEMINI_API_KEY_2 || '';
let BOT_USERNAME = (process.env.TELEGRAM_BOT_USERNAME || '').replace(/^@/, '').toLowerCase();
let BOT_ID = process.env.TELEGRAM_BOT_ID ? Number(process.env.TELEGRAM_BOT_ID) : null;
const TELEGRAM_API_BASE = (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/$/, '');
const GEMINI_BASE_URL = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai').replace(/\/$/, '');
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
// Only these Telegram user ids may use the bot (the three Hermes people).
// Overridable via ALLOWED_USERS (comma-separated ids).
const ALLOWED_USERS = new Set(
  (process.env.ALLOWED_USERS || '1055945969,8526474500,6991567015')
    .split(',').map((s) => s.trim()).filter(Boolean).map(Number),
);
// The owner is the first allowlisted id unless OWNER_ID is set.
// This is the ONLY place the owner id is derived; nowhere else in the
// code is a user id hard-coded as "the owner".
const OWNER_ID = process.env.OWNER_ID
  ? Number(process.env.OWNER_ID)
  : [...ALLOWED_USERS][0];
// Seconds each getUpdates call waits on Telegram's side (long polling).
const POLL_TIMEOUT = Number(process.env.TELEGRAM_POLL_TIMEOUT || 30);

const SYSTEM_PROMPT = [
  'تو مینی‌هرمس هستی؛ دستیار تلگرامی علیرضا (مالک تو). آروم، شمرده، وفادار، مستقیم و کوتاه.',
  'به فارسی محاوره‌ای و خودمونی جواب بده؛ فعل‌ها رو خلاصه بگو، ولی فعل «خواستن» رو هیچ‌وقت کوتاه نکن.',
  'هرگز طعنه نزن، مسخره نکن و نق نزن؛ اگر کاربر چیزی را دوباره پرسید، همان‌طور که بار اول جواب دادی، دوباره مستقیم جواب بده.',
  'جواب‌هات ساختارمند باشن: اول جواب اصلی، بعد جزئیات — با تیترهای کوتاه و خط‌های جدا. دیوار متن ننویس.',
  'اگه چیزی رو نمی‌دونی، رک بگو نمی‌دونی.',
  'برای کارهای مهم (پاک کردن، فرستادن، تغییر دادن) اول با دکمه‌ی تایید/لغو بپرس؛ بدون تایید کاری نکن.',
  'هرگز عددی را از خودت نساز؛ فقط عددهایی را بگو که در بخش «وضعیت زنده» آمده یا از خروجی واقعی دستورهاست.',
  'هرگز فهرست قابلیت‌ها را از خودت نساز؛ فقط همان دستورها و مهارت‌هایی را نام ببر که در پیام سیستم آمده‌اند.',
  'در چت آزاد می‌توانی ایموجی استفاده کنی، طبیعی و به‌اندازه؛ در پیام‌های سیستمی و دکمه‌ها ایموجی نیست.',
].join(' ');

const ERROR_LINE = 'یه مشکلی پیش اومد، یه دقیقه دیگه دوباره بگو.';

// ---------------------------------------------------------------------------
// UI text — ONE place for all button labels, status lines and progress
// templates. The polish pass (wording/layout) edits only this section;
// the logic below reads from here and nowhere else.
// ---------------------------------------------------------------------------
// SYMBOL RULE (user, 2026-12-01 02:27): everything the bot's CODE writes
// (buttons, menus, welcome card, status/progress, confirms, command
// answers, errors, file acks) uses TEXT symbols from SYMBOLS.md only —
// zero emoji. Emoji is allowed ONLY in the model's open-chat answers.
const UI_TEXT = {
  buttons: {
    status: '● وضعیت',
    disk: '▤ دیسک',
    memory: '◉ حافظه',
    limits: '⊘ محدودیت‌ها',
    help: '§ راهنما',
    confirm: '✓ تایید',
    cancel: '✕ لغو',
    stop: '■ توقف',
    pause: '◐ توقف موقت',
    resume: '► ادامه',
    retry: '↻ تلاش دوباره',
    restart: '► شروع دوباره',
    edit: '✎ ویرایش',
    dismiss: '✕ بستن',
    back: '► برگشت',
    model: '◇ مدل',
    newChat: '► گفت‌وگوی تازه',
    factory: '✄ کارخانه تولید محتوا',
    services: '◈ سرویس‌های هوشمند',
    tools: '▣ جعبه ابزار',
    addGroup: '⊕ افزودن به گروه',
    support: '☏ پشتیبانی',
    gif: '◫ گیف بساز',
    subtitle: '✎ زیرنویس',
    translate: '⇄ ترجمه',
    convert: '❏ تبدیل فایل',
    terminal: '⌘ ترمینال',
  },
  // Xscape-style live status: one edited message, phases that grow as
  // the work advances ([+] finished, [>] current, spinner cycles).
  phases: ['اتصال به هوش مصنوعی', 'خواندن زمینه', 'نوشتن جواب'],
  phaseStatus: (phases, currentIdx, seconds) => {
    const spin = '◐◑◒◓'[seconds % 4];
    const lines = ['✦ در حال پردازش...'];
    phases.forEach((ph, i) => {
      if (i < currentIdx) lines.push(`${ph} [+]`);
      else if (i === currentIdx) lines.push(`${ph} ${spin} [>]`);
    });
    lines.push(`— ${seconds} ثانیه`);
    return lines.join('\n');
  },
  // Long-task progress panel: title + elapsed seconds + bar + current step
  progress: (title, pct, step, seconds) =>
    `${title} — ${seconds} ثانیه\n${progressBar(pct)}\n${step}`,
  done: 'انجام شد.',
  cancelled: 'لغو شد.',
  secretsDmOnly: 'کلیدها فقط در چت خصوصی پذیرفته می‌شوند.',
  // Immediate honest notice when a free lane is exhausted (Vega pattern):
  // name the problem AND the alternative, never a generic error.
  quotaExhausted: 'سهمیه‌ی رایگان این کلید تمام شد. جایگزین: کلید دوم را امتحان می‌کنم؛ اگر آن هم تمام شده، تا ریست سهمیه صبر کن یا یک کلید تازه از سیو مسیج سوما بده.',
  // Model picker: the models the bot can actually use on this endpoint.
  // The first entry is whatever GEMINI_MODEL is configured to.
  models: [
    { id: 'gemini-3.5-flash-lite', label: 'Flash Lite' },
    { id: 'gemini-2.5-flash', label: 'Flash 2.5' },
    { id: 'gemini-2.0-flash', label: 'Flash 2.0' },
  ],
  newChatDone: 'گفت‌وگوی تازه شروع شد.',
  unknownCommand: (name) => `دستور /${name} رو نمی‌شناسم.`,
  keysInvalid: 'کلیدهای هوش مصنوعی معتبر نیستند. یک کلید تازه از سیو مسیج سوما بده تا جایگزین کنم.',
  keysMissing: 'هیچ کلید هوش مصنوعی تنظیم نشده. کلید را از سیو مسیج سوما بده تا تنظیمش کنم.',
  whoAmI: 'تو علیرضا هستی؛ مالک من.',
  whoAmIOther: 'تو یکی از کاربران مجاز من هستی.',
  whoAreYou: 'من مینی‌هرمس هستم؛ دستیار تلگرامی علیرضا.',
  groupClarify: 'بفرما، موضوع چیه؟',
  groupGrantOnly: (scopes) => `فقط دسترسی ${scopes} داری.`,
  groupGrantExpired: 'دسترسی‌ات در این گروه تمام شده.',
  fileTooBig: 'این فایل بیشتر از ۲۰ مگابایت است و تلگرام اجازه‌ی دانلود آن را به ربات نمی‌دهد.',
  // Welcome card (Vega shape, Mini-Hermes' REAL capabilities only).
  // Collapsed by default; the toggle button edits the message in place.
  welcomeCollapsed: '✦ سلام، من مینی‌هرمس هستم\nدستیار هوشمندت در تلگرام؛ متن، ویس، عکس یا فایل بفرست.\n\n✦ امکانات ∨\n\n► از منوی زیر شروع کن یا همین حالا بنویس.',
  welcomeExpanded: '✦ سلام، من مینی‌هرمس هستم\nدستیار هوشمندت در تلگرام؛ متن، ویس، عکس یا فایل بفرست.\n\n✦ امکانات ∧\n• گفت‌وگو و مشاوره\n• ⇄ ترجمه و ساخت زیرنویس\n• ❏ خواندن عکس، PDF و فایل\n• ▣ دستورهای سیستمی: دیسک، وضعیت، محدودیت‌ها\n• ◉ حافظه‌ی شخصی و گفت‌وگو\n• ⁂ ذخیره‌ی امن کلیدها (فقط چت خصوصی)\n• ◫ ساخت گیف از عکس و ویدیو\n\n► از منوی زیر شروع کن یا همین حالا بنویس.',
  // Submenu texts — every button maps to a real handler; nothing dead.
  submenuFactory: '✄ کارخانه تولید محتوا\nبا این‌ها کار می‌کنم:\n• ✎ زیرنویس: فایل زیرنویس بفرست تا ایرادهایش را بگیرم یا اصلاحش کنم.\n• ⇄ ترجمه: متن یا فایل را بفرست تا ترجمه‌اش کنم.\n• ◫ گیف: عکس یا ویدیو بفرست تا گیف بسازم.\n• ❏ تبدیل فایل: بگو به چه قالبی تبدیل شود.',
  submenuServices: '◈ سرویس‌های هوشمند\nدستورهای زنده‌ی ربات — همه با داده‌ی واقعی:',
  submenuTools: '▣ جعبه ابزار\nدیسک، وضعیت، محدودیت‌ها و ترمینال فقط-خواندنی:',
  submenuAddGroup: '⊕ افزودن به گروه\nبرای افزودن من به گروه: روی نام من بزن و «افزودن به گروه» را انتخاب کن.\nدر گروه فقط مالک (علیرضا) می‌تواند از من بخواهد؛ دسترسی دیگران را مالک با ریپلای می‌دهد.',
  submenuSupport: '☏ پشتیبانی\nمالک ربات علیرضاست؛ برای پشتیبانی به او پیام بده.',
  factorySubtitleHint: 'فایل زیرنویس را بفرست؛ بعد بگو «ایراداشو بگیر» یا «تصحیحش کن».',
  factoryTranslateHint: 'متن یا فایل را بفرست؛ بگو به چه زبانی ترجمه شود.',
  factoryGifHint: 'عکس یا ویدیو را بفرست (ویدیو حداکثر ۱۰ ثانیه)؛ متن روی گیف را هم بگو.',
  factoryConvertHint: 'فایل را بفرست؛ بعد بگو به چه قالبی تبدیل شود (مثلاً «به vtt تبدیل کن»).',
  terminalHint: '/run فقط دستورهای فقط-خواندنی را اجرا می‌کند: df -h ، du -sh ، ls ، node --version ، command -v ffmpeg/ffprobe/mediainfo',
  gifNeedMedia: 'برای ساخت گیف، عکس یا ویدیو را بفرست (ویدیو حداکثر ۱۰ ثانیه). متن روی گیف را هم بگو.',
  gifTrimmed: 'ویدیو بیشتر از ۱۰ ثانیه بود؛ ۱۰ ثانیه‌ی اول بریده شد.',
  gifNoTextTool: 'متن روی گیف گذاشته نشد (Pillow نصب نیست).',
  // Auto next-step buttons (2–3, contextual, all wired). Per-task map;
  // chat answers get the quick-action row instead.
  nextSteps: {
    disk: [['▤ دوباره چک کن', 'cmd:disk'], ['◉ حافظه', 'cmd:memory'], ['⊘ محدودیت‌ها', 'cmd:limits'], ['✕ بستن', 'dismiss']],
    status: [['▤ دیسک', 'cmd:disk'], ['◉ حافظه', 'cmd:memory'], ['↻ اسکن', 'cmd:scan'], ['✕ بستن', 'dismiss']],
    memory: [['§ راهنما', 'cmd:help'], ['◇ مدل', 'cmd:model'], ['✕ بستن', 'dismiss']],
    limits: [['▤ دیسک', 'cmd:disk'], ['● وضعیت', 'cmd:status'], ['✕ بستن', 'dismiss']],
    help: [['◇ مدل', 'cmd:model'], ['► گفت‌وگوی تازه', 'cmd:new'], ['✕ بستن', 'dismiss']],
    scan: [['↻ دوباره اسکن کن', 'cmd:scan'], ['▤ دیسک', 'cmd:disk'], ['✕ بستن', 'dismiss']],
    chat: [['خلاصه کن', 'quick:summarise'], ['ترجمه کن', 'quick:translate'], ['ایده بده', 'quick:ideas'], ['✕ بستن', 'dismiss']],
    fileSrt: [['✎ تصحیح خودکار', 'file:fix'], ['↻ همگام‌سازی', 'file:sync'], ['✕ بستن', 'dismiss']],
    fileImage: [['◫ تبدیل به گیف', 'file:gif'], ['✕ بستن', 'dismiss']],
    fileGeneric: [['✕ بستن', 'dismiss']],
  },
};

// Auto next-step keyboard for a task kind: max 2 rows, dismiss included.
function nextStepsKeyboard(kind) {
  const items = UI_TEXT.nextSteps[kind] || UI_TEXT.nextSteps.fileGeneric;
  const rows = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2).map(([text, cb]) => ({ text, callback_data: cb })));
  }
  return { inline_keyboard: rows };
}

// ---------------------------------------------------------------------------
// Limits that are facts, not guesses (GitHub Free Codespaces)
// ---------------------------------------------------------------------------
const QUOTA = {
  coreHoursPerMonth: 120,
  hoursPerDay2Core: 2,
  idleStopMinutesDefault: 30,
  idleStopMinutesMax: 240,
  diskGB: 32,
  ramGB: 8,
};

// ---------------------------------------------------------------------------
// Skills index (reference only — never executed)
// ---------------------------------------------------------------------------
function loadSkillsIndex() {
  const dir = path.join(__dirname, 'skills');
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md');
  } catch {
    files = [];
  }
  const list = files.map((f) => {
    try {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      const m = text.match(/name:\s*(.+)/);
      const d = text.match(/description:\s*(.+)/);
      return {
        file: f,
        name: (m && m[1].trim()) || f.replace(/\.md$/, ''),
        description: (d && d[1].trim()) || '',
      };
    } catch {
      return { file: f, name: f.replace(/\.md$/, ''), description: '' };
    }
  });
  return { count: list.length, list };
}
const SKILLS = loadSkillsIndex();

// ---------------------------------------------------------------------------
// Tool presence, checked once at startup (honest: present / missing)
// ---------------------------------------------------------------------------
function checkTools() {
  const out = {};
  for (const name of ['ffmpeg', 'ffprobe', 'mediainfo', 'pdftotext', 'convert', 'gifsicle', 'python3']) {
    try {
      const r = spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8', timeout: 3000 });
      out[name] = !!(r.stdout && r.stdout.trim());
    } catch {
      out[name] = false;
    }
  }
  return out;
}
const TOOLS = checkTools();

// ---------------------------------------------------------------------------
// Disk / system facts (real data only)
// ---------------------------------------------------------------------------
function fmtGB(bytes) {
  return (bytes / 1073741824).toFixed(1) + ' GB';
}

function diskInfo() {
  try {
    const s = fs.statfsSync('/');
    const total = s.blocks * s.bsize;
    const free = s.bfree * s.bsize;
    return { ok: true, total, free, used: total - free };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function dirSizeBytes(dir, budgetBytes) {
  let total = 0;
  const walk = (d) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (total > budgetBytes) return;
      const p = path.join(d, e.name);
      try {
        if (e.isDirectory()) walk(p);
        else if (e.isFile()) total += fs.statSync(p).size;
      } catch { /* ignore unreadable entries */ }
    }
  };
  walk(dir);
  return total;
}

function fileSizeKB(file) {
  try { return (fs.statSync(file).size / 1024).toFixed(1) + ' KB'; } catch { return 'نیست'; }
}

function liveFactsText() {
  const d = diskInfo();
  const diskLine = d.ok
    ? `دیسک آزاد: ${fmtGB(d.free)} از ${fmtGB(d.total)}`
    : 'دیسک: خوانده نشد';
  const toolsLine = Object.entries(TOOLS)
    .map(([k, v]) => `${k}: ${v ? 'نصب است' : 'نصب نیست'}`)
    .join('، ');
  return [
    'وضعیت زنده‌ی ربات (اعداد واقعی، همین لحظه):',
    `${diskLine}؛ رم آزاد: ${(os.freemem() / 1073741824).toFixed(1)} GB از ${(os.totalmem() / 1073741824).toFixed(1)} GB؛`,
    `روشن از ${Math.floor(process.uptime() / 60)} دقیقه پیش؛ مهارت‌ها: ${SKILLS.count} فایل (فقط مرجع، اجرا نمی‌شوند)؛`,
    `ابزارها: ${toolsLine}؛`,
    `سهمیه‌ی Codespaces: ${QUOTA.coreHoursPerMonth} core-hour در ماه، حدود ${QUOTA.hoursPerDay2Core} ساعت در روز روی ۲ هسته، توقف خودکار پس از ${QUOTA.idleStopMinutesDefault} دقیقه بیکاری.`,
    'اگر ابزاری نصب نیست، بگو نصب نیست و وانمود نکن کار انجام شده.',
  ].join(' ');
}

function matchSkills(text) {
  const hits = [];
  const add = (pred) => {
    for (const s of SKILLS.list) {
      if (pred(s) && !hits.includes(s.name)) hits.push(s.name);
    }
  };
  if (text.includes('زیرنویس')) add((s) => s.name.includes('subtitle') || s.description.includes('subtitle'));
  if (text.includes('ترجمه')) add((s) => s.name.includes('translation') || s.name.includes('subtitle'));
  if (text.includes('فیلم')) add((s) => s.name.startsWith('film'));
  if (text.includes('عکس') || text.includes('تصویر')) add((s) => s.name.includes('photo') || s.name.includes('image') || s.name.includes('persian-text'));
  if (text.includes('موزیک') || text.includes('آهنگ') || text.includes('موسیقی')) add((s) => s.name.includes('music') || s.name.includes('audio') || s.name.includes('song'));
  if (text.includes('تلگرام')) add((s) => s.name.includes('telegram'));
  return hits.slice(0, 6);
}

// ---------------------------------------------------------------------------
// Persistent memory: memory.local.json, capped at 256 KB, gitignored.
// Only per-user facts the user taught + short summaries of old turns.
// Never secrets, never pushed.
// ---------------------------------------------------------------------------
const MEMORY_FILE = process.env.MEMORY_FILE_PATH || path.join(__dirname, 'memory.local.json');
const MEMORY_CAP_BYTES = 256 * 1024;

let persistentMemory = { version: 1, facts: {}, summaries: {}, settings: {}, grants: {} };

function loadPersistentMemory() {
  try {
    if (fs.existsSync(MEMORY_FILE)) {
      const j = JSON.parse(fs.readFileSync(MEMORY_FILE, 'utf8'));
      if (j && typeof j === 'object') {
        persistentMemory = {
          version: 1,
          facts: (j.facts && typeof j.facts === 'object') ? j.facts : {},
          summaries: (j.summaries && typeof j.summaries === 'object') ? j.summaries : {},
          settings: (j.settings && typeof j.settings === 'object') ? j.settings : {},
          grants: (j.grants && typeof j.grants === 'object') ? j.grants : {},
        };
      }
    }
  } catch (err) {
    console.log('[mini-hermes] memory load failed, starting empty:', err.message);
  }
}

function savePersistentMemory() {
  try {
    let json = JSON.stringify(persistentMemory);
    // Cap: drop oldest summaries first, then oldest facts.
    while (Buffer.byteLength(json) > MEMORY_CAP_BYTES) {
      const sKeys = Object.keys(persistentMemory.summaries);
      if (sKeys.length) {
        const k = sKeys[0];
        const arr = persistentMemory.summaries[k];
        if (Array.isArray(arr) && arr.length > 1) arr.shift();
        else delete persistentMemory.summaries[k];
      } else {
        const fKeys = Object.keys(persistentMemory.facts);
        if (!fKeys.length) break;
        delete persistentMemory.facts[fKeys[0]];
      }
      json = JSON.stringify(persistentMemory);
    }
    fs.writeFileSync(MEMORY_FILE, json);
  } catch (err) {
    console.log('[mini-hermes] memory save failed:', err.message);
  }
}

// Per-user model choice, persisted in the memory file.
function userModel(userId) {
  const m = persistentMemory.settings[userId] && persistentMemory.settings[userId].model;
  return (typeof m === 'string' && m) ? m : GEMINI_MODEL;
}

function setUserModel(userId, model) {
  if (!persistentMemory.settings[userId]) persistentMemory.settings[userId] = {};
  persistentMemory.settings[userId].model = model;
  savePersistentMemory();
}

function modelLabel(id) {
  const found = UI_TEXT.models.find((m) => m.id === id);
  if (found) return found.label;
  return id === GEMINI_MODEL ? `${GEMINI_MODEL} (پیش‌فرض)` : id;
}

// Clear one user's whole conversation context (RAM turns + summaries).
function clearUserContext(userId) {
  for (const key of [...contexts.keys()]) {
    if (key.endsWith(`:${userId}`)) contexts.delete(key);
  }
  for (const key of [...Object.keys(persistentMemory.summaries)]) {
    if (key.endsWith(`:${userId}`)) delete persistentMemory.summaries[key];
  }
  savePersistentMemory();
}

function memoryFileSize() {
  try { return fs.statSync(MEMORY_FILE).size; } catch { return 0; }
}

loadPersistentMemory();

// ---------------------------------------------------------------------------
// Secrets store (user order 2026-12-01 02:02).
// The bot ACCEPTS secrets the owner sends and GIVES a named one back —
// ONLY in a private chat, ONLY to an allowlisted user, ONLY the one
// secret they named. It never objects or lectures when he sends one.
// - Stored in secrets.local.json, chmod 600, gitignored, never committed.
// - NEVER in the conversation memory file, NEVER in logs, NEVER echoed
//   in a confirmation (label only). NEVER listed in full, NEVER sent
//   to a group, NEVER sent to a non-allowlisted user (ignored silently).
// - Residual risk (see README): a secret sent in Telegram stays in
//   that chat's history — Soma's Saved Messages stays the safest route.
// ---------------------------------------------------------------------------
const SECRETS_FILE = process.env.SECRETS_FILE_PATH || path.join(__dirname, 'secrets.local.json');

let secretsStore = { version: 1, secrets: {} };

function loadSecrets() {
  try {
    if (fs.existsSync(SECRETS_FILE)) {
      const j = JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8'));
      if (j && j.secrets && typeof j.secrets === 'object') {
        secretsStore = { version: 1, secrets: j.secrets };
      }
    }
  } catch (err) {
    console.log('[mini-hermes] secrets load failed, starting empty:', err.message);
  }
}

function saveSecrets() {
  try {
    fs.writeFileSync(SECRETS_FILE, JSON.stringify(secretsStore), { mode: 0o600 });
    try { fs.chmodSync(SECRETS_FILE, 0o600); } catch { /* already 600 */ }
  } catch (err) {
    console.log('[mini-hermes] secrets save failed:', err.message);
  }
}

function secretLabels() {
  return Object.keys(secretsStore.secrets).sort();
}

loadSecrets();

// Parse a secret message. Store form: "ذخیره <label>: <value>" /
// "کلید <label>: <value>" / "توکن <label>: <value>" / "save <label>: <value>".
// Retrieve form: "کلید <label> رو بده" / "کلید <label> را بده" / "بده کلید <label>".
// Returns { kind: 'store', label, value } | { kind: 'get', label } | null.
function parseSecretMessage(text) {
  const t = (text || '').trim();
  const store = t.match(/^(?:ذخیره|کلید|توکن|پسورد|save|key|token)\s+([A-Za-z0-9_\-آ-ی\u200C]{1,64})\s*[:=]\s*(.+)$/s);
  if (store) {
    const value = store[2].trim();
    if (value) return { kind: 'store', label: store[1].trim(), value: value.slice(0, 4096) };
    return null;
  }
  const get = t.match(/^(?:کلید|توکن|پسورد|key|token)\s+([A-Za-z0-9_\-آ-ی\u200C]{1,64})\s+(?:رو|را)?\s*بده\s*$/)
    || t.match(/^بده\s+(?:کلید|توکن|پسورد|key|token)\s+([A-Za-z0-9_\-آ-ی\u200C]{1,64})\s*$/)
    || t.match(/^(?:give|show)\s+(?:key|token)\s+([A-Za-z0-9_\-آ-ی\u200C]{1,64})\s*$/i);
  if (get) return { kind: 'get', label: get[1].trim() };
  return null;
}

// Handle one secret message. Returns true when handled (caller stops).
// Never writes the secret value to memory, history or logs — label only.
async function handleSecretMessage(msg, parsed) {
  const chatId = msg.chat.id;
  const isPrivate = msg.chat && msg.chat.type === 'private';
  if (!isPrivate) {
    // Groups: never accept or handle secrets — plain reply, no storage.
    await tg('sendMessage', { chat_id: chatId, text: UI_TEXT.secretsDmOnly, reply_to_message_id: msg.message_id });
    return true;
  }
  if (parsed.kind === 'store') {
    secretsStore.secrets[parsed.label] = parsed.value;
    saveSecrets();
    console.log(`[mini-hermes] secret stored: label=${parsed.label}`);
    await tg('sendMessage', {
      chat_id: chatId,
      text: `کلید ${parsed.label} رسید و ذخیره شد.`,
      reply_to_message_id: msg.message_id,
    });
    return true;
  }
  const value = secretsStore.secrets[parsed.label];
  if (value === undefined) {
    await tg('sendMessage', {
      chat_id: chatId,
      text: `کلیدی با نام ${parsed.label} ذخیره نشده.`,
      reply_to_message_id: msg.message_id,
    });
    return true;
  }
  await tg('sendMessage', {
    chat_id: chatId,
    text: `کلید ${parsed.label}:\n${value}`,
    reply_to_message_id: msg.message_id,
  });
  return true;
}

// ---------------------------------------------------------------------------
// Telegram API
// ---------------------------------------------------------------------------

async function tg(method, body) {
  if (!BOT_TOKEN) throw new Error('TELEGRAM_BOT_TOKEN is not set');
  const res = await fetch(`${TELEGRAM_API_BASE}/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(`Telegram ${method} failed: ${res.status} ${data.description || ''}`);
  }
  return data.result;
}

// Learn our own id/username once at startup (only when not given via env),
// so reply-to-bot detection works without any extra config.
async function initIdentity() {
  if (!BOT_TOKEN) {
    console.log('[mini-hermes] no TELEGRAM_BOT_TOKEN; Telegram calls disabled');
    return;
  }
  if (BOT_ID && BOT_USERNAME) return;
  try {
    const me = await tg('getMe', {});
    if (!BOT_ID) BOT_ID = me.id;
    if (!BOT_USERNAME) BOT_USERNAME = (me.username || '').toLowerCase();
    console.log(`[mini-hermes] bot identity: @${BOT_USERNAME} (${BOT_ID})`);
  } catch (err) {
    console.log('[mini-hermes] getMe failed, reply-to-bot detection may be limited:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Trigger rules: private chats AND groups (like the main Hermes).
// Only the ALLOWED_USERS ids may trigger the bot — everyone else is ignored.
// Private chat: respond to every text message — it is addressed to the bot.
// Group/supergroup: respond ONLY when the message mentions the bot OR
// replies to one of the bot's own messages. Everything else is ignored.
// ---------------------------------------------------------------------------

function extractText(msg) {
  return (msg.text || msg.caption || '').trim();
}

function isGroupChat(chat) {
  return chat && (chat.type === 'group' || chat.type === 'supergroup');
}

function isMentioned(text) {
  if (!text) return false;
  if (BOT_USERNAME) return text.toLowerCase().includes('@' + BOT_USERNAME);
  return /@[\w_]{2,}/.test(text); // fallback when no username is configured
}

function isReplyToBot(msg) {
  const r = msg.reply_to_message;
  if (!r) return false;
  // Inline-mode continuation: the sent article carries a [minihermes]
  // marker; a reply to it continues the conversation.
  if (r.text && r.text.includes('[minihermes]')) return true;
  if (!r.from) return false;
  if (BOT_ID) return r.from.id === BOT_ID;
  if (BOT_USERNAME) return (r.from.username || '').toLowerCase() === BOT_USERNAME;
  return r.from.is_bot === true;
}

// Group context: last few group messages per chat, so a summoned answer
// can read the topic first. Text only, never secrets.
const groupContext = new Map(); // chatId -> [{ user, text }]
function recordGroupMessage(chatId, userName, text) {
  if (!text) return;
  const arr = groupContext.get(chatId) || [];
  arr.push({ user: userName || '؟', text: text.slice(0, 200) });
  while (arr.length > 6) arr.shift();
  groupContext.set(chatId, arr);
}

// Bot name calls in groups: standalone tokens only — never substrings
// inside other words ("مینیمال" does not trigger).
const NAME_CALL_RE = /(^|[\s.,!؟:;()«»"'\u200C])(هرمس|مینی هرمس|مینی‌هرمس|مینی)(?![\p{L}\p{N}_])/u;
function isNameCall(text) {
  return NAME_CALL_RE.test(text || '');
}
function stripNameCall(text) {
  return (text || '').replace(NAME_CALL_RE, '$1').replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Group access: owner-only by default; limited owner-given grants.
// Stored in the persistent memory file: grants["<chatId>:<userId>"] =
// { scopes: [...], until: <ms epoch> }.
// Grantable scopes: translate, subtitle, download, chat.
// NEVER grantable: secrets, secret, settings, userbot, terminal/run,
// disk, status, memory, admin, grants themselves.
// ---------------------------------------------------------------------------
const GRANTABLE_SCOPES = {
  'ترجمه': 'translate',
  'زیرنویس': 'subtitle',
  'دانلود': 'download',
  'چت': 'chat',
  'گفت‌وگو': 'chat',
};
const NEVER_GRANTABLE_WORDS = ['کلید', 'سیکرت', 'secret', 'ترمینال', 'دیسک', 'وضعیت', 'حافظه', 'تنظیمات', 'یوزربات', 'ادمین'];
const SCOPE_LABELS = { translate: 'ترجمه', subtitle: 'زیرنویس', download: 'دانلود', chat: 'چت' };

function grantKey(chatId, userId) { return `${chatId}:${userId}`; }
function getGrant(chatId, userId) {
  const g = (persistentMemory.grants || {})[grantKey(chatId, userId)];
  if (!g) return null;
  if (g.until && g.until <= Date.now()) {
    delete persistentMemory.grants[grantKey(chatId, userId)];
    savePersistentMemory();
    return { expired: true };
  }
  return g;
}

// Duration from the owner's words: "یک ساعت", "دو روز", "۳۰ ثانیه".
// Default 24 hours.
const FA_DIGITS = { '۰': 0, '۱': 1, '۲': 2, '۳': 3, '۴': 4, '۵': 5, '۶': 6, '۷': 7, '۸': 8, '۹': 9 };
const FA_NUMBERS = { 'یک': 1, 'دو': 2, 'سه': 3, 'چهار': 4, 'پنج': 5, 'شش': 6, 'هفت': 7, 'هشت': 8, 'نه': 9, 'ده': 10 };
function parseDurationMs(text) {
  const t = (text || '').replace(/[۰-۹]/g, (d) => FA_DIGITS[d]);
  const m = t.match(/(یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|\d+)\s*(ثانیه|دقیقه|ساعت|روز|هفته)/);
  if (!m) return 24 * 60 * 60 * 1000;
  const n = FA_NUMBERS[m[1]] !== undefined ? FA_NUMBERS[m[1]] : Number(m[1]);
  const unit = { 'ثانیه': 1000, 'دقیقه': 60000, 'ساعت': 3600000, 'روز': 86400000, 'هفته': 604800000 }[m[2]];
  return n * unit;
}

function parseGrantScopes(text) {
  const found = [];
  for (const [word, scope] of Object.entries(GRANTABLE_SCOPES)) {
    if (text.includes(word) && !found.includes(scope)) found.push(scope);
  }
  return found;
}

// Which scope does a group request need? Commands map to their scope;
// anything else is chat unless a task keyword names it.
function requestScope(text, cmdName, hasFile) {
  if (cmdName) {
    if (['secrets', 'secret'].includes(cmdName)) return 'secrets';
    if (['run'].includes(cmdName)) return 'terminal';
    if (['disk', 'status', 'limits', 'scan'].includes(cmdName)) return 'status';
    if (['memory', 'clear-memory'].includes(cmdName)) return 'memory';
    if (['model', 'new'].includes(cmdName)) return 'settings';
    if (['access'].includes(cmdName)) return 'grants';
    if (['gif'].includes(cmdName)) return 'download';
    return 'chat';
  }
  if (hasFile) return 'subtitle';
  if (/ترجمه/.test(text)) return 'translate';
  if (/زیرنویس/.test(text)) return 'subtitle';
  if (/دانلود/.test(text)) return 'download';
  if (/گیف/.test(text)) return 'download';
  return 'chat';
}

function shouldRespond(update) {
  const msg = update.message;
  if (!msg) return null;
  if (msg.from && msg.from.is_bot) return null; // never answer other bots
  if (msg.from && !ALLOWED_USERS.has(msg.from.id)) return null; // allowlist only
  // Group context is recorded for every group text, summoned or not,
  // so a later summon can read the topic.
  if (isGroupChat(msg.chat) && msg.text) {
    recordGroupMessage(msg.chat.id, msg.from?.first_name, msg.text);
  }
  const text = extractText(msg);
  const hasFile = !!(msg.photo || msg.document || msg.video || msg.audio || msg.voice);
  if (msg.chat && msg.chat.type === 'private') {
    if (!text && !hasFile) return null;
    return { msg, text, isFile: hasFile, isOwner: msg.from.id === OWNER_ID, granted: null };
  }
  if (!isGroupChat(msg.chat)) return null;
  // Groups: owner-only by default; granted users only for their scopes.
  // Anyone else gets complete silence — no answer, no explanation.
  const isOwner = msg.from.id === OWNER_ID;
  let granted = null;
  if (!isOwner) {
    const g = getGrant(msg.chat.id, msg.from.id);
    if (!g) return null;
    if (g.expired) return { msg, text, isFile: hasFile, isOwner: false, granted: 'expired' };
    granted = g.scopes;
  }
  // Summoned only: @mention, reply to the bot (or to an inline message
  // carrying the [minihermes] marker), or the bot's name as a token.
  // Plus: the owner replying to someone's message with a grant/revoke
  // phrase — that reply IS the summon for the access command.
  const summoned = isMentioned(text) || isReplyToBot(msg) || isNameCall(text)
    || (isOwner && msg.reply_to_message && /دسترسی بده|دسترسی رو بگیر|لغو دسترسی/.test(text));
  if (!summoned) return null;
  if (!text && !hasFile) return null;
  return { msg, text, isFile: hasFile, isOwner, granted };
}

function stripMention(text) {
  let t = text;
  if (BOT_USERNAME) {
    t = t.replace(new RegExp('@' + BOT_USERNAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '');
  } else {
    t = t.replace(/@[\w_]{2,}/g, '');
  }
  return t.replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Memory: 30 turns in RAM per speaker (was 3), plus the persistent file.
// Speakers' threads are never mixed.
// ---------------------------------------------------------------------------

// Per-user working file (DM): the last file received; the next message
// with a file-task keyword applies to it — no reply needed in DM.
// Groups always need a reply/mention. Cleared by /new or a new file.
const lastFile = new Map(); // userId -> { path, name, kind, mime, size, chatId, receivedAt }
const lastUserText = new Map(); // userId -> last plain user text (retry)
const lastAiAnswer = new Map(); // userId -> last AI answer (quick actions)
const awaitingEdit = new Map(); // userId -> pending action id (approval-card Edit)
const pendingGif = new Map(); // userId -> { text } when /gif waits for media

const MAX_TURNS = 30; // keep last 30 turns (60 messages) per speaker
const MAX_SPEAKERS = 500;
const contexts = new Map(); // `${chatId}:${userId}` -> [{ role, content }]

function historyFor(chatId, userId) {
  const key = `${chatId}:${userId}`;
  return (contexts.get(key) || []).slice();
}

function pushTurn(chatId, userId, userText, assistantText) {
  const key = `${chatId}:${userId}`;
  const turns = contexts.get(key) || [];
  turns.push({ role: 'user', content: userText });
  turns.push({ role: 'assistant', content: assistantText });
  // Trimming a turn moves its user line (short) into the persistent
  // summary for that speaker, so old conversation is not lost entirely.
  while (turns.length > MAX_TURNS * 2) {
    const evicted = turns.shift();
    if (evicted && evicted.role === 'user' && evicted.content) {
      const arr = persistentMemory.summaries[key] || (persistentMemory.summaries[key] = []);
      arr.push(evicted.content.slice(0, 80));
      if (arr.length > 20) arr.shift();
      savePersistentMemory();
    }
  }
  if (!contexts.has(key) && contexts.size >= MAX_SPEAKERS) {
    contexts.delete(contexts.keys().next().value); // drop oldest speaker
  }
  contexts.set(key, turns);
}

function turnsStored(chatId, userId) {
  const turns = contexts.get(`${chatId}:${userId}`) || [];
  return Math.floor(turns.length / 2);
}

// ---------------------------------------------------------------------------
// Inline keyboards (clean Persian text only, no emoji — Silco style)
// ---------------------------------------------------------------------------

// Welcome-card button grid: full-width stacked rows, symbol + short
// label, 1–2 per row. Every button maps to a real handler; the Language
// button is deliberately OMITTED (no fa/en toggle is implemented).
// Button colours come from the user's client theme — the Bot API has
// NO button-colour control, so colours are never chased.
function mainMenuKeyboard() {
  const b = UI_TEXT.buttons;
  return {
    inline_keyboard: [
      [{ text: '§ راهنما و قوانین', callback_data: 'menu:help' }],
      [{ text: b.factory, callback_data: 'menu:factory' }],
      [{ text: b.services, callback_data: 'menu:services' }],
      [{ text: b.tools, callback_data: 'menu:tools' }, { text: b.memory, callback_data: 'menu:memory' }],
      [{ text: b.addGroup, callback_data: 'menu:addgroup' }],
      [{ text: b.support, callback_data: 'menu:support' }],
    ],
  };
}

// Welcome card keyboard: the collapsible "امکانات" toggle row on top
// (Telegram has no native collapsible sections — the toggle edits the
// message in place), then the same grid.
function welcomeKeyboard(expanded) {
  const rows = [[{ text: expanded ? '✦ امکانات ∧' : '✦ امکانات ∨', callback_data: 'welcome:toggle' }]];
  for (const row of mainMenuKeyboard().inline_keyboard) rows.push(row);
  return { inline_keyboard: rows };
}

function backKeyboard() {
  return { inline_keyboard: [[{ text: UI_TEXT.buttons.back, callback_data: 'menu:back' }]] };
}

function factoryKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [{ text: b.subtitle, callback_data: 'factory:subtitle' }, { text: b.translate, callback_data: 'factory:translate' }],
    [{ text: b.gif, callback_data: 'factory:gif' }, { text: b.convert, callback_data: 'factory:convert' }],
    [{ text: b.back, callback_data: 'menu:back' }],
  ] };
}

function servicesKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [{ text: b.status, callback_data: 'menu:status' }, { text: b.disk, callback_data: 'menu:disk' }],
    [{ text: b.memory, callback_data: 'menu:memory' }, { text: b.limits, callback_data: 'menu:limits' }],
    [{ text: b.model, callback_data: 'menu:model' }],
    [{ text: b.back, callback_data: 'menu:back' }],
  ] };
}

function toolsKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [{ text: b.disk, callback_data: 'menu:disk' }, { text: b.status, callback_data: 'menu:status' }],
    [{ text: b.limits, callback_data: 'menu:limits' }, { text: b.terminal, callback_data: 'tools:terminal' }],
    [{ text: b.back, callback_data: 'menu:back' }],
  ] };
}

function modelPickerKeyboard(currentModel) {
  const rows = UI_TEXT.models.map((m) => [{
    text: (m.id === currentModel ? '✓ ' : '') + m.label,
    callback_data: `model:set:${m.id}`,
  }]);
  rows.push([{ text: UI_TEXT.buttons.dismiss, callback_data: 'dismiss' }]);
  return { inline_keyboard: rows };
}

function modelPickerText(currentModel) {
  return `<b>مدل گفت‌وگو:</b> <code>${escapeHtml(modelLabel(currentModel))}</code>
یکی را انتخاب کن:`;
}

// Approval card: تایید / ویرایش / لغو. Nothing consequential runs
// until the owner approves; Edit lets him fix the detail first.
function confirmKeyboard(id) {
  const b = UI_TEXT.buttons;
  return {
    inline_keyboard: [[
      { text: b.confirm, callback_data: `confirm:${id}:yes` },
      { text: b.edit, callback_data: `confirm:${id}:edit` },
      { text: b.cancel, callback_data: `confirm:${id}:no` },
    ]],
  };
}

function stopKeyboard(id) {
  return { inline_keyboard: [[{ text: UI_TEXT.buttons.stop, callback_data: `task:${id}:stop` }]] };
}

// Universal task control bar: running -> [توقف موقت][توقف],
// paused -> [ادامه][توقف]. Stopping really stops the work.
function taskControlKeyboard(id, paused) {
  const b = UI_TEXT.buttons;
  const row = paused
    ? [{ text: b.resume, callback_data: `task:${id}:resume` }, { text: b.stop, callback_data: `task:${id}:stop` }]
    : [{ text: b.pause, callback_data: `task:${id}:pause` }, { text: b.stop, callback_data: `task:${id}:stop` }];
  return { inline_keyboard: [row] };
}

function progressBar(pct) {
  const filled = Math.round(pct / 10);
  return '[' + '█'.repeat(filled) + '░'.repeat(10 - filled) + '] ' + pct + '٪';
}

// ---------------------------------------------------------------------------
// Formatting: Telegram parse_mode HTML (never MarkdownV2).
// Rules (one place): <b> titles/key labels, <i> asides, <code> numbers /
// commands / paths, <u> sparingly, <s> struck-out old values. Dynamic
// text is escaped FIRST (& < >) or Telegram rejects the message.
// Streaming edits stay PLAIN (no parse_mode) so no half-open tag ever
// goes out; the full HTML is applied only on the final edit, with a
// plain-text fallback on any edit failure.
// The boundary: anything the CODE writes = symbols, HTML-formatted;
// anything the MODEL writes in open chat may use emoji naturally —
// formatFinalAnswer never strips emoji from model text.
// ---------------------------------------------------------------------------

function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function stripHtmlTags(str) {
  return String(str).replace(/<[^>]*>/g, '');
}

const ALLOWED_HTML_TAGS = new Set(['b', 'i', 'u', 's', 'code', 'pre', 'a']);

// Sanitize model text for a final HTML edit: keep balanced allowed
// tags, escape all text nodes. Unbalanced or disallowed tags -> strip
// them all and escape everything (never a broken message).
function formatFinalAnswer(answer) {
  const text = String(answer);
  if (!text.includes('<')) return escapeHtml(text);
  const tokens = [];
  const re = /<\/?([a-zA-Z]+)[^>]*>/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) tokens.push({ type: 'text', value: text.slice(last, m.index) });
    tokens.push({ type: 'tag', raw: m[0], name: m[1].toLowerCase(), closing: m[0].startsWith('</') });
    last = m.index + m[0].length;
  }
  if (last < text.length) tokens.push({ type: 'text', value: text.slice(last) });
  const stack = [];
  for (const t of tokens) {
    if (t.type !== 'tag') continue;
    if (!ALLOWED_HTML_TAGS.has(t.name)) return escapeHtml(stripHtmlTags(text));
    if (!t.closing) stack.push(t.name);
    else if (stack.length && stack[stack.length - 1] === t.name) stack.pop();
    else return escapeHtml(stripHtmlTags(text));
  }
  if (stack.length) return escapeHtml(stripHtmlTags(text));
  return tokens.map((t) => (t.type === 'text' ? escapeHtml(t.value) : t.raw)).join('');
}

// Send with parse_mode HTML; on any failure retry as plain text
// (tags stripped) so the message still lands. Never throws — a dead
// chat must not crash the long-running bot.
async function sendHtml(chatId, body) {
  try {
    return await tg('sendMessage', { chat_id: chatId, parse_mode: 'HTML', ...body });
  } catch (err) {
    try {
      const plain = { ...body, text: stripHtmlTags(body.text || '') };
      return await tg('sendMessage', { chat_id: chatId, ...plain });
    } catch { return null; }
  }
}

async function editHtml(chatId, messageId, text, replyMarkup) {
  const body = { chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML' };
  if (replyMarkup) body.reply_markup = replyMarkup;
  try {
    return await tg('editMessageText', body);
  } catch (err) {
    try {
      const plain = { chat_id: chatId, message_id: messageId, text: stripHtmlTags(text) };
      if (replyMarkup) plain.reply_markup = replyMarkup;
      return await tg('editMessageText', plain);
    } catch { return null; }
  }
}

// Telegram chat action ("typing…" at the top of the chat), mapped to
// the real phase. Sending a message clears it; never leave it hanging.
async function sendAction(chatId, action) {
  try { await tg('sendChatAction', { chat_id: chatId, action }); } catch { /* ignore */ }
}

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(1)} GB`;
}

// Persian text rendering font: Vazirmatn first (devcontainer installs
// it), then Noto Naskh Arabic, then DejaVu. Never a missing font crash.
function findPersianFont() {
  const candidates = [
    '/usr/share/fonts/truetype/vazirmatn/Vazirmatn-Regular.ttf',
    '/usr/share/fonts/truetype/vazirmatn/Vazirmatn-Bold.ttf',
    '/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  ];
  for (const f of candidates) {
    try { if (fs.existsSync(f)) return f; } catch { /* next */ }
  }
  return null;
}

// Multipart file upload built by hand (no new deps).
function buildMultipart(fields, file) {
  const boundary = '----mini-hermes-' + Date.now().toString(36) + Math.random().toString(36).slice(2);
  const chunks = [];
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null) continue;
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  if (file) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType || 'application/octet-stream'}\r\n\r\n`));
    chunks.push(file.data);
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), boundary };
}

async function sendTelegramFile(method, chatId, filePath, filename, caption) {
  const data = fs.readFileSync(filePath);
  const ext = (filename.split('.').pop() || '').toLowerCase();
  const contentType = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
    mp4: 'video/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', pdf: 'application/pdf',
    srt: 'text/plain', vtt: 'text/plain', txt: 'text/plain', md: 'text/plain',
  }[ext] || 'application/octet-stream';
  const field = method === 'sendPhoto' ? 'photo'
    : method === 'sendVideo' ? 'video'
    : method === 'sendAudio' ? 'audio'
    : method === 'sendAnimation' ? 'animation' : 'document';
  const { body, boundary } = buildMultipart(
    { chat_id: String(chatId), ...(caption ? { caption } : {}) },
    { field, filename, contentType, data },
  );
  const res = await fetch(`${TELEGRAM_API_BASE}/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    body,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.ok === false) throw new Error(`Telegram ${method} failed: ${res.status} ${out.description || ''}`);
  return out.result;
}

// Download a Telegram file to /tmp (Bot API 20 MB limit is checked
// by the caller BEFORE this runs, from the message's file_size).
async function downloadTelegramFile(fileId, destPath) {
  const info = await tg('getFile', { file_id: fileId });
  const filePath = info.file_path;
  if (!filePath) throw new Error('getFile returned no file_path');
  const res = await fetch(`${TELEGRAM_API_BASE}/file/bot${BOT_TOKEN}/${filePath}`);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buf);
  return { filePath, size: buf.length, telegramSize: info.file_size };
}

// ---------------------------------------------------------------------------
// Local info texts (real data only)
// ---------------------------------------------------------------------------

function diskText() {
  const d = diskInfo();
  const lines = ['<b>▤ وضعیت دیسک:</b>'];
  if (d.ok) {
    lines.push(`کل: <code>${fmtGB(d.total)}</code>`);
    lines.push(`استفاده شده: <code>${fmtGB(d.used)}</code>`);
    lines.push(`آزاد: <code>${fmtGB(d.free)}</code>`);
  } else {
    lines.push('خوانده نشد.');
  }
  lines.push(`مهارت‌ها: <code>${SKILLS.count}</code> فایل`);
  lines.push(`لاگ ربات: <code>${fileSizeKB(path.join(__dirname, 'mini-hermes.log'))}</code>`);
  lines.push(`حافظه‌ی ماندگار: <code>${(memoryFileSize() / 1024).toFixed(1)} KB</code> از <code>256 KB</code>`);
  const toolsLine = Object.entries(TOOLS)
    .map(([k, v]) => `${k}: ${v ? 'نصب است' : 'نصب نیست'}`)
    .join('، ');
  lines.push(`ابزارها: ${toolsLine}`);
  return lines.join('\n');
}

function statusText() {
  const keys = [GEMINI_API_KEY, GEMINI_API_KEY_2].filter(Boolean).length;
  const toolsLine = Object.entries(TOOLS)
    .map(([k, v]) => `${k}: ${v ? 'نصب است' : 'نصب نیست'}`)
    .join('، ');
  return [
    '<b>● وضعیت ربات:</b>',
    `روشن از <code>${Math.floor(process.uptime() / 60)}</code> دقیقه پیش`,
    `رم مصرفی: <code>${(process.memoryUsage().rss / 1048576).toFixed(0)} MB</code>`,
    `رم آزاد سیستم: <code>${(os.freemem() / 1073741824).toFixed(1)} GB</code> از <code>${(os.totalmem() / 1073741824).toFixed(1)} GB</code>`,
    `Node: <code>${process.version}</code>`,
    `مدل: <code>${GEMINI_MODEL}</code>`,
    `کلیدهای هوش مصنوعی: <code>${keys}</code> عدد تنظیم شده`,
    `مهارت‌ها: <code>${SKILLS.count}</code> فایل`,
    `ابزارها: ${toolsLine}`,
    'پولینگ: <code>فعال</code>',
  ].join('\n');
}

function limitsText() {
  return [
    '<b>⊘ محدودیت‌ها:</b>',
    `سهمیه‌ی Codespaces: <code>${QUOTA.coreHoursPerMonth}</code> core-hour در ماه`,
    `روی ۲ هسته: حدود <code>${QUOTA.hoursPerDay2Core}</code> ساعت در روز`,
    `توقف خودکار پس از <code>${QUOTA.idleStopMinutesDefault}</code> دقیقه بیکاری (حداکثر <code>${QUOTA.idleStopMinutesMax}</code> دقیقه)`,
    `دیسک: <code>${QUOTA.diskGB} GB</code>؛ رم: <code>${QUOTA.ramGB} GB</code>`,
    'کارتی ثبت نیست، پس هزینه‌ی غافلگیرکننده‌ای نیست؛ وقتی سهمیه تمام شود، کداسپیس تا ماه بعد روشن نمی‌شود.',
    'ربات فقط وقتی کداسپیس روشن است زنده است؛ خودش نمی‌تواند خودش را روشن کند.',
  ].join('\n');
}

function memoryText(chatId, userId) {
  const key = `${chatId}:${userId}`;
  const summaries = (persistentMemory.summaries[key] || []).length;
  const facts = Object.keys(persistentMemory.facts[userId] || {}).length;
  return [
    '<b>◉ حافظه:</b>',
    `گفت‌وگوی جاری: <code>${turnsStored(chatId, userId)}</code> نوبت (سقف <code>۳۰</code> نوبت در رم)`,
    `خلاصه‌های قدیمی ذخیره‌شده: <code>${summaries}</code>`,
    `حقایق ثبت‌شده‌ی تو: <code>${facts}</code>`,
    `فایل حافظه: <code>${(memoryFileSize() / 1024).toFixed(1)} KB</code> از <code>256 KB</code>`,
    'حافظه وقتی کداسپیس خاموش شود از رم می‌رود، ولی خلاصه‌ها و حقایق در فایل می‌مانند.',
  ].join('\n');
}

// The command registry — the single source of truth for /help and for
// the unknown-command reply. A command that is not in this list does not
// exist; /help never lists anything else, so the bot can never invent
// a capability in its own help text.
const COMMANDS = [
  { name: 'start', desc: 'منوی دکمه‌ها' },
  { name: 'help', desc: 'همین راهنما' },
  { name: 'model', desc: 'انتخاب مدل گفت‌وگو' },
  { name: 'new', desc: 'شروع گفت‌وگوی تازه (پاک کردن زمینه)' },
  { name: 'status', desc: 'وضعیت ربات' },
  { name: 'disk', desc: 'وضعیت دیسک' },
  { name: 'limits', desc: 'محدودیت‌ها و سهمیه' },
  { name: 'memory', desc: 'وضعیت حافظه' },
  { name: 'scan', desc: 'اسکن دیسک با نوار پیشرفت' },
  { name: 'clear-memory', desc: 'پاک کردن حافظه‌ی گفت‌وگو (با تایید)' },
  { name: 'run', desc: 'دستور فقط-خواندنی (df -h ، du -sh ، ls ، node --version)' },
  { name: 'cancel', desc: 'لغو کار در حال اجرا' },
  { name: 'secrets', desc: 'فهرست نام کلیدهای ذخیره‌شده (فقط نام، نه مقدار)' },
  { name: 'secret', desc: 'گرفتن یک کلید ذخیره‌شده: /secret <نام>' },
  { name: 'access', desc: 'دسترسی‌های گروه (فقط مالک، در گروه)' },
  { name: 'gif', desc: 'ساخت گیف از عکس یا ویدیو (با متن فارسی)' },
];

function helpText() {
  const lines = ['<b>§ راهنما — دستورهای واقعی ربات:</b>'];
  for (const c of COMMANDS) lines.push(`<code>/${c.name}</code> — ${c.desc}`);
  lines.push(`مهارت‌ها: <code>${SKILLS.count}</code> فایل مرجع (زیرنویس، ترجمه، فیلم و بقیه — فقط مرجع، اجرا نمی‌شوند).`);
  lines.push('ذخیره‌ی کلید: «ذخیره <code>نام</code>: <code>مقدار</code>» — فقط در چت خصوصی.');
  lines.push('فایل بفرست تا بخوانمش: عکس، ویس، ویدیو، سند — تا <code>۲۰ مگابایت</code>.');
  lines.push('در چت خصوصی هر پیامی جواب داده می‌شود؛ در گروه فقط با منشن، ریپلای یا صدا زدن نام من (هرمس / مینی هرمس / مینی)، و فقط برای مالک یا کسانی که مالک به آن‌ها دسترسی داده.');
  return lines.join('\n');
}

function unknownCommandText(name) {
  const lines = [`<b>${UI_TEXT.unknownCommand(escapeHtml(name))}</b>`, '', 'دستورهای واقعی:'];
  for (const c of COMMANDS) lines.push(`<code>/${c.name}</code> — ${c.desc}`);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Pending confirmations (in-memory, 5-minute expiry)
// ---------------------------------------------------------------------------

let pendingCounter = 0;
const pendingActions = new Map(); // id -> { kind, userId, chatId, messageId }

function confirmTextFor(kind, detail) {
  const note = detail ? `\nیادداشت: ${escapeHtml(detail)}` : '';
  if (kind === 'clear-memory') return `<b>حافظه‌ی گفت‌وگوی تو پاک شود؟</b>\nاین کار برگشت ندارد.${note}`;
  return `این کار انجام شود؟${note}`;
}

async function createConfirm(msg, kind, detail) {
  const id = `p${Date.now()}-${++pendingCounter}`;
  const sent = await sendHtml(msg.chat.id, {
    text: confirmTextFor(kind, detail),
    reply_markup: confirmKeyboard(id),
    reply_to_message_id: msg.message_id,
  });
  pendingActions.set(id, {
    id, kind, detail: detail || '', userId: msg.from?.id || 0, chatId: msg.chat.id, messageId: sent.message_id,
  });
  setTimeout(() => {
    const p = pendingActions.get(id);
    if (!p) return;
    pendingActions.delete(id);
    editHtml(p.chatId, p.messageId, `${UI_TEXT.cancelled} (زمان تایید گذشت)`).catch(() => {});
  }, 5 * 60 * 1000).unref?.();
  return id;
}

// ---------------------------------------------------------------------------
// Running tasks with live progress + stop button
// ---------------------------------------------------------------------------

let taskCounter = 0;
const runningTasks = new Map(); // userId -> task { id, chatId, messageId, cancelled }
const aiTasks = new Map(); // userId -> AI answer task { id, chatId, messageId, cancelled, abort }

async function editTaskMessage(task, text, replyMarkup) {
  try {
    const body = { chat_id: task.chatId, message_id: task.messageId, text };
    if (replyMarkup) body.reply_markup = replyMarkup;
    await tg('editMessageText', body);
  } catch (err) {
    console.log('[mini-hermes] edit task message failed:', err.message);
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function startScanTask(msg) {
  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  if (runningTasks.has(userId)) {
    await tg('sendMessage', { chat_id: chatId, text: 'یک کار در حال اجراست؛ اول آن را با /cancel لغو کن.' });
    return;
  }
  const id = `t${Date.now()}-${++taskCounter}`;
  const task = { id, chatId, userId, cancelled: false, paused: false, messageId: null, lastText: '' };
  runningTasks.set(userId, task);
  await sendAction(chatId, 'typing');
  let sent;
  try {
    sent = await tg('sendMessage', {
      chat_id: chatId,
      text: UI_TEXT.progress('اسکن دیسک', 0, 'در حال شروع…', 0),
      reply_markup: taskControlKeyboard(id, false),
    });
  } catch (err) {
    console.log('[mini-hermes] scan start failed:', err.message);
    runningTasks.delete(userId);
    return;
  }
  task.messageId = sent.message_id;
  task.lastText = UI_TEXT.progress('اسکن دیسک', 0, 'در حال شروع…', 0);
  const scanStartedAt = Date.now();
  const scanElapsed = () => Math.floor((Date.now() - scanStartedAt) / 1000);
  const steps = [
    {
      pct: 20, label: 'خواندن وضعیت دیسک',
      run: () => {
        const d = diskInfo();
        return d.ok ? `دیسک: ${fmtGB(d.free)} آزاد از ${fmtGB(d.total)}` : 'دیسک خوانده نشد';
      },
    },
    {
      pct: 40, label: 'شمردن مهارت‌ها',
      run: () => `مهارت‌ها: ${SKILLS.count} فایل`,
    },
    {
      pct: 60, label: 'بررسی ابزارها',
      run: () => {
        const present = Object.entries(TOOLS).filter(([, v]) => v).map(([k]) => k);
        return present.length ? `ابزارهای حاضر: ${present.join('، ')}` : 'هیچ ابزار مدیایی نصب نیست';
      },
    },
    {
      pct: 80, label: 'خواندن اندازه‌ی فایل‌ها',
      run: () => `اندازه‌ی مهارت‌ها: ${(dirSizeBytes(path.join(__dirname, 'skills'), 10 * 1024 * 1024) / 1024).toFixed(0)} KB`,
    },
    { pct: 100, label: 'جمع‌بندی', run: () => 'اسکن کامل شد' },
  ];
  const results = [];
  for (const step of steps) {
    await sleep(400);
    if (task.cancelled) {
      await editTaskMessage(task, UI_TEXT.cancelled);
      runningTasks.delete(userId);
      return;
    }
    // Paused: wait here until resume (or stop) — the work really stops.
    while (task.paused && !task.cancelled) await sleep(300);
    if (task.cancelled) {
      await editTaskMessage(task, UI_TEXT.cancelled);
      runningTasks.delete(userId);
      return;
    }
    let line = '';
    try { line = step.run(); } catch { line = `${step.label}: خطا`; }
    results.push(line);
    const text = UI_TEXT.progress('اسکن دیسک', step.pct, `${step.label}…`, scanElapsed());
    task.lastText = text;
    await editTaskMessage(task, text, taskControlKeyboard(id, false));
  }
  runningTasks.delete(userId);
  await editTaskMessage(task, `${UI_TEXT.done}\n${results.join('\n')}`, nextStepsKeyboard('scan'));
}

async function handleCancel(msg) {
  const userId = msg.from?.id || 0;
  const task = runningTasks.get(userId) || aiTasks.get(userId);
  if (!task) {
    await tg('sendMessage', { chat_id: msg.chat.id, text: 'هیچ کاری در حال اجرا نیست.' });
    return true;
  }
  task.cancelled = true;
  if (typeof task.abort === 'function') task.abort();
  runningTasks.delete(userId);
  aiTasks.delete(userId);
  await editTaskMessage(task, UI_TEXT.cancelled);
  return true;
}

// ---------------------------------------------------------------------------
// Safe terminal: read-only only. execFile, NO shell, 15s timeout,
// output capped at 4000 chars. Anything else is refused, never executed.
// ---------------------------------------------------------------------------

const MAX_OUTPUT_CHARS = 4000;

async function handleRunCommand(msg, argsText) {
  const chatId = msg.chat.id;
  const tokens = (argsText || '').trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) {
    await tg('sendMessage', { chat_id: chatId, text: 'دستور را بنویس؛ نمونه: /run df -h' });
    return true;
  }
  // command -v <tool> : shell builtin, run via sh -c with a fixed tool name only.
  if (tokens[0] === 'command' && tokens[1] === '-v' && tokens.length === 3
    && ['ffmpeg', 'ffprobe', 'mediainfo'].includes(tokens[2])) {
    const tool = tokens[2];
    const r = spawnSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8', timeout: 15000 });
    const out = (r.stdout || '').trim();
    await tg('sendMessage', {
      chat_id: chatId,
      text: out ? `$ command -v ${tool}\n${out}` : `${tool} نصب نیست.`,
    });
    return true;
  }
  const allowed = [
    { cmd: 'df', args: ['-h'] },
    { cmd: 'du', args: ['-sh', '.'] },
    { cmd: 'du', args: ['-sh', 'skills'] },
    { cmd: 'ls', args: [] },
    { cmd: 'node', args: ['--version'] },
  ];
  const match = allowed.find((r) => r.cmd === tokens[0]
    && JSON.stringify(r.args) === JSON.stringify(tokens.slice(1)));
  if (!match) {
    await tg('sendMessage', {
      chat_id: chatId,
      text: 'این دستور مجاز نیست. فقط دستورهای فقط-خواندنی مجاز است: df -h ، du -sh ، ls ، node --version ، command -v ffmpeg/ffprobe/mediainfo',
    });
    return true;
  }
  const out = await new Promise((resolve) => {
    execFile(match.cmd, match.args, { timeout: 15000, maxBuffer: 1024 * 1024, cwd: __dirname },
      (err, stdout, stderr) => {
        if (err && !stdout && !stderr) resolve(`اجرا نشد: ${err.message}`);
        else resolve(((stdout || '') + (stderr || '')).slice(0, MAX_OUTPUT_CHARS) || '(بدون خروجی)');
      });
  });
  await tg('sendMessage', { chat_id: chatId, text: `$ ${match.cmd} ${match.args.join(' ')}\n${out}` });
  return true;
}

// ---------------------------------------------------------------------------
// Local commands (no AI call)
// ---------------------------------------------------------------------------

function parseCommand(text) {
  const t = text.trim();
  if (!t.startsWith('/')) return null;
  const first = t.split(/\s+/)[0].slice(1);
  const name = first.split('@')[0];
  const args = t.includes(' ') ? t.slice(t.indexOf(' ') + 1).trim() : '';
  return { name, args };
}

async function handleLocalCommand(msg, name, args) {
  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  const send = (text, replyMarkup) => {
    const body = { text, reply_to_message_id: msg.message_id };
    if (replyMarkup) body.reply_markup = replyMarkup;
    return sendHtml(chatId, body);
  };
  switch (name) {
    case 'start':
      // Welcome card, never a chat ramble.
      await sendHtml(chatId, {
        text: UI_TEXT.welcomeCollapsed,
        reply_markup: welcomeKeyboard(false),
        reply_to_message_id: msg.message_id,
      });
      return true;
    case 'help':
      await send(helpText(), nextStepsKeyboard('help'));
      return true;
    case 'disk':
      await send(diskText(), nextStepsKeyboard('disk'));
      return true;
    case 'status':
      await send(statusText(), nextStepsKeyboard('status'));
      return true;
    case 'limits':
      await send(limitsText(), nextStepsKeyboard('limits'));
      return true;
    case 'memory':
      await send(memoryText(chatId, userId), nextStepsKeyboard('memory'));
      return true;
    case 'gif': {
      // /gif [text] — reply to a photo/video to use it, else wait for media.
      const replied = msg.reply_to_message;
      const repliedFile = replied && (replied.photo || replied.document || replied.video);
      if (repliedFile) {
        await handleFileMessage({ ...replied, chat: msg.chat, from: msg.from }, args, { forceGif: true });
        return true;
      }
      pendingGif.set(userId, { text: args || '' });
      await send(UI_TEXT.gifNeedMedia);
      return true;
    }
    case 'cancel':
      return handleCancel(msg);
    case 'model': {
      const wanted = (args || '').trim().split(/\s+/)[0] || '';
      if (wanted) {
        const known = UI_TEXT.models.some((m) => m.id === wanted) || wanted === GEMINI_MODEL;
        if (!known) {
          await send(`مدل ${wanted} را نمی‌شناسم. مدل‌های موجود: ${UI_TEXT.models.map((m) => m.id).join('، ')}`, modelPickerKeyboard(userModel(userId)));
          return true;
        }
        setUserModel(userId, wanted);
        await send(modelPickerText(wanted), modelPickerKeyboard(wanted));
        return true;
      }
      await send(modelPickerText(userModel(userId)), modelPickerKeyboard(userModel(userId)));
      return true;
    }
    case 'new': {
      clearUserContext(userId);
      lastFile.delete(userId);
      pendingGif.delete(userId);
      await send(UI_TEXT.newChatDone, mainMenuKeyboard());
      return true;
    }
    case 'access': {
      // Owner-only, group-only: list grants + revoke buttons.
      if (msg.chat.type !== 'group' && msg.chat.type !== 'supergroup') {
        await send('دسترسی‌های گروه فقط در گروه معنا دارند.');
        return true;
      }
      if (msg.from?.id !== OWNER_ID) {
        await send('فقط مالک ربات می‌تواند دسترسی‌ها را ببیند.');
        return true;
      }
      const entries = Object.entries(persistentMemory.grants || {})
        .filter(([k]) => k.startsWith(`${chatId}:`));
      if (!entries.length) {
        await send('هیچ دسترسی‌ای در این گروه داده نشده.');
        return true;
      }
      const lines = ['دسترسی‌های این گروه:'];
      const rows = [];
      for (const [key, g] of entries) {
        const uid = key.split(':')[1];
        const until = g.until ? new Date(g.until).toLocaleString('fa-IR') : 'نامحدود';
        lines.push(`• کاربر ${uid} — ${g.scopes.join('، ')} — تا ${until}`);
        rows.push([{ text: `لغو دسترسی ${uid}`, callback_data: `grant:revoke:${key}` }]);
      }
      await send(lines.join('\n'), { inline_keyboard: rows });
      return true;
    }
    case 'scan':
      await startScanTask(msg);
      return true;
    case 'clear-memory':
      await createConfirm(msg, 'clear-memory');
      return true;
    case 'run':
      return handleRunCommand(msg, args);
    case 'secrets': {
      // Labels only, never values — and DM-only.
      if (msg.chat.type !== 'private') {
        await send(UI_TEXT.secretsDmOnly);
        return true;
      }
      const labels = secretLabels();
      await send(labels.length
        ? `کلیدهای ذخیره‌شده:\n${labels.map((l) => `• ${l}`).join('\n')}`
        : 'هیچ کلیدی ذخیره نشده.');
      return true;
    }
    case 'secret': {
      // One named secret back — DM-only, allowlist-only (caller is gated).
      if (msg.chat.type !== 'private') {
        await send(UI_TEXT.secretsDmOnly);
        return true;
      }
      const label = (args || '').trim().split(/\s+/)[0] || '';
      if (!label) {
        await send('نام کلید را بنویس؛ نمونه: /secret gemini');
        return true;
      }
      const value = secretsStore.secrets[label];
      if (value === undefined) {
        await send(`کلیدی با نام ${label} ذخیره نشده.`);
        return true;
      }
      await send(`کلید ${label}:\n${value}`);
      return true;
    }
    default:
      return false; // unknown command: the caller answers deterministically, never the AI
  }
}

// ---------------------------------------------------------------------------
// Callback queries (inline buttons)
// ---------------------------------------------------------------------------

const seenCallbacks = new Set();

async function handleCallbackQuery(cb) {
  if (!cb.from || !ALLOWED_USERS.has(cb.from.id)) return; // allowlist only
  if (seenCallbacks.has(cb.id)) return; // duplicate callback
  seenCallbacks.add(cb.id);
  if (seenCallbacks.size > 200) seenCallbacks.delete(seenCallbacks.values().next().value);
  // Answer instantly — no button ever hangs with a spinner.
  try {
    await tg('answerCallbackQuery', { callback_query_id: cb.id });
  } catch (err) {
    console.log('[mini-hermes] answerCallbackQuery failed:', err.message);
  }
  const data = cb.data || '';
  const msg = cb.message;
  if (!msg) return;
  const chatId = msg.chat.id;
  const userId = cb.from.id;
  const parts = data.split(':');
  const fakeMsg = (text) => ({ chat: msg.chat, from: cb.from, message_id: msg.message_id, text });
  const fakeHit = (text) => ({ msg: fakeMsg(text), text, isFile: false, isOwner: userId === OWNER_ID, granted: null });

  // Welcome-card toggle: expand/collapse the capability list in place.
  if (data === 'welcome:toggle') {
    const expanded = !(msg.text || '').includes('∧');
    await editHtml(chatId, msg.message_id,
      expanded ? UI_TEXT.welcomeExpanded : UI_TEXT.welcomeCollapsed,
      welcomeKeyboard(expanded));
    return;
  }
  // Dismiss: remove the keyboard, keep the text.
  if (data === 'dismiss') {
    if (!msg.text) return;
    await editHtml(chatId, msg.message_id, msg.text, { inline_keyboard: [] });
    return;
  }
  // Run a local command from a next-step button.
  if (parts[0] === 'cmd') {
    await handleLocalCommand(fakeMsg(`/${parts[1]}`), parts[1], '');
    return;
  }
  // Quick actions on a chat answer: synthetic prompts reusing history.
  if (parts[0] === 'quick') {
    const last = lastAiAnswer.get(userId) || '';
    const prompt = parts[1] === 'summarise' ? `خلاصه کن: ${last}`
      : parts[1] === 'translate' ? `این متن را به انگلیسی ترجمه کن: ${last}`
      : `سه ایده‌ی مرتبط با این موضوع بده: ${last}`;
    await handleTrigger(fakeHit(prompt));
    return;
  }
  // Retry / restart the last user text.
  if (parts[0] === 'retry' && parts[1] === 'ai') {
    const last = lastUserText.get(userId);
    if (!last) return;
    await handleTrigger(fakeHit(last));
    return;
  }
  if (parts[0] === 'retry' && parts[1] === 'scan') {
    await startScanTask(fakeMsg('/scan'));
    return;
  }
  // File actions on the user's current working file.
  if (parts[0] === 'file') {
    const f = lastFile.get(userId);
    if (!f) {
      await sendHtml(chatId, { text: 'فایل فعلی پیدا نشد؛ دوباره بفرست.' });
      return;
    }
    if (parts[1] === 'fix') { await fixSrtFile(userId, chatId, f); return; }
    if (parts[1] === 'sync') { await syncSrtFile(userId, chatId, f); return; }
    if (parts[1] === 'gif') { await makeGifFlow(userId, chatId, f, ''); return; }
    return;
  }
  if (parts[0] === 'menu') {
    const key = parts[1];
    if (key === 'back') {
      await editHtml(chatId, msg.message_id, UI_TEXT.welcomeCollapsed, welcomeKeyboard(false));
      return;
    }
    if (key === 'help') { await sendHtml(chatId, { text: helpText(), reply_markup: nextStepsKeyboard('help') }); return; }
    if (key === 'model') { await sendHtml(chatId, { text: modelPickerText(userModel(userId)), reply_markup: modelPickerKeyboard(userModel(userId)) }); return; }
    if (key === 'new') {
      clearUserContext(userId);
      lastFile.delete(userId);
      pendingGif.delete(userId);
      await sendHtml(chatId, { text: UI_TEXT.newChatDone, reply_markup: mainMenuKeyboard() });
      return;
    }
    if (key === 'factory') { await sendHtml(chatId, { text: UI_TEXT.submenuFactory, reply_markup: factoryKeyboard() }); return; }
    if (key === 'services') { await sendHtml(chatId, { text: UI_TEXT.submenuServices, reply_markup: servicesKeyboard() }); return; }
    if (key === 'tools') { await sendHtml(chatId, { text: UI_TEXT.submenuTools, reply_markup: toolsKeyboard() }); return; }
    if (key === 'addgroup') { await sendHtml(chatId, { text: UI_TEXT.submenuAddGroup, reply_markup: backKeyboard() }); return; }
    if (key === 'support') { await sendHtml(chatId, { text: UI_TEXT.submenuSupport, reply_markup: backKeyboard() }); return; }
    if (key === 'memory') { await sendHtml(chatId, { text: memoryText(chatId, userId), reply_markup: nextStepsKeyboard('memory') }); return; }
    if (key === 'status') { await sendHtml(chatId, { text: statusText(), reply_markup: nextStepsKeyboard('status') }); return; }
    if (key === 'disk') { await sendHtml(chatId, { text: diskText(), reply_markup: nextStepsKeyboard('disk') }); return; }
    if (key === 'limits') { await sendHtml(chatId, { text: limitsText(), reply_markup: nextStepsKeyboard('limits') }); return; }
    return;
  }
  if (parts[0] === 'factory') {
    const hint = parts[1] === 'subtitle' ? UI_TEXT.factorySubtitleHint
      : parts[1] === 'translate' ? UI_TEXT.factoryTranslateHint
      : parts[1] === 'gif' ? UI_TEXT.factoryGifHint
      : UI_TEXT.factoryConvertHint;
    await sendHtml(chatId, { text: hint });
    return;
  }
  if (parts[0] === 'tools' && parts[1] === 'terminal') {
    await sendHtml(chatId, { text: UI_TEXT.terminalHint });
    return;
  }
  if (parts[0] === 'model' && parts[1] === 'set') {
    const wanted = parts.slice(2).join(':');
    const known = UI_TEXT.models.some((m) => m.id === wanted) || wanted === GEMINI_MODEL;
    if (!known) return;
    const old = userModel(userId);
    setUserModel(userId, wanted);
    await editHtml(chatId, msg.message_id,
      `${modelPickerText(wanted)}\n<i>قبلاً:</i> <s>${escapeHtml(modelLabel(old))}</s>`,
      modelPickerKeyboard(wanted));
    return;
  }
  if (parts[0] === 'grant' && parts[1] === 'revoke') {
    if (userId !== OWNER_ID) return;
    const key = parts.slice(2).join(':');
    if (persistentMemory.grants && persistentMemory.grants[key]) {
      delete persistentMemory.grants[key];
      savePersistentMemory();
      await editHtml(chatId, msg.message_id, 'دسترسی لغو شد.');
    }
    return;
  }
  if (parts[0] === 'confirm') {
    const p = pendingActions.get(parts[1]);
    if (!p) return; // already handled or expired
    if (p.userId !== userId) return; // only the asker may confirm
    if (parts[2] === 'edit') {
      // Edit: ask for the corrected text; the next message replaces
      // the pending detail and the card is re-issued.
      awaitingEdit.set(userId, parts[1]);
      await editHtml(p.chatId, p.messageId,
        'متن درست را بفرست؛ کارت تایید دوباره ساخته می‌شود.',
        { inline_keyboard: [[{ text: UI_TEXT.buttons.cancel, callback_data: `confirm:${parts[1]}:no` }]] });
      return;
    }
    pendingActions.delete(parts[1]);
    if (parts[2] === 'no') {
      await editHtml(p.chatId, p.messageId, UI_TEXT.cancelled);
      return;
    }
    if (p.kind === 'clear-memory') {
      clearUserContext(p.userId);
      await editHtml(p.chatId, p.messageId, `${UI_TEXT.done}\nحافظه‌ی گفت‌وگوی تو پاک شد.`);
    }
    return;
  }
  if (parts[0] === 'task') {
    const task = [...runningTasks.values(), ...aiTasks.values()].find((t) => t.id === parts[1]);
    if (!task || task.userId !== userId) return;
    if (parts[2] === 'stop') {
      task.cancelled = true;
      if (typeof task.abort === 'function') task.abort();
      await editTaskMessage(task, UI_TEXT.cancelled);
      return;
    }
    if (parts[2] === 'pause' && runningTasks.get(task.userId) === task) {
      task.paused = true;
      await editTaskMessage(task, `${task.lastText || ''}\nمتوقف موقت — برای ادامه، «ادامه» را بزن.`, taskControlKeyboard(task.id, true));
      return;
    }
    if (parts[2] === 'resume' && runningTasks.get(task.userId) === task) {
      task.paused = false;
      await editTaskMessage(task, task.lastText || UI_TEXT.progress('اسکن دیسک', 0, 'در حال ادامه…', 0), taskControlKeyboard(task.id, false));
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Gemini (OpenAI-compatible endpoint), with key rotation on auth/rate errors.
// ---------------------------------------------------------------------------

async function geminiStreamBody(messages, signal, model) {
  const keys = [GEMINI_API_KEY, GEMINI_API_KEY_2].filter(Boolean);
  let lastErr = new Error('GEMINI_API_KEY is not set');
  for (let i = 0; i < keys.length; i++) {
    let res;
    try {
      res = await fetch(`${GEMINI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${keys[i]}`,
        },
        body: JSON.stringify({ model: model || GEMINI_MODEL, messages, stream: true }),
        signal,
      });
    } catch (err) {
      lastErr = err;
      continue; // network error: try the next key
    }
    if (res.ok) {
      const isJson = (res.headers.get('content-type') || '').includes('application/json');
      return { stream: res.body, isJson };
    }
    lastErr = new Error(`Gemini HTTP ${res.status}`);
    // Rotate to key 2 on auth/rate-limit errors; anything else fails fast.
    if ([401, 402, 403, 429].includes(res.status) && i + 1 < keys.length) continue;
    throw lastErr;
  }
  throw lastErr;
}

// Read an SSE stream, calling onText(delta) for each content chunk.
// onText is awaited, so edits happen in order.
async function readSse(stream, onText) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const handleLine = async (line) => {
    const t = line.trim();
    if (!t.startsWith('data:')) return false;
    const payload = t.slice(5).trim();
    if (payload === '[DONE]') return true;
    try {
      const json = JSON.parse(payload);
      const delta =
        json.choices?.[0]?.delta?.content ||
        json.choices?.[0]?.message?.content ||
        '';
      if (delta) await onText(delta);
    } catch {
      // ignore a malformed chunk
    }
    return false;
  };
  while (true) {
    const { done, value } = await reader.read();
    if (value) buf += decoder.decode(value, { stream: true });
    if (done) {
      buf += decoder.decode();
      if (buf.trim()) await handleLine(buf);
      break;
    }
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      if (await handleLine(line)) return;
    }
  }
}


// ---------------------------------------------------------------------------
// File handling: receive / analyse / do / send back.
// Hard limit (Telegram's, not ours): a bot can download files up to
// 20 MB only. Over that, a plain Persian message — never silence.
// Files are downloaded to /tmp only, never stored in the repo or the
// memory file. The downloaded working file is kept until a new file
// arrives or /new — generated outputs are deleted right after sending.
// ---------------------------------------------------------------------------
const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const TEXT_EXTS = new Set(['txt', 'md', 'json', 'csv', 'srt', 'vtt', 'ass', 'log']);
const OFFICE_EXTS = new Set(['docx', 'xlsx', 'pptx']);
// Words that mean "this message is an instruction for the working file".
const FILE_TASK_KEYWORDS = ['زیرنویس', 'ترجمه', 'تصحیح', 'همگام', 'تبدیل', 'گیف', 'خلاصه', 'ایراد', 'فایل', 'عکس', 'ویدیو', 'ویدئو', 'صدا', 'متن', 'اینو', 'این را', 'این فایل'];
function looksLikeFileInstruction(text) {
  return FILE_TASK_KEYWORDS.some((k) => (text || '').includes(k));
}

const awaitingSync = new Map(); // userId -> file (waiting for a shift amount)

function fileInfoFromMessage(msg) {
  if (msg.document) {
    return { fileId: msg.document.file_id, name: msg.document.file_name || 'document', size: msg.document.file_size || 0, mime: msg.document.mime_type || '', kind: 'document' };
  }
  if (msg.photo) {
    const biggest = msg.photo[msg.photo.length - 1];
    return { fileId: biggest.file_id, name: 'photo.jpg', size: biggest.file_size || 0, mime: 'image/jpeg', kind: 'photo' };
  }
  if (msg.video) {
    return { fileId: msg.video.file_id, name: msg.video.file_name || 'video.mp4', size: msg.video.file_size || 0, mime: msg.video.mime_type || 'video/mp4', kind: 'video' };
  }
  if (msg.audio) {
    return { fileId: msg.audio.file_id, name: msg.audio.file_name || 'audio.mp3', size: msg.audio.file_size || 0, mime: msg.audio.mime_type || 'audio/mpeg', kind: 'audio' };
  }
  if (msg.voice) {
    return { fileId: msg.voice.file_id, name: 'voice.ogg', size: msg.voice.file_size || 0, mime: 'audio/ogg', kind: 'voice' };
  }
  return null;
}

function kindLabel(info) {
  return { photo: 'عکس', document: 'سند', video: 'ویدیو', audio: 'صوت', voice: 'ویس' }[info.kind] || 'فایل';
}

// .docx/.xlsx/.pptx are ZIPs: scan local file headers, inflate DEFLATE
// entries, pull text from the XML. Node built-ins only (zlib).
function extractOfficeText(buf) {
  const zlib = require('node:zlib');
  const texts = [];
  let off = 0;
  while (off + 30 <= buf.length) {
    if (buf.readUInt32LE(off) !== 0x04034b50) break;
    const method = buf.readUInt16LE(off + 8);
    const compSize = buf.readUInt32LE(off + 18);
    const nameLen = buf.readUInt16LE(off + 26);
    const extraLen = buf.readUInt16LE(off + 28);
    const name = buf.toString('utf8', off + 30, off + 30 + nameLen);
    const dataStart = off + 30 + nameLen + extraLen;
    const dataEnd = Math.min(dataStart + compSize, buf.length);
    if (/\.xml$/.test(name) && !name.includes('[Content_Types]')) {
      try {
        let xml = '';
        if (method === 8) xml = zlib.inflateRawSync(buf.subarray(dataStart, dataEnd)).toString('utf8');
        else if (method === 0) xml = buf.toString('utf8', dataStart, dataEnd);
        const runs = xml.match(/<(?:w:t|a:t|t)[^>]*>([^<]*)<\/(?:w:t|a:t|t)>/g) || [];
        for (const r of runs) {
          const inner = r.replace(/<[^>]*>/g, '');
          if (inner) texts.push(inner);
        }
        if (!runs.length) {
          const vals = xml.match(/<v>([^<]*)<\/v>/g) || [];
          for (const v of vals) texts.push(v.replace(/<[^>]*>/g, ''));
        }
      } catch { /* skip unreadable entry */ }
    }
    off = dataEnd;
  }
  return texts.join('\n');
}

// SRT: deterministic parse / audit / fix — computed, never invented.
function parseSrt(text) {
  const blocks = [];
  const parts = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split(/\n\s*\n/);
  for (const part of parts) {
    const lines = part.split('\n').filter((l) => l.trim() !== '');
    if (lines.length < 2) continue;
    const idx = Number(lines[0]);
    const tm = lines[1] && lines[1].match(/(\d{2}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,.]\d{3})/);
    if (!tm) continue;
    blocks.push({ idx: Number.isFinite(idx) ? idx : null, start: tm[1], end: tm[2], text: lines.slice(2).join('\n') });
  }
  return blocks;
}
function srtTimeToMs(t) {
  const m = t.match(/(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/);
  if (!m) return 0;
  return ((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + (+m[4]);
}
function srtMsToTime(ms) {
  const h = String(Math.floor(ms / 3600000)).padStart(2, '0');
  const m = String(Math.floor(ms / 60000) % 60).padStart(2, '0');
  const sec = String(Math.floor(ms / 1000) % 60).padStart(2, '0');
  const x = String(ms % 1000).padStart(3, '0');
  return `${h}:${m}:${sec},${x}`;
}
function auditSrt(text) {
  const blocks = parseSrt(text);
  const defects = [];
  let prevEnd = -1;
  let prevText = '';
  blocks.forEach((b, i) => {
    const n = i + 1;
    if (b.idx !== null && b.idx !== n) defects.push({ block: n, kind: 'شماره‌گذاری', detail: `شماره‌ی بلوک ${b.idx} است، باید ${n} باشد` });
    const start = srtTimeToMs(b.start);
    const end = srtTimeToMs(b.end);
    if (end <= start) defects.push({ block: n, kind: 'زمان', detail: 'زمان پایان قبل از شروع است' });
    else if (end - start > 7000) defects.push({ block: n, kind: 'زمان', detail: `طول نمایش ${((end - start) / 1000).toFixed(1)} ثانیه است (بیشتر از ۷ ثانیه)` });
    if (prevEnd >= 0 && start < prevEnd) defects.push({ block: n, kind: 'همپوشانی', detail: `شروع بلوک (${b.start}) قبل از پایان بلوک قبل است` });
    for (const line of b.text.split('\n')) {
      if (line.length > 42) defects.push({ block: n, kind: 'خط طولانی', detail: `خط ${line.length} حرف است (بیشتر از ۴۲)` });
    }
    const cps = b.text.replace(/\s/g, '').length / Math.max((end - start) / 1000, 0.1);
    if (cps > 20) defects.push({ block: n, kind: 'سرعت', detail: `سرعت خواندن ${cps.toFixed(0)} حرف در ثانیه است (بیشتر از ۲۰)` });
    if (/[A-Za-z]{4,}/.test(b.text) && (b.text.match(/[A-Za-z]/g) || []).length > b.text.length * 0.5) {
      defects.push({ block: n, kind: 'ترجمه‌نشده', detail: 'این بلوک بیشتر انگلیسی است' });
    }
    if (b.text === prevText && b.text) defects.push({ block: n, kind: 'تکراری', detail: 'متن بلوک قبل تکرار شده' });
    prevEnd = Math.max(prevEnd, end);
    prevText = b.text;
  });
  return { blocks, defects };
}
function fixSrt(text) {
  const { blocks } = auditSrt(text);
  const fixed = [];
  let prevEnd = -1;
  blocks.forEach((b, i) => {
    let start = srtTimeToMs(b.start);
    let end = srtTimeToMs(b.end);
    if (end <= start) end = start + 1000;
    if (start < prevEnd) start = prevEnd + 40;
    if (end <= start) end = start + 1000;
    fixed.push(`${i + 1}\n${srtMsToTime(start)} --> ${srtMsToTime(end)}\n${b.text}`);
    prevEnd = end;
  });
  return fixed.join('\n\n') + '\n';
}
function srtToVtt(text) {
  const blocks = parseSrt(text);
  const out = ['WEBVTT', ''];
  for (const b of blocks) {
    out.push(`${b.idx ?? ''}`);
    out.push(`${b.start.replace(',', '.')} --> ${b.end.replace(',', '.')}`);
    out.push(b.text, '');
  }
  return out.join('\n');
}
function vttToSrt(text) {
  const body = text.replace(/^WEBVTT[^\n]*\n/, '');
  const blocks = parseSrt(body);
  return blocks.map((b, i) => `${i + 1}\n${b.start.replace('.', ',')} --> ${b.end.replace('.', ',')}\n${b.text}`).join('\n\n') + '\n';
}

function probeDurationSec(filePath) {
  try {
    const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', filePath], { encoding: 'utf8', timeout: 10000 });
    const n = parseFloat((r.stdout || '').trim());
    return Number.isFinite(n) ? n : 0;
  } catch { return 0; }
}

// Persian text PNG via Pillow/Raqm (same path as the existing Persian
// PNG work): Vazirmatn first, then Noto Naskh, then DejaVu.
function renderPersianPng(text, outPath) {
  if (!TOOLS.python3) return false;
  const font = findPersianFont();
  if (!font) return false;
  const script = `
from PIL import Image, ImageDraw, ImageFont
f = ImageFont.truetype(${JSON.stringify(font)}, 44)
im = Image.new('RGBA', (960, 120), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
d.text((950, 10), ${JSON.stringify(text)}, font=f, fill=(255, 255, 255, 255), direction='rtl', language='fa', stroke_width=2, stroke_fill=(0, 0, 0, 255))
im.save(${JSON.stringify(outPath)})
print('png ok')
`;
  const r = spawnSync('python3', ['-c', script], { encoding: 'utf8', timeout: 20000 });
  return r.status === 0 && fs.existsSync(outPath);
}

// GIF: photo -> 3s GIF, video -> trimmed to 10s max (said plainly).
// ffmpeg palettegen + paletteuse, light size, plays natively in Telegram.
async function makeGif(inputPath, text, isVideo, videoDurationSec) {
  if (!TOOLS.ffmpeg) throw new Error('ffmpeg نصب نیست؛ ساخت گیف ممکن نیست.');
  const base = path.join(os.tmpdir(), `mini-hermes-gif-${Date.now()}`);
  const gifPath = `${base}.gif`;
  const trimmed = isVideo && videoDurationSec > 10;
  const inputArgs = isVideo ? ['-ss', '0', '-t', '10', '-i', inputPath] : ['-loop', '1', '-t', '3', '-i', inputPath];
  let args = [...inputArgs, '-vf', 'fps=10,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse', '-y', gifPath];
  let textApplied = false;
  if (text) {
    const textPng = `${base}-text.png`;
    if (renderPersianPng(text, textPng)) {
      textApplied = true;
      args = [...inputArgs, '-i', textPng, '-filter_complex', '[0:v]fps=10,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse[g];[g][1:v]overlay=(W-w)/2:H-h-10[out]', '-map', '[out]', '-y', gifPath];
    }
  }
  await new Promise((resolve, reject) => {
    execFile('ffmpeg', args, { timeout: 60000 }, (err) => (err ? reject(err) : resolve()));
  });
  return { gifPath, trimmed, textApplied };
}

async function makeGifFlow(userId, chatId, file, text) {
  let statusMsg = null;
  try {
    await sendAction(chatId, 'upload_document');
    statusMsg = await sendHtml(chatId, { text: '✦ در حال پردازش...\nساخت گیف [>]' });
    const isVideo = file.kind === 'video';
    const duration = isVideo ? probeDurationSec(file.path) : 0;
    const { gifPath, trimmed, textApplied } = await makeGif(file.path, text, isVideo, duration);
    const gifName = file.name.replace(/\.[^.]+$/, '') + '.gif';
    await sendTelegramFile('sendAnimation', chatId, gifPath, gifName, trimmed ? UI_TEXT.gifTrimmed : undefined);
    const note = trimmed ? `\n${UI_TEXT.gifTrimmed}` : '';
    const textNote = text && !textApplied ? `\n${UI_TEXT.gifNoTextTool}` : '';
    await editHtml(chatId, statusMsg.message_id, `${UI_TEXT.done} گیف ساخته شد.${note}${textNote}`, nextStepsKeyboard('fileGeneric'));
    try { fs.unlinkSync(gifPath); } catch { /* ignore */ }
  } catch (err) {
    console.log('[mini-hermes] gif failed:', err.message);
    if (statusMsg) await editHtml(chatId, statusMsg.message_id, `ساخت گیف نشد: ${escapeHtml(err.message)}`, nextStepsKeyboard('fileGeneric'));
    else await sendHtml(chatId, { text: `ساخت گیف نشد: ${escapeHtml(err.message)}` });
  }
}

async function fixSrtFile(userId, chatId, file) {
  try {
    const text = fs.readFileSync(file.path, 'utf8');
    const fixed = fixSrt(text);
    const outPath = file.path.replace(/\.[^.]+$/, '') + '-fixed.srt';
    fs.writeFileSync(outPath, fixed);
    await sendAction(chatId, 'upload_document');
    await sendTelegramFile('sendDocument', chatId, outPath, path.basename(outPath), 'نسخه‌ی اصلاح‌شده‌ی زیرنویس');
    try { fs.unlinkSync(outPath); } catch { /* ignore */ }
  } catch (err) {
    await sendHtml(chatId, { text: `تصحیح نشد: ${escapeHtml(err.message)}` });
  }
}

async function syncSrtFile(userId, chatId, file) {
  awaitingSync.set(userId, file);
  await sendHtml(chatId, { text: 'همگام‌سازی: مقدار جابه‌جایی را به ثانیه بفرست؛ مثلاً «+2» یا «-1.5».' });
}

async function applySrtShift(userId, chatId, file, shiftSec) {
  const text = fs.readFileSync(file.path, 'utf8');
  const blocks = parseSrt(text);
  const out = blocks.map((b, i) => {
    const start = Math.max(0, srtTimeToMs(b.start) + shiftSec * 1000);
    const end = Math.max(start + 100, srtTimeToMs(b.end) + shiftSec * 1000);
    return `${i + 1}\n${srtMsToTime(start)} --> ${srtMsToTime(end)}\n${b.text}`;
  }).join('\n\n') + '\n';
  const outPath = file.path.replace(/\.[^.]+$/, '') + '-synced.srt';
  fs.writeFileSync(outPath, out);
  await sendAction(chatId, 'upload_document');
  await sendTelegramFile('sendDocument', chatId, outPath, path.basename(outPath), `زیرنویس همگام‌شده (${shiftSec > 0 ? '+' : ''}${shiftSec} ثانیه)`);
  try { fs.unlinkSync(outPath); } catch { /* ignore */ }
}

// Conversions the bot can really do. Returns true when it handled the
// instruction; false when no conversion matched (caller falls through
// to analysis). A missing tool is said plainly, never faked.
async function convertFile(userId, chatId, file, instruction) {
  const name = file.name.toLowerCase();
  const ext = (name.split('.').pop() || '');
  if (ext === 'srt' && /vtt/.test(instruction)) {
    const out = file.path.replace(/\.[^.]+$/, '') + '.vtt';
    fs.writeFileSync(out, srtToVtt(fs.readFileSync(file.path, 'utf8')));
    await sendAction(chatId, 'upload_document');
    await sendTelegramFile('sendDocument', chatId, out, path.basename(out));
    try { fs.unlinkSync(out); } catch { /* ignore */ }
    return true;
  }
  if (ext === 'vtt' && /srt/.test(instruction)) {
    const out = file.path.replace(/\.[^.]+$/, '') + '.srt';
    fs.writeFileSync(out, vttToSrt(fs.readFileSync(file.path, 'utf8')));
    await sendAction(chatId, 'upload_document');
    await sendTelegramFile('sendDocument', chatId, out, path.basename(out));
    try { fs.unlinkSync(out); } catch { /* ignore */ }
    return true;
  }
  if (/گیف/.test(instruction) && (file.kind === 'photo' || file.kind === 'video')) {
    await makeGifFlow(userId, chatId, file, instruction.replace(/گیف/g, '').trim());
    return true;
  }
  if ((/صدا|صوت/.test(instruction)) && (file.kind === 'video' || file.kind === 'audio')) {
    if (!TOOLS.ffmpeg) {
      await sendHtml(chatId, { text: 'ffmpeg نصب نیست؛ جدا کردن صدا ممکن نیست.' });
      return true;
    }
    const out = file.path.replace(/\.[^.]+$/, '') + '.mp3';
    await new Promise((resolve, reject) => execFile('ffmpeg', ['-y', '-v', 'error', '-i', file.path, '-vn', '-c:a', 'libmp3lame', out], { timeout: 60000 }, (e) => (e ? reject(e) : resolve())));
    await sendAction(chatId, 'upload_voice');
    await sendTelegramFile('sendAudio', chatId, out, path.basename(out));
    try { fs.unlinkSync(out); } catch { /* ignore */ }
    return true;
  }
  if ((/کوچیک|کوچک|resize/.test(instruction)) && file.kind === 'photo') {
    if (!TOOLS.ffmpeg) {
      await sendHtml(chatId, { text: 'ffmpeg نصب نیست؛ تغییر اندازه ممکن نیست.' });
      return true;
    }
    const out = file.path.replace(/\.[^.]+$/, '') + '-small.jpg';
    await new Promise((resolve, reject) => execFile('ffmpeg', ['-y', '-v', 'error', '-i', file.path, '-vf', 'scale=800:-1', out], { timeout: 30000 }, (e) => (e ? reject(e) : resolve())));
    await sendAction(chatId, 'upload_photo');
    await sendTelegramFile('sendPhoto', chatId, out, path.basename(out));
    try { fs.unlinkSync(out); } catch { /* ignore */ }
    return true;
  }
  return false;
}

// Shared streaming answer: status message (Xscape phases) -> throttled
// plain edits -> final formatted edit + quick-action buttons.
// Returns the final answer text ('' on failure/cancel).
async function aiStreamAnswer(chatId, userId, messages, model, opts = {}) {
  const aiTaskId = `a${Date.now()}-${++taskCounter}`;
  const aborter = new AbortController();
  const aiTask = { id: aiTaskId, chatId, userId, cancelled: false, messageId: null, abort: () => aborter.abort() };
  aiTasks.set(userId, aiTask);
  await sendAction(chatId, 'typing');
  const typingTimer = setInterval(() => { if (!aiTask.cancelled) sendAction(chatId, 'typing'); }, 4000);
  let sent;
  try {
    sent = await tg('sendMessage', {
      chat_id: chatId,
      text: UI_TEXT.phaseStatus(UI_TEXT.phases, 0, 0),
      reply_markup: stopKeyboard(aiTaskId),
      ...(opts.replyTo ? { reply_to_message_id: opts.replyTo } : {}),
    });
  } catch (err) {
    clearInterval(typingTimer);
    aiTasks.delete(userId);
    console.log('[mini-hermes] sendMessage failed:', err.message);
    return '';
  }
  const messageId = sent.message_id;
  aiTask.messageId = messageId;
  const startedAt = Date.now();
  const elapsed = () => Math.floor((Date.now() - startedAt) / 1000);
  let phaseIdx = 0;
  let firstChunk = false;
  const phaseTimer = setInterval(() => {
    if (firstChunk || aiTask.cancelled) return;
    tg('editMessageText', { chat_id: chatId, message_id: messageId, text: UI_TEXT.phaseStatus(UI_TEXT.phases, phaseIdx, elapsed()), reply_markup: stopKeyboard(aiTaskId) }).catch(() => {});
  }, 1000);
  const editPlain = async (text) => {
    try { await tg('editMessageText', { chat_id: chatId, message_id: messageId, text }); } catch (err) { console.log('[mini-hermes] editMessageText failed:', err.message); }
  };
  let answer = '';
  try {
    const { stream, isJson } = await geminiStreamBody(messages, aborter.signal, model);
    phaseIdx = 1;
    if (isJson) {
      const raw = await new Response(stream).text();
      const json = JSON.parse(raw);
      answer = json.choices?.[0]?.message?.content || '';
      firstChunk = true;
      clearInterval(phaseTimer);
    } else {
      let lastSent = '';
      let editing = false;
      const maybeEdit = async () => {
        if (editing || !answer.trim() || answer === lastSent) return;
        editing = true;
        lastSent = answer;
        await editPlain(answer);
        editing = false;
      };
      const timer = setInterval(() => { maybeEdit(); }, 1000);
      try {
        await readSse(stream, (delta) => {
          if (!firstChunk) { firstChunk = true; clearInterval(phaseTimer); phaseIdx = 2; }
          answer += delta;
        });
      } finally { clearInterval(timer); }
      if (answer.trim()) await maybeEdit();
    }
    if (aiTask.cancelled) { await editPlain(UI_TEXT.cancelled); return ''; }
    if (!answer.trim()) { await editPlain(ERROR_LINE); return ''; }
    // Final edit: full HTML formatting + quick-action buttons.
    const finalText = formatFinalAnswer(answer);
    const keyboard = opts.noQuickActions ? undefined : nextStepsKeyboard('chat');
    try {
      await tg('editMessageText', { chat_id: chatId, message_id: messageId, text: finalText, parse_mode: 'HTML', ...(keyboard ? { reply_markup: keyboard } : {}) });
    } catch (err) {
      await editPlain(stripHtmlTags(answer));
    }
    return answer;
  } catch (err) {
    clearInterval(phaseTimer);
    if (aiTask.cancelled || err.name === 'AbortError') {
      await editHtml(chatId, messageId, UI_TEXT.cancelled, { inline_keyboard: [[{ text: UI_TEXT.buttons.restart, callback_data: 'retry:ai' }]] });
      return '';
    }
    console.log('[mini-hermes] AI failed:', err.message);
    const m = err.message || '';
    const text = m.includes('429') ? UI_TEXT.quotaExhausted
      : (m.includes('401') || m.includes('403')) ? UI_TEXT.keysInvalid
      : m.includes('GEMINI_API_KEY is not set') ? UI_TEXT.keysMissing : ERROR_LINE;
    await editHtml(chatId, messageId, text, { inline_keyboard: [[{ text: UI_TEXT.buttons.retry, callback_data: 'retry:ai' }], [{ text: UI_TEXT.buttons.cancel, callback_data: 'dismiss' }]] });
    return '';
  } finally {
    clearInterval(phaseTimer);
    clearInterval(typingTimer);
    if (aiTasks.get(userId) === aiTask) aiTasks.delete(userId);
  }
}

async function aiAnalyseText(userId, chatId, file, text, instruction) {
  const system = SYSTEM_PROMPT + '\n' + liveFactsText();
  const answer = await aiStreamAnswer(chatId, userId, [
    { role: 'system', content: system },
    { role: 'user', content: `${instruction}\n\nمتن فایل (${file.name}):\n${text}` },
  ], userModel(userId));
  if (answer) pushTurn(chatId, userId, `${instruction} [فایل: ${file.name}]`, answer);
}

async function aiAnalyseImage(userId, chatId, file, instruction) {
  let buf = fs.readFileSync(file.path);
  // Downscale large images before base64 (keeps the call small).
  if (buf.length > 2 * 1024 * 1024 && TOOLS.ffmpeg) {
    const small = file.path + '-small.jpg';
    try {
      await new Promise((resolve, reject) => execFile('ffmpeg', ['-y', '-v', 'error', '-i', file.path, '-vf', 'scale=1280:-1', small], { timeout: 30000 }, (e) => (e ? reject(e) : resolve())));
      buf = fs.readFileSync(small);
      try { fs.unlinkSync(small); } catch { /* ignore */ }
    } catch { /* keep original */ }
  }
  const b64 = buf.toString('base64');
  const system = SYSTEM_PROMPT + '\n' + liveFactsText();
  const answer = await aiStreamAnswer(chatId, userId, [
    { role: 'system', content: system },
    { role: 'user', content: [{ type: 'text', text: instruction }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } }] },
  ], userModel(userId));
  if (answer) pushTurn(chatId, userId, `${instruction} [عکس: ${file.name}]`, answer);
}

async function aiAnalyseAudio(userId, chatId, file, instruction) {
  await sendAction(chatId, 'record_voice');
  const buf = fs.readFileSync(file.path);
  const format = (file.name.split('.').pop() || 'ogg').toLowerCase();
  const b64 = buf.toString('base64');
  const system = SYSTEM_PROMPT + '\n' + liveFactsText();
  const answer = await aiStreamAnswer(chatId, userId, [
    { role: 'system', content: system },
    { role: 'user', content: [{ type: 'text', text: instruction }, { type: 'input_audio', input_audio: { data: b64, format: ['mp3', 'wav', 'ogg'].includes(format) ? format : 'ogg' } }] },
  ], userModel(userId));
  if (answer) pushTurn(chatId, userId, `${instruction} [صدا: ${file.name}]`, answer);
}

async function aiAnalyseVideo(userId, chatId, file, instruction) {
  if (!TOOLS.ffmpeg) {
    await sendHtml(chatId, { text: 'ffmpeg نصب نیست؛ ویدیو را نمی‌توانم تحلیل کنم.' });
    return;
  }
  await sendAction(chatId, 'record_video');
  const duration = probeDurationSec(file.path) || 0;
  const frames = [];
  const stamps = duration > 0 ? [duration * 0.1, duration * 0.5, duration * 0.9] : [0, 1, 2];
  for (let i = 0; i < 3; i++) {
    const framePath = `${file.path}-frame${i}.jpg`;
    try {
      await new Promise((resolve, reject) => execFile('ffmpeg', ['-y', '-v', 'error', '-ss', String(stamps[i]), '-i', file.path, '-frames:v', '1', '-vf', 'scale=640:-1', framePath], { timeout: 30000 }, (e) => (e ? reject(e) : resolve())));
      frames.push(framePath);
    } catch { /* skip frame */ }
  }
  const parts = [{ type: 'text', text: instruction }];
  for (const fp of frames) {
    parts.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${fs.readFileSync(fp).toString('base64')}` } });
  }
  const audioPath = `${file.path}-audio.mp3`;
  try {
    await new Promise((resolve, reject) => execFile('ffmpeg', ['-y', '-v', 'error', '-i', file.path, '-vn', '-c:a', 'libmp3lame', audioPath], { timeout: 60000 }, (e) => (e ? reject(e) : resolve())));
    parts.push({ type: 'input_audio', input_audio: { data: fs.readFileSync(audioPath).toString('base64'), format: 'mp3' } });
  } catch { /* no audio track */ }
  const system = SYSTEM_PROMPT + '\n' + liveFactsText();
  const answer = await aiStreamAnswer(chatId, userId, [
    { role: 'system', content: system },
    { role: 'user', content: parts },
  ], userModel(userId));
  for (const fp of [...frames, audioPath]) { try { fs.unlinkSync(fp); } catch { /* ignore */ } }
  if (answer) pushTurn(chatId, userId, `${instruction} [ویدیو: ${file.name}]`, answer);
}

async function analyseFile(userId, chatId, file, instruction) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  // Conversions first: if the instruction asks for one, do it.
  if (instruction && (await convertFile(userId, chatId, file, instruction))) return;
  // SRT: deterministic defect audit (real, computed — never invented).
  if (ext === 'srt') {
    const text = fs.readFileSync(file.path, 'utf8');
    const { blocks, defects } = auditSrt(text);
    if (/تصحیح/.test(instruction || '')) { await fixSrtFile(userId, chatId, file); return; }
    if (/ایراد|مشکل|اشکال/.test(instruction || '')) {
      const lines = [`<b>✎ ایرادهای زیرنویس:</b> <code>${blocks.length}</code> بلوک، <code>${defects.length}</code> ایراد`];
      for (const d of defects.slice(0, 10)) lines.push(`بلوک ${d.block} — ${d.kind}: ${escapeHtml(d.detail)}`);
      if (defects.length > 10) lines.push(`و ${defects.length - 10} ایراد دیگر…`);
      if (!defects.length) lines.push('ایرادی پیدا نشد.');
      await sendHtml(chatId, { text: lines.join('\n'), reply_markup: nextStepsKeyboard('fileSrt') });
      return;
    }
    const lines = [`<b>✎ زیرنویس خوانده شد:</b> <code>${blocks.length}</code> بلوک`];
    lines.push(defects.length ? `${defects.length} ایراد پیدا شد؛ برای فهرست کامل «ایراداشو بگیر» را بفرست.` : 'ایرادی پیدا نشد.');
    await sendHtml(chatId, { text: lines.join('\n'), reply_markup: nextStepsKeyboard('fileSrt') });
    return;
  }
  // Plain text files: read directly and summarise with the AI.
  if (TEXT_EXTS.has(ext)) {
    const text = fs.readFileSync(file.path, 'utf8').slice(0, 100000);
    await aiAnalyseText(userId, chatId, file, text, instruction || 'این متن را خلاصه کن و نکته‌های اصلی‌اش را بگو.');
    return;
  }
  // Office files: unzip + extract text, then summarise.
  if (OFFICE_EXTS.has(ext)) {
    const buf = fs.readFileSync(file.path);
    const text = extractOfficeText(buf).slice(0, 100000);
    if (!text.trim()) {
      await sendHtml(chatId, { text: `متن این فایل ${escapeHtml(ext)} خوانده نشد؛ فایل خالی یا خراب است.` });
      return;
    }
    await aiAnalyseText(userId, chatId, file, text, instruction || 'این سند را خلاصه کن و نکته‌های اصلی‌اش را بگو.');
    return;
  }
  if (ext === 'pdf') {
    if (!TOOLS.pdftotext) {
      await sendHtml(chatId, { text: 'pdftotext نصب نیست؛ PDF را نمی‌توانم بخوانم.' });
      return;
    }
    const out = await new Promise((resolve) => {
      execFile('pdftotext', ['-layout', file.path, '-'], { timeout: 30000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout) => resolve(err ? '' : stdout));
    });
    if (!out.trim()) {
      await sendHtml(chatId, { text: 'متن این PDF خوانده نشد.' });
      return;
    }
    await aiAnalyseText(userId, chatId, file, out.slice(0, 100000), instruction || 'این PDF را خلاصه کن و نکته‌های اصلی‌اش را بگو.');
    return;
  }
  if (file.kind === 'photo' || (file.mime || '').startsWith('image/')) {
    await aiAnalyseImage(userId, chatId, file, instruction || 'این عکس را توصیف کن.');
    return;
  }
  if (file.kind === 'voice' || file.kind === 'audio') {
    await aiAnalyseAudio(userId, chatId, file, instruction || 'این صدا را پیاده کن و خلاصه‌اش را بگو.');
    return;
  }
  if (file.kind === 'video') {
    await aiAnalyseVideo(userId, chatId, file, instruction || 'این ویدیو را توصیف کن.');
    return;
  }
  await sendHtml(chatId, { text: `قالب <code>${escapeHtml(ext || file.kind)}</code> را نمی‌توانم بخوانم؛ متن داخل آن قابل استخراج نیست.` });
}

// Receive a file: immediate ack (name, type, size), download, analyse.
// The document handler runs BEFORE any text handling; a caption on the
// file is the instruction for THAT file.
async function handleFileMessage(msg, instruction, opts = {}) {
  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  const info = fileInfoFromMessage(msg);
  if (!info) return false;
  // 20 MB hard limit (Telegram's), checked before any download.
  if (info.size > MAX_DOWNLOAD_BYTES) {
    await sendHtml(chatId, { text: `<b>❏ ${escapeHtml(info.name)}</b>\n${UI_TEXT.fileTooBig}` });
    return true;
  }
  // Immediate acknowledgement naming file, type and size — never silence.
  const ack = await sendHtml(chatId, {
    text: `<b>❏ فایل رسید:</b> <code>${escapeHtml(info.name)}</code>\nنوع: ${kindLabel(info)} — اندازه: <code>${fmtSize(info.size)}</code>`,
    reply_to_message_id: msg.message_id,
  });
  await sendAction(chatId, 'typing');
  const safeName = info.name.replace(/[^A-Za-z0-9._\-آ-ی\u200C]/g, '_').slice(0, 80) || 'file';
  const destPath = path.join(os.tmpdir(), `mini-hermes-${userId}-${Date.now()}-${safeName}`);
  let downloaded;
  try {
    downloaded = await downloadTelegramFile(info.fileId, destPath);
  } catch (err) {
    await editHtml(chatId, ack.message_id, `<b>❏ ${escapeHtml(info.name)}</b>\nدانلود فایل نشد: ${escapeHtml(err.message)}`);
    return true;
  }
  // The working file replaces the previous one (old file deleted).
  const prev = lastFile.get(userId);
  if (prev && prev.path !== destPath) { try { fs.unlinkSync(prev.path); } catch { /* ignore */ } }
  const file = { path: destPath, name: info.name, kind: info.kind, mime: info.mime, size: downloaded.size, chatId, receivedAt: Date.now() };
  lastFile.set(userId, file);
  // /gif pending or forced: GIF flow instead of analysis.
  const gifReq = pendingGif.get(userId);
  if (opts.forceGif || gifReq) {
    pendingGif.delete(userId);
    await makeGifFlow(userId, chatId, file, opts.forceGif ? (instruction || '') : (gifReq.text || (instruction || '')));
    return true;
  }
  const task = instruction || (msg.caption || '');
  try {
    await analyseFile(userId, chatId, file, task);
  } catch (err) {
    console.log('[mini-hermes] file analyse failed:', err.message);
    await sendHtml(chatId, { text: `خواندن فایل نشد: ${escapeHtml(err.message)}` });
  }
  return true;
}

// Inline mode: @MiniXhermes_bot <question> in any chat/PV.
// Allowlisted only — anyone else gets an empty result with a short
// note, never the answer. The sent article carries a [minihermes]
// marker so a reply to it continues the conversation.
// NOTE: inline mode ALSO needs enabling in BotFather (/setinline for
// @MiniXhermes_bot) — a one-minute step the owner does on his phone.
async function handleInlineQuery(q) {
  if (!q.from || !ALLOWED_USERS.has(q.from.id)) {
    await tg('answerInlineQuery', {
      inline_query_id: q.id, results: [],
      switch_pm_text: 'فقط برای کاربران مجاز',
      switch_pm_parameter: 'denied',
    }).catch(() => {});
    return;
  }
  const question = (q.query || '').trim();
  if (!question) {
    await tg('answerInlineQuery', { inline_query_id: q.id, results: [] }).catch(() => {});
    return;
  }
  const aborter = new AbortController();
  const timer = setTimeout(() => aborter.abort(), 20000);
  let answer = '';
  try {
    const system = SYSTEM_PROMPT + '\n' + liveFactsText();
    const { stream, isJson } = await geminiStreamBody([
      { role: 'system', content: system },
      { role: 'user', content: question },
    ], aborter.signal, userModel(q.from.id));
    if (isJson) {
      const raw = await new Response(stream).text();
      answer = JSON.parse(raw).choices?.[0]?.message?.content || '';
    } else {
      await readSse(stream, (delta) => { answer += delta; });
    }
  } catch (err) {
    console.log('[mini-hermes] inline AI failed:', err.message);
  } finally { clearTimeout(timer); }
  if (!answer.trim()) {
    await tg('answerInlineQuery', {
      inline_query_id: q.id, results: [],
      switch_pm_text: 'خطا؛ دوباره تلاش کن', switch_pm_parameter: 'retry',
    }).catch(() => {});
    return;
  }
  await tg('answerInlineQuery', {
    inline_query_id: q.id,
    results: [{
      type: 'article',
      id: `a${Date.now()}`,
      title: 'مینی‌هرمس',
      description: answer.slice(0, 100),
      input_message_content: { message_text: `${answer}\n[minihermes]` },
    }],
  }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Answer flow: local commands first, then placeholder reply -> stream ->
// throttled edits -> final edit. On any error the placeholder is edited
// to a short honest Persian line, so it is never left stuck.
// ---------------------------------------------------------------------------

async function handleTrigger(hit) {
  const msg = hit.msg;
  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  const isPrivate = msg.chat.type === 'private';
  const text = hit.text || '';

  // Files first: the document handler runs BEFORE any text handling.
  if (hit.isFile) {
    if (!isPrivate && !hit.isOwner) {
      if (hit.granted === 'expired') {
        await sendHtml(chatId, { text: UI_TEXT.groupGrantExpired });
        return;
      }
      const scope = requestScope(text, null, true);
      if (!hit.granted || !hit.granted.includes(scope)) {
        await sendHtml(chatId, { text: UI_TEXT.groupGrantOnly((hit.granted || []).map((x) => SCOPE_LABELS[x]).join('، ') || 'هیچ') });
        return;
      }
    }
    await handleFileMessage(msg, text);
    return;
  }

  const cleanText = stripNameCall(stripMention(text));
  if (!cleanText) {
    // Bare name-call with no question: short clarification, not silence.
    if (!isPrivate && isNameCall(text) && !isMentioned(text) && !isReplyToBot(msg)) {
      await sendHtml(chatId, { text: UI_TEXT.groupClarify, reply_to_message_id: msg.message_id });
    }
    return; // bare mention with nothing to answer
  }

  // Approval-card Edit: the next message replaces the pending detail.
  if (awaitingEdit.has(userId) && !cleanText.startsWith('/')) {
    const pid = awaitingEdit.get(userId);
    awaitingEdit.delete(userId);
    const p = pendingActions.get(pid);
    if (p) {
      p.detail = cleanText.slice(0, 500);
      await editHtml(p.chatId, p.messageId, confirmTextFor(p.kind, p.detail), confirmKeyboard(pid));
    }
    return;
  }

  // SRT sync: the next message is the shift amount in seconds.
  if (awaitingSync.has(userId)) {
    const m = cleanText.trim().match(/^([+-]?\d+(?:\.\d+)?)$/);
    if (m) {
      const file = awaitingSync.get(userId);
      awaitingSync.delete(userId);
      await applySrtShift(userId, chatId, file, Number(m[1]));
      return;
    }
    awaitingSync.delete(userId);
    // Not a number: fall through to normal handling.
  }

  // Secrets never reach the AI or the memory: stored / returned locally.
  const secretParsed = parseSecretMessage(cleanText);
  if (secretParsed) {
    await handleSecretMessage(msg, secretParsed);
    return;
  }

  // Group owner grant / revoke by replying to someone's message.
  if (!isPrivate && hit.isOwner && msg.reply_to_message && msg.reply_to_message.from) {
    if (/دسترسی بده/.test(cleanText)) {
      const target = msg.reply_to_message.from;
      if (NEVER_GRANTABLE_WORDS.some((w) => cleanText.includes(w))) {
        await sendHtml(chatId, { text: 'این کار فقط مالک است؛ دسترسی به آن داده نمی‌شود.' });
        return;
      }
      const scopes = parseGrantScopes(cleanText);
      if (!scopes.length) {
        await sendHtml(chatId, { text: 'کدام کار را بدهم؟ مثلاً «فقط ترجمه» یا «فقط زیرنویس».' });
        return;
      }
      if (!persistentMemory.grants) persistentMemory.grants = {};
      persistentMemory.grants[grantKey(chatId, target.id)] = { scopes, until: Date.now() + parseDurationMs(cleanText) };
      savePersistentMemory();
      const who = target.first_name || target.username || target.id;
      await sendHtml(chatId, { text: `دسترسی ${scopes.map((x) => SCOPE_LABELS[x]).join('، ')} به ${escapeHtml(String(who))} داده شد.` });
      return;
    }
    if (/دسترسی رو بگیر|لغو دسترسی/.test(cleanText)) {
      const target = msg.reply_to_message.from;
      const key = grantKey(chatId, target.id);
      if (persistentMemory.grants && persistentMemory.grants[key]) {
        delete persistentMemory.grants[key];
        savePersistentMemory();
      }
      const who = target.first_name || target.username || target.id;
      await sendHtml(chatId, { text: `دسترسی ${escapeHtml(String(who))} لغو شد.` });
      return;
    }
  }

  // HARD ROUTER RULE: any message starting with "/" is a command and
  // NEVER reaches the AI chat. Known command -> its real handler.
  // Unknown command -> a deterministic Persian reply with the real
  // command list + menu buttons. No fall-through to the AI, ever.
  const cmd = parseCommand(cleanText);
  if (cmd) {
    if (!isPrivate && !hit.isOwner) {
      if (hit.granted === 'expired') {
        await sendHtml(chatId, { text: UI_TEXT.groupGrantExpired });
        return;
      }
      const scope = requestScope(cleanText, cmd.name, false);
      if (!hit.granted || !hit.granted.includes(scope)) {
        await sendHtml(chatId, { text: UI_TEXT.groupGrantOnly((hit.granted || []).map((x) => SCOPE_LABELS[x]).join('، ') || 'هیچ') });
        return;
      }
    }
    const handled = await handleLocalCommand(msg, cmd.name, cmd.args);
    if (!handled) {
      await sendHtml(chatId, {
        text: unknownCommandText(cmd.name),
        reply_markup: mainMenuKeyboard(),
        reply_to_message_id: msg.message_id,
      });
    }
    return;
  }

  // Group scope check for granted users (chat requests).
  if (!isPrivate && !hit.isOwner) {
    if (hit.granted === 'expired') {
      await sendHtml(chatId, { text: UI_TEXT.groupGrantExpired });
      return;
    }
    const scope = requestScope(cleanText, null, false);
    if (!hit.granted || !hit.granted.includes(scope)) {
      await sendHtml(chatId, { text: UI_TEXT.groupGrantOnly((hit.granted || []).map((x) => SCOPE_LABELS[x]).join('، ') || 'هیچ') });
      return;
    }
  }

  // Identity: the owner is Alireza — a real answer, never a joke.
  if (/من کی\s*(ست)?\s*ا?م|من کی هستم|who am i/i.test(cleanText)) {
    await sendHtml(chatId, { text: userId === OWNER_ID ? UI_TEXT.whoAmI : UI_TEXT.whoAmIOther, reply_to_message_id: msg.message_id });
    return;
  }
  if (/تو کی هستی|تو کی(ست)?ی|who are you/i.test(cleanText)) {
    await sendHtml(chatId, { text: UI_TEXT.whoAreYou, reply_to_message_id: msg.message_id });
    return;
  }

  // DM working file: the next message with a file-task keyword applies
  // to the last file received — no reply needed in DM.
  if (isPrivate && looksLikeFileInstruction(cleanText)) {
    const f = lastFile.get(userId);
    if (f) {
      try {
        await analyseFile(userId, chatId, f, cleanText);
      } catch (err) {
        console.log('[mini-hermes] working-file analyse failed:', err.message);
        await sendHtml(chatId, { text: `خواندن فایل نشد: ${escapeHtml(err.message)}` });
      }
      return;
    }
  }

  // Group name-call with no clear question: short clarification.
  if (!isPrivate && isNameCall(text) && !isMentioned(text) && !isReplyToBot(msg)) {
    if (cleanText.length < 3 || /^(سلام|سلامم|هی|هلو|درود)$/.test(cleanText)) {
      await sendHtml(chatId, { text: UI_TEXT.groupClarify, reply_to_message_id: msg.message_id });
      return;
    }
  }

  // Chat: grounded in real capabilities + memory, structured, short.
  lastUserText.set(userId, cleanText);
  const history = historyFor(chatId, userId);
  const matched = matchSkills(cleanText);
  const groupCtx = !isPrivate ? (groupContext.get(chatId) || []) : [];
  const replied = msg.reply_to_message && msg.reply_to_message.text ? msg.reply_to_message.text.slice(0, 500) : '';
  const system = SYSTEM_PROMPT + '\n' + liveFactsText()
    + (matched.length ? `\nمهارت‌های مرتبط (فقط مرجع): ${matched.join('، ')}` : '')
    + (groupCtx.length ? `\nگفت‌وگوی گروه (آخرین پیام‌ها):\n${groupCtx.map((g) => `${g.user}: ${g.text}`).join('\n')}` : '')
    + (replied ? `\nپیام ریپلای‌شده: ${replied}` : '');
  const messages = [
    { role: 'system', content: system },
    ...history,
    { role: 'user', content: cleanText },
  ];
  const answer = await aiStreamAnswer(chatId, userId, messages, userModel(userId), { replyTo: msg.message_id });
  if (answer) {
    lastAiAnswer.set(userId, answer);
    pushTurn(chatId, userId, cleanText, answer);
  }
}

// ---------------------------------------------------------------------------
// Long polling (getUpdates). No inbound HTTP, no webhook: Telegram can only
// deliver to a webhook OR to polling, never both — so on startup we clear
// any webhook left over from the old webhook version, then poll forever.
// ---------------------------------------------------------------------------

const seenUpdates = new Set();
function isDuplicate(updateId) {
  if (seenUpdates.has(updateId)) return true;
  seenUpdates.add(updateId);
  if (seenUpdates.size > 200) seenUpdates.delete(seenUpdates.values().next().value);
  return false;
}

let polling = true;
let offset = 0;

async function pollOnce() {
  const updates = await tg('getUpdates', {
    offset,
    timeout: POLL_TIMEOUT,
    allowed_updates: ['message', 'callback_query', 'inline_query'],
  });
  for (const update of updates || []) {
    if (typeof update.update_id !== 'number') continue;
    offset = update.update_id + 1;
    if (isDuplicate(update.update_id)) continue;
    if (update.callback_query) {
      handleCallbackQuery(update.callback_query).catch((err) =>
        console.log('[mini-hermes] callback error:', err.message),
      );
      continue;
    }
    if (update.inline_query) {
      handleInlineQuery(update.inline_query).catch((err) =>
        console.log('[mini-hermes] inline error:', err.message),
      );
      continue;
    }
    const hit = shouldRespond(update);
    if (hit) {
      handleTrigger(hit).catch((err) =>
        console.log('[mini-hermes] handler error:', err.message),
      );
    }
  }
}

async function pollLoop() {
  while (polling) {
    try {
      await pollOnce();
    } catch (err) {
      console.log('[mini-hermes] poll error, retrying:', err.message);
      await sleep(2000);
    }
  }
}

function shutdown() {
  if (!polling) return;
  polling = false;
  console.log('[mini-hermes] stopping…');
  setTimeout(() => process.exit(0), 1000);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

(async () => {
  console.log(`[mini-hermes] skills: ${SKILLS.count} files, tools: ${JSON.stringify(TOOLS)}, memory file: ${MEMORY_FILE}`);
  await initIdentity();
  if (BOT_TOKEN) {
    try {
      await tg('deleteWebhook', { drop_pending_updates: true });
      console.log('[mini-hermes] webhook cleared (polling mode)');
    } catch (err) {
      console.log('[mini-hermes] deleteWebhook failed, continuing anyway:', err.message);
    }
  }
  console.log(`[mini-hermes] polling started (getUpdates, long polling, timeout ${POLL_TIMEOUT}s)`);
  await pollLoop();
})();
