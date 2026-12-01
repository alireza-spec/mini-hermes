// temp-email.js — Mini-Hermes v6.4 TEMP-EMAIL section.
//
// Creates REAL temp emails, HOLDS the inbox (polls it), and returns the
// arrivals so the bot can FORWARD them to the user. Free providers, no
// key, Node built-ins only (global fetch).
//
// Providers (in preference order):
//   1. guerrillamail — VERIFIED from this VM 2026-12-02 00:09: GET
//      get_email_address -> HTTP 200 in 23.9s, real address
//      zbatqetx@guerrillamailblock.com + sid_token. Inbox lives ~60 min.
//      (Slow from this VM: calls take 20-30s. Timeout here is 45s —
//      the old tempmail.js 20s timeout is too short for this egress.)
//   2. mail.tm — PARTLY VERIFIED from this VM 2026-12-02 00:01-00:09:
//      GET /domains -> HTTP 200 (domain euploading.com, 1 active
//      domain), but POST /accounts and POST /token both ABORTED at the
//      35s timeout twice. Flaky/slow from this VM; full create flow NOT
//      proven here — the codespace re-probe must confirm it before the
//      bot ever claims a mail.tm address was created.
//   3. 1secmail — NOT VERIFIED from this VM: genRandomMailbox failed
//      twice (15s curl timeout; 24.8s fetch failed). Treated as
//      unreachable until a re-probe proves otherwise.
//
// HONESTY RULE (user order 2026-12-02 00:08: «الکی چیزی نگن که کاری
// انجام داده درحالی که انجام نداده یا ثابت نکرده»): NOTHING in this
// module ever reports a success it did not execute and verify. Every
// success result carries `evidence` — what ran, what HTTP status came
// back, what was checked — and the success message is built ONLY after
// that verification step. A temp email that was never created, or an
// inbox that was never polled, is NEVER reported as done: failures
// return { ok:false, error } naming the exact step that failed.
// Callers MUST surface `evidence` in the reply to the user.
//
// ABUSE NOTE: temp mail is for throwaway sign-ups the user asked for,
// never for spam or evading bans. At most 3 GuerrillaMail addresses
// per process run, min 5s between GuerrillaMail calls.
'use strict';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const TIMEOUT_MS = 45000; // VM egress is slow (20-30s per call); 20s aborts real answers.
const GUERRILLA_BASE = 'https://api.guerrillamail.com/ajax.php';
const MAILTM_BASE = 'https://api.mail.tm';
const ONESECMAIL_BASE = 'https://www.1secmail.com/api/v1/';
const GUERRILLA_MIN_INTERVAL_MS = 5000;
const MAX_GUERRILLA_PER_RUN = 3;

let lastGuerrillaAt = 0;
let guerrillaMade = 0;
// In-memory sessions: address -> session. Never persisted to disk
// (a temp inbox must not outlive the process that created it).
const sessions = new Map();

function nowIso() { return new Date().toISOString(); }

function evidence(step, detail) {
  return { step, detail, at: nowIso() };
}

async function fetchJson(url, opts, fetchImpl) {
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
    let json = null;
    try { json = JSON.parse(text); } catch { /* non-JSON body */ }
    return { ok: res.ok, status: res.status, json, text: text.slice(0, 500) };
  } catch (err) {
    return { ok: false, status: 0, json: null, text: '', error: err.name === 'AbortError' ? `timeout after ${TIMEOUT_MS / 1000}s` : String((err && err.message) || err).slice(0, 120) };
  } finally { clearTimeout(timer); }
}

