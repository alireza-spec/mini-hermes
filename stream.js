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
//   scheme://host/... (see maskRtmpUrl). RTMP needs NO userbot
//   login — the key itself is the destination — and works in DM and
//   in groups. ffmpeg maps video+audio explicitly (subtitle and
//   data streams are dropped: FLV cannot carry them) and copies
//   the streams only when they are already FLV-compatible (h264
//   video, aac/mp3 audio); anything else is transcoded to
//   h264+aac. If the ingest server rejects the stream,
//   startRtmpPush reports the exact ffmpeg stderr tail instead of
//   pretending it worked. Before ffmpeg spawns, the downloaded file
//   is validated as playable media (v6.4): a watch/preview page
//   downloaded as ".mkv" is refused with an honest message, never
//   the raw stderr — and the bad download is deleted. The registry tracks real bytes pushed
//   (parsed from ffmpeg progress lines) — a push is 'live' only
//   after its first progress line proves bytes are flowing (v6.4
//   flow gate), and a stall watchdog (watchRtmpPush) flips a push
//   whose bytes stop moving to 'error' and reports it. Every push
//   also writes a JSONL log to logs/rtmp-push-<id>.jsonl (v6.4) —
//   the 2026-12-02 phone test left zero evidence because push state
//   lived only in memory; the log survives the bot process. The
//   push has NO time limit: a full -re push runs for the whole file
//   until the user stops it or the file ends.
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

  // v6: the controller is cached per chat (server.js streamControllerFor)
  // but login state changes while the bot runs — a controller created
  // before /userbot login would otherwise refuse forever with a stale
  // loggedIn=false. The caller refreshes auth on every access.
  refreshAuth(loggedIn, videoCapable) {
    this.loggedIn = !!loggedIn;
    this.videoCapable = !!videoCapable;
    this._mockState.loggedIn = this.loggedIn;
    this._mockState.videoCapable = this.videoCapable;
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
      + 'اول با /userbot وارد شو: شماره تلفن حساب را می‌دهی، کد پیامکی را می‌دهی، اگر تایید دومرحله‌ای دارد پسوردش را می‌دهی — بعد لینک را دوباره بفرست تا پخش را شروع کنم.\n'
      + 'راه بدون یوزربات: کلید پخش زنده‌ی تلگرام (rtmps) را هم بفرست تا همین فایل را به‌صورت پخش زنده بفرستم — برای آن ورود لازم نیست.';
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

// downloadDirectFile(url, outDir) -> Promise<{ ok: true, out, bytes, contentType } |
//                                            { ok: false, error, refused?, notDirect?, contentType? }>
// Only direct http(s) links ending .mkv/.mp4/.webm. Downloads with
// curl -L (browser User-Agent, follow redirects, --fail) and verifies
// the file exists on disk with size > 0.
// v6.4: a watch-page URL ends in ".mkv?..." and the server answers
// 200 with an HTML page — curl --fail cannot see that. So the
// response headers are dumped (-D) and the final Content-Type is
// read: a text/* body that is also page-like (HTML start, or all
// printable text, and no media magic) is refused as NOT a direct
// file — the file is deleted and the result carries refused:true
// (the caller must not retry it with yt-dlp) and notDirect:true
// when it is positively a web page. A text/* header over real media
// bytes is a mislabeled server: content wins and the download
// proceeds. An HTML body is refused even when the server claimed a
// media Content-Type. The ok result carries contentType for the
// push log.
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
  const headersFile = path.join(dir, `.headers-${name}.txt`);
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) {
    return { ok: false, error: `پوشه دانلود ساخته نشد: ${e.message}` };
  }
  return new Promise((resolve) => {
    // v6: -C - resumes a partial download instead of restarting it,
    // --retry 2 retries transient drops. The 298 MB episode file is
    // the normal case here; a cold restart on every drop never finishes.
    // v6.4: -D dumps the response headers so the final Content-Type
    // can be checked (a watch page answers 200 text/html).
    execFile('curl', ['-L', '--fail', '-C', '-', '--retry', '2', '-A', BROWSER_UA, '--max-time', '1800', '-D', headersFile, '-o', out, u],
      { timeout: 1800 * 1000 }, (err) => {
        if (err) {
          try { fs.unlinkSync(headersFile); } catch { /* best-effort */ }
          resolve({ ok: false, error: `دانلود نشد: ${err.message}` });
          return;
        }
        // Final Content-Type (after redirects the last header wins).
        let contentType = null;
        try {
          const headers = fs.readFileSync(headersFile, 'utf8');
          const found = headers.match(/^content-type:\s*([^\r\n;]+)/gim);
          if (found && found.length) contentType = found[found.length - 1].replace(/^content-type:\s*/i, '').trim().toLowerCase();
        } catch { /* no headers -> unknown */ }
        try { fs.unlinkSync(headersFile); } catch { /* best-effort */ }
        try {
          const st = fs.statSync(out);
          if (!st.isFile() || st.size === 0) {
            resolve({ ok: false, error: 'فایل دانلودشده خالی است.' });
            return;
          }
          const head = inspectDownloadHead(out);
          const pageLike = head.ok && (head.htmlLike || head.textLike) && !head.mediaMagic;
          if (contentType && contentType.startsWith('text/') && pageLike) {
            try { fs.unlinkSync(out); } catch { /* best-effort */ }
            const notDirect = contentType.startsWith('text/html') || head.htmlLike;
            resolve({ ok: false, error: notDirect ? NOT_DIRECT_FILE_MESSAGE : UNREADABLE_FILE_MESSAGE, refused: true, notDirect, contentType });
            return;
          }
          if (head.ok && head.htmlLike) {
            // HTML body even though the server claimed a media type.
            try { fs.unlinkSync(out); } catch { /* best-effort */ }
            resolve({ ok: false, error: NOT_DIRECT_FILE_MESSAGE, refused: true, notDirect: true, contentType: contentType || 'text/html' });
            return;
          }
          resolve({ ok: true, out, bytes: st.size, contentType });
        } catch (e) {
          resolve({ ok: false, error: `فایل دانلودشده خوانا نیست: ${e.message}` });
        }
      });
  });
}

