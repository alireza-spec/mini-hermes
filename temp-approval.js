// temp-approval.js — Mini-Hermes v6.4 APPROVAL GATE for the
// TEMP-EMAIL + TEMP-NUMBER section.
//
// APPROVAL-GATE RULE (user order 2026-12-02 00:20, governing gate
// for the whole port): «without ANY limitation, but with his own
// permission and his own confirmation» — NOTHING consequential
// happens without his explicit approval.
//
// What is consequential here (needs a proposal + his tap on تایید):
//   - temp-email `new` — creating a temp email is creating a real
//     account on an outside service (GuerrillaMail / mail.tm /
//     1secmail) on his behalf.
//   - temp-email `use` / temp-numbers `use` — using a temp email or
//     temp number + its code in a signup/verification flow on his
//     behalf (the code is released for ONE named purpose only).
//   - temp-number-buy (paid purchase) — machinery exists here, but
//     the buy API is NOT connected yet, so the skills.js wiring does
//     NOT surface a buy proposal at all: a تایید button that leads
//     to "not connected" would be a dead button (umbrella order).
//     When the buy flow lands, it must go through propose/execute
//     here with a price cap.
//
// What is READ-ONLY (no approval): list / check / read / inbox /
// wait / code / balance. Reading an inbox or polling for a code
// changes nothing outside the bot.
//
// THE v2 PENDING-ACTION DESIGN (reused, not rebuilt): the bot's
// server.js already has pendingActions — one id, one 5-minute
// expiry, تایید / لغو buttons (confirm:${id}:yes/no), single-use
// (deleted on confirm), and approval phrases in chat ("انجام بده",
// "تایید می‌کنم", …) that consume a pending proposal immediately
// with NO second confirmation round. This module is the SKILL-LAYER
// half of that design:
//
//   1. skills.js returns a PROPOSAL, never executes:
//      { ok:true, needsApproval:true, kind, approvalId,
//        proposalText, confirmDetail, executeArgs, expiresInSec:300 }
//   2. The server layer (parent/presentation worker owns server.js)
//      turns it into a card with createConfirm(kind, detail) —
//      تایید / لغو buttons — and registers it in pendingActions.
//   3. On his tap (or an approval phrase), the server re-invokes
//      runSkill with executeArgs + approved:true.
//   4. executeApproved() validates the record (exists, kind
//      matches, same userId, not expired, not consumed), marks it
//      CONSUMED *before* running, then runs the real function ONCE.
//      A replayed, expired, foreign or already-consumed approvalId
//      is refused by name — the work never runs twice.
//
// The modules (temp-email.js / temp-number.js) stay ungated
// libraries; the GATE lives at the skills.js dispatch layer, which
// is the bot's only entry point. Any caller that bypasses skills.js
// bypasses the gate — the bot never calls the modules directly.
//
// No keys, no money, no persistence: records live in memory only
// and die with the process (like server.js pendingActions).
'use strict';

const APPROVAL_TTL_MS = 5 * 60 * 1000; // same 5-minute expiry as server.js pendingActions
const records = new Map(); // approvalId -> record
let approvalCounter = 0;

function nowIso() { return new Date().toISOString(); }

function proposalTextFor(kind, args) {
  if (kind === 'temp-email-create') {
    return `یک ایمیل موقت تازه ساخته شود؟\nسرویس: ${args.provider || 'guerrillamail'}\nاین یک حساب موقت واقعی در سرویس بیرونی است — فقط برای ثبت‌نام یک‌بارمصرفی که تو خواسته‌ای، نه اسپم و نه دور زدن ممنوعیت.`;
  }
  if (kind === 'temp-email-use') {
    return `ایمیل موقت «${args.address || ''}» با کدش برای «${args.purpose || args.service || 'ثبت‌نام/تایید'}» استفاده شود؟\nکد: ${args.code || '(از اینباکس خوانده می‌شود)'}\nاین تایید فقط برای همین یک کار است — بعد از مصرف، دوباره باید تایید کنی.`;
  }
  if (kind === 'temp-number-use') {
    return `شماره‌ی موقت ${args.number || ''} (${args.site || ''}) با کدش برای «${args.purpose || args.service || 'ثبت‌نام/تایید'}» استفاده شود؟\nکد: ${args.code || '(از اینباکس خوانده می‌شود)'}\nهشدار: این شماره عمومی است — کدش را همه می‌بینند. این تایید فقط برای همین یک کار است.`;
  }
  if (kind === 'temp-number-buy') {
    return `یک شماره‌ی خصوصی پولی خریده شود؟\nسرویس: ${args.provider || ''} — ${args.service || ''} — کشور: ${args.country || ''} — سقف قیمت: ${args.maxPrice || ''}\nتوجه: خرید پولی هنوز به درگاه وصل نیست؛ با تایید هم پولی خرج نمی‌شود.`;
  }
  return 'این کار انجام شود؟';
}