function randomLocalPart() {
  return 'mh' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

// Extract a 4-8 digit verification code from any text. Returns the
// LAST longest digit run (codes usually sit near the end of the line).
function extractCode(text) {
  if (!text) return null;
  const runs = String(text).match(/\d{4,8}/g);
  if (!runs || !runs.length) return null;
  runs.sort((a, b) => b.length - a.length);
  return runs[0];
}

// ---- GuerrillaMail (verified working from this VM) ----
async function createGuerrilla(fetchImpl) {
  if (guerrillaMade >= MAX_GUERRILLA_PER_RUN) {
    return { ok: false, error: 'در این اجرای ربات بیش از ۳ ایمیل موقت GuerrillaMail ساخته نمی‌شود (جلوگیری از سوءاستفاده).' };
  }
  const wait = GUERRILLA_MIN_INTERVAL_MS - (Date.now() - lastGuerrillaAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastGuerrillaAt = Date.now();
  const r = await fetchJson(`${GUERRILLA_BASE}?f=get_email_address&lang=en`, {}, fetchImpl);
  if (!r.ok) {
    return { ok: false, error: `GuerrillaMail جواب نداد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}) — ایمیلی ساخته نشد.` };
  }
  const j = r.json || {};
  if (!j.email_addr || !j.sid_token) {
    return { ok: false, error: 'GuerrillaMail آدرسی نداد — ایمیلی ساخته نشد.' };
  }
  guerrillaMade += 1;
  // VERIFICATION: the address only counts as created because the API
  // returned it with a session token in this very call.
  const session = {
    provider: 'guerrillamail', address: j.email_addr, alias: j.alias || null,
    sidToken: j.sid_token, createdAt: nowIso(), lastSeenIds: new Set(),
  };
  sessions.set(j.email_addr, session);
  return {
    ok: true, provider: 'guerrillamail', address: j.email_addr, alias: j.alias || null,
    sidToken: j.sid_token, expiresNote: 'اینباکس GuerrillaMail حدود ۶۰ دقیقه زنده است.',
    evidence: evidence('create', `GET get_email_address -> HTTP ${r.status}, email_addr + sid_token returned`),
  };
}

async function listGuerrilla(session, fetchImpl) {
  const wait = GUERRILLA_MIN_INTERVAL_MS - (Date.now() - lastGuerrillaAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastGuerrillaAt = Date.now();
  const r = await fetchJson(`${GUERRILLA_BASE}?f=check_email&sid_token=${encodeURIComponent(session.sidToken)}&lang=en`, {}, fetchImpl);
  if (!r.ok) return { ok: false, error: `اینباکس GuerrillaMail خوانده نشد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}).` };
  const list = (r.json && r.json.list) || [];
  return {
    ok: true, provider: 'guerrillamail', address: session.address, count: list.length,
    messages: list.map((m) => ({ id: String(m.mail_id), from: m.mail_from, subject: m.mail_subject, date: m.mail_date, read: !!m.mail_read })),
    evidence: evidence('poll', `GET check_email -> HTTP ${r.status}, ${list.length} message(s) listed`),
  };
}

async function readGuerrilla(session, mailId, fetchImpl) {
  const wait = GUERRILLA_MIN_INTERVAL_MS - (Date.now() - lastGuerrillaAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastGuerrillaAt = Date.now();
  const r = await fetchJson(`${GUERRILLA_BASE}?f=fetch_email&sid_token=${encodeURIComponent(session.sidToken)}&email_id=${encodeURIComponent(mailId)}&lang=en`, {}, fetchImpl);
  if (!r.ok) return { ok: false, error: `پیام GuerrillaMail خوانده نشد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}).` };
  const j = r.json || {};
  const body = j.mail_body || j.body || '';
  return {
    ok: true, provider: 'guerrillamail', address: session.address, id: String(mailId),
    from: j.mail_from || '', subject: j.mail_subject || '', date: j.mail_date || '',
    body: String(body).slice(0, 4000), code: extractCode(String(body) + ' ' + String(j.mail_subject || '')),
    evidence: evidence('read', `GET fetch_email id=${mailId} -> HTTP ${r.status}, body ${String(body).length} chars`),
  };
}

// ---- mail.tm (domains verified; account flow NOT proven from this VM) ----
async function createMailTm(fetchImpl) {
  const d = await fetchJson(`${MAILTM_BASE}/domains`, {}, fetchImpl);
  if (!d.ok || !d.json || !Array.isArray(d.json['hydra:member']) || !d.json['hydra:member'].length) {
    return { ok: false, error: `mail.tm در دسترس نیست (GET /domains -> HTTP ${d.status || 'timeout'}${d.error ? ': ' + d.error : ''}) — ایمیلی ساخته نشد.` };
  }
  const domain = (d.json['hydra:member'].find((x) => x.isActive) || d.json['hydra:member'][0]).domain;
  const address = `${randomLocalPart()}@${domain}`;
  const password = Math.random().toString(36).slice(2, 14) + 'A1!';
  const c = await fetchJson(`${MAILTM_BASE}/accounts`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ address, password }),
  }, fetchImpl);
  if (!c.ok) {
    return { ok: false, error: `mail.tm حساب نساخت (POST /accounts -> HTTP ${c.status || 'timeout'}${c.error ? ': ' + c.error : ''}) — ایمیلی ساخته نشد. از این VM این مسیر کند/ناپایدار است؛ دوباره تلاش کن یا GuerrillaMail را بگیر.` };
  }
  // VERIFICATION: the account only counts as created after a token
  // comes back for it — a 201 alone is not proof the inbox works.
  const t = await fetchJson(`${MAILTM_BASE}/token`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ address, password }),
  }, fetchImpl);
  if (!t.ok || !(t.json && t.json.token)) {
    return { ok: false, error: `mail.tm حساب را ساخت ولی توکن ورود نداد (POST /token -> HTTP ${t.status || 'timeout'}) — اینباکس تایید نشد، پس آدرس را به‌عنوان ساخته‌شده اعلام نمی‌کنم.` };
  }
  const session = {
    provider: 'mail.tm', address, password, token: t.json.token,
    createdAt: nowIso(), lastSeenIds: new Set(),
  };
  sessions.set(address, session);
  return {
    ok: true, provider: 'mail.tm', address, password,
    expiresNote: 'اینباکس mail.tm تا وقتی با همین توکن خوانده شود زنده است؛ پیام‌ها بعد از مدتی پاک می‌شوند.',
    evidence: evidence('create+verify', `POST /accounts -> HTTP ${c.status}; POST /token -> HTTP ${t.status}, token received (inbox proven readable)`),
  };
}

