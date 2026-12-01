// cloudflare.js — Mini-Hermes v6.5 CLOUDFLARE-MASTERY client.
//
// Full Cloudflare API client: Workers (create/read/update/delete/deploy),
// D1, KV, Workers AI, Pages (via Wrangler ONLY), R2, variables/secrets,
// routes/custom domains, alerting webhooks, and error diagnosis.
//
// Credentials come ONLY from:
//   1. env — CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID (Codespaces
//      secrets; the Codespaces route), or
//   2. the shared DM credential store (dm-credentials.js, secrets.local.json
//      chmod 600, labels 'cloudflare-token' / 'cloudflare-account-id') —
//      the token the owner pasted in the bot's own DM.
// NEVER from chat text, NEVER from a log, NEVER echoed in a result.
// A token/account value is never printed, logged, or returned.
//
// APPROVAL GATE (user order 2026-12-02 00:20): nothing consequential
// runs here without his explicit approval. The gate lives in the ONE
// shared store (temp-approval.js, 5-minute expiry, single-use) and is
// enforced at the skills.js dispatch layer: gated actions return a
// proposal (needsApproval) and run only through executeApproved() —
// either the approved:true + approvalId re-dispatch (server.js card)
// or the confirmed:true re-run (server.js skill-confirm card), which
// locates the record by kind + target via findRecord(). Read-only
// calls need no approval.
// A deploy that was never run is never reported as deployed: the proof
// is the API response + a live fetch of the deployed URL.
//
// HARD LESSONS, encoded here — do not relearn them:
//  - Worker readback is MULTIPART (cf.py lesson): extractWorkerScript()
//    pulls the script out of the multipart body BEFORE any md5/lines
//    comparison. An md5 over the raw multipart body is WRONG.
//  - Pages Direct Uploads via hand-built REST multipart FAILS (empty
//    deployment, 404): Pages deploys go through Wrangler ONLY
//    (deployPages). There is no REST deploy path in this module.
//  - A freshly-uploaded Worker has workers.dev DISABLED until
//    POST /workers/scripts/{name}/subdomain {"enabled": true} —
//    deployWorker() does that step and reports it, then verifies the
//    live URL. A 1042 on the workers.dev URL means this step was missed.
//  - Wrangler token reaches wrangler via the CHILD PROCESS ENV ONLY
//    (CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID) — never in a command
//    string, never in a log. Its output is scrubbed of the token value.
//  - Never deploy from a stale base: deployWorker() re-fetches the LIVE
//    code first and refuses to redeploy byte-identical code; replacing
//    a Worker whose live code was never read is refused.
//  - Check 7 lesson: the live part files are the ground truth, never a
//    local mirror — same here: live readback before any replace.
//
// DISK GUARD: this module installs NOTHING (node built-ins only: fetch,
// FormData, child_process, fs, crypto). Wrangler is an npm install the
// bot makes only when a Pages deploy is ordered: wrangler 4.170.0 is
// 9.2 MB unpacked as a package (npm view, 2026-12-02) and the full
// install tree is budgeted at ~100 MB in DISK_BUDGET.md (wrangler+gh
// line) — keep >= 8 GB free; wranglerStatus() refuses when the disk
// guard trips, and deployPages() refuses when wrangler is absent
// instead of pretending.
//
// Every function takes an injectable fetch (fetchImpl) as its last
// argument so tests can stub the network. No function ever throws for
// an API problem — it returns { ok:false, error, ... } in Persian.
'use strict';

const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const CF_BASE = (process.env.CLOUDFLARE_API_BASE || 'https://api.cloudflare.com/client/v4').replace(/\/$/, '');
const DEFAULT_TIMEOUT_MS = 20000;
const DEPLOY_TIMEOUT_MS = 60000;

// Wrangler install size (measured 2026-12-02): package 9,239,777 bytes
// unpacked (npm view wrangler dist.unpackedSize, v4.170.0); full tree
// with dependencies ~100 MB (DISK_BUDGET.md). Codespace disk guard:
// refuse a wrangler install/deploy when less than this is free.
const WRANGLER_TREE_MB = 100;
const DISK_FREE_MIN_MB = 8192;

const VALID_NAME = /^[A-Za-z0-9_-]{1,128}$/;

// ---------------------------------------------------------------------------
// Auth: env first (Codespaces secrets), then the shared DM store.
// ---------------------------------------------------------------------------
function resolveAuth(overrides) {
  const o = overrides || {};
  let token = String(o.token || process.env.CLOUDFLARE_API_TOKEN || '');
  let accountId = String(o.accountId || process.env.CLOUDFLARE_ACCOUNT_ID || '');
  let source = token ? 'env:CLOUDFLARE_API_TOKEN' : '';
  if (!token || !accountId) {
    try {
      const dm = require('./dm-credentials');
      if (!token) {
        const t = dm.getSecret('cloudflare-token');
        if (t.ok && t.value) { token = t.value; source = 'dm:cloudflare-token'; }
      }
      if (!accountId) {
        const a = dm.getSecret('cloudflare-account-id');
        if (a.ok && a.value) { accountId = a.value; }
      }
    } catch { /* DM store unavailable — env-only */ }
  }
  return { token, accountId, source };
}

function missingAuth(auth) {
  if (!auth.token && !auth.accountId) {
    return 'توکن Cloudflare تنظیم نشده — یا CLOUDFLARE_API_TOKEN را در Codespaces secrets بگذار، یا توکن را در چت خصوصی ربات با /addkey cloudflare-token بده. بدون توکن هیچ کاری با Cloudflare نمی‌کنم.';
  }
  if (!auth.token) return 'توکن Cloudflare نیست (CLOUDFLARE_API_TOKEN یا «cloudflare-token» در چت خصوصی).';
  if (!auth.accountId) return 'شناسه‌ی حساب Cloudflare نیست (CLOUDFLARE_ACCOUNT_ID یا «cloudflare-account-id» در چت خصوصی)؛ توکن به‌تنهایی کافی نیست.';
  return null;
}

// ---------------------------------------------------------------------------
// Low-level call + error diagnosis
// ---------------------------------------------------------------------------
function scrub(text, auth) {
  let s = String(text || '');
  if (auth && auth.token) s = s.split(auth.token).join('[TOKEN]');
  if (auth && auth.accountId) s = s.split(auth.accountId).join('[ACCOUNT]');
  return s;
}

