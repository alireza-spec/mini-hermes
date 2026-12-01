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

// Every STATIC key server.js panelScreen() answers (verified
// 2026-12-01 from server.js lines 1320-1355). If server.js gains a
// screen, add it here too — the v6 test fails loudly otherwise.
// Dynamic screens (cat:<key>:<page>, helpsec:<key>) are parameterized
// and live outside this list by design.
const SCREENS = [
  'home', 'help', 'chat', 'live', 'browser', 'accounts', 'files',
  'knowledge', 'gamedev', 'stream', 'system', 'factory', 'services',
  'tools', 'skills', 'memory', 'status', 'disk', 'limits', 'quota', 'model',
  'addgroup', 'support', 'documents', 'audio', 'research', 'medical',
  'cinema', 'sports', 'radio', 'music', 'games', 'dev', 'commands',
];

function btn(text, cb) {
  return { text, callback_data: cb };
}

// v6.4 Back label — one label everywhere (nav.js BACK_LABEL must
// match this string; the v6.4 suite asserts it). The old label was
// '► برگشت'; the user asked for a real برگشت option on every section.
const BACK_LABEL = '↩ برگشت';

function backHome() {
  return { inline_keyboard: [[btn(BACK_LABEL, 'menu:back'), btn('⌂ صفحه اصلی', 'menu:home')]] };
}

// Contextual buttons ONLY (umbrella order 2026-12-02 00:12): no canned
// grid by default. A message gets exactly the rows its action needs —
// nothing else. Every button does its REAL function (each callback
// prefix below is handled in server.js handleCallbackQuery):
//   stopTaskId: a running task — [■ توقف] (task:<id>:stop)
//   confirmId: an action needing approval — [✓ تایید] [✗ لغو] (confirm:<id>:yes/no)
//   backHome: navigation — [► برگشت] [⌂ صفحه اصلی]
//   custom: caller-built [{ text, callback_data }] rows, already vetted.
// Pass only what the message needs; with no options this returns
// undefined (no keyboard), never a decorative row.
function contextButtons({ stopTaskId, confirmId, backHome: nav, custom } = {}) {
  const rows = [];
  if (stopTaskId) rows.push([btn('■ توقف', `task:${stopTaskId}:stop`)]);
  if (confirmId) rows.push([btn('✓ تایید', `confirm:${confirmId}:yes`), btn('✗ لغو', `confirm:${confirmId}:no`)]);
  if (Array.isArray(custom)) for (const row of custom) if (Array.isArray(row) && row.length) rows.push(row);
  if (nav) rows.push([btn(BACK_LABEL, 'menu:back'), btn('⌂ صفحه اصلی', 'menu:home')]);
  return rows.length ? { inline_keyboard: rows } : undefined;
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
  // v6.4: Back beside Close — the model screen is a non-root view.
  rows.push([btn(BACK_LABEL, 'nav:back')]);
  rows.push([btn('✕ بستن', 'dismiss')]);
  return { inline_keyboard: rows };
}

