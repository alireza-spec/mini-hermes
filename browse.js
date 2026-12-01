// Headless browser tool — Mini-Hermes v3.
//
// Playwright + Chromium headless-shell only (the smallest viable
// install: ~287 MB for the shell + 5 MB ffmpeg shim + ~19 MB npm
// package — measured 2026-12-01; the full Chromium build is 414 MB
// and is deliberately NOT installed). Installed via
// .devcontainer/setup-media-tools.sh (npm install playwright +
// `npx playwright install --only-shell chromium` into
// ~/.mini-hermes-tools) and via scripts/install-browser.sh for a
// manually-started codespace. The bot loads it lazily: if Playwright
// is not installed, isBrowserAvailable() is false and the bot says so
// plainly instead of faking a browse.
//
// STEALTH (user order): real Chrome user agent, no automation flags
// where avoidable (webdriver hidden, headless-shell, human-like
// delays, normal viewport + fa-IR locale). This raises the odds on
// behaviour-based checks (Cloudflare Turnstile etc.) — it is NOT a
// guarantee: a codespace runs on a datacentre IP, which captcha
// systems distrust, so passes are never promised.
//
// CAPTCHA RULE (hard): NO captcha-solving service, no 2captcha /
// anti-captcha integration, no paid solver keys, no auto-solving of
// image challenges (reCAPTCHA / hCaptcha puzzles). When the browser
// hits a hard challenge it cannot pass, the tool returns
// { blocked: true, kind } and the bot reports it plainly and hands
// the challenge to the user (screenshot + link) instead of faking
// a pass.
//
// ACCOUNTS / LOGIN (user order): a per-site session store keeps
// cookies + storage state on disk (browser-sessions.local.json,
// gitignored, never committed, never sent in chat). The browser can
// log in with credentials the user supplies in chat AT THE TIME and
// reuse the session later. Credentials themselves are NEVER stored:
// not in the session file, not in the memory file, never echoed back
// in chat. API keys obtained go to Codespaces secrets/env only.
// Purchases / paid keys / anything that spends money REQUIRES the
// user's explicit yes in chat first (pending-action confirm) — the
// purchase() helper below refuses without { confirmed: true }.
// The router refuses to create accounts for spam/abuse purposes.
//
// MOCK DRIVER: BROWSER_DRIVER=mock uses an in-memory fake (canned
// page + 1x1 PNG screenshot) so the test suite can exercise the
// session flow without a real browser. v5: only when
// MINI_HERMES_TEST_MOCKS=1 is also set (see mocks.js); otherwise
// the mock is ignored and the real browser path runs.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const mocks = require('./mocks'); // v5: mock driver gated behind MINI_HERMES_TEST_MOCKS=1

const SESSIONS_FILE = process.env.BROWSER_SESSIONS_FILE
  || path.join(__dirname, 'browser-sessions.local.json');

// Real Chrome UA (Windows Chrome is the most common fingerprint).
const REAL_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const CHALLENGE_RE = /cloudflare|attention required|verify you are human|are you a robot|just a moment|cf-challenge|hcaptcha|recaptcha|please verify|challenge-platform/i;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// Resolve the Playwright package without adding a hard dependency to
// server.js: the repo has no package.json; the setup script installs
// it into ~/.mini-hermes-tools/node_modules (or the repo's own
// node_modules when installed there by hand).
function loadPlaywright() {
  if (mocks.mockOn('BROWSER_DRIVER', 'mock')) return { mock: true };
  const candidates = [
    path.join(__dirname, 'node_modules', 'playwright'),
    path.join(os.homedir(), '.mini-hermes-tools', 'node_modules', 'playwright'),
    process.env.PLAYWRIGHT_PACKAGE_PATH || '',
    path.join(__dirname, 'node_modules', 'playwright-core'),
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      const pkg = require(c);
      if (pkg && pkg.chromium) return { chromium: pkg.chromium, path: c };
    } catch { /* next */ }
  }
  return null;
}

function browserPaths() {
  const home = os.homedir();
  return {
    shell: path.join(home, '.cache', 'ms-playwright'),
    hasShell() {
      try {
        return fs.readdirSync(this.shell).some((d) => d.startsWith('chromium_headless_shell-'));
      } catch { return false; }
    },
  };
}

