'use strict';
// buttons.js — Mini-Hermes v6.1: contextual action buttons. No fixed grid.
//
// Policy (user orders 2026-12-01 23:20–23:29): a message carries buttons
// ONLY where needed:
//  - تایید / لغو pair ONLY on a message that proposes an action needing
//    approval (a build proposal, a send/publish proposal, a destructive
//    action). Confirm proceeds with the proposed action; لغو aborts it.
//  - توقف ONLY while a long task is running — that is the task control
//    bar (server.js taskControlKeyboard), not this module.
//  - خلاصه کن / ترجمه کن / ایده بده ONLY when the content makes them
//    relevant (long text / foreign-language content / an idea was asked
//    for). If nothing is relevant, the message gets NO buttons at all.
//  - ✕ بستن never appears on a chat answer: there is nothing to close.
//    Panel menus keep their own navigation keyboards; this module is
//    only for chat answers.
//  - A success claim ("built", "sent") with no tool behind it must be
//    impossible: the router sends build/file requests to real tool paths,
//    never to a bare AI answer. This module only decides buttons.
//
// Pure functions, no Telegram dependency: server.js maps the returned
// [label, callbackData] pairs through its own btn() for styling.

const SUMMARIZE_MIN_CHARS = 600;
const TRANSLATE_MIN_LATIN = 20;

const LABELS = {
  confirm: '✓ تایید',
  cancel: '✕ لغو',
  summarise: 'خلاصه کن',
  translate: 'ترجمه کن',
  ideas: 'ایده بده',
};

function stripHtml(s) {
  return String(s || '').replace(/<[^>]*>/g, '');
}

function latinCount(s) {
  const m = String(s || '').match(/[A-Za-z]/g);
  return m ? m.length : 0;
}

// ZWNJ-insensitive, punctuation-tolerant normalization for matching
// user phrases ("می‌کنم" == "میکنم", trailing ؟ ! . ، ignored).
function normalizeFa(s) {
  return String(s || '').replace(/[\u200c\u200d]/g, '').replace(/[؟?!.،,;:\s]+$/g, '').trim();
}

// Approval phrases: the user saying "do it" in chat. When a pending
// proposal exists, these consume it and the build starts IMMEDIATELY —
// no second confirmation round, ever.
const APPROVAL_RES = [
  /^خوبه انجام بده$/,
  /^انجام بده$/,
  /^انجامش بده$/,
  /^بله درست کن$/,
  /^درست کن$/,
  /^بساز$/,
  /^بسازش$/,
  /^باشه$/,
  /^تایید( می ?کنم)?$/,
  /^آره$/,
  /^اوکی$/,
  /^حله$/,
  /^قبوله$/,
  /^بزن بریم$/,
  /^شروع کن$/,
  /^خوبه$/,
];

function isApprovalText(text) {
  const n = normalizeFa(text);
  if (!n) return false;
  return APPROVAL_RES.some((re) => re.test(n));
}

// "Send the file" requests — the bot must send the file (or build it
// and then send it) in the same turn. Never deflect with "issue the
// build command yourself": the bot is the executor.
const SEND_FILE_RES = [
  /فایل(ش|شو| رو| را)? (بفرست|بده|ارسال کن)/,
  /فایلشو بفرست/,
  /^بفرستش$/,
];

function isSendFileText(text) {
  const n = normalizeFa(text);
  return SEND_FILE_RES.some((re) => re.test(n));
}

// Game genre words in a free-form request -> template genre, or '3d'
// for a custom 3D request (AI generator builds it), or null when the
// request names no genre at all (AI generator builds it from the prompt).
function extractGameGenre(userText) {
  const t = normalizeFa(userText);
  if (/تخته.?نرد|backgammon/i.test(t)) return 'backgammon';
  if (/سه.?بعدی|3d|three/i.test(t)) return '3d';
  if (/مسابقه|رانی|ماشین|racer/i.test(t)) return 'racer';
  if (/پازل|puzzle/i.test(t)) return 'puzzle';
  if (/تیراندازی|شوتر|shooter/i.test(t)) return 'shooter';
  if (/پلتفرمر|platformer/i.test(t)) return 'platformer';
  if (/دونده|runner/i.test(t)) return 'runner';
  if (/شبیه.?سازی|simulation/i.test(t)) return 'simulation';
  return null;
}

// Detect a build proposal in an AI answer: the answer promises a build
// after approval. Returns { kind, prompt, genre, title } or null.
// ONLY kinds with a REAL builder are returned — anything else gets no
// confirm pair, so the bot never promises what it cannot execute.
function detectProposal(answerText, userText) {
  const a = stripHtml(answerText || '');
  const u = String(userText || '');
  const asksApproval = /بعد از تایید|تایید (کن|کنی|می.?کنی)|اگه تایید کنی|اگر تایید کنی|تایید می.?کنی/.test(a);
  if (!asksApproval) return null;
  if (/بازی/.test(a) || /بازی/.test(u)) {
    const genre = extractGameGenre(u) || extractGameGenre(a);
    const title = genre === 'backgammon' ? 'تخته‌نرد'
      : genre === '3d' ? 'بازی سه‌بعدی'
        : genre ? `بازی ${genre}` : 'بازی';
    return { kind: 'game-build', prompt: u, genre, title };
  }
  if (/سایت|وب.?سایت/.test(a) || /سایت|وب.?سایت/.test(u)) {
    return { kind: 'site-build', prompt: u, genre: null, title: 'سایت' };
  }
  if (/سند|ورد|اکسل|پاورپوینت|pdf/i.test(a) && /بساز/.test(a)) {
    return { kind: 'doc-build', prompt: u, genre: null, title: 'سند' };
  }
  return null;
}

// Contextual action items for a message: array of [label, callbackData]
// pairs, or [] when nothing is relevant. server.js maps them through
// btn() for styling. proposalId set -> the تایید/لغو pair ONLY.
function contextualItems({ text, userText, proposalId } = {}) {
  if (proposalId) {
    return [
      [LABELS.confirm, `confirm:${proposalId}:yes`],
      [LABELS.cancel, `confirm:${proposalId}:no`],
    ];
  }
  const items = [];
  const plain = stripHtml(text || '');
  if (plain.length >= SUMMARIZE_MIN_CHARS) items.push([LABELS.summarise, 'quick:summarise']);
  if (latinCount(plain) >= TRANSLATE_MIN_LATIN) items.push([LABELS.translate, 'quick:translate']);
  if (/ایده|پیشنهاد( بده)?|چی (بسازم|بخرم|بخورم|کار کنم|بپوشم)/.test(String(userText || ''))) {
    items.push([LABELS.ideas, 'quick:ideas']);
  }
  return items;
}

module.exports = {
  SUMMARIZE_MIN_CHARS,
  TRANSLATE_MIN_LATIN,
  LABELS,
  stripHtml,
  latinCount,
  normalizeFa,
  isApprovalText,
  isSendFileText,
  extractGameGenre,
  detectProposal,
  contextualItems,
};
