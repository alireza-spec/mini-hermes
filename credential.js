// credential.js — Mini-Hermes v6 credential setup (secure intake).
//
// The skill file's rule, implemented for real: a secret is NEVER
// written to memory, notes, a log, or chat — only into its proper
// destination. The intake flow is:
//   setup(label, kind)  -> a pending intake (label + kind + how-to
//                          instructions, stored in credentials.local.json)
//   store(label, value) -> the VALUE goes only into the transient
//                          in-memory store (secrets.js: one read, then
//                          gone, max 1 h, never on disk); the intake is
//                          marked received with a timestamp, value-free.
//   list()/status()     -> labels + timestamps only, never values.
// A value can be consumed exactly once via secrets.get() by the
// destination that needs it (e.g. a webhook setter or .env writer).
// Nothing here prints, logs, or persists a value.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const secrets = require('./secrets');

const STORE_FILE = process.env.CREDENTIALS_FILE || path.join(__dirname, 'credentials.local.json');

const KINDS = {
  bot_token: { label: 'توکن ربات (BotFather)', hint: 'توکن را در چت خصوصی بفرست؛ فقط یک بار خوانده می‌شود و بعد پاک می‌شود.' },
  api_key: { label: 'کلید API', hint: 'کلید را در چت خصوصی بفرست؛ فقط یک بار خوانده می‌شود و بعد پاک می‌شود.' },
  api_id_hash: { label: 'api_id و api_hash (my.telegram.org)', hint: 'api_id و api_hash را جدا بفرست؛ هر کدام فقط یک بار خوانده می‌شود.' },
  webhook: { label: 'وب‌هوک / آدرس سرور', hint: 'آدرس عمومی سرور (https) را بده تا setWebhook با همان مقدار تنظیم شود.' },
  password: { label: 'رمز', hint: 'رمز را در چت خصوصی بفرست؛ ذخیره نمی‌شود، فقط یک بار برای ورود استفاده می‌شود.' },
  other: { label: 'راز دیگر', hint: 'مقدار را در چت خصوصی بفرست؛ فقط یک بار خوانده می‌شود و بعد پاک می‌شود.' },
};

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object' && Array.isArray(j.intakes)) return j;
  } catch { /* start empty */ }
  return { intakes: [] };
}

function save(data) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] credentials save failed:', err.message); }
}

function setupCredential(userId, label, kind) {
  const lab = String(label || '').trim().slice(0, 80);
  if (!lab) return { ok: false, error: 'برچسب راز را بگو (مثلاً «توکن ربات دوم»).' };
  const k = KINDS[kind] ? kind : 'other';
  const data = load();
  const existing = data.intakes.find((x) => x.userId === userId && x.label === lab);
  if (existing && existing.status === 'pending') return { ok: false, error: `«${lab}» از قبل در انتظار دریافت است.` };
  const item = { label: lab, kind: k, kindLabel: KINDS[k].label, userId, status: 'pending', createdAt: new Date().toISOString(), receivedAt: null };
  data.intakes = data.intakes.filter((x) => !(x.userId === userId && x.label === lab));
  data.intakes.push(item);
  save(data);
  return { ok: true, intake: item, hint: KINDS[k].hint, note: 'مقدار هیچ‌جا ذخیره نمی‌شود؛ فقط برچسب و زمان ثبت می‌شود.' };
}

function storeCredential(userId, label, value, ttlSec) {
  const lab = String(label || '').trim();
  const data = load();
  const intake = data.intakes.find((x) => x.userId === userId && x.label === lab);
  if (!intake) return { ok: false, error: `اول با setup برای «${lab}» یک درخواست ثبت کن؛ بدون آن مقداری نمی‌گیرم.` };
  if (intake.status !== 'pending') return { ok: false, error: `«${lab}» قبلاً دریافت شده (وضعیت: ${intake.status})؛ برای مقدار تازه یک درخواست تازه ثبت کن.` };
  const put = secrets.put(lab, value, ttlSec);
  if (!put.ok) return put;
  intake.status = 'received';
  intake.receivedAt = new Date().toISOString();
  save(data);
  return { ok: true, label: lab, ttlSec: put.ttlSec, expiresAt: put.expiresAt, note: 'مقدار فقط در حافظه است؛ بعد از یک بار خواندن پاک می‌شود. این‌جا فقط برچسب و زمان ثبت شد.' };
}

function listCredentials(userId) {
  const data = load();
  return { ok: true, intakes: data.intakes.filter((x) => x.userId === userId).map((x) => ({ label: x.label, kind: x.kind, kindLabel: x.kindLabel, status: x.status, createdAt: x.createdAt, receivedAt: x.receivedAt })) };
}

function credentialStatus(userId, label) {
  const data = load();
  const x = data.intakes.find((i) => i.userId === userId && i.label === String(label || '').trim());
  if (!x) return { ok: false, error: `درخواستی برای «${label}» ثبت نشده.` };
  return { ok: true, label: x.label, kind: x.kind, kindLabel: x.kindLabel, status: x.status, createdAt: x.createdAt, receivedAt: x.receivedAt };
}

module.exports = { STORE_FILE, KINDS, setupCredential, storeCredential, listCredentials, credentialStatus };
