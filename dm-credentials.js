// dm-credentials.js — Mini-Hermes v6.5 SHARED DM credential intake.
//
// THE ONE intake for every token/key/password the owner hands the bot
// in its own DM. No per-service intakes — Cloudflare tokens, GitHub
// tokens, SubSource keys, exchange keys and anything else all come
// through here. (User order 2026-12-02 00:20: he will NOT give tokens
// in Muse chat — the bot's own DM is his, it is safe.)
//
// Rules (v2 secrets policy, kept and extended):
//  - DM-ONLY: a credential sent in a group is refused with a plain
//    message ("کلیدها فقط در چت خصوصی پذیرفته می‌شوند.") — never
//    stored, never acknowledged beyond that line.
//  - ALLOWLISTED users only. Anyone else is ignored silently.
//  - APPROVAL GATE (user order 2026-12-02 00:20): pasting a credential
//    only PROPOSES the store (proposeStore). Nothing is stored until
//    he taps تایید (or says it) — confirmStore runs on the yes-branch
//    and consumes the proposal once. لغو or 5-minute expiry drops it.
//  - LABELS ONLY in every confirmation, list, log and error: the
//    confirmation is «توکن کلادفلر ذخیره شد» — the value is never
//    echoed, never shown, never logged, never repeated in chat history.
//  - TOKENS/KEYS are stored DURABLY in secrets.local.json, chmod 600,
//    gitignored — the same file/format server.js has used since
//    2026-12-01 02:02 (this module IS that store now; server.js
//    delegates to it). Values are read back only by the client that
//    needs them (cloudflare.js resolveAuth: env first, then this store).
//  - PASSWORDS are NEVER stored on disk: they live only in the
//    transient in-memory store (secrets.js, one read, max 10 min) for
//    a single login, then gone.
//  - A secret sent in Telegram stays in that chat's history — Soma's
//    Saved Messages stays the safest route for the most sensitive
//    ones; the DM intake is his choice, not a downgrade of that advice.
//
// This module has no Telegram dependency: server.js supplies the send
// and the allowlist decision; the module decides and stores. Tests can
// drive it directly with a temp SECRETS_FILE_PATH.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const secrets = require('./secrets');

const STORE_FILE = process.env.SECRETS_FILE_PATH || path.join(__dirname, 'secrets.local.json');
const DM_ONLY_TEXT = 'کلیدها فقط در چت خصوصی پذیرفته می‌شوند.';
const PROPOSAL_TTL_MS = 5 * 60 * 1000;
const INTAKE_TTL_MS = 10 * 60 * 1000;

// Canonical labels. ANY label is accepted (generic intake), but these
// are the ones clients resolve by name — and the ones /addkey suggests.
const KNOWN_LABELS = {
  'cloudflare-token': { kind: 'token', env: 'CLOUDFLARE_API_TOKEN', fa: 'توکن Cloudflare' },
  'cloudflare-account-id': { kind: 'id', env: 'CLOUDFLARE_ACCOUNT_ID', fa: 'شناسه‌ی حساب Cloudflare' },
  'github-token': { kind: 'token', env: 'GITHUB_TOKEN', fa: 'توکن GitHub' },
  'subsource-key': { kind: 'api_key', env: 'SUBSOURCE_API_KEY', fa: 'کلید SubSource' },
  'telegram-bot-token': { kind: 'token', env: 'TELEGRAM_BOT_TOKEN', fa: 'توکن ربات تلگرام' },
  'gemini-api-key': { kind: 'api_key', env: 'GEMINI_API_KEY', fa: 'کلید Gemini' },
};

const KINDS = {
  token: { fa: 'توکن', durable: true },
  api_key: { fa: 'کلید API', durable: true },
  id: { fa: 'شناسه', durable: true },
  password: { fa: 'رمز', durable: false },
  other: { fa: 'راز', durable: true },
};

function kindOf(label, kind) {
  if (kind && KINDS[kind]) return kind;
  const known = KNOWN_LABELS[String(label || '').trim()];
  return known ? known.kind : 'other';
}

function validLabel(label) {
  const lab = String(label || '').trim();
  if (!/^[A-Za-z0-9_\-آ-ی\u200C]{1,64}$/.test(lab)) return { ok: false, error: 'نام کلید درست نیست (حروف، عدد، _ و - ، حداکثر ۶۴ حرف).' };
  return { ok: true, label: lab };
}

// ---------------------------------------------------------------------------
// Durable store: secrets.local.json, { version: 1, secrets: {label: value} },
// chmod 600. Fresh read on every operation — no stale in-memory copy.
// ---------------------------------------------------------------------------
function loadStore() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && j.secrets && typeof j.secrets === 'object') return { version: 1, secrets: j.secrets };
  } catch { /* start empty */ }
  return { version: 1, secrets: {} };
}