// --- Downloaded-media validation (v6.4) -----------------------------
// THE BUG (2026-12-05 phone test): a watch/preview page URL ends in
// ".mkv?hash=..." so the download "succeeds" — with an HTML page,
// not a file. The old code learned that only from ffmpeg ("EBML
// header parsing failed") and showed the raw stderr to the user.
// These helpers validate the downloaded bytes BEFORE ffmpeg spawns.
// A truncated or partial mkv still has a valid EBML header, so
// wrong content (a page) is not a bad download — it is the wrong
// link, and the reply must say so. The fix never tries to resolve
// a watch page to a direct link (no scraping, no guessing).

// The two honest refusal texts. They name the cause and the remedy
// and NEVER contain ffmpeg stderr — the user sees one of these, the
// stderr tail goes only to the push log.
const NOT_DIRECT_FILE_MESSAGE = 'این لینک مستقیم فایل نیست — چیزی که از آن دانلود شد یک صفحه‌ی وب است، نه فایل ویدیویی. لینک مستقیم خود فایل (mkv یا mp4 یا webm) را بفرست تا پخش زنده را شروع کنم.';
const UNREADABLE_FILE_MESSAGE = 'فایلی که از این لینک دانلود شد، فایل ویدیویی سالمی نیست — پخش‌کننده نتوانست آن را بخواند. اگر این لینک صفحه‌ی تماشاست، لینک مستقیم خود فایل (mkv یا mp4 یا webm) را بفرست.';

// inspectDownloadHead(file) -> { ok, htmlLike, textLike, mediaMagic, error }.
// Reads the first 512 bytes. htmlLike: starts with '<' after BOM /
// whitespace (an HTML page). textLike: every byte is printable text
// (tab/LF/CR, 0x20-0x7E, or >= 0x80 for UTF-8) — a real mkv starts
// with 0x1A (a control byte) and a real mp4 starts with NUL size
// bytes, so neither is ever textLike. mediaMagic: EBML (mkv/webm)
// at offset 0 or 'ftyp' (mp4) at offset 4.
function inspectDownloadHead(file) {
  let head = Buffer.alloc(0);
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(512);
      const n = fs.readSync(fd, buf, 0, 512, 0);
      head = buf.subarray(0, n);
    } finally { fs.closeSync(fd); }
  } catch (e) {
    return { ok: false, htmlLike: false, textLike: false, mediaMagic: false, error: e.message };
  }
  const text = head.toString('utf8').replace(/^\uFEFF/, '').trimStart();
  const htmlLike = text.startsWith('<');
  let textLike = head.length > 0;
  for (const b of head) {
    if (b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b <= 0x7e) || b >= 0x80) continue;
    textLike = false;
    break;
  }
  const mediaMagic = (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3)
    || (head.length >= 8 && head.subarray(4, 8).toString('latin1') === 'ftyp');
  return { ok: true, htmlLike, textLike, mediaMagic, error: null };
}

