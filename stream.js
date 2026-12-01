// stream.js — Mini-Hermes v4.1 group streaming control plane.
//
// Streaming into a Telegram group's video/voice chat goes through the
// USERBOT sidecar (an MTProto user account), NOT the Bot API — the
// userbot joins the group call as a participant and streams with
// ffmpeg. This module is the control plane: start/stop/pause/resume/
// queue + status with real playback state, wired to the in-chat
// panel (edit-in-place, Stop + Back/Home).
//
// RTMP INGEST (v4.1, built): the user can also send a media direct
// link (e.g. an .mkv URL) PLUS an rtmps:// Telegram live-stream
// ingest key in one message, in DM or in a group. The rtmps key
// alone carries no media — the media comes from the file link. This
// module downloads the file for real (downloadDirectFile) and pushes
// it with ffmpeg to the ingest URL (startRtmpPush/stopRtmpPush/
// rtmpStatus). The userbot voice-chat path above stays as the
// alternative; RTMP ingest does not replace it.
//
// HONEST LIMITS (encoded here and in README, never promised away):
// - Streaming works ONLY while the userbot is logged in AND the
//   codespace is running. The userbot account must be a member of
//   the group. Quality is bounded by the codespace's 2-core CPU and
//   upstream bandwidth — never promise smooth 1080p.
// - Full group-call VIDEO needs pytgcalls in the sidecar. If the
//   sidecar reports it unavailable, start() refuses plainly and the
//   bot offers the real fallback: audio streaming (if the sidecar
//   can do audio) or sending the file to the group (Bot API
//   sendVideo/sendAudio). A stream is never faked.
// - The sidecar is a long-running process (userbot/stream.py) that
//   this module talks to over stdin/stdout JSON lines. For tests,
//   STREAM_MOCK=1 (plus MINI_HERMES_TEST_MOCKS=1, v5) makes
//   start() use a canned fake sidecar so the control plane is
//   exercised without a real Telegram login.
// - RTMP ingest: the rtmps:// URL contains a secret stream key. It
//   is NEVER logged or returned in full — only the masked form
//   scheme://host/... (see maskRtmpUrl). ffmpeg pushes with
//   `-c copy`, so the file must already be in a streamable codec;
//   if the ingest server rejects the stream, startRtmpPush reports
//   the exact ffmpeg stderr tail instead of pretending it worked.
// - Streaming works ONLY while the userbot is logged in AND the
//   codespace is running. The userbot account must be a member of
//   the group. Quality is bounded by the codespace's 2-core CPU and
//   upstream bandwidth — never promise smooth 1080p.
// - Full group-call VIDEO needs pytgcalls in the sidecar. If the
//   sidecar reports it unavailable, start() refuses plainly and the
//   bot offers the real fallback: audio streaming (if the sidecar
//   can do audio) or sending the file to the group (Bot API
//   sendVideo/sendAudio). A stream is never faked.
// - The sidecar is a long-running process (userbot/stream.py) that
//   this module talks to over stdin/stdout JSON lines. For tests,
//   STREAM_MOCK=1 (plus MINI_HERMES_TEST_MOCKS=1, v5) makes
//   start() use a canned fake sidecar so the control plane is
//   exercised without a real Telegram login.
//
// Sidecar protocol (one JSON object per line, both directions):
//   -> { cmd: 'start', chat_id, file, title, audio_only }
//   -> { cmd: 'pause' | 'resume' | 'stop' | 'status' }
//   <- { ok: true, state, position_sec, ... } or { ok: false, error }
'use strict';

const { spawn, execFile } = require('node:child_process');
const mocks = require('./mocks'); // v5: mock gated behind MINI_HERMES_TEST_MOCKS=1
const fs = require('node:fs');
const path = require('node:path');

const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const SIDECAR = path.join(__dirname, 'userbot', 'stream.py');

function isMock() {
  // v5: the mock answers only when the test flag is ALSO set;
  // a stray STREAM_MOCK=1 alone is ignored (see mocks.js).
  return mocks.mockOn('STREAM_MOCK', '1');
}

function sidecarAvailable() {
  if (isMock()) return { available: true, driver: 'mock' };
  if (!fs.existsSync(SIDECAR)) return { available: false, reason: 'sidecar پیدا نشد (userbot/stream.py).' };
  return { available: true, driver: 'sidecar' };
}