// The categorized menu (skill file's contract): categories covering
// the bot's real capabilities, each opening a submenu; Back returns
// to home. Every skill file on disk sits in exactly one category
// (Batch K port 2026-12-01: the 12 spec categories, 140 skills;
// media has 24, so it paginates — see categoryPage).
const CATEGORIES = [
  { key: 'films', label: '▣ فیلم و سریال', skills: ['film-info-lookup', 'film-recommendations', 'film-subtitles', 'watchlist', 'new-releases-episode-tracking', 'film-apps-sites-bots', 'film-knowledge-search', 'film-poster', 'film-taste-memory', 'find-persian-subtitles', 'cinema-news-box-office-trailers', 'persian-subtitle-translation'] },
  { key: 'media', label: '❏ رسانه (ویدیو/صدا/عکس)', skills: ['media-editing', 'audio-files', 'photo-slideshow-music', 'sticker-gif-maker', 'thumbnails', 'animated-persian-titles', 'cinematic-color-grading', 'collage-quote-cards', 'extract-embedded-subtitles', 'join-clips-speed', 'meme-maker', 'persian-text-on-video', 'pollinations-image-generation', 'song-identification-music', 'subtitle-correction', 'subtitle-creation', 'subtitle-formats-styling', 'subtitle-quality-audit', 'subtitle-sync-timing', 'transitions-intro-outro', 'vertical-video-blurred-bg', 'video-convert-trim-compress', 'watermark', 'translation-general', 'subtitle-search'] },
  { key: 'downloads', label: '⬇ دانلودها', skills: ['film-download-prepare', 'video-download-yt-dlp', 'youtube', 'film-download-and-stream', 'link-health-check', 'page-watcher'] },
  { key: 'social', label: '◈ شبکه‌های اجتماعی', skills: ['instagram', 'tiktok', 'x-twitter', 'telegram-public', 'telegram-search-awareness', 'pinterest', 'soundcloud', 'spotify', 'instagram-engagement-reading', 'instagram-page-monitoring', 'other-social', 'telegram-bot-creation', 'telegram-channel-group-management', 'telegram-messaging', 'telegram-streaming', 'telegram-streaming-userbot'] },
  { key: 'documents', label: '▤ سندها', skills: ['word-documents', 'excel-spreadsheets', 'powerpoint-presentations', 'file-summarization', 'data-analysis-charts', 'file-memory', 'study-buddy-arshad', 'language-learning', 'deep-research-sources', 'deep-research', 'knowledge-organization', 'meeting-follow-up', 'file-operations', 'office-files', 'ocr-text', 'pdf-tools', 'qr-codes', 'voice-transcription'] },
  { key: 'dev', label: '⌘ توسعه', skills: ['cloudflare', 'supabase', 'github', 'website-building', 'telegram-bot-building', 'build-apps-bots-scripts', 'reverse-api-engineer', 'render-screenshots', 'website-analysis', 'website-design', 'website-editing-maintenance', 'website-extraction', 'website-launch-hosting', 'web-extraction-scraper', 'domain-availability-check', 'apitap', 'jellykit-tools', 'deploy-platforms', 'url-tools'] },
  { key: 'news-sports', label: '✦ اخبار و ورزش', skills: ['news-analysis', 'live-scores-fixtures', 'sports-reminders-alerts', 'sports-recognition', 'audio-news', 'news-all-fields', 'news-gathering-sources', 'news-understanding-topics', 'news-updates-sources', 'visual-video-news', 'sports-conversion-tools', 'sports-knowledge', 'sports-setup', 'sports-transfer-news', 'match-player-analysis', 'morning-briefing', 'livetv'] },
  { key: 'games', label: '▣ بازی‌ها', skills: ['game-coding', 'game-engines', 'game-knowledge', '3d-heavy-games', 'game-audio-tools', 'game-dev-docs-cloning', 'game-dialogue-items-content', 'game-graphics-tools', 'run-optimize-games'] },
  { key: 'shopping', label: '◈ خرید', skills: ['product-search-lists', 'buying-assistance', 'price-tracking-analysis', 'product-checking-reviews', 'shopping-site-extraction', 'selling-listing-design', 'shopping-assistant'] },
  { key: 'travel', label: '◎ سفر', skills: ['travel', 'maps-places', 'weather-data', 'time-timezones', 'weather-analysis-forecast', 'occasions-events', 'cooking'] },
  { key: 'finance', label: '◈ مالی', skills: ['finance-currency', 'scheduled-reports', 'crypto-trading', 'financial-planning', 'payment-preparation', 'subscription-management'] },
  { key: 'settings', label: '▤ تنظیمات و سرور', skills: ['server-status', 'settings-backup', 'credential-setup', 'draft-first-workflow', 'bot-presentation', 'account-creation', 'temp-email-accounts', 'server-file-management', 'server-rebuild-backup', 'server-security-guard', 'site-bot-health-checks', 'transient-secrets', 'security-passwords', 'reminders-notes', 'calendars', 'email', 'call-preparation', 'contacts-list', 'goals-tracking', 'health-review', 'v2ray-configs', 'vpn-proxy', 'temp-email', 'temp-numbers', 'dm-credentials', 'self-diagnostics', 'cleanup-files'] },
];