// validateDownloadedMedia(file, opts) -> Promise<{ valid: true, format, probe?, probeSkipped? } |
//   { valid: false, reason, detail, notDirect, probe? }>
// The gate between "downloaded" and "ffmpeg starts". reason: 'empty' |
// 'unreadable' | 'not-media' (a page/text, not a file) | 'no-streams'.
// notDirect is true only when the content is positively a web page
// (HTML body) — that maps to NOT_DIRECT_FILE_MESSAGE; every other
// failure maps to UNREADABLE_FILE_MESSAGE. opts.probe injects the
// ffprobe function (tests stub it); default probeMediaFile. When
// ffprobe itself is absent, magic bytes are the only evidence: known
// media magic proceeds (the old copy-fallback behavior) and anything
// else stays refused — a missing tool must never block a push, and
// an unverifiable non-media file must never start one.
async function validateDownloadedMedia(file, opts = {}) {
  const probeFn = typeof opts.probe === 'function' ? opts.probe : probeMediaFile;
  const head = inspectDownloadHead(file);
  if (!head.ok) return { valid: false, reason: 'unreadable', detail: head.error || 'read failed', notDirect: false };
  if (head.htmlLike) return { valid: false, reason: 'not-media', detail: 'html', notDirect: true };
  let size = 0;
  try { size = fs.statSync(file).size; } catch { /* stat failure is caught below by the probe */ }
  if (size === 0) return { valid: false, reason: 'empty', detail: 'file is empty', notDirect: false };
  const probe = await probeFn(file);
  if (probe.ok) {
    if (probe.hasVideo || probe.hasAudio) {
      return { valid: true, format: `${probe.videoCodec || 'no-video'}/${probe.audioCodec || 'no-audio'}`, probe };
    }
    return { valid: false, reason: 'no-streams', detail: 'ffprobe found no video or audio stream', notDirect: false, probe };
  }
  if (probe.reason === 'ffprobe-missing') {
    if (head.mediaMagic) return { valid: true, format: 'media-magic', probeSkipped: true, probe };
    if (head.textLike) return { valid: false, reason: 'not-media', detail: 'text', notDirect: false, probe };
    return { valid: true, format: 'unverified', probeSkipped: true, probe };
  }
  if (head.textLike) return { valid: false, reason: 'not-media', detail: 'text', notDirect: false, probe };
  return { valid: false, reason: 'unreadable', detail: probe.error || 'ffprobe rejected the file', notDirect: false, probe };
}

// --- RTMP push preparation (v6) -----------------------------------------
// The v4.1 push used bare `ffmpeg -re -i <file> -c copy -f flv <url>`
// with no -map: it happened to work for h264+aac files (ffmpeg
// silently drops the subtitle track FLV cannot carry — proven
// 2026-12-01 on the exact Rings of Power file: h264 + aac + subrip),
// but any file with AC3/DTS audio or non-h264 video fails the FLV
// mux outright with no usable fallback. So the push now probes the
// file first and builds explicit args: video+audio only, copy when
// FLV-compatible, transcode otherwise. The probe is ffprobe JSON;
// buildRtmpArgs takes an injected probe so tests need no files.

// probeMediaFile(file) -> Promise<{ ok, videoCodec, audioCodec,
//   hasVideo, hasAudio, streams: [{index, codec_type, codec_name}] } |
//   { ok: false, error, reason }>
// reason on failure: 'ffprobe-missing' when the ffprobe binary itself
// is absent (the caller then falls back to magic bytes — a missing
// tool must never refuse a push), 'invalid' when ffprobe ran and
// rejected the file.
function probeMediaFile(file) {
  return new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', file],
      { timeout: 30000 }, (err, stdout) => {
        if (err) return resolve({ ok: false, reason: err && err.code === 'ENOENT' ? 'ffprobe-missing' : 'invalid', error: `ffprobe نشد: ${(err.message || '').slice(0, 200)}` });
        try {
          const j = JSON.parse(stdout || '{}');
          const streams = (j.streams || []).map((s) => ({ index: s.index, codec_type: s.codec_type, codec_name: s.codec_name }));
          const video = streams.find((s) => s.codec_type === 'video');
          const audio = streams.find((s) => s.codec_type === 'audio');
          resolve({
            ok: true,
            videoCodec: video ? video.codec_name : null,
            audioCodec: audio ? audio.codec_name : null,
            hasVideo: !!video,
            hasAudio: !!audio,
            streams,
          });
        } catch (e) {
          resolve({ ok: false, reason: 'invalid', error: `خروجی ffprobe خوانا نبود: ${e.message}` });
        }
      });
  });
}

const FLV_VIDEO_OK = new Set(['h264']);
const FLV_AUDIO_OK = new Set(['aac', 'mp3']);

// buildRtmpArgs(file, probe) -> ffmpeg argv (without the output URL).
// Explicit -map for video + audio only: subtitle/data tracks never
// reach the FLV muxer. Copy per stream when FLV-compatible, else
// transcode that stream to h264 / aac. A file with no audio maps
// video only (the `-map 0:a:0?` optional mapping keeps it working).
function buildRtmpArgs(file, probe) {
  const args = ['-re', '-i', file];
  // Unknown probe (ffprobe failed) falls back to mapping both streams
  // and copying — the old behavior — never to dropping the audio.
  const hasVideo = !probe || probe.hasVideo;
  const hasAudio = !probe || probe.hasAudio;
  if (hasVideo) args.push('-map', '0:v:0');
  if (hasAudio) args.push('-map', '0:a:0?');
  const videoCopy = !probe || (probe.hasVideo && FLV_VIDEO_OK.has(String(probe.videoCodec || '').toLowerCase()));
  const audioCopy = !probe || !probe.hasAudio || FLV_AUDIO_OK.has(String(probe.audioCodec || '').toLowerCase());
  if (hasVideo) {
    if (videoCopy) args.push('-c:v', 'copy');
    // v6.4: when transcoding, force a 2 s GOP (-g 48 at 24 fps) so a
    // member joining mid-stream starts within ~2 s instead of waiting
    // for the next keyframe, and cap the bitrate (1200k) so a 480p
    // transcode stays inside a plausible codespace uplink. Copy mode
    // keeps the source keyframes untouched (nothing to force there).
    else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-g', '48', '-keyint_min', '48', '-sc_threshold', '0', '-maxrate', '1200k', '-bufsize', '2400k');
  }
  if (hasAudio) {
    if (audioCopy) args.push('-c:a', 'copy');
    else args.push('-c:a', 'aac', '-b:a', '128k');
  }
  args.push('-f', 'flv');
  return args;
}