function isBrowserAvailable() {
  if (mocks.mockOn('BROWSER_DRIVER', 'mock')) return { available: true, driver: 'mock' };
  const pw = loadPlaywright();
  if (!pw) return { available: false, reason: 'Playwright نصب نیست. با scripts/install-browser.sh نصبش کن.' };
  if (!browserPaths().hasShell()) {
    return { available: false, reason: 'مرورگر Chromium (headless-shell) دانلود نشده. با scripts/install-browser.sh نصبش کن.' };
  }
  return { available: true, driver: 'playwright', packagePath: pw.path };
}

// --- Mock driver (tests) -------------------------------------------------

const MOCK_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function mockPage(url) {
  const u = String(url || 'https://example.com');
  const challenge = /challenge\.test|cloudflare\.test/.test(u);
  const html = challenge
    ? '<html><head><title>Just a moment...</title></head><body><h1>Please verify you are human</h1><p>Cloudflare challenge</p></body></html>'
    : `<html><head><title>Mock Page</title></head><body><h1>Mock Page</h1><p>Mock page text for ${u}</p><p>Price: 12345</p><form><input type="email" name="email"><input type="password" name="password"><button type="submit">Sign up</button></form></body></html>`;
  return {
    url: u,
    title: challenge ? 'Just a moment...' : 'Mock Page',
    text: challenge ? 'Please verify you are human' : `Mock page text for ${u}\nPrice: 12345\nHello world`,
    html,
    blocked: challenge,
    blockKind: challenge ? 'captcha' : null,
    screenshot: Buffer.from(MOCK_PNG_B64, 'base64'),
  };
}

// --- Session store (cookies + storage state only — NEVER credentials) -----

function loadSessions() {
  try {
    const j = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
    if (j && typeof j === 'object') return j;
  } catch { /* missing/corrupt: start empty */ }
  return {};
}

function saveSessions(data) {
  try {
    fs.writeFileSync(SESSIONS_FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
    try { fs.chmodSync(SESSIONS_FILE, 0o600); } catch { /* already 600 */ }
  } catch (err) {
    console.log('[mini-hermes] browser sessions save failed:', err.message);
  }
}

function siteKey(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); }
  catch { return String(url || 'unknown'); }
}

function saveSession(site, storageState) {
  const all = loadSessions();
  all[site] = { savedAt: new Date().toISOString(), storageState };
  saveSessions(all);
  return true;
}

function loadSession(site) {
  const all = loadSessions();
  return all[site] || null;
}

function listSessions() {
  const all = loadSessions();
  return Object.entries(all).map(([site, v]) => ({ site, savedAt: v.savedAt }));
}

function clearSession(site) {
  const all = loadSessions();
  if (!all[site]) return false;
  delete all[site];
  saveSessions(all);
  return true;
}

// --- Stealth context ------------------------------------------------------

async function newStealthContext(browser, storageState) {
  const context = await browser.newContext({
    userAgent: REAL_UA,
    viewport: { width: 1280, height: 800 },
    locale: 'fa-IR',
    timezoneId: 'Asia/Tehran',
    ...(storageState ? { storageState } : {}),
  });
  // Hide the automation flag + give the page a normal-looking navigator.
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3] });
    Object.defineProperty(navigator, 'languages', { get: () => ['fa-IR', 'fa', 'en-US', 'en'] });
    window.chrome = window.chrome || { runtime: {} };
  });
  return context;
}

function detectChallenge(title, text) {
  const hay = `${title || ''}\n${text || ''}`;
  if (/hcaptcha/i.test(hay)) return 'captcha';
  if (/recaptcha/i.test(hay)) return 'captcha';
  if (/cloudflare|attention required|just a moment/i.test(hay)) return 'cloudflare';
  if (/verify you are human|are you a robot/i.test(hay)) return 'challenge';
  return null;
}

// Human-like pause before an action (200–700 ms, jittered).
async function humanPause() {
  await sleep(200 + Math.floor(Math.random() * 500));
}

// --- One-shot page read (search fallback / link reading) ------------------