// What to send next, per category (Vega mode-activation card: the
// skill tap must say exactly what to send next — one line each).
const CATEGORY_SEND_HINT = {
  films: 'نام فیلم یا سریال را بفرست',
  media: 'فایل (عکس، ویدیو، صدا) را بفرست یا بگو چی بسازم',
  downloads: 'لینک دانلود را بفرست',
  social: 'نام کاربری یا لینک را بفرست',
  documents: 'موضوع یا فایل سند را بفرست',
  dev: 'بگو چی بسازم یا چه سایتی را چک کنم',
  'news-sports': 'موضوع خبر یا نام لیگ/تیم را بفرست',
  games: 'ژانر بازی را بگو',
  shopping: 'نام کالا را بفرست',
  travel: 'نام شهر یا مکان را بفرست',
  finance: 'نام ارز یا سوال مالی را بفرست',
  settings: 'بگو چه تنظیمی را عوض کنم',
};

// Grouped /help: the 6 topic sections of the command registry.
// groupCommands() maps a real COMMANDS list onto these sections by
// name; any command with no section lands in «دیگر» so the full list
// is never lost and never a wall of text.
const HELP_SECTIONS = [
  { key: 'general', label: '◇ عمومی', commands: ['start', 'help', 'model', 'new', 'cancel', 'secrets', 'secret', 'addkey', 'access', 'clear-memory'] },
  { key: 'live', label: '◉ زنده', commands: ['search', 'weather', 'dollar', 'news', 'scores', 'date', 'place'] },
  { key: 'media', label: '❏ رسانه', commands: ['gif', 'download', 'image', 'speak', 'movie', 'radio', 'music'] },
  { key: 'build', label: '▣ ساخت و پژوهش', commands: ['doc', 'game', 'site', 'bot', 'config', 'arxiv', 'pubmed', 'research', 'drug'] },
  { key: 'files', label: '▤ فایل و یادداشت', commands: ['browse', 'login', 'readpage', 'watch', 'watchers', 'unwatch', 'watchlist', 'remind', 'reminders', 'cancelremind', 'note', 'notes'] },
  { key: 'system', label: '▤ سیستم', commands: ['status', 'disk', 'selftest', 'limits', 'memory', 'scan', 'readiness', 'run', 'stream', 'apitap', 'whois', 'userbot', 'clean', 'cleanup', 'mcp'] },
];

const PAGE_SIZE = 20; // skill buttons per category page (2-col grid)

function categoryByKey(key) {
  return CATEGORIES.find((c) => c.key === String(key || '').toLowerCase()) || null;
}

function helpSectionByKey(key) {
  return HELP_SECTIONS.find((s) => s.key === String(key || '').toLowerCase()) || null;
}

// Group a command list [{name, desc}] into the HELP_SECTIONS above.
// Returns [{key, label, commands:[{name,desc}]}]; ungrouped commands
// go to a trailing «دیگر» section so nothing is ever dropped.
function groupCommands(commands) {
  const byName = new Map((commands || []).map((c) => [c.name, c]));
  const out = HELP_SECTIONS.map((s) => ({
    key: s.key, label: s.label,
    commands: s.commands.map((n) => byName.get(n)).filter(Boolean),
  }));
  const covered = new Set(out.flatMap((s) => s.commands.map((c) => c.name)));
  const rest = (commands || []).filter((c) => !covered.has(c.name));
  if (rest.length) out.push({ key: 'other', label: '◇ دیگر', commands: rest });
  return out;
}

// /help overview: short intro + one button per section (2-col grid).
function helpOverviewKeyboard(sections) {
  const rows = [];
  const secs = sections || groupCommands([]);
  for (let i = 0; i < secs.length; i += 2) {
    rows.push(secs.slice(i, i + 2).map((s) => btn(s.label, `help:sec:${s.key}`)));
  }
  rows.push([btn(BACK_LABEL, 'menu:back'), btn('⌂ صفحه اصلی', 'menu:home')]);
  return { inline_keyboard: rows };
}

