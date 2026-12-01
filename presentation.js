// presentation.js — Mini-Hermes v6 bot presentation (live menu entry point).
//
// WHY THIS FILE EXISTS: the menu lives in server.js (UI_TEXT +
// panelScreen), but server.js requires skills.js — requiring it back
// would be circular, and panelScreen depends on server.js state
// (statusText / memoryText / modelPicker). So this module is the
// honest extraction: it implements the SAME screen keys as server.js
// panelScreen (kept in sync — see SCREENS; the v6 test asserts the
// key list matches server.js), and every screen's LIVE content is
// computed here from real runtime state: os status, memstore counts,
// the Gemini lane list (ai.js LANES), and the skills coverage the
// caller passes in. The skill 'bot-presentation' calls getMenu() —
// a real entry point returning the live menu/panel state, not a stub.
// Button labels use the TEXT symbols from SYMBOLS.md only, zero emoji.
'use strict';

const os = require('node:os');
const fs = require('node:fs');
const aiMod = require('./ai');
const memstore = require('./memstore');

// Every key server.js panelScreen() answers (verified 2026-12-01
// from server.js lines 1320-1355). If server.js gains a screen, add
// it here too — the v6 test fails loudly otherwise.
const SCREENS = [
  'home', 'help', 'chat', 'live', 'browser', 'accounts', 'files',
  'knowledge', 'gamedev', 'stream', 'system', 'factory', 'services',
  'tools', 'memory', 'status', 'disk', 'limits', 'quota', 'model',
  'addgroup', 'support', 'documents', 'audio', 'research', 'medical',
  'cinema', 'sports', 'radio', 'music', 'games', 'dev',
];

function btn(text, cb) {
  return { text, callback_data: cb };
}

function backHome() {
  return { inline_keyboard: [[btn('► برگشت', 'menu:back'), btn('⌂ صفحه اصلی', 'menu:home')]] };
}

function liveStatus() {
  let disk = null;
  try {
    const s = fs.statfsSync('/');
    disk = { totalGB: +(s.bsize * s.blocks / 1073741824).toFixed(1), freeGB: +(s.bsize * s.bfree / 1073741824).toFixed(1) };
  } catch { disk = null; }
  return {
    uptimeSec: Math.floor(os.uptime()),
    memTotalMB: Math.round(os.totalmem() / 1048576),
    memFreeMB: Math.round(os.freemem() / 1048576),
    loadAvg: os.loadavg().map((n) => +n.toFixed(2)),
    disk,
  };
}

function statusText() {
  const st = liveStatus();
  const lines = ['● وضعیت', `آپتایم: ${Math.floor(st.uptimeSec / 60)} دقیقه`, `حافظه: ${st.memFreeMB} از ${st.memTotalMB} مگابایت آزاد`, `لود: ${st.loadAvg.join(' / ')}`];
  if (st.disk) lines.push(`دیسک: ${st.disk.freeGB} از ${st.disk.totalGB} گیگابایت آزاد`);
  return { text: lines.join('\n'), status: st };
}

function memoryText(userId) {
  const facts = memstore.listFacts(userId);
  const taste = memstore.listTaste(userId);
  const nFacts = facts.ok ? facts.facts.length : 0;
  const nTaste = taste.ok ? taste.items.length : 0;
  const lines = ['◉ حافظه', `حقایق ذخیره‌شده: ${nFacts}`, `سلیقه‌ی فیلم: ${nTaste} عنوان`];
  if (nFacts) lines.push(...facts.facts.slice(0, 5).map((f) => `- ${f.key}: ${String(f.value).slice(0, 60)}`));
  return { text: lines.join('\n'), facts: nFacts, taste: nTaste };
}

function modelText(currentModel) {
  const models = aiMod.LANES;
  const current = currentModel || models[0];
  const lines = ['◇ مدل', `مدل فعلی: ${current}`, 'مدل‌های در دسترس (قوی به ضعیف):'];
  models.forEach((m, i) => lines.push(`${m === current ? '✓' : '·'} ${i + 1}. ${m}`));
  return { text: lines.join('\n'), current, models };
}