function saveStore(data) {
  fs.writeFileSync(STORE_FILE, JSON.stringify(data), { mode: 0o600 });
  try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* already 600 */ }
}

function getSecret(label) {
  const v = validLabel(label);
  if (!v.ok) return v;
  const store = loadStore();
  const value = store.secrets[v.label];
  if (value === undefined) return { ok: false, error: `کلیدی با نام ${v.label} ذخیره نشده.` };
  return { ok: true, label: v.label, value };
}

function listLabels() {
  return { ok: true, labels: Object.keys(loadStore().secrets).sort() };
}

// Durable write — called ONLY from confirmStore (after his approval).
// Never called with a value that came from anywhere but the transient hold.
function storeSecret(label, value) {
  const v = validLabel(label);
  if (!v.ok) return v;
  if (typeof value !== 'string' || !value) return { ok: false, error: 'مقدار راز خالی است.' };
  const store = loadStore();
  store.secrets[v.label] = value.slice(0, 4096);
  saveStore(store);
  return { ok: true, label: v.label };
}

function deleteSecret(label) {
  const v = validLabel(label);
  if (!v.ok) return v;
  const store = loadStore();
  if (store.secrets[v.label] === undefined) return { ok: false, error: `کلیدی با نام ${v.label} ذخیره نشده.` };
  delete store.secrets[v.label];
  saveStore(store);
  return { ok: true, label: v.label };
}

// ---------------------------------------------------------------------------
// Parse a secret message (same forms server.js has accepted since v2):
//   store: "ذخیره <label>: <value>" / "کلید <label>: <value>" /
//          "توکن <label>: <value>" / "save <label>: <value>"
//   get:   "کلید <label> رو بده" / "بده کلید <label>" / "give key <label>"
// ---------------------------------------------------------------------------
function parseSecretMessage(text) {
  const t = (text || '').trim();
  const store = t.match(/^(?:ذخیره|کلید|توکن|پسورد|save|key|token)\s+([A-Za-z0-9_\-آ-ی\u200C]{1,64})\s*[:=]\s*(.+)$/s);
  if (store) {
    const value = store[2].trim();
    if (value) return { kind: 'store', label: store[1].trim(), value: value.slice(0, 4096) };
    return null;
  }
  const get = t.match(/^(?:کلید|توکن|پسورد|key|token)\s+([A-Za-z0-9_\-آ-ی\u200C]{1,64})\s+(?:رو|را)?\s*بده\s*$/)
    || t.match(/^بده\s+(?:کلید|توکن|پسورد|key|token)\s+([A-Za-z0-9_\-آ-ی\u200C]{1,64})\s*$/)
    || t.match(/^(?:give|show)\s+(?:key|token)\s+([A-Za-z0-9_\-آ-ی\u200C]{1,64})\s*$/i);
  if (get) return { kind: 'get', label: get[1].trim() };
  return null;
}

// ---------------------------------------------------------------------------
// Guided intake (/addkey): beginIntake records that the next DM from
// this user IS the value for this label. 10-minute expiry, in-memory.
// ---------------------------------------------------------------------------
const intakes = new Map(); // userId -> { label, kind, expiresAt }
function beginIntake(userId, label, kind) {
  const v = validLabel(label);
  if (!v.ok) return v;
  const k = kindOf(v.label, kind);
  intakes.set(userId, { label: v.label, kind: k, expiresAt: Date.now() + INTAKE_TTL_MS });
  setTimeout(() => { const it = intakes.get(userId); if (it && it.label === v.label) intakes.delete(userId); }, INTAKE_TTL_MS).unref?.();
  const known = KNOWN_LABELS[v.label];
  return {
    ok: true, label: v.label, kind: k,
    prompt: known
      ? `«${known.fa}» را بفرست — فقط همین مقدار، در همین چت خصوصی. بعد از فرستادن، کارت تایید می‌آید و فقط با تایید تو ذخیره می‌شود.`
      : `مقدار «${v.label}» را بفرست — فقط همین مقدار، در همین چت خصوصی. بعد از فرستادن، کارت تایید می‌آید و فقط با تایید تو ذخیره می‌شود.`,
  };
}
function pendingIntake(userId) {
  const it = intakes.get(userId);
  if (!it) return null;
  if (Date.now() > it.expiresAt) { intakes.delete(userId); return null; }
  return it;
}
function cancelIntake(userId) {
  const had = intakes.delete(userId);
  return { ok: had };
}