// Mock sidecar state (tests): a tiny in-memory fake of the protocol.
function mockReply(cmd, state) {
  if (cmd.cmd === 'start') {
    if (!state.loggedIn) return { ok: false, error: 'یوزربات وارد نشده. اول با /userbot وارد شو.' };
    if (!state.videoCapable && !cmd.audio_only) {
      return { ok: false, error: 'پخش ویدیو در تماس گروهی در دسترس نیست (pytgcalls نصب نیست).', fallback: 'file', videoCapable: false };
    }
    return { ok: true, state: 'playing', position_sec: 0, chat_id: cmd.chat_id, file: cmd.file };
  }
  if (cmd.cmd === 'pause') return { ok: true, state: 'paused', position_sec: state.position || 0 };
  if (cmd.cmd === 'resume') return { ok: true, state: 'playing', position_sec: state.position || 0 };
  if (cmd.cmd === 'stop') return { ok: true, state: 'idle', position_sec: 0 };
  if (cmd.cmd === 'status') return { ok: true, state: state.state || 'idle', position_sec: state.position || 0 };
  return { ok: false, error: 'دستور ناشناخته' };
}

class StreamController {
  constructor(opts = {}) {
    this.state = 'idle'; // idle | playing | paused
    this.current = null; // { chat_id, file, title, audio_only }
    this.queue = [];
    this.position = 0;
    this.loggedIn = opts.loggedIn !== false;
    this.videoCapable = opts.videoCapable !== false;
    this.lastError = '';
    this._mockState = { loggedIn: this.loggedIn, videoCapable: this.videoCapable, state: 'idle', position: 0 };
  }

  async _send(cmd) {
    if (isMock()) {
      const r = mockReply(cmd, this._mockState);
      if (r.ok) this._mockState.state = r.state;
      return r;
    }
    // Real sidecar: spawn per command (stateless CLI mode). The
    // long-running daemon mode is used by the live bot; the CLI mode
    // keeps one-shot calls simple and testable.
    return new Promise((resolve) => {
      const args = [SIDECAR, '--cmd', JSON.stringify(cmd)];
      const p = spawn(process.env.STREAM_PYTHON || 'python3', args, { timeout: 30000 });
      let out = '';
      let err = '';
      p.stdout.on('data', (d) => { out += d; });
      p.stderr.on('data', (d) => { err += d; });
      p.on('error', () => resolve({ ok: false, error: 'sidecar اجرا نشد (python3 یا stream.py نیست).' }));
      p.on('close', (code) => {
        if (code !== 0 && !out) {
          resolve({ ok: false, error: `sidecar خطا داد: ${err.trim().slice(0, 200) || 'exit ' + code}` });
          return;
        }
        try { resolve(JSON.parse(out.trim().split('\n').pop())); }
        catch { resolve({ ok: false, error: `پاسخ sidecar خوانا نبود: ${out.slice(0, 200)}` }); }
      });
    });
  }

  async start(chatId, file, title, opts = {}) {
    if (!chatId) return { ok: false, error: 'گروه را مشخص کن.' };
    if (!file) return { ok: false, error: 'فایل را مشخص کن.' };
    if (!isMock() && !fs.existsSync(file)) {
      return { ok: false, error: `فایل پیدا نشد: ${file}` };
    }
    if (!this.loggedIn) {
      return { ok: false, error: 'یوزربات وارد نشده. اول با /userbot وارد شو تا پخش ممکن شود.', refused: true };
    }
    const r = await this._send({ cmd: 'start', chat_id: chatId, file, title: title || path.basename(file), audio_only: !!opts.audioOnly });
    if (!r.ok) {
      this.lastError = r.error || '';
      return { ...r, state: this.state };
    }
    this.state = 'playing';
    this.current = { chat_id: chatId, file, title: title || path.basename(file), audio_only: !!opts.audioOnly };
    this.position = 0;
    return { ok: true, state: 'playing', current: this.current };
  }

  async pause() {
    if (this.state !== 'playing') return { ok: false, error: 'چیزی در حال پخش نیست که متوقفش کنم.' };
    const r = await this._send({ cmd: 'pause' });
    if (!r.ok) return r;
    this.state = 'paused';
    this.position = r.position_sec || this.position;
    return { ok: true, state: 'paused', position: this.position };
  }

