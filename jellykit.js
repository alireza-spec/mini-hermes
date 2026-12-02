// jellykit.js — JellyKit tools wired into Mini-Hermes (v6.2).
//
// JellyKit (jellykit.site) is a free, no-sign-up, no-upload collection
// of 617 client-side browser tools (Images 99, PDF 61, Data 38,
// Developer 134, Text 68, Design 45, Files 17, Utilities 90, Business
// 32, Social 33). Every tool runs locally in the browser; files never
// leave the device. This module lets the bot actually USE them:
//
//   1. NATIVE first — where the bot already does the job for real with
//      its own tools (ffmpeg/ImageMagick for images, pdftotext/poppler
//      and pypdf for PDF, pure Node for base64/hash/JSON/UUID/regex).
//      Same result, no browser round-trip, verified on disk.
//   2. BROWSER — the long tail the bot lacks (PDF compress/rotate,
//      QR, palette, image filters, favicon, text-to-PDF, ...): the
//      headless browser (browse.js session + raw Playwright page)
//      opens the real JellyKit tool page, fills the input, runs it,
//      and returns the real result (text or downloaded file).
//   3. REGISTRY — jellykit-registry.json is a snapshot of JellyKit's
//      own tool registry (444 tools, extracted 2026-12-01 from the
//      site's JS bundle). Any registered id can be attempted through
//      the generic browser driver; unmapped tools are NOT claimed
//      wired — the driver either returns a real verified result or
//      an honest "couldn't drive it" error, never a fake.
//
// HONESTY (standing rule): a tool counts as WIRED only if a real
// implementation runs and its output is verified (file exists +
// size > 0, or text is non-empty and format-valid where checkable).
// Interactive multi-step editors (photo-editor, pdf-editor,
// pdf-studio, markdown-editor), camera tools (webcam-photo) and
// password-gated tools (encrypt-file — needs a password the user
// must supply through the secure flow, never chat) are NOT wired;
// the catalog says so plainly. If jellykit.site is unreachable
// from the box, the browser leg fails honestly and the native leg
// keeps working — the module never pretends the site answered.
//
// SAFETY: browser inputs come only from the user's own text/file;
// no user text ever becomes code. Native file tools use FIXED argv
// arrays (execFile, no shell). Downloads from JellyKit pages are
// saved under the bot's out dir and verified before sending.
'use strict';

const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const browse = require('./browse');

