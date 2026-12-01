// heal.js — v4 SELF-HEALING layer for Mini-Hermes.
// =================================================
// The bot fixes its own failures instead of dumping a bare error on the
// user. Any failure — an AI lane failing, a tool missing or crashing, a
// service not answering, a download/conversion breaking, the bot task
// dying — is diagnosed and repaired here (retry with fallback, restart
// the failing part, reinstall/repair what is missing where possible,
// switch lanes). Only when a problem genuinely cannot be fixed does the
// bot tell the user — and then it must say exactly what broke, what it
// already tried, and what it needs from the user (see diagnoseAndReport).
//
// OUT OF SCOPE (cannot be healed from inside the bot): the Codespace
// itself auto-stopping after ~30 min idle, or the host being killed.
// The bot cannot restart its own host. Nothing here pretends otherwise.
//
// Zero dependencies, no secrets, no network calls of its own — every
// check/install/fallback function is supplied by the caller (server.js).
// All user-facing strings are Persian and specific; a bare generic
// error (the old ERROR_LINE) must never reach the user.
//
// ------------------------------------------------------------------
// HOW server.js SHOULD USE EACH HELPER (parent integrates; do not
// edit server.js from this module):
//
// 1) withRetry(fn, opts) — wrap any single fallible call:
//      const r = await withRetry(() => callGeminiOnce(...),
//        { retries: 2, backoffMs: 1000 });
//      if (!r.ok) { /* r.error, r.attempts — then try the next lane */ }
//    NOTE (v4 — FIXED in server.js): the v3 bug was that
//    geminiStreamBody threw on HTTP 500 BEFORE the fallback
//    model/key loop ran. server.js now tries EVERY model × key lane
//    on ANY failure and only throws after all lanes are exhausted,
//    so a 500 on Flash falls through to Lite instead of throwing.
//    healService below is still the pattern for multi-lane services.
//
// 2) healService(name, checkFn, fallbacks) — services with lanes:
//      const w = await healService('آب‌وهوا', () => openMeteo(city),
//        [ { name: 'wttr.in', fn: () => wttr(city) } ]);
//      if (!w.ok) return send(diagnoseAndReport([...], 'نام شهر را دقیق بنویس'));
//    Known v3 failure modes: DuckDuckGo / Open-Meteo / TGJU not
//    answering. Each gets a fallback lane here; the detail string
//    names which lane actually answered.
//
// 3) healTool(name, checkFn, installFn) — missing tools in the live box:
//      const t = await healTool('Telethon',
//        () => pythonImportOk('telethon'),
//        () => pipInstall('telethon'));
//      // v3 install script runs ONLY at container creation, so tools
//      // missing at runtime (Telethon, py-tgcalls, python-pptx) must
//      // be repaired here, at the moment they are needed. installFn
//      // must be a real repair (pip/apt), never a fake "ok".
//
// 4) classifyError(err) — in every catch that talks to the user:
//      const c = classifyError(err);
//      if (c.retryable) { /* withRetry / next lane */ }
//      else send(c.userTextFa);   // specific Persian, never ERROR_LINE
//
// 5) diagnoseAndReport(attempts, needFa) — the last resort message,
//    only when healing failed. attempts = [{ step, ok, detail?, need? }]
//    logged as the bot tried each repair. needFa names exactly what
//    the user must supply (city name, file link, a fresh key, ...).
//
// 6) watchdog(fn, { maxRestarts }) — wrap a long-running task (the
//    polling loop, a per-update handler, a scheduled job):
//      const r = await watchdog(runPollingLoop, { maxRestarts: 3 });
//      if (!r.ok) { /* process-level restart needed; report + exit */ }
//    This restarts the TASK, not the process. If the process itself
//    dies, only the host (or the user starting the codespace) can
//    bring it back.
// ------------------------------------------------------------------
'use strict';