// --- Cross-message stream parts (v6) ------------------------------------
// DIAGNOSED CAUSE #1 (2026-12-01): the user sends the media link and
// the rtmps key as TWO messages. Each half alone was a dead end — the
// media-only message fell through to the AI, and the rtmps-only
// message answered "لینک فایل را نفرستادی" even though the file link
// had arrived minutes earlier in the same chat, because nothing
// remembered it. These pure helpers keep the other half per chat for
// 30 minutes so the pair combines across messages. The store itself
// (a Map) lives in server.js; nothing here holds chat state.
// part: { mediaUrl?, rtmpUrl? }. Returns the completed pair
// { mediaUrl, rtmpUrl } when both halves are present, else null.
const STREAM_PART_TTL_MS = 30 * 60 * 1000;

function rememberStreamPart(store, chatId, part) {
  const now = Date.now();
  const prev = store.get(chatId);
  const merged = {
    mediaUrl: part.mediaUrl || (prev && prev.mediaUrl) || null,
    rtmpUrl: part.rtmpUrl || (prev && prev.rtmpUrl) || null,
    at: now,
  };
  if (prev && now - prev.at > STREAM_PART_TTL_MS) {
    // Stale halves are dropped, not combined with a fresh key.
    merged.mediaUrl = part.mediaUrl || null;
    merged.rtmpUrl = part.rtmpUrl || null;
  }
  store.set(chatId, merged);
  if (merged.mediaUrl && merged.rtmpUrl) {
    store.delete(chatId);
    return { mediaUrl: merged.mediaUrl, rtmpUrl: merged.rtmpUrl };
  }
  return null;
}

function pendingStreamPart(store, chatId) {
  const prev = store.get(chatId);
  if (!prev) return null;
  if (Date.now() - prev.at > STREAM_PART_TTL_MS) { store.delete(chatId); return null; }
  return { mediaUrl: prev.mediaUrl, rtmpUrl: prev.rtmpUrl };
}