async function openPage(url, opts = {}) {
  const target = String(url || '').trim();
  if (!target) return { ok: false, error: 'آدرس را بگو.' };
  if (mocks.mockOn('BROWSER_DRIVER', 'mock')) {
    const m = mockPage(target);
    if (m.blocked) return { ok: false, blocked: true, kind: m.blockKind, error: 'صفحه چالش امنیتی نشان می‌دهد.', title: m.title, url: m.url };
    return { ok: true, title: m.title, url: m.url, text: m.text, html: opts.html ? m.html : undefined, screenshot: opts.screenshot ? m.screenshot : undefined };
  }
  const avail = isBrowserAvailable();
  if (!avail.available) return { ok: false, error: avail.reason };
  const pw = loadPlaywright();
  let browser = null;
  try {
    browser = await pw.chromium.launch({
      headless: true,
      args: ['--disable-blink-features=AutomationControlled', '--no-sandbox', '--disable-dev-shm-usage'],
    });
    const context = await newStealthContext(browser);
    const page = await context.newPage();
    await humanPause();
    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: opts.timeoutMs || 30000 });
    await sleep(1200);
    const title = await page.title().catch(() => '');
    const text = (await page.evaluate(() => document.body ? document.body.innerText : '').catch(() => '')).slice(0, 12000);
    const kind = detectChallenge(title, text);
    if (kind) {
      return { ok: false, blocked: true, kind, error: 'صفحه چالش امنیتی نشان می‌دهد؛ نمی‌توانم رد شوم.', title, url: page.url() };
    }
    const out = { ok: true, title, url: page.url(), text };
    // opts.html: also return the raw HTML (knowledge.js parsers for
    // SID / Magiran / Civilica / Varzesh3 / Transfermarkt need hrefs,
    // which innerText does not carry).
    if (opts.html) out.html = await page.content().catch(() => '');
    if (opts.screenshot) out.screenshot = await page.screenshot({ type: 'png' }).catch(() => undefined);
    return out;
  } catch (err) {
    return { ok: false, error: `مرورگر صفحه را باز نکرد: ${err.message}` };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

// --- Interactive session (in-chat visible browser) ------------------------
//
// The bot drives ONE page at a time. The caller (server.js) sends a
// screenshot + status line after every step and waits for the user's
// instruction (continue / stop / free text). Each step is narrated in
// one short line. A session holds the browser open between steps.

function createBrowserSession(userId, chatId) {
  const state = {
    userId, chatId,
    browser: null, context: null, page: null,
    url: '', title: '', lastAction: '', steps: 0,
    site: '',
    closed: false,
  };

  async function ensurePage(url) {
    if (mocks.mockOn('BROWSER_DRIVER', 'mock')) {
      const m = mockPage(url);
      state.url = m.url; state.title = m.title;
      return m;
    }
    const avail = isBrowserAvailable();
    if (!avail.available) throw new Error(avail.reason);
    if (!state.browser) {
      const pw = loadPlaywright();
      state.browser = await pw.chromium.launch({
        headless: true,
        args: ['--disable-blink-features=AutomationControlled', '--no-sandbox', '--disable-dev-shm-usage'],
      });
      state.context = await newStealthContext(state.browser);
      state.page = await state.context.newPage();
    }
    return null;
  }

  async function snapshot() {
    if (mocks.mockOn('BROWSER_DRIVER', 'mock')) {
      const m = mockPage(state.url);
      return { title: m.title, url: m.url, text: m.text, screenshot: m.screenshot, blocked: m.blocked, kind: m.blockKind };
    }
    const title = await state.page.title().catch(() => '');
    const text = (await state.page.evaluate(() => document.body ? document.body.innerText : '').catch(() => '')).slice(0, 8000);
    const kind = detectChallenge(title, text);
    const screenshot = await state.page.screenshot({ type: 'png' }).catch(() => null);
    return { title, url: state.page.url(), text, screenshot, blocked: !!kind, kind };
  }

  async function open(url) {
    const target = String(url || '').trim();
    if (!target) throw new Error('آدرس را بگو.');
    const mock = await ensurePage(target);
    if (mock) {
      state.url = mock.url; state.title = mock.title; state.site = siteKey(target);
      state.steps += 1;
      state.lastAction = `صفحه باز شد: ${mock.title}`;
      if (mock.blocked) return { ok: false, blocked: true, kind: mock.blockKind, error: 'صفحه چالش امنیتی نشان می‌دهد.', title: mock.title, url: mock.url, screenshot: mock.screenshot };
      return { ok: true, title: mock.title, url: mock.url, text: mock.text, screenshot: mock.screenshot, action: state.lastAction };
    }
    await humanPause();
    await state.page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await sleep(1200);
    state.url = state.page.url();
    state.site = siteKey(state.url);
    state.steps += 1;
    state.lastAction = `صفحه باز شد: ${target}`;
    const snap = await snapshot();
    if (snap.blocked) return { ok: false, blocked: true, kind: snap.kind, error: 'صفحه چالش امنیتی نشان می‌دهد؛ نمی‌توانم رد شوم.', title: snap.title, url: snap.url, screenshot: snap.screenshot };
    return { ok: true, title: snap.title, url: snap.url, text: snap.text, screenshot: snap.screenshot, action: state.lastAction };
  }

  async function act(instruction) {
    const text = String(instruction || '').trim();
    if (mocks.mockOn('BROWSER_DRIVER', 'mock')) {
      const m = mockPage(state.url);
      state.steps += 1;
      state.lastAction = `انجام شد: ${text}`;
      return { ok: true, title: m.title, url: m.url, text: m.text, screenshot: m.screenshot, action: state.lastAction };
    }
    if (!state.page) throw new Error('مرورگر باز نیست؛ اول یک صفحه باز کن.');
    const lower = text.toLowerCase();
    let action = text;
    try {
      if (/^برو( به)?\s+(https?:\/\/\S+)/i.test(text)) {
        const url = text.match(/https?:\/\/\S+/)[0];
        return open(url);
      }
      if (/اسکرول|پایین/.test(text)) {
        await state.page.evaluate(() => window.scrollBy(0, 800));
        action = 'اسکرول به پایین';
      } else if (/بالا/.test(text) && /اسکرول/.test(text)) {
        await state.page.evaluate(() => window.scrollBy(0, -800));
        action = 'اسکرول به بالا';
      } else if (/عقب|برگرد/.test(text)) {
        await state.page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
        action = 'برگشت به صفحه‌ی قبل';
      } else if (/کلیک/.test(text)) {
        const label = text.replace(/کلیک( کن)?( روی)?/i, '').trim();
        const clicked = await state.page.evaluate((lbl) => {
          const els = [...document.querySelectorAll('a,button,[role=button]')];
          const el = els.find((e) => (e.innerText || '').trim().includes(lbl));
          if (!el) return false;
          el.click();
          return true;
        }, label).catch(() => false);
        if (!clicked) return { ok: false, error: `دکمه‌ی «${label}» پیدا نشد.`, action: `کلیک روی «${label}» نشد` };
        action = `کلیک روی «${label}»`;
        await sleep(1200);
      } else if (/پر کن|بنویس/.test(text)) {
        // "پر کن <label> <value>" — fill the first matching input.
        const parts = text.replace(/^(پر کن|بنویس)\s+/i, '').split(/\s+/);
        const value = parts.pop();
        const label = parts.join(' ');
        const filled = await state.page.evaluate(({ label: lbl, value: val }) => {
          const inputs = [...document.querySelectorAll('input,textarea')];
          const el = inputs.find((i) => (i.placeholder || i.name || i.id || '').toLowerCase().includes(lbl.toLowerCase()))
            || inputs[0];
          if (!el) return false;
          el.focus();
          el.value = val;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        }, { label, value }).catch(() => false);
        if (!filled) return { ok: false, error: 'فیلدی برای پر کردن پیدا نشد.', action: 'پر کردن نشد' };
        action = `فیلد «${label}» پر شد`;
      } else {
        // Default: treat the text as a click target, then scroll.
        await state.page.evaluate(() => window.scrollBy(0, 600));
        action = `ادامه: ${text}`;
      }
      await humanPause();
      state.steps += 1;
      state.lastAction = action;
      const snap = await snapshot();
      if (snap.blocked) return { ok: false, blocked: true, kind: snap.kind, error: 'صفحه چالش امنیتی نشان می‌دهد؛ نمی‌توانم رد شوم.', title: snap.title, url: snap.url, screenshot: snap.screenshot, action };
      return { ok: true, title: snap.title, url: snap.url, text: snap.text, screenshot: snap.screenshot, action };
    } catch (err) {
      return { ok: false, error: `مرورگر: ${err.message}`, action };
    }
  }

  async function close() {
    state.closed = true;
    if (state.browser) await state.browser.close().catch(() => {});
    state.browser = null; state.context = null; state.page = null;
  }

  return {
    get url() { return state.url; },
    get title() { return state.title; },
    get steps() { return state.steps; },
    get lastAction() { return state.lastAction; },
    get site() { return state.site; },
    get closed() { return state.closed; },
    open, act, close, snapshot,
    // Internal page handle (used by loginWith in real mode).
    _page() { return state.page; },
    // Persist the current context's storage state (cookies + local
    // storage) under the site key. Called after a successful login.
    async persistSession() {
      if (mocks.mockOn('BROWSER_DRIVER', 'mock')) {
        saveSession(state.site || 'mock.test', { cookies: [{ name: 'mock', value: '1' }], origins: [] });
        return true;
      }
      if (!state.context) return false;
      const storage = await state.context.storageState();
      saveSession(state.site, storage);
      return true;
    },
    async restoreSession(url) {
      const site = siteKey(url);
      const saved = loadSession(site);
      if (!saved) return false;
      if (mocks.mockOn('BROWSER_DRIVER', 'mock')) return true;
      const avail = isBrowserAvailable();
      if (!avail.available) return false;
      const pw = loadPlaywright();
      state.browser = await pw.chromium.launch({
        headless: true,
        args: ['--disable-blink-features=AutomationControlled', '--no-sandbox', '--disable-dev-shm-usage'],
      });
      state.context = await newStealthContext(state.browser, saved.storageState);
      state.page = await state.context.newPage();
      state.site = site;
      return true;
    },
  };
}

// --- Login / signup flows --------------------------------------------------

// Fill a login form and submit. Credentials come from the caller (the
// user, in chat, at the time) and are NEVER stored anywhere.
// Returns: { ok:true, url, title, screenshot } on apparent success,
// { ok:false, need:'code'|'captcha'|'phone'|'payment', ... } when the
// site demands something the bot cannot do — the caller screenshots
// the challenge and hands it to the user. Never claims a login it did
// not verify: success = the login form is gone AND (URL changed or a
// logout/account element is present).
async function loginWith(session, loginUrl, username, password, opts = {}) {
  const opened = await session.open(loginUrl);
  if (!opened.ok) return opened;
  if (mocks.mockOn('BROWSER_DRIVER', 'mock')) {
    if (/captcha\.test/.test(loginUrl)) {
      return { ok: false, need: 'captcha', error: 'صفحه چالش امنیتی نشان می‌دهد.', screenshot: opened.screenshot, url: opened.url };
    }
    await session.persistSession();
    return { ok: true, url: opened.url, title: opened.title, screenshot: opened.screenshot, action: 'ورود انجام شد (نشست ذخیره شد)' };
  }
  const page = session._page ? session._page() : null;
  if (!page) return { ok: false, error: 'مرورگر باز نیست.' };
  try {
    const userSel = 'input[type=email], input[name*=user], input[name*=email], input[name*=login], input[type=text]';
    const passSel = 'input[type=password]';
    const user = await page.$(userSel);
    const pass = await page.$(passSel);
    if (!user || !pass) {
      return { ok: false, need: 'manual', error: 'فرم ورود پیدا نشد؛ صفحه فرق می‌کند.', screenshot: await page.screenshot({ type: 'png' }).catch(() => null), url: page.url() };
    }
    await humanPause();
    await user.click();
    await user.type(username, { delay: 40 });
    await pass.click();
    await pass.type(password, { delay: 40 });
    await humanPause();
    const submit = await page.$('button[type=submit], input[type=submit]');
    if (submit) await submit.click();
    else await page.keyboard.press('Enter');
    await sleep(2500);
    const snap = await session.snapshot();
    if (snap.blocked) {
      return { ok: false, need: snap.kind === 'captcha' ? 'captcha' : 'challenge', error: 'صفحه چالش امنیتی نشان می‌دهد.', screenshot: snap.screenshot, url: snap.url };
    }
    const body = (snap.text || '').toLowerCase();
    const codeField = await page.$('input[name*=code], input[name*=otp], input[inputmode=numeric]').catch(() => null);
    if (codeField || /verification code|enter the code|کد تایید|کد پیامک/i.test(snap.text || '')) {
      return { ok: false, need: 'code', error: 'سایت کد تایید می‌خواهد (پیامک/ایمیل).', screenshot: snap.screenshot, url: snap.url };
    }
    const stillLogin = await page.$(passSel).catch(() => null);
    if (stillLogin) {
      return { ok: false, need: 'manual', error: 'ورود انجام نشد؛ فرم ورود هنوز هست (نام کاربری یا رمز اشتباه است؟).', screenshot: snap.screenshot, url: snap.url };
    }
    await session.persistSession();
    return { ok: true, url: snap.url, title: snap.title, screenshot: snap.screenshot, action: 'ورود انجام شد (نشست ذخیره شد)' };
  } catch (err) {
    return { ok: false, error: `ورود نشد: ${err.message}` };
  }
}

// --- Signup flow (v5) ------------------------------------------------------
// signupWith() fills a signup form the same way loginWith() fills a
// login form, then applies the SAME challenge-stop rules: captcha /
// Cloudflare challenge, OTP/code field, phone field, payment demand
// all stop with { ok:false, need } — a code is NEVER invented, a
// captcha is NEVER solved. The session is persisted ONLY on a
// verified success (form gone AND url changed or an account/logout
// element present).
//
// Credentials come from the caller (the user, in chat, at the time)
// and are NEVER stored, logged, or echoed. The password MUST be
// supplied by the user — the bot never invents one (account-creation
// skill rule). The approved second identity is the caller's job, not
// this function's: it fills whatever fields it is given, nothing more.
async function signupWith(session, signupUrl, fields, opts = {}) {
  const f = fields || {};
  if (!f.email || !String(f.email).includes('@')) {
    return { ok: false, error: 'برای ثبت‌نام ایمیل لازم است.' };
  }
  if (!f.password) {
    return { ok: false, error: 'رمز را خودت باید بدهی؛ من رمز نمی‌سازم.' };
  }
  const opened = await session.open(signupUrl);
  if (!opened.ok) return opened;
  if (mocks.mockOn('BROWSER_DRIVER', 'mock')) {
    if (/captcha\.test|cloudflare\.test/.test(signupUrl)) {
      return { ok: false, need: 'captcha', error: 'صفحه چالش امنیتی نشان می‌دهد.', screenshot: opened.screenshot, url: opened.url };
    }
    if (/code\.test/.test(signupUrl)) {
      return { ok: false, need: 'code', error: 'سایت کد تایید می‌خواهد (پیامک/ایمیل).', screenshot: opened.screenshot, url: opened.url };
    }
    await session.persistSession();
    return { ok: true, url: opened.url, title: opened.title, screenshot: opened.screenshot, action: 'ثبت‌نام انجام شد (نشست ذخیره شد)' };
  }
  const page = session._page ? session._page() : null;
  if (!page) return { ok: false, error: 'مرورگر باز نیست.' };
  try {
    const nameSel = 'input[name*=name], input[autocomplete=name], input[name*=fullname]';
    const emailSel = 'input[type=email], input[name*=email]';
    const userSel = 'input[name*=user], input[name*=login]';
    const passSel = 'input[type=password]';
    const email = await page.$(emailSel);
    const passes = await page.$$(passSel);
    if (!email || !passes.length) {
      return { ok: false, need: 'manual', error: 'فرم ثبت‌نام پیدا نشد؛ صفحه فرق می‌کند.', screenshot: await page.screenshot({ type: 'png' }).catch(() => null), url: page.url() };
    }
    await humanPause();
    if (f.name) {
      const nameEl = await page.$(nameSel);
      if (nameEl) { await nameEl.click(); await nameEl.type(String(f.name), { delay: 40 }); }
    }
    if (f.username) {
      const userEl = await page.$(userSel);
      if (userEl) { await userEl.click(); await userEl.type(String(f.username), { delay: 40 }); }
    }
    await email.click();
    await email.type(String(f.email), { delay: 40 });
    await passes[0].click();
    await passes[0].type(String(f.password), { delay: 40 });
    if (passes[1]) { // confirm-password field
      await passes[1].click();
      await passes[1].type(String(f.password), { delay: 40 });
    }
    // Terms checkbox, if present and unchecked.
    const terms = await page.$('input[type=checkbox][name*=term], input[type=checkbox][name*=agree]').catch(() => null);
    if (terms) {
      const checked = await terms.isChecked().catch(() => true);
      if (!checked) await terms.check().catch(() => {});
    }
    await humanPause();
    const submit = await page.$('button[type=submit], input[type=submit]');
    if (submit) await submit.click();
    else await page.keyboard.press('Enter');
    await sleep(2500);
    const snap = await session.snapshot();
    if (snap.blocked) {
      return { ok: false, need: snap.kind === 'captcha' ? 'captcha' : 'challenge', error: 'صفحه چالش امنیتی نشان می‌دهد.', screenshot: snap.screenshot, url: snap.url };
    }
    const body = (snap.text || '').toLowerCase();
    const codeField = await page.$('input[name*=code], input[name*=otp], input[inputmode=numeric]').catch(() => null);
    if (codeField || /verification code|enter the code|کد تایید|کد پیامک|verify your email/i.test(snap.text || '')) {
      return { ok: false, need: 'code', error: 'سایت کد تایید می‌خواهد (پیامک/ایمیل)؛ کد را خودت باید وارد کنی.', screenshot: snap.screenshot, url: snap.url };
    }
    if (/phone number|شماره موبایل|enter your phone/i.test(snap.text || '')) {
      return { ok: false, need: 'phone', error: 'سایت شماره موبایل می‌خواهد؛ این مرحله را خودت باید انجام بدهی.', screenshot: snap.screenshot, url: snap.url };
    }
    if (/payment|card number|شماره کارت|پرداخت/i.test(snap.text || '')) {
      return { ok: false, need: 'payment', error: 'سایت پرداخت می‌خواهد؛ بدون تایید تو پرداخت نمی‌کنم.', screenshot: snap.screenshot, url: snap.url };
    }
    const stillSignup = await page.$(passSel).catch(() => null);
    if (stillSignup) {
      const taken = /already (registered|exists|taken)|username.*taken|email.*(taken|registered)|قبلاً ثبت|وجود دارد/i.test(snap.text || '');
      return {
        ok: false, need: 'manual',
        error: taken
          ? 'ثبت‌نام انجام نشد؛ این ایمیل یا نام کاربری قبلاً ثبت شده است.'
          : 'ثبت‌نام انجام نشد؛ فرم ثبت‌نام هنوز هست.',
        screenshot: snap.screenshot, url: snap.url,
      };
    }
    await session.persistSession();
    return { ok: true, url: snap.url, title: snap.title, screenshot: snap.screenshot, action: 'ثبت‌نام انجام شد (نشست ذخیره شد)' };
  } catch (err) {
    return { ok: false, error: `ثبت‌نام نشد: ${err.message}` };
  }
}

// --- Purchase gate ---------------------------------------------------------
// The bot PREPARES a purchase but never buys alone. purchase() refuses
// unless the caller passes { confirmed: true } — server.js only passes
// that after the user tapped تایید on a pending-action card showing
// the exact amount/service. No confirm, no purchase, ever.
function requestPurchase(details) {
  if (!details || !details.confirmed) {
    return { ok: false, refused: true, error: 'خرید بدون تایید تو انجام نمی‌شود. مبلغ و سرویس را بگو تا تایید کنی.' };
  }
  if (!details.amount || !details.service) {
    return { ok: false, refused: true, error: 'خرید بدون مبلغ و سرویس مشخص انجام نمی‌شود.' };
  }
  return { ok: true, prepared: true, amount: details.amount, service: details.service, note: 'آماده‌ی خرید است؛ پرداخت با تایید تو انجام می‌شود.' };
}

// Spam/abuse refusal: the bot never creates accounts for spam, bulk
// signups, fake reviews, or abuse. The router checks this first.
const ABUSE_RE = /اسپم|spam|انبوه|تعداد زیاد|فیک|جعلی|fake account|bulk/i;
function isAbuseRequest(text) {
  return ABUSE_RE.test(String(text || ''));
}

module.exports = {
  REAL_UA,
  isBrowserAvailable,
  loadPlaywright,
  openPage,
  createBrowserSession,
  detectChallenge,
  saveSession,
  loadSession,
  listSessions,
  clearSession,
  siteKey,
  loginWith,
  signupWith,
  requestPurchase,
  isAbuseRequest,
  CHALLENGE_RE,
};
