// urltools.js — Mini-Hermes v6.4 JUDGMENT item 7: URL tools.
// Shorten / expand / check links. Free, no-key APIs only, verified
// 2026-12-02 against their public docs (see below) — no key, no
// account, no money. Nothing here creates an account or spends.
//
//   shorten: is.gd primary — GET https://is.gd/create.php?format=json
//     &url=<encoded> -> { "shorturl": "https://is.gd/…" }.
//     Docs: https://is.gd/apishorteningreference.php — no key; limit
//     200 links/hour per IP; a bad URL or taken alias still answers
//     HTTP 200 with "errorcode" in the JSON, so the body is checked,
//     not just response.ok. Cloudflare sometimes 403s cloud networks
//     (proven Oct 2026, cors.dev guide) — hence the fallback.
//     Fallback: TinyURL legacy endpoint — GET
//     https://tinyurl.com/api-create.php?url=<encoded> -> plain-text
//     short URL; bad URL -> HTTP 400 body "Error". No key.
//   expand: no API needed — follow the redirect chain with
//     redirect:'manual' and read Location, max 10 hops.
//   check: HEAD (GET fallback) — status, final URL after redirects,
//     content-type, content-length. Never downloads the body.
//
// Honesty: every function returns { ok:false, error } when the network
// or the provider fails — a short link is never invented. Shortening
// is a PUBLIC write: the long URL becomes publicly resolvable, so
// URLs carrying tokens / private query params are refused outright.
// 'use strict';

const { URL } = require('node:url');

const ISGD_API = 'https://is.gd/create.php?format=json&url=';
const TINYURL_API = 'https://tinyurl.com/api-create.php?url=';
const MAX_HOPS = 10;
const TIMEOUT_MS = 15000;

function fetchImplOf(opts) {
  return (opts && opts.fetchImpl) || fetch;
}

function timedFetch(run, url, init) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  return run(url, { ...(init || {}), signal: ctrl.signal })
    .finally(() => clearTimeout(timer));
}

function normalizeUrl(raw) {
  const u = String(raw || '').trim();
  if (!u) return { ok: false, error: 'آدرس را بده.' };
  let cand = u;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(cand)) cand = 'https://' + cand;
  let parsed;
  try {
    parsed = new URL(cand);
  } catch {
    return { ok: false, error: `«${u}» آدرس درستی نیست.` };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'فقط لینک http و https کوتاه/بررسی می‌شود.' };
  }
  return { ok: true, url: parsed.toString() };
}

// A URL that must never be handed to a public shortener: credentials
// in the userinfo or in query params that look like tokens/keys.
function hasPrivateParts(parsed) {
  if (parsed.username || parsed.password) return true;
  const q = parsed.search || '';
  return /(token|secret|password|passwd|api[_-]?key|auth|session|otp|code)=/i.test(q);
}

async function shortenViaIsGd(longUrl, run) {
  const res = await timedFetch(run, ISGD_API + encodeURIComponent(longUrl));
  const body = await res.text();
  let j;
  try {
    j = JSON.parse(body);
  } catch {
    return { ok: false, error: `is.gd جواب خوانا نداد (HTTP ${res.status}).` };
  }
  if (j.errorcode) {
    // is.gd error codes: 1 bad URL, 2 alias taken, 3 rate limit, 4 other.
    const msg = { 1: 'آدرس درست نیست.', 2: 'نام کوتاه گرفته شده.', 3: 'محدودیت ساعتی is.gd (۲۰۰ لینک در ساعت) — کمی بعد دوباره بگو.' }[j.errorcode]
      || `is.gd خطا داد: ${j.errormessage || ('کد ' + j.errorcode)}`;
    return { ok: false, error: msg, errorcode: j.errorcode };
  }
  if (!j.shorturl || !/^https:\/\/is\.gd\//.test(j.shorturl)) {
    return { ok: false, error: 'is.gd لینک کوتاه برنگرداند.' };
  }
  return { ok: true, short: j.shorturl, provider: 'is.gd' };
}