// rtmpStatusLine(push, ffmpegOk) -> one honest Persian line about the
// RTMP path for the panel. It NEVER mentions the userbot: RTMP does
// not need a login, and the old panel's "یوزربات وارد نشده" line made
// the user read RTMP as broken even when a push could run.
// push: the chat's rtmpPushes entry { id, title, startedAt } | null,
//   or { id, state, startedAt } from rtmpStatus().
function rtmpStatusLine(push, ffmpegOk) {
  if (push) {
    const mins = Math.max(0, Math.round((Date.now() - (push.startedAt || Date.now())) / 60000));
    if (push.state === 'error') return `► پخش زنده (RTMP): خطا — ${push.error || 'پخش قطع شد.'}`;
    return `► پخش زنده (RTMP): در حال پخش است (${mins} دقیقه) — برای توقف، دکمه‌ی توقف را بزن.`;
  }
  if (!ffmpegOk) return '► پخش زنده (RTMP): در دسترس نیست — ffmpeg نصب نیست.';
  return '► پخش زنده (RTMP): آماده است — لینک فایل (mkv/mp4/webm) + کلید rtmps را بفرست؛ ورود یوزربات لازم نیست.';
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

// --- RTMP push observability + watchdog (v6.4) --------------------------
// DIAGNOSED GAP #1 (2026-12-02, Rings of Power S03E07 phone test):
// the push left NO trace. ffmpeg stderr, bytes pushed, state
// transitions and disconnect errors lived ONLY in the in-memory
// registry entry (capped 8,192 chars) — when the bot stopped, the
// registry died with it and nobody could tell whether the RTMP
// connection was ever accepted, how much was pushed, or why nothing
// played in the group. Every push now writes a JSONL log to disk
// (logs/rtmp-push-<id>.jsonl, one line per event) AND a one-line
// console line per event, so /tmp/mini-hermes.log carries it too.
// The log NEVER holds the raw ingest URL or key (scrubbed on write);
// it holds the masked URL, the scrubbed ffmpeg argv, probe result,
// progress summaries, state transitions and the stderr tail on
// end/error. A push's evidence survives the bot process.
// logs/ is gitignored (runtime evidence, never committed).
const RTMP_LOG_DIR = path.join(__dirname, 'logs');
const RTMP_STALL_QUIET_MS = 30000; // no bytes pushed for 30 s = stalled
const RTMP_WATCHDOG_MS = 10000; // stall check interval
const RTMP_PROGRESS_LOG_MS = 10000; // progress summary every 10 s

function rtmpLogPath(id) {
  return path.join(RTMP_LOG_DIR, `rtmp-push-${String(id).replace(/[^A-Za-z0-9._-]/g, '_')}.jsonl`);
}

// rtmpLog(id, event) — append one JSON line { t, ...event } to the
// push's log file. Never throws: logging must never break a push.
function rtmpLog(id, event) {
  try {
    fs.mkdirSync(RTMP_LOG_DIR, { recursive: true });
    fs.appendFileSync(rtmpLogPath(id), `${JSON.stringify({ t: new Date().toISOString(), ...event })}\n`);
  } catch { /* logging is best-effort */ }
  try {
    console.log(`[rtmp-push ${id}] ${event.event}${event.error ? `: ${String(event.error).slice(0, 200)}` : ''}${event.bytesPushed ? ` bytes=${event.bytesPushed}` : ''}`);
  } catch { /* console is best-effort */ }
}

// rtmpStallState(entry, nowMs) -> 'live' | 'stalled' | 'starting' |
// 'ended' | 'error'. Pure: a live push whose bytes have not moved
// for RTMP_STALL_QUIET_MS is stalled. A push that never pushed a
// byte cannot stall — it is still 'starting' (the flow gate in
// startRtmpPush kills it instead).
function rtmpStallState(entry, nowMs, quietMs) {
  if (!entry) return 'error';
  if (entry.state !== 'live') return entry.state;
  const quiet = typeof quietMs === 'number' ? quietMs : RTMP_STALL_QUIET_MS;
  if ((entry.bytesPushed || 0) > 0 && (nowMs - (entry.updatedAt || entry.startedAt)) > quiet) return 'stalled';
  return 'live';
}

function clearRtmpWatchdog(entry) {
  if (entry && entry._watchdog) {
    try { clearInterval(entry._watchdog); } catch { /* already cleared */ }
    entry._watchdog = null;
  }
}

// watchRtmpPush(id, opts) — start the stall watchdog for a live
// push. Every RTMP_WATCHDOG_MS it checks rtmpStallState: on stall it
// kills the ffmpeg child, flips the registry to 'error' with an
// honest message, logs the stall and calls opts.onStall(status)
// once. The interval is unref'd (it never keeps node alive) and is
// cleared by stopRtmpPush / the close handler. Returns
// { ok: true, watching: true } or { ok: false, error }.
function watchRtmpPush(id, opts = {}) {
  const entry = rtmpPushes.get(id);
  if (!entry) return { ok: false, error: `پخش فعالی با این شناسه نیست: ${id}` };
  if (entry._watchdog) return { ok: true, watching: true };
  const quietMs = typeof opts.quietMs === 'number' ? opts.quietMs : RTMP_STALL_QUIET_MS;
  const intervalMs = typeof opts.intervalMs === 'number' ? opts.intervalMs : RTMP_WATCHDOG_MS;
  const onStall = typeof opts.onStall === 'function' ? opts.onStall : null;
  const timer = setInterval(() => {
    const st = rtmpStallState(entry, Date.now(), quietMs);
    if (st === 'stalled') {
      clearRtmpWatchdog(entry);
      entry.state = 'error';
      entry.error = `پخش زنده قطع شد: ${Math.round(quietMs / 1000)} ثانیه هیچ داده‌ای به تلگرام نرفت (آخرین بایت‌های فرستاده‌شده: ${entry.bytesPushed || 0}، زمان پخش‌شده: ${Math.round(entry.pushedSec || 0)} ثانیه).`;
      rtmpLog(entry.id, { event: 'stall', bytesPushed: entry.bytesPushed || 0, pushedSec: entry.pushedSec || 0, error: entry.error });
      try { if (entry.child && !entry.child.killed) entry.child.kill('SIGTERM'); } catch { /* already gone */ }
      if (onStall) { try { onStall(rtmpStatus(id)); } catch { /* callback is best-effort */ } }
      return;
    }
    if (st !== 'live') clearRtmpWatchdog(entry); // ended/error: close handler owns the notification
  }, intervalMs);
  timer.unref();
  entry._watchdog = timer;
  return { ok: true, watching: true };
}

// startRtmpPush(file, rtmpUrl, opts) -> Promise<{ ok: true, id, state, maskedRtmp, argsNote } |
//                                              { ok: false, error, maskedRtmp } |
//                                              { ok: false, id, error, refused: true, notDirect, maskedRtmp }>
// Validates the file first (validateDownloadedMedia): a download
// that is not playable media is refused honestly and deleted —
// never pushed, never shown as raw ffmpeg stderr. Then probes the
// file (ffprobe), builds explicit ffmpeg args (video+audio
// only, copy when FLV-compatible, transcode otherwise — see
// buildRtmpArgs), then spawns ffmpeg with NO shell and NO time limit:
// a full -re push runs for the whole file (a 68-min episode pushes
// for 68 min) until the user stops it or the file ends.
// FLOW GATE (v6.4): the push is 'live' ONLY after ffmpeg's first
// progress line proves bytes are actually flowing to the ingest
// (opts.settleMs, default 30000 ms — the rtmps TLS handshake is
// slow). The old rule ("alive after 5 s = live") announced playback
// on pushes that had connected but never moved a byte — exactly the
// 2026-12-02 phone-test failure ("playback started" in chat, nothing
// in the group). If the process dies inside the window, the failure
// is reported with the exact ffmpeg stderr tail (last 300 chars);
// if it stays alive but moves no bytes, the child is killed and the
// failure says so honestly. ffmpeg progress lines
// (frame=... size=... time=... speed=...) update entry.bytesPushed /
// entry.pushedSec / entry.speed, so rtmpStatus reports real pushed
// bytes and the effective bitrate. Once live, the stall watchdog
// (watchRtmpPush) keeps watching: a push whose bytes stop moving is
// flipped to 'error' and reported via opts.onStall; a push that ends
// (file finished or ffmpeg died) is reported once via opts.onEnd.
// Every transition is written to the push's disk log (rtmpLog).
// In mock mode (STREAM_MOCK=1) no ffmpeg is spawned.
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
  const entry = { id, file, maskedRtmp: masked, state: 'starting', startedAt: Date.now(), stderr: '', error: '', child: null, bytesPushed: 0, pushedSec: 0, speed: null, updatedAt: Date.now(), _scrub: scrub, _flowed: false, _wentLive: false, _endNotified: false, _resolveFlow: null, _lastProgressLogAt: 0, _onStall: typeof opts.onStall === 'function' ? opts.onStall : null, _onEnd: typeof opts.onEnd === 'function' ? opts.onEnd : null };
  rtmpPushes.set(id, entry);

  if (isMock()) {
    entry.state = 'live';
    return { ok: true, id, state: 'live', maskedRtmp: masked };
  }

  // v6.4 VALIDATION (2026-12-05 phone test): the downloaded file
  // must actually be playable media BEFORE ffmpeg spawns. A watch
  // page URL ends in ".mkv?..." so the download "succeeds" with an
  // HTML page; the old code learned that only from ffmpeg's EBML
  // error and showed the raw stderr to the user. A refused file is
  // deleted, the failure is logged (validation event: bytes,
  // content-type if known, ffprobe result, honest error), and the
  // result carries the honest message with refused:true — never
  // ffmpeg stderr. opts.probeMediaFile injects the probe (tests).
  const validation = await validateDownloadedMedia(file, { probe: opts.probeMediaFile || probeMediaFile });
  if (!validation.valid) {
    const error = validation.notDirect ? NOT_DIRECT_FILE_MESSAGE : UNREADABLE_FILE_MESSAGE;
    entry.state = 'error';
    entry.error = error;
    let fileBytes = 0;
    try { fileBytes = fs.statSync(file).size; } catch { /* already gone */ }
    rtmpLog(id, {
      event: 'validation', valid: false, reason: validation.reason, detail: validation.detail || null,
      fileBytes, contentType: opts.contentType || null,
      probe: validation.probe ? { videoCodec: validation.probe.videoCodec, audioCodec: validation.probe.audioCodec, hasVideo: validation.probe.hasVideo, hasAudio: validation.probe.hasAudio, ok: validation.probe.ok, reason: validation.probe.reason || null } : null,
      probeSkipped: !!validation.probeSkipped, error,
    });
    try { fs.unlinkSync(file); } catch { /* already gone */ }
    return { ok: false, id, error, refused: true, notDirect: !!validation.notDirect, maskedRtmp: masked };
  }

  // The validation above already probed the file (unless ffprobe was
  // missing) — reuse its probe for the args build instead of probing
  // twice. probeSkipped (ffprobe absent) falls back to copy, as
  // before: a missing tool must not block a push that would work.
  let probe = validation.probe && validation.probe.ok ? validation.probe : null;
  let argsNote = 'کپی (بدون تبدیل)';
  if (probe) {
    const videoCopy = probe.hasVideo && FLV_VIDEO_OK.has(String(probe.videoCodec || '').toLowerCase());
    const audioCopy = !probe.hasAudio || FLV_AUDIO_OK.has(String(probe.audioCodec || '').toLowerCase());
    if (videoCopy && audioCopy) argsNote = `کپی مستقیم (${probe.videoCodec || '?'}/${probe.audioCodec || 'بی‌صدا'})`;
    else argsNote = `تبدیل به h264+aac (${probe.videoCodec || '?'}/${probe.audioCodec || 'بی‌صدا'})`;
  }

  const ffmpegArgs = [...buildRtmpArgs(file, probe), String(rtmpUrl)];
  const child = spawn('ffmpeg', ffmpegArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
  entry.child = child;
  // The 'start' log line: scrubbed argv (never the raw key), probe
  // result and file size — the first thing a later diagnosis reads.
  try {
    const fileBytes = fs.statSync(file).size;
    rtmpLog(id, { event: 'start', file: path.basename(file), fileBytes, args: scrub(ffmpegArgs.join(' ')), probe: probe ? { videoCodec: probe.videoCodec, audioCodec: probe.audioCodec } : null });
  } catch { /* logging is best-effort */ }
  child.stderr.on('data', (d) => {
    // Scrub on arrival: the stored tail never holds the key either.
    const line = scrub(d.toString());
    entry.stderr += line;
    if (entry.stderr.length > 8192) entry.stderr = entry.stderr.slice(-8192);
    // Progress lines: "frame=  207 ... size=     148KiB time=00:00:08.52 bitrate= 586.0kbits/s speed=1.02x"
    const sizeM = line.match(/size=\s*(\d+)KiB/);
    const timeM = line.match(/time=(\d+):(\d+):([\d.]+)/);
    const speedM = line.match(/speed=\s*([\d.]+)x/);
    if (sizeM) entry.bytesPushed = parseInt(sizeM[1], 10) * 1024;
    if (timeM) entry.pushedSec = parseInt(timeM[1], 10) * 3600 + parseInt(timeM[2], 10) * 60 + parseFloat(timeM[3]);
    if (speedM) entry.speed = parseFloat(speedM[1]);
    if (sizeM || timeM) {
      entry.updatedAt = Date.now();
      // First bytes flowing = the flow gate opens (see the settle
      // below): 'live' is declared on this, never on mere aliveness.
      if (!entry._flowed && (entry.bytesPushed || 0) > 0) {
        entry._flowed = true;
        if (entry._resolveFlow) entry._resolveFlow();
      }
      // Progress summary to the disk log, at most every 10 s — the
      // raw progress lines (every ~0.5 s) would drown the log.
      if (Date.now() - (entry._lastProgressLogAt || 0) >= RTMP_PROGRESS_LOG_MS) {
        entry._lastProgressLogAt = Date.now();
        rtmpLog(id, { event: 'progress', bytesPushed: entry.bytesPushed, pushedSec: entry.pushedSec, speed: entry.speed, effectiveKbps: rtmpEffectiveKbps(entry) });
      }
    }
  });
  // Persistent close handler: a push that dies after going live
  // becomes 'error' with the ffmpeg stderr tail (unless it was
  // stopped deliberately, in which case state is already 'ended').
  // A push that died BEFORE going live is recorded here but NOT
  // logged or notified — startRtmpPush's settle branch owns that
  // report (its return value), so nothing is said twice. A push
  // that had gone live logs its end once and reports it once via
  // opts.onEnd.
  child.on('close', (code) => {
    clearRtmpWatchdog(entry);
    if (entry.state === 'ended') return;
    // v6.4: the watchdog / flow-gate timeout already recorded this
    // failure (state 'error' + log + notification) before killing the
    // child — a killed child exits 0 on SIGTERM, and without this
    // guard the close handler would overwrite 'error' with 'ended'
    // and log a misleading 'end'.
    if (entry.state === 'error') return;
    if (!entry._wentLive) {
      if (code === 0) entry.state = 'ended';
      else {
        entry.state = 'error';
        if (!entry.error) entry.error = _rtmpTail(entry) || `ffmpeg با کد ${code} تمام شد.`;
      }
      return;
    }
    if (code === 0) {
      entry.state = 'ended';
      rtmpLog(id, { event: 'end', bytesPushed: entry.bytesPushed || 0, pushedSec: entry.pushedSec || 0, wallSec: Math.round((Date.now() - entry.startedAt) / 1000) });
    } else {
      entry.state = 'error';
      entry.error = _rtmpTail(entry) || `ffmpeg با کد ${code} تمام شد.`;
      rtmpLog(id, { event: 'error', bytesPushed: entry.bytesPushed || 0, pushedSec: entry.pushedSec || 0, error: entry.error });
    }
    if (!entry._endNotified && entry._onEnd) {
      entry._endNotified = true;
      try { entry._onEnd(rtmpStatus(id)); } catch { /* callback is best-effort */ }
    }
  });
  child.on('error', (err) => {
    clearRtmpWatchdog(entry);
    if (entry.state === 'ended') return;
    entry.state = 'error';
    if (!entry.error) entry.error = `ffmpeg اجرا نشد: ${err.message}`;
  });

  // v6.4 FLOW GATE: 'live' only after the first progress line proves
  // bytes are flowing. settleMs is the MAX WAIT for those first
  // bytes (default 30 s — the rtmps TLS handshake is slow). Dying
  // inside the window reports the exact stderr tail; staying alive
  // with zero bytes is killed and reported honestly — never announced
  // as started.
  const settleMs = typeof opts.settleMs === 'number' ? opts.settleMs : 30000;
  const outcome = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ settled: false, timeout: true }), settleMs);
    const done = (v) => { clearTimeout(timer); resolve(v); };
    entry._resolveFlow = () => done({ settled: true });
    child.once('close', (code) => done({ settled: false, code }));
    child.once('error', (err) => done({ settled: false, error: err }));
  });
  entry._resolveFlow = null;
  if (!outcome.settled) {
    if (outcome.error) {
      entry.state = 'error';
      if (!entry.error) entry.error = `ffmpeg اجرا نشد: ${outcome.error.message}`;
      rtmpLog(id, { event: 'error', error: entry.error });
      return { ok: false, error: entry.error, maskedRtmp: masked };
    }
    if (outcome.timeout) {
      entry.state = 'error';
      entry.error = `به پخش زنده وصل شدم ولی در ${Math.round(settleMs / 1000)} ثانیه هیچ داده‌ای به تلگرام نرفت — یا کلید پخش زنده قبول نشد یا مسیر شبکه داده نمی‌رساند. پخش را متوقف کردم.`;
      rtmpLog(id, { event: 'error', error: entry.error, stderrTail: _rtmpTail(entry) });
      try { child.kill('SIGTERM'); } catch { /* already gone */ }
      setTimeout(() => {
        try { if (!child.killed) child.kill('SIGKILL'); } catch { /* already gone */ }
      }, 3000).unref();
      return { ok: false, error: entry.error, maskedRtmp: masked };
    }
    if (outcome.code === 0) {
      entry.state = 'ended';
      rtmpLog(id, { event: 'end', bytesPushed: entry.bytesPushed || 0, pushedSec: entry.pushedSec || 0 });
      return { ok: true, id, state: 'ended', maskedRtmp: masked };
    }
    entry.state = 'error';
    entry.error = _rtmpTail(entry) || `ffmpeg با کد ${outcome.code} تمام شد.`;
    rtmpLog(id, { event: 'error', error: entry.error });
    return { ok: false, error: entry.error, maskedRtmp: masked };
  }
  entry.state = 'live';
  entry._wentLive = true;
  rtmpLog(id, { event: 'live', msToFirstBytes: Date.now() - entry.startedAt, bytesPushed: entry.bytesPushed, pushedSec: entry.pushedSec, speed: entry.speed });
  watchRtmpPush(id, { onStall: entry._onStall, quietMs: opts.quietMs, intervalMs: opts.watchdogMs });
  return { ok: true, id, state: 'live', maskedRtmp: masked, argsNote };
}