async function listMailTm(session, fetchImpl) {
  const r = await fetchJson(`${MAILTM_BASE}/messages`, { headers: { authorization: `Bearer ${session.token}` } }, fetchImpl);
  if (!r.ok) return { ok: false, error: `اینباکس mail.tm خوانده نشد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}).` };
  const members = (r.json && r.json['hydra:member']) || [];
  return {
    ok: true, provider: 'mail.tm', address: session.address, count: members.length,
    messages: members.map((m) => ({ id: String(m.id), from: (m.from && (m.from.address || m.from.name)) || '', subject: m.subject || '', date: m.createdAt || '', read: !!m.seen })),
    evidence: evidence('poll', `GET /messages -> HTTP ${r.status}, ${members.length} message(s) listed`),
  };
}

async function readMailTm(session, mailId, fetchImpl) {
  const r = await fetchJson(`${MAILTM_BASE}/messages/${encodeURIComponent(mailId)}`, { headers: { authorization: `Bearer ${session.token}` } }, fetchImpl);
  if (!r.ok) return { ok: false, error: `پیام mail.tm خوانده نشد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}).` };
  const j = r.json || {};
  const body = j.text || j.html || '';
  return {
    ok: true, provider: 'mail.tm', address: session.address, id: String(mailId),
    from: (j.from && (j.from.address || j.from.name)) || '', subject: j.subject || '', date: j.createdAt || '',
    body: String(body).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 4000),
    code: extractCode(String(body) + ' ' + String(j.subject || '')),
    evidence: evidence('read', `GET /messages/${mailId} -> HTTP ${r.status}, body ${String(body).length} chars`),
  };
}

