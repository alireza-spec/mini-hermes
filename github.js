// github.js — Mini-Hermes v6 GITHUB-MASTERY section.
//
// Full GitHub REST API client (api.github.com), Node built-ins only
// (global fetch, node:fs, node:child_process for the `gh` CLI path).
// No extra dependencies, no installs (0 MB — disk guard: nothing to
// install; the `gh` CLI is used only if already present).
//
// TOKEN — where it comes from, in order (never a value in a file,
// a log, or a report; only the SOURCE is ever named):
//   1. opts.token — passed in-memory by the caller for one call.
//   2. process.env.GITHUB_TOKEN — Codespaces secret (preferred).
//   3. The shared DM credential-intake store — the bot's own DM:
//      he pastes the token in the bot's private chat, the bot
//      confirms label-only («توکن گیت‌هاب ذخیره شد») and never
//      shows the value. The store lives in secrets.local.json
//      (chmod 600, gitignored, never committed) under the label
//      `github-token` (also accepted: `github`, `GITHUB_TOKEN`).
//      github.js reads it through the shared DM-intake module
//      (require('./dm-credentials')), and falls back to a direct
//      chmod-600 file read when it does not. The value is cached
//      in module memory for the process lifetime only — a restart
//      wipes it; it is never written back.
//   4. Nothing — public read-only calls still work without a token
//      (60 req/hour); every write refuses plainly with needsToken.
//
// APPROVAL GATE (user order 2026-12-02 00:20 — governing gate for
// the whole port: nothing consequential without his own permission
// and his own confirmation): every write — repo create, push/upload,
// PR/issue create, secret set, release, deploy, re-run, merge,
// delete — PROPOSES FIRST and runs ONLY on his tap. A call without
// confirmed=true returns { ok:false, needsConfirm:true, proposal }
// describing exactly what would happen; it executes NOTHING. The
// approval is consumed once: the caller passes confirmed=true after
// his تایید tap and the op runs immediately — no second round, no
// re-asking after he already said yes. Read-only reads and drafts
// need no approval. Proposals are also what the v2 pending-action
// design stores (confirm/cancel, 5-min expiry) — this module only
// builds the proposal; server.js owns the buttons and the expiry.
//
// HONESTY / EXECUTION-FIRST: a push that was never made is never
// reported as pushed. Push proof = the API response + the commit
// hash + a blob-path verification (GET the blob back by SHA from
// the API and compare). See the lessons below.
//
// PROVEN LESSONS (~/AGENTS.md — encoded here, do not relearn):
//   L1  Python urllib to api.github.com FAILS with
//       RemoteDisconnected — this client uses Node fetch, and any
//       shell fallback must use curl, never urllib.
//   L2  Large request bodies cannot be passed as a curl -d argument
//       (Argument list too long) — write the JSON body to a temp
//       file and use curl -d @file. (curlCommand() below does this.)
//   L3  Posting the FULL recursive tree fails with HTTP 502 —
//       pushFiles() posts ONLY the changed entries with base_tree
//       set; unlisted entries inherit from the base.
//   L4  Pages can serve the OLD commit minutes after a push —
//       verify via the GitHub API blob path (GET
//       /repos/{o}/{r}/git/blobs/{sha}), never Pages. verifyBlob()
//       does exactly that; pagesStatus() reports deploy state but
//       is never used as push proof.
//   L5  Folder part filenames must be verified with a Pages fetch
//       before uploading (e.g. download-data/dn/archive-part-1.html
//       — NOT dn-part-1.html). pushFiles() never guesses a path:
//       it uploads exactly the paths the caller names.
//   L6  H3 numbers are global (max live + 1) — not this module's
//       job, but pushFiles() never renumbers or rewrites content;
//       what the caller hands over is what lands, byte for byte.
//   L7  Play-index serialization: json.dumps(indent=1,
//       ensure_ascii=False) round-trips byte-identically; indent=2
//       inflates by ~333 KB. Same rule here: blobs are created from
//       the exact bytes given, never re-serialized by this client.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const API_BASE = (process.env.GITHUB_API_BASE || 'https://api.github.com').replace(/\/$/, '');
const UA = 'Mini-Hermes/6 (github.js)';
const TIMEOUT_MS = 30000;
const TOKEN_LABELS = ['github-token', 'github', 'GITHUB_TOKEN'];
// Token intake hint, label-only — the value is never printed anywhere.
const TOKEN_HOWTO = 'توکن گیت‌هاب را در چت خصوصی ربات بفرست («توکن github-token: <توکن>») یا در Codespaces secret با نام GITHUB_TOKEN بگذار؛ بدون توکن فقط خواندن عمومی ممکن است.';

// In-process token cache: env or DM store, held in memory only.
// A restart wipes it; it is never written to disk by this module.
let cachedToken = null;
let cachedSource = null;

function nowIso() { return new Date().toISOString(); }

// ---- Token resolution ---------------------------------------------------
// Order: opts.token -> env GITHUB_TOKEN -> shared DM store.
// Returns { token, source } or { token: null, source: 'none' }.
function resolveToken(opts) {
  if (opts && typeof opts.token === 'string' && opts.token.trim()) {
    return { token: opts.token.trim(), source: 'call' };
  }
  if (cachedToken) return { token: cachedToken, source: cachedSource };
  const env = (process.env.GITHUB_TOKEN || '').trim();
  if (env) { cachedToken = env; cachedSource = 'env'; return { token: env, source: 'env' }; }
  const fromStore = readTokenFromStore();
  if (fromStore) { cachedToken = fromStore; cachedSource = 'dm-secrets'; return { token: fromStore, source: 'dm-secrets' }; }
  return { token: null, source: 'none' };
}