const SITE = 'https://jellykit.site';
const BROWSER_NAV_TIMEOUT_MS = 90000;
const BROWSER_STEP_TIMEOUT_MS = 30000;
// One action-button click may take at most 5 s (bug-sweep 2026-12-02):
// a disabled/slow button must not eat the 30 s download window.
const CLICK_TIMEOUT_MS = 5000;
const CLI_TIMEOUT_MS = 120000;
const MAX_TEXT_IN = 200 * 1024; // 200 KB text input cap (same as skills.js)

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function exec(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: opts.timeoutMs || CLI_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

async function commandExists(bin) {
  return (await exec('command', ['-v', bin], { timeoutMs: 10000 })).code === 0;
}

// Compact a string for alias matching: drop case, ZWNJ/ZWJ, spaces,
// dashes and underscores — same rule as install.js, so 'پی‌تی‌جی‌کالز'
// and 'py-tgcalls' match the same route.
function compact(s) {
  return String(s || '').toLowerCase().replace(/[\u200c\u200d\s\-_.,!?؟«»"']/g, '');
}

function outPath(ctx, stem, ext) {
  const dir = (ctx && ctx.outDir) || path.join(os.tmpdir(), 'mini-hermes-jellykit');
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* already there */ }
  const safe = String(stem || 'jellykit').replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 40) || 'jellykit';
  return path.join(dir, `${safe}-${Date.now()}.${ext}`);
}

function verifyFile(p) {
  try {
    const st = fs.statSync(p);
    return st.isFile() && st.size > 0 ? { ok: true, bytes: st.size } : { ok: false, error: 'فایل خروجی خالی است.' };
  } catch {
    return { ok: false, error: 'فایل خروجی ساخته نشد.' };
  }
}

function textArg(a, keys) {
  for (const k of keys) {
    const v = a && a[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

// ---------------------------------------------------------------------------
// Catalog — curated, verified tools. `via` is the real route:
//   'native' — pure Node or a fixed CLI argv in this box.
//   'browser' — the real JellyKit page, driven headlessly.
//   'native-or-browser' — native when its dependency exists, else the page.
// `kind`: 'text' (text in, text out) or 'file' (file in/out).
// `aliases` are Persian + English names the router matches.
// ---------------------------------------------------------------------------

const TOOLS = {
  // -- native text --
  'base64': { label: 'Base64', labelFa: 'بیس۶۴', category: 'developer', slug: 'base64', kind: 'text', via: 'native', aliases: ['base64', 'بیس64', 'بیس ۶۴', 'بیس۶۴', 'base64encode', 'base64decode'], note: 'کد/دیکد Base64 با Buffer — بدون مرورگر.' },
  'hash-generator': { label: 'Hash Generator', labelFa: 'هش‌ساز', category: 'developer', slug: 'hash-generator', kind: 'text', via: 'native', aliases: ['hash', 'هش', 'sha256', 'sha1', 'sha512', 'md5', 'چکسام', 'checksum', 'hmac'], note: 'MD5/SHA-1/SHA-256/SHA-384/SHA-512 و HMAC با crypto — بدون مرورگر.' },
  'uuid-generator': { label: 'UUID Generator', labelFa: 'یو‌یو‌آی‌دی‌ساز', category: 'developer', slug: 'uuid-generator', kind: 'text', via: 'native', aliases: ['uuid', 'یو‌یو‌آی‌دی', 'یو یو آی دی', 'شناسه یکتا', 'guid'], note: 'UUID نسخه‌ی ۴ و ۷ با crypto — بدون مرورگر.' },
  'json-formatter': { label: 'JSON Formatter', labelFa: 'مرتب‌کننده‌ی JSON', category: 'developer', slug: 'json-formatter', kind: 'text', via: 'native', aliases: ['json', 'جیسون', 'jsonformat', 'jsonformatter', 'مرتب json'], note: 'فرمت/اعتبارسنجی JSON با JSON.parse — بدون مرورگر.' },
  'json-minifier': { label: 'JSON Minifier', labelFa: 'فشرده‌کننده‌ی JSON', category: 'developer', slug: 'json-minifier', kind: 'text', via: 'native', aliases: ['jsonminify', 'minifyjson'], note: 'فشرده‌سازی JSON — بدون مرورگر.' },
  'case-converter': { label: 'Case Converter', labelFa: 'تبدیل حروف', category: 'text', slug: 'case-converter', kind: 'text', via: 'native', aliases: ['case', 'حروف', 'camelcase', 'snakecase', 'titlecase'], note: 'upper/lower/title/camel/snake/kebab — بدون مرورگر.' },
  'url-encoder': { label: 'URL Encoder', labelFa: 'کدکننده‌ی URL', category: 'developer', slug: 'url-encoder', kind: 'text', via: 'native', aliases: ['urlencode', 'urldecode', 'url', 'یو‌آر‌ال'], note: 'encode/decode با encodeURIComponent — بدون مرورگر.' },
  'html-entities': { label: 'HTML Entities', labelFa: 'موجودیت‌های HTML', category: 'developer', slug: 'html-entities', kind: 'text', via: 'native', aliases: ['htmlencode', 'htmldecode', 'htmlentities'], note: 'escape/unescape موجودیت‌های HTML — بدون مرورگر.' },
  'word-counter': { label: 'Word Counter', labelFa: 'شمارنده‌ی کلمه', category: 'text', slug: 'word-counter', kind: 'text', via: 'native', aliases: ['wordcount', 'تعداد کلمه', 'شمارش کلمه', 'wordcounter'], note: 'تعداد کلمه/حرف/خط — بدون مرورگر.' },
  'find-replace': { label: 'Find & Replace', labelFa: 'جست‌وجو و جایگزینی', category: 'text', slug: 'find-replace', kind: 'text', via: 'native', aliases: ['findreplace', 'جایگزین', 'جایگزینی', 'findandreplace'], note: 'جایگزینی متن ساده یا regex — بدون مرورگر.' },
  'regex-tester': { label: 'Regex Tester', labelFa: 'تست رجکس', category: 'developer', slug: 'regex-tester', kind: 'text', via: 'native', aliases: ['regex', 'رجکس', 'regextester', 'عبارت باقاعده'], note: 'تطبیق RegExp با گروه‌های capture — بدون مرورگر.' },
  'password-generator': { label: 'Password Generator', labelFa: 'سازنده‌ی پسورد', category: 'security', slug: 'password-generator', kind: 'text', via: 'native', aliases: ['password', 'پسورد', 'رمز تصادفی', 'passwordgenerator'], note: 'پسورد تصادفی با crypto — بدون مرورگر؛ پسورد ذخیره نمی‌شود.' },
  'csv-to-json': { label: 'CSV to JSON', labelFa: 'CSV به JSON', category: 'data', slug: 'csv-to-json', kind: 'text', via: 'native', aliases: ['csvtojson', 'csvjson'], note: 'تبدیل CSV به JSON (پارسر واقعی با نقل‌قول) — بدون مرورگر.' },
  'json-to-csv': { label: 'JSON to CSV', labelFa: 'JSON به CSV', category: 'data', slug: 'json-to-csv', kind: 'text', via: 'native', aliases: ['jsontocsv', 'jsoncsv'], note: 'تبدیل آرایه‌ی JSON به CSV — بدون مرورگر.' },
  'unit-converter': { label: 'Unit Converter', labelFa: 'تبدیل واحد', category: 'utilities', slug: 'unit-converter', kind: 'text', via: 'native', aliases: ['unit', 'واحد', 'تبدیل واحد', 'unitconverter', 'متر', 'کیلو', 'فارنهایت', 'سلسیوس'], note: 'طول/وزن/دما/داده/زمان/مساحت/حجم/سرعت با جدول ضریب — بدون مرورگر.' },
  'jwt-decoder': { label: 'JWT Decoder', labelFa: 'دیکدر JWT', category: 'developer', slug: 'jwt-decoder', kind: 'text', via: 'native', aliases: ['jwt', 'jwtdecoder', 'توکن'], note: 'دیکد header/payload به‌صورت base64url؛ امضا بررسی نمی‌شود — بدون مرورگر.' },
  'yaml-formatter': { label: 'YAML Formatter', labelFa: 'مرتب‌کننده‌ی YAML', category: 'developer', slug: 'yaml-formatter', kind: 'text', via: 'native-or-browser', aliases: ['yaml', 'یمل', 'yamlformatter'], note: 'با PyYAML وقتی نصب باشد؛ وگرنه صفحه‌ی JellyKit.' },
  // -- native file --
  'image-convert': { label: 'Image Converter', labelFa: 'تبدیل عکس', category: 'images', slug: 'image-convert', kind: 'file', via: 'native', aliases: ['imageconvert', 'تبدیل عکس', 'convertimage', 'jpg-to-png', 'png-to-jpg', 'jpg-to-webp', 'png-to-webp', 'webp-to-jpg', 'عکس به webp', 'عکس به png'], note: 'تبدیل فرمت عکس با ImageMagick یا ffmpeg — فایل واقعی روی دیسک.' },
  'image-resize': { label: 'Image Resizer', labelFa: 'تغییر اندازه‌ی عکس', category: 'images', slug: 'image-resize', kind: 'file', via: 'native', aliases: ['imageresize', 'تغییر اندازه عکس', 'resize', 'سایز عکس', 'resizeimage'], note: 'تغییر اندازه با ImageMagick یا ffmpeg — فایل واقعی روی دیسک.' },
  'image-compress': { label: 'Image Compressor', labelFa: 'فشرده‌کننده‌ی عکس', category: 'images', slug: 'image-compress', kind: 'file', via: 'native', aliases: ['imagecompress', 'فشرده عکس', 'کم حجم عکس', 'compressimage'], note: 'کم‌کردن حجم عکس با ImageMagick یا ffmpeg — فایل واقعی روی دیسک.' },
  'pdf-merge': { label: 'Merge PDF', labelFa: 'ادغام PDF', category: 'pdf', slug: 'pdf-merge', kind: 'file', via: 'native', aliases: ['pdfmerge', 'ادغام pdf', 'مرج pdf', 'ترکیب pdf', 'mergepdf'], note: 'ادغام چند PDF با pypdf — فایل واقعی روی دیسک.' },
  'pdf-split': { label: 'Split PDF', labelFa: 'جدا کردن PDF', category: 'pdf', slug: 'pdf-split', kind: 'file', via: 'native', aliases: ['pdfsplit', 'جدا pdf', 'اسپلیت pdf', 'تقسیم pdf', 'splitpdf'], note: 'جدا کردن صفحات PDF با pypdf (بازه یا همه‌ی صفحات در zip) — فایل واقعی روی دیسک.' },
  'pdf-to-text': { label: 'PDF to Text', labelFa: 'PDF به متن', category: 'pdf', slug: 'pdf-to-text', kind: 'file', via: 'native', aliases: ['pdftext', 'متن pdf', 'استخراج متن pdf', 'pdftotext'], note: 'استخراج متن PDF با pdftotext — متن واقعی، نه حدس.' },
  'pdf-to-images': { label: 'PDF to Images', labelFa: 'PDF به عکس', category: 'pdf', slug: 'pdf-to-images', kind: 'file', via: 'native', aliases: ['pdfimages', 'pdf به عکس', 'pdftoimages', 'pdftopng'], note: 'هر صفحه‌ی PDF یک PNG با pdftoppm — فایل‌های واقعی روی دیسک.' },
  'images-to-pdf': { label: 'Images to PDF', labelFa: 'عکس‌ها به PDF', category: 'pdf', slug: 'images-to-pdf', kind: 'file', via: 'native', aliases: ['imagestopdf', 'عکس به pdf', 'عکسها به pdf'], note: 'ساخت PDF از عکس‌ها با Pillow — فایل واقعی روی دیسک.' },
  // -- browser (JellyKit page) --
  'pdf-compress': { label: 'Compress PDF', labelFa: 'فشرده‌کننده‌ی PDF', category: 'pdf', slug: 'pdf-compress', kind: 'file', via: 'browser', aliases: ['pdfcompress', 'فشرده pdf', 'کم حجم pdf', 'compresspdf'], note: 'صفحه‌ی واقعی JellyKit در مرورگر — فایل خروجی دانلود و تایید می‌شود.' },
  'pdf-rotate': { label: 'Rotate PDF', labelFa: 'چرخش PDF', category: 'pdf', slug: 'pdf-rotate', kind: 'file', via: 'browser', aliases: ['pdfrotate', 'چرخش pdf', 'rotatepdf'], note: 'صفحه‌ی واقعی JellyKit در مرورگر — فایل خروجی دانلود و تایید می‌شود.' },
  'qr-generator': { label: 'QR Code Generator', labelFa: 'سازنده‌ی QR', category: 'utilities', slug: 'qr-generator', kind: 'file', via: 'browser', aliases: ['qr', 'کیو آر', 'کیوآر', 'qrcode', 'بارکد مربعی'], note: 'صفحه‌ی واقعی JellyKit در مرورگر — PNG خروجی دانلود و تایید می‌شود.' },
  'qr-scanner': { label: 'QR Code Scanner', labelFa: 'خواننده‌ی QR', category: 'utilities', slug: 'qr-scanner', kind: 'file', via: 'browser', aliases: ['qrscan', 'خواندن qr', 'اسکن qr'], note: 'صفحه‌ی واقعی JellyKit در مرورگر — متن خوانده‌شده از عکس برمی‌گردد.' },
  'palette-generator': { label: 'Palette Generator', labelFa: 'سازنده‌ی پالت رنگ', category: 'design', slug: 'palette-generator', kind: 'text', via: 'browser', browser: { allowEmpty: true }, aliases: ['palette', 'پالت', 'پالت رنگ', 'palettegenerator'], note: 'صفحه‌ی واقعی JellyKit در مرورگر — پالت تولیدشده برمی‌گردد.' },
  'color-extractor': { label: 'Color Extractor', labelFa: 'استخراج رنگ از عکس', category: 'design', slug: 'color-extractor', kind: 'file', via: 'browser', aliases: ['colorextractor', 'استخراج رنگ', 'رنگ عکس'], note: 'صفحه‌ی واقعی JellyKit در مرورگر — رنگ‌های غالب عکس برمی‌گردند.' },
  'text-to-pdf': { label: 'Text to PDF', labelFa: 'متن به PDF', category: 'pdf', slug: 'text-to-pdf', kind: 'file', via: 'browser', aliases: ['texttopdf', 'متن به pdf'], note: 'صفحه‌ی واقعی JellyKit در مرورگر — PDF خروجی دانلود و تایید می‌شود.' },
  'markdown-to-pdf': { label: 'Markdown to PDF', labelFa: 'مارک‌داون به PDF', category: 'pdf', slug: 'markdown-to-pdf', kind: 'file', via: 'browser', aliases: ['markdowntopdf', 'مارکداون به pdf'], note: 'صفحه‌ی واقعی JellyKit در مرورگر — PDF خروجی دانلود و تایید می‌شود.' },
  'image-filters': { label: 'Image Filters', labelFa: 'فیلترهای عکس', category: 'images', slug: 'image-filters', kind: 'file', via: 'browser', aliases: ['imagefilters', 'فیلتر عکس', 'grayscale-image', 'blur-image', 'sharpen-image', 'sepia-filter', 'سیاه سفید عکس'], note: 'صفحه‌ی واقعی JellyKit در مرورگر — عکس فیلتردار دانلود و تایید می‌شود.' },
  'favicon-generator': { label: 'Favicon Generator', labelFa: 'سازنده‌ی فاوآیکون', category: 'images', slug: 'favicon-generator', kind: 'file', via: 'browser', aliases: ['favicon', 'فاوآیکون', 'favicongenerator', 'آیکون سایت'], note: 'صفحه‌ی واقعی JellyKit در مرورگر — فایل‌های آیکون دانلود و تایید می‌شوند.' },
};

// Tools that exist on JellyKit but are NOT one-shot wired — named
// honestly, never attempted silently.
const NOT_WIRED = {
  'photo-editor': 'ویرایشگر چندمرحله‌ای عکس است (برش/لایه/حاشیه‌نویسی با دست) — با یک دستور یک‌مرحله‌ای نمی‌شود صادقانه انجامش داد.',
  'pdf-editor': 'ویرایشگر چندمرحله‌ای PDF است — با یک دستور یک‌مرحله‌ای نمی‌شود صادقانه انجامش داد.',
  'pdf-studio': 'استودیوی چندمرحله‌ای PDF است — با یک دستور یک‌مرحله‌ای نمی‌شود صادقانه انجامش داد.',
  'markdown-editor': 'ویرایشگر تعاملی مارک‌داون است — برای تبدیل یک‌مرحله‌ای از markdown-to-pdf استفاده کن.',
  'webcam-photo': 'به دوربین نیاز دارد — ربات دوربین ندارد.',
  'encrypt-file': 'به رمزی نیاز دارد که باید از مسیر امن برسد، نه چت — فعلاً وصل نیست.',
  'decrypt-file': 'به رمزی نیاز دارد که باید از مسیر امن برسد، نه چت — فعلاً وصل نیست.',
  'pdf-sign': 'به جای امضا روی صفحه نیاز دارد (تعاملی) — فعلاً وصل نیست.',
};

const CATEGORIES = [
  { key: 'images', label: 'Images', labelFa: 'عکس' },
  { key: 'pdf', label: 'PDF', labelFa: 'PDF' },
  { key: 'data', label: 'Data', labelFa: 'داده' },
  { key: 'developer', label: 'Developer', labelFa: 'برنامه‌نویس' },
  { key: 'text', label: 'Text', labelFa: 'متن' },
  { key: 'design', label: 'Design', labelFa: 'طراحی' },
  { key: 'files', label: 'Files', labelFa: 'فایل' },
  { key: 'utilities', label: 'Utilities', labelFa: 'ابزارها' },
  { key: 'business', label: 'Business', labelFa: 'کسب‌وکار' },
  { key: 'social', label: 'Social', labelFa: 'اجتماعی' },
  { key: 'security', label: 'Security', labelFa: 'امنیت' },
  { key: 'media', label: 'Media', labelFa: 'رسانه' },
];

// Registry snapshot (jellykit-registry.json): the site's own tool list.
// Loaded lazily — the file may be absent in a minimal checkout.
let registryCache = null;
function loadRegistry() {
  if (registryCache) return registryCache;
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'jellykit-registry.json'), 'utf8');
    const list = JSON.parse(raw);
    registryCache = Array.isArray(list) ? list : [];
  } catch {
    registryCache = [];
  }
  return registryCache;
}

function resolveToolKey(input) {
  const c = compact(input);
  if (!c) return null;
  if (TOOLS[c]) return c;
  for (const [key, t] of Object.entries(TOOLS)) {
    if (compact(key) === c) return key;
    if ((t.aliases || []).some((a) => compact(a) === c)) return key;
    if (compact(t.slug) === c) return key;
  }
  return null;
}

function findRegistryTool(input) {
  const c = compact(input);
  const list = loadRegistry();
  return list.find((t) => compact(t.id) === c)
    || list.find((t) => compact(t.name) === c)
    || null;
}

function toolUrl(tool) {
  return `${SITE}/tools/${tool.slug}/`;
}

// ---------------------------------------------------------------------------
// NATIVE text tools (pure Node — no browser, no network)
// ---------------------------------------------------------------------------

function nativeBase64(args) {
  const text = textArg(args, ['text', 'query', 'input']);
  if (!text) return { ok: false, error: 'متنی برای کد/دیکد Base64 بده.' };
  const dir = String(args.direction || args.dir || '').toLowerCase();
  if (dir === 'decode' || /^(decode|دیکد|رمزگشایی)/.test(compact(textArg(args, ['action'])))) {
    try {
      const out = Buffer.from(text.replace(/\s+/g, ''), 'base64').toString('utf8');
      if (!out) return { ok: false, error: 'ورودی Base64 معتبر نیست.' };
      return { ok: true, kind: 'text', output: out, detailFa: 'دیکد Base64 انجام شد.' };
    } catch {
      return { ok: false, error: 'ورودی Base64 معتبر نیست.' };
    }
  }
  return { ok: true, kind: 'text', output: Buffer.from(text, 'utf8').toString('base64'), detailFa: 'کد Base64 انجام شد.' };
}

function nativeHash(args) {
  const text = textArg(args, ['text', 'query', 'input']);
  if (!text) return { ok: false, error: 'متنی برای هش بده.' };
  const algo = String(args.algorithm || args.algo || 'sha256').toLowerCase().replace(/[^a-z0-9]/g, '');
  const allowed = ['md5', 'sha1', 'sha256', 'sha384', 'sha512'];
  const a = allowed.includes(algo) ? algo : 'sha256';
  const key = textArg(args, ['key', 'hmacKey']);
  try {
    const h = key ? crypto.createHmac(a, key) : crypto.createHash(a);
    h.update(text, 'utf8');
    return { ok: true, kind: 'text', output: h.digest('hex'), detailFa: `هش ${a.toUpperCase()}${key ? ' (HMAC)' : ''} ساخته شد.` };
  } catch (e) {
    return { ok: false, error: `هش ساخته نشد: ${e.message}` };
  }
}

function uuidV7() {
  const ms = BigInt(Date.now());
  const b = Buffer.alloc(16);
  b.writeBigUInt64BE(ms << 16n, 0);
  crypto.randomFillSync(b, 6, 10);
  b[6] = (b[6] & 0x0f) | 0x70; // version 7
  b[8] = (b[8] & 0x3f) | 0x80; // variant 10
  const hex = b.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function nativeUuid(args) {
  const ver = String(args.version || 'v4').toLowerCase();
  const n = Math.min(Math.max(parseInt(args.count, 10) || 1, 1), 20);
  const out = [];
  for (let i = 0; i < n; i++) out.push(ver === 'v7' ? uuidV7() : crypto.randomUUID());
  return { ok: true, kind: 'text', output: out.join('\n'), detailFa: `${n} شناسه‌ی UUID نسخه‌ی ${ver === 'v7' ? '۷' : '۴'} ساخته شد.` };
}

function nativeJson(args) {
  const text = textArg(args, ['text', 'query', 'input']);
  if (!text) return { ok: false, error: 'متن JSON را بده.' };
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: `JSON معتبر نیست: ${e.message}` };
  }
  const mode = String(args.mode || args.action || 'format').toLowerCase();
  if (mode === 'minify' || mode === 'min') {
    return { ok: true, kind: 'text', output: JSON.stringify(parsed), detailFa: 'JSON فشرده شد.' };
  }
  if (mode === 'sort' || mode === 'sortkeys') {
    const sortDeep = (v) => {
      if (Array.isArray(v)) return v.map(sortDeep);
      if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortDeep(v[k])]));
      return v;
    };
    return { ok: true, kind: 'text', output: JSON.stringify(sortDeep(parsed), null, 2), detailFa: 'کلیدهای JSON مرتب شدند.' };
  }
  return { ok: true, kind: 'text', output: JSON.stringify(parsed, null, 2), detailFa: 'JSON مرتب شد و معتبر است.' };
}