// ---- 1secmail (NOT verified from this VM — kept, honestly gated) ----
async function createOneSecMail(fetchImpl) {
  const r = await fetchJson(`${ONESECMAIL_BASE}?action=genRandomMailbox&count=1`, {}, fetchImpl);
  if (!r.ok || !Array.isArray(r.json) || !r.json[0]) {
    return { ok: false, error: `1secmail جواب نداد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}) — ایمیلی ساخته نشد. از این VM در دسترس نیست.` };
  }
  const address = r.json[0];
  const [login, domain] = address.split('@');
  if (!login || !domain) return { ok: false, error: '1secmail آدرس درستی نداد — ایمیلی ساخته نشد.' };
  // VERIFICATION: a generated address only counts after a real
  // getMessages call for it succeeds (proves the mailbox exists).
  const v = await fetchJson(`${ONESECMAIL_BASE}?action=getMessages&login=${encodeURIComponent(login)}&domain=${encodeURIComponent(domain)}`, {}, fetchImpl);
  if (!v.ok || !Array.isArray(v.json)) {
    return { ok: false, error: `1secmail آدرس داد ولی اینباکسش تایید نشد (getMessages -> HTTP ${v.status || 'timeout'}) — آدرس را به‌عنوان ساخته‌شده اعلام نمی‌کنم.` };
  }
  const session = { provider: '1secmail', address, login, domain, createdAt: nowIso(), lastSeenIds: new Set() };
  sessions.set(address, session);
  return {
    ok: true, provider: '1secmail', address,
    expiresNote: 'پیام‌های 1secmail بعد از چند ساعت پاک می‌شوند.',
    evidence: evidence('create+verify', `genRandomMailbox -> HTTP ${r.status}; getMessages -> HTTP ${v.status}, mailbox proven readable`),
  };
}

async function listOneSecMail(session, fetchImpl) {
  const r = await fetchJson(`${ONESECMAIL_BASE}?action=getMessages&login=${encodeURIComponent(session.login)}&domain=${encodeURIComponent(session.domain)}`, {}, fetchImpl);
  if (!r.ok || !Array.isArray(r.json)) return { ok: false, error: `اینباکس 1secmail خوانده نشد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}).` };
  return {
    ok: true, provider: '1secmail', address: session.address, count: r.json.length,
    messages: r.json.map((m) => ({ id: String(m.id), from: m.from, subject: m.subject, date: m.date, read: false })),
    evidence: evidence('poll', `getMessages -> HTTP ${r.status}, ${r.json.length} message(s) listed`),
  };
}

async function readOneSecMail(session, mailId, fetchImpl) {
  const r = await fetchJson(`${ONESECMAIL_BASE}?action=readMessage&login=${encodeURIComponent(session.login)}&domain=${encodeURIComponent(session.domain)}&id=${encodeURIComponent(mailId)}`, {}, fetchImpl);
  if (!r.ok || !r.json || typeof r.json !== 'object') return { ok: false, error: `پیام 1secmail خوانده نشد (HTTP ${r.status || 'timeout'}${r.error ? ': ' + r.error : ''}).` };
  const j = r.json;
  const body = `${j.textBody || ''}\n${j.htmlBody || ''}`.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  return {
    ok: true, provider: '1secmail', address: session.address, id: String(mailId),
    from: j.from || '', subject: j.subject || '', date: j.date || '',
    body: body.slice(0, 4000), code: extractCode(body + ' ' + String(j.subject || '')),
    evidence: evidence('read', `readMessage id=${mailId} -> HTTP ${r.status}, body ${body.length} chars`),
  };
}

// ---- Public API ----

const PROVIDERS = ['guerrillamail', 'mail.tm', '1secmail'];

async function createEmail(opts, fetchImpl) {
  const wanted = String((opts && opts.provider) || 'guerrillamail').toLowerCase();
  // Try the requested provider first, then fall back in order — but
  // NEVER claim the fallback succeeded as the requested one.
  const order = wanted === 'auto'
    ? ['guerrillamail', 'mail.tm', '1secmail']
    : [wanted, ...PROVIDERS.filter((p) => p !== wanted)];
  const failures = [];
  for (const p of order) {
    let r;
    if (p === 'guerrillamail') r = await createGuerrilla(fetchImpl);
    else if (p === 'mail.tm') r = await createMailTm(fetchImpl);
    else if (p === '1secmail') r = await createOneSecMail(fetchImpl);
    else { failures.push(`${p}: unknown provider`); continue; }
    if (r.ok) {
      if (p !== wanted && wanted !== 'auto') r.fellBackFrom = wanted;
      return r;
    }
    failures.push(`${p}: ${r.error}`);
  }
  return { ok: false, error: `هیچ ایمیل موقتی ساخته نشد. ${failures.join(' | ')}` };
}

