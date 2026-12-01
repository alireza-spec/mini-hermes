'use strict';
// nav.js — Mini-Hermes v6.4: per-chat navigation stack + Back button.
//
// WHY: the glass menu already had Back (menu:back over panelStacks),
// but every OTHER section ended in a bare ✕ بستن — tapping Close
// stripped the buttons and left the user stranded with no way back.
// Now every non-root keyboard carries ↩ برگشت beside ✕ بستن, and Back
// pops a per-chat stack of views and re-renders the previous view by
// EDITING THE SAME MESSAGE (never a new one).
//
// Views are descriptors, not rendered text:
//   { kind: 'panel', key }                 — a panelScreen key, re-rendered live
//   { kind: 'snapshot', text, replyMarkup } — a command answer etc.
// The stack top is the CURRENT view. Back pops it and renders the new
// top. The root is the glass menu (home): Back on the root is safe —
// the root menu carries no Back button at all, and a stray Back press
// re-renders home.
// A Back press on a message that is NOT the panel message never pops:
// it renders the stack top (or home) into that message and leaves the
// stack alone, so standalone cards (approvals, task bars) cannot
// corrupt the panel flow.
// Pure functions + an in-memory Map: no Telegram dependency, fully
// unit-testable. server.js owns rendering (renderNavView) and calls
// setPanelMessage whenever the panel message changes.

const BACK_LABEL = '↩ برگشت';
const BACK_CB = 'nav:back';
const CLOSE_LABEL = '✕ بستن';
const CLOSE_CB = 'dismiss';
const HOME_KEY = 'home';
const MAX_DEPTH = 20;

const stacks = new Map(); // chatId -> { views: [view, ...], panelMessageId: number|null }

function stateFor(chatId) {
  let st = stacks.get(chatId);
  if (!st) { st = { views: [], panelMessageId: null }; stacks.set(chatId, st); }
  return st;
}

function homeView() {
  return { kind: 'panel', key: HOME_KEY };
}

function sameView(a, b) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'panel') return a.key === b.key;
  if (a.kind === 'snapshot') return a.text === b.text;
  return false;
}

// Push a view onto the chat's stack (top = current). Consecutive
// duplicates are ignored (tapping the same button twice is one view).
// Capped at MAX_DEPTH — the oldest non-root entry is dropped.
function pushView(chatId, view) {
  if (!view || typeof view !== 'object' || !view.kind) return depth(chatId);
  const st = stateFor(chatId);
  const top = st.views[st.views.length - 1];
  if (top && sameView(top, view)) return st.views.length;
  st.views.push(view);
  while (st.views.length > MAX_DEPTH) st.views.splice(1, 1); // keep the root
  return st.views.length;
}

// Pop the current view and return the new top (the view to render), or
// null when there is nothing to go back to (empty stack / root only).
// The caller renders home when this returns null.
function popToPrevious(chatId) {
  const st = stateFor(chatId);
  if (st.views.length <= 1) return null;
  st.views.pop();
  return st.views[st.views.length - 1] || null;
}

function peek(chatId) {
  const st = stateFor(chatId);
  return st.views[st.views.length - 1] || null;
}

function depth(chatId) {
  return stateFor(chatId).views.length;
}

// Fresh navigation: the stack holds only the glass menu.
function resetToHome(chatId) {
  const st = stateFor(chatId);
  st.views = [homeView()];
  return st.views.length;
}

function clear(chatId) {
  stacks.delete(chatId);
}

function setPanelMessage(chatId, messageId) {
  stateFor(chatId).panelMessageId = messageId == null ? null : Number(messageId);
}

function panelMessageId(chatId) {
  return stateFor(chatId).panelMessageId;
}

function isPanelMessage(chatId, messageId) {
  const st = stateFor(chatId);
  return st.panelMessageId != null && Number(messageId) === st.panelMessageId;
}

// --- Buttons ---------------------------------------------------------------

// Back button. taskId set -> the button also stops that task first
// (task control bars): callback `nav:back:task:<id>`, handled by the
// same `nav` branch in server.js. ≤64 bytes by construction.
function backButton(taskId) {
  return {
    text: BACK_LABEL,
    callback_data: taskId ? `${BACK_CB}:task:${taskId}` : BACK_CB,
  };
}

function closeButton() {
  return { text: CLOSE_LABEL, callback_data: CLOSE_CB };
}

function backRow(taskId) {
  return [backButton(taskId)];
}

function closeRow() {
  return [closeButton()];
}

function allButtons(kb) {
  if (!kb || !Array.isArray(kb.inline_keyboard)) return [];
  return kb.inline_keyboard.flat();
}

function isBackButton(b) {
  const d = b && b.callback_data;
  return d === BACK_CB || d === 'menu:back' || (typeof d === 'string' && d.startsWith(`${BACK_CB}:task:`));
}

function hasBack(kb) {
  return allButtons(kb).some(isBackButton);
}

function hasClose(kb) {
  return allButtons(kb).some((b) => b && b.callback_data === CLOSE_CB);
}

function cloneKb(kb) {
  const rows = kb && Array.isArray(kb.inline_keyboard)
    ? kb.inline_keyboard.map((r) => (Array.isArray(r) ? r.map((b) => ({ ...b })) : []))
    : [];
  return { inline_keyboard: rows };
}

// Add the Back row to a keyboard that lacks one. The row goes right
// BEFORE the Close row when one exists, else at the end. Never
// duplicates Back; never mutates the input; other rows are untouched.
function ensureBack(kb, taskId) {
  const out = cloneKb(kb);
  const rows = out.inline_keyboard;
  if (hasBack(out)) return out;
  const back = backRow(taskId);
  const closeRowIdx = rows.findIndex((r) => r.some((b) => b && b.callback_data === CLOSE_CB));
  if (closeRowIdx >= 0) rows.splice(closeRowIdx, 0, back);
  else rows.push(back);
  return out;
}

// Ensure BOTH Back and Close are present (Back first, then Close).
function ensureBackAndClose(kb) {
  let out = cloneKb(kb);
  if (!hasClose(out)) out.inline_keyboard.push(closeRow());
  return ensureBack(out);
}

// Back for a task control bar: stops the task, then goes back.
function ensureTaskBack(kb, taskId) {
  return ensureBack(kb, taskId);
}

// Test-only view of a chat's stack (deep copy, read-only).
function debugState(chatId) {
  const st = stateFor(chatId);
  return {
    views: JSON.parse(JSON.stringify(st.views)),
    panelMessageId: st.panelMessageId,
  };
}

module.exports = {
  BACK_LABEL, BACK_CB, CLOSE_LABEL, CLOSE_CB, HOME_KEY, MAX_DEPTH,
  homeView, sameView,
  pushView, popToPrevious, peek, depth, resetToHome, clear,
  setPanelMessage, panelMessageId, isPanelMessage,
  backButton, closeButton, backRow, closeRow,
  allButtons, isBackButton, hasBack, hasClose,
  ensureBack, ensureBackAndClose, ensureTaskBack,
  debugState,
};