  async resume() {
    if (this.state !== 'paused') return { ok: false, error: 'پخشی متوقف نشده که ادامه بدهم.' };
    const r = await this._send({ cmd: 'resume' });
    if (!r.ok) return r;
    this.state = 'playing';
    this.position = r.position_sec || this.position;
    return { ok: true, state: 'playing', position: this.position };
  }

  async stop() {
    if (this.state === 'idle') return { ok: false, error: 'پخشی فعال نیست.' };
    const r = await this._send({ cmd: 'stop' });
    if (!r.ok) return r;
    this.state = 'idle';
    this.current = null;
    this.position = 0;
    return { ok: true, state: 'idle' };
  }

  enqueue(chatId, file, title) {
    if (!file) return { ok: false, error: 'فایل را مشخص کن.' };
    this.queue.push({ chat_id: chatId, file, title: title || path.basename(file) });
    return { ok: true, queued: this.queue.length, item: this.queue[this.queue.length - 1] };
  }

  dequeue(index) {
    if (index < 0 || index >= this.queue.length) return { ok: false, error: 'ردیف صف درست نیست.' };
    const item = this.queue.splice(index, 1)[0];
    return { ok: true, removed: item, queued: this.queue.length };
  }

  async status() {
    const r = await this._send({ cmd: 'status' });
    if (r.ok && r.state) {
      this.state = r.state;
      this.position = r.position_sec || 0;
    }
    return {
      ok: true,
      state: this.state,
      current: this.current,
      queue: this.queue,
      position: this.position,
      loggedIn: this.loggedIn,
      videoCapable: this.videoCapable,
      lastError: this.lastError,
    };
  }
}

// --- Free-text stream requests (v4) --------------------------------------
// A stream request must either start the stream or say plainly and
// exactly what is missing — never the bare generic error. These two
// helpers are the parsing + reply layer; the actual start still goes
// through StreamController.start() (never faked).