// stopRtmpPush(id) -> { ok, state } — SIGTERM, then SIGKILL after 3s
// if the process is still alive. A stopped or already-failed push
// just reports its current state. Stopping clears the watchdog and
// logs the stop (bytes pushed so far) to the push's disk log.
function stopRtmpPush(id) {
  const entry = rtmpPushes.get(id);
  if (!entry) return { ok: false, error: `پخش فعالی با این شناسه نیست: ${id}` };
  clearRtmpWatchdog(entry);
  if (entry.state === 'ended' || entry.state === 'error') {
    return { ok: true, id, state: entry.state };
  }
  entry.state = 'ended';
  rtmpLog(id, { event: 'stop', bytesPushed: entry.bytesPushed || 0, pushedSec: entry.pushedSec || 0, wallSec: Math.round((Date.now() - entry.startedAt) / 1000) });
  const child = entry.child;
  if (child && !child.killed) {
    try { child.kill('SIGTERM'); } catch { /* already gone */ }
    setTimeout(() => {
      try { if (!child.killed) child.kill('SIGKILL'); } catch { /* already gone */ }
    }, 3000).unref();
  }
  return { ok: true, id, state: 'ended' };
}

// rtmpEffectiveKbps(entry) — bytes pushed so far over wall-clock
// seconds since the push started. The honest throughput number: a
// 480p file needs ~600 kbps; far below that and the ingest starves.
function rtmpEffectiveKbps(entry) {
  const elapsedSec = Math.max(1, (Date.now() - (entry.startedAt || Date.now())) / 1000);
  return Math.round(((entry.bytesPushed || 0) * 8 / elapsedSec / 1000) * 10) / 10;
}

