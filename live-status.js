'use strict';
// Live activity status (umbrella order 2026-12-02 00:12) — the reusable
// in-place status line + real Stop button for ANY long task in the bot.
//
// Shape (ONE message, edited in place, never a new message per tick):
//   Working — 12s — Downloading… — <what is happening now>
//   error — retry backoff (1/3)          <- appended while a call retries
//
// The Stop button is REAL: tapping it marks the task cancelled —
// server.js's existing `task:<id>:stop` branch does this on the shared
// task record below — and calls opts.abort() when the work supports it
// (e.g. an AbortController). The caller MUST drop the result when the
// task was cancelled: a stopped task delivers nothing, and its status
// message is edited to the stopped line, never left hanging.
//
// This module owns NO Telegram calls: the caller injects `send`/`edit`
// (server.js binds them to tg / editTaskMessage). That keeps it
// unit-testable without a bot and lets every long task — skills, AI,
// downloads, builds, scans — share one status implementation instead
// of each re-implementing send + tick + stop. server.js's runSkillLive
// and aiStreamAnswer predate this module and keep their own (equivalent)
// wiring for now, because v6.3 tests assert their current source shape;
// new long tasks start here.
//
// Usage (server.js):
//   const live = startLiveTask({
//     send: (text, replyMarkup) => tg('sendMessage', { chat_id: chatId, text, reply_markup: replyMarkup }),
//     edit: (messageId, text, replyMarkup) => editTaskMessage({ chatId, messageId }, text, replyMarkup),
//   }, { id, chatId, userId, label: 'دانلود', phase: 'downloading', detail: host, withStop: true });
//   runningTasks.set(userId, live.task);   // so task:<id>:stop finds it
//   ... await the work ...
//   runningTasks.delete(userId);
//   if (live.cancelled) { /* clean up, deliver NOTHING */ return; }
//   await live.finish(`دانلود شد: ${name} — ${size}`);   // edits status in place, drops the buttons

const PHASE_LABELS = {
  thinking: 'Thinking…',
  searching: 'Searching…',
  working: 'Working…',
  downloading: 'Downloading…',
  uploading: 'Uploading…',
  building: 'Building…',
  generating: 'Generating…',
  converting: 'Converting…',
  scanning: 'Scanning…',
};

// Pure text builder — the status line. `label` is the task (e.g. 'دانلود'),
// `phase` a PHASE_LABELS key or free Persian text (kept verbatim),
// `detail` what is happening now. Attempt/total append the retry line.
function liveStatusText({ label, phase, detail, startedAtMs, attempt, totalAttempts } = {}) {
  const elapsedSec = Math.max(0, Math.floor((Date.now() - Number(startedAtMs || Date.now())) / 1000));
  const what = PHASE_LABELS[phase] || String(phase || 'در حال پردازش…');
  const head = label ? `${label} — ${elapsedSec}s — ${what}` : `Working — ${elapsedSec}s — ${what}`;
  const line = detail ? `${head} — ${detail}` : head;
  if (attempt && totalAttempts) return `${line}\nerror — retry backoff (${attempt}/${totalAttempts})`;
  return line;
}

// Callback for the Stop button — the SAME `task:<id>:stop` branch
// server.js already handles (stopKeyboard / taskControlKeyboard), so
// this button needs no new routing. ≤64 bytes by construction.
function stopCallbackData(taskId) {
  return `task:${taskId}:stop`;
}

// Callback for the Back button (v6.4): stops the task first, then
// goes back to the previous view — the SAME `nav` branch server.js
// handles (`nav:back:task:<id>`). A running task's status message
// must never be left behind with a ticking edit fighting the Back
// render, so Back on a live task always stops it first. ≤64 bytes.
function backCallbackData(taskId) {
  return `nav:back:task:${taskId}`;
}

const STOPPED_TEXT = '■ متوقف شد — کاری تحویل داده نشد.';
const MIN_EDIT_GAP_MS = 900; // Telegram edit throttle inside one task

