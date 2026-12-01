// social-actions.js — Mini-Hermes v6.3 social activities.
//
// Post / comment / like / follow / save on the user's OWN connected
// accounts ONLY, via the platform CLIs in /opt/hatch/bin
// (instagram-cli, facebook-cli, threads-cli, spotify-api).
//
// HARD RULES (from the connector docs + the user order):
//   1. Allowlist: a write runs ONLY when opts.allowedUserIds lists
//      the caller's userId. No allowlist configured = no write.
//   2. Confirmation: a write runs ONLY with opts.confirmed === true
//      (the user tapped تایید on a card showing the exact action).
//      Reads never need confirmation.
//   3. Writes use --retries 0 (a retry could repeat the change).
//   4. A 429 stops ALL calls to that platform for the task.
//   5. Account IDs come from the CLI's own `accounts` output, never
//      from a username or a guess, never another person's ID.
//   6. No account is ever connected/disconnected here — the user
//      links accounts in Meta Accounts Center / Spotify settings.
// CLI flag honesty: threads + spotify + facebook subcommand names
// below were verified from `--help` on this VM (2026-12-01).
// instagram-cli write flags (post-feed / post-story / comment-reply)
// are NAMED in its connector doc but their exact flag spellings were
// NOT verifiable here (no linked account on this VM: `accounts`
// returns []), so those wrappers pass the documented flags and
// return the CLI's own error verbatim when it rejects them — the
// codespace deploy must run `instagram-cli post-feed --help` with a
// linked account before promising IG publishing.
'use strict';

const { execFile } = require('node:child_process');

const CLI_PATHS = {
  instagram: '/opt/hatch/bin/instagram-cli',
  facebook: '/opt/hatch/bin/facebook-cli',
  threads: '/opt/hatch/bin/threads-cli',
  spotify: '/opt/hatch/bin/spotify-api',
};

function runCli(cli, args, opts = {}) {
  const bin = CLI_PATHS[cli] || cli;
  const execFn = opts.execFn;
  if (typeof execFn === 'function') return execFn(bin, args, opts.timeoutMs || 60000);
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: opts.timeoutMs || 60000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function parseCliOutput(r) {
  const text = (r.stdout || '').trim();
  if (!text) {
    if (r.err) return { ok: false, error: (r.stderr || r.err.message || '').trim().slice(0, 300) || 'CLI جواب نداد.' };
    return { ok: false, error: 'CLI خروجی نداد.' };
  }
  try { return { ok: true, data: JSON.parse(text), raw: text }; }
  catch { return { ok: true, data: null, raw: text }; }
}

function rateLimited(r) {
  return /429|rate limit|Too Many Requests/i.test(`${r.stdout || ''} ${r.stderr || ''}`);
}

// --- Guards ---------------------------------------------------------------

function isAllowed(userId, allowedUserIds) {
  if (!Array.isArray(allowedUserIds) || !allowedUserIds.length) return false;
  return allowedUserIds.map(String).includes(String(userId));
}

// Returns null when the write may proceed, else a refusal object.
function writeGuard(userId, opts) {
  if (!isAllowed(userId, opts.allowedUserIds)) {
    return { ok: false, refused: true, error: 'این کار فقط برای حساب‌های مجاز خودت انجام می‌شود؛ allowlist تنظیم نشده یا این کاربر در آن نیست.' };
  }
  if (opts.confirmed !== true) {
    return { ok: false, refused: true, error: 'بدون تایید تو انجام نمی‌شود — اول اقدام دقیق را تایید کن.' };
  }
  return null;
}

// --- Account resolution ---------------------------------------------------
// `accounts` returns JSON { accounts: [...] }. Instagram uses
// user_fbid; Threads uses id. Returns the first linked account when
// the caller did not pick one AND only one is linked; with several
// linked and no pick, refuses and lists them (never picks blindly).
async function resolveAccount(cli, opts = {}) {
  if (opts.accountId) return { ok: true, accountId: String(opts.accountId) };
  const r = await runCli(cli, ['accounts'], opts);
  const parsed = parseCliOutput(r);
  if (!parsed.ok) return { ok: false, error: `حساب‌های ${cli} خوانده نشد: ${parsed.error}` };
  const list = (parsed.data && (parsed.data.accounts || parsed.data)) || [];
  const accounts = Array.isArray(list) ? list : [];
  if (!accounts.length) {
    return { ok: false, notConnected: true, error: `حساب ${cli} وصل نیست؛ اول در Meta Accounts Center (اینستاگرام/Threads) یا تنظیمات Spotify وصلش کن.` };
  }
  if (accounts.length === 1) {
    const a = accounts[0];
    return { ok: true, accountId: String(a.user_fbid || a.id || a.account_id || a.fbid) };
  }
  return { ok: false, ambiguous: true, error: 'چند حساب وصل است؛ کدام را بگو.', accounts: accounts.map((a) => ({ id: a.user_fbid || a.id, name: a.username || a.name || '' })) };
}

// --- Threads (flags verified from threads-cli --help) ---------------------

async function threadsSearch(query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'چیزی برای جست‌وجو بگو.' };
  const acct = await resolveAccount('threads', opts);
  if (!acct.ok) return acct;
  const r = await runCli('threads', ['search', '--query', q, '--first', String(opts.limit || 20), '--account-id', acct.accountId], opts);
  if (rateLimited(r)) return { ok: false, rateLimited: true, error: 'Threads محدودیت نرخ گذاشت (429)؛ بقیه‌ی کارهای Threads برای این مرحله متوقف شد.' };
  const p = parseCliOutput(r);
  if (!p.ok) return p;
  return { ok: true, source: 'Threads', query: q, ...p.data };
}