const STREAM_INTENT_RE = /(استریم|استریم کن|پخش (کن|کنید|بکن)|پخش گروهی|تو (یه |یک )?گروه|در گروه|گروهی|stream)/i;
const URL_RE = /(https?:\/\/[^\s<>"'()]+|rtmps?:\/\/[^\s<>"'()]+)/gi;
const MEDIA_EXT_RE = /\.(mkv|mp4|webm)(\?[^#\s]*)?(#\S*)?$/i;

function cleanUrl(raw) {
  // Strip trailing punctuation the chat attached to the link.
  return String(raw || '').replace(/[.,;!?)\]}»]+$/, '');
}

function urlKind(url) {
  if (/^rtmps?:\/\//i.test(url)) return 'rtmp';
  const m = url.match(MEDIA_EXT_RE);
  return m ? m[1].toLowerCase() : null;
}

// parseStreamRequest(text) -> { intent: true, url, mediaUrl, rtmpUrl, kind } |
//                             { intent: true, url: null, mediaUrl: null, rtmpUrl: null, kind: null } |
//                             null
// url is kept for backward compatibility and always equals the media
// URL when one is present (existing callers use .url/.kind). mediaUrl
// is the FIRST http(s) link ending .mkv/.mp4/.webm; rtmpUrl is the
// FIRST rtmps?:// link (Telegram's own live-stream ingest URL, which
// carries a secret key and no media of its own). kind is 'mkv' |
// 'mp4' | 'webm' when a media URL is present, 'rtmp' when only an
// rtmp URL is present, or null when there is intent but no link.
// A message with only an rtmp URL is still a stream request — the
// old code's "group-only" / "rtmp-only" refusals are gone; the caller
// must then ask for the media link (or the rtmp key) that is missing.
function parseStreamRequest(text) {
  const t = String(text || '');
  if (!STREAM_INTENT_RE.test(t)) return null;
  const urls = (t.match(URL_RE) || []).map(cleanUrl);
  let mediaUrl = null;
  let rtmpUrl = null;
  for (const u of urls) {
    const kind = urlKind(u);
    if (kind === 'rtmp') {
      if (!rtmpUrl) rtmpUrl = u;
    } else if (kind) {
      if (!mediaUrl) mediaUrl = u;
    }
  }
  const kind = mediaUrl ? urlKind(mediaUrl) : (rtmpUrl ? 'rtmp' : null);
  // v4 contract kept: `url` is the first usable URL (media first, else
  // the rtmp key) — the v4-userbot suite asserts rtmp-only url === key.
  return { intent: true, url: mediaUrl || rtmpUrl, mediaUrl, rtmpUrl, kind };
}

// streamRequestReply({ loggedIn, env, url, kind }) -> exact Persian text.
// env is the stream.py --check env object { telethon, pytgcalls, ffmpeg }
// (any of them may be undefined when the check did not run — unknown is
// treated as "not proven present", never assumed present).
// States, in order:
//  1. not logged in  -> login needed + how (/userbot)
//  2. telethon missing -> install needed + what to run
//  3. ready -> confirming the start (no fake start: the caller still
//     has to run StreamController.start(); if pytgcalls is missing the
//     reply says video needs it and file delivery is the fallback)
function streamRequestReply(opts = {}) {
  const { loggedIn, env = {}, url, kind } = opts;
  const what = url ? ` (${kind === 'rtmp' ? 'لینک استریم تلگرام' : `فایل ${kind}`})` : '';
  if (!loggedIn) {
    return 'یوزربات وارد نشده، پس پخش گروهی ممکن نیست.\n'
      + 'اول با /userbot وارد شو: شماره تلفن حساب را می‌دهی، کد پیامکی را می‌دهی، اگر تایید دومرحله‌ای دارد پسوردش را می‌دهی — بعد لینک را دوباره بفرست تا پخش را شروع کنم.';
  }
  if (!env.telethon) {
    return 'Telethon نصب نیست، پس یوزربات نمی‌تواند وارد تلگرام شود و پخش گروهی ممکن نیست.\n'
      + 'تو کداسپیس اجراش کن: bash scripts/install-userbot.sh — بعد با /userbot وارد شو و لینک را دوباره بفرست.';
  }
  if (!url) {
    return 'باشه، می‌خواهی تو گروه استریم کنی — ولی لینک فیلم را نفرستادی.\n'
      + 'لینک مستقیم فایل (mkv یا mp4 یا webm) یا لینک استریم تلگرام (rtmps) را بفرست تا پخش را شروع کنم.';
  }
  let text = `باشه، دارم پخش${what} را تو گروه شروع می‌کنم.`;
  if (!env.pytgcalls) {
    text += '\nنکته: py-tgcalls نصب نیست، پس پخش ویدیو در تماس گروهی ممکن نیست — اگر شروع ویدیو نشد، به‌جاش فایل را تو گروه می‌فرستم.';
  }
  return text;
}

// --- Direct-file download + RTMP ingest push (v4.1) ---------------------
// The rtmps:// ingest key alone carries no media: the media comes
// from the file link in the same message. So: download the file for
// real, then push it with ffmpeg to the ingest URL. No yt-dlp here —
// that path stays in media.js for non-direct URLs. The ingest URL
// is NEVER logged or returned in full (see maskRtmpUrl).

// maskRtmpUrl(url) -> 'rtmps://host/...' — scheme + host only. The
// path holds the secret stream key and must never appear in logs,
// replies, errors or stored state.
function maskRtmpUrl(url) {
  try {
    const u = new URL(String(url || ''));
    return `${u.protocol}//${u.host}/...`;
  } catch {
    return 'rtmps://...';
  }
}

// downloadDirectFile(url, outDir) -> Promise<{ ok: true, out, bytes } |
//                                            { ok: false, error }>
// Only direct http(s) links ending .mkv/.mp4/.webm. Downloads with
// curl -L (browser User-Agent, follow redirects, --fail) and verifies
// the file exists on disk with size > 0.
async function downloadDirectFile(url, outDir) {
  const u = String(url || '');
  if (!/^https?:\/\//i.test(u)) {
    return { ok: false, error: 'لینک مستقیم نیست — باید با http:// یا https:// شروع شود.' };
  }
  if (!MEDIA_EXT_RE.test(u)) {
    return { ok: false, error: 'لینک مستقیم فایل نیست — باید به mkv یا mp4 یا webm ختم شود.' };
  }
  const dir = outDir || path.join(__dirname, 'downloads');
  let name = 'stream-file';
  try {
    const base = path.basename(new URL(u).pathname);
    if (base) name = base;
  } catch { /* keep default name */ }
  name = name.replace(/[^A-Za-z0-9._-]/g, '_');
  const out = path.join(dir, name);
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) {
    return { ok: false, error: `پوشه دانلود ساخته نشد: ${e.message}` };
  }
  return new Promise((resolve) => {
    execFile('curl', ['-L', '--fail', '-A', BROWSER_UA, '--max-time', '1800', '-o', out, u],
      { timeout: 1800 * 1000 }, (err) => {
        if (err) {
          resolve({ ok: false, error: `دانلود نشد: ${err.message}` });
          return;
        }
        try {
          const st = fs.statSync(out);
          if (!st.isFile() || st.size === 0) {
            resolve({ ok: false, error: 'فایل دانلودشده خالی است.' });
            return;
          }
          resolve({ ok: true, out, bytes: st.size });
        } catch (e) {
          resolve({ ok: false, error: `فایل دانلودشده خوانا نیست: ${e.message}` });
        }
      });
  });
}

// RTMP push registry: id -> { id, file, maskedRtmp, state, startedAt,
//   stderr, error, child }. state: starting | live | ended | error.
const rtmpPushes = new Map();
let rtmpSeq = 0;

function _rtmpTail(entry) {
  // Last 300 chars of ffmpeg stderr, with the secret ingest URL
  // scrubbed out (ffmpeg logs the full connection URL, key included).
  const tail = (entry.stderr || '').slice(-300);
  return entry._scrub ? entry._scrub(tail) : tail;
}

// startRtmpPush(file, rtmpUrl, opts) -> Promise<{ ok: true, id, state, maskedRtmp } |
//                                              { ok: false, error, maskedRtmp }>
// Spawns `ffmpeg -re -i <file> -c copy -f flv <rtmpUrl>` (no shell).
// Waits a short settle window (opts.settleMs, default 800ms): if
// ffmpeg dies inside it, the failure is reported with the exact
// ffmpeg stderr tail (last 300 chars); if it is still running, the
// push is live. In mock mode (STREAM_MOCK=1) no ffmpeg is spawned.
// The full rtmpUrl never appears in the result — only maskedRtmp.
async function startRtmpPush(file, rtmpUrl, opts = {}) {
  const masked = maskRtmpUrl(rtmpUrl);
  if (!file || !fs.existsSync(file)) {
    return { ok: false, error: `فایل پیدا نشد: ${file}`, maskedRtmp: masked };
  }
  if (!/^rtmps?:\/\//i.test(String(rtmpUrl || ''))) {
    return { ok: false, error: 'لینک استریم تلگرام درست نیست — باید با rtmp:// یا rtmps:// شروع شود.', maskedRtmp: masked };
  }
  const id = `rtmp-${Date.now()}-${++rtmpSeq}`;
  // Scrubber for ffmpeg stderr: the raw ingest URL (and its key
  // path) must never reach a log, reply or stored error. Kept as a
  // closure on the entry, not in any serialized field.
  const rawRtmp = String(rtmpUrl);
  const keyPart = rawRtmp.split('/').pop() || '';
  const scrub = (s) => {
    let out = String(s || '').split(rawRtmp).join(masked);
    if (keyPart.length >= 8) out = out.split(keyPart).join('[key]');
    return out;
  };
  const entry = { id, file, maskedRtmp: masked, state: 'starting', startedAt: Date.now(), stderr: '', error: '', child: null, _scrub: scrub };
  rtmpPushes.set(id, entry);

  if (isMock()) {
    entry.state = 'live';
    return { ok: true, id, state: 'live', maskedRtmp: masked };
  }

  const child = spawn('ffmpeg', ['-re', '-i', file, '-c', 'copy', '-f', 'flv', String(rtmpUrl)],
    { stdio: ['ignore', 'ignore', 'pipe'] });
  entry.child = child;
  child.stderr.on('data', (d) => {
    // Scrub on arrival: the stored tail never holds the key either.
    entry.stderr += scrub(d.toString());
    if (entry.stderr.length > 8192) entry.stderr = entry.stderr.slice(-8192);
  });
  // Persistent close handler: a push that dies after going live
  // becomes 'error' with the ffmpeg stderr tail (unless it was
  // stopped deliberately, in which case state is already 'ended').
  child.on('close', (code) => {
    if (entry.state === 'ended') return;
    if (code === 0) {
      entry.state = 'ended';
    } else {
      entry.state = 'error';
      entry.error = _rtmpTail(entry) || `ffmpeg با کد ${code} تمام شد.`;
    }
  });
  child.on('error', (err) => {
    if (entry.state === 'ended') return;
    entry.state = 'error';
    entry.error = `ffmpeg اجرا نشد: ${err.message}`;
  });

  const settleMs = typeof opts.settleMs === 'number' ? opts.settleMs : 800;
  const outcome = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ settled: true }), settleMs);
    child.once('close', (code) => { clearTimeout(timer); resolve({ settled: false, code }); });
    child.once('error', (err) => { clearTimeout(timer); resolve({ settled: false, error: err }); });
  });
  if (!outcome.settled) {
    if (outcome.error) {
      entry.state = 'error';
      entry.error = `ffmpeg اجرا نشد: ${outcome.error.message}`;
      return { ok: false, error: entry.error, maskedRtmp: masked };
    }
    if (outcome.code === 0) {
      entry.state = 'ended';
      return { ok: true, id, state: 'ended', maskedRtmp: masked };
    }
    entry.state = 'error';
    entry.error = _rtmpTail(entry) || `ffmpeg با کد ${outcome.code} تمام شد.`;
    return { ok: false, error: entry.error, maskedRtmp: masked };
  }
  entry.state = 'live';
  return { ok: true, id, state: 'live', maskedRtmp: masked };
}