// ------------------------------------------------------------------
// Small helpers
// ------------------------------------------------------------------
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Normalise what a check/repair function returns:
//   true / { ok: true }            -> success
//   false / { ok: false, detail }  -> failure (detail kept)
//   any other truthy value         -> success, value kept
//   throws                         -> failure, error kept
function normaliseCheck(outcome) {
  if (outcome === true) return { ok: true, value: true };
  if (outcome === false) return { ok: false, detail: '' };
  if (outcome && typeof outcome === 'object' && 'ok' in outcome) {
    return { ok: !!outcome.ok, value: outcome.value, detail: outcome.detail || '' };
  }
  if (outcome) return { ok: true, value: outcome };
  return { ok: false, detail: '' };
}

async function runGuarded(fn) {
  try {
    return normaliseCheck(await fn());
  } catch (err) {
    return { ok: false, error: err, detail: err && err.message ? String(err.message) : String(err) };
  }
}

// ------------------------------------------------------------------
// classifyError(err)
// Map any thrown error to a kind, whether it is worth retrying, and a
// SPECIFIC Persian sentence naming what broke. Never a bare generic.
// ------------------------------------------------------------------
function errorStatus(err) {
  if (!err || typeof err !== 'object') return 0;
  if (typeof err.status === 'number') return err.status;
  if (typeof err.statusCode === 'number') return err.statusCode;
  if (err.response && typeof err.response.status === 'number') return err.response.status;
  const m = String(err.message || '').match(/HTTP\s+(\d{3})|status[:\s]+(\d{3})/i);
  if (m) return Number(m[1] || m[2]);
  return 0;
}

function missingToolName(err) {
  const msg = String((err && err.message) || '');
  // "spawn ffmpeg ENOENT" / "ffmpeg: command not found" / "Cannot find module 'pptx'"
  const spawn = msg.match(/spawn\s+([^\s]+)\s+ENOENT/i);
  if (spawn) return spawn[1];
  const cmd = msg.match(/^([a-z0-9_.-]+):\s*command not found/i);
  if (cmd) return cmd[1];
  const mod = msg.match(/Cannot find module\s+['"]([^'"]+)['"]/i);
  if (mod) return mod[1];
  return '';
}