// rtmpStatus(id) -> { ok: true, id, state, startedAt, maskedRtmp,
//   bytesPushed, pushedSec, speed, effectiveKbps, logPath [, error] } |
//   { ok: false, error }
// bytesPushed/pushedSec come from real ffmpeg progress lines (0
// until the first progress line arrives, or in mock mode). speed is
// ffmpeg's own speed= (1.0 = realtime; far below 1.0 = the push is
// falling behind the file). logPath is the push's disk log — the
// evidence for any later diagnosis.
function rtmpStatus(id) {
  const entry = rtmpPushes.get(id);
  if (!entry) return { ok: false, error: `پخش فعالی با این شناسه نیست: ${id}` };
  const out = { ok: true, id, state: entry.state, startedAt: entry.startedAt, maskedRtmp: entry.maskedRtmp, bytesPushed: entry.bytesPushed || 0, pushedSec: entry.pushedSec || 0, speed: entry.speed ?? null, effectiveKbps: rtmpEffectiveKbps(entry), logPath: rtmpLogPath(id) };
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

module.exports = { StreamController, sidecarAvailable, isMock, parseStreamRequest, streamRequestReply, downloadDirectFile, startRtmpPush, stopRtmpPush, rtmpStatus, maskRtmpUrl, streamDaemonPreconditions, startStreamDaemon, STREAM_DAEMON_MAX_RESTARTS, probeMediaFile, buildRtmpArgs, rememberStreamPart, pendingStreamPart, rtmpStatusLine, STREAM_PART_TTL_MS, watchRtmpPush, rtmpStallState, rtmpLog, rtmpLogPath, rtmpEffectiveKbps, RTMP_STALL_QUIET_MS, RTMP_WATCHDOG_MS, RTMP_PROGRESS_LOG_MS, validateDownloadedMedia, inspectDownloadHead, NOT_DIRECT_FILE_MESSAGE, UNREADABLE_FILE_MESSAGE };
