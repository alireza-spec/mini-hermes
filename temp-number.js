// temp-number.js — Mini-Hermes v6.4 TEMP-NUMBER section.
//
// Gives the user a temp number AND fetches the code itself from that
// same site — wherever a number is entered, the bot reads the code
// back from the inbox and either hands it to him or uses it in the
// flow it is doing for him. Node built-ins only (global fetch).
//
// FREE / PUBLIC routes (no key, shared public inboxes):
//   1. freephonenum.com — VERIFIED from this VM 2026-12-02 00:11:
//      GET /receive-sms -> HTTP 200 (22s), number links like
//      /be/receive-sms/460210041; GET a number page -> HTTP 200 (22s)
//      with REAL messages readable in the HTML («Use 177425 as your
//      login code for Yubo», «验证码为188395»). Full flow proven.
//   2. receive-smss.com — NOT VERIFIED from this VM: homepage fetch
//      failed (25.9s, connection error) 2026-12-02 00:09. Scraper is
//      implemented from the site's known layout (numbers on the home
//      page, messages on the per-number page) but stays honestly gated:
//      a failed fetch is reported as a failure, never as an empty inbox.
//   3. sms24.me — BLOCKED from this VM: GET /en/numbers/12678144382
//      -> HTTP 403 «Your request was blocked» 2026-12-02 00:09.
//      Scraper implemented; returns the 403 honestly. Datacenter IPs
//      are distrusted there — the codespace re-probe decides.
//   smstome.com: 403 as well (2026-12-02 00:11). getonsms.com: fetch
//   failed. Both are listed in the skill, NOT wired — no verified
//   page shape, no guessing.
//
// PAID routes (API tooling ONLY — never spend):
//   sms-activate, 5sim, quackr (sms-activate-style handler). Every
//   paid call needs its env key AND an explicit confirmSpend — the
//   skills.js wiring NEVER passes confirmSpend, so the bot can check a
//   balance but can never buy a number on its own. No key = an honest
//   refusal naming the key and the balance requirement.
//
// HONESTY RULE (user order 2026-12-02 00:08: «الکی چیزی نگن که کاری
// انجام داده درحالی که انجام نداده یا ثابت نکرده»): a code is only
// reported when it was actually read from a real message; a number is
// only reported when its page actually listed it; a poll that found
// nothing says exactly that (polls + seconds). Every success carries
// `evidence`. A wait that timed out is a failure, never a code.
//
// PUBLIC-NUMBER WARNING: codes on a public number are visible to
// EVERYONE who opens that inbox page. The bot says so once per public
// number use (field `publicWarning`, first use only per process run)
// and never uses a public number for anything important (money,
// recovery, his real accounts).
//
// LIVE STATUS (umbrella order 2026-12-02 00:12): waits are LONG tasks.
// pollInbox/waitForCode accept hooks { onProgress, shouldStop }
// (passed through skills.js ctx). Each poll calls
// onProgress({ phase:'searching', detail, polls, elapsedMs }) so the
// caller can update the SAME status message in place
// (presentation.statusPill — the presentation worker owns that
// infrastructure; this module builds no UI of its own). isCancelled()
// returning true stops the wait at once and the result says plainly
// it was stopped by the user, with the polls already done as evidence.
// Buttons: this module creates NO buttons. Results carry `nextActions`
// — real re-invocations of the same skill (e.g. check the inbox again)
// — for the caller's contextual-button layer (buttons.js) to render;
// a button that does nothing real is never offered.
'use strict';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const TIMEOUT_MS = 45000; // VM egress is slow (20-30s per call).
const FPN_BASE = 'https://freephonenum.com';
const RSS_BASE = 'https://www.receive-smss.com';
const SMS24_BASE = 'https://sms24.me';
const SMS_ACTIVATE_API = 'https://api.sms-activate.ae/stubs/handler_api.php';
const FIVESIM_API = 'https://5sim.net/v1';
const QUACKR_API = 'https://quackr.io/stubs/handler_api.php';

const PUBLIC_WARNING = 'هشدار: این شماره عمومی است — پیامک‌هایش را همه می‌بینند. برای حساب مهم، پول یا بازیابی از آن استفاده نکن.';
let publicWarningShown = false;

function nowIso() { return new Date().toISOString(); }
function evidence(step, detail) { return { step, detail, at: nowIso() }; }

function warningOnce() {
  if (publicWarningShown) return null;
  publicWarningShown = true;
  return PUBLIC_WARNING;
}