async function shortenViaTinyUrl(longUrl, run) {
  const res = await timedFetch(run, TINYURL_API + encodeURIComponent(longUrl));
  const body = (await res.text()).trim();
  if (!res.ok || body === 'Error' || !/^https:\/\/tinyurl\.com\//.test(body)) {
    return { ok: false, error: `TinyURL کوتاه نکرد (HTTP ${res.status}).` };
  }
  return { ok: true, short: body, provider: 'tinyurl' };
}

async function shortenUrl(rawUrl, opts) {
  const n = normalizeUrl(rawUrl);
  if (!n.ok) return n;
  let parsed;
  try {
    parsed = new URL(n.url);
  } catch {
    return { ok: false, error: 'آدرس درست نیست.' };
  }
  if (hasPrivateParts(parsed)) {
    return { ok: false, error: 'این لینک توکن/رمز دارد — لینک کوتاه عمومی نمی‌شود؛ لینک خصوصی را کوتاه نکن.' };
  }
  const run = fetchImplOf(opts);
  const first = await shortenViaIsGd(n.url, run).catch((e) => ({ ok: false, error: `is.gd جواب نداد: ${String(e.message || e).slice(0, 120)}` }));
  if (first.ok) return { ok: true, kind: 'shorten', long: n.url, short: first.short, provider: first.provider };
  const second = await shortenViaTinyUrl(n.url, run).catch((e) => ({ ok: false, error: `TinyURL جواب نداد: ${String(e.message || e).slice(0, 120)}` }));
  if (second.ok) return { ok: true, kind: 'shorten', long: n.url, short: second.short, provider: second.provider };
  return { ok: false, error: `کوتاه نشد — is.gd: ${first.error} TinyURL: ${second.error}` };
}

async function expandUrl(rawUrl, opts) {
  const n = normalizeUrl(rawUrl);
  if (!n.ok) return n;
  const run = fetchImplOf(opts);
  const hops = [];
  let current = n.url;
  for (let i = 0; i < MAX_HOPS; i++) {
    let res;
    try {
      res = await timedFetch(run, current, { method: 'HEAD', redirect: 'manual' });
    } catch (e) {
      return { ok: false, error: `«${current}» باز نشد: ${String(e.message || e).slice(0, 120)}`, hops, current };
    }
    const loc = res.headers && typeof res.headers.get === 'function' ? res.headers.get('location') : null;
    hops.push({ url: current, status: res.status });
    if (!loc || res.status < 300 || res.status >= 400) {
      return { ok: true, kind: 'expand', short: n.url, final: current, status: res.status, hops };
    }
    let next;
    try {
      next = new URL(loc, current).toString();
    } catch {
      return { ok: false, error: `مقصد ریدایرکت خوانا نیست: ${loc}`, hops, current };
    }
    if (next === current) return { ok: true, kind: 'expand', short: n.url, final: current, status: res.status, hops, note: 'ریدایرکت به خودش برمی‌گردد.' };
    current = next;
  }
  return { ok: false, error: `بیش از ${MAX_HOPS} ریدایرکت — احتمال حلقه است.`, hops, current };
}

async function checkUrl(rawUrl, opts) {
  const n = normalizeUrl(rawUrl);
  if (!n.ok) return n;
  const run = fetchImplOf(opts);
  let res;
  try {
    res = await timedFetch(run, n.url, { method: 'HEAD', redirect: 'follow' });
    if (res.status === 405 || res.status === 501) {
      res = await timedFetch(run, n.url, { method: 'GET', redirect: 'follow' });
    }
  } catch (e) {
    return { ok: false, error: `«${n.url}» در دسترس نیست: ${String(e.message || e).slice(0, 120)}`, reachable: false };
  }
  const headers = res.headers && typeof res.headers.get === 'function' ? res.headers : null;
  const len = headers ? headers.get('content-length') : null;
  const type = headers ? headers.get('content-type') : null;
  return {
    ok: res.ok,
    kind: 'check',
    url: n.url,
    finalUrl: res.url || n.url,
    status: res.status,
    reachable: res.ok,
    contentType: type || null,
    sizeBytes: len !== null && len !== undefined && len !== '' ? Number(len) : null,
    error: res.ok ? undefined : `سرور جواب داد HTTP ${res.status}.`,
  };
}

module.exports = { shortenUrl, expandUrl, checkUrl, normalizeUrl, ISGD_API, TINYURL_API };