function classifyError(err) {
  const status = errorStatus(err);
  const name = (err && err.name) || '';
  const code = (err && err.code) || '';
  const msg = String((err && err.message) || '');

  // Tool / library missing (binary, python module, node module).
  if (code === 'ENOENT' || code === 'MODULE_NOT_FOUND' || /command not found/i.test(msg)) {
    const tool = missingToolName(err);
    return {
      kind: 'tool-missing',
      retryable: false, // retrying the same call cannot help; healTool must repair first
      userTextFa: tool
        ? `ابزار «${tool}» روی دستگاه نصب نیست (خطای ENOENT)؛ دارم نصبش می‌کنم، اگر نصب نشد خبرت می‌کنم.`
        : 'ابزار موردنیاز برای این کار روی دستگاه نصب نیست؛ دارم نصبش می‌کنم، اگر نصب نشد خبرت می‌کنم.',
    };
  }

  // Auth / billing on an AI lane: rotating keys cannot fix a dead key.
  if (status === 401 || status === 403) {
    return {
      kind: 'ai-auth',
      retryable: false,
      userTextFa: `کلید هوش مصنوعی قبول نشد (خطای ${status})؛ کلید جایگزین هم قبول نشد — یک کلید تازه لازم است.`,
    };
  }
  if (status === 402) {
    return {
      kind: 'ai-auth',
      retryable: false,
      userTextFa: 'شارژ حساب هوش مصنوعی تمام شده (خطای ۴۰۲)؛ تا شارژ نشود نمی‌توانم جواب بدهم.',
    };
  }

  // Quota: worth retrying after a backoff, and worth switching key/lane.
  if (status === 429 || /rate limit|too many requests|quota/i.test(msg)) {
    return {
      kind: 'ai-429',
      retryable: true,
      userTextFa: 'سهمیهٔ هوش مصنوعی برای این لحظه تمام شد (خطای ۴۲۹)؛ چند ثانیه صبر می‌کنم و با کلید و مدل جایگزین دوباره تلاش می‌کنم.',
    };
  }

  // Server-side AI failure — the v3 bug was throwing here without a fallback.
  if (status === 500) {
    return {
      kind: 'ai-500',
      retryable: true,
      userTextFa: 'سرور هوش مصنوعی خطای ۵۰۰ داد — مشکل از سمت گوگل است، نه از پیام تو؛ دارم با مدل جایگزین دوباره تلاش می‌کنم.',
    };
  }

  // Other 5xx: a service is down, not the user's fault.
  if (status === 502 || status === 503 || status === 504) {
    return {
      kind: 'service-down',
      retryable: true,
      userTextFa: `سرویس موردنیاز موقتاً از دسترس خارج شد (خطای ${status})؛ چند ثانیه دیگر دوباره تلاش می‌کنم.`,
    };
  }

  // Timeout: aborted fetch, ETIMEDOUT, "timed out".
  if (name === 'AbortError' || name === 'TimeoutError' || code === 'ETIMEDOUT'
    || /timed?\s?out|timeout|aborted/i.test(msg)) {
    return {
      kind: 'timeout',
      retryable: true,
      userTextFa: 'پاسخ سرویس دیر رسید و اتصال قطع شد (تایم‌اوت)؛ دوباره تلاش می‌کنم.',
    };
  }

  // Network: DNS, refused connection, fetch failed.
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EAI_AGAIN'
    || code === 'ECONNRESET' || /fetch failed|network|ECONNREFUSED|ENOTFOUND/i.test(msg)) {
    return {
      kind: 'network',
      retryable: true,
      userTextFa: 'به سرور وصل نشدم (خطای شبکه)؛ اتصال را بررسی می‌کنم و دوباره تلاش می‌کنم.',
    };
  }

  // Unknown: never hide the real message behind a generic line.
  const detail = msg ? msg.slice(0, 200) : 'بدون جزئیات';
  return {
    kind: 'unknown',
    retryable: false,
    userTextFa: `یک خطای ناشناخته پیش آمد و علت دقیقش را پیدا نکردم؛ جزئیات خطا: ${detail}`,
  };
}

// ------------------------------------------------------------------
// withRetry(fn, { retries, backoffMs, retryOn, onRetry })
// Generic retry with exponential backoff.
//   retries: how many RETRIES after the first attempt (default 2)
//   backoffMs: base delay, doubled each retry (default 500)
//   retryOn(err, attempt): default = classifyError(err).retryable
//   onRetry(attempt, err): optional hook (logging)
// Returns { ok: true, value, attempts } or { ok: false, error, attempts }.
// attempts counts EVERY try, including the first.
// ------------------------------------------------------------------
async function withRetry(fn, opts = {}) {
  const retries = Number.isInteger(opts.retries) ? opts.retries : 2;
  const backoffMs = Number.isInteger(opts.backoffMs) ? opts.backoffMs : 500;
  const retryOn = typeof opts.retryOn === 'function'
    ? opts.retryOn
    : (err) => classifyError(err).retryable;
  const onRetry = typeof opts.onRetry === 'function' ? opts.onRetry : null;

  let attempts = 0;
  let lastErr = null;
  for (let i = 0; i <= retries; i++) {
    attempts++;
    try {
      const value = await fn();
      return { ok: true, value, attempts };
    } catch (err) {
      lastErr = err;
      const isLast = i === retries;
      if (isLast || !retryOn(err, attempts)) {
        return { ok: false, error: lastErr, attempts };
      }
      if (onRetry) { try { onRetry(attempts, err); } catch { /* hook must never break healing */ } }
      await sleep(backoffMs * (2 ** i));
    }
  }
  return { ok: false, error: lastErr, attempts };
}