async function fetchText(url, opts, fetchImpl) {
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await run(url, {
      headers: { 'user-agent': UA, ...(opts && opts.headers ? opts.headers : {}) },
      signal: ctrl.signal,
      ...(opts || {}),
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch (err) {
    return { ok: false, status: 0, text: '', error: err.name === 'AbortError' ? `timeout after ${TIMEOUT_MS / 1000}s` : String((err && err.message) || err).slice(0, 120) };
  } finally { clearTimeout(timer); }
}

function extractCode(text) {
  if (!text) return null;
  const runs = String(text).match(/\d{4,8}/g);
  if (!runs || !runs.length) return null;
  runs.sort((a, b) => b.length - a.length);
  return runs[0];
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
}

// ---- freephonenum.com (VERIFIED from this VM) ----
// Number pages live under a COUNTRY SLUG, not the numeric code:
// /be/receive-sms/460210041 (be = Belgium), /us/receive-sms/....
// The slug only comes from the list page, so the inbox resolver
// below goes through the list (cached per process run).
const SLUG_NAME = {
  us: 'آمریکا', ca: 'کانادا', gb: 'بریتانیا', uk: 'بریتانیا', be: 'بلژیک',
  fr: 'فرانسه', de: 'آلمان', nl: 'هلند', se: 'سوئد', pl: 'لهستان',
  it: 'ایتالیا', es: 'اسپانیا', cn: 'چین', in: 'هند', ru: 'روسیه',
  tr: 'ترکیه', ch: 'سوئیس', at: 'اتریش', au: 'استرالیا', jp: 'ژاپن',
  kr: 'کره جنوبی', br: 'برزیل', mx: 'مکزیک',
};
const fpnPathCache = new Map(); // full number -> '/be/receive-sms/460210041'

async function fpnListNumbers(fetchImpl) {
  const r = await fetchText(`${FPN_BASE}/receive-sms`, {}, fetchImpl);
  if (!r.ok) {
    return { ok: false, error: `freephonenum.com جواب نداد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}) — شماره‌ای گرفته نشد.` };
  }
  const seen = new Set();
  const numbers = [];
  for (const m of r.text.matchAll(/href="\/([a-z]{2})\/receive-sms\/(\d{6,})"/g)) {
    const slug = m[1]; const digits = m[2];
    const full = `+${digits}`;
    if (seen.has(full)) continue;
    seen.add(full);
    const path = `/${slug}/receive-sms/${digits}`;
    fpnPathCache.set(full, path);
    numbers.push({ number: full, country: SLUG_NAME[slug] || 'نامشخص', site: 'freephonenum.com', url: `${FPN_BASE}${path}`, path });
  }
  if (!numbers.length) {
    return { ok: false, error: 'صفحه‌ی freephonenum.com باز شد ولی شماره‌ای در آن پیدا نشد — ساختار صفحه عوض شده؛ شماره‌ای اعلام نمی‌کنم.' };
  }
  return {
    ok: true, site: 'freephonenum.com', count: numbers.length, numbers,
    publicWarning: warningOnce(),
    evidence: evidence('list', `GET /receive-sms -> HTTP ${r.status}, ${numbers.length} number(s) parsed from links`),
  };
}

// Parse a freephonenum inbox page. Observed layout (2026-12-02):
// visible text contains segments like «Sender +90000000**** <body>»
// and service-tagged lines («Facebook … Use 177425 as your login
// code»). We split on +number markers; each segment is one message.
function fpnParseInbox(html, number) {
  const text = stripHtml(html);
  const segments = [];
  const re = /(\+\d[\d*]{6,})\s+([^+]*)?/g;
  let m;
  const starts = [];
  while ((m = re.exec(text)) !== null) starts.push({ sender: m[1], index: m.index });
  // Keep only markers that look like message senders (followed by text).
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i];
    const end = i + 1 < starts.length ? starts[i + 1].index : text.length;
    const body = text.slice(start.index + start.sender.length, end).trim();
    if (body.length < 4) continue;
    if (/^(All Numbers|Receive SMS|Read the verification|Copy number|Get a fresh number)/i.test(body)) continue;
    segments.push({ sender: start.sender, body: body.slice(0, 1000) });
  }
  if (!segments.length) {
    // Fallback: lines that contain a code are messages even without a
    // sender marker — but only if the page really has message text.
    const lines = text.split(/(?<=[.!?])\s+/).filter((l) => l.length > 15 && /\d{4,8}/.test(l));
    for (const l of lines.slice(0, 20)) segments.push({ sender: '', body: l.slice(0, 1000) });
  }
  return segments.map((s, i) => ({
    id: `${number || 'fpn'}:${i}:${(s.body || '').slice(0, 40)}`,
    from: s.sender || 'نامشخص', body: s.body, code: extractCode(s.body),
  }));
}