// stopRtmpPush(id) -> { ok, state } — SIGTERM, then SIGKILL after 3s
// if the process is still alive. A stopped or already-failed push
// just reports its current state.
function stopRtmpPush(id) {
  const entry = rtmpPushes.get(id);
  if (!entry) return { ok: false, error: `پخش فعالی با این شناسه نیست: ${id}` };
  if (entry.state === 'ended' || entry.state === 'error') {
    return { ok: true, id, state: entry.state };
  }
  entry.state = 'ended';
  const child = entry.child;
  if (child && !child.killed) {
    try { child.kill('SIGTERM'); } catch { /* already gone */ }
    setTimeout(() => {
      try { if (!child.killed) child.kill('SIGKILL'); } catch { /* already gone */ }
    }, 3000).unref();
  }
  return { ok: true, id, state: 'ended' };
}

// rtmpStatus(id) -> { ok: true, id, state, startedAt, maskedRtmp [, error] } |
//                   { ok: false, error }
function rtmpStatus(id) {
  const entry = rtmpPushes.get(id);
  if (!entry) return { ok: false, error: `پخش فعالی با این شناسه نیست: ${id}` };
  const out = { ok: true, id, state: entry.state, startedAt: entry.startedAt, maskedRtmp: entry.maskedRtmp };
  if (entry.state === 'error' && entry.error) out.error = entry.error;
  return out;
}