// Start a live task. `transport` = { send(text, replyMarkup) -> messageId|Promise,
// edit(messageId, text, replyMarkup) -> Promise }.
// `opts` = { id, chatId, userId, label, phase, detail, withStop=true,
// tickMs=3000, abort?: () => void, stoppedText? }.
// Returns a handle; the handle is async-started — await handle.ready
// before relying on messageId (send happens immediately, not in the
// constructor, so a failed send never throws out of startLiveTask).
function startLiveTask(transport, opts = {}) {
  const startedAt = Date.now();
  const id = String(opts.id || `t${startedAt}-${Math.floor(Math.random() * 1e6)}`);
  const task = {
    id, chatId: opts.chatId, userId: opts.userId,
    cancelled: false, paused: false, messageId: null, lastText: '',
  };
  const label = opts.label || '';
  const withStop = opts.withStop !== false;
  const tickMs = Math.max(1000, Number(opts.tickMs) || 3000);
  const stoppedText = opts.stoppedText || STOPPED_TEXT;
  let phase = opts.phase || 'working';
  let detail = opts.detail || '';
  let attempt = 0;
  let totalAttempts = 0;
  let lastEditAt = 0;
  let lastText = '';
  let messageId = null;
  let finished = false;
  let timer = null;

  const textNow = () => liveStatusText({ label, phase, detail, startedAtMs: startedAt, attempt, totalAttempts });
  const stopMarkup = () => (withStop ? { inline_keyboard: [[{ text: '■ توقف', callback_data: stopCallbackData(id) }], [{ text: '↩ برگشت', callback_data: backCallbackData(id) }]] } : undefined);

  async function doEdit(text, replyMarkup) {
    if (!messageId || finished) return false;
    if (text === lastText) return false;
    try {
      await transport.edit(messageId, text, replyMarkup);
      lastText = text;
      task.lastText = text;
      lastEditAt = Date.now();
      return true;
    } catch { return false; }
  }

  function tick() {
    if (finished || task.cancelled || !messageId) return;
    // Elapsed seconds change every tick, so a plain update() would edit
    // each time; the 3 s tick keeps it well inside Telegram limits.
    void doEdit(textNow(), stopMarkup());
  }

  const ready = (async () => {
    try {
      const sent = await transport.send(textNow(), stopMarkup());
      const mid = sent && typeof sent === 'object' ? sent.message_id : sent;
      if (mid) {
        messageId = mid;
        task.messageId = mid;
        lastText = textNow();
        task.lastText = lastText;
        lastEditAt = Date.now();
      }
    } catch { messageId = null; }
    if (messageId && !task.cancelled) {
      timer = setInterval(tick, tickMs);
      if (typeof timer.unref === 'function') timer.unref();
    }
    return messageId;
  })();

  function clearTimer() { if (timer) { clearInterval(timer); timer = null; } }

  const handle = {
    task,
    id,
    get messageId() { return messageId; },
    get cancelled() { return task.cancelled; },
    get finished() { return finished; },
    ready,
    elapsedSec() { return Math.max(0, Math.floor((Date.now() - startedAt) / 1000)); },

    // Refresh the status line in place (throttled: ≥900 ms between
    // edits unless forced). No-op when cancelled or finished.
    async update(nextPhase, nextDetail, { force = false } = {}) {
      if (finished || task.cancelled || !messageId) return false;
      if (nextPhase !== undefined) phase = nextPhase;
      if (nextDetail !== undefined) detail = nextDetail;
      if (!force && Date.now() - lastEditAt < MIN_EDIT_GAP_MS) return false;
      return doEdit(textNow(), stopMarkup());
    },

    // Surface a retry: status line + "error — retry backoff (n/m)".
    async retry(nextAttempt, nextTotal) {
      if (finished || task.cancelled || !messageId) return false;
      attempt = Math.max(1, Number(nextAttempt) || 1);
      totalAttempts = Math.max(attempt, Number(nextTotal) || 3);
      return doEdit(textNow(), stopMarkup());
    },

    // Done: clear the tick, edit the SAME message to the final text
    // (success or honest error) and drop the buttons. Returns false
    // when there was no status message to finish.
    async finish(finalText) {
      if (finished) return false;
      // A stop that landed after the caller checked `cancelled` must
      // win: never overwrite the stopped line with a success line.
      if (task.cancelled) { finished = true; clearTimer(); return false; }
      finished = true;
      clearTimer();
      if (!messageId) return false;
      try {
        await transport.edit(messageId, String(finalText ?? ''), undefined);
        lastText = String(finalText ?? '');
        task.lastText = lastText;
        return true;
      } catch { return false; }
    },

    // Stop: mark cancelled, call the work's abort (when it has one),
    // clear the tick, edit the SAME message to the stopped line with
    // no buttons. The caller still MUST drop the result — stop() only
    // reports the stop, it cannot unsend work already delivered.
    async stop() {
      if (finished) return task.cancelled;
      task.cancelled = true;
      clearTimer();
      if (typeof opts.abort === 'function') { try { opts.abort(); } catch { /* ignore */ } }
      if (!messageId) return true;
      try { await transport.edit(messageId, stoppedText, undefined); } catch { /* ignore */ }
      finished = true;
      lastText = stoppedText;
      task.lastText = stoppedText;
      return true;
    },
  };
  return handle;
}

module.exports = {
  PHASE_LABELS, liveStatusText, stopCallbackData, backCallbackData, startLiveTask,
  STOPPED_TEXT, MIN_EDIT_GAP_MS,
};