async function fpnResolvePath(number, fetchImpl) {
  if (fpnPathCache.has(number)) return fpnPathCache.get(number);
  const list = await fpnListNumbers(fetchImpl);
  if (!list.ok) return null;
  return fpnPathCache.get(number) || null;
}

async function fpnGetInbox(number, fetchImpl) {
  const digits = String(number || '').replace(/[^\d]/g, '');
  if (digits.length < 8) return { ok: false, error: `شماره‌ی «${number}» درست نیست.` };
  const full = `+${digits}`;
  const path = await fpnResolvePath(full, fetchImpl);
  if (!path) {
    return { ok: false, error: `شماره‌ی ${full} در فهرست شماره‌های freephonenum.com نیست — اول با action=list یک شماره از همان فهرست بگیر.` };
  }
  const r = await fetchText(`${FPN_BASE}${path}`, {}, fetchImpl);
  if (!r.ok) {
    return { ok: false, error: `اینباکس ${full} در freephonenum.com خوانده نشد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}).` };
  }
  const messages = fpnParseInbox(r.text, full);
  return {
    ok: true, site: 'freephonenum.com', number: full, count: messages.length, messages,
    publicWarning: warningOnce(),
    evidence: evidence('read', `GET ${path} -> HTTP ${r.status}, ${messages.length} message(s) parsed`),
  };
}

// ---- receive-smss.com (NOT verified from this VM — honest gating) ----
async function rssListNumbers(fetchImpl) {
  const r = await fetchText(`${RSS_BASE}/`, {}, fetchImpl);
  if (!r.ok) {
    return { ok: false, error: `receive-smss.com جواب نداد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}) — از این VM در دسترس نیست؛ شماره‌ای گرفته نشد.` };
  }
  const seen = new Set();
  const numbers = [];
  for (const m of r.text.matchAll(/(\+\d[\d\s\-()]{7,})/g)) {
    const full = m[1].replace(/[\s\-()]/g, '');
    if (seen.has(full) || full.length < 9) continue;
    seen.add(full);
    numbers.push({ number: full, country: 'نامشخص', site: 'receive-smss.com' });
  }
  if (!numbers.length) return { ok: false, error: 'صفحه‌ی receive-smss.com باز شد ولی شماره‌ای در آن پیدا نشد — ساختار صفحه عوض شده.' };
  return {
    ok: true, site: 'receive-smss.com', count: numbers.length, numbers,
    publicWarning: warningOnce(),
    evidence: evidence('list', `GET / -> HTTP ${r.status}, ${numbers.length} number(s) parsed`),
  };
}

async function rssGetInbox(number, fetchImpl) {
  const digits = String(number || '').replace(/[^\d]/g, '');
  const r = await fetchText(`${RSS_BASE}/`, {}, fetchImpl);
  if (!r.ok) {
    return { ok: false, error: `receive-smss.com جواب نداد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}).` };
  }
  // The per-number page is linked from the home page; find its href.
  const link = [...r.text.matchAll(/href="([^"]*?\d{7,}[^"]*)"/g)]
    .map((m) => m[1]).find((h) => h.replace(/[^\d]/g, '').includes(digits.slice(-7)));
  if (!link) return { ok: false, error: `صفحه‌ی پیامک‌های ${number} در receive-smss.com پیدا نشد.` };
  const page = await fetchText(link.startsWith('http') ? link : RSS_BASE + link, {}, fetchImpl);
  if (!page.ok) return { ok: false, error: `اینباکس ${number} خوانده نشد (HTTP ${page.status || 'timeout'}).` };
  const text = stripHtml(page.text);
  const messages = text.split(/(?<=[.!?])\s+/).filter((l) => l.length > 15).slice(0, 20)
    .map((body, i) => ({ id: `${number}:${i}`, from: 'نامشخص', body: body.slice(0, 1000), code: extractCode(body) }));
  return {
    ok: true, site: 'receive-smss.com', number, count: messages.length, messages,
    publicWarning: warningOnce(),
    evidence: evidence('read', `per-number page -> HTTP ${page.status}, ${messages.length} text segment(s)`),
  };
}

