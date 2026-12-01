// deploy-platforms.js — Mini-Hermes v6.3 DEPLOY-PLATFORMS section.
//
// Real REST/GraphQL clients for the deploy platforms Alireza ordered
// 2026-12-02 00:21 (Vercel, Netlify, Supabase, Railway, Render, Fly.io,
// Heroku — "ورسل نتلیفای سوپابیس و دیگر ابزار های مشابه هم بتونه اجرا
// کنه"). No SDKs, no extra dependencies: node built-ins only, every
// function takes an injectable fetch.
//
// TOKENS — the rule, no exceptions:
// - A token comes ONLY from process.env (first) or from the caller's
//   opts.token (second: the bot-DM credential intake — credential.js /
//   secrets.js — consumed once by the caller and passed in for this one
//   run). This module never reads a secrets file, never asks the user
//   for a token in chat, and never prints, logs, or returns a token
//   value. A missing token returns { ok:false, missingToken:true } that
//   names the exact env var and the intake label — never a faked deploy.
// - Env vars: VERCEL_TOKEN, NETLIFY_TOKEN (+ NETLIFY_ACCOUNT_ID for env
//   vars), SUPABASE_ACCESS_TOKEN (Management API; the per-project data
//   API in cloud.js uses SUPABASE_URL + SUPABASE_ANON_KEY /
//   SUPABASE_SERVICE_ROLE_KEY), RAILWAY_TOKEN, RENDER_API_KEY (+
//   RENDER_OWNER_ID), FLY_API_TOKEN, HEROKU_API_KEY.
//
// APPROVAL GATE: every function that creates, changes, deletes, or
// spends anything takes opts.confirm. Without it the function does NOT
// call the API — it returns { ok:false, needsConfirm:true, proposal }
// describing exactly what would happen. Read-only functions (list/get/
// status/logs) need no approval. The approval is consumed once by the
// caller (buttons.js تایید / لغو); this module never re-uses one.
//
// HONESTY RULE: a deploy is reported as deployed ONLY when the platform
// API answered with a deployment object AND verifyLiveUrl() fetched the
// live URL and got a real HTTP response. Anything else is reported as
// exactly what happened (queued / building / failed with the platform's
// own error). diagnoseDeployError() parses the platform's own build
// log; it never invents a cause — when the log is unavailable it says
// so and names where to read it.
//
// API shapes verified 2026-12-02 against the platforms' own docs and
// public references (see skills/deploy-platforms.md for the source list):
// Vercel REST api.vercel.com (v6/v9/v10/v13), Netlify REST
// api.netlify.com/api/v1, Supabase Management API api.supabase.com/v1,
// Railway GraphQL backboard.railway.com/graphql/v2, Render REST
// api.render.com/v1, Fly.io Machines API api.machines.dev/v1 +
// api.fly.io/graphql, Heroku Platform API v3 api.heroku.com.
// Live deploys were NOT run here — they need his token and are verified
// at deploy time. What IS verified here: node --check, construction +
// every error path with stubbed fetch (missing token = plain refusal,
// no HTTP call), and the CLI --version probe in /tmp (see report).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const TIMEOUT_MS = 30000;

// ---------------------------------------------------------------------------
// Platform registry — one entry per platform. env: the env var that holds
// the token. label: the credential-intake label (credential.js /
// secrets.js) the bot-DM flow uses for that token. free: the honest
// free-tier position, stated in the skill file too.
// ---------------------------------------------------------------------------
const PLATFORMS = {
  vercel: {
    key: 'vercel', name: 'Vercel', env: 'VERCEL_TOKEN', label: 'VERCEL_TOKEN',
    tokenUrl: 'vercel.com/account/tokens',
    free: 'Hobby رایگان: دامنه‌ی vercel.app، دیپلوی نامحدود، ۱۰۰ گیگ پهنای باند/ماه.',
    base: 'https://api.vercel.com',
  },
  netlify: {
    key: 'netlify', name: 'Netlify', env: 'NETLIFY_TOKEN', label: 'NETLIFY_TOKEN',
    tokenUrl: 'app.netlify.com/user/applications (Personal access tokens)',
    free: 'Starter رایگان: دامنه‌ی netlify.app، ۱۰۰ گیگ پهنای باند/ماه، ۳۰۰ دقیقه بیلد/ماه.',
    base: 'https://api.netlify.com/api/v1',
  },
  supabase: {
    key: 'supabase', name: 'Supabase', env: 'SUPABASE_ACCESS_TOKEN', label: 'SUPABASE_ACCESS_TOKEN',
    tokenUrl: 'supabase.com/dashboard/account/tokens (Personal Access Token, با پیشوند sbp_)',
    free: 'Free: یک پروژه‌ی Postgres رایگان، ۵۰۰ مگابایت دیتابیس، ۱ گیگابایت Storage، ۵۰ هزار کاربر ماهانه.',
    base: 'https://api.supabase.com/v1',
  },
  railway: {
    key: 'railway', name: 'Railway', env: 'RAILWAY_TOKEN', label: 'RAILWAY_TOKEN',
    tokenUrl: 'railway.app/account/tokens (توکن سطح حساب)',
    free: 'Trial با ۵ دلار اعتبار؛ بعد از آن Pay-as-you-go — سطح رایگان دائمی ندارد. هر پروژه‌ی جدید حداکثر ۱ پروژه در ۳۰ ثانیه.',
    base: 'https://backboard.railway.com/graphql/v2',
  },
  render: {
    key: 'render', name: 'Render', env: 'RENDER_API_KEY', label: 'RENDER_API_KEY',
    tokenUrl: 'dashboard.render.com → Account Settings → API Keys',
    free: 'Static Site رایگان؛ وب‌سرویس رایگان از طریق API ساخته نمی‌شود (فقط داشبورد) و وب‌سرویس پولی از ۷ دلار/ماه. وب‌سرویس Free بعد از بی‌کاری خاموش می‌شود.',
    base: 'https://api.render.com/v1',
  },
  fly: {
    key: 'fly', name: 'Fly.io', env: 'FLY_API_TOKEN', label: 'FLY_API_TOKEN',
    tokenUrl: 'fly.io/dashboard → Tokens (یا `fly tokens create`)',
    free: 'سطح رایگان: ۳ ماشین shared-cpu کوچک، ۱۶۰ گیگ پهنای باند، ۳ گیگابایت Volume — با کارت اعتباری فعال می‌شود و هزینه‌ی اضافه ممکن است.',
    base: 'https://api.machines.dev/v1',
  },
  heroku: {
    key: 'heroku', name: 'Heroku', env: 'HEROKU_API_KEY', label: 'HEROKU_API_KEY',
    tokenUrl: 'dashboard.heroku.com/account → API Key (نیاز به کارت اعتباری تاییدشده دارد)',
    free: 'از نوامبر ۲۰۲۲ سطح رایگان ندارد — ارزان‌ترین Dyno (Eco) ۵ دلار/ماه؛ Postgres از حدود ۵ دلار/ماه. بدون کارت، هیچ کاری نمی‌شود کرد.',
    base: 'https://api.heroku.com',
  },
};

function platformInfo(key) {
  const p = PLATFORMS[String(key || '').toLowerCase()];
  if (!p) return null;
  return { key: p.key, name: p.name, env: p.env, label: p.label, tokenUrl: p.tokenUrl, free: p.free };
}

function listPlatforms() {
  return Object.values(PLATFORMS).map((p) => ({ key: p.key, name: p.name, env: p.env, free: p.free }));
}

// Token resolution: env first, caller-passed transient token second.
// NEVER logs or returns the value. A missing token names exactly what
// is missing and where it goes.
function tokenFor(key, opts = {}) {
  const p = PLATFORMS[String(key || '').toLowerCase()];
  if (!p) return { ok: false, error: `پلتفرم «${key}» شناخته‌شده نیست.` };
  const fromEnv = (process.env[p.env] || '').trim();
  if (fromEnv) return { ok: true, token: fromEnv, source: 'env' };
  const passed = typeof opts.token === 'string' ? opts.token.trim() : '';
  if (passed) return { ok: true, token: passed, source: 'intake' };
  return {
    ok: false, missingToken: true, platform: p.key,
    error: `توکن ${p.name} تنظیم نشده — متغیر ${p.env} را در محیط بگذار، یا توکن را از طریق ورود امن ربات بفرست (برچسب «${p.label}»). توکن را از ${p.tokenUrl} بگیر.`,
  };
}

function missingTokenError(key) {
  return tokenFor(key, {});
}

// Approval gate for mutating calls. Returns null when confirmed,
// otherwise the needsConfirm refusal (no API call has happened).
function requireConfirm(opts, proposal) {
  if (opts && opts.confirm === true) return null;
  return { ok: false, needsConfirm: true, proposal, error: 'این کار تایید تو را می‌خواهد — پیشنهاد بالا را ببین و با تایید / لغو جواب بده.' };
}

// ---------------------------------------------------------------------------
// Generic HTTP call (injectable fetch, timeout, JSON-or-text body).
// The token is passed in the header only; it is never logged.
// ---------------------------------------------------------------------------
async function apiCall(url, fetchImpl, opts = {}) {
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || TIMEOUT_MS);
  let res;
  try {
    res = await run(url, {
      method: opts.method || 'GET',
      headers: { 'user-agent': UA, ...(opts.headers || {}) },
      body: opts.body !== undefined
        ? (typeof opts.body === 'string' || Buffer.isBuffer(opts.body) ? opts.body : JSON.stringify(opts.body))
        : undefined,
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `ارتباط برقرار نشد: ${String(err.message || err).slice(0, 120)}` };
  }
  clearTimeout(timer);
  const text = await res.text().catch(() => '');
  let j = null;
  try { j = text ? JSON.parse(text) : null; } catch { j = null; }
  if (!res.ok) {
    const msg = (j && ((j.error && (j.error.message || j.error.code)) || j.message || j.error || j.errors))
      || text.slice(0, 200) || `HTTP ${res.status}`;
    return { ok: false, status: res.status, error: `HTTP ${res.status}: ${String(typeof msg === 'string' ? msg : JSON.stringify(msg)).slice(0, 300)}`, body: j || text };
  }
  return { ok: true, status: res.status, json: j, text };
}

function bearer(token) {
  return { authorization: `Bearer ${token}` };
}

// Poll helper: fn() must return { ok, done, failed, value }.
async function pollUntil(fn, { intervalMs = 5000, timeoutMs = 600000, onProgress } = {}) {
  const started = Date.now();
  for (;;) {
    const r = await fn();
    if (!r.ok) return r;
    if (r.done) return { ok: true, value: r.value, waitedMs: Date.now() - started };
    if (r.failed) return { ok: false, error: r.error || 'دیپلوی ناموفق شد.', value: r.value };
    if (Date.now() - started > timeoutMs) return { ok: false, timeout: true, error: `بعد از ${Math.round(timeoutMs / 1000)} ثانیه هنوز آماده نشد؛ با وضعیت فعلی برگشتم.`, value: r.value };
    if (typeof onProgress === 'function') { try { onProgress(r.value); } catch { /* ignore */ } }
    await new Promise((res) => setTimeout(res, intervalMs));
  }
}

// Deploy proof: fetch the live URL and report the real HTTP status.
// A deploy is "live" only when this returns ok:true.
async function verifyLiveUrl(url, fetchImpl) {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) return { ok: false, error: `آدرس زنده درست نیست: «${u}».` };
  const started = Date.now();
  const r = await apiCall(u, fetchImpl, { timeoutMs: 20000, headers: { accept: 'text/html,*/*' } });
  if (!r.ok) return { ok: false, live: false, url: u, error: `آدرس زنده جواب نداد: ${r.error}`, ms: Date.now() - started };
  return { ok: true, live: true, url: u, status: r.status, ms: Date.now() - started };
}