function modelKeyboard(currentModel) {
  const rows = aiMod.LANES.map((m) => [btn((m === currentModel ? '✓ ' : '') + m, `model:set:${m}`)]);
  rows.push([btn('✕ بستن', 'dismiss')]);
  return { inline_keyboard: rows };
}

// The categorized menu (skill file's contract): categories covering
// the bot's real capabilities, each opening a submenu; Back returns
// to home. Submenus list the skills as plain text (the live screens
// are the panels above); the button rows are real callback_data
// values matching server.js handleCallbackQuery.
const CATEGORIES = [
  { key: 'films', label: '▣ فیلم و سریال', skills: ['film-info-lookup', 'film-recommendations', 'film-subtitles', 'watchlist', 'new-releases-episode-tracking'] },
  { key: 'media', label: '❏ رسانه (ویدیو/صدا/عکس)', skills: ['media-editing', 'audio-files', 'photo-slideshow-music', 'sticker-gif-maker', 'thumbnails'] },
  { key: 'downloads', label: '⬇ دانلودها', skills: ['film-download-prepare', 'video-download-yt-dlp', 'youtube'] },
  { key: 'social', label: '◈ شبکه‌های اجتماعی', skills: ['instagram', 'tiktok', 'x-twitter', 'telegram-public', 'telegram-search-awareness', 'pinterest', 'soundcloud', 'spotify'] },
  { key: 'documents', label: '▤ سندها', skills: ['word-documents', 'excel-spreadsheets', 'powerpoint-presentations', 'file-summarization'] },
  { key: 'dev', label: '⌘ توسعه', skills: ['cloudflare', 'supabase', 'github', 'website-building', 'telegram-bot-building'] },
  { key: 'news-sports', label: '✦ اخبار و ورزش', skills: ['news-analysis', 'live-scores-fixtures', 'sports-reminders-alerts', 'sports-recognition'] },
  { key: 'games', label: '▣ بازی‌ها', skills: ['game-coding', 'game-engines', 'game-knowledge'] },
  { key: 'shopping', label: '◈ خرید', skills: ['product-search-lists', 'buying-assistance', 'price-tracking-analysis'] },
  { key: 'travel', label: '◎ سفر', skills: ['travel', 'maps-places', 'weather-data'] },
  { key: 'finance', label: '◈ مالی', skills: ['finance-currency', 'scheduled-reports'] },
  { key: 'settings', label: '▤ تنظیمات و سرور', skills: ['server-status', 'settings-backup', 'credential-setup', 'draft-first-workflow', 'bot-presentation'] },
];