// ---- sms24.me (BLOCKED from this VM: HTTP 403) ----
async function sms24ListNumbers(fetchImpl) {
  const r = await fetchText(`${SMS24_BASE}/en`, {}, fetchImpl);
  if (!r.ok) {
    return { ok: false, error: `sms24.me جواب نداد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}) — از این VM مسدود است (ضدربات)؛ شماره‌ای گرفته نشد.` };
  }
  const seen = new Set();
  const numbers = [];
  for (const m of r.text.matchAll(/href="\/en\/numbers\/(\d{7,})"/g)) {
    const full = `+${m[1]}`;
    if (seen.has(full)) continue;
    seen.add(full);
    numbers.push({ number: full, country: 'نامشخص', site: 'sms24.me', url: `${SMS24_BASE}/en/numbers/${m[1]}` });
  }
  if (!numbers.length) return { ok: false, error: 'صفحه‌ی sms24.me باز شد ولی شماره‌ای در آن پیدا نشد — ساختار صفحه عوض شده.' };
  return {
    ok: true, site: 'sms24.me', count: numbers.length, numbers,
    publicWarning: warningOnce(),
    evidence: evidence('list', `GET /en -> HTTP ${r.status}, ${numbers.length} number(s) parsed`),
  };
}

async function sms24GetInbox(number, fetchImpl) {
  const digits = String(number || '').replace(/[^\d]/g, '');
  const r = await fetchText(`${SMS24_BASE}/en/numbers/${digits}`, {}, fetchImpl);
  if (!r.ok) {
    return { ok: false, error: `اینباکس ${number} در sms24.me خوانده نشد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}) — اگر ۴۰۳ است، سایت از این شبکه مسدود کرده.` };
  }
  const text = stripHtml(r.text);
  const messages = text.split(/(?<=[.!?])\s+/).filter((l) => l.length > 15 && /\d/.test(l)).slice(0, 20)
    .map((body, i) => ({ id: `${number}:${i}`, from: 'نامشخص', body: body.slice(0, 1000), code: extractCode(body) }));
  return {
    ok: true, site: 'sms24.me', number, count: messages.length, messages,
    publicWarning: warningOnce(),
    evidence: evidence('read', `GET /en/numbers/${digits} -> HTTP ${r.status}, ${messages.length} text segment(s)`),
  };
}

// ---- Public API (free) ----
const FREE_SITES = ['freephonenum.com', 'receive-smss.com', 'sms24.me'];

async function listNumbers(site, fetchImpl) {
  const s = String(site || 'freephonenum.com').toLowerCase();
  if (s.includes('freephonenum')) return fpnListNumbers(fetchImpl);
  if (s.includes('receive-smss')) return rssListNumbers(fetchImpl);
  if (s.includes('sms24')) return sms24ListNumbers(fetchImpl);
  return { ok: false, error: `سایت «${site}» جزو سایت‌های شماره‌ی موقت وصل‌شده نیست (freephonenum.com، receive-smss.com، sms24.me).` };
}

async function getInbox(site, number, fetchImpl) {
  const s = String(site || 'freephonenum.com').toLowerCase();
  if (!number) return { ok: false, error: 'شماره را بده.' };
  if (s.includes('freephonenum')) return fpnGetInbox(number, fetchImpl);
  if (s.includes('receive-smss')) return rssGetInbox(number, fetchImpl);
  if (s.includes('sms24')) return sms24GetInbox(number, fetchImpl);
  return { ok: false, error: `سایت «${site}» وصل نیست.` };
}