// ------------------------------------------------------------------
// healTool(name, checkFn, installFn)
// Verify a tool (binary / library / import), attempt repair, verify again.
//   checkFn: () => truthy | { ok, detail } | throws when broken
//   installFn: () => real repair (pip/apt/npm install); may throw
// Returns { ok, repaired, detail } with a SPECIFIC Persian detail.
//   ok + repaired=false : tool was already healthy
//   ok + repaired=true  : tool was broken, repair worked
//   !ok                 : repair failed or re-check still fails; detail says why
// ------------------------------------------------------------------
async function healTool(name, checkFn, installFn) {
  const first = await runGuarded(checkFn);
  if (first.ok) {
    return { ok: true, repaired: false, detail: `«${name}» سالم است؛ نیازی به تعمیر نبود.` };
  }
  const brokenWhy = first.detail || (first.error && first.error.message) || 'علت نامشخص';

  let installErr = null;
  try {
    await installFn();
  } catch (err) {
    installErr = err;
  }
  if (installErr) {
    return {
      ok: false,
      repaired: false,
      detail: `«${name}» خراب بود (${brokenWhy}) و نصب/تعمیرش هم نشد: ${String(installErr.message || installErr).slice(0, 200)}؛ بدون آن نمی‌توانم این کار را انجام دهم.`,
    };
  }
  const recheck = await runGuarded(checkFn);
  if (recheck.ok) {
    return { ok: true, repaired: true, detail: `«${name}» خراب بود ولی با نصب/تعمیر دوباره درست شد و حالا آماده است.` };
  }
  const stillWhy = recheck.detail || (recheck.error && recheck.error.message) || 'هنوز خراب است';
  return {
    ok: false,
    repaired: false,
    detail: `«${name}» را نصب/تعمیر کردم ولی باز هم کار نمی‌کند (${stillWhy})؛ بدون آن نمی‌توانم این کار را انجام دهم.`,
  };
}

// ------------------------------------------------------------------
// healService(name, checkFn, fallbacks)
// Try the primary service, then each fallback lane in order.
//   fallbacks: [{ name, fn }] — name is the lane's Persian/English label;
//              a bare function is accepted too (labelled «جایگزین N»)
// Returns { ok, lane, detail }:
//   ok, lane 'primary'            : primary answered
//   ok, lane 'fallback:<name>'    : a fallback lane answered (named!)
//   !ok, lane null                : nothing answered; detail lists the lanes tried
// ------------------------------------------------------------------
async function healService(name, checkFn, fallbacks = []) {
  const primary = await runGuarded(checkFn);
  if (primary.ok) {
    return { ok: true, lane: 'primary', value: primary.value, detail: `سرویس «${name}» با مسیر اصلی جواب داد.` };
  }

  const lanes = (Array.isArray(fallbacks) ? fallbacks : []).map((fb, i) => {
    if (typeof fb === 'function') return { name: `جایگزین ${i + 1}`, fn: fb };
    return { name: fb.name || fb.label || `جایگزین ${i + 1}`, fn: fb.fn || fb.check };
  });

  for (const lane of lanes) {
    const tried = await runGuarded(lane.fn);
    if (tried.ok) {
      return {
        ok: true,
        lane: `fallback:${lane.name}`,
        value: tried.value,
        detail: `مسیر اصلی «${name}» جواب نداد، ولی مسیر جایگزین «${lane.name}» جواب داد.`,
      };
    }
  }

  const triedNames = ['اصلی', ...lanes.map((l) => l.name)].join('، ');
  return {
    ok: false,
    lane: null,
    detail: `سرویس «${name}» نه با مسیر اصلی جواب داد و نه با هیچ مسیر جایگزین (${triedNames})؛ فعلاً در دسترس نیست.`,
  };
}