// ---------------------------------------------------------------------------
// Vercel — REST api.vercel.com
// Docs: vercel.com/docs/rest-api/reference/endpoints
// ---------------------------------------------------------------------------
async function vercelListProjects(fetchImpl, opts = {}) {
  const t = tokenFor('vercel', opts);
  if (!t.ok) return t;
  const r = await apiCall(`${PLATFORMS.vercel.base}/v9/projects?limit=20`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const projects = Array.isArray(r.json && r.json.projects) ? r.json.projects : [];
  return { ok: true, source: 'Vercel API', count: projects.length, projects: projects.map((p) => ({ id: p.id, name: p.name, framework: p.framework || null, updatedAt: p.updatedAt })) };
}

async function vercelListDeployments(fetchImpl, opts = {}) {
  const t = tokenFor('vercel', opts);
  if (!t.ok) return t;
  const q = new URLSearchParams({ limit: String(opts.limit || 10) });
  if (opts.projectId) q.set('projectId', String(opts.projectId));
  if (opts.state) q.set('state', String(opts.state));
  const r = await apiCall(`${PLATFORMS.vercel.base}/v6/deployments?${q}`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const deps = Array.isArray(r.json && r.json.deployments) ? r.json.deployments : [];
  return { ok: true, source: 'Vercel API', count: deps.length, deployments: deps.map((d) => ({ id: d.uid, url: d.url ? `https://${d.url}` : null, name: d.name, state: d.state, readyState: d.readyState, createdAt: d.createdAt, target: d.target || null })) };
}

async function vercelGetDeployment(id, fetchImpl, opts = {}) {
  const t = tokenFor('vercel', opts);
  if (!t.ok) return t;
  const d = String(id || '').trim();
  if (!d) return { ok: false, error: 'شناسه‌ی دیپلوی را بده.' };
  const r = await apiCall(`${PLATFORMS.vercel.base}/v13/deployments/${encodeURIComponent(d)}`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const j = r.json || {};
  return { ok: true, source: 'Vercel API', deployment: { id: j.uid, url: j.url ? `https://${j.url}` : null, name: j.name, state: j.state, readyState: j.readyState, createdAt: j.createdAt, target: j.target || null, inspectorUrl: j.inspectorUrl || null } };
}

async function vercelDeploymentLogs(id, fetchImpl, opts = {}) {
  const t = tokenFor('vercel', opts);
  if (!t.ok) return t;
  const d = String(id || '').trim();
  if (!d) return { ok: false, error: 'شناسه‌ی دیپلوی را بده.' };
  const r = await apiCall(`${PLATFORMS.vercel.base}/v2/deployments/${encodeURIComponent(d)}/events?limit=${opts.limit || 100}`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const events = Array.isArray(r.json) ? r.json : [];
  const lines = events.map((e) => String(e.text || e.payload && e.payload.text || '')).filter(Boolean);
  return { ok: true, source: 'Vercel API', deploymentId: d, events: events.length, log: lines.slice(-80).join('\n') };
}

// Create a deployment. Two routes: (a) gitSource — the project is already
// connected to a Git repo; Vercel builds from the repo. (b) files — small
// TEXT files inlined in the request (data = raw file text). Binary files
// and anything over the inline cap are refused honestly: use gitSource or
// the vercel CLI (`vercel deploy`) for those.
const VERCEL_INLINE_MAX_TOTAL = 2 * 1024 * 1024;
async function vercelCreateDeployment(args, fetchImpl, opts = {}) {
  const t = tokenFor('vercel', opts);
  if (!t.ok) return t;
  const name = String(args.name || args.project || '').trim();
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(name)) return { ok: false, error: 'نام پروژه درست نیست (حروف کوچک انگلیسی، عدد و خط تیره؛ با حرف یا عدد شروع شود).' };
  const gate = requireConfirm(opts, { platform: 'vercel', action: 'create-deployment', project: name, target: args.target || 'production', via: args.gitSource ? `git ${args.gitSource.repo}@${args.gitSource.ref || 'main'}` : `${(args.files || []).length} فایل` });
  if (gate) return gate;
  const body = { name, target: args.target || 'production' };
  if (args.projectId) body.project = args.projectId;
  if (args.gitSource) {
    body.gitSource = { type: args.gitSource.type || 'github', repo: args.gitSource.repo, ref: args.gitSource.ref || 'main' };
  } else if (Array.isArray(args.files) && args.files.length) {
    let total = 0;
    const files = [];
    for (const f of args.files) {
      const data = String(f.data ?? '');
      total += Buffer.byteLength(data);
      if (Buffer.byteLength(data) > 1024 * 1024) return { ok: false, error: `فایل «${f.file}» بزرگ‌تر از ۱ مگابایت است؛ فایل‌های بزرگ را نمی‌شود این‌لاین فرستاد — از gitSource یا ` + '`vercel deploy` استفاده کن.' };
      files.push({ file: String(f.file), data });
    }
    if (total > VERCEL_INLINE_MAX_TOTAL) return { ok: false, error: `حجم کل فایل‌ها ${Math.round(total / 1024)} کیلوبایت است؛ سقف این‌لاین ۲ مگابایت است — از gitSource یا \`vercel deploy\` استفاده کن.` };
    body.files = files;
    body.projectSettings = { framework: args.framework === undefined ? null : args.framework };
  } else {
    return { ok: false, error: 'برای دیپلوی یا gitSource بده (repo + ref) یا files (فایل‌های متنی کوچک).' };
  }
  if (Array.isArray(args.env) && args.env.length) {
    body.environmentVariables = args.env.map((e) => ({ key: e.key, value: e.value, target: e.target || ['production', 'preview', 'development'] }));
  }
  const r = await apiCall(`${PLATFORMS.vercel.base}/v13/deployments`, fetchImpl, { method: 'POST', headers: { ...bearer(t.token), 'content-type': 'application/json' }, body });
  if (!r.ok) return r;
  const j = r.json || {};
  return { ok: true, source: 'Vercel API', deployment: { id: j.uid, url: j.url ? `https://${j.url}` : null, name: j.name, readyState: j.readyState, state: j.state }, note: 'دیپلوی ساخته شد؛ آماده‌شدن را با vercelWaitReady یا vercelGetDeployment دنبال کن — تا وقتی verifyLiveUrl روی آدرس زنده ۲۰۰ نداده، «دیپلوی شد» نمی‌گویم.' };
}

async function vercelWaitReady(id, fetchImpl, opts = {}) {
  const t = tokenFor('vercel', opts);
  if (!t.ok) return t;
  const d = String(id || '').trim();
  if (!d) return { ok: false, error: 'شناسه‌ی دیپلوی را بده.' };
  const got = await pollUntil(async () => {
    const cur = await vercelGetDeployment(d, fetchImpl, opts);
    if (!cur.ok) return cur;
    const st = cur.deployment.readyState;
    if (st === 'READY') return { ok: true, done: true, value: cur.deployment };
    if (st === 'ERROR' || st === 'CANCELED') return { ok: true, failed: true, error: `دیپلوی ${st === 'ERROR' ? 'خطا داد' : 'لغو شد'} — لاگ را با vercelDeploymentLogs بخوان.`, value: cur.deployment };
    return { ok: true, done: false, value: cur.deployment };
  }, { intervalMs: opts.intervalMs || 5000, timeoutMs: opts.timeoutMs || 600000, onProgress: opts.onProgress });
  if (!got.ok) return got;
  const live = got.value && got.value.url ? await verifyLiveUrl(got.value.url, fetchImpl) : null;
  return { ok: true, source: 'Vercel API', deployment: got.value, live: live || { live: false, error: 'آدرسی برای بررسی زنده نبود.' }, note: live && live.ok ? 'آدرس زنده جواب داد — دیپلوی واقعاً بالا است.' : 'دیپلوی READY شد ولی بررسی زنده موفق نبود؛ آدرس را خودت هم باز کن.' };
}

async function vercelSetEnvVar(projectId, key, value, fetchImpl, opts = {}) {
  const t = tokenFor('vercel', opts);
  if (!t.ok) return t;
  const pid = String(projectId || '').trim();
  if (!pid) return { ok: false, error: 'شناسه‌ی پروژه‌ی Vercel را بده.' };
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(key || ''))) return { ok: false, error: 'نام متغیر محیطی درست نیست.' };
  if (typeof value !== 'string' || !value) return { ok: false, error: 'مقدار متغیر را بده.' };
  const gate = requireConfirm(opts, { platform: 'vercel', action: 'set-env-var', projectId: pid, key, target: opts.target || ['production', 'preview', 'development'] });
  if (gate) return gate;
  const r = await apiCall(`${PLATFORMS.vercel.base}/v10/projects/${encodeURIComponent(pid)}/env`, fetchImpl, {
    method: 'POST',
    headers: { ...bearer(t.token), 'content-type': 'application/json' },
    body: { key, value, type: 'encrypted', target: opts.target || ['production', 'preview', 'development'] },
  });
  if (!r.ok) return r;
  return { ok: true, source: 'Vercel API', projectId: pid, key, note: 'متغیر ذخیره شد؛ روی دیپلوی‌های بعدی اثر می‌گذارد — برای اعمال روی نسخه‌ی فعلی باید دوباره دیپلوی کنی.' };
}

async function vercelDeleteDeployment(id, fetchImpl, opts = {}) {
  const t = tokenFor('vercel', opts);
  if (!t.ok) return t;
  const d = String(id || '').trim();
  if (!d) return { ok: false, error: 'شناسه‌ی دیپلوی را بده.' };
  const gate = requireConfirm(opts, { platform: 'vercel', action: 'delete-deployment', deploymentId: d });
  if (gate) return gate;
  const r = await apiCall(`${PLATFORMS.vercel.base}/v13/deployments/${encodeURIComponent(d)}`, fetchImpl, { method: 'DELETE', headers: bearer(t.token) });
  if (!r.ok) return r;
  return { ok: true, source: 'Vercel API', deleted: d };
}

module.exports = {
  PLATFORMS, platformInfo, listPlatforms, tokenFor, missingTokenError,
  verifyLiveUrl, pollUntil,
  vercelListProjects, vercelListDeployments, vercelGetDeployment,
  vercelDeploymentLogs, vercelCreateDeployment, vercelWaitReady,
  vercelSetEnvVar, vercelDeleteDeployment,
};

// ---------------------------------------------------------------------------
// Netlify — REST api.netlify.com/api/v1
// Docs: docs.netlify.com/api-and-cli-guides/api-guides/get-started-with-api
// Deploy uses the FILE DIGEST method (pure Node: SHA1 per file, upload
// only the files Netlify asks for) — no zip binary needed.
// ---------------------------------------------------------------------------
function sha1File(filePath) {
  return crypto.createHash('sha1').update(fs.readFileSync(filePath)).digest('hex');
}

function walkDirFiles(dir, base) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      out.push(...walkDirFiles(full, base));
    } else if (e.isFile()) {
      out.push({ full, rel: path.relative(base, full).split(path.sep).join('/') });
    }
  }
  return out;
}