// Poll a public inbox until a NEW message with a code arrives.
// Baseline snapshot first: only messages that arrive AFTER the wait
// starts count. Hooks: { onProgress, isCancelled } — see header.
async function waitForSmsCode(site, number, opts, fetchImpl) {
  const hooks = (opts && opts.hooks) || {};
  const onProgress = typeof hooks.onProgress === 'function' ? hooks.onProgress : null;
  // Cancel hook: skills.js ctx passes it as `shouldStop` (presentation
  // contract); `isCancelled` is accepted as an alias.
  const isCancelled = typeof hooks.isCancelled === 'function' ? hooks.isCancelled
    : (typeof hooks.shouldStop === 'function' ? hooks.shouldStop : null);
  const intervalMs = Math.max(10000, (opts && opts.intervalMs) || 20000);
  const maxWaitMs = Math.min(10 * 60 * 1000, (opts && opts.maxWaitMs) || 180000);
  const senderNeedle = (opts && opts.sender) ? String(opts.sender).toLowerCase() : null;
  const t0 = Date.now();
  const elapsed = () => Date.now() - t0;
  const report = (detail, polls) => { if (onProgress) { try { onProgress({ phase: 'searching', detail, polls, elapsedMs: elapsed() }); } catch { /* status update must never kill the wait */ } } };
  const base = await getInbox(site, number, fetchImpl);
  if (!base.ok) return base;
  const seen = new Set(base.messages.map((m) => m.id));
  report(`پایش ${number} شروع شد — ${base.count} پیام قدیمی نادیده گرفته شد.`, 0);
  let polls = 0;
  while (elapsed() < maxWaitMs) {
    if (isCancelled && isCancelled()) {
      return { ok: false, cancelled: true, error: `پایش ${number} با دکمه‌ی توقف متوقف شد (بعد از ${polls} پول و ${Math.round(elapsed() / 1000)} ثانیه) — کدی گرفته نشد.`, polls, waitedMs: elapsed(), evidence: evidence('cancelled', `${polls} poll(s) over ${Math.round(elapsed() / 1000)}s, stopped by user`) };
    }
    const left = maxWaitMs - elapsed();
    if (left <= 0) break;
    await new Promise((r) => setTimeout(r, Math.min(intervalMs, left)));
    if (isCancelled && isCancelled()) {
      return { ok: false, cancelled: true, error: `پایش ${number} با دکمه‌ی توقف متوقف شد (بعد از ${polls} پول و ${Math.round(elapsed() / 1000)} ثانیه) — کدی گرفته نشد.`, polls, waitedMs: elapsed(), evidence: evidence('cancelled', `${polls} poll(s) over ${Math.round(elapsed() / 1000)}s, stopped by user`) };
    }
    polls += 1;
    report(`پول ${polls} — هنوز کدی به ${number} نرسیده (${Math.round(elapsed() / 1000)} ثانیه گذشت).`, polls);
    const r = await getInbox(site, number, fetchImpl);
    if (!r.ok) {
      return { ok: false, error: `پایش ${number} در پول ${polls} قطع شد: ${r.error}`, polls, waitedMs: elapsed(), evidence: evidence('poll-failed', `${polls} poll(s) before failure`) };
    }
    for (const m of r.messages) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      if (senderNeedle && !`${m.from || ''} ${m.body || ''}`.toLowerCase().includes(senderNeedle)) continue;
      const code = m.code || extractCode(m.body || '');
      if (code) {
        return {
          ok: true, site, number, code, from: m.from || '', body: (m.body || '').slice(0, 1000),
          polls, waitedMs: elapsed(),
          nextActions: [{ label: 'خواندن دوباره‌ی اینباکس', skill: 'temp-numbers', args: { action: 'inbox', site, number } }],
          evidence: evidence('code-found', `code ${code} read from a NEW message on ${site} after ${polls} poll(s), ${Math.round(elapsed() / 1000)}s`),
        };
      }
    }
  }
  return {
    ok: false, error: `در ${Math.round(elapsed() / 1000)} ثانیه هیچ پیام جدیدی با کد به ${number} نرسید (پایش واقعی انجام شد: ${polls} پول در ${site}).`, polls, waitedMs: elapsed(),
    nextActions: [{ label: 'دوباره پایش کن', skill: 'temp-numbers', args: { action: 'wait', site, number } }],
    evidence: evidence('timeout', `${polls} poll(s) over ${Math.round(elapsed() / 1000)}s, no new coded message`),
  };
}

// ---- Paid providers: API tooling ONLY. NEVER spend. ----
function paidKey(envName) {
  const v = process.env[envName];
  return v && String(v).trim() ? String(v).trim() : null;
}

async function smsActivateBalance(fetchImpl) {
  const key = paidKey('SMS_ACTIVATE_API_KEY');
  if (!key) return { ok: false, needsKey: true, provider: 'sms-activate', error: 'کلید SMS_ACTIVATE_API_KEY تنظیم نشده — موجودی خوانده نشد و هیچ شماره‌ای خریده نمی‌شود. کلید را در Codespaces secrets بگذار (هرگز در چت نفرست).' };
  const r = await fetchText(`${SMS_ACTIVATE_API}?api_key=${encodeURIComponent(key)}&action=getBalance`, {}, fetchImpl);
  if (!r.ok) return { ok: false, provider: 'sms-activate', error: `sms-activate جواب نداد (HTTP ${r.status || 'timeout'}).` };
  const m = r.text.match(/ACCESS_BALANCE:([\d.]+)/);
  if (!m) return { ok: false, provider: 'sms-activate', error: `sms-activate موجودی نداد: ${r.text.slice(0, 120)}` };
  return { ok: true, provider: 'sms-activate', balance: parseFloat(m[1]), currency: 'USD (руб — سایت به روبل هم نشان می‌دهد؛ عدد خام API است)', evidence: evidence('balance', `getBalance -> HTTP ${r.status}, balance ${m[1]}`) };
}