function diagnoseCfError(status, errors) {
  const first = Array.isArray(errors) && errors[0] ? errors[0] : null;
  const code = first && first.code ? Number(first.code) : null;
  const msg = first && first.message ? String(first.message) : '';
  const base = code ? `Cloudflare خطا ${code}: ${msg}` : `Cloudflare رد کرد (HTTP ${status})${msg ? `: ${msg}` : ''}`;
  // Only codes verified against the docs / live runs are mapped; anything
  // else is reported verbatim — never a guessed explanation.
  const known = {
    10000: 'توکن معتبر نیست یا منقضی شده — توکن تازه از داشبورد Cloudflare بگیر و با /addkey بده.',
    10001: 'توکن رد شد — دسترسی توکن را بررسی کن (باید Workers Scripts:Edit و بقیه‌ی دسترسی‌ها را داشته باشد).',
    10079: 'برچسب مهاجرت (migration tag) تکراری است — ورکر قبلاً با همین تگ دیپلوی شده؛ بدون بخش migrations دوباره دیپلوی کن.',
    10405: 'این متد با این روش احراز هویت مجاز نیست (مثلاً PUT به‌جای POST روی subdomain) — مسیر درست را از مهارت بگیر.',
    7400: 'شناسه‌ی دیتابیس D1 درست نیست — uuid دیتابیس را از فهرست D1 بگیر.',
    7404: 'دیتابیس D1 پیدا نشد — نام/uuid را از فهرست D1 بگیر.',
    10026: 'نام ورکر یا مسیر درست نیست.',
    10027: 'نام ورکر تکراری یا نامعتبر است.',
    7000: 'برای این هاست روتی نیست — روت ورکر را بررسی کن.',
    7001: 'اسکریپتی با این نام پیدا نشد.',
  };
  if (code && known[code]) return { error: `${base} — ${known[code]}`, code, status };
  if (status === 401 || status === 403) return { error: `${base} — دسترسی رد شد: توکن یا دسترسی‌اش کافی نیست (Workers Scripts:Edit، KV، D1، AI، Pages، R2 را در توکن فعال کن).`, code, status };
  if (status === 404) return { error: `${base} — چیزی با این نام پیدا نشد؛ اول فهرست را بگیر.`, code, status };
  if (status === 429) return { error: `${base} — محدودیت نرخ Cloudflare؛ کمی صبر کن و دوباره بزن.`, code, status };
  if (status >= 500) return { error: `${base} — خطای سمت Cloudflare؛ دوباره بزن.`, code, status };
  return { error: base, code, status };
}

async function cfCall(path, fetchImpl, opts = {}) {
  const auth = resolveAuth(opts.auth);
  const missing = opts.allowNoAccount ? (!auth.token ? missingAuth({ token: '', accountId: 'x' }) : null) : missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || DEFAULT_TIMEOUT_MS);
  let res;
  try {
    res = await run(`${CF_BASE}${path}`, {
      method: opts.method || 'GET',
      headers: { 'user-agent': UA, authorization: `Bearer ${auth.token}`, 'content-type': 'application/json', ...(opts.headers || {}) },
      body: opts.body !== undefined ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : undefined,
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `ارتباط با Cloudflare برقرار نشد: ${scrub(String(err.message || err).slice(0, 120), auth)}` };
  }
  clearTimeout(timer);
  let j = {};
  try { j = await res.json(); } catch { j = {}; }
  if (!res.ok || j.success === false) {
    const d = diagnoseCfError(res.status, j.errors);
    return { ok: false, error: d.error, code: d.code, status: d.status };
  }
  return { ok: true, result: j.result, resultInfo: j.result_info || null };
}

// Raw-text call (Worker script readback is multipart text, not JSON).
async function cfCallRaw(path, fetchImpl, opts = {}) {
  const auth = resolveAuth(opts.auth);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || DEFAULT_TIMEOUT_MS);
  let res;
  try {
    res = await run(`${CF_BASE}${path}`, {
      method: opts.method || 'GET',
      headers: { 'user-agent': UA, authorization: `Bearer ${auth.token}`, ...(opts.headers || {}) },
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `ارتباط با Cloudflare برقرار نشد: ${scrub(String(err.message || err).slice(0, 120), auth)}` };
  }
  clearTimeout(timer);
  let text = '';
  try { text = await res.text(); } catch { text = ''; }
  if (!res.ok) {
    let j = {};
    try { j = JSON.parse(text); } catch { /* plain error body */ }
    const d = diagnoseCfError(res.status, j.errors);
    return { ok: false, error: d.error, code: d.code, status: d.status };
  }
  return { ok: true, text, contentType: (res.headers && res.headers.get && res.headers.get('content-type')) || '' };
}

function enc(s) { return encodeURIComponent(String(s)); }
function validWorkerName(name) {
  const n = String(name || '').trim();
  if (!VALID_NAME.test(n)) return { ok: false, error: 'نام ورکر درست نیست (فقط حروف، عدد، _ و - ، حداکثر ۱۲۸ حرف).' };
  return { ok: true, name: n };
}
function md5(text) { return crypto.createHash('md5').update(String(text || ''), 'utf8').digest('hex'); }