function nativeCase(args) {
  const text = textArg(args, ['text', 'query', 'input']);
  if (!text) return { ok: false, error: 'متنی برای تبدیل حروف بده.' };
  const mode = String(args.mode || args.case || 'title').toLowerCase();
  const words = text.split(/[\s_-]+/).filter(Boolean);
  const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w);
  let out;
  if (mode === 'upper') out = text.toUpperCase();
  else if (mode === 'lower') out = text.toLowerCase();
  else if (mode === 'camel') out = words.map((w, i) => (i === 0 ? w.toLowerCase() : cap(w))).join('');
  else if (mode === 'pascal') out = words.map(cap).join('');
  else if (mode === 'snake') out = words.map((w) => w.toLowerCase()).join('_');
  else if (mode === 'kebab') out = words.map((w) => w.toLowerCase()).join('-');
  else if (mode === 'constant') out = words.map((w) => w.toUpperCase()).join('_');
  else out = words.map(cap).join(' ');
  return { ok: true, kind: 'text', output: out, detailFa: `حروف به حالت ${mode} تبدیل شد.` };
}

function nativeUrl(args) {
  const text = textArg(args, ['text', 'query', 'input']);
  if (!text) return { ok: false, error: 'متنی برای کد/دیکد URL بده.' };
  const dir = String(args.direction || args.dir || '').toLowerCase();
  try {
    if (dir === 'decode') return { ok: true, kind: 'text', output: decodeURIComponent(text), detailFa: 'دیکد URL انجام شد.' };
    return { ok: true, kind: 'text', output: encodeURIComponent(text), detailFa: 'کد URL انجام شد.' };
  } catch {
    return { ok: false, error: 'ورودی URL معتبر نیست.' };
  }
}

function nativeHtmlEntities(args) {
  const text = textArg(args, ['text', 'query', 'input']);
  if (!text) return { ok: false, error: 'متنی برای تبدیل موجودیت HTML بده.' };
  const dir = String(args.direction || args.dir || '').toLowerCase();
  if (dir === 'decode') {
    const out = text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos|nbsp);/g, (m, e) => {
      if (e === 'amp') return '&';
      if (e === 'lt') return '<';
      if (e === 'gt') return '>';
      if (e === 'quot') return '"';
      if (e === 'apos') return "'";
      if (e === 'nbsp') return ' ';
      if (e.startsWith('#x')) return String.fromCodePoint(parseInt(e.slice(2), 16));
      if (e.startsWith('#')) return String.fromCodePoint(parseInt(e.slice(1), 10));
      return m;
    });
    return { ok: true, kind: 'text', output: out, detailFa: 'دیکد موجودیت‌های HTML انجام شد.' };
  }
  const out = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
  return { ok: true, kind: 'text', output: out, detailFa: 'کد موجودیت‌های HTML انجام شد.' };
}

function nativeWordCount(args) {
  const text = textArg(args, ['text', 'query', 'input']);
  if (!text) return { ok: false, error: 'متنی برای شمارش بده.' };
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const chars = text.length;
  const charsNoSpace = text.replace(/\s+/g, '').length;
  const lines = text.split(/\n/).length;
  return { ok: true, kind: 'text', output: `کلمه: ${words}\nحرف: ${chars}\nحرف بدون فاصله: ${charsNoSpace}\nخط: ${lines}`, detailFa: 'شمارش انجام شد.' };
}

function nativeFindReplace(args) {
  const text = textArg(args, ['text', 'query', 'input']);
  const find = textArg(args, ['find', 'search', 'from']);
  const replace = args.replace !== undefined ? String(args.replace) : (args.to !== undefined ? String(args.to) : '');
  if (!text) return { ok: false, error: 'متن ورودی را بده.' };
  if (!find) return { ok: false, error: 'عبارت جست‌وجو را بده.' };
  let out;
  let count = 0;
  if (args.regex) {
    try {
      const re = new RegExp(find, 'g');
      out = text.replace(re, (m) => { count++; return replace; });
    } catch (e) {
      return { ok: false, error: `رجکس معتبر نیست: ${e.message}` };
    }
  } else {
    out = text.split(find).join(replace);
    count = text.split(find).length - 1;
  }
  return { ok: true, kind: 'text', output: out, detailFa: `${count} جایگزینی انجام شد.` };
}