// Create a single-use approval record. Returns the proposal the
// caller shows as a تایید/لغو card. NOTHING has run yet.
function propose(kind, userId, args, opts) {
  const id = `a${Date.now()}-${++approvalCounter}`;
  const ttl = (opts && opts.expiresInMs) || APPROVAL_TTL_MS;
  const record = {
    id, kind, userId: userId === undefined || userId === null ? 0 : userId,
    args: { ...(args || {}) },
    createdAt: nowIso(), expiresAt: new Date(Date.now() + ttl).toISOString(),
    expiresAtMs: Date.now() + ttl, consumed: false, status: 'pending',
  };
  records.set(id, record);
  const skill = kind.startsWith('temp-email') ? 'temp-email' : 'temp-numbers';
  const action = kind === 'temp-email-create' ? 'new' : kind === 'temp-number-buy' ? 'get' : 'use';
  return {
    ok: true, needsApproval: true, kind, approvalId: id,
    proposalText: proposalTextFor(kind, record.args),
    confirmDetail: kind === 'temp-email-create'
      ? `ایمیل موقت (${record.args.provider || 'guerrillamail'})`
      : kind === 'temp-number-buy'
        ? `خرید شماره (${record.args.provider || ''}، سقف ${record.args.maxPrice || '؟'})`
        : `${record.args.address || record.args.number || ''} برای ${record.args.purpose || record.args.service || 'ثبت‌نام/تایید'}`,
    executeArgs: { action, ...record.args, approvalId: id },
    skill, expiresInSec: Math.round(ttl / 1000),
    note: 'بدون تایید تو هیچ کاری انجام نمی‌شود — تایید فقط یک‌بار مصرف می‌شود و بعد از ۵ دقیقه می‌سوزد.',
  };
}

function getRecord(approvalId) {
  const r = records.get(String(approvalId || ''));
  if (!r) return null;
  if (r.consumed) return { ...r, expiredReason: 'consumed' };
  if (Date.now() > r.expiresAtMs) return { ...r, expiredReason: 'expired' };
  return r;
}

// Find the newest pending (unconsumed, unexpired) record of a kind for
// a user whose args match every key in `match` (e.g. { name }). Used
// by the confirmed re-run path: server.js's skill-confirm card re-runs
// the skill with only flat text + confirmed:true (no approvalId), so
// the dispatcher locates the record by kind + target instead of by
// id. Returns the record or null. Does NOT consume — the caller still
// goes through executeApproved(), which is the single consumer.
function findRecord(kind, userId, match) {
  const uid = userId === undefined || userId === null ? 0 : userId;
  const m = match || {};
  let best = null;
  for (const r of records.values()) {
    if (r.kind !== kind || r.userId !== uid || r.consumed) continue;
    if (Date.now() > r.expiresAtMs) continue;
    let ok = true;
    for (const [k, v] of Object.entries(m)) {
      if (String(r.args[k] ?? '') !== String(v ?? '')) { ok = false; break; }
    }
    if (!ok) continue;
    if (!best || r.expiresAtMs > best.expiresAtMs) best = r;
  }
  return best;
}

// Execute an approved action ONCE. Validation happens first; the
// record is marked consumed BEFORE the executor runs, so a replay
// (double tap, double message, crash retry) can never run the work
// twice. `executor` is the real function (args) => result.
async function executeApproved(kind, approvalId, userId, executor) {
  const uid = userId === undefined || userId === null ? 0 : userId;
  const r = records.get(String(approvalId || ''));
  if (!r) {
    return { ok: false, error: `تاییدی با شناسه‌ی «${approvalId}» پیدا نشد — کار انجام نشد. یک پیشنهاد تازه بساز.` };
  }
  if (r.kind !== kind) {
    return { ok: false, error: `این تایید برای «${r.kind}» است، نه «${kind}» — کار انجام نشد.` };
  }
  if (r.userId !== uid) {
    return { ok: false, error: 'این تایید مال تو نیست — فقط همان کسی که پیشنهاد را گرفته می‌تواند تایید کند.' };
  }
  if (r.consumed) {
    return { ok: false, error: 'این تایید قبلاً مصرف شده — یک تایید فقط یک‌بار کار می‌کند؛ برای کار تازه یک پیشنهاد تازه بساز.' };
  }
  if (Date.now() > r.expiresAtMs) {
    records.delete(r.id);
    return { ok: false, error: 'زمان تایید گذشت (۵ دقیقه) — کار انجام نشد؛ یک پیشنهاد تازه بساز.' };
  }
  r.consumed = true;
  r.status = 'consumed';
  let result;
  try {
    result = await executor(r.args);
  } catch (err) {
    return { ok: false, error: `تایید مصرف شد ولی اجرا خطا داد: ${String((err && err.message) || err).slice(0, 200)} — برای تلاش دوباره یک تایید تازه لازم است.`, approvalId: r.id, approvalConsumed: true };
  }
  if (!result || typeof result !== 'object') {
    return { ok: false, error: 'اجرا‌کننده خروجی خوانا نداد.', approvalId: r.id, approvalConsumed: true };
  }
  return { ...result, approvalId: r.id, approvalConsumed: true };
}

// Read-only actions need no approval. Consequential ones do.
const READ_ONLY_ACTIONS = new Set(['list', 'check', 'inbox', 'read', 'fetch', 'wait', 'code', 'balance']);
function isReadOnlyAction(action) {
  return READ_ONLY_ACTIONS.has(String(action || '').toLowerCase());
}

module.exports = { propose, executeApproved, getRecord, findRecord, isReadOnlyAction, proposalTextFor, APPROVAL_TTL_MS };