// ------------------------------------------------------------------
// diagnoseAndReport(attempts, needFa)
// Build the last-resort Persian message from the attempts log:
//   attempts: [{ step, ok, detail?, need? }] — one entry per repair tried
//   needFa: what the user must supply (optional; falls back to the
//           first failed step's `need`, then to a step-specific default)
// The text ALWAYS names three things: what broke, what was already
// tried, and what is needed from the user.
// ------------------------------------------------------------------
function diagnoseAndReport(attempts, needFa) {
  const log = Array.isArray(attempts) ? attempts : [];
  const failed = log.filter((a) => a && a.ok === false);
  const broken = failed[0] || log[0] || { step: 'کار خواسته‌شده', ok: false };

  const need = needFa
    || (failed.find((a) => a.need) || {}).need
    || `برای «${broken.step}» بگو دقیقاً چه می‌خواستی انجام شود تا از راه دیگری امتحان کنم.`;

  const lines = [];
  lines.push(`مشکل اینجاست: «${broken.step}» درست کار نکرد${broken.detail ? ` — ${broken.detail}` : ''}.`);
  if (log.length > 0) {
    lines.push('چیزهایی که خودم امتحان کردم:');
    log.forEach((a, i) => {
      const verdict = a.ok ? 'انجام شد' : 'نشد';
      lines.push(`${i + 1}. ${a.step} — ${verdict}${a.detail ? ` (${a.detail})` : ''}`);
    });
  } else {
    lines.push('هنوز راه‌حلی برای امتحان کردن پیدا نکردم.');
  }
  lines.push(`چی از تو لازم دارم: ${need}`);
  return lines.join('\n');
}

// ------------------------------------------------------------------
// watchdog(fn, { maxRestarts, onRestart })
// Run an async task; if it throws, restart it up to maxRestarts times.
//   onRestart(restarts, err): optional hook (logging)
// Returns { ok: true, value, restarts } or { ok: false, error, restarts }.
// restarts counts actual restarts performed (0 = first try succeeded).
// This restarts the TASK, not the process — if the process itself dies,
// only the host can bring it back (see header).
// ------------------------------------------------------------------
async function watchdog(fn, opts = {}) {
  const maxRestarts = Number.isInteger(opts.maxRestarts) ? opts.maxRestarts : 2;
  const onRestart = typeof opts.onRestart === 'function' ? opts.onRestart : null;
  let restarts = 0;
  for (;;) {
    try {
      const value = await fn();
      return { ok: true, value, restarts };
    } catch (err) {
      if (restarts >= maxRestarts) {
        return { ok: false, error: err, restarts };
      }
      restarts++;
      if (onRestart) { try { onRestart(restarts, err); } catch { /* hook must never break healing */ } }
    }
  }
}

// ------------------------------------------------------------------
// Last-diagnosis record (v5) — diagnoseAndReport used to be exported
// but never called anywhere. The AI-failure path in server.js now
// records every exhausted failure here (real attempts, real cause),
// and /status shows one line summarising it. In-memory only: a
// restart clears it, which is honest — the record is about THIS run.
// ------------------------------------------------------------------
let lastDiagnosis = null;

// recordDiagnosis(attempts, needFa) — build the report with
// diagnoseAndReport and keep its first line (the «مشکل اینجاست»
// line) as the one-line summary for /status. Returns the record.
function recordDiagnosis(attempts, needFa) {
  const full = diagnoseAndReport(attempts, needFa);
  const summary = String(full).split('\n')[0] || 'عیب‌یابی ثبت شد.';
  lastDiagnosis = { at: Date.now(), summary, need: needFa || '' };
  return lastDiagnosis;
}

// lastDiagnosis() — the recorded diagnosis, or null when no failure
// has been diagnosed yet in this run.
function getLastDiagnosis() {
  return lastDiagnosis;
}

module.exports = {
  withRetry,
  healTool,
  healService,
  classifyError,
  diagnoseAndReport,
  watchdog,
  recordDiagnosis,
  lastDiagnosis: getLastDiagnosis,
  sleep,
};