function nativeRegex(args) {
  const text = textArg(args, ['text', 'query', 'input']);
  const pattern = textArg(args, ['pattern', 'regex', 'find']);
  if (!pattern) return { ok: false, error: 'الگوی رجکس را بده.' };
  if (!text) return { ok: false, error: 'متنی برای تست بده.' };
  let re;
  try {
    re = new RegExp(pattern, String(args.flags || 'g'));
  } catch (e) {
    return { ok: false, error: `رجکس معتبر نیست: ${e.message}` };
  }
  const matches = [...text.matchAll(new RegExp(pattern, 'g'))].map((m) => m[0]);
  if (!matches.length) return { ok: true, kind: 'text', output: 'هیچ تطابقی پیدا نشد.', detailFa: 'رجکس اجرا شد؛ تطابقی نبود.' };
  return { ok: true, kind: 'text', output: matches.slice(0, 50).join('\n'), detailFa: `${matches.length} تطابق پیدا شد.` };
}

function nativePassword(args) {
  const len = Math.min(Math.max(parseInt(args.length, 10) || 16, 4), 128);
  const sets = [];
  if (args.symbols !== false) sets.push('!@#$%^&*()-_=+[]{};:,.<>?');
  if (args.digits !== false) sets.push('0123456789');
  if (args.upper !== false) sets.push('ABCDEFGHJKLMNPQRSTUVWXYZ');
  if (args.lower !== false) sets.push('abcdefghjkmnpqrstuvwxyz');
  const alphabet = sets.join('');
  let out = '';
  const bytes = crypto.randomBytes(len);
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return { ok: true, kind: 'text', output: out, detailFa: `پسورد ${len} حرفی ساخته شد (ذخیره نمی‌شود).` };
}

function parseCsvLine(line) {
  const cells = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { cells.push(cur); cur = ''; }
    else cur += ch;
  }
  cells.push(cur);
  return cells;
}

function nativeCsvToJson(args) {
  const text = textArg(args, ['text', 'query', 'input']);
  if (!text) return { ok: false, error: 'متن CSV را بده.' };
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { ok: false, error: 'CSV دست‌کم یک سطر سرستون و یک سطر داده می‌خواهد.' };
  const headers = parseCsvLine(lines[0]);
  const rows = lines.slice(1).map((l) => {
    const cells = parseCsvLine(l);
    const obj = {};
    headers.forEach((h, i) => { obj[h.trim() || `col${i + 1}`] = cells[i] !== undefined ? cells[i] : ''; });
    return obj;
  });
  return { ok: true, kind: 'text', output: JSON.stringify(rows, null, 2), detailFa: `${rows.length} سطر CSV به JSON تبدیل شد.` };
}

function nativeJsonToCsv(args) {
  const text = textArg(args, ['text', 'query', 'input']);
  if (!text) return { ok: false, error: 'متن JSON را بده.' };
  let parsed;
  try { parsed = JSON.parse(text); } catch (e) { return { ok: false, error: `JSON معتبر نیست: ${e.message}` }; }
  if (!Array.isArray(parsed) || !parsed.length || typeof parsed[0] !== 'object') {
    return { ok: false, error: 'JSON باید آرایه‌ای از آبجکت‌ها باشد.' };
  }
  const headers = [...new Set(parsed.flatMap((r) => Object.keys(r)))];
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.join(','), ...parsed.map((r) => headers.map((h) => esc(r[h])).join(','))];
  return { ok: true, kind: 'text', output: lines.join('\n'), detailFa: `${parsed.length} سطر JSON به CSV تبدیل شد.` };
}

const UNIT_TABLES = {
  length: { base: 'm', units: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 } },
  weight: { base: 'kg', units: { mg: 0.000001, g: 0.001, kg: 1, t: 1000, oz: 0.028349523125, lb: 0.45359237 } },
  data: { base: 'B', units: { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4, bit: 0.125, Kbit: 128, Mbit: 131072 } },
  time: { base: 's', units: { ms: 0.001, s: 1, min: 60, h: 3600, day: 86400, week: 604800 } },
  area: { base: 'm2', units: { cm2: 0.0001, m2: 1, km2: 1000000, ha: 10000, acre: 4046.8564224, ft2: 0.09290304 } },
  volume: { base: 'L', units: { mL: 0.001, L: 1, m3: 1000, gal: 3.785411784, cup: 0.2365882365, tbsp: 0.0147867648 } },
  speed: { base: 'mps', units: { mps: 1, kmph: 1 / 3.6, mph: 0.44704, knot: 0.514444444 } },
};

function nativeUnit(args) {
  const value = parseFloat(String(args.value !== undefined ? args.value : textArg(args, ['value', 'text', 'query'])));
  const from = String(args.from || '').toLowerCase();
  const to = String(args.to || '').toLowerCase();
  if (!Number.isFinite(value)) return { ok: false, error: 'عدد و واحد مبدا و مقصد را بده؛ مثلاً «۵ کیلومتر به متر».' };
  if (!from || !to) return { ok: false, error: 'واحد مبدا و مقصد را بده؛ مثلاً «۵ کیلومتر به متر».' };
  if ((from === 'c' || from === 'f' || from === 'k') && (to === 'c' || to === 'f' || to === 'k')) {
    const toC = from === 'c' ? value : from === 'f' ? (value - 32) * 5 / 9 : value - 273.15;
    const out = to === 'c' ? toC : to === 'f' ? toC * 9 / 5 + 32 : toC + 273.15;
    return { ok: true, kind: 'text', output: `${value} ${from.toUpperCase()} = ${Math.round(out * 1000) / 1000} ${to.toUpperCase()}`, detailFa: 'تبدیل دما انجام شد.' };
  }
  for (const [family, table] of Object.entries(UNIT_TABLES)) {
    const f = table.units[from];
    const t = table.units[to];
    if (f !== undefined && t !== undefined) {
      const out = (value * f) / t;
      return { ok: true, kind: 'text', output: `${value} ${from} = ${Math.round(out * 1000000) / 1000000} ${to}`, detailFa: `تبدیل ${family} انجام شد.` };
    }
  }
  return { ok: false, error: `واحد «${from}» یا «${to}» را نمی‌شناسم. واحدهای پشتیبانی‌شده: طول (mm/cm/m/km/in/ft/mi)، وزن (mg/g/kg/t/oz/lb)، دما (C/F/K)، داده (B/KB/MB/GB)، زمان، مساحت، حجم، سرعت.` };
}

function nativeJwt(args) {
  const text = textArg(args, ['text', 'query', 'input', 'token']);
  if (!text) return { ok: false, error: 'توکن JWT را بده.' };
  const parts = text.trim().split('.');
  if (parts.length !== 3) return { ok: false, error: 'توکن JWT باید سه بخش جدا با نقطه داشته باشد.' };
  const dec = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  try {
    const header = JSON.parse(dec(parts[0]));
    const payload = JSON.parse(dec(parts[1]));
    return { ok: true, kind: 'text', output: `header:\n${JSON.stringify(header, null, 2)}\n\npayload:\n${JSON.stringify(payload, null, 2)}\n\n(امضا بررسی نمی‌شود — فقط دیکد.)`, detailFa: 'JWT دیکد شد.' };
  } catch {
    return { ok: false, error: 'بخش‌های JWT قابل خواندن نیستند.' };
  }
}

async function nativeYaml(args) {
  const text = textArg(args, ['text', 'query', 'input']);
  if (!text) return { ok: false, error: 'متن YAML را بده.' };
  const probe = await exec('python3', ['-c', 'import yaml']);
  if (probe.code !== 0) return { ok: false, needBrowser: true, error: 'PyYAML در باکس نصب نیست.' };
  const script = 'import sys, yaml\ntry:\n    d = yaml.safe_load(sys.stdin.read())\n    print(yaml.dump(d, allow_unicode=True, sort_keys=False))\nexcept Exception as e:\n    print("YAML_ERROR:" + str(e))\n    sys.exit(1)\n';
  const r = await new Promise((resolve) => {
    const { spawn } = require('node:child_process');
    const p = spawn('python3', ['-c', script], { timeout: 30000 });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => resolve({ code, out, err }));
    p.on('error', (e) => resolve({ code: 1, out: '', err: e.message }));
    p.stdin.write(text);
    p.stdin.end();
  });
  if (r.code !== 0 || r.out.startsWith('YAML_ERROR:')) {
    return { ok: false, error: `YAML معتبر نیست: ${(r.out.replace('YAML_ERROR:', '') || r.err).trim().slice(0, 200)}` };
  }
  return { ok: true, kind: 'text', output: r.out.trim(), detailFa: 'YAML خوانده و مرتب شد (با PyYAML).' };
}

// ---------------------------------------------------------------------------
// NATIVE file tools (fixed CLI argv — ImageMagick/ffmpeg, poppler, pypdf)
// ---------------------------------------------------------------------------

const IMAGE_FORMATS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'tiff'];

function extOf(p) {
  return String(p || '').split('.').pop().toLowerCase();
}

async function nativeImageConvert(args, ctx) {
  const file = textArg(args, ['file', 'inFile']);
  if (!file) return { ok: false, error: 'فایل عکس را بده.' };
  if (!fs.existsSync(file)) return { ok: false, error: `فایل «${file}» پیدا نشد.` };
  const format = String(args.format || args.to || 'webp').toLowerCase().replace(/^\./, '');
  if (!IMAGE_FORMATS.includes(format)) return { ok: false, error: `فرمت «${format}» پشتیبانی نمی‌شود: ${IMAGE_FORMATS.join('، ')}.` };
  const out = args.outFile || outPath(ctx, 'image-convert', format === 'jpeg' ? 'jpg' : format);
  const hasConvert = await commandExists('convert');
  let r;
  if (hasConvert) r = await exec('convert', [file, out]);
  else r = await exec('ffmpeg', ['-y', '-i', file, out]);
  if (r.code !== 0) return { ok: false, error: `تبدیل عکس نشد: ${(r.stderr || r.stdout || '').trim().slice(0, 200)}` };
  const v = verifyFile(out);
  if (!v.ok) return v;
  return { ok: true, kind: 'file', out, bytes: v.bytes, detailFa: `عکس به ${format.toUpperCase()} تبدیل شد (${v.bytes} بایت).` };
}

