// email.js — Mini-Hermes v6 email client (Gmail API).
//
// Real REST calls to gmail.googleapis.com. The access token comes ONLY
// from env (GMAIL_ACCESS_TOKEN) — an OAuth 2.0 access token the user
// obtains once from Google Cloud Console (Gmail API, scope
// gmail.readonly + gmail.send) and hands over through the secure
// credential flow. No token -> honest error naming exactly what is
// missing and where to get it. No password, no IMAP password login.
// Every function takes an injectable fetch.
'use strict';

const GMAIL_BASE = (process.env.GMAIL_API_BASE || 'https://gmail.googleapis.com/gmail/v1').replace(/\/$/, '');

function token() {
  return process.env.GMAIL_ACCESS_TOKEN || '';
}

function needToken() {
  return { ok: false, error: 'توکن Gmail تنظیم نشده (GMAIL_ACCESS_TOKEN)؛ از Google Cloud Console یک OAuth access token برای Gmail API بگیر (دسترسی‌های gmail.readonly و gmail.send) و بده.' };
}

async function gmailCall(path, fetchImpl, opts = {}) {
  const tok = token();
  if (!tok) return needToken();
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 20000);
  let res;
  try {
    res = await run(`${GMAIL_BASE}${path}`, {
      method: opts.method || 'GET',
      headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json', ...(opts.headers || {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `ارتباط با Gmail برقرار نشد: ${String(err.message || err).slice(0, 120)}` };
  }
  clearTimeout(timer);
  let j = {};
  try { j = await res.json(); } catch { j = {}; }
  if (!res.ok) {
    const msg = (j.error && j.error.message) || `HTTP ${res.status}`;
    return { ok: false, error: `Gmail رد کرد: ${String(msg).slice(0, 200)}` };
  }
  return { ok: true, result: j };
}

function headerValue(headers, name) {
  const h = (headers || []).find((x) => String(x.name || '').toLowerCase() === name.toLowerCase());
  return h ? h.value : '';
}

function decodeBodyPart(payload) {
  if (!payload) return '';
  const findText = (part) => {
    if (!part) return '';
    if (part.mimeType === 'text/plain' && part.body && part.body.data) {
      return Buffer.from(part.body.data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    }
    if (Array.isArray(part.parts)) {
      for (const p of part.parts) {
        const t = findText(p);
        if (t) return t;
      }
    }
    return '';
  };
  return findText(payload).slice(0, 4000);
}

async function listMessages(fetchImpl, opts = {}) {
  const q = opts.q ? `?q=${encodeURIComponent(opts.q)}&maxResults=${Math.max(1, Math.min(20, Number(opts.maxResults) || 10))}` : `?maxResults=${Math.max(1, Math.min(20, Number(opts.maxResults) || 10))}`;
  const r = await gmailCall(`/users/me/messages${q}`, fetchImpl);
  if (!r.ok) return r;
  const msgs = (r.result.messages || []).map((m) => ({ id: m.id, threadId: m.threadId }));
  return { ok: true, source: 'Gmail API', query: opts.q || '', count: msgs.length, messages: msgs, totalEstimate: r.result.resultSizeEstimate ?? null };
}

async function getMessage(id, fetchImpl) {
  const mid = String(id || '').trim();
  if (!mid) return { ok: false, error: 'شناسه‌ی ایمیل را بده.' };
  const r = await gmailCall(`/users/me/messages/${encodeURIComponent(mid)}?format=full`, fetchImpl);
  if (!r.ok) return r;
  const m = r.result || {};
  const headers = (m.payload && m.payload.headers) || [];
  return {
    ok: true, source: 'Gmail API', id: m.id, threadId: m.threadId,
    from: headerValue(headers, 'From'), to: headerValue(headers, 'To'),
    subject: headerValue(headers, 'Subject'), date: headerValue(headers, 'Date'),
    snippet: (m.snippet || '').slice(0, 300), body: decodeBodyPart(m.payload),
    labels: m.labelIds || [],
  };
}

async function sendMessage(to, subject, body, fetchImpl) {
  const dest = String(to || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(dest)) return { ok: false, error: 'آدرس ایمیل گیرنده درست نیست.' };
  const subj = String(subject || '').trim();
  const text = String(body || '').trim();
  if (!subj || !text) return { ok: false, error: 'موضوع و متن ایمیل را بده.' };
  const raw = Buffer.from(`To: ${dest}\r\nSubject: ${subj}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${text}`).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const r = await gmailCall('/users/me/messages/send', fetchImpl, { method: 'POST', body: { raw } });
  if (!r.ok) return r;
  return { ok: true, source: 'Gmail API', id: r.result.id, threadId: r.result.threadId, to: dest, subject: subj };
}

module.exports = { listMessages, getMessage, sendMessage, hasToken: () => !!token() };