// ---------------------------------------------------------------------------
// Gated store: proposeStore holds the value ONLY in the transient
// in-memory store (secrets.js, one read, 5 min) and returns the
// proposal for the تایید/لغو card. NOTHING is written to disk here.
// confirmStore (yes-branch only) consumes the hold exactly once and
// writes the durable store — or, for passwords, confirms the transient
// hold and writes nothing at all.
// ---------------------------------------------------------------------------
const pendingStores = new Map(); // `${userId}:${label}` -> { kind, expiresAt }
function proposeStore({ userId, label, value, kind, isPrivate, isAllowed }) {
  if (!isPrivate) return { ok: false, refused: 'group', error: DM_ONLY_TEXT };
  if (!isAllowed) return { ok: false, refused: 'not-allowed', error: '' };
  const v = validLabel(label);
  if (!v.ok) return v;
  if (typeof value !== 'string' || !value.trim()) return { ok: false, error: 'مقدار خالی است.' };
  const k = kindOf(v.label, kind);
  const key = `dm-pending:${v.label}`;
  const put = secrets.put(key, value.trim(), Math.floor(PROPOSAL_TTL_MS / 1000));
  if (!put.ok) return put;
  pendingStores.set(`${userId}:${v.label}`, { kind: k, expiresAt: Date.now() + PROPOSAL_TTL_MS });
  setTimeout(() => pendingStores.delete(`${userId}:${v.label}`), PROPOSAL_TTL_MS).unref?.();
  const fa = KINDS[k].fa;
  const detail = k === 'password'
    ? `رمز «${v.label}» فقط برای یک بار ورود نگه داشته شود؟ (روی دیسک ذخیره نمی‌شود؛ بعد از یک بار خواندن پاک می‌شود.)`
    : `${fa} «${v.label}» ذخیره شود؟ (فقط نامش تایید می‌شود؛ مقدار هیچ‌جا نشان داده نمی‌شود.)`;
  return {
    ok: true, needsConfirm: true, confirmKind: 'secret-store', confirmDetail: detail,
    label: v.label, kind: k, durable: KINDS[k].durable,
    note: 'هنوز چیزی ذخیره نشده — فقط با تایید تو ذخیره می‌شود.',
  };
}

function confirmStore({ userId, label }) {
  const v = validLabel(label);
  if (!v.ok) return v;
  const rec = pendingStores.get(`${userId}:${v.label}`);
  pendingStores.delete(`${userId}:${v.label}`);
  if (!rec) return { ok: false, error: `درخواستی برای «${v.label}» پیدا نشد (شاید زمان تایید گذشته — دوباره بفرست).` };
  if (Date.now() > rec.expiresAt) return { ok: false, error: 'زمان تایید گذشت — دوباره بفرست.' };
  if (rec.kind === 'password') {
    // Passwords are never written to disk. Move the hold from the
    // proposal key to the consumable key: one read (login), then gone.
    const got = secrets.get(`dm-pending:${v.label}`);
    if (!got.ok) return { ok: false, error: 'زمان تایید گذشت — دوباره بفرست.' };
    secrets.put(`dm:${v.label}`, got.value, Math.floor(INTAKE_TTL_MS / 1000));
    return { ok: true, label: v.label, kind: 'password', stored: 'transient', note: `رمز «${v.label}» فقط برای یک بار ورود نگه داشته شد و روی دیسک ذخیره نشد.` };
  }
  const got = secrets.get(`dm-pending:${v.label}`);
  if (!got.ok) return { ok: false, error: 'زمان تایید گذشت — دوباره بفرست.' };
  const saved = storeSecret(v.label, got.value);
  if (!saved.ok) return saved;
  return { ok: true, label: v.label, kind: rec.kind, stored: 'durable', note: `«${v.label}» ذخیره شد.` };
}

function cancelStore({ userId, label }) {
  const v = validLabel(label);
  if (!v.ok) return v;
  pendingStores.delete(`${userId}:${v.label}`);
  secrets.remove(`dm-pending:${v.label}`);
  intakes.delete(userId);
  return { ok: true, label: v.label, note: 'لغو شد؛ هیچ چیزی ذخیره نشد.' };
}

// One-read transient value for a password login (consumed by the login
// step, never stored, never returned to chat).
function takePassword(label) {
  const v = validLabel(label);
  if (!v.ok) return v;
  return secrets.get(`dm:${v.label}`);
}

function knownLabelsText() {
  const lines = Object.entries(KNOWN_LABELS).map(([label, info]) => `• ${label} — ${info.fa}`);
  return `کلیدهای شناخته‌شده:\n${lines.join('\n')}\n(هر نام دیگری هم قبول است — فقط نامش را بگو.)`;
}

module.exports = {
  STORE_FILE, DM_ONLY_TEXT, KNOWN_LABELS, KINDS,
  validLabel, kindOf, loadStore, saveStore, getSecret, listLabels,
  storeSecret, deleteSecret, parseSecretMessage,
  beginIntake, pendingIntake, cancelIntake,
  proposeStore, confirmStore, cancelStore, takePassword,
  knownLabelsText,
};