async function nativeImageResize(args, ctx) {
  const file = textArg(args, ['file', 'inFile']);
  if (!file) return { ok: false, error: 'فایل عکس را بده.' };
  if (!fs.existsSync(file)) return { ok: false, error: `فایل «${file}» پیدا نشد.` };
  const w = parseInt(args.width, 10);
  const h = parseInt(args.height, 10);
  if (!w && !h) return { ok: false, error: 'عرض یا ارتفاع جدید را بده؛ مثلاً «۸۰۰» یا «۸۰۰×۶۰۰».' };
  const ext = extOf(file) === 'jpeg' ? 'jpg' : extOf(file);
  const out = args.outFile || outPath(ctx, 'image-resize', IMAGE_FORMATS.includes(ext) ? ext : 'png');
  const size = `${w || ''}x${h || ''}`;
  const hasConvert = await commandExists('convert');
  let r;
  if (hasConvert) r = await exec('convert', [file, '-resize', size, out]);
  else {
    const vf = w && h ? `scale=${w}:${h}` : w ? `scale=${w}:-2` : `scale=-2:${h}`;
    r = await exec('ffmpeg', ['-y', '-i', file, '-vf', vf, out]);
  }
  if (r.code !== 0) return { ok: false, error: `تغییر اندازه نشد: ${(r.stderr || r.stdout || '').trim().slice(0, 200)}` };
  const v = verifyFile(out);
  if (!v.ok) return v;
  return { ok: true, kind: 'file', out, bytes: v.bytes, detailFa: `اندازه‌ی عکس به ${size} تغییر کرد (${v.bytes} بایت).` };
}

async function nativeImageCompress(args, ctx) {
  const file = textArg(args, ['file', 'inFile']);
  if (!file) return { ok: false, error: 'فایل عکس را بده.' };
  if (!fs.existsSync(file)) return { ok: false, error: `فایل «${file}» پیدا نشد.` };
  const quality = Math.min(Math.max(parseInt(args.quality, 10) || 80, 1), 100);
  const ext = extOf(file) === 'jpeg' ? 'jpg' : extOf(file);
  const out = args.outFile || outPath(ctx, 'image-compress', IMAGE_FORMATS.includes(ext) ? ext : 'jpg');
  const hasConvert = await commandExists('convert');
  let r;
  if (hasConvert) r = await exec('convert', [file, '-strip', '-quality', String(quality), out]);
  else r = await exec('ffmpeg', ['-y', '-i', file, '-q:v', String(Math.round((100 - quality) / 10) + 1), out]);
  if (r.code !== 0) return { ok: false, error: `فشرده‌سازی عکس نشد: ${(r.stderr || r.stdout || '').trim().slice(0, 200)}` };
  const v = verifyFile(out);
  if (!v.ok) return v;
  const before = fs.statSync(file).size;
  return { ok: true, kind: 'file', out, bytes: v.bytes, detailFa: `عکس فشرده شد: ${before} ← ${v.bytes} بایت (کیفیت ${quality}).` };
}

const PYPDF_MERGE_SCRIPT = 'import sys\nfrom pypdf import PdfWriter\nw = PdfWriter()\nfor p in sys.argv[1:-1]:\n    w.append(p)\nwith open(sys.argv[-1], "wb") as f:\n    w.write(f)\nprint("merged", len(sys.argv) - 2)\n';

const PYPDF_SPLIT_SCRIPT = 'import sys, os\nfrom pypdf import PdfReader, PdfWriter\nsrc = sys.argv[1]\noutdir = sys.argv[2]\nmode = sys.argv[3]\nr = PdfReader(src)\nif mode == "all":\n    for i, page in enumerate(r.pages):\n        w = PdfWriter()\n        w.add_page(page)\n        with open(os.path.join(outdir, "page-%03d.pdf" % (i + 1)), "wb") as f:\n            w.write(f)\n    print("split", len(r.pages))\nelse:\n    a, b = mode.split("-")\n    a = max(int(a) - 1, 0)\n    b = min(int(b), len(r.pages))\n    w = PdfWriter()\n    for i in range(a, b):\n        w.add_page(r.pages[i])\n    with open(os.path.join(outdir, "range.pdf"), "wb") as f:\n        w.write(f)\n    print("split", b - a)\n';

async function nativePdfMerge(args, ctx) {
  const files = Array.isArray(args.files) ? args.files : (textArg(args, ['file', 'inFile']) ? [textArg(args, ['file', 'inFile'])] : []);
  if (files.length < 2) return { ok: false, error: 'ادغام دست‌کم دو فایل PDF می‌خواهد.' };
  for (const f of files) if (!fs.existsSync(f)) return { ok: false, error: `فایل «${f}» پیدا نشد.` };
  const out = args.outFile || outPath(ctx, 'pdf-merge', 'pdf');
  const r = await exec('python3', ['-c', PYPDF_MERGE_SCRIPT, ...files, out]);
  if (r.code !== 0) return { ok: false, error: `ادغام PDF نشد: ${(r.stderr || r.stdout || '').trim().slice(0, 200)}` };
  const v = verifyFile(out);
  if (!v.ok) return v;
  return { ok: true, kind: 'file', out, bytes: v.bytes, detailFa: `${files.length} فایل PDF ادغام شد (${v.bytes} بایت).` };
}

async function nativePdfSplit(args, ctx) {
  const file = textArg(args, ['file', 'inFile']);
  if (!file) return { ok: false, error: 'فایل PDF را بده.' };
  if (!fs.existsSync(file)) return { ok: false, error: `فایل «${file}» پیدا نشد.` };
  const mode = String(args.pages || args.range || 'all').toLowerCase();
  if (mode !== 'all' && !/^\d+-\d+$/.test(mode)) {
    return { ok: false, error: 'بازه‌ی صفحات را بده؛ مثلاً «۱-۵» یا «همه».' };
  }
  const dir = (ctx && ctx.outDir) || path.join(os.tmpdir(), 'mini-hermes-jellykit');
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* already there */ }
  const r = await exec('python3', ['-c', PYPDF_SPLIT_SCRIPT, file, dir, mode]);
  if (r.code !== 0) return { ok: false, error: `جدا کردن PDF نشد: ${(r.stderr || r.stdout || '').trim().slice(0, 200)}` };
  if (mode === 'all') {
    const pages = fs.readdirSync(dir).filter((f) => /^page-\d+\.pdf$/.test(f)).sort();
    if (!pages.length) return { ok: false, error: 'هیچ صفحه‌ای جدا نشد.' };
    const zipOut = args.outFile || outPath(ctx, 'pdf-split', 'zip');
    const z = await exec('zip', ['-j', '-q', zipOut, ...pages.map((p) => path.join(dir, p))]);
    if (z.code !== 0) return { ok: false, error: 'ساخت zip صفحات نشد.' };
    const v = verifyFile(zipOut);
    if (!v.ok) return v;
    return { ok: true, kind: 'file', out: zipOut, bytes: v.bytes, detailFa: `PDF به ${pages.length} صفحه جدا شد (zip، ${v.bytes} بایت).` };
  }
  const out = path.join(dir, 'range.pdf');
  const v = verifyFile(out);
  if (!v.ok) return v;
  return { ok: true, kind: 'file', out, bytes: v.bytes, detailFa: `صفحات ${mode} از PDF جدا شد (${v.bytes} بایت).` };
}

async function nativePdfToText(args, ctx) {
  const file = textArg(args, ['file', 'inFile']);
  if (!file) return { ok: false, error: 'فایل PDF را بده.' };
  if (!fs.existsSync(file)) return { ok: false, error: `فایل «${file}» پیدا نشد.` };
  const out = args.outFile || outPath(ctx, 'pdf-text', 'txt');
  const r = await exec('pdftotext', ['-layout', file, out]);
  if (r.code !== 0) return { ok: false, error: `استخراج متن PDF نشد: ${(r.stderr || r.stdout || '').trim().slice(0, 200)}` };
  const v = verifyFile(out);
  if (!v.ok) return { ok: false, error: 'استخراج متن PDF نشد.' };
  const text = fs.readFileSync(out, 'utf8').trim();
  if (!text) return { ok: false, error: 'PDF متنی برای استخراج نداشت (شاید اسکن‌شده است).' };
  return { ok: true, kind: 'text', output: text.slice(0, 12000), out, bytes: v.bytes, detailFa: `متن PDF استخراج شد (${text.length} حرف).` };
}

async function nativePdfToImages(args, ctx) {
  const file = textArg(args, ['file', 'inFile']);
  if (!file) return { ok: false, error: 'فایل PDF را بده.' };
  if (!fs.existsSync(file)) return { ok: false, error: `فایل «${file}» پیدا نشد.` };
  const dir = (ctx && ctx.outDir) || path.join(os.tmpdir(), 'mini-hermes-jellykit');
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* already there */ }
  const prefix = path.join(dir, `pdfimg-${Date.now()}`);
  const r = await exec('pdftoppm', ['-png', '-r', String(parseInt(args.dpi, 10) || 150), file, prefix]);
  if (r.code !== 0) return { ok: false, error: `تبدیل PDF به عکس نشد: ${(r.stderr || r.stdout || '').trim().slice(0, 200)}` };
  const imgs = fs.readdirSync(dir).filter((f) => f.startsWith(path.basename(prefix)) && f.endsWith('.png')).sort();
  if (!imgs.length) return { ok: false, error: 'هیچ صفحه‌ای به عکس تبدیل نشد.' };
  const zipOut = args.outFile || outPath(ctx, 'pdf-images', 'zip');
  const z = await exec('zip', ['-j', '-q', zipOut, ...imgs.map((p) => path.join(dir, p))]);
  if (z.code !== 0) return { ok: false, error: 'ساخت zip عکس‌ها نشد.' };
  const v = verifyFile(zipOut);
  if (!v.ok) return v;
  return { ok: true, kind: 'file', out: zipOut, bytes: v.bytes, detailFa: `${imgs.length} صفحه‌ی PDF به عکس تبدیل شد (zip، ${v.bytes} بایت).` };
}