async function netlifyListSites(fetchImpl, opts = {}) {
  const t = tokenFor('netlify', opts);
  if (!t.ok) return t;
  const q = new URLSearchParams({ per_page: String(opts.limit || 20) });
  if (opts.name) q.set('name', String(opts.name));
  const r = await apiCall(`${PLATFORMS.netlify.base}/sites?${q}`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const sites = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Netlify API', count: sites.length, sites: sites.map((s) => ({ id: s.id, name: s.name, url: s.url || s.ssl_url || null, state: s.state, accountId: s.account_id || null, accountSlug: s.account_slug || null })) };
}

async function netlifyGetSite(siteId, fetchImpl, opts = {}) {
  const t = tokenFor('netlify', opts);
  if (!t.ok) return t;
  const id = String(siteId || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی سایت Netlify را بده.' };
  const r = await apiCall(`${PLATFORMS.netlify.base}/sites/${encodeURIComponent(id)}`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const s = r.json || {};
  return { ok: true, source: 'Netlify API', site: { id: s.id, name: s.name, url: s.url || s.ssl_url || null, state: s.state, accountId: s.account_id || null, accountSlug: s.account_slug || null, buildSettings: s.build_settings || null } };
}

async function netlifyCreateSite(name, fetchImpl, opts = {}) {
  const t = tokenFor('netlify', opts);
  if (!t.ok) return t;
  const n = String(name || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(n)) return { ok: false, error: 'نام سایت درست نیست (حروف کوچک انگلیسی، عدد و خط تیره) — همین نام، زیردامنه‌ی netlify.app می‌شود.' };
  const gate = requireConfirm(opts, { platform: 'netlify', action: 'create-site', name: n, url: `https://${n}.netlify.app` });
  if (gate) return gate;
  const body = { name: n };
  if (opts.accountSlug) body.account_slug = opts.accountSlug;
  const r = await apiCall(`${PLATFORMS.netlify.base}/sites`, fetchImpl, { method: 'POST', headers: { ...bearer(t.token), 'content-type': 'application/json' }, body });
  if (!r.ok) return r;
  const s = r.json || {};
  return { ok: true, source: 'Netlify API', site: { id: s.id, name: s.name, url: s.url || s.ssl_url || `https://${n}.netlify.app`, accountId: s.account_id || null, accountSlug: s.account_slug || null }, note: 'سایت ساخته شد ولی هنوز فایلی ندارد — با netlifyDeployDir دیپلوی کن.' };
}

async function netlifyListDeploys(siteId, fetchImpl, opts = {}) {
  const t = tokenFor('netlify', opts);
  if (!t.ok) return t;
  const id = String(siteId || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی سایت را بده.' };
  const r = await apiCall(`${PLATFORMS.netlify.base}/sites/${encodeURIComponent(id)}/deploys?per_page=${opts.limit || 10}`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const deps = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Netlify API', count: deps.length, deploys: deps.map((d) => ({ id: d.id, state: d.state, url: d.deploy_ssl_url || d.url || null, createdAt: d.created_at, errorMessage: d.error_message || null })) };
}

async function netlifyGetDeploy(siteId, deployId, fetchImpl, opts = {}) {
  const t = tokenFor('netlify', opts);
  if (!t.ok) return t;
  const sid = String(siteId || '').trim();
  const did = String(deployId || '').trim();
  if (!sid || !did) return { ok: false, error: 'شناسه‌ی سایت و دیپلوی را بده.' };
  const r = await apiCall(`${PLATFORMS.netlify.base}/sites/${encodeURIComponent(sid)}/deploys/${encodeURIComponent(did)}`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const d = r.json || {};
  return { ok: true, source: 'Netlify API', deploy: { id: d.id, state: d.state, url: d.deploy_ssl_url || d.url || null, createdAt: d.created_at, errorMessage: d.error_message || null } };
}

// Deploy a local directory to a Netlify site (file digest method):
// 1. POST /sites/{id}/deploys { files: { relPath: sha1 } }
// 2. Netlify answers with `required`: the sha1s it does not have yet.
// 3. PUT each required file to /deploys/{deployId}/files/{relPath}.
// 4. Poll the deploy until state is ready/error.
async function netlifyDeployDir(siteId, dir, fetchImpl, opts = {}) {
  const t = tokenFor('netlify', opts);
  if (!t.ok) return t;
  const sid = String(siteId || '').trim();
  if (!sid) return { ok: false, error: 'شناسه‌ی سایت Netlify را بده.' };
  let st;
  try { st = fs.statSync(dir); } catch { return { ok: false, error: `پوشه‌ی «${dir}» پیدا نشد.` }; }
  if (!st.isDirectory()) return { ok: false, error: `«${dir}» پوشه نیست.` };
  const files = walkDirFiles(dir, dir);
  if (!files.length) return { ok: false, error: 'پوشه خالی است؛ چیزی برای دیپلوی نیست.' };
  if (!files.some((f) => f.rel === 'index.html')) return { ok: false, error: 'index.html در ریشه‌ی پوشه نیست — Netlify بدون آن صفحه‌ی اصلی ندارد.' };
  const totalBytes = files.reduce((n, f) => n + fs.statSync(f.full).size, 0);
  const gate = requireConfirm(opts, { platform: 'netlify', action: 'deploy-dir', siteId: sid, dir, files: files.length, totalKB: Math.round(totalBytes / 1024) });
  if (gate) return gate;
  const manifest = {};
  for (const f of files) manifest[f.rel] = sha1File(f.full);
  const created = await apiCall(`${PLATFORMS.netlify.base}/sites/${encodeURIComponent(sid)}/deploys`, fetchImpl, {
    method: 'POST', headers: { ...bearer(t.token), 'content-type': 'application/json' }, body: { files: manifest },
  });
  if (!created.ok) return created;
  const deployId = created.json && created.json.id;
  const required = Array.isArray(created.json && created.json.required) ? created.json.required : [];
  const bySha = new Map(files.map((f) => [manifest[f.rel], f]));
  let uploaded = 0;
  for (const sha of required) {
    const f = bySha.get(sha);
    if (!f) return { ok: false, error: `Netlify فایلی با SHA ‏${sha} خواست که در پوشه نیست — دیپلوی ناتمام ماند (deploy ${deployId}).` };
    const up = await apiCall(`${PLATFORMS.netlify.base}/deploys/${encodeURIComponent(deployId)}/files/${encodeURIComponent(f.rel)}`, fetchImpl, {
      method: 'PUT', headers: { ...bearer(t.token), 'content-type': 'application/octet-stream' }, body: fs.readFileSync(f.full),
    });
    if (!up.ok) return { ok: false, error: `آپلود «${f.rel}» نشد: ${up.error} — دیپلوی ${deployId} ناتمام ماند.` };
    uploaded++;
  }
  const got = await pollUntil(async () => {
    const cur = await netlifyGetDeploy(sid, deployId, fetchImpl, opts);
    if (!cur.ok) return cur;
    const stt = cur.deploy.state;
    if (stt === 'ready') return { ok: true, done: true, value: cur.deploy };
    if (stt === 'error') return { ok: true, failed: true, error: `دیپلوی خطا داد: ${cur.deploy.errorMessage || 'بدون پیام خطا'}`, value: cur.deploy };
    return { ok: true, done: false, value: cur.deploy };
  }, { intervalMs: opts.intervalMs || 5000, timeoutMs: opts.timeoutMs || 600000, onProgress: opts.onProgress });
  if (!got.ok) return { ...got, deployId, uploaded };
  const live = got.value && got.value.url ? await verifyLiveUrl(got.value.url, fetchImpl) : null;
  return { ok: true, source: 'Netlify API', deploy: got.value, uploaded, live: live || { live: false, error: 'آدرسی برای بررسی زنده نبود.' }, note: live && live.ok ? 'آدرس زنده جواب داد — دیپلوی واقعاً بالا است.' : 'دیپلوی ready شد ولی بررسی زنده موفق نبود؛ آدرس را خودت هم باز کن.' };
}

async function netlifyListAccounts(fetchImpl, opts = {}) {
  const t = tokenFor('netlify', opts);
  if (!t.ok) return t;
  const r = await apiCall(`${PLATFORMS.netlify.base}/accounts`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const accs = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Netlify API', count: accs.length, accounts: accs.map((a) => ({ id: a.id, slug: a.slug, name: a.name, type: a.type })) };
}

// Env vars: POST /accounts/{account_id}/env — body is an ARRAY; each item
// has key, scopes, values:[{ value, context }]. A flat {key,value} body
// is WRONG for this API (Netlify OpenAPI 2.63.1). site_id as a query
// scopes the var to one site; without it the var is account-wide.
// Changing a var does NOT rebuild — trigger a new deploy afterwards.
async function netlifySetEnvVar(accountId, key, value, fetchImpl, opts = {}) {
  const t = tokenFor('netlify', opts);
  if (!t.ok) return t;
  const acc = String(accountId || '').trim();
  if (!acc) return { ok: false, error: 'شناسه‌ی حساب Netlify را بده (از netlifyListAccounts بگیر؛ slug حساب هم قبول است).' };
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(key || ''))) return { ok: false, error: 'نام متغیر محیطی درست نیست.' };
  if (typeof value !== 'string' || !value) return { ok: false, error: 'مقدار متغیر را بده.' };
  const gate = requireConfirm(opts, { platform: 'netlify', action: 'set-env-var', accountId: acc, siteId: opts.siteId || null, key, context: opts.context || 'all' });
  if (gate) return gate;
  const q = opts.siteId ? `?site_id=${encodeURIComponent(opts.siteId)}` : '';
  const r = await apiCall(`${PLATFORMS.netlify.base}/accounts/${encodeURIComponent(acc)}/env${q}`, fetchImpl, {
    method: 'POST',
    headers: { ...bearer(t.token), 'content-type': 'application/json' },
    body: [{ key, scopes: ['builds', 'functions', 'runtime', 'post-processing'], values: [{ value, context: opts.context || 'all' }] }],
  });
  if (!r.ok) return r;
  return { ok: true, source: 'Netlify API', accountId: acc, siteId: opts.siteId || null, key, note: 'متغیر ذخیره شد؛ تغییر متغیر بیلد نمی‌گیرد — برای اعمال، یک دیپلوی تازه بزن.' };
}

async function netlifyGetEnvVars(accountId, fetchImpl, opts = {}) {
  const t = tokenFor('netlify', opts);
  if (!t.ok) return t;
  const acc = String(accountId || '').trim();
  if (!acc) return { ok: false, error: 'شناسه‌ی حساب Netlify را بده.' };
  const q = opts.siteId ? `?site_id=${encodeURIComponent(opts.siteId)}` : '';
  const r = await apiCall(`${PLATFORMS.netlify.base}/accounts/${encodeURIComponent(acc)}/env${q}`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const vars = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Netlify API', count: vars.length, vars: vars.map((v) => ({ key: v.key, scopes: v.scopes || null, values: (v.values || []).map((x) => ({ context: x.context, id: x.id })) })) };
}

async function netlifyDeleteSite(siteId, fetchImpl, opts = {}) {
  const t = tokenFor('netlify', opts);
  if (!t.ok) return t;
  const id = String(siteId || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی سایت را بده.' };
  const gate = requireConfirm(opts, { platform: 'netlify', action: 'delete-site', siteId: id });
  if (gate) return gate;
  const r = await apiCall(`${PLATFORMS.netlify.base}/sites/${encodeURIComponent(id)}`, fetchImpl, { method: 'DELETE', headers: bearer(t.token) });
  if (!r.ok) return r;
  return { ok: true, source: 'Netlify API', deleted: id };
}

// ---------------------------------------------------------------------------
// Supabase — Management API api.supabase.com/v1 (account-level, PAT sbp_…)
// The per-project data API (PostgREST/Storage) lives in cloud.js and is
// reused here, not duplicated. Management API covers: projects, SQL,
// edge functions, secrets, backups.
// ---------------------------------------------------------------------------
async function supabaseMgmtListProjects(fetchImpl, opts = {}) {
  const t = tokenFor('supabase', opts);
  if (!t.ok) return t;
  const r = await apiCall(`${PLATFORMS.supabase.base}/projects`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const projects = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Supabase Management API', count: projects.length, projects: projects.map((p) => ({ id: p.id, ref: p.id, name: p.name, region: p.region, status: p.status, createdAt: p.created_at })) };
}

async function supabaseMgmtGetProject(ref, fetchImpl, opts = {}) {
  const t = tokenFor('supabase', opts);
  if (!t.ok) return t;
  const r = String(ref || '').trim();
  if (!r) return { ok: false, error: 'شناسه‌ی پروژه (ref) را بده.' };
  const res = await apiCall(`${PLATFORMS.supabase.base}/projects/${encodeURIComponent(r)}`, fetchImpl, { headers: bearer(t.token) });
  if (!res.ok) return res;
  const p = res.json || {};
  return { ok: true, source: 'Supabase Management API', project: { id: p.id, name: p.name, region: p.region, status: p.status, database: p.database || null } };
}

async function supabaseMgmtListOrganizations(fetchImpl, opts = {}) {
  const t = tokenFor('supabase', opts);
  if (!t.ok) return t;
  const r = await apiCall(`${PLATFORMS.supabase.base}/organizations`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const orgs = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Supabase Management API', count: orgs.length, organizations: orgs.map((o) => ({ id: o.id, name: o.name })) };
}

// Create a project. The database password is generated here (crypto) and
// returned ONCE in the result — the user must save it; it is never stored
// by this module. A project takes minutes to become ACTIVE; poll status.
async function supabaseMgmtCreateProject(args, fetchImpl, opts = {}) {
  const t = tokenFor('supabase', opts);
  if (!t.ok) return t;
  const name = String(args.name || '').trim();
  const orgId = String(args.organizationId || args.orgId || '').trim();
  if (!name) return { ok: false, error: 'نام پروژه را بده.' };
  if (!orgId) return { ok: false, error: 'شناسه‌ی سازمان را بده (از supabaseMgmtListOrganizations بگیر).' };
  const gate = requireConfirm(opts, { platform: 'supabase', action: 'create-project', name, organizationId: orgId, region: args.region || 'eu-central-1' });
  if (gate) return gate;
  const dbPass = typeof args.dbPass === 'string' && args.dbPass ? args.dbPass : crypto.randomBytes(18).toString('base64').replace(/[+/=]/g, (c) => ({ '+': 'A', '/': 'b', '=': '9' }[c]));
  const r = await apiCall(`${PLATFORMS.supabase.base}/projects`, fetchImpl, {
    method: 'POST',
    headers: { ...bearer(t.token), 'content-type': 'application/json' },
    body: { name, organization_id: orgId, db_pass: dbPass, region: args.region || 'eu-central-1' },
  });
  if (!r.ok) return r;
  const p = r.json || {};
  return {
    ok: true, source: 'Supabase Management API',
    project: { id: p.id, name: p.name, region: p.region, status: p.status },
    dbPassword: dbPass,
    note: 'پروژه ساخته شد و دارد راه می‌افتد (چند دقیقه طول می‌کشد)؛ رمز دیتابیس فقط همین‌جا نشان داده می‌شود — ذخیره‌اش کن، دوباره قابل دیدن نیست. وضعیت را با supabaseMgmtGetProject دنبال کن.',
  };
}

async function supabaseMgmtRunQuery(ref, query, fetchImpl, opts = {}) {
  const t = tokenFor('supabase', opts);
  if (!t.ok) return t;
  const r = String(ref || '').trim();
  const q = String(query || '').trim();
  if (!r) return { ok: false, error: 'شناسه‌ی پروژه (ref) را بده.' };
  if (!q) return { ok: false, error: 'دستور SQL را بده.' };
  const isWrite = /^\s*(insert|update|delete|drop|alter|create|truncate|grant|revoke)\b/i.test(q);
  if (isWrite) {
    const gate = requireConfirm(opts, { platform: 'supabase', action: 'run-write-query', ref: r, query: q.slice(0, 300) });
    if (gate) return gate;
  }
  const res = await apiCall(`${PLATFORMS.supabase.base}/projects/${encodeURIComponent(r)}/database/query`, fetchImpl, {
    method: 'POST', headers: { ...bearer(t.token), 'content-type': 'application/json' }, body: { query: q },
  });
  if (!res.ok) return res;
  return { ok: true, source: 'Supabase Management API', ref: r, result: res.json };
}

async function supabaseMgmtListFunctions(ref, fetchImpl, opts = {}) {
  const t = tokenFor('supabase', opts);
  if (!t.ok) return t;
  const r = String(ref || '').trim();
  if (!r) return { ok: false, error: 'شناسه‌ی پروژه (ref) را بده.' };
  const res = await apiCall(`${PLATFORMS.supabase.base}/projects/${encodeURIComponent(r)}/functions`, fetchImpl, { headers: bearer(t.token) });
  if (!res.ok) return res;
  const fns = Array.isArray(res.json) ? res.json : [];
  return { ok: true, source: 'Supabase Management API', ref: r, count: fns.length, functions: fns.map((f) => ({ id: f.id, slug: f.slug, name: f.name, status: f.status, version: f.version, createdAt: f.created_at })) };
}

// Edge-function deploy: the Management API deploy path is a multipart
// upload; the reliable route on this box is the Supabase CLI
// (`supabase functions deploy <slug> --project-ref <ref>`), already
// prepared by scripts/install-extra-tools.sh. This wrapper runs the CLI
// when it is installed and refuses plainly when it is not — it never
// pretends the deploy happened.
async function supabaseDeployFunction(ref, slug, dir, opts = {}) {
  const t = tokenFor('supabase', opts);
  if (!t.ok) return t;
  const r = String(ref || '').trim();
  const s = String(slug || '').trim();
  if (!r || !s) return { ok: false, error: 'شناسه‌ی پروژه و نام فانکشن را بده.' };
  const gate = requireConfirm(opts, { platform: 'supabase', action: 'deploy-function', ref: r, slug: s, dir: dir || '(پوشه‌ی جاری)' });
  if (gate) return gate;
  return new Promise((resolve) => {
    execFile('supabase', ['functions', 'deploy', s, '--project-ref', r, '--no-verify-jwt'], { timeout: 120000, maxBuffer: 2 * 1024 * 1024, cwd: dir || process.cwd(), env: { ...process.env, SUPABASE_ACCESS_TOKEN: t.token } }, (err, stdout, stderr) => {
      const out = String(stdout || '') + String(stderr || '');
      if (err && err.code === 'ENOENT') {
        resolve({ ok: false, error: 'Supabase CLI نصب نیست — اول scripts/install-deploy-tools.sh را اجرا کن (یا install-extra-tools.sh که CLI را آماده می‌کند)؛ بدون CLI دیپلوی فانکشن نمی‌کنم.' });
        return;
      }
      if (err) {
        resolve({ ok: false, error: `دیپلوی فانکشن «${s}» نشد: ${out.trim().slice(-500) || err.message}` });
        return;
      }
      resolve({ ok: true, source: 'Supabase CLI', ref: r, slug: s, output: out.trim().slice(-500), note: 'خروجی CLI می‌گوید دیپلوی شد؛ اگر فانکشن URL دارد، با verifyLiveUrl روی آن چک کن.' });
    });
  });
}

async function supabaseMgmtListSecrets(ref, fetchImpl, opts = {}) {
  const t = tokenFor('supabase', opts);
  if (!t.ok) return t;
  const r = String(ref || '').trim();
  if (!r) return { ok: false, error: 'شناسه‌ی پروژه (ref) را بده.' };
  const res = await apiCall(`${PLATFORMS.supabase.base}/projects/${encodeURIComponent(r)}/secrets`, fetchImpl, { headers: bearer(t.token) });
  if (!res.ok) return res;
  const secs = Array.isArray(res.json) ? res.json : [];
  return { ok: true, source: 'Supabase Management API', ref: r, count: secs.length, secrets: secs.map((x) => ({ name: x.name })), note: 'فقط نام رازها برمی‌گردد — مقدارشان از API خوانده نمی‌شود.' };
}

async function supabaseMgmtSetSecret(ref, name, value, fetchImpl, opts = {}) {
  const t = tokenFor('supabase', opts);
  if (!t.ok) return t;
  const r = String(ref || '').trim();
  if (!r) return { ok: false, error: 'شناسه‌ی پروژه (ref) را بده.' };
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || ''))) return { ok: false, error: 'نام راز درست نیست.' };
  if (typeof value !== 'string' || !value) return { ok: false, error: 'مقدار راز را بده.' };
  const gate = requireConfirm(opts, { platform: 'supabase', action: 'set-secret', ref: r, name });
  if (gate) return gate;
  const res = await apiCall(`${PLATFORMS.supabase.base}/projects/${encodeURIComponent(r)}/secrets`, fetchImpl, {
    method: 'POST', headers: { ...bearer(t.token), 'content-type': 'application/json' }, body: [{ name, value }],
  });
  if (!res.ok) return res;
  return { ok: true, source: 'Supabase Management API', ref: r, name, note: 'راز ذخیره شد؛ مقدارش هیچ‌جا لاگ یا برگردانده نمی‌شود.' };
}

// Storage buckets (per-project Storage API — needs the project's own URL
// + key from cloud.js's envs, not the Management PAT).
function supabaseProjectConfig() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
  return { url, key };
}

async function supabaseListBuckets(fetchImpl, opts = {}) {
  const { url, key } = supabaseProjectConfig();
  if (!url || !key) return { ok: false, error: 'اتصال Supabase تنظیم نشده — SUPABASE_URL و SUPABASE_ANON_KEY (یا SUPABASE_SERVICE_ROLE_KEY) لازم است.' };
  const r = await apiCall(`${url}/storage/v1/bucket`, fetchImpl, { headers: { apikey: key, authorization: `Bearer ${key}` } });
  if (!r.ok) return r;
  const buckets = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Supabase Storage API', count: buckets.length, buckets: buckets.map((b) => ({ id: b.id, name: b.name, public: !!b.public })) };
}

async function supabaseCreateBucket(name, fetchImpl, opts = {}) {
  const { url, key } = supabaseProjectConfig();
  if (!url || !key) return { ok: false, error: 'اتصال Supabase تنظیم نشده — SUPABASE_URL و SUPABASE_ANON_KEY (یا SUPABASE_SERVICE_ROLE_KEY) لازم است.' };
  const n = String(name || '').trim();
  if (!/^[a-z0-9][a-z0-9-_]{0,62}$/.test(n)) return { ok: false, error: 'نام باکت درست نیست (حروف کوچک، عدد، - و _).' };
  const gate = requireConfirm(opts, { platform: 'supabase', action: 'create-bucket', name: n, public: !!opts.public });
  if (gate) return gate;
  const r = await apiCall(`${url}/storage/v1/bucket`, fetchImpl, {
    method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: { id: n, name: n, public: !!opts.public },
  });
  if (!r.ok) return r;
  return { ok: true, source: 'Supabase Storage API', bucket: n, public: !!opts.public };
}

module.exports = {
  PLATFORMS, platformInfo, listPlatforms, tokenFor, missingTokenError,
  verifyLiveUrl, pollUntil,
  vercelListProjects, vercelListDeployments, vercelGetDeployment,
  vercelDeploymentLogs, vercelCreateDeployment, vercelWaitReady,
  vercelSetEnvVar, vercelDeleteDeployment,
  netlifyListSites, netlifyGetSite, netlifyCreateSite, netlifyListDeploys,
  netlifyGetDeploy, netlifyDeployDir, netlifyListAccounts,
  netlifySetEnvVar, netlifyGetEnvVars, netlifyDeleteSite,
  supabaseMgmtListProjects, supabaseMgmtGetProject, supabaseMgmtListOrganizations,
  supabaseMgmtCreateProject, supabaseMgmtRunQuery, supabaseMgmtListFunctions,
  supabaseDeployFunction, supabaseMgmtListSecrets, supabaseMgmtSetSecret,
  supabaseListBuckets, supabaseCreateBucket,
};

// ---------------------------------------------------------------------------
// Railway — GraphQL backboard.railway.com/graphql/v2 (official public API:
// docs.railway.com/reference/public-api). Every call is one POST.
// projectCreate REQUIRES teamId (= workspace id from `me { workspaces }`).
// Deploys come from a connected GitHub repo (auto on push) or a Docker
// image; `railway up` from a local dir is the CLI's job, not the API's.
// ---------------------------------------------------------------------------
async function railwayGql(query, variables, fetchImpl, opts = {}) {
  const t = tokenFor('railway', opts);
  if (!t.ok) return t;
  const r = await apiCall(PLATFORMS.railway.base, fetchImpl, {
    method: 'POST',
    headers: { ...bearer(t.token), 'content-type': 'application/json' },
    body: { query, variables: variables || {} },
  });
  if (!r.ok) return r;
  const j = r.json || {};
  if (Array.isArray(j.errors) && j.errors.length) {
    return { ok: false, error: `Railway رد کرد: ${j.errors.map((e) => e.message).join('؛ ').slice(0, 300)}` };
  }
  return { ok: true, source: 'Railway GraphQL', data: j.data || {} };
}

async function railwayMe(fetchImpl, opts = {}) {
  const r = await railwayGql('{ me { id name email } }', {}, fetchImpl, opts);
  if (!r.ok) return r;
  return { ok: true, source: 'Railway GraphQL', me: r.data.me || null };
}

async function railwayListWorkspaces(fetchImpl, opts = {}) {
  const r = await railwayGql('{ me { workspaces { id name } } }', {}, fetchImpl, opts);
  if (!r.ok) return r;
  const ws = (r.data.me && r.data.me.workspaces) || [];
  return { ok: true, source: 'Railway GraphQL', count: ws.length, workspaces: ws };
}

async function railwayListProjects(fetchImpl, opts = {}) {
  const r = await railwayGql('query { projects { edges { node { id name description createdAt } } } }', {}, fetchImpl, opts);
  if (!r.ok) return r;
  const nodes = ((r.data.projects || {}).edges || []).map((e) => e.node);
  return { ok: true, source: 'Railway GraphQL', count: nodes.length, projects: nodes.map((p) => ({ id: p.id, name: p.name, description: p.description || null, createdAt: p.createdAt })) };
}

async function railwayGetProject(projectId, fetchImpl, opts = {}) {
  const pid = String(projectId || '').trim();
  if (!pid) return { ok: false, error: 'شناسه‌ی پروژه‌ی Railway را بده.' };
  const r = await railwayGql(
    'query GetProject($projectId: String!) { project(id: $projectId) { id name description environments { edges { node { id name } } } services { edges { node { id name serviceInstances { edges { node { id environmentId serviceId } } } } } } } }',
    { projectId: pid }, fetchImpl, opts);
  if (!r.ok) return r;
  const p = r.data.project;
  if (!p) return { ok: false, error: `پروژه‌ی «${pid}» پیدا نشد.` };
  return {
    ok: true, source: 'Railway GraphQL',
    project: {
      id: p.id, name: p.name, description: p.description || null,
      environments: ((p.environments || {}).edges || []).map((e) => e.node),
      services: ((p.services || {}).edges || []).map((e) => ({ id: e.node.id, name: e.node.name, instances: ((e.node.serviceInstances || {}).edges || []).map((i) => i.node) })),
    },
  };
}

async function railwayCreateProject(name, teamId, fetchImpl, opts = {}) {
  const n = String(name || '').trim();
  const tid = String(teamId || '').trim();
  if (!n) return { ok: false, error: 'نام پروژه را بده.' };
  if (!tid) return { ok: false, error: 'شناسه‌ی تیم (workspace) لازم است — از railwayListWorkspaces بگیر. Railway بدون teamId پروژه نمی‌سازد.' };
  const gate = requireConfirm(opts, { platform: 'railway', action: 'create-project', name: n, teamId: tid });
  if (gate) return gate;
  const r = await railwayGql(
    'mutation { projectCreate(input: { name: $name, teamId: $teamId }) { id name environments { edges { node { id name } } } } }'.replace('$name', () => JSON.stringify(n)).replace('$teamId', () => JSON.stringify(tid)),
    {}, fetchImpl, opts);
  if (!r.ok) return r;
  const p = r.data.projectCreate || {};
  return { ok: true, source: 'Railway GraphQL', project: { id: p.id, name: p.name, environments: ((p.environments || {}).edges || []).map((e) => e.node) }, note: 'پروژه ساخته شد؛ با railwayCreateService سرویس به آن اضافه کن. (Railway حداکثر ۱ پروژه در ۳۰ ثانیه می‌سازد.)' };
}

async function railwayCreateService(projectId, args, fetchImpl, opts = {}) {
  const pid = String(projectId || '').trim();
  const name = String(args.name || '').trim();
  if (!pid) return { ok: false, error: 'شناسه‌ی پروژه را بده.' };
  if (!name) return { ok: false, error: 'نام سرویس را بده.' };
  if (!args.repo && !args.image) return { ok: false, error: 'سرویس یا از repo گیت‌هاب می‌آید (repo: «user/repo» + branch) یا از ایمیج داکر (image: «postgres:16»). یکی را بده.' };
  const gate = requireConfirm(opts, { platform: 'railway', action: 'create-service', projectId: pid, name, source: args.repo ? `repo ${args.repo}@${args.branch || 'main'}` : `image ${args.image}` });
  if (gate) return gate;
  let input;
  if (args.repo) {
    input = `{ projectId: ${JSON.stringify(pid)}, name: ${JSON.stringify(name)}, source: { repo: ${JSON.stringify(args.repo)}, branch: ${JSON.stringify(args.branch || 'main')} } }`;
  } else {
    input = `{ projectId: ${JSON.stringify(pid)}, name: ${JSON.stringify(name)}, source: { image: ${JSON.stringify(args.image)} } }`;
  }
  const r = await railwayGql(`mutation { serviceCreate(input: ${input}) { id name } }`, {}, fetchImpl, opts);
  if (!r.ok) return r;
  const s = r.data.serviceCreate || {};
  return { ok: true, source: 'Railway GraphQL', service: { id: s.id, name: s.name }, note: args.repo ? 'سرویس ساخته شد؛ Railway با اولین push به ریپو دیپلوی می‌کند.' : 'سرویس از ایمیج ساخته شد؛ برای دیپلوی با railwayTriggerDeploy اقدام کن.' };
}

// variableUpsert(input: { projectId, environmentId, serviceId, name,
// value, skipDeploys }) — name (نه key)؛ هر تغییر متغیر به‌طور پیش‌فرض
// یک دیپلوی تازه صف می‌کند؛ با skipDeploys:true فقط ذخیره می‌شود.
// بین چند تغییر پشت‌سرهم ۱ ثانیه فاصله لازم است (rate limit).
async function railwaySetEnvVar(projectId, environmentId, serviceId, name, value, fetchImpl, opts = {}) {
  const pid = String(projectId || '').trim();
  const eid = String(environmentId || '').trim();
  const sid = String(serviceId || '').trim();
  if (!pid || !eid || !sid) return { ok: false, error: 'شناسه‌های projectId و environmentId و serviceId هر سه لازم‌اند (از railwayGetProject بگیر).' };
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || ''))) return { ok: false, error: 'نام متغیر درست نیست.' };
  if (typeof value !== 'string' || !value) return { ok: false, error: 'مقدار متغیر را بده.' };
  const gate = requireConfirm(opts, { platform: 'railway', action: 'set-env-var', projectId: pid, environmentId: eid, serviceId: sid, name, skipDeploys: !!opts.skipDeploys });
  if (gate) return gate;
  const input = `{ projectId: ${JSON.stringify(pid)}, environmentId: ${JSON.stringify(eid)}, serviceId: ${JSON.stringify(sid)}, name: ${JSON.stringify(name)}, value: ${JSON.stringify(value)}, skipDeploys: ${opts.skipDeploys ? 'true' : 'false'} }`;
  const r = await railwayGql(`mutation { variableUpsert(input: ${input}) }`, {}, fetchImpl, opts);
  if (!r.ok) return r;
  return { ok: true, source: 'Railway GraphQL', projectId: pid, serviceId: sid, name, note: opts.skipDeploys ? 'متغیر ذخیره شد بدون دیپلوی؛ با railwayTriggerDeploy دیپلوی کن.' : 'متغیر ذخیره شد و دیپلوی تازه صف شد.' };
}

async function railwayTriggerDeploy(serviceId, environmentId, fetchImpl, opts = {}) {
  const sid = String(serviceId || '').trim();
  const eid = String(environmentId || '').trim();
  if (!sid || !eid) return { ok: false, error: 'شناسه‌های serviceId و environmentId لازم‌اند.' };
  const gate = requireConfirm(opts, { platform: 'railway', action: 'trigger-deploy', serviceId: sid, environmentId: eid });
  if (gate) return gate;
  const r = await railwayGql(
    'mutation Trigger($serviceId: String!, $environmentId: String!) { serviceInstanceDeployV2(serviceId: $serviceId, environmentId: $environmentId) }',
    { serviceId: sid, environmentId: eid }, fetchImpl, opts);
  if (!r.ok) return r;
  return { ok: true, source: 'Railway GraphQL', serviceId: sid, environmentId: eid, deploymentId: r.data.serviceInstanceDeployV2 || null, note: 'دیپلوی راه افتاد؛ وضعیت را با railwayListDeployments دنبال کن.' };
}

async function railwayListDeployments(serviceId, environmentId, fetchImpl, opts = {}) {
  const sid = String(serviceId || '').trim();
  const eid = String(environmentId || '').trim();
  if (!sid || !eid) return { ok: false, error: 'شناسه‌های serviceId و environmentId لازم‌اند.' };
  const r = await railwayGql(
    'query Deployments($input: DeploymentListInput!) { deployments(first: 10, input: $input) { edges { node { id status createdAt staticUrl meta } } } }',
    { input: { serviceId: sid, environmentId: eid } }, fetchImpl, opts);
  if (!r.ok) return r;
  const nodes = ((r.data.deployments || {}).edges || []).map((e) => e.node);
  return { ok: true, source: 'Railway GraphQL', count: nodes.length, deployments: nodes.map((d) => ({ id: d.id, status: d.status, createdAt: d.createdAt, url: d.staticUrl || null })) };
}

// Postgres as a service from the official image. NOTE: no volume is
// attached by this call, so data does NOT survive a redeploy — attach a
// volume in the dashboard (or say so plainly). Password is generated
// and returned once.
async function railwayCreatePostgres(projectId, environmentId, fetchImpl, opts = {}) {
  const pid = String(projectId || '').trim();
  const eid = String(environmentId || '').trim();
  if (!pid || !eid) return { ok: false, error: 'شناسه‌های projectId و environmentId لازم‌اند.' };
  const gate = requireConfirm(opts, { platform: 'railway', action: 'create-postgres', projectId: pid, environmentId: eid });
  if (gate) return gate;
  const svc = await railwayCreateService(pid, { name: opts.name || 'postgres', image: 'postgres:16' }, fetchImpl, { ...opts, confirm: true });
  if (!svc.ok) return svc;
  const password = crypto.randomBytes(16).toString('hex');
  const vars = [
    ['POSTGRES_USER', 'postgres'],
    ['POSTGRES_PASSWORD', password],
    ['POSTGRES_DB', 'railway'],
  ];
  for (const [k, v] of vars) {
    const set = await railwaySetEnvVar(pid, eid, svc.service.id, k, v, fetchImpl, { ...opts, confirm: true, skipDeploys: true });
    if (!set.ok) return { ...set, service: svc.service, note: 'سرویس Postgres ساخته شد ولی یک متغیر ست نشد؛ بقیه را دستی چک کن.' };
  }
  return {
    ok: true, source: 'Railway GraphQL', service: svc.service,
    postgresPassword: password,
    note: 'سرویس Postgres ساخته شد. رمز فقط همین‌جا نشان داده می‌شود — ذخیره‌اش کن. هشدار: بدون Volume داده با دیپلوی دوباره پاک می‌شود؛ در داشبورد Railway برای این سرویس یک Volume به /var/lib/postgresql/data اضافه کن.',
  };
}

// ---------------------------------------------------------------------------
// Render — REST api.render.com/v1
// Free web services CANNOT be created via API (Render's own rule) —
// renderCreateWebService refuses planType free plainly. Static sites
// CAN be created free via API.
// ---------------------------------------------------------------------------
async function renderListOwners(fetchImpl, opts = {}) {
  const t = tokenFor('render', opts);
  if (!t.ok) return t;
  const r = await apiCall(`${PLATFORMS.render.base}/owners?limit=10`, fetchImpl, { headers: { ...bearer(t.token), accept: 'application/json' } });
  if (!r.ok) return r;
  const owners = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Render API', count: owners.length, owners: owners.map((o) => ({ id: o.owner.id, name: o.owner.name, type: o.owner.type })) };
}

async function renderListServices(fetchImpl, opts = {}) {
  const t = tokenFor('render', opts);
  if (!t.ok) return t;
  const r = await apiCall(`${PLATFORMS.render.base}/services?limit=${opts.limit || 20}`, fetchImpl, { headers: { ...bearer(t.token), accept: 'application/json' } });
  if (!r.ok) return r;
  const svcs = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Render API', count: svcs.length, services: svcs.map((s) => ({ id: s.service.id, name: s.service.name, type: s.service.type, url: s.service.serviceDetails ? s.service.serviceDetails.url : null, suspended: s.service.suspended })) };
}

async function renderGetService(serviceId, fetchImpl, opts = {}) {
  const t = tokenFor('render', opts);
  if (!t.ok) return t;
  const id = String(serviceId || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی سرویس Render را بده (srv-…).' };
  const r = await apiCall(`${PLATFORMS.render.base}/services/${encodeURIComponent(id)}`, fetchImpl, { headers: { ...bearer(t.token), accept: 'application/json' } });
  if (!r.ok) return r;
  const s = (r.json || {}).service || {};
  return { ok: true, source: 'Render API', service: { id: s.id, name: s.name, type: s.type, url: s.serviceDetails ? s.serviceDetails.url : null, suspended: s.suspended, repo: s.repo || null, branch: s.branch || null } };
}

async function renderCreateService(args, fetchImpl, opts = {}) {
  const t = tokenFor('render', opts);
  if (!t.ok) return t;
  const name = String(args.name || '').trim();
  const ownerId = String(args.ownerId || '').trim();
  const repo = String(args.repo || '').trim();
  if (!name || !ownerId || !repo) return { ok: false, error: 'نام سرویس، ownerId (از renderListOwners) و آدرس ریپوی گیت‌هاب هر سه لازم‌اند.' };
  const type = args.type === 'static_site' ? 'static_site' : 'web_service';
  if (type === 'web_service' && String(args.planType || 'free') === 'free') {
    return { ok: false, error: 'وب‌سرویس Free را نمی‌شود با API ساخت — قانون خود Render است. یا در داشبورد Render بسازش، یا planType را starter بده (۷ دلار/ماه، با تایید تو).' };
  }
  const gate = requireConfirm(opts, { platform: 'render', action: 'create-service', type, name, repo, branch: args.branch || 'main', planType: type === 'web_service' ? (args.planType || 'starter') : 'free' });
  if (gate) return gate;
  const body = {
    type,
    name,
    ownerId,
    repo,
    branch: args.branch || 'main',
    autoDeploy: args.autoDeploy === undefined ? 'yes' : args.autoDeploy,
    serviceDetails: type === 'static_site'
      ? { buildCommand: args.buildCommand || '', publishPath: args.publishPath || '.' }
      : { runtime: args.runtime || 'node', buildCommand: args.buildCommand || 'npm install', startCommand: args.startCommand || 'npm start', plan: args.planType || 'starter', region: args.region || 'oregon', numInstances: 1 },
  };
  if (Array.isArray(args.envVars) && args.envVars.length) body.envVars = args.envVars.map((e) => ({ key: e.key, value: e.value }));
  const r = await apiCall(`${PLATFORMS.render.base}/services`, fetchImpl, {
    method: 'POST', headers: { ...bearer(t.token), accept: 'application/json', 'content-type': 'application/json' }, body,
  });
  if (!r.ok) return r;
  const s = (r.json || {}).service || {};
  return { ok: true, source: 'Render API', service: { id: s.id, name: s.name, type: s.type, url: s.serviceDetails ? s.serviceDetails.url : null }, note: 'سرویس ساخته شد و اولین دیپلوی راه افتاد؛ وضعیت را با renderListDeploys دنبال کن.' };
}

async function renderTriggerDeploy(serviceId, fetchImpl, opts = {}) {
  const t = tokenFor('render', opts);
  if (!t.ok) return t;
  const id = String(serviceId || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی سرویس را بده.' };
  const gate = requireConfirm(opts, { platform: 'render', action: 'trigger-deploy', serviceId: id, commitId: opts.commitId || null });
  if (gate) return gate;
  const body = {};
  if (opts.commitId) body.commitId = opts.commitId;
  if (opts.imageUrl) body.imageUrl = opts.imageUrl;
  const r = await apiCall(`${PLATFORMS.render.base}/services/${encodeURIComponent(id)}/deploys`, fetchImpl, {
    method: 'POST', headers: { ...bearer(t.token), accept: 'application/json', 'content-type': 'application/json' }, body,
  });
  if (!r.ok) return r;
  const d = (r.json || {}).deploy || {};
  return { ok: true, source: 'Render API', deploy: { id: d.id, status: d.deploy && d.deploy.status, commit: d.commit || null } };
}

async function renderListDeploys(serviceId, fetchImpl, opts = {}) {
  const t = tokenFor('render', opts);
  if (!t.ok) return t;
  const id = String(serviceId || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی سرویس را بده.' };
  const r = await apiCall(`${PLATFORMS.render.base}/services/${encodeURIComponent(id)}/deploys?limit=${opts.limit || 10}`, fetchImpl, { headers: { ...bearer(t.token), accept: 'application/json' } });
  if (!r.ok) return r;
  const deps = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Render API', count: deps.length, deploys: deps.map((x) => ({ id: x.deploy.id, status: x.deploy.status, createdAt: x.deploy.createdAt, commit: x.deploy.commit || null })) };
}

async function renderGetDeploy(serviceId, deployId, fetchImpl, opts = {}) {
  const t = tokenFor('render', opts);
  if (!t.ok) return t;
  const sid = String(serviceId || '').trim();
  const did = String(deployId || '').trim();
  if (!sid || !did) return { ok: false, error: 'شناسه‌ی سرویس و دیپلوی را بده.' };
  const r = await apiCall(`${PLATFORMS.render.base}/services/${encodeURIComponent(sid)}/deploys/${encodeURIComponent(did)}`, fetchImpl, { headers: { ...bearer(t.token), accept: 'application/json' } });
  if (!r.ok) return r;
  const d = (r.json || {}).deploy || {};
  return { ok: true, source: 'Render API', deploy: { id: d.id, status: d.status, createdAt: d.createdAt, commit: d.commit || null } };
}

async function renderSetEnvVars(serviceId, vars, fetchImpl, opts = {}) {
  const t = tokenFor('render', opts);
  if (!t.ok) return t;
  const id = String(serviceId || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی سرویس را بده.' };
  if (!Array.isArray(vars) || !vars.length) return { ok: false, error: 'لیست متغیرها (key/value) را بده.' };
  for (const v of vars) if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(v.key || '')) || typeof v.value !== 'string') return { ok: false, error: `متغیر «${v.key}» درست نیست.` };
  const gate = requireConfirm(opts, { platform: 'render', action: 'set-env-vars', serviceId: id, keys: vars.map((v) => v.key) });
  if (gate) return gate;
  const r = await apiCall(`${PLATFORMS.render.base}/services/${encodeURIComponent(id)}/env-vars`, fetchImpl, {
    method: 'PUT', headers: { ...bearer(t.token), accept: 'application/json', 'content-type': 'application/json' }, body: vars.map((v) => ({ key: v.key, value: v.value })),
  });
  if (!r.ok) return r;
  return { ok: true, source: 'Render API', serviceId: id, keys: vars.map((v) => v.key), note: 'متغیرها ذخیره شدند؛ تغییر متغیر یک دیپلوی تازه می‌خواهد تا اثر کند.' };
}

async function renderListPostgres(fetchImpl, opts = {}) {
  const t = tokenFor('render', opts);
  if (!t.ok) return t;
  const r = await apiCall(`${PLATFORMS.render.base}/postgres?limit=${opts.limit || 20}`, fetchImpl, { headers: { ...bearer(t.token), accept: 'application/json' } });
  if (!r.ok) return r;
  const dbs = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Render API', count: dbs.length, databases: dbs.map((x) => ({ id: x.postgres.id, name: x.postgres.name, status: x.postgres.status, plan: x.postgres.plan })) };
}

async function renderCreatePostgres(args, fetchImpl, opts = {}) {
  const t = tokenFor('render', opts);
  if (!t.ok) return t;
  const name = String(args.name || '').trim();
  const ownerId = String(args.ownerId || '').trim();
  if (!name || !ownerId) return { ok: false, error: 'نام دیتابیس و ownerId لازم‌اند.' };
  const gate = requireConfirm(opts, { platform: 'render', action: 'create-postgres', name, plan: args.plan || 'free' });
  if (gate) return gate;
  const r = await apiCall(`${PLATFORMS.render.base}/postgres`, fetchImpl, {
    method: 'POST', headers: { ...bearer(t.token), accept: 'application/json', 'content-type': 'application/json' },
    body: { name, ownerId, plan: args.plan || 'free', version: args.version || '16', region: args.region || 'oregon' },
  });
  if (!r.ok) return r;
  const p = (r.json || {}).postgres || {};
  return { ok: true, source: 'Render API', database: { id: p.id, name: p.name, status: p.status, plan: p.plan }, note: 'دیتابیس ساخته شد؛ رشته‌ی اتصال را با GET /v1/postgres/{id}/connection-info بگیر (بعد از فعال‌شدن).' };
}

// ---------------------------------------------------------------------------
// Fly.io — Machines API api.machines.dev/v1 (REST) + GraphQL api.fly.io
// A full `fly deploy` from source needs flyctl + a Docker build; the API
// path below creates an app and runs a machine from an EXISTING image
// (Docker Hub / registry.fly.io). flyCliDeploy() wraps the CLI when it is
// installed.
// ---------------------------------------------------------------------------
const FLY_MACHINES = 'https://api.machines.dev/v1';
const FLY_GQL = 'https://api.fly.io/graphql';

async function flyListApps(fetchImpl, opts = {}) {
  const t = tokenFor('fly', opts);
  if (!t.ok) return t;
  const q = opts.orgSlug ? `?org_slug=${encodeURIComponent(opts.orgSlug)}` : '';
  const r = await apiCall(`${FLY_MACHINES}/apps${q}`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const apps = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Fly.io Machines API', count: apps.length, apps: apps.map((a) => ({ name: a.name, status: a.status, hostname: a.hostname || null, organization: a.organization ? a.organization.slug : null })) };
}

async function flyCreateApp(appName, orgSlug, fetchImpl, opts = {}) {
  const t = tokenFor('fly', opts);
  if (!t.ok) return t;
  const name = String(appName || '').trim().toLowerCase();
  const org = String(orgSlug || '').trim();
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(name)) return { ok: false, error: 'نام اپ درست نیست (حروف کوچک، عدد و خط تیره).' };
  if (!org) return { ok: false, error: 'slug سازمان را بده (از داشبورد Fly.io — معمولاً «personal»).' };
  const gate = requireConfirm(opts, { platform: 'fly', action: 'create-app', appName: name, orgSlug: org });
  if (gate) return gate;
  const r = await apiCall(`${FLY_MACHINES}/apps`, fetchImpl, {
    method: 'POST', headers: { ...bearer(t.token), 'content-type': 'application/json' }, body: { app_name: name, org_slug: org, network: '' },
  });
  if (!r.ok) return r;
  return { ok: true, source: 'Fly.io Machines API', app: { name: (r.json || {}).name || name }, note: 'اپ ساخته شد؛ حالا با flyCreateMachine یک ماشین از روی ایمیج راه بینداز و با flyAllocateIp آی‌پی بگیر.' };
}

async function flyListMachines(appName, fetchImpl, opts = {}) {
  const t = tokenFor('fly', opts);
  if (!t.ok) return t;
  const name = String(appName || '').trim();
  if (!name) return { ok: false, error: 'نام اپ را بده.' };
  const r = await apiCall(`${FLY_MACHINES}/apps/${encodeURIComponent(name)}/machines`, fetchImpl, { headers: bearer(t.token) });
  if (!r.ok) return r;
  const machines = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Fly.io Machines API', count: machines.length, machines: machines.map((m) => ({ id: m.id, name: m.name, state: m.state, region: m.region, image: m.config ? m.config.image : null })) };
}

async function flyCreateMachine(appName, args, fetchImpl, opts = {}) {
  const t = tokenFor('fly', opts);
  if (!t.ok) return t;
  const name = String(appName || '').trim();
  const image = String(args.image || '').trim();
  if (!name) return { ok: false, error: 'نام اپ را بده.' };
  if (!image) return { ok: false, error: 'ایمیج داکر را بده (مثلاً «nginx:latest» یا ایمیجی که قبلاً push شده). API بدون ایمیج آماده نمی‌تواند از سورس بیلد بگیرد — برای بیلد از سورس، flyCliDeploy (با flyctl) لازم است.' };
  const gate = requireConfirm(opts, { platform: 'fly', action: 'create-machine', appName: name, image, region: args.region || 'iad', port: args.port || 8080 });
  if (gate) return gate;
  const config = {
    image,
    guest: { cpu_kind: 'shared', cpus: args.cpus || 1, memory_mb: args.memoryMb || 256 },
    env: args.env || {},
    services: [{ ports: [{ port: 80, handlers: ['http'] }, { port: 443, handlers: ['tls', 'http'] }], protocol: 'tcp', internal_port: args.port || 8080, autostart: true, autostop: false, min_machines_running: 1 }],
  };
  const r = await apiCall(`${FLY_MACHINES}/apps/${encodeURIComponent(name)}/machines`, fetchImpl, {
    method: 'POST', headers: { ...bearer(t.token), 'content-type': 'application/json' }, body: { name: args.machineName || undefined, region: args.region || 'iad', config },
  });
  if (!r.ok) return r;
  const m = r.json || {};
  return { ok: true, source: 'Fly.io Machines API', machine: { id: m.id, name: m.name, state: m.state, region: m.region, privateIp: m.private_ip || null }, note: 'ماشین ساخته شد؛ با flyAllocateIp یک آی‌پی عمومی بگیر تا از بیرون باز شود.' };
}

async function flyAllocateIp(appName, type, fetchImpl, opts = {}) {
  const t = tokenFor('fly', opts);
  if (!t.ok) return t;
  const name = String(appName || '').trim();
  const ty = type === 'v6' ? 'v6' : 'v4';
  if (!name) return { ok: false, error: 'نام اپ را بده.' };
  const gate = requireConfirm(opts, { platform: 'fly', action: 'allocate-ip', appName: name, type: ty });
  if (gate) return gate;
  const query = 'mutation ($input: AllocateIPAddressInput!) { allocateIpAddress(input: $input) { ipAddress { address } } }';
  const r = await apiCall(FLY_GQL, fetchImpl, {
    method: 'POST', headers: { ...bearer(t.token), 'content-type': 'application/json' }, body: { query, variables: { input: { appId: name, type: ty } } },
  });
  if (!r.ok) return r;
  const j = r.json || {};
  if (Array.isArray(j.errors) && j.errors.length) return { ok: false, error: `Fly.io رد کرد: ${j.errors.map((e) => e.message).join('؛ ').slice(0, 300)}` };
  const addr = j.data && j.data.allocateIpAddress && j.data.allocateIpAddress.ipAddress && j.data.allocateIpAddress.ipAddress.address;
  return { ok: true, source: 'Fly.io GraphQL', appName: name, type: ty, address: addr || null };
}

async function flySetSecrets(appName, secretsObj, fetchImpl, opts = {}) {
  const t = tokenFor('fly', opts);
  if (!t.ok) return t;
  const name = String(appName || '').trim();
  if (!name) return { ok: false, error: 'نام اپ را بده.' };
  if (!secretsObj || typeof secretsObj !== 'object' || !Object.keys(secretsObj).length) return { ok: false, error: 'رازها (key/value) را بده.' };
  const gate = requireConfirm(opts, { platform: 'fly', action: 'set-secrets', appName: name, keys: Object.keys(secretsObj) });
  if (gate) return gate;
  const query = 'mutation($input: SetSecretsInput!) { setSecrets(input: $input) { release { id version } } }';
  const r = await apiCall(FLY_GQL, fetchImpl, {
    method: 'POST', headers: { ...bearer(t.token), 'content-type': 'application/json' },
    body: { query, variables: { input: { appId: name, secrets: Object.entries(secretsObj).map(([key, value]) => ({ key, value: String(value) })) } } },
  });
  if (!r.ok) return r;
  const j = r.json || {};
  if (Array.isArray(j.errors) && j.errors.length) return { ok: false, error: `Fly.io رد کرد: ${j.errors.map((e) => e.message).join('؛ ').slice(0, 300)}` };
  return { ok: true, source: 'Fly.io GraphQL', appName: name, keys: Object.keys(secretsObj), note: 'رازها ست شد؛ ماشین‌ها با مقدار تازه ری‌استارت می‌شوند.' };
}

// Full deploy from source via flyctl (needs the CLI + a fly.toml in dir).
// The CLI does the Docker build + image push + release. Refuses plainly
// when flyctl is missing.
async function flyCliDeploy(dir, appName, opts = {}) {
  const t = tokenFor('fly', opts);
  if (!t.ok) return t;
  const d = String(dir || '').trim();
  if (!d) return { ok: false, error: 'پوشه‌ی پروژه را بده.' };
  const gate = requireConfirm(opts, { platform: 'fly', action: 'cli-deploy', dir: d, app: appName || null });
  if (gate) return gate;
  return new Promise((resolve) => {
    const args = ['deploy', '--yes'];
    if (appName) args.push('--app', String(appName));
    execFile('fly', args, { timeout: 600000, maxBuffer: 4 * 1024 * 1024, cwd: d, env: { ...process.env, FLY_API_TOKEN: t.token } }, (err, stdout, stderr) => {
      const out = String(stdout || '') + String(stderr || '');
      if (err && err.code === 'ENOENT') {
        resolve({ ok: false, error: 'flyctl نصب نیست — اول scripts/install-deploy-tools.sh را اجرا کن؛ بدون آن دیپلوی از سورس نمی‌کنم.' });
        return;
      }
      if (err) {
        resolve({ ok: false, error: `fly deploy نشد: ${out.trim().slice(-600) || err.message}`, log: out.trim().slice(-2000) });
        return;
      }
      resolve({ ok: true, source: 'flyctl', dir: d, output: out.trim().slice(-600), note: 'خروجی flyctl می‌گوید دیپلوی شد؛ آدرس اپ را با verifyLiveUrl چک کن.' });
    });
  });
}

// ---------------------------------------------------------------------------
// Heroku — Platform API v3 api.heroku.com
// No free tier since Nov 2022; a verified card is required for everything.
// Deploy flow: POST /sources -> PUT tarball to put_url -> POST
// /apps/{id}/builds { source_blob: { url: get_url } }.
// ---------------------------------------------------------------------------
const HEROKU_ACCEPT = 'application/vnd.heroku+json; version=3';

async function herokuListApps(fetchImpl, opts = {}) {
  const t = tokenFor('heroku', opts);
  if (!t.ok) return t;
  const r = await apiCall(`${PLATFORMS.heroku.base}/apps`, fetchImpl, { headers: { ...bearer(t.token), accept: HEROKU_ACCEPT } });
  if (!r.ok) return r;
  const apps = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Heroku Platform API', count: apps.length, apps: apps.map((a) => ({ id: a.id, name: a.name, webUrl: a.web_url, region: a.region ? a.region.name : null, stack: a.build_stack ? a.build_stack.name : null })) };
}

async function herokuCreateApp(name, fetchImpl, opts = {}) {
  const t = tokenFor('heroku', opts);
  if (!t.ok) return t;
  const n = String(name || '').trim().toLowerCase();
  if (!/^[a-z][a-z0-9-]{2,29}$/.test(n)) return { ok: false, error: 'نام اپ Heroku باید با حرف شروع شود، ۳ تا ۳۰ کاراکتر، فقط حروف کوچک، عدد و خط تیره.' };
  const gate = requireConfirm(opts, { platform: 'heroku', action: 'create-app', name: n, region: opts.region || 'us', note: 'Heroku سطح رایگان ندارد — اپ با Dyno ارزان (Eco ۵ دلار/ماه) هم هزینه دارد.' });
  if (gate) return gate;
  const r = await apiCall(`${PLATFORMS.heroku.base}/apps`, fetchImpl, {
    method: 'POST', headers: { ...bearer(t.token), accept: HEROKU_ACCEPT, 'content-type': 'application/json' }, body: { name: n, region: opts.region || 'us' },
  });
  if (!r.ok) return r;
  const a = r.json || {};
  return { ok: true, source: 'Heroku Platform API', app: { id: a.id, name: a.name, webUrl: a.web_url }, note: 'اپ ساخته شد؛ دیپلوی با herokuDeployDir (tarball) یا با git push به heroku remote.' };
}

async function herokuGetConfigVars(app, fetchImpl, opts = {}) {
  const t = tokenFor('heroku', opts);
  if (!t.ok) return t;
  const a = String(app || '').trim();
  if (!a) return { ok: false, error: 'نام یا شناسه‌ی اپ را بده.' };
  const r = await apiCall(`${PLATFORMS.heroku.base}/apps/${encodeURIComponent(a)}/config-vars`, fetchImpl, { headers: { ...bearer(t.token), accept: HEROKU_ACCEPT } });
  if (!r.ok) return r;
  const vars = r.json || {};
  return { ok: true, source: 'Heroku Platform API', app: a, keys: Object.keys(vars), note: 'فقط نام کلیدها برمی‌گردد — مقدارها در خروجی نیست.' };
}

async function herokuSetConfigVars(app, vars, fetchImpl, opts = {}) {
  const t = tokenFor('heroku', opts);
  if (!t.ok) return t;
  const a = String(app || '').trim();
  if (!a) return { ok: false, error: 'نام یا شناسه‌ی اپ را بده.' };
  if (!vars || typeof vars !== 'object' || !Object.keys(vars).length) return { ok: false, error: 'متغیرها (key/value) را بده.' };
  const gate = requireConfirm(opts, { platform: 'heroku', action: 'set-config-vars', app: a, keys: Object.keys(vars) });
  if (gate) return gate;
  const r = await apiCall(`${PLATFORMS.heroku.base}/apps/${encodeURIComponent(a)}/config-vars`, fetchImpl, {
    method: 'PATCH', headers: { ...bearer(t.token), accept: HEROKU_ACCEPT, 'content-type': 'application/json' }, body: vars,
  });
  if (!r.ok) return r;
  return { ok: true, source: 'Heroku Platform API', app: a, keys: Object.keys(vars), note: 'متغیرها ست شد؛ اپ با مقدار تازه ری‌استارت می‌شود.' };
}

async function herokuListDynos(app, fetchImpl, opts = {}) {
  const t = tokenFor('heroku', opts);
  if (!t.ok) return t;
  const a = String(app || '').trim();
  if (!a) return { ok: false, error: 'نام یا شناسه‌ی اپ را بده.' };
  const r = await apiCall(`${PLATFORMS.heroku.base}/apps/${encodeURIComponent(a)}/dynos`, fetchImpl, { headers: { ...bearer(t.token), accept: HEROKU_ACCEPT } });
  if (!r.ok) return r;
  const dynos = Array.isArray(r.json) ? r.json : [];
  return { ok: true, source: 'Heroku Platform API', count: dynos.length, dynos: dynos.map((d) => ({ name: d.name, type: d.type, state: d.state, size: d.size, command: d.command })) };
}

async function herokuRestartDyno(app, dyno, fetchImpl, opts = {}) {
  const t = tokenFor('heroku', opts);
  if (!t.ok) return t;
  const a = String(app || '').trim();
  const d = String(dyno || '').trim();
  if (!a || !d) return { ok: false, error: 'نام اپ و نام dyno را بده.' };
  const gate = requireConfirm(opts, { platform: 'heroku', action: 'restart-dyno', app: a, dyno: d });
  if (gate) return gate;
  const r = await apiCall(`${PLATFORMS.heroku.base}/apps/${encodeURIComponent(a)}/dynos/${encodeURIComponent(d)}`, fetchImpl, { method: 'DELETE', headers: { ...bearer(t.token), accept: HEROKU_ACCEPT } });
  if (!r.ok) return r;
  return { ok: true, source: 'Heroku Platform API', app: a, dyno: d, note: 'dyno ری‌استارت شد (حذف dyno در Heroku یعنی ری‌استارت).' };
}

// Deploy a local directory as a tarball build. Uses the system `tar`
// (present in the codespace image) — no extra dependency.
async function herokuDeployDir(app, dir, fetchImpl, opts = {}) {
  const t = tokenFor('heroku', opts);
  if (!t.ok) return t;
  const a = String(app || '').trim();
  if (!a) return { ok: false, error: 'نام یا شناسه‌ی اپ را بده.' };
  let st;
  try { st = fs.statSync(dir); } catch { return { ok: false, error: `پوشه‌ی «${dir}» پیدا نشد.` }; }
  if (!st.isDirectory()) return { ok: false, error: `«${dir}» پوشه نیست.` };
  const gate = requireConfirm(opts, { platform: 'heroku', action: 'deploy-dir', app: a, dir, note: 'Heroku سطح رایگان ندارد — این بیلد روی Dyno پولی اجرا می‌شود.' });
  if (gate) return gate;
  const src = await apiCall(`${PLATFORMS.heroku.base}/sources`, fetchImpl, { method: 'POST', headers: { ...bearer(t.token), accept: HEROKU_ACCEPT, 'content-type': 'application/json' }, body: {} });
  if (!src.ok) return src;
  const putUrl = src.json && src.json.source_blob && src.json.source_blob.put_url;
  const getUrl = src.json && src.json.source_blob && src.json.source_blob.get_url;
  if (!putUrl || !getUrl) return { ok: false, error: 'Heroku آدرس آپلود سورس نداد.' };
  const tarball = path.join(require('node:os').tmpdir(), `mini-hermes-heroku-${Date.now()}.tgz`);
  const tarred = await new Promise((resolve) => {
    execFile('tar', ['-czf', tarball, '-C', dir, '.'], { timeout: 120000 }, (err, stdout, stderr) => {
      resolve(err ? { ok: false, error: `ساخت tarball نشد: ${String(stderr || err.message).slice(0, 200)}` } : { ok: true });
    });
  });
  if (!tarred.ok) return tarred;
  let tarBuf;
  try { tarBuf = fs.readFileSync(tarball); } catch { return { ok: false, error: 'tarball ساخته شد ولی خوانده نشد.' }; }
  try { fs.unlinkSync(tarball); } catch { /* ignore */ }
  const up = await apiCall(putUrl, fetchImpl, { method: 'PUT', headers: { 'content-type': 'application/gzip' }, body: tarBuf, timeoutMs: 120000 });
  if (!up.ok) return { ok: false, error: `آپلود سورس به Heroku نشد: ${up.error}` };
  const build = await apiCall(`${PLATFORMS.heroku.base}/apps/${encodeURIComponent(a)}/builds`, fetchImpl, {
    method: 'POST', headers: { ...bearer(t.token), accept: HEROKU_ACCEPT, 'content-type': 'application/json' }, body: { source_blob: { url: getUrl, version: opts.version || undefined } },
  });
  if (!build.ok) return build;
  const b = build.json || {};
  const got = await pollUntil(async () => {
    const cur = await apiCall(`${PLATFORMS.heroku.base}/apps/${encodeURIComponent(a)}/builds/${encodeURIComponent(b.id)}`, fetchImpl, { headers: { ...bearer(t.token), accept: HEROKU_ACCEPT } });
    if (!cur.ok) return cur;
    const stt = (cur.json || {}).status;
    if (stt === 'succeeded') return { ok: true, done: true, value: cur.json };
    if (stt === 'failed') return { ok: true, failed: true, error: 'بیلد Heroku خطا داد — لاگ بیلد را از داشبورد Heroku بخوان.', value: cur.json };
    return { ok: true, done: false, value: cur.json };
  }, { intervalMs: opts.intervalMs || 10000, timeoutMs: opts.timeoutMs || 900000, onProgress: opts.onProgress });
  if (!got.ok) return got;
  const appInfo = await apiCall(`${PLATFORMS.heroku.base}/apps/${encodeURIComponent(a)}`, fetchImpl, { headers: { ...bearer(t.token), accept: HEROKU_ACCEPT } });
  const webUrl = appInfo.ok && appInfo.json ? appInfo.json.web_url : null;
  const live = webUrl ? await verifyLiveUrl(webUrl, fetchImpl) : null;
  return { ok: true, source: 'Heroku Platform API', build: { id: b.id, status: 'succeeded' }, webUrl, live: live || { live: false, error: 'آدرسی برای بررسی زنده نبود.' }, note: live && live.ok ? 'آدرس زنده جواب داد — دیپلوی واقعاً بالا است.' : 'بیلد موفق شد ولی بررسی زنده موفق نبود؛ آدرس را خودت هم باز کن.' };
}

// ---------------------------------------------------------------------------
// Error diagnosis — parse a platform's own build log (or fetched log
// lines) and name the cause + the fix. Never invents a cause: when the
// log is missing or matches nothing, it says so.
// ---------------------------------------------------------------------------
const ERROR_PATTERNS = [
  { re: /cannot find module|module not found|failed to resolve|no such file or directory: .*node_modules/i, cause: 'یک ماژول/فایل پیدا نشد — معمولاً dependency نصب‌نشده یا import با مسیر اشتباه.', fix: 'package.json را چک کن (dependency جاافتاده؟)، مسیر import را با نام واقعی فایل مقایسه کن، و دوباره دیپلوی کن.' },
  { re: /command .* not found|sh: .* not found|npm err!.*missing script/i, cause: 'دستور بیلد یا اسکریپت npm پیدا نشد.', fix: 'build command و اسکریپت‌های package.json را چک کن — نام اسکریپت باید دقیقاً همان باشد که در package.json است.' },
  { re: /environment variable|env var.*(missing|undefined|not set)|referenceerror: process\.env/i, cause: 'یک متغیر محیطی ست نشده است.', fix: 'نام متغیر را از لاگ بردار و با set-env-var همان پلتفرم ست کن، بعد دوباره دیپلوی کن.' },
  { re: /out of memory|heap out of memory|javascript heap|killed.*(memory|oom)/i, cause: 'بیلد حافظه کم آورد (Out of Memory).', fix: 'بیلد را سبک کن (حذف dependency سنگین، بیلد مرحله‌ای) یا پلن با RAM بیشتر بگیر؛ روی Free معمولاً سقف RAM پایین است.' },
  { re: /eaddrinuse|port .* already in use|address already in use/i, cause: 'پورت اشغال است — اپ روی پورت ثابت گوش می‌دهد در حالی که پلتفرم پورت را خودش می‌دهد.', fix: 'اپ باید روی process.env.PORT گوش بدهد، نه یک پورت ثابت مثل 3000.' },
  { re: /permission denied|eacces/i, cause: 'خطای دسترسی به فایل/پوشه.', fix: 'فایل/پوشه‌ی موردنظر را چک کن؛ دیپلوی نباید به مسیرهای سیستمی بنویسد.' },
  { re: /failed to fetch|econnrefused|enotfound|network.*(error|timeout)|502|503/i, cause: 'خطای شبکه/اتصال هنگام بیلد — معمولاً سرویس بیرونی یا رجیستری در دسترس نبود.', fix: 'دوباره دیپلوی کن؛ اگر تکرار شد، آدرس سرویس بیرونی و دسترسی شبکه را چک کن.' },
  { re: /invalid.*(token|api key|auth)|401|unauthorized|forbidden/i, cause: 'توکن/کلید نامعتبر یا دسترسی ناکافی.', fix: 'توکن را تازه کن و مطمئن شو scope لازم را دارد؛ توکن منقضی‌شده همین خطا را می‌دهد.' },
  { re: /timeout|timed out|exceeded.*(time|limit)/i, cause: 'بیلد/دیپلوی از سقف زمانی گذشت.', fix: 'بیلد را سریع‌تر کن (کش dependency، حذف مرحله‌ی سنگین) یا سقف زمانی پلن را چک کن.' },
  { re: /framework.*not detected|no framework detected|could not detect/i, cause: 'پلتفرم فریم‌ورک پروژه را تشخیص نداد.', fix: 'framework را صریح در تنظیمات پروژه ست کن (یا vercel.json / netlify.toml اضافه کن).' },
];

function diagnoseLogText(logText) {
  const log = String(logText || '');
  if (!log.trim()) return { ok: false, error: 'لاگی برای بررسی نیست — اول لاگ بیلد را بگیر.' };
  for (const p of ERROR_PATTERNS) {
    if (p.re.test(log)) return { ok: true, diagnosed: true, cause: p.cause, fix: p.fix, matched: String(p.re) };
  }
  const tail = log.trim().split('\n').slice(-15).join('\n');
  return { ok: true, diagnosed: false, cause: 'لاگ با هیچ الگوی شناخته‌شده‌ای نخورد — علت را نمی‌شود حدس زد.', fix: 'آخر لاگ را بخوان (۱۵ خط آخر زیر است) و اگر خطا مشخص نیست، لاگ کامل را بفرست.', logTail: tail };
}

async function diagnoseDeployError(platform, target, fetchImpl, opts = {}) {
  const key = String(platform || '').toLowerCase();
  if (!PLATFORMS[key]) return { ok: false, error: `پلتفرم «${platform}» شناخته‌شده نیست.` };
  if (opts.logText) return { ...diagnoseLogText(opts.logText), platform: key };
  if (key === 'vercel' && target) {
    const logs = await vercelDeploymentLogs(target, fetchImpl, opts);
    if (!logs.ok) return { ...logs, note: 'لاگ Vercel خوانده نشد — لاگ را از داشبورد Vercel کپی کن و بده.' };
    return { ...diagnoseLogText(logs.log), platform: key, deploymentId: target };
  }
  return {
    ok: true, diagnosed: false, platform: key,
    cause: 'این پلتفرم لاگ بیلد را از API نمی‌دهد (یا endpoint لاگ آن تایید نشده) — لاگ را از داشبورد همان پلتفرم کپی کن و بده تا علتش را پیدا کنم.',
    fix: key === 'netlify' ? 'Netlify: Site → Deploys → دیپلوی موردنظر → Deploy log.' : key === 'railway' ? 'Railway: سرویس → Deployments → دیپلوی موردنظر → View logs.' : key === 'render' ? 'Render: سرویس → Logs (یا Events).' : key === 'fly' ? 'Fly.io: `fly logs -a <app>` یا داشبورد.' : key === 'heroku' ? 'Heroku: `heroku logs --tail -a <app>` یا داشبورد.' : 'Supabase: داشبورد پروژه → Edge Functions → Logs.',
  };
}

// ---------------------------------------------------------------------------
// Deploy a local directory — the one entry point the skill uses.
// Vercel + Netlify deploy from local files for real. Railway / Render /
// Fly.io / Heroku deploy from a Git repo or an image/tarball, so for them
// this returns the exact next step instead of faking a file deploy.
// ---------------------------------------------------------------------------
async function deployFromDir(platform, dir, args, fetchImpl, opts = {}) {
  const key = String(platform || '').toLowerCase();
  if (!PLATFORMS[key]) return { ok: false, error: `پلتفرم «${platform}» شناخته‌شده نیست. پلتفرم‌ها: ${Object.keys(PLATFORMS).join('، ')}.` };
  if (key === 'vercel') {
    let st;
    try { st = fs.statSync(dir); } catch { return { ok: false, error: `پوشه‌ی «${dir}» پیدا نشد.` }; }
    if (!st.isDirectory()) return { ok: false, error: `«${dir}» پوشه نیست.` };
    const files = walkDirFiles(dir, dir);
    const textFiles = [];
    for (const f of files) {
      const buf = fs.readFileSync(f.full);
      if (buf.length > 1024 * 1024) return { ok: false, error: `فایل «${f.rel}» بزرگ‌تر از ۱ مگابایت است؛ دیپلوی فایلی Vercel برای آن جواب نمی‌دهد — از gitSource یا \`vercel deploy\` استفاده کن.` };
      if (buf.includes(0)) return { ok: false, error: `فایل «${f.rel}» باینری است؛ دیپلوی فایلی Vercel فقط فایل متنی می‌گیرد — از gitSource یا \`vercel deploy\` استفاده کن.` };
      textFiles.push({ file: f.rel, data: buf.toString('utf8') });
    }
    if (!textFiles.length) return { ok: false, error: 'پوشه خالی است.' };
    return vercelCreateDeployment({ name: args.name, files: textFiles, target: args.target || 'production', framework: args.framework }, fetchImpl, opts);
  }
  if (key === 'netlify') {
    const siteId = String(args.siteId || '').trim();
    if (!siteId) return { ok: false, error: 'شناسه‌ی سایت Netlify را بده (اول netlifyCreateSite یا netlifyListSites).' };
    return netlifyDeployDir(siteId, dir, fetchImpl, opts);
  }
  if (key === 'heroku') {
    const app = String(args.app || '').trim();
    if (!app) return { ok: false, error: 'نام اپ Heroku را بده.' };
    return herokuDeployDir(app, dir, fetchImpl, opts);
  }
  if (key === 'fly') {
    return { ok: false, error: 'Fly.io از پوشه‌ی محلی مستقیم دیپلوی نمی‌کند — یا fly.toml در پوشه هست و flyCliDeploy (با flyctl) اجرا می‌شود، یا اول ایمیج را push کن و flyCreateMachine را صدا بزن.' };
  }
  if (key === 'railway') {
    return { ok: false, error: 'Railway از پوشه‌ی محلی مستقیم دیپلوی نمی‌کند — کد باید در گیت‌هاب باشد: اول با deployGit پوش کن (یا ریپو را بده)، بعد railwayCreateService با repo و railwayTriggerDeploy.' };
  }
  if (key === 'render') {
    return { ok: false, error: 'Render از پوشه‌ی محلی مستقیم دیپلوی نمی‌کند — کد باید در گیت‌هاب باشد: اول با deployGit پوش کن، بعد renderCreateService با repo یا renderTriggerDeploy.' };
  }
  if (key === 'supabase') {
    return { ok: false, error: 'Supabase هاست فایل استاتیک نیست — برای سایت، Vercel یا Netlify را بگیر؛ برای فانکشن، supabaseDeployFunction با slug و پوشه‌ی فانکشن.' };
  }
  return { ok: false, error: `دیپلوی از پوشه برای «${key}» پیاده نشده است.` };
}

// ---------------------------------------------------------------------------
// CLI status — which deploy CLIs are actually installed on this box.
// Pure presence check (command -v + --version); never runs a deploy.
// ---------------------------------------------------------------------------
const CLI_TOOLS = [
  { tool: 'vercel', label: 'Vercel CLI', versionArgs: ['--version'] },
  { tool: 'netlify', label: 'Netlify CLI', versionArgs: ['--version'] },
  { tool: 'supabase', label: 'Supabase CLI', versionArgs: ['--version'] },
  { tool: 'railway', label: 'Railway CLI', versionArgs: ['--version'] },
  { tool: 'fly', label: 'flyctl', versionArgs: ['version'] },
  { tool: 'render', label: 'Render CLI', versionArgs: ['--version'] },
  { tool: 'heroku', label: 'Heroku CLI', versionArgs: ['--version'] },
];

function cliStatus() {
  return Promise.all(CLI_TOOLS.map((c) => new Promise((resolve) => {
    execFile(c.tool, c.versionArgs, { timeout: 15000 }, (err, stdout) => {
      if (err && err.code === 'ENOENT') return resolve({ tool: c.tool, label: c.label, installed: false });
      if (err) return resolve({ tool: c.tool, label: c.label, installed: true, version: null, note: `اجرا شد ولی نسخه خوانده نشد: ${String(err.message).slice(0, 80)}` });
      resolve({ tool: c.tool, label: c.label, installed: true, version: String(stdout || '').trim().split('\n')[0].slice(0, 80) || null });
    });
  })));
}

module.exports = {
  PLATFORMS, platformInfo, listPlatforms, tokenFor, missingTokenError,
  verifyLiveUrl, pollUntil,
  vercelListProjects, vercelListDeployments, vercelGetDeployment,
  vercelDeploymentLogs, vercelCreateDeployment, vercelWaitReady,
  vercelSetEnvVar, vercelDeleteDeployment,
  netlifyListSites, netlifyGetSite, netlifyCreateSite, netlifyListDeploys,
  netlifyGetDeploy, netlifyDeployDir, netlifyListAccounts,
  netlifySetEnvVar, netlifyGetEnvVars, netlifyDeleteSite,
  supabaseMgmtListProjects, supabaseMgmtGetProject, supabaseMgmtListOrganizations,
  supabaseMgmtCreateProject, supabaseMgmtRunQuery, supabaseMgmtListFunctions,
  supabaseDeployFunction, supabaseMgmtListSecrets, supabaseMgmtSetSecret,
  supabaseListBuckets, supabaseCreateBucket,
  railwayGql, railwayMe, railwayListWorkspaces, railwayListProjects,
  railwayGetProject, railwayCreateProject, railwayCreateService,
  railwaySetEnvVar, railwayTriggerDeploy, railwayListDeployments,
  railwayCreatePostgres,
  renderListOwners, renderListServices, renderGetService, renderCreateService,
  renderTriggerDeploy, renderListDeploys, renderGetDeploy, renderSetEnvVars,
  renderListPostgres, renderCreatePostgres,
  flyListApps, flyCreateApp, flyListMachines, flyCreateMachine,
  flyAllocateIp, flySetSecrets, flyCliDeploy,
  herokuListApps, herokuCreateApp, herokuGetConfigVars, herokuSetConfigVars,
  herokuListDynos, herokuRestartDyno, herokuDeployDir,
  diagnoseLogText, diagnoseDeployError, deployFromDir, cliStatus,
};