// ---------------------------------------------------------------------------
// Worker readback: MULTIPART extraction (AGENTS.md lesson — never md5 the
// raw multipart body). Returns the plain script, or the body unchanged
// when it was never multipart.
// ---------------------------------------------------------------------------
function extractWorkerScript(body) {
  const text = String(body || '');
  if (!text.includes('Content-Disposition:') && !text.includes('content-disposition:')) return { ok: true, script: text, multipart: false };
  const lines = text.split(/\r?\n/);
  const first = lines[0] || '';
  let boundary = null;
  if (first.startsWith('--') && first.length > 2) boundary = first.slice(2).trim();
  if (!boundary) {
    const m = text.match(/boundary=([^\s;]+)/i);
    if (m) boundary = m[1].replace(/["']/g, '');
  }
  const parts = boundary ? text.split(`--${boundary}`) : [text];
  for (const part of parts) {
    const head = part.slice(0, 2000).toLowerCase();
    if (!head.includes('content-disposition:')) continue;
    const isScript = head.includes('name="worker.js"') || head.includes("name='worker.js'")
      || head.includes('filename=') || head.includes('application/javascript');
    if (!isScript) continue;
    const sep = part.search(/\r?\n\r?\n/);
    if (sep < 0) continue;
    let content = part.slice(sep).replace(/^\r?\n\r?\n/, '');
    content = content.replace(/\r?\n\s*$/, '');
    return { ok: true, script: content, multipart: true };
  }
  // Multipart, but no script part found — report it instead of guessing.
  return { ok: false, error: 'پاسخ multipart بود ولی بخش اسکریپت (worker.js) در آن پیدا نشد.', multipart: true };
}

// ---------------------------------------------------------------------------
// Syntax check via node --check (before ANY deploy). Returns the exact
// node error with line number when it fails — never a paraphrase.
// ---------------------------------------------------------------------------
function checkWorkerSyntax(code) {
  return new Promise((resolve) => {
    const src = String(code || '');
    if (!src.trim()) return resolve({ ok: false, error: 'کد ورکر خالی است.' });
    const tmp = path.join(os.tmpdir(), `mini-hermes-cf-check-${process.pid}-${Date.now()}.mjs`);
    try { fs.writeFileSync(tmp, src, 'utf8'); } catch (err) { return resolve({ ok: false, error: `نوشتن فایل موقت سینتکس‌چک نشد: ${err.message}` }); }
    execFile('node', ['--check', tmp], { timeout: 15000 }, (err, _stdout, stderr) => {
      try { fs.unlinkSync(tmp); } catch { /* already gone */ }
      if (!err) return resolve({ ok: true, checked: true });
      const raw = String(stderr || err.message || '').trim();
      const lineMatch = raw.match(/:(\d+)\n/);
      return resolve({ ok: false, error: `خطای سینتکس ورکر:\n${raw.slice(0, 800)}`, line: lineMatch ? Number(lineMatch[1]) : null });
    });
  });
}

function isWriteSql(sql) {
  const s = String(sql || '').trim().replace(/^--[^\n]*\n/, '').toUpperCase();
  return /^(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|REPLACE|TRUNCATE|VACUUM|PRAGMA\s+.*WRITE|BEGIN|COMMIT)\b/.test(s);
}

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------
async function verifyToken(fetchImpl, authOverrides) {
  const r = await cfCall('/user/tokens/verify', fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const v = r.result || {};
  return { ok: true, source: 'Cloudflare API', valid: v.status === 'active', id: v.id || null, status: v.status || null, expiresOn: v.expires_on || null };
}

async function accountInfo(fetchImpl, authOverrides) {
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const a = r.result || {};
  return { ok: true, source: 'Cloudflare API', account: { id: a.id, name: a.name, type: a.type, createdOn: a.created_on } };
}

async function accountStatus(fetchImpl, authOverrides) {
  const auth = resolveAuth(authOverrides);
  const tokenPresent = !!auth.token;
  const accountPresent = !!auth.accountId;
  const out = {
    ok: true, tokenPresent, tokenSource: tokenPresent ? auth.source : null,
    accountPresent, wrangler: await wranglerStatus(),
  };
  if (!tokenPresent || !accountPresent) {
    out.missing = [];
    if (!tokenPresent) out.missing.push('CLOUDFLARE_API_TOKEN (یا «cloudflare-token» در چت خصوصی ربات)');
    if (!accountPresent) out.missing.push('CLOUDFLARE_ACCOUNT_ID (یا «cloudflare-account-id» در چت خصوصی ربات)');
    out.error = `برای کار با Cloudflare این‌ها لازم است: ${out.missing.join('؛ ')}.`;
    return out;
  }
  const v = await verifyToken(fetchImpl, authOverrides);
  out.tokenValid = v.ok ? v.valid : false;
  if (!v.ok) out.tokenError = v.error;
  return out;
}

// ---------------------------------------------------------------------------
// Workers
// ---------------------------------------------------------------------------
async function listWorkers(fetchImpl, authOverrides) {
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/workers/scripts`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const scripts = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', count: scripts.length, workers: scripts.map((w) => ({ id: w.id, name: w.id, createdOn: w.created_on, modifiedOn: w.modified_on, usageModel: w.usage_model || null })) };
}

async function getWorker(name, fetchImpl, authOverrides) {
  const v = validWorkerName(name);
  if (!v.ok) return v;
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/workers/scripts/${enc(v.name)}/settings`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  // The /settings payload carries no id (usage_model etc. only); a
  // Cloudflare script's id IS its name, so the record carries it.
  return { ok: true, source: 'Cloudflare API', worker: { id: v.name, name: v.name, ...(r.result || {}) } };
}

async function readWorkerCode(name, fetchImpl, authOverrides) {
  const v = validWorkerName(name);
  if (!v.ok) return v;
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCallRaw(`/accounts/${enc(auth.accountId)}/workers/scripts/${enc(v.name)}`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const ex = extractWorkerScript(r.text);
  if (!ex.ok) return ex;
  return { ok: true, source: 'Cloudflare API (readback, multipart-extracted)', name: v.name, script: ex.script, bytes: Buffer.byteLength(ex.script, 'utf8'), lines: ex.script.split('\n').length, md5: md5(ex.script), wasMultipart: ex.multipart };
}

async function getSubdomain(fetchImpl, authOverrides) {
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/workers/subdomain`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', subdomain: r.result && r.result.subdomain ? r.result.subdomain : null };
}

async function registerSubdomain(subdomain, fetchImpl, authOverrides) {
  const s = String(subdomain || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(s)) return { ok: false, error: 'نام ساب‌دامین workers.dev درست نیست (حروف کوچک، عدد و -).' };
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/workers/subdomain`, fetchImpl, { method: 'PUT', body: { subdomain: s }, auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', subdomain: s };
}

async function enableSubdomain(name, fetchImpl, authOverrides) {
  const v = validWorkerName(name);
  if (!v.ok) return v;
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  // POST, not PUT — PUT answers 10405 "Method not allowed for this
  // authentication scheme" (JB-Router lesson, verified 2026-09-24).
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/workers/scripts/${enc(v.name)}/subdomain`, fetchImpl, { method: 'POST', body: { enabled: true }, auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', name: v.name, subdomainEnabled: true };
}

async function verifyDeploy(name, fetchImpl, authOverrides) {
  const v = validWorkerName(name);
  if (!v.ok) return v;
  const sub = await getSubdomain(fetchImpl, authOverrides);
  if (!sub.ok) return { ok: false, error: `آدرس workers.dev را نتوانستم بگیرم: ${sub.error}` };
  if (!sub.subdomain) return { ok: false, error: 'این حساب هنوز ساب‌دامین workers.dev ندارد — اول با registerSubdomain یکی ثبت کن.' };
  const url = `https://${v.name}.${sub.subdomain}.workers.dev/`;
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let res;
  try {
    res = await run(url, { headers: { 'user-agent': UA }, signal: ctrl.signal });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `دیپلوی روی API نشست ولی آدرس زنده جواب نداد: ${String(err.message || err).slice(0, 120)} — اگر 1042 می‌بینی یعنی workers.dev هنوز فعال نشده (enableSubdomain).`, url };
  }
  clearTimeout(timer);
  let snippet = '';
  try { snippet = (await res.text()).slice(0, 200); } catch { snippet = ''; }
  return { ok: res.ok, url, httpStatus: res.status, bodySnippet: snippet, verified: res.ok };
}

// ---------------------------------------------------------------------------
// Deploy a Worker. GATED by the dispatcher (needsConfirm unless
// confirmed:true) — this function itself only RUNS the deploy.
// Proof returned: API result + live-URL fetch. Never "deployed" on
// a syntax check or a PUT alone.
// ---------------------------------------------------------------------------
function buildMetadata(name, opts) {
  const o = opts || {};
  const bindings = [];
  for (const [k, v] of Object.entries(o.vars || {})) bindings.push({ type: 'plain_text', name: k, text: String(v) });
  for (const b of (o.kv || [])) bindings.push({ type: 'kv_namespace', name: b.name, namespace_id: b.namespaceId });
  for (const b of (o.d1 || [])) bindings.push({ type: 'd1', name: b.name, id: b.id });
  for (const b of (o.r2 || [])) bindings.push({ type: 'r2_bucket', name: b.name, bucket_name: b.bucketName });
  if (o.ai) bindings.push({ type: 'ai', name: o.ai === true ? 'AI' : String(o.ai) });
  // Secrets inline in metadata are allowed by the API (type secret_text)
  // but the separate secrets endpoint is preferred — values here never
  // appear in any result or log either way.
  for (const [k, v] of Object.entries(o.secrets || {})) bindings.push({ type: 'secret_text', name: k, text: String(v) });
  const meta = {
    main_module: 'worker.js',
    bindings,
    compatibility_date: o.compatibilityDate || new Date().toISOString().slice(0, 10),
    usage_model: o.usageModel || 'standard',
  };
  if (o.crons && o.crons.length) meta.triggers = { crons: o.crons };
  return meta;
}

async function deployWorker(name, code, fetchImpl, opts = {}) {
  const v = validWorkerName(name);
  if (!v.ok) return v;
  const src = String(code || '');
  if (!src.trim()) return { ok: false, error: 'کد ورکر خالی است — چیزی برای دیپلوی نیست.' };
  const auth = resolveAuth(opts.auth);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  // 1. Syntax FIRST — a broken script never reaches the API.
  const syn = await checkWorkerSyntax(src);
  if (!syn.ok) return syn;
  // 2. Live base FIRST — never replace a Worker whose live code was
  //    never read (stale-base disaster rule). Byte-identical code is
  //    NOT redeployed; the result says so plainly.
  let live = null;
  if (!opts.skipLiveCheck) {
    live = await readWorkerCode(v.name, fetchImpl, opts.auth);
    if (live.ok && live.md5 === md5(src)) {
      return { ok: true, unchanged: true, name: v.name, md5: live.md5, note: 'کد دقیقاً همان چیزی است که الان زنده است — دیپلوی دوباره انجام نشد.' };
    }
    if (!live.ok && live.status !== 404 && live.code !== 7001) {
      return { ok: false, error: `کد زنده‌ی ورکر خوانده نشد، پس جایگزین نمی‌کنم: ${live.error}` };
    }
  }
  // 3. PUT multipart: metadata part + worker.js module part.
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(buildMetadata(v.name, opts))], { type: 'application/json' }));
  form.append('worker.js', new Blob([src], { type: 'application/javascript+module' }), 'worker.js');
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), DEPLOY_TIMEOUT_MS);
  let res;
  try {
    res = await run(`${CF_BASE}/accounts/${enc(auth.accountId)}/workers/scripts/${enc(v.name)}`, {
      method: 'PUT',
      headers: { 'user-agent': UA, authorization: `Bearer ${auth.token}` },
      body: form,
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `آپلود ورکر نشد: ${scrub(String(err.message || err).slice(0, 120), auth)}` };
  }
  clearTimeout(timer);
  let j = {};
  try { j = await res.json(); } catch { j = {}; }
  if (!res.ok || j.success === false) {
    const d = diagnoseCfError(res.status, j.errors);
    return { ok: false, error: `دیپلوی ورکر رد شد: ${d.error}`, code: d.code, status: d.status };
  }
  const deployed = { ok: true, deployed: true, name: v.name, apiResult: { id: j.result && j.result.id, etag: j.result && j.result.etag, modifiedOn: j.result && j.result.modified_on }, md5: md5(src), bytes: Buffer.byteLength(src, 'utf8'), liveExistedBefore: !!(live && live.ok), source: 'Cloudflare API' };
  // 4. workers.dev enable (fresh Workers have it DISABLED — 1042).
  if (!opts.skipSubdomain) {
    const en = await enableSubdomain(v.name, fetchImpl, opts.auth);
    deployed.subdomainEnabled = en.ok === true;
    if (!en.ok) deployed.subdomainError = en.error;
  }
  // 5. Live-URL proof — the deploy is only "live" when this fetch works.
  if (!opts.skipVerify) {
    const ver = await verifyDeploy(v.name, fetchImpl, opts.auth);
    deployed.url = ver.url || null;
    deployed.urlVerified = ver.ok === true;
    deployed.urlStatus = ver.httpStatus || null;
    deployed.urlSnippet = ver.bodySnippet || '';
    if (!ver.ok) deployed.verifyError = ver.error;
  }
  return deployed;
}