async function nativeImagesToPdf(args, ctx) {
  const files = Array.isArray(args.files) ? args.files : (textArg(args, ['file', 'inFile']) ? [textArg(args, ['file', 'inFile'])] : []);
  if (!files.length) return { ok: false, error: 'دست‌کم یک فایل عکس بده.' };
  for (const f of files) if (!fs.existsSync(f)) return { ok: false, error: `فایل «${f}» پیدا نشد.` };
  const out = args.outFile || outPath(ctx, 'images-pdf', 'pdf');
  const script = 'import sys\nfrom PIL import Image\nimgs = [Image.open(p).convert("RGB") for p in sys.argv[1:-1]]\nimgs[0].save(sys.argv[-1], save_all=True, append_images=imgs[1:])\nprint("pdf", len(imgs))\n';
  const r = await exec('python3', ['-c', script, ...files, out]);
  if (r.code !== 0) return { ok: false, error: `ساخت PDF از عکس نشد: ${(r.stderr || r.stdout || '').trim().slice(0, 200)}` };
  const v = verifyFile(out);
  if (!v.ok) return v;
  return { ok: true, kind: 'file', out, bytes: v.bytes, detailFa: `PDF از ${files.length} عکس ساخته شد (${v.bytes} بایت).` };
}

// ---------------------------------------------------------------------------
// BROWSER driver — the real JellyKit page, driven headlessly.
// Generic and defensive: the tool shell renders one input area, an
// optional action button and an output area (or a download). The
// driver fills, clicks, waits, reads, and VERIFIES — if it cannot
// find the input or the output, it says so plainly, never fakes.
// ---------------------------------------------------------------------------

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fillFirstInput(page, text) {
  // Prefer a real textarea; fall back to a text input.
  const ta = page.locator('textarea:not([readonly])').first();
  if ((await ta.count().catch(() => 0)) > 0) {
    await ta.fill(text, { timeout: BROWSER_STEP_TIMEOUT_MS });
    return 'textarea';
  }
  const inp = page.locator('input[type="text"], input:not([type])').first();
  if ((await inp.count().catch(() => 0)) > 0) {
    await inp.fill(text, { timeout: BROWSER_STEP_TIMEOUT_MS });
    return 'input';
  }
  return null;
}

async function readTextOutput(page, spec) {
  // 1. A readonly output textarea (most text tools).
  const ro = page.locator('textarea[readonly]').first();
  if ((await ro.count().catch(() => 0)) > 0) {
    const v = (await ro.inputValue().catch(() => '')).trim();
    if (v) return v;
  }
  // 2. A second textarea (input is the first, output the last).
  const all = page.locator('textarea');
  const n = await all.count().catch(() => 0);
  if (n >= 2) {
    const v = (await all.nth(n - 1).inputValue().catch(() => '')).trim();
    if (v) return v;
  }
  // 3. <pre>/<code> result blocks.
  const pre = page.locator('pre, code').first();
  if ((await pre.count().catch(() => 0)) > 0) {
    const v = (await pre.innerText().catch(() => '')).trim();
    if (v) return v;
  }
  // 4. A pattern match over the whole page text (caller supplies it).
  if (spec && spec.pattern) {
    const body = await page.evaluate(() => document.body ? document.body.innerText : '').catch(() => '');
    const m = body.match(spec.pattern);
    if (m) return m[0];
  }
  return '';
}

async function clickActionButton(page, actionLabel) {
  // Bug-sweep 2026-12-02 (qr-generator live smoke): two defects here.
  // (1) Only the 'button' role was tried — the QR page is a JS app
  // whose Download control is an <a download> LINK, so no button was
  // found and the driver fell through to a 'Generate' button, then
  // waited for a download that never came. The link role is now tried
  // for every label. (2) The click used the 30 s step timeout and its
  // failure was swallowed (.catch(() => {})) while the label was still
  // returned as "clicked" — a disabled/slow button ate the whole
  // download window and lied about it. The click is now bounded to
  // 5 s and a failed click falls through to the next role/label;
  // null means nothing was actually clicked.
  const labels = [];
  if (actionLabel) labels.push(actionLabel);
  labels.push('Download', 'Generate', 'Convert', 'Format', 'Create', 'Compress', 'دانلود', 'تولید', 'تبدیل');
  for (const label of labels) {
    const re = new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    for (const role of ['button', 'link']) {
      const el = page.getByRole(role, { name: re }).first();
      if ((await el.count().catch(() => 0)) > 0) {
        try {
          await el.click({ timeout: CLICK_TIMEOUT_MS });
          return label;
        } catch { /* try next role/label */ }
      }
    }
  }
  return null;
}