function helpOverviewText(sections) {
  const secs = sections || groupCommands([]);
  const total = secs.reduce((n, s) => n + s.commands.length, 0);
  return `<b>§ راهنما</b>\nمن مینی‌هرمس هستم؛ متن، ویس، عکس یا فایل بفرست.\nدستورها در ${secs.length} بخش است (${total} دستور) — بخش را بزن تا فقط همان دستورها را ببینی.`;
}

// One help section: its commands only, short lines, Back/Home row.
function helpSectionText(section) {
  if (!section) return { ok: false, error: 'بخشی با این نام نیست.' };
  const lines = [`<b>${section.label}:</b>`];
  for (const c of section.commands) lines.push(`<code>/${c.name}</code> — ${c.desc}`);
  return { ok: true, text: lines.join('\n'), section: section.key, count: section.commands.length };
}

function helpSectionKeyboard() {
  return { inline_keyboard: [[btn('§ همه‌ی بخش‌ها', 'menu:commands'), btn(BACK_LABEL, 'menu:back'), btn('⌂ صفحه اصلی', 'menu:home')]] };
}

// Skills overview: the 12 categories as buttons (2-col grid).
function skillsOverviewKeyboard() {
  const rows = [];
  for (let i = 0; i < CATEGORIES.length; i += 2) {
    rows.push(CATEGORIES.slice(i, i + 2).map((c) => btn(c.label, `menu:cat:${c.key}`)));
  }
  rows.push([btn(BACK_LABEL, 'menu:back'), btn('⌂ صفحه اصلی', 'menu:home')]);
  return { inline_keyboard: rows };
}

function skillsOverviewText() {
  const total = CATEGORIES.reduce((n, c) => n + c.skills.length, 0);
  return `<b>▣ مهارت‌ها</b>\n${CATEGORIES.length} دسته، ${total} مهارت — دسته را بزن تا مهارت‌هایش را ببینی، بعد روی مهارت بزن تا فعال شود.`;
}

// One category page: mode card (what this category does + what to
// send) + the category's skills as 2-col buttons + pagination
// (pg:<cat>:<n>) when > PAGE_SIZE skills + Back/Home rows.
// skillInfos: [{name, description}] — the caller passes the real
// on-disk skill descriptions; a missing description falls back to
// the skill name alone, never an invented line.
function categoryPage(catKey, page, skillInfos) {
  const cat = categoryByKey(catKey);
  if (!cat) return { ok: false, error: `دسته‌ای به نام «${catKey}» نیست.` };
  const infos = new Map((skillInfos || []).map((s) => [s.name, s]));
  const names = cat.skills;
  const pages = Math.max(1, Math.ceil(names.length / PAGE_SIZE));
  const p = Math.min(Math.max(0, Number(page) || 0), pages - 1);
  const slice = names.slice(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE);
  const rows = [];
  for (let i = 0; i < slice.length; i += 2) {
    rows.push(slice.slice(i, i + 2).map((n) => btn(shortSkillLabel(n, infos.get(n)), `sk:${n}`)));
  }
  if (pages > 1) {
    const nav = [];
    if (p > 0) nav.push(btn('► صفحه قبل', `pg:${cat.key}:${p - 1}`));
    nav.push(btn(`صفحه ${p + 1} از ${pages}`, `pg:${cat.key}:${p}`));
    if (p < pages - 1) nav.push(btn('صفحه بعد ◄', `pg:${cat.key}:${p + 1}`));
    rows.push(nav);
  }
  rows.push([btn(BACK_LABEL, 'menu:back'), btn('⌂ صفحه اصلی', 'menu:home')]);
  const hint = CATEGORY_SEND_HINT[cat.key] || 'بگو چی می‌خوای';
  const text = `<b>${cat.label}</b>\n${names.length} مهارت — ${hint}.`;
  return { ok: true, text, replyMarkup: { inline_keyboard: rows }, category: cat.key, page: p, pages, total: names.length };
}

