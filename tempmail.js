// tempmail.js — Mini-Hermes v5 GuerrillaMail temp addresses.
//
// Free AJAX API, no key: get_email_address / check_email / fetch_email.
// Rate-limited in-process: at most one call per 5 s, at most 3
// addresses per process run. ABUSE NOTE (user order): temp mail is
// for throwaway sign-ups the user asked for, never for spam or
// evading bans — the skill note says so and the module never
// auto-creates addresses in bulk.
'use strict';

const BASE = 'https://api.guerrillamail.com/ajax.php';
const MIN_INTERVAL_MS = 5000;
const MAX_ADDRESSES_PER_RUN = 3;

let lastCallAt = 0;
let addressesMade = 0;

function throttle() {
  const now = Date.now();
  if (now - lastCallAt < MIN_INTERVAL_MS) {
    return { ok: false, error: `برای درخواست بعدی ${Math.ceil((MIN_INTERVAL_MS - (now - lastCallAt)) / 1000)} ثانیه صبر کن (محدودیت نرخ GuerrillaMail).` };
  }
  lastCallAt = now;
  return { ok: true };
}

async function callApi(params, fetchImpl) {
  const th = throttle();
  if (!th.ok) return th;
  const run = fetchImpl || fetch;
  const qs = new URLSearchParams({ ...params, lang: 'en' }).toString();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await run(`${BASE}?${qs}`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: ctrl.signal });
    if (!res.ok) return { ok: false, error: `GuerrillaMail جواب نداد (HTTP ${res.status}).` };
    return { ok: true, json: await res.json() };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'GuerrillaMail timeout شد.' : `GuerrillaMail جواب نداد: ${String((err && err.message) || err).slice(0, 120)}` };
  } finally { clearTimeout(timer); }
}

async function getAddress(fetchImpl) {
  if (addressesMade >= MAX_ADDRESSES_PER_RUN) {
    return { ok: false, error: 'در این اجرای ربات بیش از ۳ ایمیل موقت ساخته نمی‌شود (جلوگیری از سوءاستفاده).' };
  }
  const r = await callApi({ f: 'get_email_address' }, fetchImpl);
  if (!r.ok) return r;
  const j = r.json || {};
  if (!j.email_addr) return { ok: false, error: 'GuerrillaMail آدرسی نداد.' };
  addressesMade += 1;
  return { ok: true, email: j.email_addr, alias: j.alias || null, sidToken: j.sid_token || null, note: 'ایمیل موقت است؛ برای اسپم یا دور زدن ممنوعیت استفاده نمی‌شود.' };
}

async function checkEmail(sidToken, fetchImpl) {
  if (!sidToken) return { ok: false, error: 'توکن نشست ایمیل موقت را بده.' };
  const r = await callApi({ f: 'check_email', sid_token: sidToken }, fetchImpl);
  if (!r.ok) return r;
  const list = (r.json && r.json.list) || [];
  return { ok: true, count: list.length, messages: list.map((m) => ({ id: m.mail_id, from: m.mail_from, subject: m.mail_subject, date: m.mail_date, read: m.mail_read })) };
}

async function fetchEmail(sidToken, mailId, fetchImpl) {
  if (!sidToken || !mailId) return { ok: false, error: 'توکن نشست و شناسه‌ی پیام را بده.' };
  const r = await callApi({ f: 'fetch_email', sid_token: sidToken, email_id: mailId }, fetchImpl);
  if (!r.ok) return r;
  return { ok: true, message: r.json || {} };
}

module.exports = { getAddress, checkEmail, fetchEmail, MIN_INTERVAL_MS, MAX_ADDRESSES_PER_RUN };