function getMenu(screen, opts = {}) {
  const key = String(screen || 'home').toLowerCase();
  const userId = opts.userId || 0;
  const currentModel = opts.currentModel || aiMod.LANES[0];
  const coverage = opts.coverage || null;

  const homeLines = ['✦ سلام، من مینی‌هرمس هستم', 'دستیار هوشمندت در تلگرام؛ متن، ویس، عکس یا فایل بفرست.'];
  if (coverage) homeLines.push(`مهارت‌ها: ${coverage.wired} از ${coverage.total} وصل است.`);
  homeLines.push('', '► از منوی زیر شروع کن یا همین حالا بنویس.');
  const homeKeyboard = {
    inline_keyboard: [
      [btn('§ راهنما و قوانین', 'menu:help')],
      [btn('✦ چت و سوال', 'menu:chat')],
      [btn('◉ جست‌وجوی زنده', 'menu:live'), btn('▣ مرورگر', 'menu:browser')],
      [btn('⚿ حساب‌ها و ورود', 'menu:accounts'), btn('❏ فایل و رسانه', 'menu:files')],
      [btn('✦ دانش', 'menu:knowledge'), btn('▣ بازی و توسعه', 'menu:gamedev')],
      [btn('► پخش گروهی', 'menu:stream'), btn('▤ سیستم', 'menu:system')],
      [btn('◉ حافظه', 'menu:memory'), btn('◔ سهمیه', 'menu:quota')],
      [btn('⊕ افزودن به گروه', 'menu:addgroup'), btn('☏ پشتیبانی', 'menu:support')],
    ],
  };

  const texts = {
    home: { text: homeLines.join('\n'), replyMarkup: homeKeyboard },
    help: { text: '§ راهنما\nهر سوالی بپرس؛ اگر جوابش به‌روز است از منبع زنده می‌گیرم و منبع و زمان را می‌گویم. /skills فهرست مهارت‌ها را نشان می‌دهد.', replyMarkup: backHome() },
    chat: { text: '✦ چت و سوال\nهر سوالی بپرس؛ اگر جوابش به‌روز است یا نمی‌دانم، اول از ابزار زنده می‌گیرم و منبع و زمان را می‌گویم.', replyMarkup: backHome() },
    live: { text: '◉ جست‌وجوی زنده\nقیمت، آب‌وهوا، خبر و هر چیز به‌روز — از منبع زنده، با ذکر منبع و زمان.', replyMarkup: { inline_keyboard: [[btn('◈ قیمت دلار', 'live:dollar'), btn('☁ آب‌وهوا', 'live:weather')], [btn('✦ اخبار', 'live:news')], [btn('► برگشت', 'menu:back'), btn('⌂ صفحه اصلی', 'menu:home')]] } },
    browser: { text: '▣ مرورگر\nصفحه را باز می‌کنم، متنش را می‌خوانم و اسکرین‌شات می‌گیرم.', replyMarkup: backHome() },
    accounts: { text: '⚿ حساب‌ها و ورود\nبا مرورگر وارد سایت می‌شوم و نشست را ذخیره می‌کنم تا دفعه‌ی بعد دوباره وارد نشوم.', replyMarkup: backHome() },
    files: { text: '❏ فایل و رسانه\nفایل بفرست تا کار واقعی انجام شود (هر خروجی اول روی دیسک تایید می‌شود).', replyMarkup: backHome() },
    knowledge: { text: '✦ دانش\nاز منبع‌های آزاد و واقعی، با ذکر منبع: پژوهش، پزشکی، سینما، ورزش، رادیو، موسیقی.', replyMarkup: backHome() },
    gamedev: { text: '▣ بازی و توسعه\nبازی HTML5 و سایت کامل می‌سازم و قبل از تحویل تستش می‌کنم؛ بات تلگرام هم می‌سازم.', replyMarkup: backHome() },
    stream: { text: '► پخش گروهی\nفیلم و صدا را در تماس گروهی پخش می‌کنم (از راه یوزربات، نه Bot API). فقط وقتی یوزربات وارد شده و کداسپیس روشن است.', replyMarkup: backHome() },
    system: { text: '▤ سیستم\nوضعیت واقعی ربات و کداسپیس.', replyMarkup: backHome() },
    factory: { text: '✄ کارخانه تولید محتوا\nزیرنویس، ترجمه، گیف، تبدیل فایل.', replyMarkup: backHome() },
    services: { text: '◈ سرویس‌های هوشمند\nدستورهای زنده‌ی ربات — همه با داده‌ی واقعی.', replyMarkup: backHome() },
    tools: { text: '▣ جعبه ابزار\nدیسک، وضعیت، محدودیت‌ها و ترمینال فقط-خواندنی.', replyMarkup: backHome() },
    memory: { text: memoryText(userId).text, replyMarkup: backHome() },
    status: { text: statusText().text, replyMarkup: backHome() },
    disk: { text: statusText().text, replyMarkup: backHome() },
    limits: { text: '⊘ محدودیت‌ها\nتلگرام: فایل تا ۲۰ مگابایت. Pollinations: ۱ عکس در ۴۵ ثانیه. گزارش‌های زمان‌دار فقط وقتی ربات بیدار است اجرا می‌شوند.', replyMarkup: backHome() },
    quota: { text: '◔ سهمیه\nسهمیه‌ی هوش مصنوعی با کلیدهای Gemini مدیریت می‌شود؛ وقتی یک کلید تمام شد، کلید دوم امتحان می‌شود.', replyMarkup: backHome() },
    model: { text: modelText(currentModel).text, replyMarkup: modelKeyboard(currentModel) },
    addgroup: { text: '⊕ افزودن به گروه\nبرای افزودن من به گروه: روی نام من بزن و «افزودن به گروه» را انتخاب کن.', replyMarkup: backHome() },
    support: { text: '☏ پشتیبانی\nمالک ربات علیرضاست؛ برای پشتیبانی به او پیام بده.', replyMarkup: backHome() },
    documents: { text: 'چه سندی بسازم؟ مثلاً «ورد بساز با عنوان گزارش و سه خط».', replyMarkup: backHome() },
    audio: { text: 'چه کاری با صدا بکنم؟ مثلاً «برش ۱۰ تا ۲۰ ثانیه» یا «سرعت ۱.۵ برابر».', replyMarkup: backHome() },
    research: { text: '✦ پژوهش\nموضوع مقاله یا کتاب را بنویس؛ از OpenAlex، arXiv، PubMed و DOAJ می‌گردم و با منبع و لینک می‌گویم.', replyMarkup: backHome() },
    medical: { text: '✚ پزشکی\nنام دارو یا بیماری را بنویس؛ از openFDA و MedlinePlus اطلاعات می‌گیرم.\nاین اطلاعات عمومی است، نه تشخیص و نه نسخه؛ برای تصمیم درمانی با پزشک یا داروساز مشورت کن.', replyMarkup: backHome() },
    cinema: { text: '▣ سینما و تلویزیون\nنام فیلم یا سریال را بنویس؛ از TMDB جزئیات، بازیگران، امتیاز و ترند را می‌گیرم.', replyMarkup: backHome() },
    sports: { text: '⚽ ورزش\nلیگ یا تیم را بنویس؛ نتیجه‌ی زنده، جدول و خبر را از FotMob، SofaScore و ESPN می‌گیرم (با ذکر منبع و زمان).', replyMarkup: backHome() },
    radio: { text: '♪ رادیو و تلویزیون\nنام ایستگاه یا کشور را بنویس؛ از radio-browser جست‌وجو می‌کنم و لینک پخش را می‌دهم.', replyMarkup: backHome() },
    music: { text: '♫ موسیقی\nنام آهنگ، خواننده یا آلبوم را بنویس؛ از MusicBrainz و iTunes اطلاعات و پیش‌نمایش ۳۰ ثانیه‌ای می‌گیرم. فایل کامل دارای کپی‌رایت را نمی‌دهم.', replyMarkup: backHome() },
    games: { text: 'چه بازی‌ای بسازم؟ ژانر را بگو: پلتفرمر، مسابقه، پازل، تیراندازی، دونده، شبیه‌سازی (دو‌بعدی یا سه‌بعدی).', replyMarkup: backHome() },
    dev: { text: '⌘ توسعه\nچه بسازم؟ «سایت» یا «بات تلگرام» را بگو و نامش را بده؛ کد واقعی می‌سازم و قبل از تحویل تستش می‌کنم. دیپلوی فقط با تایید صریح تو.', replyMarkup: backHome() },
  };

  if (!texts[key]) return { ok: false, error: `صفحه‌ای به نام «${key}» در منو نیست. صفحه‌ها: ${SCREENS.join('، ')}.` };
  const entry = texts[key];
  return {
    ok: true, screen: key, text: entry.text, replyMarkup: entry.replyMarkup,
    status: key === 'status' || key === 'disk' ? statusText().status : undefined,
    memory: key === 'memory' ? memoryText(userId) : undefined,
    model: key === 'model' ? modelText(currentModel) : undefined,
    screens: SCREENS, categories: CATEGORIES,
  };
}

function listScreens() {
  return { ok: true, screens: SCREENS, categories: CATEGORIES.map((c) => ({ key: c.key, label: c.label, skills: c.skills })) };
}

// Live status pill (skill file's contract): "Working — <elapsed>s —
// <what is happening now>", measured from a real start timestamp,
// same message edited in place by the caller. This is the builder
// the bot uses for its Thinking line; the elapsed time is real.
function statusPill(startedAtMs, phase, extra) {
  const elapsedSec = Math.max(0, Math.floor((Date.now() - Number(startedAtMs || Date.now())) / 1000));
  const what = String(phase || 'در حال پردازش…');
  return { ok: true, text: `Working — ${elapsedSec}s — ${what}${extra ? ` — ${extra}` : ''}`, elapsedSec, phase: what };
}

module.exports = { SCREENS, CATEGORIES, getMenu, listScreens, liveStatus, statusText, memoryText, modelText, statusPill };
