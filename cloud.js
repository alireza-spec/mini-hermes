// cloud.js — Mini-Hermes v6 Cloudflare + Supabase clients.
//
// Real REST calls, no SDKs, no extra dependencies. Credentials come
// ONLY from env and are never logged:
// - Cloudflare: CLOUDFLARE_API_TOKEN (+ CLOUDFLARE_ACCOUNT_ID).
// - Supabase: SUPABASE_URL + SUPABASE_ANON_KEY (or SUPABASE_SERVICE_ROLE_KEY).
// Without them the function fails honestly naming exactly which env
// var is missing. Every function takes an injectable fetch.
'use strict';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const CF_BASE = (process.env.CLOUDFLARE_API_BASE || 'https://api.cloudflare.com/client/v4').replace(/\/$/, '');

async function cfCall(path, fetchImpl, opts = {}) {
  const token = process.env.CLOUDFLARE_API_TOKEN || '';
  if (!token) return { ok: false, error: 'توکن Cloudflare تنظیم نشده (CLOUDFLARE_API_TOKEN)؛ از داشبورد Cloudflare یک API Token بساز و بده.' };
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 20000);
  let res;
  try {
    res = await run(`${CF_BASE}${path}`, {
      method: opts.method || 'GET',
      headers: { 'user-agent': UA, authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(opts.headers || {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `ارتباط با Cloudflare برقرار نشد: ${String(err.message || err).slice(0, 120)}` };
  }
  clearTimeout(timer);
  let j = {};
  try { j = await res.json(); } catch { j = {}; }
  if (!res.ok || j.success === false) {
    const msg = (j.errors && j.errors[0] && j.errors[0].message) || `HTTP ${res.status}`;
    return { ok: false, error: `Cloudflare رد کرد: ${String(msg).slice(0, 200)}` };
  }
  return { ok: true, result: j.result, resultInfo: j.result_info || null };
}

function cfAccountId() {
  return process.env.CLOUDFLARE_ACCOUNT_ID || '';
}

async function cloudflareListWorkers(fetchImpl) {
  const account = cfAccountId();
  if (!account) return { ok: false, error: 'شناسه‌ی حساب Cloudflare تنظیم نشده (CLOUDFLARE_ACCOUNT_ID)؛ توکن به‌تنهایی کافی نیست.' };
  const r = await cfCall(`/accounts/${encodeURIComponent(account)}/workers/scripts`, fetchImpl);
  if (!r.ok) return r;
  const scripts = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', count: scripts.length, workers: scripts.map((w) => ({ id: w.id, name: w.id, createdOn: w.created_on, modifiedOn: w.modified_on, usageModel: w.usage_model || null })) };
}

async function cloudflareWorker(name, fetchImpl) {
  const account = cfAccountId();
  if (!account) return { ok: false, error: 'شناسه‌ی حساب Cloudflare تنظیم نشده (CLOUDFLARE_ACCOUNT_ID).' };
  const n = String(name || '').trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(n)) return { ok: false, error: 'نام ورکر درست نیست.' };
  const r = await cfCall(`/accounts/${encodeURIComponent(account)}/workers/scripts/${encodeURIComponent(n)}`, fetchImpl);
  if (!r.ok) return r;
  return { ok: true, source: 'Cloudflare API', worker: r.result };
}

async function cloudflareListZones(fetchImpl) {
  const r = await cfCall('/zones?per_page=20', fetchImpl);
  if (!r.ok) return r;
  const zones = Array.isArray(r.result) ? r.result : [];
  return { ok: true, source: 'Cloudflare API', count: zones.length, zones: zones.map((z) => ({ id: z.id, name: z.name, status: z.status, plan: z.plan && z.plan.name })) };
}

// --- Supabase --------------------------------------------------------------
function supabaseConfig() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
  return { url, key };
}

function validTable(t) {
  return /^[A-Za-z0-9_]{1,64}$/.test(String(t || ''));
}

async function supabaseQuery(table, fetchImpl, opts = {}) {
  const { url, key } = supabaseConfig();
  if (!url || !key) return { ok: false, error: 'اتصال Supabase تنظیم نشده — SUPABASE_URL و SUPABASE_ANON_KEY (یا SUPABASE_SERVICE_ROLE_KEY) لازم است؛ از داشبورد پروژه‌ی Supabase بگیر.' };
  if (!validTable(table)) return { ok: false, error: 'نام جدول درست نیست (فقط حروف، عدد و _).' };
  const params = new URLSearchParams();
  params.set('select', String(opts.select || '*'));
  if (opts.limit) params.set('limit', String(opts.limit));
  if (opts.order) params.set('order', String(opts.order));
  for (const [k, v] of Object.entries(opts.eq || {})) params.set(k, `eq.${v}`);
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 20000);
  let res;
  try {
    res = await run(`${url}/rest/v1/${table}?${params.toString()}`, {
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `ارتباط با Supabase برقرار نشد: ${String(err.message || err).slice(0, 120)}` };
  }
  clearTimeout(timer);
  let j = null;
  try { j = await res.json(); } catch { j = null; }
  if (!res.ok) {
    const msg = (j && (j.message || j.error)) || `HTTP ${res.status}`;
    return { ok: false, error: `Supabase رد کرد: ${String(msg).slice(0, 200)}` };
  }
  return { ok: true, source: 'Supabase', table, rows: Array.isArray(j) ? j : [], count: Array.isArray(j) ? j.length : 0 };
}

async function supabaseInsert(table, row, fetchImpl) {
  const { url, key } = supabaseConfig();
  if (!url || !key) return { ok: false, error: 'اتصال Supabase تنظیم نشده — SUPABASE_URL و SUPABASE_ANON_KEY (یا SUPABASE_SERVICE_ROLE_KEY) لازم است.' };
  if (!validTable(table)) return { ok: false, error: 'نام جدول درست نیست (فقط حروف، عدد و _).' };
  if (!row || typeof row !== 'object' || Array.isArray(row)) return { ok: false, error: 'ردیف درج باید یک شیء باشد.' };
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let res;
  try {
    res = await run(`${url}/rest/v1/${table}`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json', prefer: 'return=representation' },
      body: JSON.stringify(row),
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: `ارتباط با Supabase برقرار نشد: ${String(err.message || err).slice(0, 120)}` };
  }
  clearTimeout(timer);
  let j = null;
  try { j = await res.json(); } catch { j = null; }
  if (!res.ok) {
    const msg = (j && (j.message || j.error)) || `HTTP ${res.status}`;
    return { ok: false, error: `Supabase رد کرد: ${String(msg).slice(0, 200)}` };
  }
  return { ok: true, source: 'Supabase', table, rows: Array.isArray(j) ? j : [j] };
}

module.exports = {
  cloudflareListWorkers, cloudflareWorker, cloudflareListZones,
  supabaseQuery, supabaseInsert,
};
