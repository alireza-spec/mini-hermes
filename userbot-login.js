// userbot-login.js — Mini-Hermes v4 Node wrapper for userbot/login.py.
//
// Spawns the Telethon login CLI with execFile (no shell, no string
// interpolation of user input). Every spawn has a timeout. Phone
// numbers, SMS codes and 2FA passwords pass through memory only —
// they are NEVER logged, NEVER written to a file, and NEVER appear in
// an error message. The Python side only ever returns error CODES,
// which are mapped here to specific Persian reasons.
//
//   startLogin(phone)            -> { ok: true, hash } | { ok: false, error }
//   submitCode(phone, hash, code, password?) -> { ok: true, user } | { ok: false, error }
//   status()                     -> { loggedIn: bool, account: string|null }
'use strict';

const { execFile } = require('node:child_process');
const path = require('node:path');

const LOGIN_PY = path.join(__dirname, 'userbot', 'login.py');
const PYTHON = process.env.USERBOT_PYTHON || 'python3';
const START_TIMEOUT_MS = 60000; // sending the SMS code can be slow
const COMPLETE_TIMEOUT_MS = 60000;
const STATUS_TIMEOUT_MS = 15000;

// Specific Persian reasons — never a bare generic error.
const REASONS = {
  telethon_missing: 'Telethon نصب نیست، پس ورود ممکن نیست. اول تو کداسپیس اجراش کن: bash scripts/install-userbot.sh — بعد دوباره /userbot بزن.',
  missing_api_credentials: 'کلیدهای ورود تلگرام (USERBOT_API_ID و USERBOT_API_HASH) تو کداسپیس تنظیم نشده‌اند. بدون اون‌ها ورود ممکن نیست.',
  flood_wait: (seconds) => `تلگرام فعلاً اجازه ورود نمی‌دهد؛ ${seconds} ثانیه صبر کن و دوباره تلاش کن.`,
  password_needed: 'این حساب تایید دومرحله‌ای دارد. پسورد دومرحله‌ای را بفرست تا ورود کامل شود.',
  code_invalid: 'کد اشتباه است. کد پیامکی را دوباره با دقت بفرست.',
  code_expired: 'کد منقضی شده. با /userbot دوباره کد تازه بگیر.',
  phone_invalid: 'شماره تلفن درست نیست. شماره را با کد کشور بفرست، مثل +989121234567.',
  bad_args: 'درخواست ورود ناقص بود. با /userbot از اول شروع کن.',
  timeout: 'تلگرام جواب نداد؛ اتصال قطع شد. دوباره تلاش کن.',
  spawn_failed: 'برنامه ورود اجرا نشد (python3 یا userbot/login.py نیست).',
  bad_response: 'پاسخ برنامه ورود خوانا نبود. دوباره تلاش کن.',
};

function reasonFor(result) {
  if (!result || typeof result !== 'object') return REASONS.bad_response;
  const code = result.error || 'unknown';
  if (code === 'flood_wait') return REASONS.flood_wait(result.seconds || 0);
  if (REASONS[code]) return REASONS[code];
  if (result.detail) return `ورود انجام نشد: ${String(result.detail).slice(0, 120)}`;
  return 'ورود انجام نشد؛ دلیل مشخصی از تلگرام نرسید. دوباره تلاش کن.';
}

function runLogin(args, timeoutMs) {
  return new Promise((resolve) => {
    const child = execFile(PYTHON, [LOGIN_PY, ...args], {
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
      // Inherit env (USERBOT_API_ID / USERBOT_API_HASH / USERBOT_SESSION_DIR).
      // No secret is ever added to the argument list or to any log.
      // PYTHONNOUSERSITE=0: this VM sets PYTHONNOUSERSITE=1, which hides
      // `pip install --user` packages from sys.path — without this, a
      // correctly installed Telethon would still fail to import.
      env: { ...process.env, PYTHONNOUSERSITE: '0' },
    }, (err, stdout) => {
      if (err && err.killed) return resolve({ ok: false, error: REASONS.timeout });
      if (err && err.code === 'ENOENT') return resolve({ ok: false, error: REASONS.spawn_failed });
      let parsed = null;
      try {
        const lastLine = String(stdout || '').trim().split('\n').pop();
        parsed = JSON.parse(lastLine);
      } catch { /* fall through to bad_response */ }
      if (!parsed || typeof parsed !== 'object') {
        return resolve({ ok: false, error: REASONS.bad_response });
      }
      resolve(parsed);
    });
    child.on('error', () => resolve({ ok: false, error: REASONS.spawn_failed }));
  });
}

async function startLogin(phone) {
  const r = await runLogin(['start', '--phone', String(phone || '')], START_TIMEOUT_MS);
  if (r.ok) return { ok: true, hash: r.phone_code_hash };
  return { ok: false, error: reasonFor(r) };
}

async function submitCode(phone, hash, code, password) {
  const args = ['complete', '--phone', String(phone || ''), '--hash', String(hash || ''), '--code', String(code || '')];
  if (password) args.push('--password', String(password));
  const r = await runLogin(args, COMPLETE_TIMEOUT_MS);
  if (r.ok) return { ok: true, user: { id: r.user_id, username: r.username || null } };
  return { ok: false, error: reasonFor(r) };
}

async function status() {
  const r = await runLogin(['--status'], STATUS_TIMEOUT_MS);
  if (r.ok) return { loggedIn: !!r.logged_in, account: r.account || null };
  // --status never needs Telethon or the network; a failure here means
  // the script itself could not run. Report "not logged in" plainly
  // rather than pretending, and keep the reason for the caller.
  return { loggedIn: false, account: null, error: reasonFor(r) };
}

module.exports = { startLogin, submitCode, status };