// --- Stream daemon supervisor (v5) --------------------------------------
// StreamController._send spawns `stream.py --cmd <json>` per command,
// and --cmd talks to the daemon over a unix socket
// (userbot/stream.sock) — so without a running `stream.py --serve`
// daemon EVERY group-call stream command fails with "sidecar daemon
// در حال اجرا نیست". Nothing started that daemon before v5. server.js
// now starts it at boot (when Telethon is installed AND a userbot
// session exists) via startStreamDaemon() below: a supervised child,
// max 3 restarts on crash, stopped on shutdown. No auto-login, no
// session creation — the preconditions are checked first
// (streamDaemonPreconditions) and a missing piece is reported plainly
// instead of spawning anything.

const STREAM_DAEMON_MAX_RESTARTS = 3;

// streamDaemonPreconditions({ telethon, loggedIn, sidecarExists })
// -> { ok, reason }. Pure check, no side effects: every failing
// precondition names exactly what is missing and why streaming is
// unavailable, so the caller can log it plainly.
function streamDaemonPreconditions({ telethon, loggedIn, sidecarExists }) {
  if (!sidecarExists) return { ok: false, reason: 'userbot/stream.py نیست.' };
  if (!telethon) return { ok: false, reason: 'Telethon نصب نیست.' };
  if (!loggedIn) return { ok: false, reason: 'فایل نشست یوزربات نیست (با /userbot وارد شو).' };
  return { ok: true, reason: '' };
}