// Read the DM intake store. Preferred: the shared module
// (./dm-credentials — the one DM intake for every token).
// Fallback: direct read of secrets.local.json (chmod 600).
// Values are never logged.
function readTokenFromStore() {
  try {
    const store = require('./dm-credentials');
    if (store && typeof store.getSecret === 'function') {
      for (const label of TOKEN_LABELS) {
        const res = store.getSecret(label);
        const v = res && res.ok ? res.value : null;
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
      // Module has no token for these labels — fall through to the
      // direct file read below (a token may live there, e.g. a test
      // store or a pre-intake file). Do NOT return null here: the old
      // code returned null here, but it was unreachable because the
      // require always threw; now the module exists, so returning
      // null would silently skip the file fallback.
    }
  } catch { /* shared module not present — use the file fallback */ }
  try {
    const file = process.env.SECRETS_FILE_PATH || path.join(__dirname, 'secrets.local.json');
    if (!fs.existsSync(file)) return null;
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const secrets = (j && j.secrets && typeof j.secrets === 'object') ? j.secrets : {};
    for (const label of TOKEN_LABELS) {
      const v = secrets[label];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
  } catch { /* unreadable store = no token, not a crash */ }
  return null;
}

// Forget the cached token (process memory only). Used by tests and
// by any caller that wants the next call to re-resolve from scratch.
function forgetToken() { cachedToken = null; cachedSource = null; }

// Public status: source only, never the value.
function tokenStatus(opts) {
  const r = resolveToken(opts);
  return {
    ok: true,
    hasToken: !!r.token,
    source: r.token ? r.source : 'none',
    note: r.token
      ? (r.source === 'env' ? 'توکن از Codespaces secret (GITHUB_TOKEN) خوانده شد.' : r.source === 'dm-secrets' ? 'توکن از حافظه‌ی امن چت خصوصی (secrets.local.json، برچسب github-token) خوانده شد.' : 'توکن برای همین فراخوانی داده شد.')
      : TOKEN_HOWTO,
  };
}

// ---- Error diagnosis ----------------------------------------------------
// Maps an HTTP failure to a plain Persian cause + what to do next.
// Never invents a cause: the status and the API's own message decide.
function diagnoseError(status, body) {
  const msg = (body && (body.message || body.error)) ? String(body.message || body.error) : '';
  const doc = (body && body.documentation_url) ? String(body.documentation_url) : '';
  const short = msg.slice(0, 200);
  if (status === 401) return { status, kind: 'bad-token', error: `گیت‌هاب توکن را قبول نکرد (401)${short ? `: ${short}` : ''} — توکن تازه بساز (github.com → Settings → Developer settings → Personal access tokens) و دوباره در چت خصوصی بده.`, doc };
  if (status === 403 && /rate limit/i.test(msg)) return { status, kind: 'rate-limit', error: `سهمیه‌ی گیت‌هاب تمام شد (403 rate limit)${short ? `: ${short}` : ''} — بدون توکن ۶۰ درخواست در ساعت است؛ با توکن ۵۰۰۰. کمی صبر کن.`, doc };
  if (status === 403) return { status, kind: 'forbidden', error: `گیت‌هاب اجازه نداد (403)${short ? `: ${short}` : ''} — یا توکن این دسترسی را ندارد (scope) یا به این مخزن دسترسی نداری.`, doc };
  if (status === 404) return { status, kind: 'not-found', error: `پیدا نشد (404)${short ? `: ${short}` : ''} — نام مالک/مخزن/شاخه را چک کن؛ مخزن خصوصی بدون توکنِ درست هم 404 می‌دهد.`, doc };
  if (status === 422) return { status, kind: 'validation', error: `گیت‌هاب درخواست را قبول نکرد (422)${short ? `: ${short}` : ''} — معمولاً نام تکراری (مخزن از قبل هست) یا فیلد نامعتبر.`, doc };
  if (status === 502 || status === 503) return { status, kind: 'upstream', error: `گیت‌هاب موقتاً جواب نداد (HTTP ${status}) — دوباره تلاش کن؛ اگر درخت کامل فرستاده بودی، فقط ورودی‌های تغییرکرده با base_tree بفرست (درس L3).`, doc };
  if (status === 0) return { status, kind: 'network', error: `ارتباط با api.github.com برقرار نشد (${short || 'timeout'}) — از این VM با curl و User-Agent مرورگر دوباره امتحان کن؛ urllib به api.github.com وصل نمی‌شود (درس L1).`, doc };
  return { status, kind: 'api-error', error: `گیت‌هاب رد کرد (HTTP ${status})${short ? `: ${short}` : ''}.`, doc };
}

// ---- Core call ----------------------------------------------------------
async function ghCall(pathSuffix, opts, fetchImpl) {
  const run = fetchImpl || fetch;
  const method = (opts && opts.method) || 'GET';
  const needAuth = !(opts && opts.publicOnly);
  const { token, source } = resolveToken(opts);
  if (needAuth && !token) {
    return { ok: false, needsToken: true, error: `توکن گیت‌هاب نیست — ${TOKEN_HOWTO}`, tokenSource: 'none' };
  }
  const headers = {
    'user-agent': UA,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (opts && opts.body !== undefined) headers['content-type'] = 'application/json';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), (opts && opts.timeoutMs) || TIMEOUT_MS);
  let res;
  try {
    res = await run(`${API_BASE}${pathSuffix}`, {
      method,
      headers,
      body: opts && opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, ...diagnoseError(0, { message: err.name === 'AbortError' ? `timeout after ${TIMEOUT_MS / 1000}s` : String((err && err.message) || err) }) };
  }
  clearTimeout(timer);
  let j = null;
  let text = '';
  try { text = await res.text(); } catch { text = ''; }
  try { j = text ? JSON.parse(text) : null; } catch { j = null; }
  if (!res.ok) {
    return { ok: false, ...diagnoseError(res.status, j || { message: text.slice(0, 200) }), tokenSource: source };
  }
  return { ok: true, status: res.status, data: j, tokenSource: source, rateLimitRemaining: res.headers && typeof res.headers.get === 'function' ? res.headers.get('x-ratelimit-remaining') : null };
}

// ---- Approval gate ------------------------------------------------------
// Write ops call gate(action, proposal, opts) first. Without
// confirmed=true nothing runs: the caller gets the proposal to show
// with تایید / لغو buttons (v2 pending-action design, 5-min expiry
// owned by server.js). With confirmed=true the op runs at once —
// no second round, no re-asking after he already said yes.
function gate(action, proposal, opts) {
  if (opts && opts.confirmed === true) return null;
  return {
    ok: false, needsConfirm: true, action,
    proposal: { action, ...proposal, at: nowIso() },
    error: `«${proposal.title || action}» بدون تایید تو انجام نمی‌شود — پیش‌نویس را ببین و با تایید اجرا کن؛ لغو یعنی هیچ اتفاقی نمی‌افتد.`,
  };
}

// Every write result carries proof — never a bare "done".
function writeProof(kind, extra) {
  return { kind, verifiedAt: nowIso(), ...extra };
}

// ---- Validation helpers -------------------------------------------------
const OWNER_REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
function parseRepo(input) {
  const s = String(input || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/$/, '');
  if (!OWNER_REPO_RE.test(s)) return null;
  const [owner, repo] = s.split('/');
  return { owner, repo, full: `${owner}/${repo}` };
}
function needRepo(a) {
  const r = parseRepo(a.repo || a.full || a.url || a.query || '');
  if (!r) return { ok: false, error: 'مخزن را درست بگو: owner/repo (مثلاً alireza-spec/Family-Fun) یا آدرس کامل گیت‌هاب.' };
  return { ok: true, ...r };
}
function needBranch(a, fallback) {
  const b = String(a.branch || a.ref || fallback || '').trim();
  if (!b) return { ok: false, error: 'نام شاخه را بگو (مثلاً main).' };
  return { ok: true, branch: b };
}

// ---- Auth / account -----------------------------------------------------
// Login = token verification. GitHub removed password auth for the
// API: there is no password-login endpoint. "Login" here means: take
// the PAT he pasted in the DM (or env), call GET /user, and report
// who it belongs to. A wrong token is reported, never faked.
async function verifyLogin(opts, fetchImpl) {
  const st = tokenStatus(opts);
  if (!st.hasToken) return { ok: false, needsToken: true, error: `برای ورود توکن لازم است — ${TOKEN_HOWTO}` };
  const r = await ghCall('/user', { ...opts }, fetchImpl);
  if (!r.ok) return { ...r, error: r.error || 'ورود تایید نشد.' };
  const u = r.data || {};
  return {
    ok: true, kind: 'login', login: u.login || null, name: u.name || null,
    id: u.id || null, type: u.type || null, publicRepos: u.public_repos ?? null,
    createdAt: u.created_at || null, htmlUrl: u.html_url || null,
    tokenSource: r.tokenSource,
    evidence: `GET /user -> HTTP ${r.status}, login=${u.login || '?'}`,
    note: 'ورود با توکن تایید شد — این همان حسابی است که توکنش را دادی.',
  };
}

// Signup — honest boundary: GitHub has NO API endpoint that creates
// an account, and the signup form has a captcha the bot cannot pass.
// What the bot DOES do, for real: create a temp email (REUSED
// temp-email.js — not duplicated here), hold its inbox, generate a
// strong password, and wait for the verification code when it
// arrives. The form itself is filled in the browser (or by him on
// his phone) — the bot hands over the ready email + password + code
// and never claims the account exists before GitHub says so.
async function signupPrep(opts, fetchImpl) {
  const tempEmail = require('./temp-email');
  const secretsMod = require('./secrets');
  const username = String((opts && opts.username) || '').trim();
  if (!username || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(username)) {
    return { ok: false, error: 'نام کاربری گیت‌هاب را بگو (حروف/عدد/خط تیره، حداکثر ۳۹ کاراکتر، با خط تیره شروع/تمام نشود).' };
  }
  const email = await tempEmail.createEmail({ provider: (opts && opts.provider) || 'guerrillamail' }, fetchImpl);
  if (!email.ok) return { ok: false, error: `ایمیل موقت ساخته نشد، پس ثبت‌نام را شروع نمی‌کنم: ${email.error}` };
  const pw = secretsMod.generatePassword(16, { symbols: true });
  return {
    ok: true, kind: 'signup-prep', username, email: email.address, provider: email.provider,
    password: pw.password,
    evidence: email.evidence,
    steps: [
      `۱) در مرورگر (یا گوشی) برو github.com/signup و نام کاربری «${username}» + ایمیل «${email.address}» را بزن.`,
      '۲) رمز بالا را بزن (فقط همین‌جا نشان داده می‌شود؛ جایی ذخیره نمی‌شود).',
      '۳) کپچا را خودت حل کن — ربات کپچا حل نمی‌کند و ادعای حل آن را هم نمی‌کند.',
      '۴) کد تایید که به همین اینباکس رسید را با skill github action=signup-code بگو تا بخوانمش.',
    ],
    note: 'حساب هنوز ساخته نشده — ساخته‌شدن فقط وقتی اعلام می‌شود که گیت‌هاب کد را قبول کند و GET /user با توکن تازه جواب بدهد. ایمیل موقت GuerrillaMail حدود ۶۰ دقیقه زنده است.',
    nextActions: [{ label: 'خواندن کد تایید از اینباکس', skill: 'github', args: { action: 'signup-code', address: email.address } }],
  };
}

// Read the verification code that GitHub sent to the held temp inbox.
async function signupCode(opts, fetchImpl) {
  const tempEmail = require('./temp-email');
  const address = String((opts && opts.address) || '').trim();
  if (!address) return { ok: false, error: 'آدرس ایمیل موقت را بده (همان که با signup-prep ساخته شد).' };
  const r = await tempEmail.waitForCode(address, { maxWaitMs: (opts && opts.maxWaitMs) || 120000, hooks: (opts && opts.hooks) || {} }, fetchImpl);
  if (!r.ok) return r;
  return { ok: true, kind: 'signup-code', address, code: r.code, from: r.from, subject: r.subject, evidence: r.evidence, note: 'این کد را در صفحه‌ی ثبت‌نام گیت‌هاب بزن؛ بعد از قبول کد، با توکن تازه (از Settings → Developer settings) وارد شو.' };
}

// ---- Repos (read) -------------------------------------------------------
async function getRepo(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const res = await ghCall(`/repos/${r.owner}/${r.repo}`, { publicOnly: true, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  const d = res.data;
  return { ok: true, kind: 'repo', full: d.full_name, description: d.description || null, private: !!d.private, defaultBranch: d.default_branch, stars: d.stargazers_count, forks: d.forks_count, language: d.language || null, htmlUrl: d.html_url, createdAt: d.created_at, pushedAt: d.pushed_at, hasPages: !!d.has_pages, license: (d.license && d.license.spdx_id) || null };
}

async function listRepos(a, fetchImpl) {
  const user = String(a.user || a.username || a.owner || '').trim();
  const pathSuffix = user ? `/users/${encodeURIComponent(user)}/repos?per_page=${Math.min(100, Number(a.limit) || 30)}&sort=updated` : `/user/repos?per_page=${Math.min(100, Number(a.limit) || 30)}&sort=updated`;
  const res = await ghCall(pathSuffix, { ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  return { ok: true, kind: 'repos', count: (res.data || []).length, repos: (res.data || []).map((d) => ({ full: d.full_name, private: !!d.private, description: d.description || null, defaultBranch: d.default_branch, stars: d.stargazers_count, pushedAt: d.pushed_at, htmlUrl: d.html_url })) };
}

// ---- Branches / commits / files (read) ----------------------------------
async function listBranches(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/branches?per_page=100`, { publicOnly: true, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  return { ok: true, kind: 'branches', repo: r.full, branches: (res.data || []).map((b) => ({ name: b.name, sha: (b.commit && b.commit.sha) || null, protected: !!b.protected })) };
}

async function listCommits(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const q = new URLSearchParams({ per_page: String(Math.min(100, Number(a.limit) || 10)) });
  if (a.branch) q.set('sha', String(a.branch));
  if (a.path) q.set('path', String(a.path));
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/commits?${q}`, { publicOnly: true, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  return { ok: true, kind: 'commits', repo: r.full, commits: (res.data || []).map((c) => ({ sha: c.sha, short: c.sha.slice(0, 7), message: (c.commit && c.commit.message || '').split('\n')[0], author: (c.commit && c.commit.author && c.commit.author.name) || (c.author && c.author.login) || null, date: (c.commit && c.commit.author && c.commit.author.date) || null, url: c.html_url })) };
}

// Read a file's content from a branch (contents API). Returns text.
async function getFile(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const filePath = String(a.path || a.file || '').trim().replace(/^\/+/, '');
  if (!filePath) return { ok: false, error: 'مسیر فایل در مخزن را بده (مثلاً index.html).' };
  const b = needBranch(a, 'main'); // branch may be absent -> try default via repo
  const ref = b.ok ? b.branch : undefined;
  const q = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/contents/${filePath.split('/').map(encodeURIComponent).join('/')}${q}`, { publicOnly: true, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  const d = res.data;
  if (Array.isArray(d)) return { ok: true, kind: 'dir', repo: r.full, path: filePath, entries: d.map((e) => ({ name: e.name, type: e.type, size: e.size ?? null, path: e.path })) };
  if (d.type !== 'file' || !d.content) return { ok: false, error: `«${filePath}» فایل نیست یا خالی است.` };
  const text = Buffer.from(String(d.content).replace(/\n/g, ''), 'base64').toString('utf8');
  return { ok: true, kind: 'file', repo: r.full, path: filePath, sha: d.sha, size: d.size, ref: ref || d.url, content: text.slice(0, 20000), truncated: text.length > 20000 };
}

// Blob-path verification (lesson L4): fetch a blob by SHA straight
// from the API and compare. Pages is NEVER used as push proof.
async function verifyBlob(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const sha = String(a.sha || '').trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) return { ok: false, error: 'SHA ی بلاب (۴۰ کاراکتر hex) را بده.' };
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/git/blobs/${sha}`, { publicOnly: true, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  const d = res.data;
  const content = d.encoding === 'base64' ? Buffer.from(String(d.content || '').replace(/\n/g, ''), 'base64') : null;
  return {
    ok: true, kind: 'blob-verified', repo: r.full, sha: d.sha, size: d.size,
    verified: d.sha === sha,
    evidence: `GET /repos/${r.full}/git/blobs/${sha} -> HTTP ${res.status}, sha matches=${d.sha === sha}, size=${d.size}`,
    contentPreview: content ? content.toString('utf8').slice(0, 500) : null,
  };
}

// ---- Search -------------------------------------------------------------
async function search(a, fetchImpl) {
  const kind = String(a.searchKind || a.kind || 'repos').toLowerCase();
  const q = String(a.query || a.q || '').trim();
  if (!q) return { ok: false, error: 'عبارت جست‌وجو را بده.' };
  const map = { repos: 'repositories', code: 'code', issues: 'issues' };
  const endpoint = map[kind] || 'repositories';
  const qs = new URLSearchParams({ q, per_page: String(Math.min(100, Number(a.limit) || 10)) });
  const res = await ghCall(`/search/${endpoint}?${qs}`, { publicOnly: true, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  const items = res.data.items || [];
  const pick = (d) => endpoint === 'repositories'
    ? { full: d.full_name, description: d.description || null, stars: d.stargazers_count, language: d.language || null, htmlUrl: d.html_url }
    : endpoint === 'code'
      ? { repo: (d.repository && d.repository.full_name) || null, path: d.path, name: d.name, htmlUrl: d.html_url }
      : { repo: (d.repository_url || '').replace('https://api.github.com/repos/', ''), number: d.number, title: d.title, state: d.state, htmlUrl: d.html_url };
  return { ok: true, kind: `search-${endpoint}`, total: res.data.total_count, count: items.length, results: items.map(pick) };
}

// ---- Issues / PRs (read) -------------------------------------------------
async function listIssues(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const qs = new URLSearchParams({ state: String(a.state || 'open'), per_page: String(Math.min(100, Number(a.limit) || 20)) });
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/issues?${qs}`, { publicOnly: true, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  return { ok: true, kind: 'issues', repo: r.full, issues: (res.data || []).filter((d) => !d.pull_request).map((d) => ({ number: d.number, title: d.title, state: d.state, author: (d.user && d.user.login) || null, labels: (d.labels || []).map((l) => l.name), htmlUrl: d.html_url, createdAt: d.created_at })) };
}

async function listPRs(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const qs = new URLSearchParams({ state: String(a.state || 'open'), per_page: String(Math.min(100, Number(a.limit) || 20)) });
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/pulls?${qs}`, { publicOnly: true, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  return { ok: true, kind: 'prs', repo: r.full, prs: (res.data || []).map((d) => ({ number: d.number, title: d.title, state: d.state, author: (d.user && d.user.login) || null, head: (d.head && d.head.ref) || null, base: (d.base && d.base.ref) || null, mergeable: d.mergeable ?? null, htmlUrl: d.html_url, createdAt: d.created_at })) };
}

// ---- Actions / Pages / releases (read) -----------------------------------
async function listRuns(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const qs = new URLSearchParams({ per_page: String(Math.min(100, Number(a.limit) || 10)) });
  if (a.branch) qs.set('branch', String(a.branch));
  if (a.status) qs.set('status', String(a.status));
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/actions/runs?${qs}`, { ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  return { ok: true, kind: 'runs', repo: r.full, runs: ((res.data && res.data.workflow_runs) || []).map((w) => ({ id: w.id, name: w.name, status: w.status, conclusion: w.conclusion, branch: w.head_branch, sha: (w.head_sha || '').slice(0, 7), createdAt: w.created_at, htmlUrl: w.html_url })) };
}

async function getRun(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const id = String(a.runId || a.id || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی اجرای Actions را بده (run id).' };
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/actions/runs/${encodeURIComponent(id)}`, { ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  const w = res.data;
  return { ok: true, kind: 'run', repo: r.full, id: w.id, name: w.name, status: w.status, conclusion: w.conclusion, branch: w.head_branch, sha: w.head_sha, createdAt: w.created_at, htmlUrl: w.html_url };
}

async function pagesStatus(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/pages`, { ...(a || {}) }, fetchImpl);
  if (!res.ok) return { ...res, note: 'Pages فعال نیست یا در دسترس نیست — این به‌تنهایی به معنی خرابی پوش نیست؛ اثبات پوش فقط با blob-path است (درس L4).' };
  const d = res.data;
  return { ok: true, kind: 'pages', repo: r.full, url: d.html_url || null, status: d.status || null, source: d.source || null, note: 'وضعیت Pages ممکن است دقایقی عقب‌تر از آخرین کامیت باشد — برای تایید پوش، blob را با SHA از API بخوان.' };
}

async function listReleases(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/releases?per_page=${Math.min(100, Number(a.limit) || 10)}`, { publicOnly: true, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  return { ok: true, kind: 'releases', repo: r.full, releases: (res.data || []).map((d) => ({ id: d.id, tag: d.tag_name, name: d.name || null, draft: !!d.draft, prerelease: !!d.prerelease, createdAt: d.created_at, htmlUrl: d.html_url })) };
}

// ---- Writes (all approval-gated) ----------------------------------------
// Each returns a proposal when !confirmed, and executes + verifies
// when confirmed=true. Nothing here runs on a bare request.

async function createRepo(a, fetchImpl) {
  const name = String(a.name || a.repo || '').trim();
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(name)) return { ok: false, error: 'نام مخزن را بگو (حروف/عدد/نقطه/خط تیره/زیرخط، مثلاً my-site).' };
  const priv = a.private !== false;
  const desc = String(a.description || '').slice(0, 350);
  const g = gate('create-repo', {
    title: `ساخت مخزن «${name}» (${priv ? 'خصوصی' : 'عمومی'})`,
    repo: name, private: priv, description: desc || null, autoInit: !!a.autoInit,
    warning: 'ساختن مخزن برگشت‌پذیر نیست مگر با حذف دستی — نام را چک کن.',
  }, a);
  if (g) return g;
  const res = await ghCall('/user/repos', { method: 'POST', body: { name, private: priv, description: desc || undefined, auto_init: !!a.autoInit }, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  const d = res.data;
  return { ok: true, ...writeProof('repo-created', { repo: d.full_name, htmlUrl: d.html_url, defaultBranch: d.default_branch, private: !!d.private }), evidence: `POST /user/repos -> HTTP ${res.status}, full_name=${d.full_name}` };
}

async function createBranch(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const b = needBranch(a); if (!b.ok) return b;
  const from = String(a.from || a.base || 'main').trim();
  const g = gate('create-branch', { title: `ساخت شاخه‌ی «${b.branch}» در ${r.full} از «${from}»`, repo: r.full, branch: b.branch, from }, a);
  if (g) return g;
  const ref = await ghCall(`/repos/${r.owner}/${r.repo}/git/ref/heads/${encodeURIComponent(from)}`, { ...(a || {}) }, fetchImpl);
  if (!ref.ok) return { ...ref, error: ref.error || `شاخه‌ی مبدا «${from}» پیدا نشد.` };
  const sha = ref.data.object && ref.data.object.sha;
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/git/refs`, { method: 'POST', body: { ref: `refs/heads/${b.branch}`, sha }, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  return { ok: true, ...writeProof('branch-created', { repo: r.full, branch: b.branch, sha }), evidence: `POST /git/refs -> HTTP ${res.status}, ref=refs/heads/${b.branch} sha=${sha}` };
}

async function createIssue(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const title = String(a.title || '').trim();
  if (!title) return { ok: false, error: 'عنوان ایشو را بگو.' };
  const body = String(a.body || a.text || '').slice(0, 65536);
  const labels = Array.isArray(a.labels) ? a.labels.map(String).slice(0, 10) : [];
  const g = gate('create-issue', { title: `ساخت ایشو در ${r.full}: «${title}»`, repo: r.full, issueTitle: title, body: body || null, labels }, a);
  if (g) return g;
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/issues`, { method: 'POST', body: { title, body: body || undefined, labels: labels.length ? labels : undefined }, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  return { ok: true, ...writeProof('issue-created', { repo: r.full, number: res.data.number, htmlUrl: res.data.html_url }), evidence: `POST /issues -> HTTP ${res.status}, number=${res.data.number}` };
}

async function createPR(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const title = String(a.title || '').trim();
  const head = String(a.head || a.from || '').trim();
  const base = String(a.base || a.to || 'main').trim();
  if (!title || !head) return { ok: false, error: 'عنوان و شاخه‌ی مبدا (head) پول‌ریکوئست را بگو.' };
  const body = String(a.body || a.text || '').slice(0, 65536);
  const g = gate('create-pr', { title: `ساخت پول‌ریکوئست در ${r.full}: «${title}» (${head} → ${base})`, repo: r.full, prTitle: title, head, base, body: body || null }, a);
  if (g) return g;
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/pulls`, { method: 'POST', body: { title, head, base, body: body || undefined }, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  return { ok: true, ...writeProof('pr-created', { repo: r.full, number: res.data.number, htmlUrl: res.data.html_url, mergeable: res.data.mergeable ?? null }), evidence: `POST /pulls -> HTTP ${res.status}, number=${res.data.number}` };
}

async function rerunWorkflow(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const id = String(a.runId || a.id || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی اجرای Actions را بده (run id).' };
  const g = gate('rerun-workflow', { title: `اجرای دوباره‌ی Actions run #${id} در ${r.full}`, repo: r.full, runId: id }, a);
  if (g) return g;
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/actions/runs/${encodeURIComponent(id)}/rerun`, { method: 'POST', ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  return { ok: true, ...writeProof('run-rerun', { repo: r.full, runId: id }), evidence: `POST /actions/runs/${id}/rerun -> HTTP ${res.status}` };
}

async function createRelease(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const tag = String(a.tag || '').trim();
  if (!tag) return { ok: false, error: 'برچسب نسخه (tag) را بگو (مثلاً v1.0.0).' };
  const name = String(a.name || a.title || tag).trim();
  const body = String(a.body || a.text || '').slice(0, 65536);
  const g = gate('create-release', { title: `ساخت ریلیز «${tag}» در ${r.full}`, repo: r.full, tag, name, draft: !!a.draft, prerelease: !!a.prerelease }, a);
  if (g) return g;
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/releases`, { method: 'POST', body: { tag_name: tag, name, body: body || undefined, draft: !!a.draft, prerelease: !!a.prerelease }, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  return { ok: true, ...writeProof('release-created', { repo: r.full, id: res.data.id, tag: res.data.tag_name, htmlUrl: res.data.html_url }), evidence: `POST /releases -> HTTP ${res.status}, tag=${res.data.tag_name}` };
}

// ---- pushFiles: partial-tree upload + blob-path verification -------------
// files: [{ path, content }] — content is exact text (or base64 when
// encoding:'base64'). ONLY these entries are posted, with base_tree
// set to the branch head's tree (lesson L3 — never the full tree).
// Proof: the new commit SHA + a GET of every new blob by SHA from
// the API (lesson L4). Pages is never consulted as proof.
// Paths are uploaded exactly as named (lesson L5) — never guessed.
async function pushFiles(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const b = needBranch(a); if (!b.ok) return b;
  const files = Array.isArray(a.files) ? a.files : [];
  const valid = files.filter((f) => f && typeof f.path === 'string' && f.path.trim() && typeof f.content === 'string');
  if (!valid.length) return { ok: false, error: 'فایل‌ها را بده: files=[{path, content}] — دست‌کم یک فایل با مسیر و محتوای دقیق.' };
  const message = String(a.message || `update ${valid.length} file(s)`).slice(0, 500);
  const g = gate('push-files', {
    title: `پوش ${valid.length} فایل به ${r.full}@${b.branch}`,
    repo: r.full, branch: b.branch, message,
    files: valid.map((f) => f.path),
    note: 'فقط همین فایل‌ها با base_tree آپلود می‌شوند؛ بقیه‌ی درخت دست نمی‌خورد (درس L3). اثبات پوش: SHA کامیت + خواندن دوباره‌ی بلاب‌ها از API.',
  }, a);
  if (g) return g;
  const steps = [];
  // 1. Branch head.
  const ref = await ghCall(`/repos/${r.owner}/${r.repo}/git/ref/heads/${encodeURIComponent(b.branch)}`, { ...(a || {}) }, fetchImpl);
  if (!ref.ok) return { ...ref, error: ref.error || `شاخه‌ی «${b.branch}» پیدا نشد.` };
  const headSha = ref.data.object.sha;
  steps.push({ step: 'head', sha: headSha });
  // 2. Head commit -> base tree.
  const commit = await ghCall(`/repos/${r.owner}/${r.repo}/git/commits/${headSha}`, { ...(a || {}) }, fetchImpl);
  if (!commit.ok) return commit;
  const baseTree = commit.data.tree.sha;
  steps.push({ step: 'base-tree', sha: baseTree });
  // 3. Create one blob per file (exact bytes; base64 when given).
  const treeEntries = [];
  const blobShas = [];
  for (const f of valid) {
    const encoding = f.encoding === 'base64' ? 'base64' : 'utf-8';
    const blob = await ghCall(`/repos/${r.owner}/${r.repo}/git/blobs`, { method: 'POST', body: { content: f.content, encoding }, ...(a || {}) }, fetchImpl);
    if (!blob.ok) return { ...blob, error: blob.error || `ساخت بلاب برای «${f.path}» نشد.`, steps };
    treeEntries.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.data.sha });
    blobShas.push({ path: f.path, sha: blob.data.sha });
    steps.push({ step: 'blob', path: f.path, sha: blob.data.sha });
  }
  // 4. Partial tree: ONLY changed entries + base_tree (lesson L3).
  const tree = await ghCall(`/repos/${r.owner}/${r.repo}/git/trees`, { method: 'POST', body: { base_tree: baseTree, tree: treeEntries }, ...(a || {}) }, fetchImpl);
  if (!tree.ok) return { ...tree, error: tree.error || 'ساخت درخت نشد.', steps };
  steps.push({ step: 'tree', sha: tree.data.sha });
  // 5. Commit.
  const newCommit = await ghCall(`/repos/${r.owner}/${r.repo}/git/commits`, { method: 'POST', body: { message, tree: tree.data.sha, parents: [headSha] }, ...(a || {}) }, fetchImpl);
  if (!newCommit.ok) return { ...newCommit, error: newCommit.error || 'ساخت کامیت نشد.', steps };
  const commitSha = newCommit.data.sha;
  steps.push({ step: 'commit', sha: commitSha });
  // 6. Move the branch ref.
  const upd = await ghCall(`/repos/${r.owner}/${r.repo}/git/refs/heads/${encodeURIComponent(b.branch)}`, { method: 'PATCH', body: { sha: commitSha, force: false }, ...(a || {}) }, fetchImpl);
  if (!upd.ok) return { ...upd, error: upd.error || 'به‌روزرسانی شاخه نشد — کامیت ساخته شد ولی ref جابه‌جا نشد؛ دوباره چک کن.', steps, commitSha };
  steps.push({ step: 'ref', sha: commitSha });
  // 7. PROOF (lesson L4): read every new blob back by SHA from the API.
  const verified = [];
  for (const bs of blobShas) {
    const v = await verifyBlob({ repo: r.full, sha: bs.sha }, fetchImpl);
    verified.push({ path: bs.path, sha: bs.sha, verified: !!(v.ok && v.verified) });
    if (!v.ok || !v.verified) {
      return { ok: false, error: `پوش انجام شد (کامیت ${commitSha.slice(0, 7)}) ولی تایید بلاب «${bs.path}» از API نشد — پوش را «انجام‌شده» اعلام نمی‌کنم تا تایید شود.`, commitSha, steps, verified };
    }
  }
  return {
    ok: true,
    ...writeProof('pushed', { repo: r.full, branch: b.branch, commitSha, shortSha: commitSha.slice(0, 7), files: valid.map((f) => f.path), headBefore: headSha }),
    steps, verified,
    evidence: `push ${r.full}@${b.branch}: head ${headSha.slice(0, 7)} -> commit ${commitSha.slice(0, 7)}; ${verified.length}/${verified.length} blob(s) re-read by SHA from the API and matched`,
  };
}

// Single-file create/update via the contents API (simpler than a
// tree push for one file). Also approval-gated, also blob-verified.
async function upsertFile(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const b = needBranch(a); if (!b.ok) return b;
  const filePath = String(a.path || a.file || '').trim().replace(/^\/+/, '');
  const content = String(a.content ?? '');
  if (!filePath || !content) return { ok: false, error: 'مسیر فایل و محتوایش را بده (path + content).' };
  const message = String(a.message || `update ${filePath}`).slice(0, 500);
  const g = gate('upsert-file', { title: `نوشتن «${filePath}» در ${r.full}@${b.branch}`, repo: r.full, branch: b.branch, path: filePath, message }, a);
  if (g) return g;
  const encoded = Buffer.from(content, 'utf8').toString('base64');
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/contents/${filePath.split('/').map(encodeURIComponent).join('/')}`, { method: 'PUT', body: { message, content: encoded, branch: b.branch, sha: a.sha || undefined }, ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  const sha = res.data.content && res.data.content.sha;
  const v = sha ? await verifyBlob({ repo: r.full, sha }, fetchImpl) : null;
  return {
    ok: true,
    ...writeProof('file-written', { repo: r.full, branch: b.branch, path: filePath, sha, commitSha: res.data.commit && res.data.commit.sha }),
    verified: !!(v && v.ok && v.verified),
    evidence: `PUT /contents/${filePath} -> HTTP ${res.status}, sha=${sha}; blob re-read from API: verified=${!!(v && v.ok && v.verified)}`,
  };
}

// ---- Secrets (repo) -----------------------------------------------------
// GitHub repo secrets must be encrypted with the repo's public key
// (libsodium sealed box) — there is no plain-text endpoint. This
// client does NOT bundle a crypto implementation for that; it uses
// the `gh` CLI when present (gh handles the encryption), and refuses
// honestly when it is not. The VALUE is passed as a single argv
// element via execFile (never a shell string, never logged).
function ghSecretSet(a) {
  return new Promise((resolve) => {
    const r = needRepo(a); if (!r.ok) return resolve(r);
    const name = String(a.name || '').trim();
    const value = String(a.value ?? '');
    if (!/^[A-Z0-9_]{1,64}$/.test(name)) return resolve({ ok: false, error: 'نام سکرت را بگو (حروف بزرگ/عدد/زیرخط، مثلاً API_TOKEN).' });
    if (!value) return resolve({ ok: false, error: 'مقدار سکرت را بده — مقدار در چت عمومی نمی‌آید؛ فقط از چت خصوصی یا جریان امن رازها.' });
    const g = gate('set-secret', { title: `گذاشتن سکرت «${name}» در ${r.full}`, repo: r.full, secretName: name, note: 'مقدار سکرت هیچ‌جا نوشته/لاگ نمی‌شود؛ فقط با gh CLI رمز می‌شود و می‌رود.' }, a);
    if (g) return resolve(g);
    execFile('gh', ['secret', 'set', name, '--repo', r.full, '--body', value], { timeout: 30000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const code = String((err && err.code) || '');
        if (code === 'ENOENT') return resolve({ ok: false, error: 'ابزار gh نصب نیست — سکرت را نمی‌توانم رمز کنم (گیت‌هاب سکرت خام قبول نمی‌کند). در کداسپیس نصبش کن: sudo apt install gh && gh auth login — توکن را خودت می‌دهی، نه در چت.' });
        return resolve({ ok: false, error: `گذاشتن سکرت نشد: ${String(stderr || err.message).slice(0, 250)}` });
      }
      return resolve({ ok: true, ...writeProof('secret-set', { repo: r.full, secretName: name }), evidence: `gh secret set ${name} --repo ${r.full} -> exit 0` });
    });
  });
}

// List secret NAMES only (values are never retrievable via the API).
async function listSecrets(a, fetchImpl) {
  const r = needRepo(a); if (!r.ok) return r;
  const res = await ghCall(`/repos/${r.owner}/${r.repo}/actions/secrets?per_page=100`, { ...(a || {}) }, fetchImpl);
  if (!res.ok) return res;
  return { ok: true, kind: 'secrets', repo: r.full, total: res.data.total_count, names: (res.data.secrets || []).map((s) => ({ name: s.name, updatedAt: s.updated_at })) };
}

// ---- curl fallback (lessons L1/L2) --------------------------------------
// Build a curl command for the same call — for the shell, when fetch
// is unavailable. Large bodies go to a temp file (curl -d @file),
// never as a -d argument (lesson L2); never urllib (lesson L1).
// The token is NOT embedded in the returned command: the caller
// supplies it via $GITHUB_TOKEN at run time.
function curlCommand(pathSuffix, opts) {
  const method = (opts && opts.method) || 'GET';
  const lines = [`curl -s -H "Accept: application/vnd.github+json" -H "Authorization: Bearer $GITHUB_TOKEN" -H "User-Agent: ${UA}"`];
  if (method !== 'GET') lines.push(`  -X ${method}`);
  let bodyFile = null;
  if (opts && opts.body !== undefined) {
    bodyFile = path.join(os.tmpdir(), `gh-body-${Date.now()}.json`);
    try { fs.writeFileSync(bodyFile, JSON.stringify(opts.body), { mode: 0o600 }); } catch { bodyFile = null; }
    if (bodyFile) lines.push(`  -H "Content-Type: application/json" -d @${bodyFile}`);
  }
  lines.push(`  "${API_BASE}${pathSuffix}"`);
  return { ok: true, command: lines.join(' \\\n'), bodyFile, note: 'توکن در دستور نیست — موقع اجرا GITHUB_TOKEN را export کن. بدنه‌ی بزرگ در فایل موقت است (درس L2)، نه در آرگومان -d.' };
}

// ---- Dispatch -----------------------------------------------------------
// One entry point for skills.js. `action` picks the op; reads need
// no approval, writes propose-then-run (see gate()).
const ACTIONS = {
  'token-status': (a, f) => Promise.resolve(tokenStatus(a)),
  'login': verifyLogin,
  'verify-login': verifyLogin,
  'signup-prep': signupPrep,
  'signup-code': signupCode,
  'repo': getRepo,
  'get-repo': getRepo,
  'repos': listRepos,
  'list-repos': listRepos,
  'branches': listBranches,
  'commits': listCommits,
  'file': getFile,
  'get-file': getFile,
  'verify-blob': verifyBlob,
  'search': search,
  'issues': listIssues,
  'prs': listPRs,
  'runs': listRuns,
  'run': getRun,
  'pages': pagesStatus,
  'releases': listReleases,
  'create-repo': createRepo,
  'create-branch': createBranch,
  'create-issue': createIssue,
  'create-pr': createPR,
  'rerun': rerunWorkflow,
  'rerun-workflow': rerunWorkflow,
  'create-release': createRelease,
  'push': pushFiles,
  'push-files': pushFiles,
  'upsert-file': upsertFile,
  'set-secret': (a) => ghSecretSet(a),
  'list-secrets': listSecrets,
  'curl': (a) => Promise.resolve(curlCommand(String(a.path || '/user'), a)),
};

async function githubAction(action, args, fetchImpl) {
  const key = String(action || '').toLowerCase().replace(/_/g, '-');
  const fn = ACTIONS[key];
  if (!fn) {
    return { ok: false, error: `عمل گیت‌هاب «${action}» را نمی‌شناسم. عمل‌ها: ${Object.keys(ACTIONS).sort().join(', ')}.` };
  }
  return fn(args || {}, fetchImpl);
}

module.exports = {
  API_BASE, TOKEN_LABELS, TOKEN_HOWTO,
  resolveToken, tokenStatus, forgetToken, readTokenFromStore,
  diagnoseError, ghCall, gate,
  verifyLogin, signupPrep, signupCode,
  getRepo, listRepos, listBranches, listCommits, getFile, verifyBlob,
  search, listIssues, listPRs, listRuns, getRun, pagesStatus, listReleases,
  createRepo, createBranch, createIssue, createPR, rerunWorkflow,
  createRelease, pushFiles, upsertFile, ghSecretSet, listSecrets,
  curlCommand, githubAction, ACTIONS,
};
