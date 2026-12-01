// stream.js — Mini-Hermes v3 group streaming control plane.
//
// Streaming into a Telegram group's video/voice chat goes through the
// USERBOT sidecar (an MTProto user account), NOT the Bot API — the
// userbot joins the group call as a participant and streams with
// ffmpeg. This module is the control plane: start/stop/pause/resume/
// queue + status with real playback state, wired to the in-chat
// panel (edit-in-place, Stop + Back/Home).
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
//   STREAM_MOCK=1 makes start() use a canned fake sidecar so the
//   control plane is exercised without a real Telegram login.
//
// Sidecar protocol (one JSON object per line, both directions):
//   -> { cmd: 'start', chat_id, file, title, audio_only }
//   -> { cmd: 'pause' | 'resume' | 'stop' | 'status' }
//   <- { ok: true, state, position_sec, ... } or { ok: false, error }
'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const SIDECAR = path.join(__dirname, 'userbot', 'stream.py');

function isMock() {
  return process.env.STREAM_MOCK === '1';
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

module.exports = { StreamController, sidecarAvailable, isMock };