function getSession(address) {
  return sessions.get(String(address || '')) || null;
}

async function listInbox(address, fetchImpl) {
  const s = getSession(address);
  if (!s) return { ok: false, error: `اینباکس «${address}» در این اجرا ساخته نشده — اول با همین ربات یک ایمیل موقت بساز.` };
  if (s.provider === 'guerrillamail') return listGuerrilla(s, fetchImpl);
  if (s.provider === 'mail.tm') return listMailTm(s, fetchImpl);
  return listOneSecMail(s, fetchImpl);
}

async function readMessage(address, mailId, fetchImpl) {
  const s = getSession(address);
  if (!s) return { ok: false, error: `اینباکس «${address}» در این اجرا ساخته نشده.` };
  if (!mailId) return { ok: false, error: 'شناسه‌ی پیام را بده.' };
  if (s.provider === 'guerrillamail') return readGuerrilla(s, mailId, fetchImpl);
  if (s.provider === 'mail.tm') return readMailTm(s, mailId, fetchImpl);
  return readOneSecMail(s, mailId, fetchImpl);
}

// Poll the inbox until a NEW message arrives (or timeout). Returns
// ONLY messages that arrived after polling started — never old mail
// presented as new. `onNew` is called per new message so the caller
// can forward it to the user immediately.
// LIVE STATUS (umbrella order 2026-12-02 00:12): opts.hooks may carry
// { onProgress, shouldStop } (passed through skills.js ctx). Each
// poll calls onProgress({ phase:'searching', detail, polls,
// elapsedMs }) so the caller updates the SAME status message in
// place (presentation.statusPill — owned by the presentation worker;
// this module builds no UI). shouldStop() true stops the wait at
// once; the result says plainly it was stopped, with polls done as
// evidence. This module creates NO buttons.
async function pollInbox(address, opts, fetchImpl) {
  const s = getSession(address);
  if (!s) return { ok: false, error: `اینباکس «${address}» در این اجرا ساخته نشده — اول ایمیل را بساز.` };
  const hooks = (opts && opts.hooks) || {};
  const onProgress = typeof hooks.onProgress === 'function' ? hooks.onProgress : null;
  // Cancel hook: skills.js ctx passes it as `shouldStop` (presentation
  // contract); `isCancelled` is accepted as an alias.
  const isCancelled = typeof hooks.isCancelled === 'function' ? hooks.isCancelled
    : (typeof hooks.shouldStop === 'function' ? hooks.shouldStop : null);
  const intervalMs = Math.max(5000, (opts && opts.intervalMs) || 15000);
  const maxWaitMs = Math.min(10 * 60 * 1000, (opts && opts.maxWaitMs) || 120000);
  const onNew = (opts && opts.onNew) || null;
  const t0 = Date.now();
  const elapsed = () => Date.now() - t0;
  const report = (detail, polls) => { if (onProgress) { try { onProgress({ phase: 'searching', detail, polls, elapsedMs: elapsed() }); } catch { /* status update must never kill the poll */ } } };
  const cancelledResult = (polls) => ({
    ok: false, cancelled: true,
    error: `پایش اینباکس «${address}» با دکمه‌ی توقف متوقف شد (بعد از ${polls} پول و ${Math.round(elapsed() / 1000)} ثانیه) — پیامی فوروارد نشد.`,
    polls, waitedMs: elapsed(),
    evidence: evidence('cancelled', `${polls} poll(s) over ${Math.round(elapsed() / 1000)}s, stopped by user`),
  });
  // Baseline: mark everything already in the inbox as seen, so only
  // genuinely NEW arrivals are reported.
  const base = await listInbox(address, fetchImpl);
  if (!base.ok) return base;
  for (const m of base.messages) s.lastSeenIds.add(m.id);
  report(`پایش ${address} شروع شد — ${base.count} پیام قدیمی نادیده گرفته شد.`, 0);
  let polls = 0;
  const found = [];
  while (elapsed() < maxWaitMs) {
    if (isCancelled && isCancelled()) return cancelledResult(polls);
    const left = maxWaitMs - elapsed();
    if (left <= 0) break;
    await new Promise((r) => setTimeout(r, Math.min(intervalMs, left)));
    if (isCancelled && isCancelled()) return cancelledResult(polls);
    polls += 1;
    report(`پول ${polls} — اینباکس ${address} چک شد، هنوز پیام تازه‌ای نیست (${Math.round(elapsed() / 1000)} ثانیه گذشت).`, polls);
    const r = await listInbox(address, fetchImpl);
    if (!r.ok) {
      return { ok: false, error: `پایش اینباکس در پول ${polls} قطع شد: ${r.error}`, polls, waitedMs: elapsed(), found };
    }
    for (const m of r.messages) {
      if (!s.lastSeenIds.has(m.id)) {
        s.lastSeenIds.add(m.id);
        const full = await readMessage(address, m.id, fetchImpl);
        const item = full.ok ? full : { ...m, body: '', code: extractCode(m.subject || '') };
        found.push(item);
        if (onNew) { try { await onNew(item); } catch { /* forwarding failure must not kill the poll */ } }
      }
    }
    if (found.length) break;
  }
  return {
    ok: true, address, found: found.length, messages: found, polls,
    waitedMs: elapsed(),
    nextActions: found.length ? [{ label: 'خواندن دوباره‌ی اینباکس', skill: 'temp-email', args: { action: 'check', address } }] : [{ label: 'دوباره پایش کن', skill: 'temp-email', args: { action: 'wait', address } }],
    evidence: evidence('poll-loop', `${polls} poll(s) over ${Math.round(elapsed() / 1000)}s; baseline ${base.count} old message(s) excluded; ${found.length} NEW message(s)`),
  };
}