// startStreamDaemon(opts) -> handle { state, spawns, restarts, pid, stop() }.
//   opts.python: python binary (default STREAM_PYTHON env or 'python3')
//   opts.script: sidecar path (default userbot/stream.py)
//   opts.maxRestarts: crash restarts after the first spawn (default 3)
//   opts.restartDelayMs: delay before each restart (default 2000)
//   opts.onLog: log sink (default console.log with [stream-daemon] tag)
// state: starting | running | restarting | failed | stopped.
// A daemon that exits for ANY reason while not stopping counts as a
// crash and is restarted up to maxRestarts times; after that it stays
// 'failed' and group-call streaming is unavailable until the bot
// restarts. stop() SIGTERMs the child (SIGKILL after 3 s) and never
// restarts it.
function startStreamDaemon(opts = {}) {
  const python = opts.python || process.env.STREAM_PYTHON || 'python3';
  const script = opts.script || SIDECAR;
  const maxRestarts = Number.isInteger(opts.maxRestarts) ? opts.maxRestarts : STREAM_DAEMON_MAX_RESTARTS;
  const restartDelayMs = Number.isInteger(opts.restartDelayMs) ? opts.restartDelayMs : 2000;
  const onLog = typeof opts.onLog === 'function' ? opts.onLog : (line) => console.log(`[stream-daemon] ${line}`);
  let child = null;
  let restarts = 0; // restarts performed so far (0 = first spawn)
  let spawns = 0; // total spawns including the first
  let stopping = false;
  let state = 'starting'; // starting | running | restarting | failed | stopped

  function handleExit() {
    child = null;
    if (stopping) { state = 'stopped'; return; }
    if (restarts < maxRestarts) {
      restarts++;
      state = 'restarting';
      onLog(`restarting daemon in ${restartDelayMs}ms (restart ${restarts}/${maxRestarts})`);
      setTimeout(() => { if (!stopping) spawnOnce(); }, restartDelayMs).unref();
      return;
    }
    state = 'failed';
    onLog(`daemon failed after ${spawns} attempts — group-call streaming unavailable until the bot restarts.`);
  }

  function spawnOnce() {
    if (stopping) return;
    spawns++;
    state = spawns === 1 ? 'starting' : 'restarting';
    onLog(`starting daemon (attempt ${spawns}): ${python} ${script} --serve`);
    let thisChild;
    try {
      thisChild = spawn(python, [script, '--serve'], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      onLog(`daemon failed to spawn: ${err.message}`);
      handleExit();
      return;
    }
    child = thisChild;
    thisChild.stdout.on('data', (d) => {
      const line = String(d).trim();
      if (!line) return;
      if (state === 'starting' || state === 'restarting') state = 'running';
      onLog(line);
    });
    thisChild.stderr.on('data', (d) => {
      const line = String(d).trim();
      if (line) onLog(`stderr: ${line}`);
    });
    thisChild.on('error', (err) => {
      onLog(`daemon error: ${err.message}`);
      if (child === thisChild) handleExit();
    });
    thisChild.on('close', (code) => {
      if (child !== thisChild) return; // already handled via 'error'
      onLog(`daemon exited (code ${code})`);
      handleExit();
    });
  }

  function stop() {
    if (stopping) return;
    stopping = true;
    state = 'stopped';
    const c = child;
    if (c && !c.killed) {
      try { c.kill('SIGTERM'); } catch { /* already gone */ }
      setTimeout(() => {
        try { if (!c.killed) c.kill('SIGKILL'); } catch { /* already gone */ }
      }, 3000).unref();
    }
    onLog('stopping daemon.');
  }

  spawnOnce();
  return {
    get state() { return state; },
    get spawns() { return spawns; },
    get restarts() { return restarts; },
    get pid() { return child ? child.pid : null; },
    stop,
  };
}

module.exports = { StreamController, sidecarAvailable, isMock, parseStreamRequest, streamRequestReply, downloadDirectFile, startRtmpPush, stopRtmpPush, rtmpStatus, maskRtmpUrl, streamDaemonPreconditions, startStreamDaemon, STREAM_DAEMON_MAX_RESTARTS };