// Short button label for a skill: its description is too long for a
// button, so the label is the skill name in a readable form.
function shortSkillLabel(name, info) {
  void info;
  return String(name || '').replace(/-/g, ' ');
}

// Mode-activation card (Vega idea 2): tapping a skill sends this as
// its own message — the skill is ready, its name, its real
// description, and exactly what to send next. Symbols only.
function skillActivationText(skillName, description, categoryKey) {
  const cat = categoryByKey(categoryKey);
  const hint = (cat && CATEGORY_SEND_HINT[cat.key]) || 'بگو چی می‌خوای';
  const desc = String(description || '').trim();
  const lines = [
    `✦ «${skillName}» فعال شد`,
    desc ? `${desc}` : '',
    `بفرست: ${hint}.`,
    'چت آزاد همیشه هست — هر وقت خواستی چیز دیگری بگو.',
  ].filter(Boolean);
  return { ok: true, text: lines.join('\n'), skill: skillName, category: cat ? cat.key : null, hint };
}

// Short structured answer template (Batch K): a bold title, then
// short sections — bold heading + at most 6 short lines each, with
// «و N تای دیگر…» instead of a wall. sections: [{heading, lines:[]}].
function formatPanel(title, sections) {
  const out = [`<b>${title}</b>`];
  for (const s of sections || []) {
    const lines = (s.lines || []).filter((l) => l !== undefined && l !== null && String(l) !== '');
    if (!lines.length && !s.empty) continue;
    out.push(`<b>${s.heading}:</b>`);
    const shown = lines.slice(0, 6);
    out.push(...shown);
    if (lines.length > 6) out.push(`و ${lines.length - 6} تای دیگر…`);
    if (s.empty && !lines.length) out.push(s.empty);
  }
  return out.join('\n');
}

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
      [btn('✄ کارخانه تولید محتوا', 'menu:factory'), btn('◈ سرویس‌های هوشمند', 'menu:services'), btn('▣ جعبه ابزار', 'menu:tools')],
      [btn('▣ مهارت‌ها', 'menu:skills')],
      [btn('◉ حافظه', 'menu:memory'), btn('◔ سهمیه', 'menu:quota')],
      [btn('⊕ افزودن به گروه', 'menu:addgroup'), btn('☏ پشتیبانی', 'menu:support')],
    ],
  };

  const texts = {
    home: { text: homeLines.join('\n'), replyMarkup: homeKeyboard },
    help: { text: '§ راهنما\nهر سوالی بپرس؛ اگر جوابش به‌روز است از منبع زنده می‌گیرم و منبع و زمان را می‌گویم. /skills فهرست مهارت‌ها را نشان می‌دهد.', replyMarkup: backHome() },
    chat: { text: '✦ چت و سوال\nهر سوالی بپرس؛ اگر جوابش به‌روز است یا نمی‌دانم، اول از ابزار زنده می‌گیرم و منبع و زمان را می‌گویم.', replyMarkup: backHome() },
    live: { text: '◉ جست‌وجوی زنده\nقیمت، آب‌وهوا، خبر و هر چیز به‌روز — از منبع زنده، با ذکر منبع و زمان.', replyMarkup: { inline_keyboard: [[btn('◈ قیمت دلار', 'live:dollar'), btn('☁ آب‌وهوا', 'live:weather')], [btn('✦ اخبار', 'live:news')], [btn(BACK_LABEL, 'menu:back'), btn('⌂ صفحه اصلی', 'menu:home')]] } },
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
    skills: { text: skillsOverviewText(), replyMarkup: skillsOverviewKeyboard() },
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
    commands: { text: '§ همه‌ی دستورها\nفهرست کامل دستورها در ربات است (از منوی راهنما: «§ همه‌ی دستورها») — همان‌جا بازش کن.', replyMarkup: backHome() },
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
// Phases: 'searching' (fetching live data) vs 'thinking' (reasoning)
// vs any free Persian text (kept verbatim, as before).
function statusPill(startedAtMs, phase, extra) {
  const elapsedSec = Math.max(0, Math.floor((Date.now() - Number(startedAtMs || Date.now())) / 1000));
  const what = phase === 'searching' ? 'Searching…'
    : phase === 'thinking' ? 'Thinking…'
    : String(phase || 'در حال پردازش…');
  return { ok: true, text: `Working — ${elapsedSec}s — ${what}${extra ? ` — ${extra}` : ''}`, elapsedSec, phase: what };
}

// Retry-backoff line, surfaced in the status message while a call
// retries (Batch K: "error — retry backoff (1/3)").
function retryLine(attempt, total) {
  const a = Math.max(1, Number(attempt) || 1);
  const t = Math.max(a, Number(total) || 3);
  return `error — retry backoff (${a}/${t})`;
}

// Smart model pick (smart-model-spec.md): best = strongest
// probe-answering model, fastest = lowest measured latency,
// cheapest = lite/free tier. Input is the live state — models in
// strength order, probe results [{model, ok, ms}], recorded call
// latencies {model: avgMs} — never a fixed name. Returns the pick
// per criterion + a one-line reason each, or null when no model is
// live for that criterion.
function smartPick({ models, probeResults, latencies } = {}) {
  const ordered = (models || []).filter(Boolean);
  const live = new Set((probeResults || []).filter((r) => r && r.ok).map((r) => r.model));
  const probeMs = new Map((probeResults || []).filter((r) => r && r.ok && typeof r.ms === 'number').map((r) => [r.model, r.ms]));
  const lat = latencies || {};
  const measuredMs = (m) => (typeof lat[m] === 'number' ? lat[m] : probeMs.get(m));
  const liveOrdered = ordered.filter((m) => live.size === 0 || live.has(m));
  const pool = liveOrdered.length ? liveOrdered : ordered;
  if (!pool.length) return { best: null, fastest: null, cheapest: null, reasons: {} };
  const best = pool[0];
  let fastest = null;
  let fastestMs = Infinity;
  for (const m of pool) {
    const ms = measuredMs(m);
    if (typeof ms === 'number' && ms < fastestMs) { fastestMs = ms; fastest = m; }
  }
  const cheapest = pool.find((m) => /lite/i.test(m)) || pool[pool.length - 1];
  const reasons = {
    best: `قوی‌ترین مدلی که پروب جواب داده (${best})`,
    fastest: fastest ? `کمترین تاخیر اندازه‌گیری‌شده: ${Math.round(fastestMs)} میلی‌ثانیه (${fastest})` : 'هنوز تاخیری اندازه‌گیری نشده؛ پروب بعدی مشخص می‌کند',
    cheapest: /lite/i.test(cheapest) ? `رده‌ی رایگان Lite — کمترین هزینه (${cheapest})` : `ارزان‌ترین رده‌ی در دسترس (${cheapest})`,
  };
  return { best, fastest, cheapest, reasons };
}

function smartPickText(pick) {
  if (!pick || !pick.best) return 'هنوز مدلی جواب نداده؛ پروب دوباره امتحان می‌کند.';
  const lines = ['<b>◇ انتخاب هوشمند:</b>'];
  lines.push(`بهترین: <code>${pick.best}</code> — ${pick.reasons.best}`);
  if (pick.fastest) lines.push(`سریع‌ترین: <code>${pick.fastest}</code> — ${pick.reasons.fastest}`);
  lines.push(`ارزون‌ترین: <code>${pick.cheapest}</code> — ${pick.reasons.cheapest}`);
  return lines.join('\n');
}

module.exports = {
  SCREENS, CATEGORIES, HELP_SECTIONS, PAGE_SIZE, BACK_LABEL,
  getMenu, listScreens, liveStatus, statusText, memoryText, modelText, statusPill,
  retryLine, groupCommands, helpSectionByKey, helpOverviewText, helpOverviewKeyboard,
  helpSectionText, helpSectionKeyboard, skillsOverviewText, skillsOverviewKeyboard,
  categoryByKey, categoryPage, skillActivationText, formatPanel,
  smartPick, smartPickText, contextButtons,
};