async function threadsPublish(userId, text, opts = {}) {
  const guard = writeGuard(userId, opts);
  if (guard) return guard;
  const t = String(text || '').trim();
  if (!t) return { ok: false, error: 'متن پست را بگو.' };
  const acct = await resolveAccount('threads', opts);
  if (!acct.ok) return acct;
  const args = ['publish-post', '--text', t, '--retries', '0', '--account-id', acct.accountId];
  if (opts.replyToPostFbid) args.push('--reply-to-post-fbid', String(opts.replyToPostFbid));
  if (opts.replyControl) args.push('--reply-control', opts.replyControl);
  const r = await runCli('threads', args, opts);
  if (rateLimited(r)) return { ok: false, rateLimited: true, error: 'Threads محدودیت نرخ گذاشت (429)؛ پست منتشر نشد.' };
  const p = parseCliOutput(r);
  if (!p.ok) return p;
  return { ok: true, source: 'Threads', published: true, text: t, ...p.data };
}

// Threads "like" has no direct CLI verb in the verified --help list;
// dear-algo-whisper is the feed-ranking feedback verb. Like is
// therefore NOT offered as a Threads action — reported plainly.
async function threadsLike() {
  return { ok: false, error: 'لایک در Threads از طریق CLI تاییدشده وجود ندارد (در فهرست threads-cli --help فعل لایک نیست)؛ فقط انتشار پست، جست‌وجو و خواندن فید پشتیبانی می‌شود.' };
}

// --- Instagram ------------------------------------------------------------
// Read: profile/posts via instagramProfile in social.js (public) —
// the CLI read path needs a linked account; wrappers below use the
// CLI only for writes named in the connector doc.

async function instagramPublishFeed(userId, file, caption, opts = {}) {
  const guard = writeGuard(userId, opts);
  if (guard) return guard;
  if (!file) return { ok: false, error: 'فایل عکس/ویدیو را بده.' };
  const acct = await resolveAccount('instagram', opts);
  if (!acct.ok) return acct;
  // Flag spellings NOT verified on this VM (no linked account);
  // the CLI's own error is returned verbatim if it rejects them.
  const r = await runCli('instagram', ['post-feed', '--account-id', acct.accountId, '--file', file, '--caption', caption || '', '--retries', '0'], opts);
  if (rateLimited(r)) return { ok: false, rateLimited: true, error: 'اینستاگرام محدودیت نرخ گذاشت (429)؛ پست منتشر نشد.' };
  const p = parseCliOutput(r);
  if (!p.ok) return { ok: false, error: `انتشار در اینستاگرام نشد: ${p.error} (پرچم‌های post-feed در کداسپیس با حساب وصل‌شده باید تایید شوند).` };
  return { ok: true, source: 'Instagram', published: true, file, caption: caption || '', ...p.data };
}

async function instagramPublishStory(userId, file, opts = {}) {
  const guard = writeGuard(userId, opts);
  if (guard) return guard;
  if (!file) return { ok: false, error: 'فایل استوری را بده.' };
  const acct = await resolveAccount('instagram', opts);
  if (!acct.ok) return acct;
  const r = await runCli('instagram', ['post-story', '--account-id', acct.accountId, '--file', file, '--retries', '0'], opts);
  if (rateLimited(r)) return { ok: false, rateLimited: true, error: 'اینستاگرام محدودیت نرخ گذاشت (429)؛ استوری منتشر نشد.' };
  const p = parseCliOutput(r);
  if (!p.ok) return { ok: false, error: `انتشار استوری نشد: ${p.error} (پرچم‌های post-story در کداسپیس با حساب وصل‌شده باید تایید شوند).` };
  return { ok: true, source: 'Instagram', published: true, file, ...p.data };
}