async function runInBrowser(tool, args, ctx, deps) {
  // An injected session (tests) supplies its own browser — skip the
  // availability gate for it; the real gate still applies otherwise.
  const injected = deps && deps.browserSession;
  const avail = injected ? { available: true } : browse.isBrowserAvailable();
  if (!avail.available) {
    return { ok: false, error: `مرورگر در دسترس نیست: ${avail.reason || 'Playwright نصب نیست.'}` };
  }
  const session = deps && deps.browserSession ? deps.browserSession : browse.createBrowserSession((ctx && ctx.userId) || 0, (ctx && ctx.chatId) || 0);
  const url = toolUrl(tool);
  try {
    const opened = await session.open(url);
    if (!opened || !opened.ok) {
      if (opened && opened.blocked) return { ok: false, blocked: true, error: 'JellyKit صفحه‌ی چالش امنیتی نشان می‌دهد؛ نمی‌توانم رد شوم.' };
      return { ok: false, error: `صفحه‌ی ابزار JellyKit باز نشد: ${(opened && opened.error) || 'نامشخص'}` };
    }
    const page = session._page ? session._page() : null;
    if (!page) return { ok: false, error: 'صفحه‌ی مرورگر در دسترس نیست.' };
    await page.waitForSelector('textarea, input, button', { timeout: BROWSER_STEP_TIMEOUT_MS }).catch(() => {});
    const spec = tool.browser || {};

    if (tool.kind === 'text') {
      const text = textArg(args, ['text', 'query', 'input']);
      if (!text && !(spec && spec.allowEmpty)) return { ok: false, error: 'متنی برای ابزار بده.' };
      if (text) {
        const filled = await fillFirstInput(page, text);
        if (!filled) return { ok: false, error: 'فیلد ورودی ابزار در صفحه پیدا نشد — ابزار را نمی‌توانم اجرا کنم.' };
      }
      if (spec.action) await clickActionButton(page, spec.action);
      await sleep(spec.waitMs || 2000);
      const out = await readTextOutput(page, spec);
      if (!out) return { ok: false, error: 'خروجی ابزار در صفحه پیدا نشد — ابزار را نمی‌توانم اجرا کنم.' };
      if (spec.pattern && !spec.pattern.test(out)) {
        return { ok: false, error: 'خروجی ابزار با قالب مورد انتظار نمی‌خواند — نتیجه را نمی‌فرستم.' };
      }
      return { ok: true, kind: 'text', output: out.slice(0, 12000), detailFa: `«${tool.labelFa}» در JellyKit اجرا شد.` };
    }

    // File tools: input file first, then action/download.
    const file = textArg(args, ['file', 'inFile']);
    if (tool.slug === 'qr-generator' || tool.slug === 'palette-generator' || tool.slug === 'text-to-pdf' || tool.slug === 'markdown-to-pdf') {
      const text = textArg(args, ['text', 'query', 'input']);
      if (!text) return { ok: false, error: 'متنی برای ابزار بده.' };
      const filled = await fillFirstInput(page, text);
      if (!filled) return { ok: false, error: 'فیلد ورودی ابزار در صفحه پیدا نشد — ابزار را نمی‌توانم اجرا کنم.' };
      if (tool.slug === 'palette-generator') {
        await sleep(spec.waitMs || 2000);
        const out = await readTextOutput(page, spec);
        if (!out) return { ok: false, error: 'خروجی ابزار در صفحه پیدا نشد.' };
        return { ok: true, kind: 'text', output: out.slice(0, 4000), detailFa: 'پالت رنگ در JellyKit ساخته شد.' };
      }
      const outExt = tool.slug === 'qr-generator' ? 'png' : 'pdf';
      const out = args.outFile || outPath(ctx, tool.slug, outExt);
      // The QR page renders its output live from the input (React state
      // + QR lib): give it a beat before asking for the download.
      if (tool.slug === 'qr-generator') await sleep(1000);
      const dl = page.waitForEvent('download', { timeout: BROWSER_STEP_TIMEOUT_MS }).catch(() => null);
      await clickActionButton(page, spec.action || 'Download');
      const download = await dl;
      if (download) {
        await download.saveAs(out).catch(() => {});
        const v = verifyFile(out);
        if (!v.ok) return v;
        return { ok: true, kind: 'file', out, bytes: v.bytes, detailFa: `«${tool.labelFa}» در JellyKit ساخته شد (${v.bytes} بایت).` };
      }
      // Bug-sweep 2026-12-02: the qr/pdf branch had NO a[download]
      // fallback (the generic file branch below already had one) — the
      // QR page's real control IS such a link, so the live smoke failed
      // here. Try it before giving up.
      const link = page.locator('a[download]').first();
      if ((await link.count().catch(() => 0)) > 0) {
        const dl2 = page.waitForEvent('download', { timeout: BROWSER_STEP_TIMEOUT_MS }).catch(() => null);
        await link.click({ timeout: CLICK_TIMEOUT_MS }).catch(() => {});
        const d2 = await dl2;
        if (d2) {
          await d2.saveAs(out).catch(() => {});
          const v = verifyFile(out);
          if (v.ok) return { ok: true, kind: 'file', out, bytes: v.bytes, detailFa: `«${tool.labelFa}» در JellyKit ساخته شد (${v.bytes} بایت).` };
        }
      }
      return { ok: false, error: 'دکمه‌ی دانلود ابزار پیدا نشد یا فایل دانلود نشد.' };
    }

    if (!file) return { ok: false, error: 'فایل ورودی را بده.' };
    if (!fs.existsSync(file)) return { ok: false, error: `فایل «${file}» پیدا نشد.` };
    const fileInput = page.locator('input[type="file"]').first();
    if ((await fileInput.count().catch(() => 0)) === 0) {
      return { ok: false, error: 'فیلد آپلود فایل در صفحه پیدا نشد — ابزار را نمی‌توانم اجرا کنم.' };
    }
    await fileInput.setInputFiles(file, { timeout: BROWSER_STEP_TIMEOUT_MS });
    await sleep(spec.waitMs || 2500);
    if (tool.slug === 'qr-scanner' || tool.slug === 'color-extractor') {
      const out = await readTextOutput(page, spec);
      if (!out) return { ok: false, error: 'خروجی ابزار در صفحه پیدا نشد.' };
      return { ok: true, kind: 'text', output: out.slice(0, 4000), detailFa: `«${tool.labelFa}» در JellyKit اجرا شد.` };
    }
    const outExt = tool.slug === 'favicon-generator' ? 'zip' : (extOf(file) === 'pdf' ? 'pdf' : 'png');
    const out = args.outFile || outPath(ctx, tool.slug, outExt);
    const dl = page.waitForEvent('download', { timeout: BROWSER_STEP_TIMEOUT_MS }).catch(() => null);
    await clickActionButton(page, spec.action || 'Download');
    const download = await dl;
    if (!download) {
      // Some tools show a download link instead of auto-downloading.
      const link = page.locator('a[download]').first();
      if ((await link.count().catch(() => 0)) > 0) {
        const dl2 = page.waitForEvent('download', { timeout: BROWSER_STEP_TIMEOUT_MS }).catch(() => null);
        await link.click({ timeout: BROWSER_STEP_TIMEOUT_MS }).catch(() => {});
        const d2 = await dl2;
        if (d2) {
          await d2.saveAs(out).catch(() => {});
          const v = verifyFile(out);
          if (v.ok) return { ok: true, kind: 'file', out, bytes: v.bytes, detailFa: `«${tool.labelFa}» در JellyKit ساخته شد (${v.bytes} بایت).` };
        }
      }
      return { ok: false, error: 'فایل خروجی ابزار دانلود نشد.' };
    }
    await download.saveAs(out).catch(() => {});
    const v = verifyFile(out);
    if (!v.ok) return v;
    return { ok: true, kind: 'file', out, bytes: v.bytes, detailFa: `«${tool.labelFa}» در JellyKit ساخته شد (${v.bytes} بایت).` };
  } catch (e) {
    return { ok: false, error: `اجرای ابزار در مرورگر خطا داد: ${e.message || String(e)}` };
  } finally {
    await session.close().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------

const NATIVE_TEXT = {
  'base64': nativeBase64,
  'hash-generator': nativeHash,
  'uuid-generator': nativeUuid,
  'json-formatter': nativeJson,
  'json-minifier': (a) => nativeJson({ ...a, mode: 'minify' }),
  'case-converter': nativeCase,
  'url-encoder': nativeUrl,
  'html-entities': nativeHtmlEntities,
  'word-counter': nativeWordCount,
  'find-replace': nativeFindReplace,
  'regex-tester': nativeRegex,
  'password-generator': nativePassword,
  'csv-to-json': nativeCsvToJson,
  'json-to-csv': nativeJsonToCsv,
  'unit-converter': nativeUnit,
  'jwt-decoder': nativeJwt,
  'yaml-formatter': nativeYaml,
};

async function runNative(key, args, ctx) {
  if (NATIVE_TEXT[key]) return NATIVE_TEXT[key](args, ctx);
  switch (key) {
    case 'image-convert': return nativeImageConvert(args, ctx);
    case 'image-resize': return nativeImageResize(args, ctx);
    case 'image-compress': return nativeImageCompress(args, ctx);
    case 'pdf-merge': return nativePdfMerge(args, ctx);
    case 'pdf-split': return nativePdfSplit(args, ctx);
    case 'pdf-to-text': return nativePdfToText(args, ctx);
    case 'pdf-to-images': return nativePdfToImages(args, ctx);
    case 'images-to-pdf': return nativeImagesToPdf(args, ctx);
    default: return { ok: false, error: `ابزار «${key}» مسیر native ندارد.` };
  }
}

async function runJellykitTool(input, args, ctx, deps) {
  const key = resolveToolKey(input);
  if (key) {
    const tool = TOOLS[key];
    if (tool.via === 'native') {
      const r = await runNative(key, args || {}, ctx || {});
      return { tool: key, label: tool.label, labelFa: tool.labelFa, via: 'native', ...r };
    }
    if (tool.via === 'native-or-browser') {
      const r = await runNative(key, args || {}, ctx || {});
      if (r.ok || !r.needBrowser) return { tool: key, label: tool.label, labelFa: tool.labelFa, via: r.ok ? 'native' : 'native', ...r };
      const b = await runInBrowser(tool, args || {}, ctx || {}, deps);
      return { tool: key, label: tool.label, labelFa: tool.labelFa, via: 'browser', ...b };
    }
    const b = await runInBrowser(tool, args || {}, ctx || {}, deps);
    return { tool: key, label: tool.label, labelFa: tool.labelFa, via: 'browser', ...b };
  }
  if (NOT_WIRED[compact(input)] || Object.keys(NOT_WIRED).find((k) => compact(k) === compact(input))) {
    const hit = Object.keys(NOT_WIRED).find((k) => compact(k) === compact(input)) || compact(input);
    return { ok: false, notWired: true, tool: hit, error: `«${input}» وصل نیست: ${NOT_WIRED[hit]}` };
  }
  const reg = findRegistryTool(input);
  if (reg) {
    const tool = { label: reg.name, labelFa: reg.name, category: reg.category, slug: reg.id, kind: 'text', via: 'browser' };
    const b = await runInBrowser(tool, args || {}, ctx || {}, deps);
    return { tool: reg.id, label: reg.name, labelFa: reg.name, via: 'browser', ...b };
  }
  return { ok: false, error: `ابزاری به نام «${input}» در جلی‌کیت پیدا نکردم. لیست ابزارها با /jellykit.` };
}

// ---------------------------------------------------------------------------
// Smart-mode router — imperative requests only (a bare statement such
// as "هش کار نمی‌کنه" must fall through to the AI, never match).
// ---------------------------------------------------------------------------

const FA_UNIT_WORDS = {
  'کیلومتر': 'km', 'کیلومترمربع': 'km2', 'متر': 'm', 'سانتیمتر': 'cm', 'سانتی‌متر': 'cm',
  'میلیمتر': 'mm', 'میلی‌متر': 'mm', 'مایل': 'mi', 'فوت': 'ft', 'اینچ': 'in', 'یارد': 'yd',
  'کیلوگرم': 'kg', 'کیلو': 'kg', 'گرم': 'g', 'میلیگرم': 'mg', 'تن': 't', 'پوند': 'lb', 'اونس': 'oz',
  'لیتر': 'L', 'میلیلیتر': 'mL', 'میلی‌لیتر': 'mL', 'گالن': 'gal',
  'فارنهایت': 'f', 'سلسیوس': 'c', 'کلوین': 'k',
  'مگابایت': 'MB', 'گیگابایت': 'GB', 'کیلوبایت': 'KB', 'بایت': 'B', 'ترابایت': 'TB',
  'ساعت': 'h', 'دقیقه': 'min', 'ثانیه': 's', 'روز': 'day',
  'مترمربع': 'm2', 'سانتیمترمربع': 'cm2', 'هکتار': 'ha',
};

const FA_DIGITS = { '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9', '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };

function normalizeDigits(s) {
  return String(s || '').replace(/[۰-۹٠-٩]/g, (d) => FA_DIGITS[d] || d);
}

function parseUnitRequest(rawText) {
  const text = normalizeDigits(rawText);
  // v6.4 — a message carrying a link is never a unit conversion.
  // Proven 2026-12-02 03:34: a bare .mkv file link was read as
  // "3 <host> to <path>" — the "to" inside ".top" matched and the
  // digits in the hostname supplied the value — and the user got
  // "واحد ... را نمی‌شناسم" instead of the stream flow. Links and
  // media-file names fall through to the stream/AI handlers.
  if (/https?:\/\/|rtmps?:\/\//i.test(text) || /\.(mkv|mp4|webm)\b/i.test(text)) return null;
  // "to" must be a word of its own — the bare substring also matched
  // inside "top" / "total" / "photo" and similar words.
  const m = text.match(/([\d.,]+)\s*([^\s]+)\s*(?:به|\bto\b)\s*([^\s؟?.,!]+)/);
  if (!m) return null;
  const value = parseFloat(m[1].replace(',', '.'));
  if (!Number.isFinite(value)) return null;
  const fromWord = compact(m[2]);
  const toWord = compact(m[3]);
  const from = FA_UNIT_WORDS[fromWord] || m[2].toLowerCase();
  const to = FA_UNIT_WORDS[toWord] || m[3].toLowerCase();
  return { tool: 'unit-converter', args: { value, from, to } };
}

// A bare statement or complaint ("هش کار نمی‌کنه"، "تلتون نصب نیست")
// must NEVER match — only real requests do.
const NEGATION_RE = /(نمی|نمی‌شه|نمی‌شه|نیست|خراب|مشکل|نمی‌تونم|نمی‌خوام|نمی‌کنم|نمی‌کنه|نشد|نمی‌شه)/;

const IMPERATIVE_WORDS = new Set([
  'کن', 'بکن', 'بده', 'بساز', 'بگو', 'تبدیل', 'انجام', 'محاسبه', 'حساب',
  'مرتب', 'فشرده', 'ادغام', 'جدا', 'استخراج', 'تولید', 'بشمار', 'بنویس',
  'بفرست', 'برو', 'بزن', 'make', 'convert', 'generate', 'format',
  'encode', 'decode', 'hash', 'calculate', 'چنده', 'چقدره', 'چقدر',
]);

function isImperative(text) {
  return String(text || '').split(/\s+/).some((w) => IMPERATIVE_WORDS.has(compact(w)));
}

function parseJellykitRequest(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;
  const c = compact(text);
  // Negation / status statements fall through to the AI, never match.
  if (NEGATION_RE.test(text)) return null;
  // A full "N unit به unit" question is a conversion request even
  // without an imperative verb (same class as the currency "چنده؟").
  const unit = parseUnitRequest(text);
  if (unit) return unit;
  // Imperative gate: the message must ask to DO something.
  if (!isImperative(text)) return null;

  const has = (...words) => words.some((w) => c.includes(compact(w)));
  // strip() drops WHOLE tokens only — substring removal would eat
  // parts of other words (proven: "را" inside "برای" → "بی").
  // Multi-word phrases are removed first (spaces required, so they
  // cannot eat part of a word), then single-word tokens are filtered.
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const strip = (...words) => {
    let t = String(text);
    for (const w of words) {
      if (w.includes(' ')) t = t.replace(new RegExp(w.split(/\s+/).map(escRe).join('\\s+'), 'gi'), ' ');
    }
    const drop = new Set(words.filter((w) => !w.includes(' ')).map((w) => compact(w)));
    return t.split(/\s+/).filter((tok) => !drop.has(compact(tok))).join(' ').replace(/\s+/g, ' ').trim();
  };

  // File tools (image / pdf) — need a file; the caller supplies lastFile.
  if (has('عکس', 'تصویر', 'image', 'photo') && has('تبدیل', 'convert')) {
    const fmt = has('webp') ? 'webp' : has('png') ? 'png' : has('jpg', 'jpeg') ? 'jpg' : has('gif') ? 'gif' : has('avif') ? 'avif' : 'webp';
    return { tool: 'image-convert', args: { format: fmt } };
  }
  if (has('عکس', 'تصویر', 'image') && has('فشرده', 'کم حجم', 'کم حجم', 'compress')) return { tool: 'image-compress', args: {} };
  if (has('عکس', 'تصویر', 'image') && has('اندازه', 'سایز', 'resize')) {
    const m = text.match(/(\d+)\s*[x×*]\s*(\d+)/) || text.match(/(\d{2,4})/);
    const args = {};
    if (m && m[2]) { args.width = parseInt(m[1], 10); args.height = parseInt(m[2], 10); }
    else if (m) args.width = parseInt(m[1], 10);
    return { tool: 'image-resize', args };
  }
  if (has('pdf') && has('ادغام', 'مرج', 'ترکیب', 'merge')) return { tool: 'pdf-merge', args: {} };
  if (has('pdf') && has('جدا', 'اسپلیت', 'تقسیم', 'split')) {
    const m = text.match(/(\d+)\s*[-–]\s*(\d+)/);
    return { tool: 'pdf-split', args: m ? { pages: `${m[1]}-${m[2]}` } : { pages: 'all' } };
  }
  if (has('pdf') && has('فشرده', 'کم حجم', 'compress')) return { tool: 'pdf-compress', args: {} };
  if (has('pdf') && has('چرخش', 'rotate')) return { tool: 'pdf-rotate', args: {} };
  if (has('pdf') && has('استخراج') || (has('pdf') && c.includes('متنpdf'))) return { tool: 'pdf-to-text', args: {} };
  if (has('pdf') && has('عکس', 'تصویر')) return { tool: 'pdf-to-images', args: {} };
  if (has('عکس', 'تصویر') && has('pdf')) return { tool: 'images-to-pdf', args: {} };
  if (has('متن') && (c.includes('بهpdf') || has('topdf'))) return { tool: 'text-to-pdf', args: { text: strip('متن', 'به pdf', 'را', 'رو', 'تبدیل کن', 'تبدیل', 'بساز', 'بده') } };

  // Text tools.
  if (has('qr', 'کیو آر', 'کیوآر')) {
    const urlMatch = text.match(/https?:\/\/\S+/);
    const qrText = urlMatch ? urlMatch[0].replace(/[؟?.,!]+$/, '') : strip('qr', 'کیو آر', 'کیوآر', 'بساز', 'بده', 'تولید کن', 'را', 'رو', 'یه', 'یک', 'برای', 'برام');
    return { tool: 'qr-generator', args: { text: qrText } };
  }
  if (has('پالت', 'palette')) {
    const hex = text.match(/#[0-9a-fA-F]{3,8}/);
    return { tool: 'palette-generator', args: { text: hex ? hex[0] : '' } };
  }
  if (has('استخراج رنگ', 'رنگ عکس')) return { tool: 'color-extractor', args: {} };
  if (has('هش', 'hash', 'sha', 'md5', 'چکسام')) {
    const algo = has('md5') ? 'md5' : has('sha1') ? 'sha1' : has('sha384') ? 'sha384' : has('sha512') ? 'sha512' : 'sha256';
    return { tool: 'hash-generator', args: { algorithm: algo, text: strip('هش', 'hash', 'sha256', 'sha1', 'sha384', 'sha512', 'md5', 'بده', 'بگو', 'بساز', 'را', 'رو', 'این', 'متن') } };
  }
  if (has('base64', 'بیس64', 'بیس ۶۴')) {
    return { tool: 'base64', args: { direction: has('دیکد', 'decode', 'رمزگشایی') ? 'decode' : 'encode', text: strip('base64', 'بیس64', 'بیس ۶۴', 'کد', 'دیکد', 'کن', 'بده', 'را', 'رو') } };
  }
  if (has('json', 'جیسون') && has('مرتب', 'فرمت', 'format', 'زیبا')) return { tool: 'json-formatter', args: { text: strip('json', 'جیسون', 'مرتب', 'فرمت', 'کن', 'بده', 'را', 'رو', 'این') } };
  if (has('uuid', 'یو‌یو‌آی‌دی')) return { tool: 'uuid-generator', args: { version: has('v7', '۷') ? 'v7' : 'v4' } };
  if (has('پسورد', 'password', 'رمز تصادفی')) return { tool: 'password-generator', args: {} };
  if (has('رجکس', 'regex')) return { tool: 'regex-tester', args: { pattern: strip('رجکس', 'regex', 'تست', 'کن', 'بده', 'را', 'رو'), text: '' } };
  if (has('jwt')) return { tool: 'jwt-decoder', args: { text: strip('jwt', 'دیکد', 'کن', 'بده', 'را', 'رو') } };
  if (has('csv') && has('json')) return { tool: 'csv-to-json', args: { text: strip('csv', 'json', 'تبدیل', 'کن', 'بده', 'را', 'رو') } };
  if (has('تعداد کلمه', 'شمارش کلمه', 'wordcount')) return { tool: 'word-counter', args: { text: strip('تعداد کلمه', 'شمارش کلمه', 'بشمار', 'بگو', 'را', 'رو') } };
  if (has('جایگزین', 'findreplace')) return { tool: 'find-replace', args: {} };
  if (has('واحد', 'unit') || /کیلومتر|فارنهایت|سلسیوس/.test(text)) {
    const u = parseUnitRequest(text);
    if (u) return u;
  }
  if (has('yaml', 'یمل')) return { tool: 'yaml-formatter', args: { text: strip('yaml', 'یمل', 'مرتب', 'فرمت', 'کن', 'بده', 'را', 'رو') } };
  if (has('فاوآیکون', 'favicon')) return { tool: 'favicon-generator', args: {} };
  if (has('فیلتر عکس', 'سیاه سفید عکس', 'imagefilters')) return { tool: 'image-filters', args: {} };
  return null;
}

// ---------------------------------------------------------------------------
// Listings
// ---------------------------------------------------------------------------

function listJellykitTools(category) {
  const entries = Object.entries(TOOLS).map(([key, t]) => ({ key, ...t }));
  const list = category ? entries.filter((t) => t.category === compact(category)) : entries;
  const byCat = {};
  for (const t of entries) (byCat[t.category] = byCat[t.category] || []).push(t);
  return {
    ok: true,
    total: entries.length,
    categories: CATEGORIES.map((cat) => ({
      ...cat,
      count: (byCat[cat.key] || []).length,
      tools: (byCat[cat.key] || []).map((t) => ({ key: t.key, label: t.label, labelFa: t.labelFa, via: t.via, kind: t.kind })),
    })),
    tools: list.map((t) => ({ key: t.key, label: t.label, labelFa: t.labelFa, category: t.category, via: t.via, kind: t.kind, url: toolUrl(t) })),
    registryTotal: loadRegistry().length,
    notWired: Object.entries(NOT_WIRED).map(([key, reason]) => ({ key, reason })),
  };
}

function jellykitCategoriesText() {
  const list = listJellykitTools();
  const lines = [`<b>◈ جلی‌کیت — ${list.total} ابزار وصل‌شده</b> (از ${list.registryTotal} ابزار سایت؛ بقیه با نام‌شان قابل‌تلاش‌اند، ولی وصل‌شده حساب نمی‌شوند).`];
  for (const cat of list.categories) {
    if (!cat.count) continue;
    lines.push(`\n<b>${cat.labelFa} (${cat.label}) — ${cat.count} تا:</b> ${cat.tools.map((t) => `${t.labelFa} (${t.via === 'native' ? 'داخلی' : 'مرورگر'})`).join('، ')}`);
  }
  lines.push('\nاجرا: «/jellykit نام‌ابزار» یا در چت بنویس؛ مثلاً «عکس رو به webp تبدیل کن» یا «هش sha256 این متن رو بده».');
  lines.push('وصل نیستند: ویرایشگر عکس/PDF، دوربین، و ابزارهای رمزی (رمز از چت نمی‌گیرند).');
  return lines.join('\n');
}

module.exports = {
  SITE, TOOLS, NOT_WIRED, CATEGORIES,
  resolveToolKey, findRegistryTool, toolUrl, listJellykitTools, jellykitCategoriesText,
  parseJellykitRequest, parseUnitRequest, runJellykitTool, runInBrowser,
  compact,
};