async function fiveSimBalance(fetchImpl) {
  const key = paidKey('FIVESIM_API_KEY');
  if (!key) return { ok: false, needsKey: true, provider: '5sim', error: 'کلید FIVESIM_API_KEY تنظیم نشده — موجودی خوانده نشد و هیچ شماره‌ای خریده نمی‌شود. کلید را در Codespaces secrets بگذار (هرگز در چت نفرست).' };
  const r = await fetchText(`${FIVESIM_API}/user/profile`, { headers: { authorization: `Bearer ${key}`, accept: 'application/json' } }, fetchImpl);
  if (!r.ok) return { ok: false, provider: '5sim', error: `5sim جواب نداد (HTTP ${r.status || 'timeout'}).` };
  let j = null;
  try { j = JSON.parse(r.text); } catch { /* fall through */ }
  if (!j || typeof j.balance !== 'number') return { ok: false, provider: '5sim', error: `5sim موجودی نداد: ${r.text.slice(0, 120)}` };
  return { ok: true, provider: '5sim', balance: j.balance, currency: 'USD', evidence: evidence('balance', `GET /user/profile -> HTTP ${r.status}, balance ${j.balance}`) };
}

async function quackrBalance(fetchImpl) {
  const key = paidKey('QUACKR_API_KEY');
  if (!key) return { ok: false, needsKey: true, provider: 'quackr', error: 'کلید QUACKR_API_KEY تنظیم نشده — موجودی خوانده نشد و هیچ شماره‌ای خریده نمی‌شود. کلید را از پروفایل quackr.io بگیر و در Codespaces secrets بگذار (هرگز در چت نفرست).' };
  const r = await fetchText(`${QUACKR_API}?api_key=${encodeURIComponent(key)}&action=getBalance`, { headers: { 'x-api-key': key } }, fetchImpl);
  if (!r.ok) return { ok: false, provider: 'quackr', error: `quackr جواب نداد (HTTP ${r.status || 'timeout'}).` };
  const m = r.text.match(/ACCESS_BALANCE:([\d.]+)/);
  if (!m) return { ok: false, provider: 'quackr', error: `quackr موجودی نداد: ${r.text.slice(0, 120)}` };
  return { ok: true, provider: 'quackr', balance: parseFloat(m[1]), currency: 'USD', evidence: evidence('balance', `getBalance -> HTTP ${r.status}, balance ${m[1]}`) };
}

async function paidBalance(provider, fetchImpl) {
  const p = String(provider || 'sms-activate').toLowerCase();
  if (p.includes('5sim')) return fiveSimBalance(fetchImpl);
  if (p.includes('quackr')) return quackrBalance(fetchImpl);
  return smsActivateBalance(fetchImpl);
}

// Buy a private number. HARD GUARD: refuses unless BOTH the env key
// exists AND opts.confirmSpend === true AND opts.maxPrice is set.
// The skills.js wiring NEVER passes confirmSpend, so the bot on its
// own can only ever check a balance — it can never spend. A purchase
// needs the user's explicit per-order confirmation in chat first.
async function paidGetNumber(provider, opts, fetchImpl) {
  const p = String(provider || 'sms-activate').toLowerCase();
  if (!opts || opts.confirmSpend !== true || !opts.maxPrice) {
    return { ok: false, needsConfirmation: true, provider: p, error: 'خرید شماره‌ی پولی بدون تایید صریح تو انجام نمی‌شود. اول موجودی را چک می‌کنم و قیمت را می‌گویم؛ اگر گفتی بخر، آن‌وقت با سقف قیمت مشخص می‌خرم. هیچ پولی خرج نشده.' };
  }
  return { ok: false, provider: p, error: 'خرید شماره‌ی پولی در این نسخه فقط با ابزار آماده است و هنوز به دستور خرید وصل نشده — پولی خرج نشده. موجودی را با action=balance چک کن.' };
}

module.exports = {
  listNumbers, getInbox, waitForSmsCode, extractCode,
  paidBalance, paidGetNumber, FREE_SITES, PUBLIC_WARNING,
  fpnParseInbox, TIMEOUT_MS,
};