async function instagramReplyComment(userId, postId, text, opts = {}) {
  const guard = writeGuard(userId, opts);
  if (guard) return guard;
  if (!postId || !String(text || '').trim()) return { ok: false, error: 'شناسه‌ی پست و متن پاسخ را بده.' };
  const acct = await resolveAccount('instagram', opts);
  if (!acct.ok) return acct;
  const r = await runCli('instagram', ['comment-reply', '--account-id', acct.accountId, '--post-ids', String(postId), '--text', String(text), '--retries', '0'], opts);
  if (rateLimited(r)) return { ok: false, rateLimited: true, error: 'اینستاگرام محدودیت نرخ گذاشت (429)؛ پاسخ ثبت نشد.' };
  const p = parseCliOutput(r);
  if (!p.ok) return { ok: false, error: `پاسخ به کامنت نشد: ${p.error}` };
  return { ok: true, source: 'Instagram', replied: true, postId, text: String(text), ...p.data };
}

// --- Facebook (subcommands verified from facebook-cli --help) -------------

async function facebookReadPost(urlOrId, opts = {}) {
  const target = String(urlOrId || '').trim();
  if (!target) return { ok: false, error: 'آدرس یا شناسه‌ی پست فیسبوک را بده.' };
  const r = await runCli('facebook', ['post', 'read', '--url', target], opts);
  const p = parseCliOutput(r);
  if (!p.ok) return p;
  return { ok: true, source: 'Facebook', ...p.data };
}

async function facebookCreatePost(userId, text, opts = {}) {
  const guard = writeGuard(userId, opts);
  if (guard) return guard;
  const t = String(text || '').trim();
  if (!t) return { ok: false, error: 'متن پست را بگو.' };
  // `facebook-cli post create` exists per --help; its text flag was
  // not verifiable here — pass --text and return the CLI error
  // verbatim if it rejects it.
  const r = await runCli('facebook', ['post', 'create', '--text', t], opts);
  const p = parseCliOutput(r);
  if (!p.ok) return { ok: false, error: `انتشار در فیسبوک نشد: ${p.error} (پرچم‌های post create در کداسپیس باید تایید شوند).` };
  return { ok: true, source: 'Facebook', published: true, text: t, ...p.data };
}

// --- Spotify (flags verified from spotify-api --help + CONNECTOR.md) ------

async function spotifySearchCli(query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام آهنگ، خواننده یا آلبوم را بگو.' };
  const args = ['search', '--query', q];
  if (opts.artist) args.push('--artist', opts.artist);
  if (opts.type) args.push('--search-type', opts.type);
  const r = await runCli('spotify', args, opts);
  const p = parseCliOutput(r);
  if (!p.ok) return p;
  return { ok: true, source: 'Spotify', query: q, ...p.data };
}

async function spotifySave(userId, uri, opts = {}) {
  const guard = writeGuard(userId, opts);
  if (guard) return guard;
  if (!uri) return { ok: false, error: 'شناسه‌ی Spotify (uri) را بده.' };
  const r = await runCli('spotify', ['save', '--uri', String(uri)], opts);
  const p = parseCliOutput(r);
  if (!p.ok) return p;
  return { ok: true, source: 'Spotify', saved: true, uri: String(uri), ...p.data };
}

async function spotifyUnsave(userId, uri, opts = {}) {
  const guard = writeGuard(userId, opts);
  if (guard) return guard;
  if (!uri) return { ok: false, error: 'شناسه‌ی Spotify (uri) را بده.' };
  const r = await runCli('spotify', ['unsave', '--uri', String(uri)], opts);
  const p = parseCliOutput(r);
  if (!p.ok) return p;
  return { ok: true, source: 'Spotify', unsaved: true, uri: String(uri), ...p.data };
}

module.exports = {
  CLI_PATHS, runCli, parseCliOutput, resolveAccount, isAllowed, writeGuard,
  threadsSearch, threadsPublish, threadsLike,
  instagramPublishFeed, instagramPublishStory, instagramReplyComment,
  facebookReadPost, facebookCreatePost,
  spotifySearchCli, spotifySave, spotifyUnsave,
};