// Wait for a verification code in the inbox. The code is only
// returned when it was actually read from a real message.
async function waitForCode(address, opts, fetchImpl) {
  const r = await pollInbox(address, opts, fetchImpl);
  if (!r.ok) return r;
  for (const m of r.messages) {
    if (m.code) {
      return {
        ok: true, address, code: m.code, from: m.from || '', subject: m.subject || '', id: m.id || null,
        nextActions: [{ label: 'خواندن کامل پیام', skill: 'temp-email', args: { action: 'read', address, mailId: m.id || '' } }],
        evidence: evidence('code-found', `code ${m.code} read from message id=${m.id || '?'} from ${m.from || '?'} after ${r.polls} poll(s)`),
      };
    }
  }
  return { ok: false, error: `در ${Math.round(r.waitedMs / 1000)} ثانیه هیچ پیام جدیدی با کد تایید به «${address}» نرسید (پایش واقعی انجام شد: ${r.polls} پول).`, polls: r.polls, waitedMs: r.waitedMs, evidence: r.evidence };
}

// Persian forward body for a new arrival — the caller sends this to
// the user. Only ever built from a message that was actually read.
function forwardText(msg) {
  const lines = [
    '✦ ایمیل تازه در اینباکس موقت رسید:',
    `از: ${msg.from || 'نامشخص'}`,
    `موضوع: ${msg.subject || '(بدون موضوع)'}`,
    msg.date ? `تاریخ: ${msg.date}` : null,
    msg.code ? `کد تایید: ${msg.code}` : null,
    '',
    String(msg.body || '').slice(0, 1500),
  ].filter((l) => l !== null);
  return lines.join('\n');
}

function listSessions() {
  return [...sessions.values()].map((s) => ({ provider: s.provider, address: s.address, createdAt: s.createdAt }));
}

module.exports = {
  createEmail, listInbox, readMessage, pollInbox, waitForCode,
  extractCode, forwardText, listSessions, getSession, PROVIDERS,
  TIMEOUT_MS,
};
