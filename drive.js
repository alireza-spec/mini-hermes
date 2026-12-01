// drive.js — Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01, code only).
//
// Knowledge organization tooling: Google Drive + Google Docs read
// access (the Muse-side knowledge-organization capability). This is
// NEEDS-ACCOUNT, not a credential: the tooling is wired, the account
// is not. No token is stored here, no key is invented, no OAuth flow
// is faked.
//
//   - listDriveFiles / searchDriveFiles: Drive files.list (read-only)
//   - readDoc: Docs documents.get (read-only) + Drive export for
//     plain text
// All three need GOOGLE_DRIVE_TOKEN (an OAuth 2.0 access token with
// scope drive.readonly, obtained once from Google Cloud Console and
// handed over through the secure credential flow — the same pattern
// as email.js GMAIL_ACCESS_TOKEN). Without it every call refuses
// with the exact step that is missing, and never with a guessed
// file list.
// No new dependencies, no installs (0 MB): node built-ins + fetch.
// Every function takes an injectable fetch (same pattern as
// email.js), so tests never touch the network.
'use strict';

const DRIVE_BASE = (process.env.GOOGLE_DRIVE_API_BASE || 'https://www.googleapis.com/drive/v3').replace(/\/$/, '');
const DOCS_BASE = (process.env.GOOGLE_DOCS_API_BASE || 'https://docs.googleapis.com/v1').replace(/\/$/, '');

function token() {
  return process.env.GOOGLE_DRIVE_TOKEN || '';
}

function needToken() {
  return {
    ok: false,
    needsAccount: true,
    error: 'توکن Google Drive تنظیم نشده (GOOGLE_DRIVE_TOKEN)؛ از Google Cloud Console یک OAuth access token بگیر (دسترسی drive.readonly) و از مسیر امن بده — بدون حساب وصل‌شده، فایل‌های Drive/Docs خوانده نمی‌شوند.',
  };
}

async function driveCall(path, fetchImpl, opts = {}) {
  const tok = token();
  if (!tok) return needToken();
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 20000);
  let res;
  try {
    res = await run(`${DRIVE_BASE}${path}`, {
      method: opts.method || 'GET',
      headers: { authorization: `Bearer ${tok}`, ...(opts.headers || {}) },
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `ارتباط با Google Drive برقرار نشد: ${String(err.message || err).slice(0, 120)}` };
  }
  clearTimeout(timer);
  let j = {};
  try { j = await res.json(); } catch { j = {}; }
  if (!res.ok) {
    const msg = (j.error && j.error.message) || `HTTP ${res.status}`;
    return { ok: false, error: `Google Drive رد کرد: ${String(msg).slice(0, 200)}` };
  }
  return { ok: true, result: j };
}

function fileRow(f) {
  return {
    id: f.id, name: f.name, mimeType: f.mimeType,
    modifiedTime: f.modifiedTime || null, size: f.size || null,
    webViewLink: f.webViewLink || null,
  };
}

async function listDriveFiles(fetchImpl, opts = {}) {
  const pageSize = Math.max(1, Math.min(20, Number(opts.maxResults) || 10));
  const q = opts.folderId
    ? `?q=${encodeURIComponent(`'${opts.folderId}' in parents and trashed=false`)}&pageSize=${pageSize}&fields=files(id,name,mimeType,modifiedTime,size,webViewLink)`
    : `?pageSize=${pageSize}&orderBy=modifiedTime desc&fields=files(id,name,mimeType,modifiedTime,size,webViewLink)`;
  const r = await driveCall(`/files${q}`, fetchImpl);
  if (!r.ok) return r;
  return { ok: true, source: 'Google Drive API', files: (r.result.files || []).map(fileRow) };
}

async function searchDriveFiles(query, fetchImpl, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام فایل یا عبارت جست‌وجو را بگو.' };
  const pageSize = Math.max(1, Math.min(20, Number(opts.maxResults) || 10));
  const driveQ = `name contains '${q.replace(/'/g, "\\'")}' and trashed=false`;
  const r = await driveCall(`/files?q=${encodeURIComponent(driveQ)}&pageSize=${pageSize}&fields=files(id,name,mimeType,modifiedTime,size,webViewLink)`, fetchImpl);
  if (!r.ok) return r;
  return { ok: true, source: 'Google Drive API', query: q, files: (r.result.files || []).map(fileRow) };
}

// Read a Google Doc as plain text: Docs API documents.get, walk the
// body content and join paragraph text runs. Falls back to the Drive
// export endpoint (text/plain) when the Docs call fails.
async function readDoc(docId, fetchImpl) {
  const id = String(docId || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی سند Google Docs را بده.' };
  const tok = token();
  if (!tok) return needToken();
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let res;
  try {
    res = await run(`${DOCS_BASE}/documents/${encodeURIComponent(id)}`, {
      headers: { authorization: `Bearer ${tok}` }, signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `ارتباط با Google Docs برقرار نشد: ${String(err.message || err).slice(0, 120)}` };
  }
  clearTimeout(timer);
  if (res.ok) {
    let j = {};
    try { j = await res.json(); } catch { j = {}; }
    const texts = [];
    for (const el of ((j.body && j.body.content) || [])) {
      for (const pe of ((el.paragraph && el.paragraph.elements) || [])) {
        if (pe.textRun && pe.textRun.content) texts.push(pe.textRun.content);
      }
    }
    return { ok: true, source: 'Google Docs API', id, title: j.title || '', text: texts.join('').slice(0, 8000) };
  }
  // Fallback: Drive export as plain text.
  const r = await driveCall(`/files/${encodeURIComponent(id)}/export?mimeType=text%2Fplain`, fetchImpl);
  if (!r.ok) return r;
  return { ok: true, source: 'Google Drive export', id, text: String(r.result || '').slice(0, 8000) };
}

module.exports = { listDriveFiles, searchDriveFiles, readDoc, hasToken: () => !!token() };
