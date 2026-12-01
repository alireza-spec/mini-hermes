// approval.js — Mini-Hermes v6.4 SILCO-PARITY port, APPROVAL GATE
// (user order 2026-12-02 00:20, code only).
//
// The gate: NOTHING consequential happens without his explicit
// approval. Every action that changes something (buy, book, post,
// delete, install, account change, sending on his behalf) proposes
// FIRST with تایید / لغو buttons and runs ONLY on his tap.
//   - One approval is consumed once (no second confirmation round,
//     no re-asking after he already said yes).
//   - Read-only checks, searches and drafts need NO approval.
//   - A proposal expires after 5 minutes (the server's
//     registerPendingAction TTL) and a tap after expiry does nothing.
//
// This module is the PRODUCER side of the gate. It does NOT build a
// second pending-action system: the presentation/server layer owns
// the registry (server.js pendingActions + createConfirm + the
// 'skill-confirm' executor, which re-runs the recorded skill with
// confirmed:true exactly once). A gated skill returns a proposal
// object — { ok:false, needsConfirm:true, confirmKind,
// confirmDetail, confirmArgs } — and the server turns it into the
// تایید/لغو card. confirmArgs are the EXACT structured args the
// executor must re-run (a bare {query,text} re-run would lose the
// action for multi-action skills, so the server trigger sites
// prefer r.confirmArgs when present).
//
// Classification (the parity table's gate column):
//   GATED — propose first, execute only on تایید:
//     order / reservation (shopping.prepareOrder),
//     goal delete (goals.deleteGoal),
//     contact delete (contacts.removeContact).
//     (Real money movement would go through kind 'purchase' in
//     server.js — browse.requestPurchase only prepares, never
//     charges; payments.js never executes at all.)
//   REQUEST-IS-APPROVAL — he asked for the deliverable itself, so
//     the request IS the approval; execute once, verify, deliver:
//     goals add/complete/update, health log, contacts add,
//     meeting follow-up file, office create/edit/convert/compress,
//     docs creation.
//   READ-ONLY — no approval, ever: research, travel search,
//     shopping compare/reviews, finance calculations, health
//     review, drive/email reads, lists and searches.
'use strict';

const APPROVAL_TTL_MS = 5 * 60 * 1000; // 5 minutes — matches server.js registerPendingAction

const GATE_TABLE = {
  // GATED — propose first.
  order: { gate: 'gated', kind: 'order', why: 'خرید/رزرو: پول یا تعهد بیرونی جابه‌جا می‌شود.' },
  'goal-delete': { gate: 'gated', kind: 'goal-delete', why: 'حذف هدف: برگشت ندارد.' },
  'contact-delete': { gate: 'gated', kind: 'contact-delete', why: 'حذف مخاطب: برگشت ندارد.' },
  'cleanup-delete': { gate: 'gated', kind: 'cleanup-delete', why: 'حذف فایل دانلود/ساخته‌شده: برگشت ندارد.' },
  'cleanup-delete-all': { gate: 'gated', kind: 'cleanup-delete-all', why: 'حذف همه‌ی فایل‌های لیست‌شده: برگشت ندارد.' },
  // REQUEST-IS-APPROVAL — the request itself is the approval.
  'goal-add': { gate: 'request', why: 'ثبت هدف: خودِ درخواست، تایید است.' },
  'goal-complete': { gate: 'request', why: 'تمام‌کردن هدف: خودِ درخواست، تایید است.' },
  'goal-update': { gate: 'request', why: 'ثبت پیشرفت: خودِ درخواست، تایید است.' },
  'health-log': { gate: 'request', why: 'ثبت داده‌ی سلامتی: خودِ درخواست، تایید است.' },
  'contact-add': { gate: 'request', why: 'افزودن مخاطب: خودِ درخواست، تایید است.' },
  'meeting-file': { gate: 'request', why: 'فایل پیگیری جلسه: خودِ خروجیِ درخواستی است.' },
  'office-file': { gate: 'request', why: 'ساخت/ویرایش/تبدیل فایل آفیس: خودِ خروجیِ درخواستی است.' },
  'doc-file': { gate: 'request', why: 'ساخت سند: خودِ خروجیِ درخواستی است.' },
  // READ-ONLY — never gated.
  research: { gate: 'read-only', why: 'جست‌وجو و خواندن: چیزی تغییر نمی‌کند.' },
  'travel-search': { gate: 'read-only', why: 'جست‌وجوی سفر: چیزی تغییر نمی‌کند.' },
  'price-compare': { gate: 'read-only', why: 'مقایسه‌ی قیمت: چیزی تغییر نمی‌کند.' },
  'product-reviews': { gate: 'read-only', why: 'خواندن نقد: چیزی تغییر نمی‌کند.' },
  'finance-calc': { gate: 'read-only', why: 'محاسبه روی عددهای او: چیزی تغییر نمی‌کند.' },
  'health-review': { gate: 'read-only', why: 'خلاصه‌ی داده‌های ثبت‌شده: چیزی تغییر نمی‌کند.' },
  'drive-read': { gate: 'read-only', why: 'خواندن درایو/داکس: چیزی تغییر نمی‌کند.' },
};

function classify(actionKey) {
  return GATE_TABLE[actionKey] || null;
}

function isConfirmed(a) {
  return !!(a && (a.confirmed === true || a.confirm === true));
}

// propose(kind, detail, confirmArgs) — the object a gated skill
// returns instead of executing. confirmKind 'skill-confirm' tells
// the server to re-run the recorded skill with confirmed:true on
// تایید (the 'skill-confirm' executor); confirmDetail is the card
// text; confirmArgs are the exact re-run args.
function propose(kind, detail, confirmArgs) {
  const now = Date.now();
  return {
    ok: false,
    needsConfirm: true,
    confirmKind: 'skill-confirm',
    confirmDetail: String(detail || ''),
    confirmArgs: confirmArgs || {},
    approvalKind: kind,
    expiresAt: now + APPROVAL_TTL_MS,
    ttlMs: APPROVAL_TTL_MS,
    error: 'برای انجام این کار تایید لازم است — کارت تایید را ببین و تایید یا لغو را بزن.',
  };
}

function isApprovalFresh(proposal, nowMs) {
  if (!proposal || typeof proposal.expiresAt !== 'number') return false;
  return (nowMs || Date.now()) < proposal.expiresAt;
}

module.exports = { APPROVAL_TTL_MS, GATE_TABLE, classify, isConfirmed, propose, isApprovalFresh };