async function deleteWorker(name, fetchImpl, authOverrides) {
  const v = validWorkerName(name);
  if (!v.ok) return v;
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/workers/scripts/${enc(v.name)}`, fetchImpl, { method: 'DELETE', auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', deleted: v.name };
}

async function listWorkerVersions(name, fetchImpl, authOverrides) {
  const v = validWorkerName(name);
  if (!v.ok) return v;
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/workers/scripts/${enc(v.name)}/versions`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const items = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', count: items.length, versions: items.map((x) => ({ id: x.id, number: x.number, createdOn: x.created_on, message: x.message || null })) };
}

// ---------------------------------------------------------------------------
// D1
// ---------------------------------------------------------------------------
async function listD1(fetchImpl, authOverrides) {
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/d1/database`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const dbs = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', count: dbs.length, databases: dbs.map((d) => ({ uuid: d.uuid, name: d.name, version: d.version, numTables: d.num_tables, fileSize: d.file_size, createdAt: d.created_at })) };
}

async function createD1(dbName, fetchImpl, authOverrides) {
  const n = String(dbName || '').trim();
  if (!n || n.length > 64) return { ok: false, error: 'نام دیتابیس D1 را بده (حداکثر ۶۴ حرف).' };
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/d1/database`, fetchImpl, { method: 'POST', body: { name: n }, auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', database: { uuid: r.result.uuid, name: r.result.name, version: r.result.version } };
}

async function getD1(dbId, fetchImpl, authOverrides) {
  const id = String(dbId || '').trim();
  if (!id) return { ok: false, error: 'uuid دیتابیس D1 را بده.' };
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/d1/database/${enc(id)}`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', database: r.result };
}

async function deleteD1(dbId, fetchImpl, authOverrides) {
  const id = String(dbId || '').trim();
  if (!id) return { ok: false, error: 'uuid دیتابیس D1 را بده.' };
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/d1/database/${enc(id)}`, fetchImpl, { method: 'DELETE', auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', deleted: id };
}

async function queryD1(dbId, sql, fetchImpl, opts = {}) {
  const id = String(dbId || '').trim();
  const q = String(sql || '').trim();
  if (!id) return { ok: false, error: 'uuid دیتابیس D1 را بده.' };
  if (!q) return { ok: false, error: 'دستور SQL را بده.' };
  if (Buffer.byteLength(q, 'utf8') > 100000) return { ok: false, error: 'دستور SQL بزرگ‌تر از حد D1 است (حداکثر ۱۰۰٬۰۰۰ بایت برای هر دستور).' };
  const params = Array.isArray(opts.params) ? opts.params : [];
  if (params.length > 100) return { ok: false, error: 'حداکثر ۱۰۰ پارامتر برای هر کوئری D1.' };
  const auth = resolveAuth(opts.auth);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/d1/database/${enc(id)}/query`, fetchImpl, { method: 'POST', body: { sql: q, params }, auth: opts.auth, timeoutMs: 30000 });
  if (!r.ok) return r;
  const first = Array.isArray(r.result) ? r.result[0] : null;
  return {
    ok: true, source: 'Cloudflare API (D1 REST)', isWrite: isWriteSql(q),
    results: first && Array.isArray(first.results) ? first.results : [],
    meta: first ? { rowsRead: first.meta && first.meta.rows_read, rowsWritten: first.meta && first.meta.rows_written, durationMs: first.meta && first.meta.duration } : null,
  };
}

// ---------------------------------------------------------------------------
// KV
// ---------------------------------------------------------------------------
async function listKvNamespaces(fetchImpl, authOverrides) {
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/storage/kv/namespaces`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const ns = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', count: ns.length, namespaces: ns.map((x) => ({ id: x.id, title: x.title })) };
}

async function createKvNamespace(title, fetchImpl, authOverrides) {
  const t = String(title || '').trim();
  if (!t) return { ok: false, error: 'نام فضای KV را بده.' };
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/storage/kv/namespaces`, fetchImpl, { method: 'POST', body: { title: t }, auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', namespace: { id: r.result.id, title: r.result.title } };
}

async function deleteKvNamespace(nsId, fetchImpl, authOverrides) {
  const id = String(nsId || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی فضای KV را بده.' };
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/storage/kv/namespaces/${enc(id)}`, fetchImpl, { method: 'DELETE', auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', deleted: id };
}

async function listKvKeys(nsId, fetchImpl, opts = {}) {
  const id = String(nsId || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی فضای KV را بده.' };
  const auth = resolveAuth(opts.auth);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const prefix = opts.prefix ? `&prefix=${enc(opts.prefix)}` : '';
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/storage/kv/namespaces/${enc(id)}/keys?per_page=100${prefix}`, fetchImpl, { auth: opts.auth });
  if (!r.ok) return r;
  const keys = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', count: keys.length, keys: keys.map((k) => ({ name: k.name, expiration: k.expiration || null, metadata: k.metadata || null })) };
}

async function getKvValue(nsId, key, fetchImpl, authOverrides) {
  const id = String(nsId || '').trim();
  const k = String(key || '');
  if (!id || !k) return { ok: false, error: 'شناسه‌ی فضا و کلید KV را بده.' };
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCallRaw(`/accounts/${enc(auth.accountId)}/storage/kv/namespaces/${enc(id)}/values/${enc(k)}`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', namespaceId: id, key: k, value: r.text, bytes: Buffer.byteLength(r.text, 'utf8') };
}

async function putKvValue(nsId, key, value, fetchImpl, opts = {}) {
  const id = String(nsId || '').trim();
  const k = String(key || '');
  const val = String(value === undefined || value === null ? '' : value);
  if (!id || !k) return { ok: false, error: 'شناسه‌ی فضا و کلید KV را بده.' };
  if (Buffer.byteLength(val, 'utf8') > 25 * 1024 * 1024) return { ok: false, error: 'مقدار KV بزرگ‌تر از حد ۲۵ مگابایت است.' };
  const auth = resolveAuth(opts.auth);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), DEFAULT_TIMEOUT_MS);
  let res;
  try {
    const headers = { 'user-agent': UA, authorization: `Bearer ${auth.token}`, 'content-type': 'text/plain' };
    if (opts.expirationTtl) headers['expiration-ttl'] = String(opts.expirationTtl);
    res = await run(`${CF_BASE}/accounts/${enc(auth.accountId)}/storage/kv/namespaces/${enc(id)}/values/${enc(k)}`, { method: 'PUT', headers, body: val, signal: ctrl.signal });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `نوشتن KV نشد: ${scrub(String(err.message || err).slice(0, 120), auth)}` };
  }
  clearTimeout(timer);
  let j = {};
  try { j = await res.json(); } catch { j = {}; }
  if (!res.ok || j.success === false) {
    const d = diagnoseCfError(res.status, j.errors);
    return { ok: false, error: d.error, code: d.code, status: d.status };
  }
  return { ok: true, source: 'Cloudflare API', namespaceId: id, key: k, bytes: Buffer.byteLength(val, 'utf8') };
}

async function deleteKvKey(nsId, key, fetchImpl, authOverrides) {
  const id = String(nsId || '').trim();
  const k = String(key || '');
  if (!id || !k) return { ok: false, error: 'شناسه‌ی فضا و کلید KV را بده.' };
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/storage/kv/namespaces/${enc(id)}/values/${enc(k)}`, fetchImpl, { method: 'DELETE', auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', namespaceId: id, deleted: k };
}

// ---------------------------------------------------------------------------
// Workers AI
// ---------------------------------------------------------------------------
async function listAiModels(fetchImpl, opts = {}) {
  const auth = resolveAuth(opts.auth);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const q = [];
  if (opts.search) q.push(`search=${enc(opts.search)}`);
  if (opts.task) q.push(`task=${enc(opts.task)}`);
  q.push('per_page=100');
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/ai/models/search?${q.join('&')}`, fetchImpl, { auth: opts.auth });
  if (!r.ok) return r;
  const models = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API (Workers AI)', count: models.length, models: models.map((m) => ({ name: m.name, description: m.description || null, task: m.task && m.task.name ? m.task.name : null })) };
}

async function runAi(model, input, fetchImpl, opts = {}) {
  const m = String(model || '').trim();
  if (!m) return { ok: false, error: 'نام مدل Workers AI را بده (مثلاً @cf/meta/llama-3-8b-instruct) — فهرست مدل‌ها با ai-models.' };
  if (input === undefined || input === null || String(input).trim() === '') return { ok: false, error: 'ورودی مدل را بده (prompt یا پیام‌ها).' };
  const auth = resolveAuth(opts.auth);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const body = typeof input === 'object' ? input : { prompt: String(input) };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/ai/run/${enc(m)}`, fetchImpl, { method: 'POST', body, auth: opts.auth, timeoutMs: 60000 });
  if (!r.ok) return r;
  const res = r.result || {};
  return { ok: true, source: 'Cloudflare Workers AI', model: m, response: typeof res.response === 'string' ? res.response : (res.response !== undefined ? res.response : res), usage: res.usage || null };
}

// ---------------------------------------------------------------------------
// R2 (buckets; object upload/download goes through the S3-compatible API,
// not this REST surface — the skill says so plainly when asked).
// ---------------------------------------------------------------------------
async function listR2Buckets(fetchImpl, authOverrides) {
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/r2/buckets`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const buckets = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', count: buckets.length, buckets: buckets.map((b) => ({ name: b.name, creationDate: b.creation_date || null, location: b.location || null })) };
}

async function createR2Bucket(bucketName, fetchImpl, opts = {}) {
  const n = String(bucketName || '').trim();
  if (!/^[a-z0-9][a-z0-9.-]{1,62}$/.test(n)) return { ok: false, error: 'نام باکت R2 درست نیست (حروف کوچک، عدد، نقطه و -).' };
  const auth = resolveAuth(opts.auth);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const body = { name: n };
  if (opts.location) body.location = opts.location;
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/r2/buckets`, fetchImpl, { method: 'POST', body, auth: opts.auth });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', bucket: { name: r.result && r.result.name ? r.result.name : n } };
}

async function deleteR2Bucket(bucketName, fetchImpl, authOverrides) {
  const n = String(bucketName || '').trim();
  if (!n) return { ok: false, error: 'نام باکت R2 را بده.' };
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/r2/buckets/${enc(n)}`, fetchImpl, { method: 'DELETE', auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', deleted: n };
}

// ---------------------------------------------------------------------------
// Zones / routes / custom domains
// ---------------------------------------------------------------------------
async function listZones(fetchImpl, authOverrides) {
  const r = await cfCall('/zones?per_page=20', fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const zones = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', count: zones.length, zones: zones.map((z) => ({ id: z.id, name: z.name, status: z.status, plan: z.plan && z.plan.name })) };
}

async function listRoutes(zoneId, fetchImpl, authOverrides) {
  const z = String(zoneId || '').trim();
  if (!z) return { ok: false, error: 'شناسه‌ی zone را بده (از zones).' };
  const r = await cfCall(`/zones/${enc(z)}/workers/routes`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const routes = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', count: routes.length, routes: routes.map((x) => ({ id: x.id, pattern: x.pattern, script: x.script })) };
}

async function createRoute(zoneId, pattern, script, fetchImpl, authOverrides) {
  const z = String(zoneId || '').trim();
  const p = String(pattern || '').trim();
  const s = String(script || '').trim();
  if (!z || !p || !s) return { ok: false, error: 'zone و pattern و نام ورکر را بده.' };
  const r = await cfCall(`/zones/${enc(z)}/workers/routes`, fetchImpl, { method: 'POST', body: { pattern: p, script: s }, auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', route: { id: r.result && r.result.id, pattern: p, script: s } };
}

async function deleteRoute(zoneId, routeId, fetchImpl, authOverrides) {
  const z = String(zoneId || '').trim();
  const id = String(routeId || '').trim();
  if (!z || !id) return { ok: false, error: 'zone و شناسه‌ی روت را بده.' };
  const r = await cfCall(`/zones/${enc(z)}/workers/routes/${enc(id)}`, fetchImpl, { method: 'DELETE', auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', deleted: id };
}

async function createCustomHostname(zoneId, hostname, fetchImpl, authOverrides) {
  const z = String(zoneId || '').trim();
  const h = String(hostname || '').trim();
  if (!z || !h) return { ok: false, error: 'zone و هاست‌نیم را بده.' };
  const r = await cfCall(`/zones/${enc(z)}/custom_hostnames`, fetchImpl, { method: 'POST', body: { hostname: h, ssl: { method: 'http', type: 'dv' } }, auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', hostname: { id: r.result && r.result.id, hostname: h, status: r.result && r.result.status } };
}

// ---------------------------------------------------------------------------
// Variables / secrets of a Worker. Values NEVER appear in a result, a
// log, or an error — only names and counts.
// ---------------------------------------------------------------------------
async function listSecrets(name, fetchImpl, authOverrides) {
  const v = validWorkerName(name);
  if (!v.ok) return v;
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/workers/scripts/${enc(v.name)}/secrets`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const items = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', name: v.name, count: items.length, secrets: items.map((s) => ({ name: s.name, type: s.type })) };
}

async function putSecret(name, secretName, secretValue, fetchImpl, authOverrides) {
  const v = validWorkerName(name);
  if (!v.ok) return v;
  const sn = String(secretName || '').trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(sn)) return { ok: false, error: 'نام متغیر/راز درست نیست (با حرف یا _ شروع شود؛ فقط حروف، عدد و _).' };
  if (typeof secretValue !== 'string' || !secretValue) return { ok: false, error: 'مقدار راز خالی است.' };
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  // Bulk Secrets API (PATCH secrets-bulk, JSON Merge Patch): the
  // single-secret PUT is superseded. Set = object, delete = null.
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/workers/scripts/${enc(v.name)}/secrets-bulk`, fetchImpl, {
    method: 'PATCH', body: { secrets: { [sn]: { name: sn, type: 'secret_text', text: secretValue } } }, auth: authOverrides,
  });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', name: v.name, secret: sn, note: 'مقدار فرستاده شد و هیچ‌جا ذخیره/نمایش داده نمی‌شود.' };
}

async function deleteSecret(name, secretName, fetchImpl, authOverrides) {
  const v = validWorkerName(name);
  if (!v.ok) return v;
  const sn = String(secretName || '').trim();
  if (!sn) return { ok: false, error: 'نام راز را بده.' };
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/workers/scripts/${enc(v.name)}/secrets/${enc(sn)}`, fetchImpl, { method: 'DELETE', auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', name: v.name, deleted: sn };
}

// ---------------------------------------------------------------------------
// Pages — list/read via API, DEPLOY VIA WRANGLER ONLY (AGENTS.md lesson:
// hand-built REST multipart Direct Uploads land an EMPTY deployment).
// ---------------------------------------------------------------------------
async function listPagesProjects(fetchImpl, authOverrides) {
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/pages/projects`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const projects = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', count: projects.length, projects: projects.map((p) => ({ name: p.name, subdomain: p.subdomain, productionBranch: p.production_branch, createdOn: p.created_on })) };
}

async function listPagesDeployments(projectName, fetchImpl, authOverrides) {
  const n = String(projectName || '').trim();
  if (!n) return { ok: false, error: 'نام پروژه‌ی Pages را بده.' };
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/pages/projects/${enc(n)}/deployments`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const deps = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', count: deps.length, deployments: deps.map((d) => ({ id: d.id, url: d.url, branch: d.deployment_trigger && d.deployment_trigger.metadata && d.deployment_trigger.metadata.branch, status: d.latest_stage && d.latest_stage.status, createdOn: d.created_on })) };
}

function diskFreeMb() {
  try {
    const { execFileSync } = require('node:child_process');
    const out = execFileSync('df', ['-m', '--output=avail', os.tmpdir()], { encoding: 'utf8', timeout: 5000 });
    const n = parseInt((out.split('\n')[1] || '').trim(), 10);
    return Number.isFinite(n) ? n : null;
  } catch { return null; }
}

function wranglerStatus() {
  return new Promise((resolve) => {
    execFile('npx', ['--no-install', 'wrangler', '--version'], { timeout: 15000 }, (err, stdout) => {
      if (!err) return resolve({ ok: true, available: true, version: String(stdout || '').trim(), via: 'npx wrangler' });
      execFile('wrangler', ['--version'], { timeout: 15000 }, (err2, stdout2) => {
        if (!err2) return resolve({ ok: true, available: true, version: String(stdout2 || '').trim(), via: 'wrangler' });
        return resolve({
          ok: false, available: false,
          error: 'wrangler نصب نیست. برای دیپلوی Pages لازم است: npm install -g wrangler (بسته ۹٫۲ مگابایت، درخت کامل با وابستگی‌ها حدود ۱۰۰ مگابایت — DISK_BUDGET.md؛ نصب فقط وقتی انجام می‌شود که دیپلوی Pages را تایید کنی).',
          installSizeMb: WRANGLER_TREE_MB,
        });
      });
    });
  });
}

async function deployPages(projectName, dir, fetchImpl, opts = {}) {
  const n = String(projectName || '').trim();
  const d = String(dir || '').trim();
  if (!n) return { ok: false, error: 'نام پروژه‌ی Pages را بده.' };
  if (!d || !fs.existsSync(d)) return { ok: false, error: `پوشه‌ی دیپلوی پیدا نشد: ${d}` };
  const auth = resolveAuth(opts.auth);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const free = diskFreeMb();
  if (free !== null && free < DISK_FREE_MIN_MB) {
    return { ok: false, error: `دیسک آزاد ${free} مگابایت است؛ برای دیپلوی Pages دست‌کم ${DISK_FREE_MIN_MB} مگابایت آزاد لازم است.` };
  }
  const w = await wranglerStatus();
  if (!w.available) return { ok: false, error: w.error, needsWrangler: true, installSizeMb: WRANGLER_TREE_MB };
  const branch = opts.branch || 'main';
  const env = { ...process.env, CLOUDFLARE_API_TOKEN: auth.token, CLOUDFLARE_ACCOUNT_ID: auth.accountId };
  const out = await new Promise((resolve) => {
    execFile('npx', ['wrangler', 'pages', 'deploy', d, '--project-name', n, '--branch', branch], { env, timeout: 300000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
  // Scrub the token out of wrangler's output before it goes anywhere.
  const clean = scrub(`${out.stdout}\n${out.stderr}`.trim(), auth).slice(0, 2000);
  if (out.err) return { ok: false, error: `دیپلوی Pages با wrangler نشد:\n${clean.slice(0, 800)}`, wranglerOutput: clean };
  // Live proof: the production URL must answer.
  const url = `https://${n}.pages.dev/`;
  let verified = false;
  let httpStatus = null;
  try {
    const run = fetchImpl || fetch;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    const res = await run(url, { headers: { 'user-agent': UA }, signal: ctrl.signal });
    clearTimeout(timer);
    httpStatus = res.status;
    verified = res.ok;
  } catch { verified = false; }
  return { ok: true, deployed: true, project: n, branch, url, urlVerified: verified, urlStatus: httpStatus, wranglerOutput: clean.slice(0, 500), source: 'wrangler pages deploy' };
}

// ---------------------------------------------------------------------------
// Alerting webhooks (notification destinations) + a webhook-receiver
// Worker template (deployable with deployWorker).
// ---------------------------------------------------------------------------
const WEBHOOK_TYPES = ['datadog', 'discord', 'feishu', 'gchat', 'generic', 'opsgenie', 'slack', 'splunk'];

async function listWebhooks(fetchImpl, authOverrides) {
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/alerting/v3/destinations/webhooks`, fetchImpl, { auth: authOverrides });
  if (!r.ok) return r;
  const items = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', count: items.length, webhooks: items.map((w) => ({ id: w.id, name: w.name, type: w.type, url: w.url, lastSuccess: w.last_success || null, lastFailure: w.last_failure || null })) };
}

async function createWebhook(webhookName, url, fetchImpl, opts = {}) {
  const name = String(webhookName || '').trim();
  const u = String(url || '').trim();
  if (!name || !/^https:\/\//.test(u)) return { ok: false, error: 'نام وبهوک و یک آدرس https معتبر بده.' };
  const type = WEBHOOK_TYPES.includes(opts.type) ? opts.type : 'generic';
  const auth = resolveAuth(opts.auth);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const body = { name, url: u, type };
  if (opts.secret) body.secret = opts.secret; // secret value: never returned/logged
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/alerting/v3/destinations/webhooks`, fetchImpl, { method: 'POST', body, auth: opts.auth });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', webhook: { id: r.result && r.result.id, name, type, url: u } };
}

async function deleteWebhook(webhookId, fetchImpl, authOverrides) {
  const id = String(webhookId || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی وبهوک را بده.' };
  const auth = resolveAuth(authOverrides);
  const missing = missingAuth(auth);
  if (missing) return { ok: false, error: missing, needsAuth: true };
  const r = await cfCall(`/accounts/${enc(auth.accountId)}/alerting/v3/destinations/webhooks/${enc(id)}`, fetchImpl, { method: 'DELETE', auth: authOverrides });
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', deleted: id };
}

function webhookReceiverTemplate(opts = {}) {
  const secretCheck = opts.secretName
    ? `    const auth = request.headers.get('cf-webhook-auth');\n    if (auth !== env.${opts.secretName}) return new Response('forbidden', { status: 403 });\n`
    : '';
  return `// Webhook receiver Worker — deploy with the cloudflare skill (deploy action).
// POSTs land here; the body is logged to console (wrangler tail) and
// a 200 is returned. Bind the shared secret as a Worker secret named
// ${opts.secretName || 'WEBHOOK_SECRET'} to enforce cf-webhook-auth.
export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'POST') return new Response('webhook receiver: POST only', { status: 405 });
${secretCheck}    let body = '';
    try { body = await request.text(); } catch { body = ''; }
    console.log('webhook:', request.headers.get('content-type') || '', body.slice(0, 1000));
    return new Response(JSON.stringify({ ok: true, received: body.length }), { headers: { 'content-type': 'application/json' } });
  },
};
`;
}

// ---------------------------------------------------------------------------
// Account flows: signup / login / token guidance.
//
// Cloudflare has NO password API: login and signup happen in the
// dashboard (browser) or with an API token. This module never invents
// a login endpoint. It prepares the flow with real pieces and says
// plainly which step needs a browser (or him).
// ---------------------------------------------------------------------------
function tokenGuidance() {
  return {
    ok: true,
    how: 'توکن را از داشبورد Cloudflare بساز: dash.cloudflare.com/profile/api-tokens → Create Token → Custom token با دسترسی‌های Workers Scripts:Edit، Workers KV Storage:Edit، D1:Edit، Workers AI:Read/Run، Pages:Edit، R2:Edit، Zone:Read، Account Settings:Read — بعد توکن را در چت خصوصی ربات با /addkey cloudflare-token بده، و شناسه‌ی حساب را با /addkey cloudflare-account-id. توکن هیچ‌وقت در چت عمومی یا لاگ نمی‌آید.',
    env: 'یا در Codespaces secrets بگذار: CLOUDFLARE_API_TOKEN و CLOUDFLARE_ACCOUNT_ID.',
    note: 'توکن را هرگز این‌جا (در چت Muse) نفرست — فقط در چت خصوصی ربات.',
  };
}

async function signupPrepare(fetchImpl, opts = {}) {
  // REUSE the temp-email worker's module — do not duplicate it. The bot
  // holds the inbox and verifies the code when it arrives.
  let tempEmail;
  try { tempEmail = require('./temp-email'); } catch { return { ok: false, error: 'ماژول ایمیل موقت در دسترس نیست.' }; }
  const created = await tempEmail.createEmail({ provider: opts.provider || 'guerrillamail' }, fetchImpl);
  if (!created.ok) return created;
  return {
    ok: true, address: created.address, provider: created.provider,
    signupUrl: 'https://dash.cloudflare.com/sign-up',
    next: `با این ایمیل موقت در dash.cloudflare.com/sign-up ثبت‌نام کن (رمز را خودت انتخاب می‌کنی؛ من رمز نمی‌سازم). کد تایید به همین اینباکس می‌آید — وقتی آمد با «cloudflare signup-code <آدرس>» کد را بگیر.`,
    waitAction: 'cloudflare signup-code',
    note: 'ثبت‌نام خودش فرم مرورگر می‌خواهد (کپچا ممکن است) — من اینباکس را نگه می‌دارم و کد را می‌خوانم؛ فرم را یا خودت پر می‌کنی یا با مرورگر ربات.',
  };
}

async function waitForSignupCode(address, fetchImpl, opts = {}) {
  let tempEmail;
  try { tempEmail = require('./temp-email'); } catch { return { ok: false, error: 'ماژول ایمیل موقت در دسترس نیست.' }; }
  const ad = String(address || '').trim();
  if (!ad) return { ok: false, error: 'آدرس ایمیل موقت را بده.' };
  return tempEmail.waitForCode(ad, { maxWaitMs: opts.maxWaitMs, intervalMs: opts.intervalMs, hooks: opts.hooks }, fetchImpl);
}

async function loginWithPassword(email, password, opts = {}) {
  // Password comes ONLY from the transient-secrets channel (secrets.js,
  // one read, never stored, never in chat). This function receives the
  // value as an argument and never logs or returns it.
  const em = String(email || '').trim();
  if (!em.includes('@')) return { ok: false, error: 'ایمیل درست نیست.' };
  if (typeof password !== 'string' || !password) return { ok: false, error: 'رمز را از کانال امن بده (در چت خصوصی ربات، نه این‌جا)؛ بدون رمز وارد نمی‌شوم.' };
  let browse;
  try { browse = require('./browse'); } catch { browse = null; }
  if (!browse) return { ok: false, error: 'ماژول مرورگر در دسترس نیست.' };
  const avail = browse.isBrowserAvailable();
  if (!avail.available) {
    return {
      ok: false, need: 'browser', error: `ورود با رمز به مرورگر نیاز دارد و الان مرورگر در دسترس نیست: ${avail.reason || ''} — راه دیگر: توکن API بده (/addkey cloudflare-token).`,
      alternative: 'token',
    };
  }
  const session = browse.createBrowserSession(opts.userId || 0, opts.chatId || 0);
  try {
    const r = await browse.loginWith(session, 'https://dash.cloudflare.com/login', em, password);
    if (!r.ok) {
      if (r.need === 'captcha') return { ok: false, need: 'captcha', error: 'صفحه‌ی چالش امنیتی (کپچا) آمد — ورود را خودت در مرورگر کامل کن؛ من کپچا را دور نمی‌زنم.', screenshot: r.screenshot || null };
      return { ok: false, error: `ورود نشد: ${r.error || ''}`, screenshot: r.screenshot || null };
    }
    return { ok: true, action: 'ورود انجام شد (نشست ذخیره شد)', url: r.url || 'https://dash.cloudflare.com/login', note: 'نشست مرورگر ذخیره شد؛ رمز هیچ‌جا ذخیره نشد.' };
  } finally {
    await session.close().catch(() => {});
  }
}

module.exports = {
  CF_BASE, WRANGLER_TREE_MB, DISK_FREE_MIN_MB,
  resolveAuth, missingAuth, diagnoseCfError, extractWorkerScript, checkWorkerSyntax,
  isWriteSql, md5, verifyToken, accountInfo, accountStatus,
  listWorkers, getWorker, readWorkerCode, getSubdomain, registerSubdomain,
  enableSubdomain, verifyDeploy, deployWorker, deleteWorker, listWorkerVersions,
  listD1, createD1, getD1, deleteD1, queryD1,
  listKvNamespaces, createKvNamespace, deleteKvNamespace, listKvKeys,
  getKvValue, putKvValue, deleteKvKey,
  listAiModels, runAi,
  listR2Buckets, createR2Bucket, deleteR2Bucket,
  listZones, listRoutes, createRoute, deleteRoute, createCustomHostname,
  listSecrets, putSecret, deleteSecret,
  listPagesProjects, listPagesDeployments, wranglerStatus, deployPages, diskFreeMb,
  listWebhooks, createWebhook, deleteWebhook, webhookReceiverTemplate, WEBHOOK_TYPES,
  tokenGuidance, signupPrepare, waitForSignupCode, loginWithPassword,
};
